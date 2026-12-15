# DATABASE.md

# BusinessFlow + RoutePulse – Database Design

| Property | Value |
|---|---|
| Project | BusinessFlow + RoutePulse |
| Database | PostgreSQL 16 (via Drizzle ORM) |
| Database Architecture | Shared Database, Shared Schema |
| Tenant Strategy | `company_id` + Composite FKs + PostgreSQL RLS |
| Primary Key Strategy | UUID (`gen_random_uuid()`) |
| Document Version | 1.1 |
| Status | Approved (MVP Database Design) |

---

# 1. Database Overview

The application will use PostgreSQL as its primary relational database.

The database will support three major domains:

1. Core Platform.
2. BusinessFlow.
3. RoutePulse.

All three domains will share the same PostgreSQL database and schema.

The database must maintain clear ownership boundaries between modules while supporting controlled relationships between them.

## 1.1 Database Goals

- Support multiple independent companies.
- Ensure tenant-level data isolation.
- Maintain relational integrity.
- Avoid unnecessary data duplication.
- Support transactional business operations.
- Preserve historical business information.
- Support efficient queries.
- Allow future schema expansion.

# 2. Database Design Principles

## 2.1 Primary Keys

Use UUID primary keys for application entities.

Every entity should have a stable identifier.

## 2.2 Tenant Ownership

Every company-owned record must include company_id.

Platform-level entities such as users and global permissions may exist without company_id.

## 2.3 Foreign Keys

Use foreign keys to maintain relational integrity.

Cross-tenant relationships must be prevented using appropriate composite foreign keys where applicable.

## 2.4 Unique Constraints

Unique constraints must reflect company boundaries.

For example:

A product SKU should be unique within a company, not necessarily across the entire platform.

## 2.5 Timestamps

Important records should include:

- created_at
- updated_at

Use UTC timestamps.

Add deleted_at only where soft deletion is appropriate.

## 2.6 Monetary Values

Use NUMERIC or DECIMAL for monetary values.

Never use floating-point types for financial calculations.

## 2.7 Historical Data

Important business records should preserve historical information.

For example, sales order items must retain the product name, SKU and price applicable when the order was placed.

# 3. Core Platform Database

The Core Platform manages users, companies, memberships, roles and permissions.

## 3.1 users

Stores platform-level user accounts.

Fields:
- id
- name
- email
- password_hash
- status
- email_verified_at
- created_at
- updated_at

Constraints:
- Unique normalized email.
- Password hashes only.
- Account status must be validated.

Users are not directly owned by an individual company.

## 3.2 companies

Stores registered companies.

Fields:
- id
- name
- slug
- email
- phone
- address
- status
- created_at
- updated_at

Constraints:
- Unique company slug.
- Valid company status.

## 3.3 company_memberships

Connects users to companies.

Fields:
- id
- company_id
- user_id
- status
- joined_at
- created_at
- updated_at

Relationships:
- One user can belong to multiple companies.
- One company can have multiple users.
- Each membership belongs to one company and one user.

Constraints:
- Unique company_id and user_id combination.
- Membership status must be validated.

## 3.4 roles

Stores roles.

Fields:
- id
- company_id
- name
- description
- is_system
- created_at
- updated_at

System-wide predefined roles may use a nullable company_id. Company-specific custom roles must belong to a company.

## 3.5 permissions

Stores permission definitions using the canonical `module.resource.action` naming convention (`RBAC_AND_PERMISSIONS.md`).

Fields:
- `id` (`uuid`, PK)
- `key` (`varchar`, unique — e.g. `products.product.view`)
- `module` (`varchar`)
- `resource` (`varchar`)
- `action` (`varchar`)
- `description` (`text`)
- `created_at` (`timestamptz`)

Permission keys must be unique.

Examples:
- `products.product.view`
- `products.product.create`
- `products.product.update`
- `products.product.delete`
- `inventory.stock.view`
- `inventory.stock.adjust`
- `sales.order.create`
- `sales.order.cancel`
- `routepulse.delivery.view`
- `routepulse.delivery.assign`

