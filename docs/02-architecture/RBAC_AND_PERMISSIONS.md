# RBAC and Permissions Architecture

## 1. Overview

BusinessFlow + RoutePulse uses Role-Based Access Control (RBAC) to manage user access across the platform.

RBAC determines what actions a user can perform based on their assigned role within a tenant.

The authorization system must support:

- Multiple users per tenant.
- Multiple tenants per user.
- Different roles across different tenants.
- Custom roles and permissions.
- Module-level access control.
- Action-level permissions.
- Platform-level administration separate from tenant administration.

All authorization decisions must respect the multi-tenancy architecture defined in MULTI_TENANCY.md.

## 2. RBAC Architecture

The authorization system consists of:

- Users
- Tenants
- Memberships
- Roles
- Permissions
- Role Permissions

### Relationships

- A user can belong to multiple tenants.
- A tenant can have multiple users.
- Each membership can have one or more assigned roles, depending on the authorization model.
- A role can contain multiple permissions.
- A permission can belong to multiple roles.

For the initial implementation, each membership will have one primary role. The design should allow multiple role assignments in the future if required.

## 3. Initial System Roles

### Owner

The tenant owner has complete administrative control over their company.

Permissions:
- Manage company settings.
- Manage users and memberships.
- Create and manage roles.
- Assign permissions.
- Access all business modules.
- Access financial information.
- Manage integrations.
- View all company reports.

The owner cannot access another tenant's data.

### Admin

Manages day-to-day company administration.

Permissions:
- Manage users.
- Manage business settings.
- Manage products and inventory.
- Manage customers and suppliers.
- Manage sales and purchases.
- Manage delivery operations.
- Access authorized reports.

Sensitive ownership and billing operations may remain owner-only.

### Manager

Oversees business operations.

Permissions:
- View operational dashboards.
- Manage assigned business modules.
- View sales and inventory.
- Manage operational activities.
- Access authorized reports.
- Read-only Finance access (`finance.invoice.view`, `finance.payment.view`, `finance.expense.view`, `finance.report.view`). Managers cannot create, update, issue, record, or void Finance records or manage expense categories.

### Accountant

Manages financial operations.

Permissions:
- Full Finance & Accounting permissions (all 15 `finance.*` permissions: invoices, payments, expenses, expense categories, and finance reports).
- Read-only operational access (`settings.company.view`, `notifications.notification.view`, `customers.customer.view`, `suppliers.supplier.view`, `sales.order.view`, `purchases.order.view`, `reports.businessflow.view`, `routepulse.delivery.view`, `routepulse.report.view`, `audit.log.view`).

### Inventory Manager

Manages inventory operations.

Permissions:
- Manage products and variants.
- Manage categories.
- Manage warehouses.
- Manage stock adjustments.
- Manage stock transfers.
- View inventory reports.

### Sales Staff

Manages sales operations.

Permissions:
- View authorized products.
- Manage customers.
- Create sales orders.
- View assigned sales records.
- View authorized warehouses (required when selecting `warehouse_id` on Sales Orders).

`Sales Staff` does **not** hold any `finance.*` permissions and cannot access Finance endpoints or `GET /api/v1/businessflow/sales-orders/:id/invoices` (which requires both `sales.order.view` and `finance.invoice.view`).

### Purchase Staff

Manages purchasing operations.

Permissions:
- Manage suppliers.
- Create purchase orders.
- Record goods received.
- View purchase records.

### Warehouse Staff

Manages warehouse operations.

Permissions:
- View assigned warehouse inventory.
- Record stock movements.
- Process goods received.
- Process goods dispatched.
- View relevant inventory records.

### Delivery Manager

Manages RoutePulse delivery operations.

Permissions:
- Manage drivers.
- Manage vehicles.
- Create delivery assignments.
- Manage delivery routes.
- Monitor shipments.
- View delivery reports.

### Driver

Manages assigned delivery activities.

Permissions:
- View assigned deliveries.
- View delivery details.
- Update delivery status.
- Record delivery proof.
- Submit delivery notes.
- View assigned route information.

Drivers must not access unrelated company financial or administrative information.

## 4. Permission Naming Convention

Permissions must follow a consistent naming convention.

Format:

module.resource.action

Examples:

