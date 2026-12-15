# BUSINESS_RULES.md
# BusinessFlow + RoutePulse — Business Rules

## 1. Purpose

This document defines the business rules and operational constraints for the BusinessFlow + RoutePulse platform.

All backend services, API endpoints, database operations, and frontend workflows must follow these rules.

Business rules must be enforced on the backend. Frontend validation is only for improving user experience and must not be treated as the source of truth.

---

## 2. General Rules

1. Every business operation must execute within an authenticated company context.
2. Users must only access records belonging to companies they are authorized to access.
3. Users must have the required permissions before performing protected actions.
4. Important business operations must be auditable.
5. Records referenced by historical transactions should generally be deactivated or archived instead of permanently deleted.
6. Monetary values must use appropriate decimal precision and must not rely on floating-point arithmetic.
7. Quantities must use appropriate precision based on the product's unit of measurement.
8. Business operations involving multiple related records must be transactional.
9. Invalid workflow transitions must be rejected by the backend.
10. Repeated requests must not accidentally create duplicate business transactions.

---

## 3. Company and User Rules

### Company

- A company represents an isolated tenant in the platform.
- Each company owns its business records.
- A company can have multiple users.
- A user can belong to multiple companies if the membership model supports it.
- Company-specific settings must not leak between tenants.

### Membership

- Users access company data through an active company membership.
- Only active memberships can access company resources.
- Removing a user's membership must revoke access to that company's resources.
- A user must explicitly operate within an authorized company context.

### Roles and Permissions

- Permissions determine which operations a user can perform.
- UI visibility does not replace backend authorization.
- Permissions must be checked on every protected backend operation.
- Company-specific roles and assignments must not grant access to another company.

---

## 4. Product Rules

### Product Creation

A product should contain:

- Product name.
- SKU or product code, where required.
- Category, where applicable.
- Description, where applicable.
- Pricing information.
- Active or inactive status.
- Variant configuration.

Product identifiers must be unique within the appropriate company scope.

### Product Status

- Active products can be used in new business transactions.
- Inactive products should not be selectable for new transactions.
- Existing historical transactions must remain readable if a product becomes inactive.
- A product referenced by historical transactions should not be permanently deleted.

### Product Variants

A product may have one or more variants depending on its configuration.

Each variant should have:

- Variant name or attribute combination.
- SKU.
- Pricing information where applicable.
- Active or inactive status.
- Default designation.

#### Default Variant Rules

For a product configured to require variants:

1. Exactly one active variant must be the default.
2. An inactive variant cannot be the default.
3. A product cannot be left without an active default variant.
4. The current default variant cannot be deleted or deactivated without selecting a valid replacement in the same operation.
5. Replacing a default variant must be atomic.
6. The backend must prevent concurrent operations from producing multiple defaults or no default.
7. A variant referenced by historical transactions should generally be deactivated rather than permanently deleted.

For a product configured as simple (`has_variants = false`), the backend automatically creates and maintains **one internal default variant** (`is_default = true`) synchronized with the product's SKU and pricing. This guarantees that `inventory`, `stock_movements`, `purchase_order_items`, and `sales_order_items` always reference a valid `product_variant_id` without null special cases.

---

## 5. Category Rules

- Categories belong to a company unless global categories are explicitly supported.
- Category names should be unique within their intended scope.
- A category referenced by products should not be deleted without handling those references.
- Deactivated categories should not be available for new product assignments.
- Existing products may retain their historical category reference.

---

## 6. Inventory Rules

### Stock Quantities

Inventory must distinguish between:

- On-hand quantity: physical quantity recorded in inventory.
- Reserved quantity: quantity allocated to outstanding commitments, if reservation is implemented.
- Available quantity: quantity available for new commitments.

Where reservations are used:

`Available Quantity = On-hand Quantity - Reserved Quantity`

The backend must prevent available inventory from becoming negative unless the company explicitly enables backorders or negative stock (disabled in MVP).