## 3.6 role_permissions

Connects roles to permissions.

Fields:
- id
- role_id
- permission_id
- created_at

Constraints:
- Unique role_id and permission_id combination.

## 3.7 membership_roles

Assigns roles to company memberships.

Fields:
- id
- company_id
- membership_id
- role_id
- created_at

Constraints:
- Membership and role must belong to the same company unless an explicitly supported global role is being assigned.
- Prevent duplicate role assignments.

## 3.8 audit_logs

Stores important application activities.

Fields:
- id
- company_id
- user_id
- action
- entity_type
- entity_id
- old_values
- new_values
- ip_address
- created_at

Audit records should be append-only for normal application users.

# 4. BusinessFlow Database

BusinessFlow manages products, inventory, customers, suppliers, purchases and sales.

All company-owned records must include company_id.

## 4.1 categories

Fields:
- id
- company_id
- name
- description
- parent_id
- status
- created_at
- updated_at

Relationships:
- A category can have multiple child categories.
- A category belongs to one company.

Constraints:
- Prevent invalid cross-company parent relationships via composite FK `(company_id, parent_id) REFERENCES categories(company_id, id)`.
- Enforce `UNIQUE (company_id, name)` (or case-insensitive unique index on active category names per company).
- Composite `UNIQUE (company_id, id)` supports cross-table composite foreign keys.

## 4.2 products

Fields:
- id
- company_id
- category_id
- name
- description
- product_type
- status
- has_variants
- created_at
- updated_at
- deleted_at

Relationships:
- A product belongs to a company.
- A product may belong to a category.
- A product can have multiple variants.

## 4.3 product_variants

Fields:
- id
- company_id
- product_id
- name
- sku
- barcode
- attributes
- selling_price
- cost_price
- is_default
- status
- created_at
- updated_at
- deleted_at

Relationships:
- A variant belongs to one product.
- A product can have multiple variants.

Constraints:
- Partial unique SKU index per company for non-deleted variants: `UNIQUE (company_id, sku) WHERE deleted_at IS NULL`.
- Partial unique default variant index: `UNIQUE (product_id) WHERE is_default = true AND status = 'ACTIVE' AND deleted_at IS NULL`.
- A product with `has_variants = false` automatically creates and maintains one internal default `product_variants` row so downstream inventory and order tables always reference `product_variant_id`.
- A product with `has_variants = true` must have exactly one active default variant (`is_default = true`); deleting or deactivating it requires selecting an active replacement in the same transaction.
- Composite FK `(company_id, product_id) REFERENCES products(company_id, id)` guarantees variant and product belong to the same company.

Default variant management must be handled transactionally with row-level locking (`SELECT ... FOR UPDATE` on the parent product row).

## 4.4 warehouses

Fields:
- id
- company_id
- name
- code
- address
- status
- created_at
- updated_at

Constraints:
- Warehouse code must be unique within a company (`UNIQUE (company_id, code)`).
- Composite `UNIQUE (company_id, id)` supports composite FKs from `inventory`, `stock_movements`, `inventory_transfers`, `purchase_orders`, and `sales_orders`.

## 4.5 inventory

Stores current stock balances.

Fields:
- id
- company_id
- warehouse_id
- product_variant_id
- quantity_on_hand
- quantity_reserved
- created_at
- updated_at

Relationships:
- A warehouse has multiple inventory records.
- A product variant can have inventory in multiple warehouses.

Constraints:
- Unique `(company_id, warehouse_id, product_variant_id)` combination.
- Composite FKs `(company_id, warehouse_id)` and `(company_id, product_variant_id)` prevent cross-tenant associations.
- Database `CHECK` constraints: `quantity_on_hand >= 0`, `quantity_reserved >= 0`, `quantity_on_hand >= quantity_reserved`.
- Multi-row `SELECT ... FOR UPDATE` acquisitions lock rows in deterministic sorted `(warehouse_id, product_variant_id)` UUID order to prevent deadlocks.

