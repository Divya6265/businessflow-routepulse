# API.md

# BusinessFlow + RoutePulse – API Design

| Property | Value |
|---|---|
| Project | BusinessFlow + RoutePulse |
| API Style | REST (NestJS + OpenAPI/Swagger) |
| API Version | v1 |
| Base Path | `/api/v1` |
| Data Format | JSON |
| Authentication | JWT Access Token (`Bearer`) + Rotating Refresh Cookie (`HttpOnly`) |
| Authorization | RBAC (`module.resource.action`) |
| Document Version | 1.2 |
| Status | Approved (MVP + Phase 5 Finance API Specification) |

---

# 1. API Overview

The application exposes REST APIs for the Core Platform, BusinessFlow, RoutePulse, and Finance.

The APIs provide communication between the frontend and backend.

## 1.1 API Goals

- Maintain consistent endpoint structures.
- Provide secure access to application resources.
- Enforce company-level data isolation.
- Validate incoming requests.
- Return consistent responses.
- Support pagination and filtering.
- Support reliable business workflows.
- Maintain backward compatibility where practical.

# 2. API Conventions

## 2.1 Base URL

All APIs use:

/api/v1

Example:

/api/v1/businessflow/products

## 2.2 HTTP Methods

| Method | Purpose |
|---|---|
| GET | Retrieve resources |
| POST | Create resources or execute actions |
| PUT | Replace resources |
| PATCH | Partially update resources |
| DELETE | Delete resources where permitted |

## 2.3 Resource Naming

- Use plural resource names.
- Use lowercase URLs.
- Use hyphens for multiword resource names.
- Avoid exposing internal database implementation details.

Examples:

/api/v1/companies
/api/v1/company-memberships
/api/v1/businessflow/products
/api/v1/routepulse/deliveries

## 2.4 Data Format

Use JSON for request and response bodies.

Content-Type:

application/json

# 3. Authentication and Session APIs

Base path:

/api/v1/auth

Endpoints:

| Method | Endpoint | Purpose |
|---|---|---|
| POST | /register | Register user |
| POST | /login | Authenticate user |
| POST | /logout | End session |
| GET | /me | Get authenticated user |
| POST | /forgot-password | Request password reset |
| POST | /reset-password | Reset password |
| POST | /verify-email | Verify email |
| POST | /refresh | Refresh credentials if the chosen strategy requires it |

Protected endpoints use `Authorization: Bearer <accessToken>` (stateless against CSRF). Cookie-backed auth endpoints (`/api/v1/auth/refresh` and `/api/v1/auth/logout`) must enforce `SameSite=Lax` (or `Strict`) cookies plus `Origin`/`Referer` validation against CSRF.

# 4. Core Platform APIs

## 4.1 Company APIs

Base path:

/api/v1/companies

| Method | Endpoint | Purpose |
|---|---|---|
| POST | / | Create company |
| GET | / | List accessible companies |
| GET | /:companyId | Get company details |
| PATCH | /:companyId | Update company |
| GET | /current | Get active company |
| PATCH | /current | Update active company context |

Company access must be validated against the authenticated user's membership.

## 4.2 Membership APIs

Base path:

/api/v1/companies/:companyId/memberships

| Method | Endpoint | Purpose |
|---|---|---|
| GET | / | List memberships |
| POST | /invitations | Invite member |
| GET | /:membershipId | Get membership |
| PATCH | /:membershipId | Update membership |
| DELETE | /:membershipId | Revoke membership |

## 4.3 User APIs

Base path:

/api/v1/users

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /me | Get current user |
| PATCH | /me | Update profile |
| PATCH | /me/password | Change password |

## 4.4 Role APIs

Base path:

/api/v1/companies/:companyId/roles

| Method | Endpoint | Purpose |
|---|---|---|
| GET | / | List roles |
| POST | / | Create role |
| GET | /:roleId | Get role |
| PATCH | /:roleId | Update role |
| DELETE | /:roleId | Delete role |
| PUT | /:roleId/permissions | Assign permissions |

## 4.5 Permission APIs

Base path:

/api/v1/permissions

