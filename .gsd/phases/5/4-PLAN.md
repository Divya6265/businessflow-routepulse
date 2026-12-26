---
phase: 5
plan: 4
wave: 2
depends_on:
  - 1
  - 2
files_modified:
  - apps/api/src/modules/businessflow/orders/sales-orders.service.ts
  - apps/api/src/modules/businessflow/orders/sales-orders.controller.ts
  - apps/api/src/modules/finance/invoices/invoices.dto.ts
  - apps/api/src/modules/finance/invoices/invoices.service.ts
  - apps/api/src/modules/finance/invoices/invoices.controller.ts
  - apps/api/src/modules/finance/invoices/invoices.module.ts
  - apps/api/src/test/integration/finance-invoices.spec.ts
autonomous: true

must_haves:
  truths:
    - "Standalone invoices and Sales Order-linked invoices (partial/remaining allocation per sales_order_item_id) compute totals with exact bigint minor-unit math"
    - "createFromSalesOrder rejects DRAFT and CANCELLED orders (409), locks the SO row FOR UPDATE to prevent concurrent over-invoicing, conserves discount/tax pennies exactly on the final chunk, and supports Idempotency-Key"
    - "Invoices enforce DRAFT -> ISSUED (Idempotency-Key, total > 0) and VOID only when zero ACTIVE payments exist; OVERDUE is computed dynamically in UTC when due_date < today and balance > 0"
    - "SalesOrdersService uses the one-way registerInvoiceReader callback pattern (zero circular module deps) and GET /businessflow/sales-orders/:id/invoices requires both sales.order.view and finance.invoice.view"
  artifacts:
    - "apps/api/src/modules/finance/invoices/invoices.service.ts"
    - "apps/api/src/modules/finance/invoices/invoices.controller.ts"
    - "apps/api/src/modules/finance/invoices/invoices.module.ts"
    - "apps/api/src/test/integration/finance-invoices.spec.ts"
---

# Plan 5.4: Backend Invoices Module (AR, SO Allocation & Lifecycle)

## Objective
Implement the Customer Invoices (AR) sub-module inside `apps/api/src/modules/finance/invoices/`, supporting standalone and Sales Order-linked partial invoicing with `Idempotency-Key`, exact `bigint` minor-unit totals, computed `OVERDUE` status, safe voiding, audit logs, and one-way `SalesOrdersService` reader callback integration.

## Context
Load these files for context:
- packages/shared/src/finance/invoices.schema.ts
- packages/shared/src/common/money.ts
- apps/api/src/infrastructure/database/schema/finance.schema.ts
- apps/api/src/modules/businessflow/orders/sales-orders.service.ts
- apps/api/src/modules/businessflow/orders/sales-orders.controller.ts
- apps/api/src/modules/routepulse/deliveries/deliveries.service.ts (lines 40-110 for reader callback pattern)
- apps/api/src/common/idempotency/idempotency.service.ts
- apps/api/src/modules/audit-logs/audit-logs.service.ts

## Tasks

<task type="auto">
  <name>Add one-way invoice reader hook on SalesOrdersService & Controller</name>
  <files>
    apps/api/src/modules/businessflow/orders/sales-orders.service.ts
    apps/api/src/modules/businessflow/orders/sales-orders.controller.ts
  </files>
  <action>
    Mirror the existing `registerDeliveryReader` / `listDeliveries` pattern in `SalesOrdersService`:
    1. Define `export type SalesOrderInvoiceReader = (companyId: string, salesOrderId: string) => Promise<unknown[]>;`
    2. Add `private invoiceReader?: SalesOrderInvoiceReader;` and `registerInvoiceReader(reader: SalesOrderInvoiceReader): void`.
    3. Add `listInvoices(companyId: string, orderId: string): Promise<unknown[]>`, verifying the sales order exists in `companyId` (`404` if missing), then returning `this.invoiceReader ? this.invoiceReader(companyId, orderId) : []`.
    4. In `SalesOrdersController`, add `@Get(':id/invoices')` guarded by `@RequirePermissions('sales.order.view', 'finance.invoice.view')` calling `this.salesOrdersService.listInvoices(tenant.companyId, id)`.
    AVOID: Importing `FinanceModule` into `BusinessFlowModule` (circular dependency) or omitting `'finance.invoice.view'` from `@RequirePermissions` (would leak invoice data to `Sales Staff`).
  </action>
  <verify>pnpm --filter @workspace/api typecheck</verify>
  <done>One-way reader hook and RBAC-guarded `:id/invoices` endpoint compile cleanly.</done>