Available quantity:

`quantity_available = quantity_on_hand - quantity_reserved`

## 4.6 stock_movements

Maintains the immutable inventory movement history (`REVOKE UPDATE, DELETE ON stock_movements FROM app_runtime`).

Fields:
- id
- company_id
- warehouse_id
- product_variant_id
- movement_type
- quantity
- reference_type
- reference_id
- notes
- created_by
- created_at

Movement types may include:
- PURCHASE_RECEIPT
- SALE
- SALE_RETURN
- PURCHASE_RETURN
- ADJUSTMENT
- TRANSFER_IN
- TRANSFER_OUT
- RESERVATION
- RELEASE

Rules:
- Every stock change must have an appropriate movement record.
- Stock balance and movement records must be updated consistently.
- Critical inventory operations must use database transactions.

## 4.7 inventory_transfers

Fields:
- id
- company_id
- source_warehouse_id
- destination_warehouse_id
- status
- notes
- created_by
- created_at
- updated_at

Constraints:
- `CHECK (source_warehouse_id <> destination_warehouse_id)`
- Composite FKs `(company_id, source_warehouse_id)` and `(company_id, destination_warehouse_id)` referencing `warehouses(company_id, id)`

## 4.8 inventory_transfer_items

Fields:
- id
- company_id
- transfer_id
- product_variant_id
- quantity
- created_at

Relationships:
- One transfer has multiple items.
- Every transfer item references a product variant.

## 4.9 customers

Fields:
- id
- company_id
- name
- email
- phone
- billing_address
- shipping_address
- status
- created_at
- updated_at
- deleted_at

## 4.10 suppliers

Fields:
- id
- company_id
- name
- email
- phone
- address
- status
- created_at
- updated_at
- deleted_at

# 5. Purchase Management Database

## 5.1 purchase_orders

Fields:
- id
- company_id
- supplier_id
- default_warehouse_id (nullable)
- order_number
- order_date
- expected_date
- status
- subtotal
- tax_amount
- discount_amount
- total_amount
- notes
- created_by
- created_at
- updated_at

Constraints:
- `UNIQUE (company_id, order_number)`
- Composite FKs `(company_id, supplier_id)` and optional `(company_id, default_warehouse_id)` referencing `suppliers` and `warehouses` in the same company.

## 5.2 purchase_order_items

Fields:
- id
- company_id
- purchase_order_id
- product_variant_id
- product_name_snapshot
- sku_snapshot
- quantity
- received_quantity
- unit_cost
- tax_amount
- discount_amount
- total_amount
- created_at
- updated_at

Rules:
- Preserve historical item information.
- Receiving goods should update inventory.
- Partial receiving must be supported if required.
- Purchase order status transitions must be validated.

# 6. Sales Management Database

## 6.1 sales_orders

Fields:
- id
- company_id
- customer_id
- warehouse_id (required `NOT NULL`)
- order_number
- order_date
- status
- subtotal
- tax_amount
- discount_amount
- total_amount
- notes
- created_by
- created_at
- updated_at

Constraints:
- `UNIQUE (company_id, order_number)`
- Composite FKs `(company_id, customer_id)` and `(company_id, warehouse_id)` referencing `customers` and `warehouses` in the same company.

Finalized MVP statuses (`BUSINESS_RULES.md` §9):
- DRAFT
- CONFIRMED
- PROCESSING
- PARTIALLY_DELIVERED
- DELIVERED
- CANCELLED

Final statuses and transitions must be validated against business rules.

## 6.2 sales_order_items

Fields:
- id
- company_id
- sales_order_id
- product_variant_id
- product_name_snapshot
- sku_snapshot
- quantity
- unit_price
- discount_amount
- tax_amount
- total_amount
- created_at
- updated_at