| Method | Endpoint | Purpose |
|---|---|---|
| GET | / | List available permissions |

Permission assignment and modification must be restricted to authorized users.

# 5. BusinessFlow APIs

All BusinessFlow endpoints are mounted under `/api/v1/businessflow` and resolve tenant context via the `X-Company-Id` header with authenticated session fallback (`DECISION-006` / `DECISION-007` / `DECISION-008`), validating active membership and `module.resource.action` permissions on every request.

## 5.1 Category APIs

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /categories | List categories |
| POST | /categories | Create category |
| GET | /categories/:id | Get category |
| PATCH | /categories/:id | Update category |
| DELETE | /categories/:id | Delete category |

## 5.2 Product APIs

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /products | List products |
| POST | /products | Create product |
| GET | /products/:id | Get product |
| PATCH | /products/:id | Update product |
| DELETE | /products/:id | Delete product |
| GET | /products/:id/variants | List variants |
| POST | /products/:id/variants | Create variant |
| PATCH | /products/:id/variants/:variantId | Update variant |
| DELETE | /products/:id/variants/:variantId | Delete variant |
| PATCH | /products/:id/default-variant | Change default variant |

> **Design Note — Product & Variant Endpoints:**
> `POST /products` supports creating a product along with its initial variant(s) in a single transaction (and auto-creates one internal default variant when `has_variants = false`). Subsequent updates stay split (`PATCH /products/:id`, `POST/PATCH/DELETE /products/:id/variants/...`, `PATCH /products/:id/default-variant`) so default-variant locks, SKU uniqueness, and inventory/order foreign-key integrity remain atomic and unambiguous.

Default variant changes must validate the product's variant state and be performed transactionally.

## 5.3 Warehouse APIs

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /warehouses | List warehouses |
| POST | /warehouses | Create warehouse |
| GET | /warehouses/:id | Get warehouse |
| PATCH | /warehouses/:id | Update warehouse |
| DELETE | /warehouses/:id | Delete warehouse |

## 5.4 Inventory APIs

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /inventory | List inventory |
| GET | /inventory/:id | Get inventory record |
| GET | /inventory/movements | List stock movements |
| POST | /inventory/adjustments | Adjust stock |
| POST | /inventory/transfers | Create transfer |
| GET | /inventory/transfers | List transfers |
| GET | /inventory/transfers/:id | Get transfer |

Inventory modifications must be validated and recorded through stock movements.

## 5.5 Customer APIs

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /customers | List customers |
| POST | /customers | Create customer |
| GET | /customers/:id | Get customer |
| PATCH | /customers/:id | Update customer |
| DELETE | /customers/:id | Delete customer |

## 5.6 Supplier APIs

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /suppliers | List suppliers |
| POST | /suppliers | Create supplier |
| GET | /suppliers/:id | Get supplier |
| PATCH | /suppliers/:id | Update supplier |
| DELETE | /suppliers/:id | Delete supplier |

## 5.7 Purchase APIs

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /purchase-orders | List purchase orders |
| POST | /purchase-orders | Create purchase order |
| GET | /purchase-orders/:id | Get purchase order |
| PATCH | /purchase-orders/:id | Update purchase order |
| POST | /purchase-orders/:id/confirm | Confirm purchase order |
| POST | /purchase-orders/:id/receive | Receive purchased goods |
| POST | /purchase-orders/:id/cancel | Cancel purchase order |