- Stock and order line quantities use integer units in MVP (schema kept extensible for future fractional units).
- Multi-row inventory locks (`SELECT ... FOR UPDATE`) for transfers, order confirmation, and cancellation must be acquired in deterministic sorted UUID order to prevent deadlocks.
- Financial totals and unit prices (`NUMERIC(12, 2)`) must use exact decimal / scaled minor-unit arithmetic in backend services rather than JavaScript binary floating-point numbers.

### Stock Adjustments

- Inventory changes must be recorded as stock movements.
- Each adjustment must have a reason.
- The adjustment must record the affected product, variant, warehouse, quantity change, user, and timestamp.
- Directly overwriting stock quantities without recording a movement is not allowed.
- Stock adjustments must be transactional.

### Warehouses

- Inventory must belong to a company-owned warehouse or an explicitly supported location.
- Warehouse references must belong to the same company as the inventory record.
- A warehouse with historical stock movements should be deactivated or archived rather than permanently deleted.

### Stock Transfers

If warehouse transfers are implemented:

1. A transfer must identify its source and destination warehouses.
2. Both warehouses must belong to the same company.
3. The source must have sufficient available stock unless negative stock is allowed.
4. A transfer must not create or destroy stock.
5. Transfer operations must be auditable and transactional.

---

## 7. Customer Rules

- Customers belong to a company.
- Customer records must be isolated by company.
- Customer contact information should be validated where practical.
- Customers referenced by historical sales orders should not be permanently deleted.
- Deactivated customers should not be selectable for new transactions unless explicitly allowed.

---

## 8. Supplier Rules

- Suppliers belong to a company.
- Supplier records must be isolated by company.
- Suppliers referenced by historical purchase records should not be permanently deleted.
- Deactivated suppliers should not be selectable for new purchases unless explicitly allowed.

---

## 9. Sales Order Rules

### Order Creation

A sales order should contain:

- Order number.
- Customer.
- Target warehouse (`warehouse_id`, required and belonging to the same company; per-line warehouse allocation is not supported in MVP).
- Order items.
- Product and variant references.
- Quantity (integer in MVP).
- Unit price (`NUMERIC(12, 2)`).
- Discount and tax information where applicable.
- Order total.
- Order status.
- Creation details.

The order number must be unique within the appropriate company scope.

### Order Items

- Each order item must reference a valid product and, where applicable, a valid variant.
- Product and variant references must belong to the same company as the order.
- Historical item descriptions and prices must be preserved as transaction snapshots.
- Changes to current product information must not rewrite historical order values.

### Order Confirmation

- Draft orders may be edited.
- Confirmation must validate the order and its items.
- Once confirmed, changes to important commercial details must follow an explicit amendment or cancellation workflow.
- If stock reservation is implemented, confirmation must reserve the required quantities transactionally.
- The order must not reserve more stock than is available unless backorders are allowed.

### Finalized Sales Order Lifecycle

```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> CONFIRMED : Confirm (reserves stock)
    DRAFT --> CANCELLED : Cancel
    CONFIRMED --> PROCESSING : Delivery created / picking
    CONFIRMED --> CANCELLED : Cancel (releases stock if no active delivery)
    PROCESSING --> PARTIALLY_DELIVERED : Partial delivery completed
    PROCESSING --> DELIVERED : All items delivered
    PARTIALLY_DELIVERED --> DELIVERED : Remaining items delivered
```

- Valid transitions must be enforced atomically on the backend.
- Confirmed orders (`CONFIRMED` and beyond) cannot have items or prices directly edited; changes require cancelling (when no `IN_TRANSIT`/`DELIVERED` delivery exists) and creating a new order.

### Cancellation

- Cancellation must follow permission and lifecycle rules.
- Any stock reservation associated with the order must be released.
- Cancellation must not silently delete the order or its history.
- If a delivery has already been created or started, the cancellation workflow must coordinate with RoutePulse.

---

## 10. Purchase Order Rules

### Purchase Creation

