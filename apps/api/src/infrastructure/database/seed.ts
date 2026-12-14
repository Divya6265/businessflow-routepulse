import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import * as argon2 from 'argon2';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { PERMISSIONS, SYSTEM_ROLES } from '@workspace/shared';
import type { DrizzleDb, DrizzleTx } from './database.service';
import * as schema from './schema';

function loadEnv(): void {
  for (const candidate of [
    resolve(process.cwd(), '.env'),
    resolve(process.cwd(), '../../.env'),
  ]) {
    if (existsSync(candidate) && typeof process.loadEnvFile === 'function') {
      process.loadEnvFile(candidate);
      break;
    }
  }
}

export async function seedSystemRbac(db: DrizzleDb | DrizzleTx): Promise<void> {
  for (const perm of PERMISSIONS) {
    await db
      .insert(schema.permissions)
      .values({
        key: perm.key,
        module: perm.module,
        resource: perm.resource,
        action: perm.action,
        description: perm.description,
      })
      .onConflictDoUpdate({
        target: schema.permissions.key,
        set: {
          module: perm.module,
          resource: perm.resource,
          action: perm.action,
          description: perm.description,
        },
      });
  }

  const allPermissions = await db.select().from(schema.permissions);
  const permissionIdByKey = new Map(allPermissions.map((p) => [p.key, p.id]));

  for (const sysRole of SYSTEM_ROLES) {
    const [existingRole] = await db
      .select()
      .from(schema.roles)
      .where(and(eq(schema.roles.slug, sysRole.slug), isNull(schema.roles.companyId)))
      .limit(1);

    let roleId: string;
    if (existingRole) {
      roleId = existingRole.id;
      await db
        .update(schema.roles)
        .set({
          name: sysRole.name,
          description: sysRole.description,
          isSystem: true,
          updatedAt: new Date(),
        })
        .where(eq(schema.roles.id, roleId));
    } else {
      const [inserted] = await db
        .insert(schema.roles)
        .values({
          companyId: null,
          name: sysRole.name,
          slug: sysRole.slug,
          description: sysRole.description,
          isSystem: true,
        })
        .returning({ id: schema.roles.id });
      roleId = inserted.id;
    }

    await db.delete(schema.rolePermissions).where(eq(schema.rolePermissions.roleId, roleId));

    const values = sysRole.permissions
      .map((key) => {
        const permissionId = permissionIdByKey.get(key);
        if (!permissionId) {
          throw new Error(`Missing seeded permission for key "${key}"`);
        }
        return { roleId, permissionId };
      });

    if (values.length > 0) {
      await db
        .insert(schema.rolePermissions)
        .values(values)
        .onConflictDoNothing({
          target: [schema.rolePermissions.roleId, schema.rolePermissions.permissionId],
        });
    }
  }
}

export async function seedDevFixtures(db: DrizzleDb): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    return;
  }

  const devPasswordHash = await argon2.hash('Password123!', {
    type: argon2.argon2id,
  });

  const sampleUsers = [
    { name: 'Alice Owner', email: 'owner-a@businessflow.local' },
    { name: 'Bob Owner', email: 'owner-b@businessflow.local' },
    { name: 'Dana Driver', email: 'driver-a@businessflow.local' },
  ];

  const userIds = new Map<string, string>();
  for (const sample of sampleUsers) {
    const [existing] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.email, sample.email))
      .limit(1);

    if (existing) {
      userIds.set(sample.email, existing.id);
    } else {
      const [created] = await db
        .insert(schema.users)
        .values({
          name: sample.name,
          email: sample.email,
          passwordHash: devPasswordHash,
          status: 'ACTIVE',
          emailVerifiedAt: new Date(),
        })
        .returning({ id: schema.users.id });
      userIds.set(sample.email, created.id);
    }
  }

  const sampleCompanies = [
    { name: 'Acme Commerce Co', slug: 'acme-commerce', email: 'ops@acme.local' },
    { name: 'Beacon Freight Ltd', slug: 'beacon-freight', email: 'ops@beacon.local' },
  ];

  const companyIds = new Map<string, string>();
  for (const comp of sampleCompanies) {
    const [existing] = await db
      .select()
      .from(schema.companies)
      .where(eq(schema.companies.slug, comp.slug))
      .limit(1);

    if (existing) {
      companyIds.set(comp.slug, existing.id);
    } else {
      const [created] = await db
        .insert(schema.companies)
        .values({
          name: comp.name,
          slug: comp.slug,
          email: comp.email,
          status: 'ACTIVE',
        })
        .returning({ id: schema.companies.id });
      companyIds.set(comp.slug, created.id);
    }
  }

  const systemRoles = await db
    .select()
    .from(schema.roles)
    .where(sql`${schema.roles.companyId} IS NULL`);
  const roleIdBySlug = new Map(systemRoles.map((r) => [r.slug, r.id]));

  const assignments = [
    {
      companySlug: 'acme-commerce',
      userEmail: 'owner-a@businessflow.local',
      roleSlug: 'owner',
    },
    {
      companySlug: 'acme-commerce',
      userEmail: 'driver-a@businessflow.local',
      roleSlug: 'driver',
    },
    {
      companySlug: 'beacon-freight',
      userEmail: 'owner-b@businessflow.local',
      roleSlug: 'owner',
    },
  ];

  for (const item of assignments) {
    const companyId = companyIds.get(item.companySlug)!;
    const userId = userIds.get(item.userEmail)!;
    const roleId = roleIdBySlug.get(item.roleSlug)!;

    let [membership] = await db
      .select()
      .from(schema.companyMemberships)
      .where(
        and(
          eq(schema.companyMemberships.companyId, companyId),
          eq(schema.companyMemberships.userId, userId),
        ),
      )
      .limit(1);

    if (!membership) {
      [membership] = await db
        .insert(schema.companyMemberships)
        .values({
          companyId,
          userId,
          status: 'ACTIVE',
          joinedAt: new Date(),
        })
        .returning();
    }

    await db
      .insert(schema.membershipRoles)
      .values({
        companyId,
        membershipId: membership.id,
        roleId,
      })
      .onConflictDoNothing({
        target: [schema.membershipRoles.membershipId, schema.membershipRoles.roleId],
      });
  }
}

async function runCli(): Promise<void> {
  loadEnv();
  const migrationUrl = process.env.MIGRATION_DATABASE_URL;
  if (!migrationUrl) {
    throw new Error('MIGRATION_DATABASE_URL is required to run seed.ts');
  }

  const pool = new Pool({ connectionString: migrationUrl });
  try {
    const db = drizzle(pool, { schema });
    await db.transaction(async (tx) => {
      await seedSystemRbac(tx);
    });
    await seedDevFixtures(db);
    console.log('Seed completed: system RBAC + dev fixtures.');
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  void runCli();
}
