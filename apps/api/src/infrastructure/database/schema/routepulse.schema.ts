import { sql } from 'drizzle-orm';
import {
  check,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { productVariants } from './businessflow-catalog.schema';
import { salesOrderItems, salesOrders } from './businessflow-orders.schema';
import { companies } from './companies.schema';
import { files } from './files.schema';
import { users } from './users.schema';

export const drivers = pgTable(
  'drivers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    name: varchar('name', { length: 160 }).notNull(),
    email: varchar('email', { length: 255 }),
    phone: varchar('phone', { length: 40 }),
    licenseNumber: varchar('license_number', { length: 80 }),
    status: varchar('status', { length: 32 }).notNull().default('ACTIVE'),
    availabilityStatus: varchar('availability_status', { length: 32 })
      .notNull()
      .default('AVAILABLE'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    unique('drivers_company_id_id_uq').on(table.companyId, table.id),
    uniqueIndex('drivers_company_license_uq')
      .on(table.companyId, table.licenseNumber)
      .where(sql`${table.deletedAt} IS NULL AND ${table.licenseNumber} IS NOT NULL`),
    index('drivers_company_status_idx').on(table.companyId, table.status),
    index('drivers_company_availability_idx').on(table.companyId, table.availabilityStatus),
    index('drivers_company_deleted_idx').on(table.companyId, table.deletedAt),
  ],
);

export const vehicles = pgTable(
  'vehicles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    registrationNumber: varchar('registration_number', { length: 60 }).notNull(),
    vehicleType: varchar('vehicle_type', { length: 60 }).notNull(),
    capacity: varchar('capacity', { length: 80 }),
    status: varchar('status', { length: 32 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    unique('vehicles_company_id_id_uq').on(table.companyId, table.id),
    uniqueIndex('vehicles_company_registration_uq')
      .on(table.companyId, table.registrationNumber)
      .where(sql`${table.deletedAt} IS NULL`),
    index('vehicles_company_status_idx').on(table.companyId, table.status),
    index('vehicles_company_deleted_idx').on(table.companyId, table.deletedAt),
  ],
);

export const deliveries = pgTable(
  'deliveries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    salesOrderId: uuid('sales_order_id').notNull(),
    deliveryNumber: varchar('delivery_number', { length: 60 }).notNull(),
    deliveryDate: date('delivery_date', { mode: 'string' }).notNull(),
    status: varchar('status', { length: 32 }).notNull().default('PENDING'),
    deliveryAddressSnapshot: text('delivery_address_snapshot').notNull(),
    recipientName: varchar('recipient_name', { length: 160 }),
    recipientPhone: varchar('recipient_phone', { length: 40 }),
    notes: text('notes'),
    failureReason: text('failure_reason'),
    dispatchedAt: timestamp('dispatched_at', { withTimezone: true }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    returnedAt: timestamp('returned_at', { withTimezone: true }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('deliveries_company_id_id_uq').on(table.companyId, table.id),
    unique('deliveries_company_delivery_number_uq').on(table.companyId, table.deliveryNumber),
    foreignKey({
      columns: [table.companyId, table.salesOrderId],
      foreignColumns: [salesOrders.companyId, salesOrders.id],
      name: 'deliveries_company_so_fk',
    }).onDelete('restrict'),
    index('deliveries_company_status_idx').on(table.companyId, table.status),
    index('deliveries_company_so_idx').on(table.companyId, table.salesOrderId),
    index('deliveries_company_created_idx').on(table.companyId, table.createdAt),
  ],
);

export const deliveryItems = pgTable(
  'delivery_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    deliveryId: uuid('delivery_id').notNull(),
    salesOrderItemId: uuid('sales_order_item_id').notNull(),
    productVariantId: uuid('product_variant_id').notNull(),
    productNameSnapshot: varchar('product_name_snapshot', { length: 160 }).notNull(),
    skuSnapshot: varchar('sku_snapshot', { length: 80 }).notNull(),
    quantity: integer('quantity').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.companyId, table.deliveryId],
      foreignColumns: [deliveries.companyId, deliveries.id],
      name: 'delivery_items_company_delivery_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.companyId, table.salesOrderItemId],
      foreignColumns: [salesOrderItems.companyId, salesOrderItems.id],
      name: 'delivery_items_company_so_item_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.companyId, table.productVariantId],
      foreignColumns: [productVariants.companyId, productVariants.id],
      name: 'delivery_items_company_variant_fk',
    }).onDelete('restrict'),
    check('delivery_items_qty_pos_chk', sql`${table.quantity} > 0`),
    index('delivery_items_company_delivery_idx').on(table.companyId, table.deliveryId),
    index('delivery_items_company_so_item_idx').on(table.companyId, table.salesOrderItemId),
  ],
);