Receiving goods accepts a `warehouseId` (falling back to the PO's `defaultWarehouseId`), validates same-company ownership, and updates inventory balances and stock movements consistently inside a single transaction.

## 5.8 Sales APIs

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /sales-orders | List sales orders |
| POST | /sales-orders | Create sales order |
| GET | /sales-orders/:id | Get sales order |
| PATCH | /sales-orders/:id | Update sales order |
| POST | /sales-orders/:id/confirm | Confirm sales order |
| POST | /sales-orders/:id/cancel | Cancel sales order |
| GET | /sales-orders/:id/deliveries | List associated deliveries |
| GET | /sales-orders/:id/invoices | List associated Finance invoices (requires `sales.order.view` and `finance.invoice.view`) |

Order creation requires a company-owned `warehouseId`. Order confirmation validates availability and reserves stock against that warehouse transactionally (`DECISION-008`).

## 5.9 BusinessFlow Dashboard API

Base endpoint: `GET /api/v1/businessflow/dashboard`

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /dashboard | Get BusinessFlow KPI dashboard summary for the active company |

- **Permission:** `reports.businessflow.view`
- **Query parameters:**
  - `lowStockThreshold` (optional integer, `0..10000`, default `10`) — flags active stocked variants where `(quantityOnHand - quantityReserved) <= lowStockThreshold`.
  - `recentLimit` (optional integer, `1..10`, default `5`) — caps `lowStockItems`, `recentSalesOrders`, and `recentMovements`.
- **Precision & scoping notes:**
  - Aggregate monetary values (`inventoryValue`, `confirmedSalesValue`, and `recentSalesOrders[].totalAmount`) are returned as exact `NUMERIC(18,2)` decimal strings (e.g., `"0.00"`, `"45.00"`) to avoid floating-point precision loss.
  - Low-stock alerts include only non-deleted `STOCKED` products where the product, variant, and warehouse are all `ACTIVE` and available stock (`quantityOnHand - quantityReserved`) is at or below `lowStockThreshold`.
  - `confirmedSalesValue` sums `totalAmount` across non-`DRAFT`, non-`CANCELLED` sales orders inside the active company.

# 6. RoutePulse APIs

All RoutePulse endpoints use:

/api/v1/routepulse

## 6.1 Driver APIs

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /drivers | List drivers |
| POST | /drivers | Create driver |
| GET | /drivers/:id | Get driver |
| PATCH | /drivers/:id | Update driver |
| DELETE | /drivers/:id | Delete or deactivate driver |

## 6.2 Vehicle APIs

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /vehicles | List vehicles |
| POST | /vehicles | Create vehicle |
| GET | /vehicles/:id | Get vehicle |
| PATCH | /vehicles/:id | Update vehicle |
| DELETE | /vehicles/:id | Delete or deactivate vehicle |

## 6.3 Route APIs

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /routes | List routes |
| POST | /routes | Create route |
| GET | /routes/:id | Get route |
| PATCH | /routes/:id | Update route |
| DELETE | /routes/:id | Delete route |
| GET | /routes/:id/stops | List route stops |
| POST | /routes/:id/stops | Add route stop |
| PATCH | /routes/:id/stops/:stopId | Update stop |
| DELETE | /routes/:id/stops/:stopId | Remove stop |

## 6.4 Delivery APIs

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /deliveries | List deliveries |
| POST | /deliveries | Create delivery (supports optional `Idempotency-Key` header) |
| GET | /deliveries/:id | Get delivery |
| PATCH | /deliveries/:id | Update delivery |
| POST | /deliveries/:id/assign | Assign driver and vehicle |
| POST | /deliveries/:id/start | Start delivery |
| POST | /deliveries/:id/complete | Complete delivery |
| POST | /deliveries/:id/fail | Record failed delivery |
| POST | /deliveries/:id/return | Explicitly return stock from a `FAILED` delivery to a warehouse |
| POST | /deliveries/:id/cancel | Cancel delivery |
| POST | /deliveries/:id/attachments/presign | Generate a tenant-scoped presigned upload URL for delivery evidence |
| POST | /deliveries/:id/proof-of-delivery | Attach uploaded proof-of-delivery evidence |

All delivery operations must validate the delivery lifecycle and assignment permissions.

- `POST /routepulse/deliveries` accepts an optional `Idempotency-Key` header scoped by `(company_id, endpoint, idempotency_key)` to prevent duplicate deliveries on retried requests (replays return the original response; payload mismatches return `409 DUPLICATE_IDEMPOTENCY_KEY`).
- `POST /routepulse/deliveries/:id/return` requires `routepulse.delivery.assign`, transitions a `FAILED` delivery to `RETURNED`, and records an explicit `SALE_RETURN` stock movement back to the specified (or sales order) warehouse.
- `POST /routepulse/deliveries/:id/attachments/presign` requires `routepulse.delivery.update_status` and issues a short-lived, tenant-scoped S3/MinIO presigned `PUT` URL before attaching the uploaded `fileId` via `POST /routepulse/deliveries/:id/proof-of-delivery`.

## 6.5 RoutePulse Dashboard API

Base endpoint: `GET /api/v1/routepulse/dashboard`

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /dashboard | Get RoutePulse KPI dashboard summary for the active company |

- **Permission:** `routepulse.report.view`
- **Query parameters:**
  - `recentLimit` (optional integer, `1..10`, default `5`) — caps `actionNeededDeliveries` and `recentDeliveries`.
- **Metric notes:**
  - `completionRatePercent` is nullable (`null` when `DELIVERED + FAILED + RETURNED === 0`); otherwise it equals `round((DELIVERED / (DELIVERED + FAILED + RETURNED)) * 100, 1)`.
  - `actionNeededDeliveries` returns `FAILED`, `PENDING`, and `ASSIGNED` deliveries ordered by priority (`FAILED`, then `PENDING`, then `ASSIGNED`), earliest `deliveryDate`, and creation order.
  - Returns fleet counts (`activeDrivers`, `availableDrivers`, `onDeliveryDrivers`, `activeVehicles`, `vehiclesInTransit`) strictly scoped to the active tenant.

## 6.6 RoutePulse Routes & Stops API

Base endpoint: `/api/v1/routepulse/routes`

| Method | Endpoint | Permission | Purpose |
|---|---|---|---|
| GET | / | `routepulse.route.view` | List delivery routes (supports `status`, `routeDate`, `driverId`, `vehicleId`, `search`, `sortBy`, pagination; `Driver` sees only own assigned routes) |
| POST | / | `routepulse.route.create` | Create a `DRAFT` route with optional driver, vehicle, and initial `deliveryIds` (supports optional `Idempotency-Key` header) |
| GET | /:id | `routepulse.route.view` | Get route details and ordered stops with joined delivery/customer metadata |
| PATCH | /:id | `routepulse.route.update` | Update `name`, `routeDate`, or `notes` while `DRAFT` or `PLANNED` |
| DELETE | /:id | `routepulse.route.delete` | Delete a `DRAFT` route |
| POST | /:id/assign | `routepulse.route.update` | Assign an active driver and vehicle while `DRAFT` or `PLANNED` |
| POST | /:id/stops | `routepulse.route.update` | Add an eligible delivery stop (blocks terminal deliveries and deliveries already on another active route) |
| DELETE | /:id/stops/:stopId | `routepulse.route.update` | Remove a stop while `DRAFT` or `PLANNED` and re-sequence remaining stops `1..N` |
| PUT | /:id/stops/reorder | `routepulse.route.update` | Atomically reorder all stops on a `DRAFT` or `PLANNED` route |
| POST | /:id/plan | `routepulse.route.update` | Transition `DRAFT` → `PLANNED` (requires assigned driver, vehicle, and ≥ 1 stop) |
| POST | /:id/start | `routepulse.route.update` | Transition `PLANNED` → `IN_PROGRESS` (blocks overlapping active `IN_PROGRESS` driver/vehicle routes via partial unique indexes) |
| POST | /:id/complete | `routepulse.route.update` | Transition `IN_PROGRESS` → `COMPLETED` (requires all stops to be in terminal delivery status) |
| POST | /:id/cancel | `routepulse.route.update` | Transition `DRAFT` or `PLANNED` → `CANCELLED` (releases stops for re-planning while preserving history) |

## 6.7 BusinessFlow Returns (RMA) API

Base endpoint: `/api/v1/businessflow/returns`

| Method | Endpoint | Permission | Purpose |
|---|---|---|---|
| GET | / | `sales.return.view` | List customer returns (supports `status`, `salesOrderId`, `customerId`, `search`, `sortBy`, pagination) |
| POST | / | `sales.return.create` | Create a `REQUESTED` RMA from a `PARTIALLY_DELIVERED` or `DELIVERED` sales order (`Idempotency-Key` supported, exact `bigint` totals) |
| GET | /:id | `sales.return.view` | Get return details and line item snapshots |
| POST | /:id/approve | `sales.return.approve` | Approve a `REQUESTED` return (`REQUESTED` → `APPROVED`) |
| POST | /:id/reject | `sales.return.approve` | Reject a `REQUESTED` return (`REQUESTED` → `REJECTED`) |
| POST | /:id/cancel | `sales.return.create` | Cancel a `REQUESTED` or `APPROVED` return |
| POST | /:id/receive | `sales.return.receive` | Receive an `APPROVED` return and post `SALE_RETURN` movements for items with `restock: true` |
| POST | /:id/refund | `sales.return.refund` | Issue a full or partial refund for a `RECEIVED` return (`Idempotency-Key` supported) |

## 6.8 RoutePulse Live GPS Tracking API

Base endpoint: `/api/v1/routepulse/tracking`

| Method | Endpoint | Permission | Purpose |
|---|---|---|---|
| POST | /pings | `routepulse.tracking.submit` | Submit an append-only GPS location ping (`Driver` scoped to own driver profile) |
| GET | /live | `routepulse.tracking.view` | Get latest GPS location for active drivers (`Driver` scoped to own location) |
| GET | /history | `routepulse.tracking.view` | List paginated GPS ping history filtered by `driverId`, `deliveryId`, or `routeId` |

# 7. Finance APIs

All Finance endpoints are mounted under `/api/v1/finance` (plus the cross-module Sales Order lookup at `GET /api/v1/businessflow/sales-orders/:id/invoices`). Every request resolves tenant context via `X-Company-Id` with authenticated session fallback, enforces active company membership and `finance.*` RBAC permissions, and performs all monetary math using exact `NUMERIC(12,2)` / `NUMERIC(18,2)` decimal strings with `bigint` minor units (never floats).

## 7.1 Invoice APIs

| Method | Endpoint | Permission | Purpose |
|---|---|---|---|
| GET | /finance/invoices | `finance.invoice.view` | List customer invoices (supports `status` including computed `OVERDUE`, `customerId`, `salesOrderId`, `from`, `to`, `search`, `sortBy`, pagination) |
| POST | /finance/invoices | `finance.invoice.create` | Create a standalone `DRAFT` invoice |
| POST | /finance/invoices/from-sales-order | `finance.invoice.create` | Create a `DRAFT` invoice from full or partial remaining quantities on an eligible sales order (supports optional `Idempotency-Key` header) |
| GET | /finance/invoices/:id | `finance.invoice.view` | Get invoice details, line item snapshots, and payment history |
| PATCH | /finance/invoices/:id | `finance.invoice.update` | Update a `DRAFT` invoice |
| POST | /finance/invoices/:id/issue | `finance.invoice.issue` | Issue a `DRAFT` invoice into `ISSUED` (supports optional `Idempotency-Key` header) |
| POST | /finance/invoices/:id/void | `finance.invoice.void` | Void a `DRAFT` or unpaid `ISSUED` invoice (rejected when active payments exist) |
| GET | /finance/sales-orders/:salesOrderId/invoiceable-items | `finance.invoice.view` | Get ordered, already-invoiced, and remaining invoiceable line item quantities for a sales order |
| GET | /businessflow/sales-orders/:id/invoices | `sales.order.view` + `finance.invoice.view` | List Finance invoices linked to a sales order (`Sales Staff` lacks `finance.*` and receives `403`) |

> **Effective Status Note:** Persisted invoice statuses are `DRAFT`, `ISSUED`, `PARTIALLY_PAID`, `PAID`, and `VOID`. API responses also expose `effectiveStatus` and `isOverdue`, computing `OVERDUE` dynamically for `ISSUED` or `PARTIALLY_PAID` invoices whose `dueDate` is strictly earlier than the current UTC date.

## 7.2 Payment APIs

| Method | Endpoint | Permission | Purpose |
|---|---|---|---|
| GET | /finance/payments | `finance.payment.view` | List invoice payments (supports `invoiceId`, `status`, `paymentMethod`, `from`, `to`, `search`, `sortBy`, pagination) |
| POST | /finance/payments | `finance.payment.create` | Record a full or partial payment against an `ISSUED` or `PARTIALLY_PAID` invoice (supports optional `Idempotency-Key` header; rejects overpayments) |
| GET | /finance/payments/:id | `finance.payment.view` | Get payment details |
| POST | /finance/payments/:id/void | `finance.payment.void` | Void a recorded payment (with optional `reason`) and recompute invoice paid/due balance and status |

## 7.3 Expense Category APIs

| Method | Endpoint | Permission | Purpose |
|---|---|---|---|
| GET | /finance/expense-categories | `finance.expense.view` | List expense categories (supports `status`, `search`, `sortBy`, pagination) |
| POST | /finance/expense-categories | `finance.category.manage` | Create an expense category |
| PATCH | /finance/expense-categories/:id | `finance.category.manage` | Update or deactivate an expense category |
| DELETE | /finance/expense-categories/:id | `finance.category.manage` | Soft-delete an expense category while preserving historical expense labels |

## 7.4 Expense APIs

| Method | Endpoint | Permission | Purpose |
|---|---|---|---|
| GET | /finance/expenses | `finance.expense.view` | List expenses (supports `status`, `categoryId`, `from`, `to`, `search`, `sortBy`, pagination) |
| POST | /finance/expenses | `finance.expense.create` | Create a `DRAFT` expense |
| GET | /finance/expenses/:id | `finance.expense.view` | Get expense details and receipt metadata (including short-lived presigned `downloadUrl` when a receipt is attached) |
| PATCH | /finance/expenses/:id | `finance.expense.update` | Update a `DRAFT` expense |
| POST | /finance/expenses/:id/record | `finance.expense.record` | Transition a `DRAFT` expense to `RECORDED` so it counts toward P&L totals |
| POST | /finance/expenses/:id/void | `finance.expense.void` | Void a `DRAFT` or `RECORDED` expense (with optional `reason`), excluding it from P&L totals |
| POST | /finance/expenses/:id/receipt/presign | `finance.expense.update` | Generate a tenant-scoped S3/MinIO presigned `PUT` upload URL for an expense receipt (`image/png`, `image/jpeg`, `image/webp`, `application/pdf`, max 10 MB) |
| POST | /finance/expenses/:id/receipt | `finance.expense.update` | Attach an uploaded receipt `fileId` to an expense after completing the presigned `PUT` upload |

## 7.5 Finance Dashboard API

Base endpoint: `GET /api/v1/finance/dashboard`

| Method | Endpoint | Permission | Purpose |
|---|---|---|---|
| GET | /finance/dashboard | `finance.report.view` | Get P&L summary (accrual and cash basis), AR outstanding totals, aging buckets, overdue invoices, recent payments, and recent expenses |

- **Query parameters:**
  - `from` / `to` (optional ISO `YYYY-MM-DD` dates; `to >= from`) — scopes period metrics (`totalInvoiced`, `totalCollected`, `totalRecordedExpenses`, `netProfitAccrual`, `netProfitCash`).
  - `recentLimit` (optional integer, `1..10`, default `5`) — caps `topOverdueInvoices`, `recentPayments`, and `recentExpenses`.
- **Precision & metric notes:**
  - `netProfitAccrual` (`Total Invoiced − Recorded Expenses`) and `netProfitCash` (`Total Collected − Recorded Expenses`) are returned as signed `NUMERIC(18,2)` decimal strings (e.g., `"35.00"`, `"-450.00"`; never `"-0.00"`).
  - `arAging` groups point-in-time open receivables (`ISSUED` and `PARTIALLY_PAID`) into `current`, `days1To30`, `days31To60`, `days61To90`, and `days90Plus`.

## 7.6 Billing & Subscriptions API

Base endpoint: `/api/v1/billing`

| Method | Endpoint | Permission | Purpose |
|---|---|---|---|
| GET | /billing/plans | `billing.subscription.view` | List active SaaS subscription plans (`starter`, `growth`, `enterprise`) |
| GET | /billing/subscription | `billing.subscription.view` | Get active company subscription and live resource quota usage (`users`, `warehouses`, `drivers`); lazily creates a 14-day `TRIALING` subscription if missing |
| POST | /billing/subscription/change-plan | `billing.subscription.manage` | Switch company plan & billing cycle (`MONTHLY` / `YEARLY`, Owner-only) |
| POST | /billing/subscription/cancel | `billing.subscription.manage` | Schedule subscription cancellation at period end (Owner-only) |
| POST | /billing/subscription/resume | `billing.subscription.manage` | Resume a subscription scheduled for cancellation (Owner-only) |
| POST | /billing/razorpay/order | `billing.subscription.manage` | Create a Razorpay checkout order for upgrading/changing plan (exact `bigint` minor units) |
| POST | /billing/razorpay/verify | `billing.subscription.manage` | Verify HMAC-SHA256 Razorpay payment signature (`timingSafeEqual`) and activate plan |
| POST | /billing/razorpay/webhook | Public (HMAC-SHA256 verified) | Handle `payment.captured`, `order.paid`, and `payment.failed` Razorpay webhook events |

# 8. Cross-Module Integration APIs

Cross-module operations should be coordinated through internal application services.

They do not necessarily require public HTTP endpoints.

Example workflow:

1. BusinessFlow confirms a sales order.
2. BusinessFlow makes the order eligible for delivery.
3. RoutePulse validates the request through an agreed module interface.
4. RoutePulse creates the delivery.
5. RoutePulse manages delivery assignments and completion.
6. BusinessFlow receives delivery status updates.

The integration must support:
- Company ownership validation.
- Order eligibility validation.
- Partial deliveries.
- Duplicate prevention.
- Reliable status synchronization.
- Failure recovery.

# 9. Request and Response Standards

## 9.1 Successful Response

Example:

{
  "success": true,
  "data": {
    "id": "uuid",
    "name": "Example Product"
  }
}

## 9.2 Error Response

Example:

{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The supplied information is invalid.",
    "details": []
  }
}