A purchase order should contain:

- Supplier.
- Optional `default_warehouse_id` (belonging to the same company).
- Order number.
- Purchase items.
- Product and variant references.
- Quantities (integer in MVP).
- Unit costs (`NUMERIC(12, 2)`).
- Taxes and discounts where applicable.
- Total amount.
- Status.

### Receiving Stock

If purchase receiving is implemented:

- Stock increases only when goods are recorded as received against a validated company-owned receiving `warehouse_id` (specified on the receipt request or defaulting to `purchase_orders.default_warehouse_id`).
- Partial receipts must be supported (`received_quantity` tracked per item); different partial receipts may target different company warehouses.
- Received quantities must not exceed ordered quantities unless over-receiving is explicitly allowed (blocked in MVP).
- Each receipt must create auditable `PURCHASE_RECEIPT` stock movements in the same transaction.
- Repeated receipt requests with `Idempotency-Key` must return the original response without duplicating stock (and reject mismatched payloads with `409`).

### Finalized Purchase Order Lifecycle

```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> CONFIRMED : Confirm PO
    DRAFT --> CANCELLED : Cancel
    CONFIRMED --> PARTIALLY_RECEIVED : Receive partial qty
    CONFIRMED --> RECEIVED : Receive full qty
    PARTIALLY_RECEIVED --> RECEIVED : Receive remaining qty
```

- Partial receipts are supported (`received_quantity` tracked per item); over-receiving above ordered quantity is blocked in MVP.

---

## 11. Delivery Rules — RoutePulse

### Delivery Creation

A delivery should reference:

- The originating sales order.
- The customer and delivery address.
- Delivery items and quantities.
- Delivery status.
- Assignment information where available.

A delivery must belong to the same company as its originating sales order.

Delivery creation must not duplicate the same order allocation because of repeated requests.

### Delivery Allocation

Before implementation, choose and document the allocation model:

- **Single delivery per order:** one delivery contains all deliverable order items.
- **Multiple deliveries per order:** an order can be split into multiple deliveries, with allocated quantities tracked per order item.

If multiple deliveries are supported:

- Allocated quantities must not exceed ordered quantities.
- Each delivery item must identify the originating order item.
- Remaining quantities must be calculated reliably.
- Allocation must be transactional.

### Driver and Vehicle Assignment

- A driver must belong to the same company as the delivery.
- A vehicle must belong to the same company as the delivery.
- Inactive drivers and vehicles cannot receive new assignments.
- Assignment must respect availability and scheduling constraints once those rules are defined.
- Assignment changes must be auditable.

### Finalized Delivery Lifecycle

```mermaid
stateDiagram-v2
    [*] --> PENDING
    PENDING --> ASSIGNED : Assign driver & vehicle
    PENDING --> CANCELLED : Cancel delivery
    ASSIGNED --> IN_TRANSIT : Start delivery
    ASSIGNED --> CANCELLED : Cancel delivery
    IN_TRANSIT --> DELIVERED : Complete + POD
    IN_TRANSIT --> FAILED : Record failure reason
    FAILED --> ASSIGNED : Reschedule / reassign
    FAILED --> RETURNED : Explicit warehouse return reconciliation
```

Only valid transitions are allowed.

### Delivery Completion

A delivery may be marked delivered only when the required completion information has been recorded.

Depending on configuration, this may include:

- Delivery timestamp.
- Recipient name.
- Proof of delivery.
- Delivery notes.
- Location evidence, if supported.

The system must preserve delivery history and the identity of the user who recorded the outcome.

### Failed Delivery

A failed delivery must include a failure reason.

The application must define what happens next, such as:

- Rescheduling.
- Reassignment.
- Returning goods to a warehouse.
- Marking the delivery as requiring manual review.

Do not automatically increase inventory when a delivery fails. The physical return or stock reconciliation process must be explicitly recorded.

---

## 12. Driver and Vehicle Rules

### Drivers

