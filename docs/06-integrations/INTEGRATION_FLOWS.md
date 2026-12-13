# INTEGRATION_FLOWS.md
# BusinessFlow + RoutePulse — Cross-Module & Infrastructure Integrations

**Status:** Approved for MVP architecture  
**Scope:** BusinessFlow ↔ RoutePulse coordination, Transactional Outbox, Background Jobs, Object Storage, and Notifications.

---

## 1. Purpose

This document defines how the different modules and infrastructure components communicate within the BusinessFlow + RoutePulse platform.

The platform follows a modular monolith architecture.

The initial deployment consists of:

- One NestJS backend application.
- One PostgreSQL database.
- BusinessFlow module.
- RoutePulse module.
- Core Platform module.
- Background job processing.
- Object storage for uploaded files.
- Notification infrastructure.

The goal is to maintain clear module boundaries while supporting reliable cross-module workflows.

---

## 2. Integration Principles

All integrations must follow these principles:

1. Modules must communicate through explicitly defined application interfaces.
2. Modules must not directly query or modify another module's database tables.
3. Each module owns its data and business rules.
4. Cross-module operations must respect company tenant boundaries.
5. Important business operations must be transactional.
6. Asynchronous operations must be designed for retries.
7. Event processing must be idempotent.
8. Integration failures must be observable and recoverable.
9. Sensitive information must not be exposed through events or logs.
10. External infrastructure must be accessed through dedicated adapters or services.

---

## 3. High-Level Architecture

```text
                    Frontend Application
                            |
                            v
                     NestJS API
                            |
              +-------------+-------------+
              |             |             |
              v             v             v
         Core Platform  BusinessFlow   RoutePulse
              |             |             |
              |             |             |
              +-------------+-------------+
                            |
                   Application Interfaces
                            |
              +-------------+-------------+
              |             |             |
              v             v             v
         PostgreSQL    Transactional    Integration
                         Outbox           Events
                            |
                            v
                      Background Jobs
                         (pg-boss)
                            |
              +-------------+-------------+
              |             |             |
              v             v             v
          Notifications  Object Storage  Other Tasks
                            |
                         MinIO / S3
```

The diagram represents logical responsibilities, not separate deployable services.

---

## 4. Module Responsibilities

### 4.1 Core Platform

Owns:

- Users.
- Companies.
- Memberships.
- Roles and permissions.
- Tenant context.
- Audit logs.
- Notifications.
- Shared configuration.

Core Platform provides shared functionality to BusinessFlow and RoutePulse.

### 4.2 BusinessFlow

Owns:

- Products.
- Product variants.
- Categories.
- Inventory.
- Warehouses.
- Customers.
- Suppliers.
- Sales orders.
- Purchase orders.
- Stock movements.

BusinessFlow is the source of truth for sales order information and inventory.

### 4.3 RoutePulse

Owns:

- Drivers.
- Vehicles.
- Routes.
- Stops.
- Deliveries.
- Delivery assignments.
- Delivery progress.
- Proof-of-delivery records.
- Delivery history.

RoutePulse is the source of truth for delivery execution and delivery outcomes.

### 4.4 Infrastructure

Infrastructure adapters provide:

- Background job processing through pg-boss.
- Object storage through MinIO or S3.
- Email and in-app notification delivery.
- Event dispatching and retry handling.

Business modules should not depend directly on infrastructure implementation details.

---

## 5. Cross-Module Communication

BusinessFlow and RoutePulse must not directly access each other's repositories or tables.

Instead, expose application-level interfaces.

Example:

```text
BusinessFlow
    |
    | CreateDeliveryRequest
    v
RoutePulse Application Interface
    |
    v
RoutePulse Delivery Service
    |
    v
RoutePulse Repository
```

A corresponding application interface can allow RoutePulse to request or report relevant fulfillment information from BusinessFlow.

### Rules

- BusinessFlow owns sales order state.
- RoutePulse owns delivery state.
- RoutePulse must not directly update sales order tables.
- BusinessFlow must not directly update delivery tables.
- Each module validates its own business rules.
- Cross-module requests must include the authenticated company context.
- Cross-module operations must validate that all referenced records belong to the same company.