export const deliveryAssignments = pgTable(
  'delivery_assignments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    deliveryId: uuid('delivery_id').notNull(),
    driverId: uuid('driver_id').notNull(),
    vehicleId: uuid('vehicle_id').notNull(),
    assignedAt: timestamp('assigned_at', { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    status: varchar('status', { length: 32 }).notNull().default('ASSIGNED'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.companyId, table.deliveryId],
      foreignColumns: [deliveries.companyId, deliveries.id],
      name: 'delivery_assignments_company_delivery_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.companyId, table.driverId],
      foreignColumns: [drivers.companyId, drivers.id],
      name: 'delivery_assignments_company_driver_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.companyId, table.vehicleId],
      foreignColumns: [vehicles.companyId, vehicles.id],
      name: 'delivery_assignments_company_vehicle_fk',
    }).onDelete('restrict'),
    uniqueIndex('delivery_assignments_active_driver_uq')
      .on(table.companyId, table.driverId)
      .where(sql`${table.status} = 'IN_TRANSIT'`),
    uniqueIndex('delivery_assignments_active_vehicle_uq')
      .on(table.companyId, table.vehicleId)
      .where(sql`${table.status} = 'IN_TRANSIT'`),
    index('delivery_assignments_company_delivery_idx').on(table.companyId, table.deliveryId),
    index('delivery_assignments_company_driver_idx').on(table.companyId, table.driverId),
    index('delivery_assignments_company_vehicle_idx').on(table.companyId, table.vehicleId),
  ],
);

export const proofOfDelivery = pgTable(
  'proof_of_delivery',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    deliveryId: uuid('delivery_id').notNull(),
    receivedBy: varchar('received_by', { length: 160 }).notNull(),
    recipientSignatureFileId: uuid('recipient_signature_file_id'),
    notes: text('notes'),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }).notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('proof_of_delivery_company_delivery_uq').on(table.companyId, table.deliveryId),
    foreignKey({
      columns: [table.companyId, table.deliveryId],
      foreignColumns: [deliveries.companyId, deliveries.id],
      name: 'proof_of_delivery_company_delivery_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.companyId, table.recipientSignatureFileId],
      foreignColumns: [files.companyId, files.id],
      name: 'proof_of_delivery_company_signature_file_fk',
    }).onDelete('restrict'),
  ],
);

export const deliveryAttachments = pgTable(
  'delivery_attachments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    deliveryId: uuid('delivery_id').notNull(),
    fileId: uuid('file_id').notNull(),
    attachmentType: varchar('attachment_type', { length: 40 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('delivery_attachments_company_delivery_file_uq').on(
      table.companyId,
      table.deliveryId,
      table.fileId,
    ),
    foreignKey({
      columns: [table.companyId, table.deliveryId],
      foreignColumns: [deliveries.companyId, deliveries.id],
      name: 'delivery_attachments_company_delivery_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.companyId, table.fileId],
      foreignColumns: [files.companyId, files.id],
      name: 'delivery_attachments_company_file_fk',
    }).onDelete('restrict'),
    index('delivery_attachments_company_delivery_idx').on(table.companyId, table.deliveryId),
  ],
);

export const routes = pgTable(
  'routes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    routeNumber: varchar('route_number', { length: 60 }).notNull(),
    name: varchar('name', { length: 160 }).notNull(),
    routeDate: date('route_date', { mode: 'string' }).notNull(),
    status: varchar('status', { length: 32 }).notNull().default('DRAFT'),
    driverId: uuid('driver_id'),
    vehicleId: uuid('vehicle_id'),
    notes: text('notes'),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('routes_company_id_id_uq').on(table.companyId, table.id),
    unique('routes_company_route_number_uq').on(table.companyId, table.routeNumber),
    foreignKey({
      columns: [table.companyId, table.driverId],
      foreignColumns: [drivers.companyId, drivers.id],
      name: 'routes_company_driver_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.companyId, table.vehicleId],
      foreignColumns: [vehicles.companyId, vehicles.id],
      name: 'routes_company_vehicle_fk',
    }).onDelete('restrict'),
    check(
      'routes_status_chk',
      sql`${table.status} IN ('DRAFT', 'PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')`,
    ),
    uniqueIndex('routes_active_driver_uq')
      .on(table.companyId, table.driverId)
      .where(sql`${table.status} = 'IN_PROGRESS' AND ${table.driverId} IS NOT NULL`),
    uniqueIndex('routes_active_vehicle_uq')
      .on(table.companyId, table.vehicleId)
      .where(sql`${table.status} = 'IN_PROGRESS' AND ${table.vehicleId} IS NOT NULL`),
    index('routes_company_status_idx').on(table.companyId, table.status),
    index('routes_company_date_idx').on(table.companyId, table.routeDate),
    index('routes_company_driver_idx').on(table.companyId, table.driverId),
    index('routes_company_vehicle_idx').on(table.companyId, table.vehicleId),
  ],
);