Rules:
- Preserve historical prices and product information.
- Inventory reservation and stock deduction must follow a defined lifecycle.
- Order item quantities must be validated.
- Sales order changes must preserve data consistency.

# 7. RoutePulse Database

RoutePulse manages delivery operations.

## 7.1 drivers

Fields:
- id
- company_id
- name
- email
- phone
- license_number
- status
- availability_status
- created_at
- updated_at
- deleted_at

Driver records must belong to a company.

## 7.2 vehicles

Fields:
- id
- company_id
- registration_number
- vehicle_type
- capacity
- status
- created_at
- updated_at
- deleted_at

Constraints:
- Registration number should be unique within a company.

## 7.3 routes

Fields:
- id
- company_id
- name
- route_date
- status
- start_location
- end_location
- created_by
- created_at
- updated_at

## 7.4 route_stops

Fields:
- id
- company_id
- route_id
- stop_order
- address
- latitude
- longitude
- status
- created_at
- updated_at

Relationships:
- A route has multiple stops.
- Each stop belongs to one route.

## 7.5 deliveries

Fields:
- id
- company_id
- sales_order_id
- delivery_number
- delivery_date
- status
- delivery_address_snapshot
- recipient_name
- recipient_phone
- notes
- created_at
- updated_at

Relationships:
- A delivery references a sales order.
- A sales order can have one or multiple deliveries depending on the partial delivery policy.
- Delivery and sales order must belong to the same company.

Constraints:
- Delivery numbers should be unique within a company.
- Prevent unintended duplicate delivery creation.

## 7.6 delivery_items

Fields:
- id
- company_id
- delivery_id
- sales_order_item_id
- product_variant_id
- product_name_snapshot
- sku_snapshot
- quantity
- created_at
- updated_at

Rules:
- Delivery quantities must not exceed eligible undelivered quantities.
- Delivery items must reference valid sales order items.
- All related records must belong to the same company.

## 7.7 delivery_assignments

Fields:
- id
- company_id
- delivery_id
- driver_id
- vehicle_id
- assigned_at
- started_at
- completed_at
- status
- created_by
- created_at
- updated_at

Rules:
- A driver cannot receive conflicting active assignments.
- A vehicle cannot receive conflicting active assignments.
- Assignment history must be preserved.
- Assignment changes must be auditable.

## 7.8 proof_of_delivery

Fields:
- id
- company_id
- delivery_id
- received_by
- recipient_signature_file_id
- notes
- delivered_at
- created_by
- created_at

## 7.9 delivery_attachments

Fields:
- id
- company_id
- delivery_id
- file_id
- attachment_type
- created_at

# 8. Shared File Management

## 8.1 files

Stores metadata for uploaded files.

Fields:
- id
- company_id
- uploaded_by
- original_name
- storage_key
- mime_type
- file_size
- created_at

Actual file contents should be stored in a dedicated storage system, not directly in PostgreSQL by default.

File access must validate company ownership and resource permissions.

## 8.2 idempotency_keys

Stores transactional API idempotency records (`DECISION-008`) under strict `company_id` RLS (`ENABLE` / `FORCE ROW LEVEL SECURITY`).

Fields:
- id (`uuid` PK)
- company_id (`uuid` NOT NULL FK -> `companies`)
- endpoint (`varchar` NOT NULL)
- idempotency_key (`varchar` NOT NULL)
- request_hash (`varchar` NOT NULL — SHA-256 of canonical request payload)
- response_status (`integer` NOT NULL)
- response_body (`jsonb` NOT NULL)
- created_at (`timestamptz` NOT NULL DEFAULT now())

Constraints:
- `UNIQUE (company_id, endpoint, idempotency_key)`
- Written inside the same PostgreSQL transaction as the mutating business operation (`POST /sales-orders/:id/confirm`, `POST /purchase-orders/:id/receive`, `POST /routepulse/deliveries`).

# 9. Important Database Relationships

Core Platform:

- User → CompanyMembership
- Company → CompanyMembership
- Company → Roles
- Role → RolePermissions
- Permission → RolePermissions
- CompanyMembership → MembershipRoles
- User → AuditLogs

BusinessFlow:

- Company → Products
- Category → Products
- Product → ProductVariants
- Company → Warehouses
- Warehouse → Inventory
- ProductVariant → Inventory
- ProductVariant → StockMovements
- Company → Customers
- Company → Suppliers
- Supplier → PurchaseOrders
- PurchaseOrder → PurchaseOrderItems
- Customer → SalesOrders
- SalesOrder → SalesOrderItems

RoutePulse:

- Company → Drivers
- Company → Vehicles
- Company → Routes
- Route → RouteStops
- SalesOrder → Deliveries
- Delivery → DeliveryItems
- Delivery → DeliveryAssignments
- Driver → DeliveryAssignments
- Vehicle → DeliveryAssignments
- Delivery → ProofOfDelivery
- Delivery → DeliveryAttachments

# 10. Multi-Tenant Database Isolation

Multi-tenancy is a critical database design requirement.

## 10.1 Tenant-Owned Tables

Every tenant-owned table must include company_id.

Examples:
- Products.
- ProductVariants.
- Categories.
- Warehouses.
- Inventory.
- StockMovements.
- InventoryTransfers / InventoryTransferItems.
- Customers.
- Suppliers.
- SalesOrders / SalesOrderItems.
- PurchaseOrders / PurchaseOrderItems.
- IdempotencyKeys.
- Drivers.
- Vehicles.
- Routes.
- Deliveries.
- DeliveryAssignments.

## 10.2 Tenant Consistency

Foreign keys must prevent records from different companies from being associated.

Where appropriate, use composite foreign keys.

Example:

A product variant belonging to Company A must not be referenced by inventory belonging to Company B.

## 10.3 Tenant Access

The application must:
- Resolve company context from authorized membership.
- Scope all tenant queries.
- Validate related resource ownership.
- Prevent unauthorized cross-company access.
- Test tenant isolation across all modules.

## 10.4 Row-Level Security

PostgreSQL Row-Level Security is enabled as defense in depth on all company-owned tables (`MULTI_TENANCY.md` §8):
- Policies compare `company_id = current_setting('app.current_company_id', true)::uuid`.
- Application transactions execute `SET LOCAL app.current_company_id = '<uuid>'` via Drizzle transaction wrappers so connection pooling never leaks context.
- Privileged/background workers (`pg-boss`) explicitly set and validate `company_id` per job payload.

# 11. Database Constraints and Indexing

Important constraints:

- Primary keys on all entities.
- Foreign keys on relational references.
- Unique constraints on company-scoped identifiers.
- NOT NULL on required fields.
- CHECK constraints for valid quantities and numeric values.
- Appropriate status validation.
- Composite foreign keys for tenant consistency.

Important indexes:

- company_id.
- company_id + created_at.
- company_id + status.
- company_id + SKU.
- company_id + order_number.
- company_id + delivery_number.
- company_id + warehouse_id + product_variant_id.

Indexes must be selected based on actual query patterns.

# 12. Transaction Management

Critical operations must use database transactions.

Examples:

## 12.1 Purchase Receiving

1. Validate purchase order.
2. Validate received quantities.
3. Update purchase order items.
4. Update inventory balances.
5. Insert stock movement records.
6. Update purchase order status.
7. Commit transaction.

## 12.2 Sales Order Confirmation

1. Validate order.
2. Validate inventory availability.
3. Reserve or deduct stock according to the selected inventory policy.
4. Update order status.
5. Commit transaction.

## 12.3 Delivery Creation

1. Validate sales order eligibility.
2. Validate undelivered quantities.
3. Create delivery.
4. Create delivery items.
5. Update relevant delivery allocation records.
6. Commit transaction.

## 12.4 Inventory Adjustments