- products.product.view
- products.product.create
- products.product.update
- products.product.delete
- inventory.stock.view
- inventory.stock.adjust
- sales.order.create
- sales.order.approve
- sales.order.cancel
- sales.return.view
- sales.return.create
- sales.return.approve
- sales.return.receive
- sales.return.refund
- purchases.order.create
- purchases.order.approve
- purchases.order.receive
- purchases.order.cancel
- routepulse.delivery.view
- routepulse.delivery.assign
- routepulse.delivery.update_status
- routepulse.route.view
- routepulse.route.create
- routepulse.route.update
- routepulse.route.delete
- routepulse.tracking.view
- routepulse.tracking.submit
- routepulse.driver.manage
- routepulse.vehicle.manage
- reports.businessflow.view
- routepulse.report.view
- finance.invoice.view
- finance.invoice.create
- finance.invoice.update
- finance.invoice.issue
- finance.invoice.void
- finance.payment.view
- finance.payment.create
- finance.payment.void
- finance.expense.view
- finance.expense.create
- finance.expense.update
- finance.expense.record
- finance.expense.void
- finance.category.manage
- finance.report.view
- settings.company.update
- billing.subscription.view
- billing.subscription.manage
- users.membership.manage
- roles.permission.manage

## 5. Module Structure

### BusinessFlow

Categories & Products:
- View, create, update, and delete categories (`products.category.*`)
- View, create, update, and soft-delete products & variants (`products.product.*`)

Inventory & Warehouses:
- View inventory balances and stock movements (`inventory.stock.view`)
- Adjust stock (`inventory.stock.adjust`)
- Transfer stock (`inventory.stock.transfer`)
- View, create, update, and deactivate warehouses (`inventory.warehouse.*`)

Sales:
- View sales orders (`sales.order.view`)
- Create and update draft sales orders (`sales.order.create`, `sales.order.update`; `Sales Staff` also requires `inventory.warehouse.view` to select `warehouse_id`)
- Confirm and cancel sales orders (`sales.order.approve`, `sales.order.cancel`)

Purchases:
- View purchase orders (`purchases.order.view`)
- Create and update draft purchase orders (`purchases.order.create`, `purchases.order.update`)
- Approve, receive, and cancel purchase orders (`purchases.order.approve`, `purchases.order.receive`, `purchases.order.cancel`)

Customers & Suppliers:
- View, create, update, and soft-delete customers (`customers.customer.*`)
- View, create, update, and soft-delete suppliers (`suppliers.supplier.*`)

Reporting:
- View BusinessFlow operational reports (`reports.businessflow.view`)

### Finance & Accounting

Invoices:
- View invoices and invoiceable sales order items (`finance.invoice.view`)
- Create standalone or sales-order-linked draft invoices (`finance.invoice.create`)
- Update draft invoices (`finance.invoice.update`)
- Issue draft invoices (`finance.invoice.issue`)
- Void draft or unpaid issued invoices (`finance.invoice.void`)

Payments:
- View invoice payments (`finance.payment.view`)
- Record full or partial invoice payments (`finance.payment.create`)
- Void recorded payments (`finance.payment.void`)

Expenses & Categories:
- View expenses and expense categories (`finance.expense.view`)
- Create draft expenses (`finance.expense.create`)
- Update draft expenses and upload/attach receipts (`finance.expense.update`)
- Record draft expenses into P&L totals (`finance.expense.record`)
- Void draft or recorded expenses (`finance.expense.void`)
- Create, update, and soft-delete expense categories (`finance.category.manage`)

Reporting:
- View Finance P&L overview and AR aging reports (`finance.report.view`)

#### Phase 5 Finance Role Grant Matrix

| Role | Finance Permissions Granted |
|---|---|
| `Owner` | All 15 `finance.*` permissions |
| `Admin` | All 15 `finance.*` permissions (`Admin` only excludes `roles.permission.manage`) |
| `Accountant` | All 15 `finance.*` permissions + read-only operational permissions |
| `Manager` | Read-only: `finance.invoice.view`, `finance.payment.view`, `finance.expense.view`, `finance.report.view` |
| `Sales Staff` | None (cannot hit `/api/v1/finance/*` or `/api/v1/businessflow/sales-orders/:id/invoices`) |
| `Inventory Manager`, `Purchase Staff`, `Warehouse Staff`, `Delivery Manager`, `Driver` | None |

### RoutePulse

Drivers:
- View drivers
- Create drivers
- Update drivers
- Deactivate drivers

Vehicles:
- View vehicles
- Create vehicles
- Update vehicles
- Deactivate vehicles

Routes:
- View routes (`routepulse.route.view`; `Driver` scoped to own assigned routes)
- Create draft routes (`routepulse.route.create`)
- Update route metadata, assign driver/vehicle, manage/reorder stops, and transition lifecycle (`routepulse.route.update`)
- Delete draft routes (`routepulse.route.delete`)

Deliveries:
- View deliveries
- Create deliveries
- Assign deliveries
- Update delivery status
- Cancel deliveries
- View delivery history

Tracking:
- View tracking information
- Submit tracking events
- View delivery proof

## 6. Custom Roles

Each tenant can create custom roles.