Error responses must not expose sensitive implementation details.

### Standard Business Error Codes

| Code | HTTP | Meaning |
|---|---|---|
| `VALIDATION_ERROR` | 422 | Request schema or field constraint failure |
| `UNAUTHENTICATED` | 401 | Missing, expired, or invalid credentials/token |
| `TENANT_ACCESS_DENIED` | 403 | User lacks active membership or `company_id` access |
| `PERMISSION_DENIED` | 403 | User lacks required `module.resource.action` permission |
| `RESOURCE_NOT_FOUND` | 404 | Record does not exist within the active company |
| `INSUFFICIENT_STOCK` | 409 | Available stock is lower than requested reservation/transfer |
| `INVALID_STATUS_TRANSITION` | 409 | Requested state change violates lifecycle rules |
| `DEFAULT_VARIANT_REQUIRED` | 409 | Deleting/deactivating default variant without replacement |
| `CONFLICTING_ASSIGNMENT` | 409 | Driver or vehicle has a conflicting active delivery |
| `DUPLICATE_IDEMPOTENCY_KEY` | 409 | Same `Idempotency-Key` reused with a different payload |

### Idempotency (`Idempotency-Key`)

Critical retry-prone endpoints (`POST /api/v1/businessflow/sales-orders/:id/confirm`, `POST /api/v1/businessflow/purchase-orders/:id/receive`, `POST /api/v1/routepulse/deliveries`, `POST /api/v1/finance/invoices/from-sales-order`, `POST /api/v1/finance/invoices/:id/issue`, `POST /api/v1/finance/payments`) accept an optional `Idempotency-Key` header (1–128 ASCII chars matching `[A-Za-z0-9._-]+`; UUID recommended) persisted in the RLS-protected `idempotency_keys` table scoped by `(company_id, endpoint, idempotency_key)` inside the same database transaction. Replaying the same key with an identical request payload returns the original response safely; reusing the same key with a different payload returns `409 DUPLICATE_IDEMPOTENCY_KEY`; concurrent duplicate requests synchronize safely without duplicating stock movements, deliveries, invoices, or payments.

