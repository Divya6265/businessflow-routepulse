# Multi-Tenancy Architecture

## 1. Overview

BusinessFlow is a multi-tenant SaaS platform that allows multiple companies to manage their business operations independently.

The platform combines:

- BusinessFlow — Business management, products, inventory, sales, purchases, customers, suppliers, and reporting.
- RoutePulse — Delivery management, route planning, driver assignment, shipment tracking, and delivery operations.

Each registered company is treated as an independent tenant.

Multiple tenants share the same application infrastructure and database, but their business data must remain logically isolated.

## 2. Multi-Tenancy Strategy

We will use a shared database and shared schema architecture.

### Architecture

- One PostgreSQL database.
- One shared database schema.
- Shared tables across all tenants (companies).
- Each company-owned record contains a `company_id`.
- Company-specific queries must always be scoped by `company_id`.
- Database-level Row-Level Security (RLS) provides an additional isolation layer.

### Example

| ID | Company ID | Product Name |
|---|---|---|
| 1 | company_A | Laptop |
| 2 | company_A | Keyboard |
| 3 | company_B | Monitor |
| 4 | company_B | Mouse |

Company A must never access Company B's records, and vice versa.

## 3. Tenant Identification

Every tenant is identified by a unique UUID.

Example:

- tenant_A: `550e8400-e29b-41d4-a716-446655440000`
- tenant_B: `660e8400-e29b-41d4-a716-446655440000`

The tenant context must be established from the authenticated user's authorized membership.

Never trust a tenant ID supplied directly by the frontend without verifying authorization.

## 4. Tenant Data Ownership

The following entities must belong to a tenant:

### BusinessFlow Modules

- Products
- Product Variants
- Categories
- Warehouses
- Inventory
- Stock Movements
- Inventory Transfers
- Customers
- Suppliers
- Sales Orders & Sales Order Items
- Purchase Orders & Purchase Order Items
- *(Phase 2: Brands, Units of Measurement, Payments, Expenses, Tax Records, Invoices, Returns, Advanced Reports)*

### RoutePulse Modules

- Drivers
- Vehicles
- Deliveries
- Delivery Items
- Delivery Assignments
- Proof of Delivery & Delivery Attachments
- *(Phase 2: Routes, Route Stops, Live Tracking Events)*

Every company-owned entity must include a `company_id` column.

## 5. Tenant Membership and User Access

A user may belong to one or multiple companies.

We will use the following entities:

### Companies (`companies`)

Stores company (tenant) information.

Important fields:
- `id`
- `name`
- `slug`
- `status`
- `created_at`
- `updated_at`

### Users (`users`)

Stores user account information.

Important fields:
- `id`
- `name`
- `email`
- `password_hash`
- `created_at`
- `updated_at`

### Company Memberships (`company_memberships`)

Connects users to companies. Roles are linked via `membership_roles` (see `DATABASE.md` and `RBAC_AND_PERMISSIONS.md`).

Important fields:
- `id`
- `company_id`
- `user_id`
- `status`
- `joined_at`
- `created_at`
- `updated_at`

A user must have an active membership to access a tenant.

The currently selected tenant is maintained as part of the authenticated application context.

## 6. Tenant Roles and Permissions

Each tenant manages its own users, roles, and permissions.

Initial roles:

- Owner
- Admin
- Manager
- Accountant
- Inventory Manager
- Sales Staff
- Purchase Staff
- Warehouse Staff
- Delivery Manager
- Driver

Permissions must be checked at the application level.

A role belonging to one tenant must not automatically grant permissions in another tenant.

Platform-level administration must be separate from tenant-level administration.

## 7. Tenant Isolation Rules

The following rules are mandatory:

1. Every company-owned database record must have a `company_id`.
2. Every company-scoped query must enforce company ownership.
3. Users must have an active membership before accessing company resources.
4. The backend must derive company context from authenticated and authorized membership information.
5. Frontend company selection is not an authorization mechanism.
6. Users must not access another company's records by changing resource IDs.
7. Related records must belong to the same company.
8. Background jobs (`pg-boss`) must execute with an explicit `company_id` context.
9. File uploads and downloads must be company-scoped.
10. Cache keys (when caching is introduced) must include `company_id`.
11. WebSocket connections and events (when introduced) must be company-scoped.
12. API responses must never expose another company's data.

## 8. Database-Level Isolation

PostgreSQL Row-Level Security (RLS) can be used as an additional protection layer.

For tenant-owned tables:

- Enable RLS.
- Create policies for SELECT, INSERT, UPDATE, and DELETE.
- Set the tenant context within each database transaction.
- Ensure application database roles cannot bypass RLS.
- Use transaction-local tenant settings to prevent context leakage through connection pooling.

Example concept:

```sql
ALTER TABLE products ENABLE ROW LEVEL SECURITY;

CREATE POLICY company_isolation_policy
ON products
USING (
    company_id = current_setting('app.current_company_id', true)::uuid
)
WITH CHECK (
    company_id = current_setting('app.current_company_id', true)::uuid
);
```

The application must establish the tenant context within a transaction before executing tenant-scoped queries.

RLS must be tested carefully, including behavior when tenant context is missing.

## 9. Database Constraints

Tenant ownership must also be enforced through database constraints.

Examples:

- Use composite unique constraints where uniqueness is tenant-specific.
- Use composite foreign keys for relationships between tenant-owned entities.
- Ensure related records share the same tenant_id.
- Prevent duplicate tenant-specific business identifiers.

Example:

```sql
UNIQUE (company_id, sku)
```

For company-owned relationships, prefer composite foreign keys such as:

```sql
FOREIGN KEY (company_id, category_id)
REFERENCES categories (company_id, id)
```

This prevents records from referencing entities belonging to another company.

## 10. Tenant-Aware Application Architecture

Tenant identification and authorization must be centralized.

Expected request lifecycle:

1. User authenticates.
2. Backend identifies the user.
3. Backend validates the selected tenant.
4. Backend verifies active tenant membership.
5. Backend establishes the tenant context.
6. Authorization checks the user's role and permissions.
7. Business logic executes within the tenant context.
8. Database queries operate within the tenant boundary.
9. Response contains only authorized tenant data.

Tenant isolation must not be implemented independently in every controller.

It should be enforced through shared middleware, authorization services, database access patterns, and RLS where enabled.

## 11. Tenant-Aware Files and Storage

All tenant-specific files must be isolated.

Example storage structure:

```text
storage/
├── tenants/
│   ├── tenant_A/
│   │   ├── invoices/
│   │   ├── products/
│   │   └── delivery-proofs/
│   └── tenant_B/
│       ├── invoices/
│       ├── products/
│       └── delivery-proofs/
```

File access must always verify tenant ownership.

Knowing a file URL or storage path must not grant access.

## 12. Tenant-Aware Background Jobs

Background jobs must carry an explicit tenant context.

Examples:

- Inventory recalculation
- Sales report generation
- Invoice generation
- Delivery assignment processing
- Route optimization
- Shipment status updates
- Scheduled notifications

Every job must validate the tenant context before accessing tenant-owned resources.

A job must never accidentally reuse another tenant's context.

## 13. Tenant Lifecycle

### Tenant Registration

1. User registers.
2. System creates a tenant.
3. System creates the initial owner membership.
4. Tenant receives default roles and permissions.
5. Owner can configure company settings.

### Tenant Suspension

- Suspended tenants cannot access normal business operations.
- Existing data must remain preserved.
- Background jobs and integrations must respect tenant status.

### Tenant Deactivation

- Tenant access is disabled.
- Data retention and deletion must follow the platform's defined policies.
- Permanent deletion must require an explicit and controlled process.

## 14. Tenant Isolation Testing

Tenant isolation is a critical security requirement.

Tests must cover:

- Tenant A cannot read Tenant B's products.
- Tenant A cannot update Tenant B's sales.
- Tenant A cannot delete Tenant B's inventory.
- Tenant A cannot access another tenant's customers.
- Tenant A cannot access another tenant's delivery records.
- Tenant A cannot access another tenant's files.
- Users without active membership cannot access tenant resources.
- Switching tenants updates the application context correctly.
- Background jobs cannot leak tenant context.
- Missing tenant context fails securely.
- RLS prevents unauthorized cross-tenant database access.

These tests must be automated wherever possible.

## 15. Architectural Decisions

| Decision | Selected Approach |
|---|---|
| Database | PostgreSQL 16 (via Drizzle ORM) |
| Database Strategy | Shared Database |
| Schema Strategy | Shared Schema |
| Tenant Identification | UUID |
| Tenant Ownership Column | `company_id` |
| User Membership | Many-to-Many (`company_memberships`) |
| Authorization | RBAC (`roles`, `permissions`, `membership_roles`) |
| Tenant Isolation | NestJS context/guards + Drizzle scoping + Composite FKs |
| Database Security | PostgreSQL RLS (`SET LOCAL app.current_company_id`) |
| File Isolation | Company-scoped S3/MinIO keys + signed URLs |
| Background Jobs | `pg-boss` with explicit `company_id` context |

## 16. Non-Negotiable Principles

- Tenant isolation is a security requirement, not an optional feature.
- No tenant-owned data may exist without tenant ownership.
- Never trust frontend-provided tenant identifiers.
- Never rely exclusively on frontend authorization.
- Never execute tenant-specific jobs without tenant context.
- Never allow cross-tenant relationships.
- Tenant isolation must be tested continuously.
- Platform administration and tenant administration must remain separate.

All modules in BusinessFlow and RoutePulse must follow this multi-tenancy architecture.