Examples:
- Senior Sales Executive
- Junior Accountant
- Regional Manager
- Warehouse Supervisor
- Fleet Supervisor

Custom roles must:

- Belong to a specific tenant.
- Have a unique name within that tenant.
- Contain explicitly assigned permissions.
- Be assignable only to memberships within the same tenant.
- Be editable by authorized administrators.

System-defined roles must have protected definitions and controlled modification rules.

## 7. Database Design

Required entities:

### roles

- `id`
- `company_id` (nullable for global system roles)
- `name`
- `slug`
- `description`
- `is_system`
- `created_at`
- `updated_at`

### permissions

- `id`
- `key` (unique 3-part key: `module.resource.action`)
- `module`
- `resource`
- `action`
- `description`
- `created_at`

### role_permissions

- `id`
- `role_id`
- `permission_id`
- `created_at`

### membership_roles

- `id`
- `company_id`
- `membership_id`
- `role_id`
- `created_at`

The `company_memberships` table connects users to companies.

Database constraints must ensure that company-specific roles can only be assigned within their owning company.

Global system roles and permissions must be protected from unauthorized modification.

## 8. Authorization Flow

Every protected request must follow this process:

1. Authenticate the user.
2. Identify the active tenant.
3. Verify active tenant membership.
4. Retrieve the user's assigned roles.
5. Resolve the roles into permissions.
6. Check the required permission.
7. Validate resource ownership and tenant scope.
8. Execute the requested operation.
9. Return only authorized data.

Authorization must be enforced on the backend.

Frontend permission checks are only for controlling UI visibility and user experience.

## 9. Resource-Level Authorization

Module-level permissions alone are insufficient.

The system must also support resource-level restrictions.

Examples:

- Sales staff can access only assigned sales records if restricted by policy.
- Warehouse staff can access only their assigned warehouses.
- Drivers can access only their assigned deliveries.
- Managers can access records within their permitted operational scope.

Resource ownership and assignment must be checked independently of role permissions.

## 10. Permission Management

Authorized administrators can:

- Create custom roles.
- Update custom roles.
- Assign permissions to roles.
- Assign roles to memberships.
- Remove roles from memberships.
- View role assignments.

Restrictions:

- A tenant cannot modify another tenant's roles.
- A tenant cannot assign global platform permissions.
- A user cannot grant permissions they are not authorized to delegate.
- The last active tenant owner must not be accidentally removed or demoted.
- Role changes must be audited.

## 11. Platform Administration

Platform administrators are separate from tenant users.

Platform-level permissions may include:

- Manage tenants.
- Suspend tenants.
- Reactivate tenants.
- View platform health.
- Manage subscription configurations.
- Manage platform-level settings.

Platform administration must not automatically expose tenant business data.

Any exceptional support access must be explicitly authorized and audited.

## 12. Security Requirements

- Deny access by default.
- Validate permissions on every protected backend operation.
- Never trust frontend-provided role or permission information.
- Enforce tenant isolation alongside authorization.
- Prevent privilege escalation.
- Prevent cross-tenant role assignment.
- Validate resource ownership.
- Audit sensitive permission changes.
- Invalidate permission caches after role updates.
- Protect owner-level permissions.
- Use secure authorization checks for background jobs and APIs.

## 13. Authorization Testing

Automated tests must cover:

- Users cannot access modules without permissions.
- Users cannot access another tenant's resources.
- Users cannot assign unauthorized permissions.
- Custom roles work correctly.
- Role changes take effect correctly.
- Drivers cannot access unassigned deliveries.
- Warehouse staff cannot access unauthorized warehouses.
- Suspended memberships cannot access tenant resources.
- The last tenant owner cannot be accidentally removed.
- Platform administration remains separate from tenant administration.

## 14. Architectural Decisions

| Decision | Approach |
|---|---|
| Authorization Model | RBAC |
| Permission Key Format | `module.resource.action` |
| Custom Roles | Supported (company-scoped) |
| Company-Specific Roles | Supported (`company_id` required) |
| Global System Roles | Supported (`company_id IS NULL`) |
| Membership | Company-scoped (`company_memberships`) |
| Resource-Level Authorization | Supported |
| Default Access | Deny |
| Authorization Enforcement | Backend (NestJS Guards + Policies) |
| Permission Auditing | Required |

## 15. Non-Negotiable Principles

- Every permission belongs to a defined resource and action.
- Every tenant-specific role belongs to one tenant.
- Users receive permissions through authorized role assignments.
- Frontend checks never replace backend authorization.
- Tenant isolation must always be enforced.
- Resource-level access must be checked where applicable.
- Privilege escalation must be prevented.
- Sensitive authorization changes must be audited.