## 9.3 HTTP Status Codes

| Code | Meaning |
|---|---|
| 200 | Successful request |
| 201 | Resource created |
| 204 | Successful request without response body |
| 400 | Invalid request |
| 401 | Unauthenticated |
| 403 | Forbidden |
| 404 | Resource not found |
| 409 | Business or resource conflict |
| 422 | Validation failure |
| 429 | Rate limit exceeded |
| 500 | Internal server error |

Use a consistent distinction between malformed requests, validation errors and business conflicts.

# 10. Pagination, Filtering and Sorting

List endpoints should support server-side pagination.

Example:

GET /api/v1/businessflow/products?page=1&limit=20

Filtering example:

GET /api/v1/businessflow/products?status=ACTIVE

Sorting example:

GET /api/v1/businessflow/products?sortBy=created_at&order=desc

Requirements:
- Validate pagination parameters (`page >= 1`, `1 <= limit <= 100`, default `limit = 20`).
- Validate sorting fields against an explicit allowlist per resource.
- Apply `company_id` filters before returning results.
- Return pagination metadata:

```json
{
  "success": true,
  "data": [],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 0,
    "totalPages": 0
  }
}
```

# 11. Authentication and Authorization

All protected endpoints require authenticated access.

The backend must verify:
- User authentication.
- Active company membership.
- Required permission.
- Resource ownership.
- Valid business state.