export const routeStops = pgTable(
  'route_stops',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    routeId: uuid('route_id').notNull(),
    deliveryId: uuid('delivery_id').notNull(),
    stopSequence: integer('stop_sequence').notNull(),
    estimatedArrivalAt: timestamp('estimated_arrival_at', { withTimezone: true }),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('route_stops_company_route_delivery_uq').on(
      table.companyId,
      table.routeId,
      table.deliveryId,
    ),
    foreignKey({
      columns: [table.companyId, table.routeId],
      foreignColumns: [routes.companyId, routes.id],
      name: 'route_stops_company_route_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.companyId, table.deliveryId],
      foreignColumns: [deliveries.companyId, deliveries.id],
      name: 'route_stops_company_delivery_fk',
    }).onDelete('restrict'),
    check('route_stops_sequence_pos_chk', sql`${table.stopSequence} > 0`),
    index('route_stops_company_route_seq_idx').on(
      table.companyId,
      table.routeId,
      table.stopSequence,
    ),
    index('route_stops_company_delivery_idx').on(table.companyId, table.deliveryId),
  ],
);

export const locationPings = pgTable(
  'location_pings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    driverId: uuid('driver_id').notNull(),
    deliveryId: uuid('delivery_id'),
    routeId: uuid('route_id'),
    latitude: doublePrecision('latitude').notNull(),
    longitude: doublePrecision('longitude').notNull(),
    accuracyMeters: doublePrecision('accuracy_meters'),
    speedKph: doublePrecision('speed_kph'),
    headingDegrees: doublePrecision('heading_degrees'),
    notes: text('notes'),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.companyId, table.driverId],
      foreignColumns: [drivers.companyId, drivers.id],
      name: 'location_pings_company_driver_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.companyId, table.deliveryId],
      foreignColumns: [deliveries.companyId, deliveries.id],
      name: 'location_pings_company_delivery_fk',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.companyId, table.routeId],
      foreignColumns: [routes.companyId, routes.id],
      name: 'location_pings_company_route_fk',
    }).onDelete('set null'),
    check('location_pings_lat_chk', sql`${table.latitude} >= -90 AND ${table.latitude} <= 90`),
    check('location_pings_lng_chk', sql`${table.longitude} >= -180 AND ${table.longitude} <= 180`),
    check(
      'location_pings_acc_chk',
      sql`${table.accuracyMeters} IS NULL OR ${table.accuracyMeters} >= 0`,
    ),
    check('location_pings_speed_chk', sql`${table.speedKph} IS NULL OR ${table.speedKph} >= 0`),
    check(
      'location_pings_heading_chk',
      sql`${table.headingDegrees} IS NULL OR (${table.headingDegrees} >= 0 AND ${table.headingDegrees} <= 360)`,
    ),
    index('location_pings_company_driver_time_idx').on(
      table.companyId,
      table.driverId,
      table.recordedAt,
    ),
    index('location_pings_company_delivery_time_idx').on(
      table.companyId,
      table.deliveryId,
      table.recordedAt,
    ),
    index('location_pings_company_route_time_idx').on(
      table.companyId,
      table.routeId,
      table.recordedAt,
    ),
  ],
);