1. Validate adjustment request.
2. Lock or safely update relevant stock balance.
3. Update inventory.
4. Insert stock movement.
5. Commit transaction.

Use appropriate locking and concurrency controls to prevent overselling or inconsistent inventory.

# 13. Data Lifecycle and Deletion

Not all records should be deleted in the same way.

Consider:

- Soft deletion for products, customers and suppliers where historical references must remain valid.
- Restrict deletion of records referenced by completed transactions.
- Preserve completed sales and purchase orders.
- Preserve delivery and assignment history.
- Never delete stock movement history through normal business operations.
- Maintain audit history for important changes.

Define archival and retention policies separately.

# 14. Migration Strategy

All database schema changes must be version-controlled.

Requirements:

- Use migration files.
- Never make undocumented production schema changes.
- Review migrations before applying them.
- Avoid destructive migrations without a recovery plan.
- Use seed data only for initial system configuration and development.
- Keep development and production environments consistent.

# 15. Database Testing

Testing must cover:

- Entity relationships.
- Foreign key constraints.
- Unique constraints.
- Company-level isolation.
- Cross-tenant relationship prevention.
- Transaction rollback.
- Inventory consistency.
- Concurrent stock updates.
- Sales order integrity.
- Delivery allocation integrity.
- Migration correctness.

# 16. Resolved Database Decisions (MVP)

| Topic | Approved MVP Design |
|---|---|
| Primary Keys & Types | `UUID` PKs; `NUMERIC(12, 2)` for currency (exact decimal/minor-unit arithmetic); `INTEGER` for MVP stock quantities (extensible to `NUMERIC(12, 3)` post-MVP); `TIMESTAMPTZ` (UTC) |
| RBAC Model | `roles` (`company_id` nullable for system roles) + `role_permissions` + `membership_roles` (one primary role in MVP UI, join table supports multiple) |
| Simple Products & Variants | Every product has ≥1 `product_variants` row (auto-managed internal default when `has_variants = false`); partial unique index enforces 1 active default per product |
| SKU Deletion Policy | Partial unique index `WHERE deleted_at IS NULL`; soft-deleted SKUs may be reused |
| Inventory & Negative Stock | `quantity_available = quantity_on_hand - quantity_reserved >= 0` enforced by `CHECK` constraints + deterministic sorted UUID `FOR UPDATE` row locking; no negative stock in MVP; append-only `stock_movements` |
| Warehouse Allocation | `sales_orders.warehouse_id` required (`NOT NULL`); `purchase_orders.default_warehouse_id` optional (`NULLABLE`) with per-receipt `warehouse_id` override; no per-line warehouse allocation in MVP |
| Stock Reservation | Reserved on `SalesOrder` `CONFIRMED`, released on `CANCELLED`, deducted on dispatch/delivery |
| Purchase Receiving | Partial receipts supported (`received_quantity` per item, `PARTIALLY_RECEIVED` → `RECEIVED`) |
| Idempotency | Strict RLS `idempotency_keys` table (`UNIQUE (company_id, endpoint, idempotency_key)`) written in the same DB transaction (`409` on payload mismatch) |
| Delivery Allocation | Multiple deliveries per sales order supported via `delivery_items.sales_order_item_id` |
| Driver/Vehicle Conflicts | Multiple deliveries per day allowed; overlapping active `IN_TRANSIT` assignments blocked |
| Outbox & Jobs | Include `outbox_events` table for reliable async side effects alongside `pg-boss` |

# 17. Database Design Rules

The following rules must be followed:

1. Every tenant-owned entity must include company_id.
2. Cross-company relationships must be prevented.
3. All business relationships must have appropriate foreign keys.
4. Financial calculations must use decimal types.
5. Critical business operations must use transactions.
6. Inventory changes must be traceable.
7. Historical transaction data must be preserved.
8. Database migrations must be version-controlled.
9. Avoid unnecessary duplication.
10. Validate all database constraints before implementation.