Frontend permission checks must never replace backend authorization.

Use secure session handling, CSRF protection where applicable, and appropriate rate limits.

# 12. Tenant Context

Company-owned API requests must execute within an authorized tenant context.

Rules:
- Resolve the active company from authenticated membership.
- Validate company membership.
- Never trust arbitrary company IDs from request bodies.
- Apply tenant filters to database queries.
- Validate all related resources against the same company.
- Prevent cross-tenant information leakage.

# 13. Validation and Error Handling

Every API endpoint must validate external input.

Validation should include:
- Required fields.
- Data types.
- Field lengths.
- Numeric ranges.
- Valid enum values.
- Related resource ownership.
- Business rule constraints.

Use consistent error codes and response structures.

# 14. API Documentation & Runtime Hardening

Use OpenAPI/Swagger to document APIs (mounted at `/api/docs`).

Documentation should include:
- Endpoint descriptions.
- HTTP methods.
- Authentication requirements.
- Permission requirements.
- Request schemas.
- Response schemas.
- Error responses.
- Example requests.
- Example responses.

Runtime hardening applied in `apps/api`:
- **`SWAGGER_ENABLED` toggle:** Optional boolean env var (`'true' | 'false'`). Defaults to `true` in `development`/`test` and `false` in `NODE_ENV=production` so OpenAPI docs are disabled by default in production unless explicitly enabled.
- **Disabled `X-Powered-By`:** Express's `x-powered-by` header is disabled on startup.
- **Baseline HTTP security headers:** All API responses set `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: same-site`, and `Permissions-Policy: camera=(), microphone=(), geolocation=()`. When `NODE_ENV=production`, `Strict-Transport-Security: max-age=31536000; includeSubDomains` is also set.
- **Graceful shutdown hooks:** `app.enableShutdownHooks()` is enabled so database pools and background workers drain cleanly on termination signals.
- **Production CORS check:** Wildcard `CORS_ORIGIN=*` is rejected at startup when `NODE_ENV=production` because credentialed cookies are enabled.

# 15. API Testing

Automated tests should cover:

- Authentication.
- Authorization.
- Tenant isolation.
- Request validation.
- Response structures.
- Pagination.
- Business rules.
- Transaction failures.
- Cross-module integration.
- Error handling.

# 16. API Design Rules

1. Use consistent REST conventions.
2. Keep controllers thin.
3. Keep business logic in application and domain layers.
4. Validate all external input.
5. Enforce authorization on the backend.
6. Enforce tenant isolation.
7. Use consistent response and error structures.
8. Use transactions for critical operations.
9. Avoid unnecessary public endpoints for internal module communication.
10. Document all significant API changes.