Use internal application services for synchronous communication.

Use events and background jobs when work can safely happen asynchronously.

---

## 6. Sales Order to Delivery Integration

This is the primary MVP integration between BusinessFlow and RoutePulse.

### 6.1 Workflow

```text
User confirms Sales Order
          |
          v
BusinessFlow validates order
          |
          v
BusinessFlow commits order state
          |
          v
Order becomes eligible for delivery
          |
          v
Authorized user requests delivery creation
          |
          v
BusinessFlow calls RoutePulse application interface
          |
          v
RoutePulse validates delivery request
          |
          v
RoutePulse creates delivery
          |
          v
Delivery is available for assignment
          |
          v
RoutePulse updates delivery progress
          |
          v
Delivery outcome event is published
          |
          v
BusinessFlow processes fulfillment update
```

### 6.2 Delivery Creation Rules

- Only eligible sales orders can generate deliveries.
- The sales order must belong to the active company.
- The delivery must belong to the same company.
- Delivery items must reference valid originating order items.
- Allocated quantities must not exceed eligible order quantities.
- Duplicate delivery creation must be prevented.
- The operation must be auditable.

### 6.3 Delivery Allocation

For the MVP, choose one of these models before implementation:

**Model A: Single delivery per order**

- One sales order generates one delivery.
- The delivery contains all deliverable items.
- Simpler implementation and reconciliation.

**Model B: Multiple deliveries per order**

- One sales order can generate multiple deliveries.
- Items and quantities can be split.
- Allocation must be tracked per sales order item.
- Requires more complex fulfillment calculations.

Do not implement partial delivery allocation until the selected model is documented in `BUSINESS_RULES.md` and `DATABASE.md`.

### 6.4 Delivery Status Synchronization

When RoutePulse changes a delivery status:

1. RoutePulse validates the requested transition.
2. RoutePulse commits the delivery update.
3. RoutePulse records an integration event.
4. The event is dispatched through the background job system.
5. BusinessFlow receives the event through its application interface.
6. BusinessFlow updates the fulfillment information associated with the sales order.
7. The event is marked as processed.

BusinessFlow must not allow a delivery event to bypass its own sales order lifecycle rules.

---

## 7. Transactional Outbox Pattern

Use the Transactional Outbox pattern for important cross-module events.

This prevents a database update from succeeding while its corresponding event is lost.

### 7.1 Why Outbox?

Without an outbox:

```text
Update delivery in PostgreSQL
          |
          v
Publish event
          |
          v
Application crashes
          |
          v
Event is lost
```

With an outbox:

```text
Database Transaction
       |
       +--> Update delivery
       |
       +--> Insert outbox event
       |
       v
Transaction commits
       |
       v
Background dispatcher reads outbox
       |
       v
Dispatches event
       |
       v
Marks event as processed
```

Both the business update and outbox insertion must happen in the same PostgreSQL transaction.

### 7.2 Outbox Table

Suggested fields:

| Field | Purpose |
|---|---|
| id | Unique event identifier |
| company_id | Tenant ownership |
| event_type | Event name |
| aggregate_type | Entity type |
| aggregate_id | Entity identifier |
| payload | Event data |
| occurred_at | Event creation time |
| processed_at | Successful processing time |
| attempts | Number of processing attempts |
| next_attempt_at | Retry scheduling |
| last_error | Last processing error |

Additional fields such as event version and correlation ID may be included.

### 7.3 Event Naming

Use consistent event names.

Examples:

```text
businessflow.sales_order.confirmed.v1
businessflow.sales_order.cancelled.v1
routepulse.delivery.created.v1
routepulse.delivery.assigned.v1
routepulse.delivery.in_transit.v1
routepulse.delivery.delivered.v1
routepulse.delivery.failed.v1
```

Events must be versioned when their payload contracts change incompatibly.

### 7.4 Event Payload

Example:

```json
{
  "eventId": "uuid",
  "eventType": "routepulse.delivery.delivered.v1",
  "companyId": "uuid",
  "aggregateType": "delivery",
  "aggregateId": "uuid",
  "occurredAt": "2026-12-12T08:00:00.000Z",
  "payload": {
    "deliveryId": "uuid",
    "salesOrderId": "uuid",
    "deliveredAt": "2026-12-12T08:00:00.000Z"
  }
}
```