</task>

<task type="auto">
  <name>Implement InvoicesModule (DTOs, Service, Controller)</name>
  <files>
    apps/api/src/modules/finance/invoices/invoices.dto.ts
    apps/api/src/modules/finance/invoices/invoices.service.ts
    apps/api/src/modules/finance/invoices/invoices.controller.ts
    apps/api/src/modules/finance/invoices/invoices.module.ts
  </files>
  <action>
    1. `invoices.dto.ts`: Create `nestjs-zod` DTO classes via `createZodDto(...)` for `InvoiceQueryDto`, `CreateInvoiceDto`, `CreateInvoiceFromSalesOrderDto`, `UpdateInvoiceDto`, `VoidInvoiceDto`.
    2. `invoices.service.ts` (`@Injectable() implements OnModuleInit`):
       - Inject `DatabaseService`, `IdempotencyService`, `AuditLogsService`, and `@Optional() SalesOrdersService`.
       - In `onModuleInit()`, call `this.salesOrdersService?.registerInvoiceReader((companyId, salesOrderId) => this.listBySalesOrder(companyId, salesOrderId))`.
       - Add UTC date helper `getTodayIsoUtc()` (`new Date().toISOString().slice(0, 10)`) and status mapper computing `amountDueMinor = totalMinor - paidMinor`, `isOverdue = (status === 'ISSUED' || status === 'PARTIALLY_PAID') && dueDate < todayUtc && amountDueMinor > 0n`, `effectiveStatus = isOverdue ? 'OVERDUE' : status`.
       - `list(companyId, query)`: tenant-scoped filters (`customerId`, `salesOrderId`, `from`, `to`, `search` on `invoiceNumber` or `customerNameSnapshot`, and `status` including `status === 'OVERDUE'` translated in SQL as `status IN ('ISSUED', 'PARTIALLY_PAID') AND due_date < (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date AND (total_amount - amount_paid) > 0`), left-joining `salesOrders` with composite condition `and(eq(salesOrders.companyId, companyId), eq(salesOrders.id, invoices.salesOrderId))` to populate `salesOrderNumber`, paginated with `meta`.
       - `getById(companyId, id)`: full detail with line items, payments (ordered by `createdAt DESC`), `salesOrderNumber` (composite left-join on `salesOrders`) if linked, computed `amountDue`, `isOverdue`, `effectiveStatus`.
       - `getInvoiceableSalesOrderItems(companyId, salesOrderId)`: checks SO exists & status in `INVOICE_ELIGIBLE_SO_STATUSES` (`409` otherwise), returns remaining quantity per `sales_order_item_id` subtracting non-`VOID` `invoice_items`.
       - `create(companyId, userId, input, ipAddress)`: standalone `DRAFT` invoice. Validates active non-deleted customer in company (snapshots name, email, billingAddress), optionally validates `productVariantId`s in company (snapshots SKU if omitted), validates `dueDate >= issueDate`, computes totals using `calculateOrderHeaderTotals`, generates `INV-YYYYMMDD-XXXXXX` if omitted (maps `23505` to `409 CONFLICT`), inserts header + items, records `invoice.created` audit log.
       - `createFromSalesOrder(companyId, userId, input, idempotencyKey, ipAddress)`: wraps in `runInTenantTransaction` + `idempotencyService.execute` (`endpoint: 'POST /api/v1/finance/invoices/from-sales-order'`, `statusCode: 201`). Inside callback:
         - Locks `salesOrders` row with `.for('update')` (`404` if missing, `409 INVALID_STATUS_TRANSITION` if status not in `CONFIRMED | PROCESSING | PARTIALLY_DELIVERED | DELIVERED`).
         - Loads customer snapshot & `salesOrderItems`.
         - Aggregates already-invoiced `quantity`, `discountAmount`, and `taxAmount` from non-`VOID` `invoice_items` per `salesOrderItemId`.
         - If `input.items` omitted, allocates all remaining items with `remainingQty > 0` (if none remain, throws `409 CONFLICT`).
         - Validates requested `quantity <= remainingQty` (`409 CONFLICT` on over-invoicing).
         - Exact `bigint` discount/tax allocation when omitted: final chunk (`quantity === remainingQty`) takes `max(0n, origMinor - allocatedMinor)`; partial chunk takes `(origMinor * BigInt(quantity)) / BigInt(soItem.quantity)`.
         - Validates `discountMinor <= BigInt(quantity) * unitMinor` (`422`), computes totals via `calculateOrderHeaderTotals`, inserts `DRAFT` invoice + items, records `invoice.created_from_sales_order` audit log.
       - `update(companyId, userId, id, input, ipAddress)`: locks invoice `FOR UPDATE`; requires `status === 'DRAFT'` (`409 INVALID_STATUS_TRANSITION` otherwise). Re-validates `dueDate >= issueDate`. If standalone and `items` supplied, replaces items & recomputes totals. If SO-linked and `items` supplied, rejects changing SO items? Allow editing `issueDate`, `dueDate`, `notes` freely; reject `items` modification on SO-linked draft with `409 CONFLICT` (void & recreate to change SO allocation cleanly). Audits `invoice.updated`.
       - `issue(companyId, userId, id, idempotencyKey, ipAddress)`: wraps in `idempotencyService.execute` (`endpoint: 'POST /api/v1/finance/invoices/:id/issue'`, `statusCode: 200`), locks invoice `FOR UPDATE`, verifies `status === 'DRAFT'` (`409`), verifies `parseMoneyToMinorUnits(totalAmount) > 0n` (`422`), verifies at least 1 line item exists (`422`), updates `status = 'ISSUED'`, `issuedAt = new Date()`, audits `invoice.issued`.
       - `voidInvoice(companyId, userId, id, input, ipAddress)`: locks invoice `FOR UPDATE`, verifies `status` in `['DRAFT', 'ISSUED']` (`409` otherwise), checks `payments` for any row with `status = 'ACTIVE'` AND verifies `parseMoneyToMinorUnits(amountPaid) === 0n` (`409 INVALID_STATUS_TRANSITION` if any active payment exists!), updates `status = 'VOID'`, `voidedAt = new Date()`, `voidReason`, audits `invoice.voided`.
    3. `invoices.controller.ts` (`@Controller('finance/invoices')` and `@Controller('finance/sales-orders')` — or put `GET sales-orders/:salesOrderId/invoiceable-items` directly on a clean route `@Controller('finance')` / separate controller inside `invoices.controller.ts` so OpenAPI paths match `/api/v1/finance/invoices/...` and `/api/v1/finance/sales-orders/:salesOrderId/invoiceable-items`):
       - `GET /finance/invoices` (`finance.invoice.view`)
       - `POST /finance/invoices` (`finance.invoice.create`)
       - `POST /finance/invoices/from-sales-order` (`finance.invoice.create`, `@ApiHeader({ name: 'Idempotency-Key', required: false })`)
       - `GET /finance/invoices/:id` (`finance.invoice.view`)
       - `PATCH /finance/invoices/:id` (`finance.invoice.update`)
       - `POST /finance/invoices/:id/issue` (`finance.invoice.issue`, `@HttpCode(200)`, `@ApiHeader({ name: 'Idempotency-Key', required: false })`)
       - `POST /finance/invoices/:id/void` (`finance.invoice.void`, `@HttpCode(200)`)
       - `GET /finance/sales-orders/:salesOrderId/invoiceable-items` (`finance.invoice.view`)
    4. `invoices.module.ts`: imports `IdempotencyModule`, `AuditLogsModule`, `BusinessFlowModule`; exports `InvoicesService`.
    AVOID: Computing overdue with server local time, ignoring `Idempotency-Key`, or allowing `PATCH` after `ISSUED`.
  </action>
  <verify>pnpm --filter @workspace/api typecheck && pnpm --filter @workspace/api lint</verify>
  <done>Invoices module compiles cleanly with strict types and zero lint errors.</done>