- Drivers belong to a company.
- Only active drivers can receive new assignments.
- Driver details and assignment history must be preserved.
- A driver must not be assigned to conflicting deliveries if scheduling rules prohibit it.

### Vehicles

- Vehicles belong to a company.
- Vehicle identifiers such as registration numbers should be unique within the company.
- Inactive vehicles cannot receive new assignments.
- Vehicle assignment must respect availability and scheduling constraints once defined.

---

## 13. Cross-Module Rules

BusinessFlow and RoutePulse must operate as separate modules with coordinated workflows.

### Sales Order to Delivery

1. A sales order becomes eligible for delivery according to its status and fulfillment rules.
2. An authorized user initiates delivery creation.
3. RoutePulse creates a delivery referencing the originating sales order.
4. The delivery can be assigned and processed.
5. Delivery status is reflected in the associated BusinessFlow order.

### Consistency

- A delivery must not reference another company's sales order.
- Delivery updates must not overwrite unrelated order information.
- Cross-module operations must be idempotent where retries are possible.
- Important cross-module changes must be auditable.
- If asynchronous events are used, failed event processing must be recoverable.

---

## 14. Audit Rules

Audit important operations, including:

- Company and membership changes.
- Role and permission changes.
- Product and variant changes.
- Stock adjustments and transfers.
- Sales and purchase order transitions.
- Delivery creation and assignment.
- Delivery outcome changes.

Audit records should capture:

- Company context.
- Actor.
- Action.
- Entity type and identifier.
- Timestamp.
- Relevant before-and-after values where appropriate.

Sensitive credentials and secrets must never be written to audit logs.

---

## 15. Concurrency and Idempotency

The backend must account for simultaneous operations.

Examples:

- Two users attempting to reserve the same stock.
- Two users changing the default variant.
- Duplicate delivery creation requests.
- Repeated purchase receipt submissions.
- Simultaneous driver assignments.

Use database transactions, appropriate constraints, locking or other concurrency controls, and idempotency keys where appropriate.

Do not rely on frontend checks to prevent race conditions.

---

## 16. Resolved MVP Business Rules

All MVP decisions are finalized as follows:

| Area | Finalized MVP Rule |
|---|---|
| Product variants | Simple products (`has_variants = false`) auto-create 1 internal default `product_variants` row; multi-variant products require ≥1 active variant with 1 default. |
| Default variant | Manual replacement selection is required in the same request when deleting or deactivating the current default variant (if other active variants exist). |
| Inventory | Negative stock is **disallowed** (`quantity_available >= 0`). |
| Stock reservation | Reserved on Sales Order `CONFIRMED`; released on `CANCELLED`; deducted on dispatch/delivery. |
| Sales orders | Confirmed orders cannot be edited directly (cancel and recreate instead). |
| Purchases | Partial receipts are supported (`PARTIALLY_RECEIVED` → `RECEIVED`); over-receiving is disallowed. |
| Deliveries | Multiple deliveries per sales order are supported (`delivery_items.sales_order_item_id`). |
| Delivery failure | Requires `failure_reason`; allows rescheduling/reassignment or explicit warehouse return (`SALE_RETURN` movement). Inventory never auto-increases on failure. |
| Delivery completion | Mandatory POD fields: `delivered_at` and `received_by`; signature/photo attachments are optional. |
| Driver & vehicle scheduling | Multiple deliveries per day allowed; overlapping active `IN_TRANSIT` assignments are blocked. |
| Returns & Finance | Full customer RMA returns and Finance module (invoices/payments/expenses) are deferred to Phase 2. |

---

## 17. Business Rule Acceptance Criteria

A feature is ready for implementation when:

- Its valid and invalid operations are documented.
- Its lifecycle transitions are defined.
- Its tenant ownership rules are clear.
- Its permission requirements are known.
- Its transactional requirements are identified.
- Its audit requirements are defined.
- Its error cases are understood.
- Its concurrency and retry behavior are considered.

All business rules must be covered by backend tests.