Payloads should contain only the information required by the receiving module.

Do not include passwords, access tokens, or unnecessary personal information.

---

## 8. Event Processing and Idempotency

Event processing must be safe when the same event is delivered more than once.

### Requirements

- Every event must have a unique identifier.
- Consumers must track processed event identifiers.
- Reprocessing an already completed event must not repeat its business effect.
- Failed processing must be retryable.
- Permanent failures must be visible for investigation.
- Processing must be tenant-aware.
- Event consumers must validate event structure and version.

### Suggested Event Processing Table

```text
processed_events
----------------
id
company_id
event_id
consumer_name
processed_at
```

Add a unique constraint on:

```text
(company_id, event_id, consumer_name)
```

The processed-event record and the consumer's business update must be committed in the same transaction.

If an event fails, do not mark it as successfully processed.

---

## 9. Background Jobs — pg-boss

Use pg-boss for background job execution.

### Suitable jobs

- Outbox event dispatching.
- Email notifications.
- In-app notification processing.
- File processing.
- Report generation.
- Cleanup of expired temporary files.
- Other tasks that do not need to block API requests.

### Job Processing Rules

- Jobs must be safe to retry.
- Jobs must have appropriate retry limits and backoff.
- Job failures must be logged.
- Permanently failing jobs must be observable.
- Long-running jobs should not block API requests.
- Job handlers must validate tenant context.
- Jobs must not trust tenant identifiers from unverified external input.

### Important distinction

The outbox is the durable record of an event.

pg-boss is the mechanism used to schedule and execute background work.

Do not treat successful job enqueueing as proof that the business operation or downstream event processing has completed.

---

## 10. Object Storage — MinIO / S3

Use an object storage abstraction for uploaded files.

Supported implementations:

- MinIO for local development.
- S3-compatible storage or Amazon S3 for deployment.

### Potential file types

- Product images.
- Customer documents.
- Delivery proof images.
- Signatures, where supported.
- Reports and exports.
- Other business attachments.

### Storage Rules

1. Files must be associated with a company.
2. Object keys must be generated by the backend.
3. Original filenames must not be trusted as storage paths.
4. File type and size must be validated.
5. Private files must not be publicly accessible by default.
6. File access must verify tenant ownership and permissions.
7. Temporary upload and download URLs must expire.
8. File metadata should be stored in PostgreSQL.
9. Database records must not store large binary file contents.
10. Deletion must follow a controlled cleanup process.

### Suggested Object Key Structure

```text
companies/{companyId}/products/{productId}/{fileId}
companies/{companyId}/deliveries/{deliveryId}/proof/{fileId}
companies/{companyId}/reports/{fileId}
```

Object keys are storage organization, not authorization boundaries. Every access must still be authorized by the backend.

### Suggested File Metadata

```text
files
-----
id
company_id
storage_provider
bucket
object_key
original_filename
mime_type
size_bytes
uploaded_by
created_at
deleted_at
```

Do not expose internal object keys as authorization credentials.

---

## 11. Notification Integration

Notifications are managed by Core Platform.

BusinessFlow and RoutePulse request notifications through a shared notification application interface.

### Notification Types

**BusinessFlow**

- Sales order confirmed.
- Purchase order received.
- Low stock alert.
- Stock adjustment completed.

**RoutePulse**

- Delivery assigned.
- Delivery started.
- Delivery completed.
- Delivery failed.
- Driver assignment changed.

### Notification Channels

MVP:

- In-app notifications.

Potential future channels:

- Email.
- SMS.
- Push notifications.

### Notification Rules

- Notifications must belong to the appropriate company and recipient.
- Only authorized users should receive company-specific notifications.
- Notification delivery must not block core business transactions.
- Notification processing should be asynchronous.
- Failed notification delivery must be retryable.
- Sensitive information should not be included unnecessarily.

### Suggested Notification Fields

```text
notifications
-------------
id
company_id
recipient_user_id
type
title
message
resource_type
resource_id
read_at
created_at
```