</task>

<task type="auto">
  <name>Write Invoices integration & concurrency tests against app_runtime</name>
  <files>
    apps/api/src/test/integration/finance-invoices.spec.ts
  </files>
  <action>
    Test `InvoicesService` directly with `createTestRuntimeDatabaseService({ max: 5 })` and `resetTestDb()`:
    - Standalone invoice create snapshots customer fields, computes exact decimal totals (`'19.99' * 3 - '5.00' + '4.40'`), rejects `dueDate < issueDate`.
    - `createFromSalesOrder` rejects `DRAFT` and `CANCELLED` SOs (`409`); succeeds on `CONFIRMED` & `DELIVERED` SOs.
    - Partial invoicing across two invoices (e.g., 1 of 3 units, then remaining 2 of 3 units) conserves exact discount/tax pennies (`sum === orig`), and rejects over-invoicing a 4th unit (`409`).
    - Concurrent partial invoicing (`Promise.all` of two requests each asking for 2 units out of 3 remaining): exactly 1 succeeds, 1 fails with `409`.
    - `Idempotency-Key` replay returns identical invoice on `createFromSalesOrder` and `issue`; payload mismatch throws `409 DUPLICATE_IDEMPOTENCY_KEY`.
    - `issue` rejects `$0.00` invoice (`422`), rejects re-issuing without matching idempotency key (`409`).
    - `voidInvoice` works on `DRAFT` and unpaid `ISSUED`, frees SO item remaining qty after voiding so it can be re-invoiced, and rejects voiding an invoice that has an `ACTIVE` payment (`409`).
    - Computed `OVERDUE`: past-dated `ISSUED` invoice returns `isOverdue: true`, `effectiveStatus: 'OVERDUE'`, and appears under `list(..., { status: 'OVERDUE' })`.
    - `listBySalesOrder` / `registerInvoiceReader` hook returns linked invoices scoped strictly to `companyId`.
    - Audit log rows exist for `invoice.created`, `invoice.created_from_sales_order`, `invoice.issued`, and `invoice.voided`.
  </action>
  <verify>pnpm --filter @workspace/api test src/test/integration/finance-invoices.spec.ts</verify>
  <done>All Invoice service, partial allocation, concurrency, idempotency, overdue, and audit tests pass.</done>
</task>

## Must-Haves
- [ ] Standalone and partial SO-linked invoicing work with exact `bigint` minor-unit math and penny-exact final chunk allocation
- [ ] `DRAFT -> ISSUED` and `VOID` guards hold under row locks and `Idempotency-Key`
- [ ] Computed `OVERDUE` status works in UTC across list/detail queries
- [ ] One-way `registerInvoiceReader` hook avoids circular deps between `FinanceModule` and `BusinessFlowModule`

## Success Criteria
- [ ] `finance-invoices.spec.ts` passes cleanly against live PostgreSQL (`app_runtime`)
- [ ] `@workspace/api` typecheck and lint pass