---

## 12. Authentication and Tenant Context

All integrations must operate within an authenticated and authorized company context.

### API Requests

1. Authenticate the user.
2. Resolve the active company membership.
3. Validate membership status.
4. Establish the tenant context.
5. Perform permission checks.
6. Execute the requested module operation.

### Background Jobs

Background jobs do not inherit a trusted HTTP request context.

Each tenant-specific job must carry the company identifier and validate that it is operating on records belonging to that company.

Do not allow a job payload to grant permissions merely by supplying a company ID.

---

## 13. Failure Handling

Integration failures must not silently corrupt business state.

### Examples

| Failure | Expected behavior |
|---|---|
| Delivery creation fails | Do not report successful creation |
| Event dispatch fails | Keep outbox event available for retry |
| Event processing fails | Retry without duplicating effects |
| Notification fails | Retry independently of the business transaction |
| Object upload fails | Do not create a completed file record |
| Object deletion fails | Retain cleanup information for retry |
| Worker crashes | Recover pending work through job/outbox processing |

### Retry Strategy

Use bounded retries with exponential backoff and jitter where appropriate.

Permanent failures should be visible through logs and operational monitoring.

Provide a controlled way to retry or investigate failed integration work.

---

## 14. Observability

Every important integration operation should be traceable.

Capture:

- Correlation ID.
- Event ID.
- Company ID.
- Module name.
- Aggregate type and identifier.
- Job ID where applicable.
- Processing result.
- Error information.
- Timestamps.

Avoid logging credentials, access tokens, or unnecessary personal information.

Provide monitoring for:

- Pending outbox events.
- Failed event processing.
- Repeated job failures.
- Notification failures.
- Storage failures.
- Job processing delays.

---

## 15. Testing Requirements

### Unit Tests

Test:

- Module application interfaces.
- Event creation.
- Event payload validation.
- Idempotency logic.
- Notification requests.
- Storage adapters.

### Integration Tests

Test:

- BusinessFlow delivery creation requests.
- RoutePulse delivery lifecycle updates.
- Delivery status synchronization.
- Outbox transaction behavior.
- Duplicate event handling.
- Background job retries.
- Object storage upload and authorization.
- Notification processing.

### Tenant Isolation Tests

Verify:

- Events cannot modify another company's records.
- Jobs cannot process another company's records without authorization.
- File access is tenant-scoped.
- Notifications cannot leak across companies.
- Cross-module references must belong to the same company.

### Failure Tests

Simulate:

- Database transaction rollback.
- Worker crash.
- Duplicate event delivery.
- Storage outage.
- Notification provider failure.
- Event consumer failure.

---

## 16. MVP Implementation Scope

Implement the following first:

1. Internal application interfaces between BusinessFlow and RoutePulse.
2. Sales order to delivery creation workflow.
3. Delivery outcome synchronization.
4. Transactional outbox.
5. pg-boss background processing.
6. In-app notifications.
7. MinIO local object storage.
8. Tenant-aware file metadata and authorization.
9. Event idempotency.
10. Basic failure logging and retry handling.

Do not introduce microservices, Kafka, or a separate message broker for the MVP.

The modular monolith and PostgreSQL-backed infrastructure are sufficient for the initial project.

---

## 17. Future Considerations

The architecture should allow future additions such as:

- External email providers.
- SMS providers.
- Push notifications.
- Real-time driver tracking.
- WebSocket updates.
- External logistics integrations.
- Dedicated reporting workers.
- Separate services if actual scaling requirements justify them.

Future infrastructure must preserve module ownership, tenant isolation, and event contracts.

---

## 18. Integration Acceptance Criteria

The integration architecture is acceptable when:

- BusinessFlow and RoutePulse communicate through application interfaces.
- Neither module directly modifies the other's data.
- Cross-module references are tenant-validated.
- Important events are recorded transactionally.
- Event consumers are idempotent.
- Background jobs support retries.
- File access is authorized and tenant-scoped.
- Notifications are processed independently of business transactions.
- Integration failures are observable and recoverable.
- Automated tests cover successful, duplicate, and failed workflows.