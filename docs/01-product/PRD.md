# Product Requirements Document (PRD)

**Project:** BusinessFlow + RoutePulse  
**Product Type:** Multi-tenant Business Management SaaS  
**Document Version:** 1.0  
**Status:** Finalized MVP Scope

---

## 1. Product Overview

BusinessFlow + RoutePulse is an integrated, multi-tenant SaaS platform designed to manage business operations and delivery operations within a single application.

The platform combines two major business domains:

- **BusinessFlow:** Business management, inventory, products, purchases, sales and customer management.
- **RoutePulse:** Delivery management, driver management, vehicle management, route planning and delivery tracking.

Both modules share a common platform infrastructure, including authentication, company management, users, roles, permissions and notifications.

The application will initially follow a modular monolith architecture.

## 2. Product Vision

Build a maintainable, scalable and secure business management platform that allows companies to manage their internal operations and delivery activities from one centralized system.

The platform should support multiple independent companies while maintaining strict data isolation between them.

## 3. Product Goals

1. Provide centralized business management.
2. Simplify product and inventory management.
3. Manage sales, purchases, customers and suppliers.
4. Provide structured delivery management.
5. Connect sales operations with delivery operations.
6. Support multiple companies on a shared platform.
7. Provide role-based access control.
8. Maintain reliable business transaction records.
9. Provide useful operational reports and analytics.

## 4. Target Users

*(Note: These core user personas map to the pre-seeded system roles in `RBAC_AND_PERMISSIONS.md` — `Owner`, `Admin`, `Manager`, `Inventory Manager`, `Sales Staff`, `Purchase Staff`, `Warehouse Staff`, `Delivery Manager`, and `Driver`, with `Accountant` / Finance features deferred to Phase 2.)*

### 4.1 Platform Administrator
- Manage platform-level operations.
- Manage registered companies.
- Monitor platform health.

### 4.2 Company Owner
- Manage company settings.
- Manage employees and permissions.
- Access company-wide reports.
- Oversee business operations.

### 4.3 Business Manager
- Manage products and inventory.
- Manage sales and purchases.
- Manage customers and suppliers.
- Monitor business performance.

### 4.4 Inventory Manager
- Manage warehouses.
- Track stock levels.
- Record stock movements.
- Manage inventory adjustments.

### 4.5 Delivery Manager
- Manage drivers and vehicles.
- Create and schedule deliveries.
- Assign drivers and vehicles.
- Monitor delivery progress.

### 4.6 Driver
- View assigned deliveries.
- View delivery information.
- Update delivery status.
- Submit proof of delivery.

## 5. Product Modules

### 5.1 Core Platform

Shared functionality used by both BusinessFlow and RoutePulse.

Features:
- User registration and authentication.
- Company registration and management.
- Company membership.
- Multiple-company membership.
- Company switching.
- Role management.
- Permission management.
- User invitations.
- Company settings.
- Audit logging.
- Notifications.

### 5.2 BusinessFlow

Business management module.

**Product Management**
- Create and manage products.
- Manage product categories.
- Support product variants.
- Manage SKUs.
- Manage default variants.
- Manage product status.

**Inventory Management**
- Warehouse management.
- Stock tracking.
- Stock adjustments.
- Stock movements.
- Inventory transfers.
- Low-stock monitoring.

**Customer Management**
- Customer records.
- Customer contact information.
- Customer history.

**Supplier Management**
- Supplier records.
- Supplier contact information.
- Purchase history.

**Purchase Management**
- Purchase orders.
- Purchase order items.
- Purchase status.
- Receiving inventory.

**Sales Management**
- Sales orders.
- Sales order items.
- Order status.
- Sales history.
- Order cancellation.

**Reporting**
- Sales reports.
- Inventory reports.
- Purchase reports.
- Business performance reports.

### 5.3 RoutePulse

Delivery and logistics management module.

**Driver Management**
- Driver profiles.
- Driver contact information.
- Driver availability.
- Driver status.

**Vehicle Management**
- Vehicle registration.
- Vehicle information.
- Vehicle availability.
- Vehicle status.

**Route Management**
- Create routes.
- Manage route stops.
- Organize delivery sequences.
- Assign deliveries to routes.

**Delivery Management**
- Create deliveries.
- Link deliveries to sales orders.
- Manage delivery items.
- Schedule deliveries.
- Track delivery status.

**Assignment Management**
- Assign drivers.
- Assign vehicles.
- Track assignments.
- Prevent conflicting assignments.

**Delivery Tracking**
- Delivery progress.
- Successful deliveries.
- Failed deliveries.
- Partial deliveries.
- Delivery history.

**Proof of Delivery**
- Delivery confirmation.
- Recipient information.
- Delivery notes.
- Supporting images or documents.

**Reporting**
- Delivery reports.
- Driver performance.
- Delivery completion reports.

## 6. BusinessFlow and RoutePulse Integration

The two modules must work together.

Expected workflow:

1. A company creates a sales order in BusinessFlow.
2. The sales order is confirmed.
3. The order becomes eligible for delivery according to business rules.
4. A delivery is created in RoutePulse referencing the sales order.
5. Delivery items are associated with the original sales order items.
6. A delivery manager assigns a driver and vehicle.
7. The driver receives the delivery assignment.
8. The driver updates delivery progress.
9. The driver records proof of delivery.
10. RoutePulse updates the delivery status.
11. BusinessFlow reflects the relevant delivery status.

The integration must avoid unnecessary duplication of business data.

## 7. Multi-Tenant Requirements

The application must support multiple independent companies.

Initial architecture:

- Shared PostgreSQL database.
- Shared database schema.
- Company-based data isolation using company_id.

Requirements:

1. Every tenant-owned record must belong to a company.
2. Users can belong to multiple companies.
3. Company membership determines access.
4. Users can switch between authorized companies.
5. Users must not access another company's records.
6. Tenant context must be validated on the backend.
7. Database constraints must protect tenant relationships.
8. Tenant isolation must be covered by automated tests.

## 8. MVP Scope

The first version should prioritize a working end-to-end business workflow instead of implementing every advanced feature.

**Core Platform MVP**
- Authentication.
- Company registration.
- Company membership.
- Company switching.
- Basic roles and permissions.
- Tenant isolation.

**BusinessFlow MVP**
- Product management.
- Product variants.
- Categories.
- Warehouse management.
- Inventory management.
- Customer management.
- Supplier management.
- Sales orders.
- Purchase orders.

**RoutePulse MVP**
- Driver management.
- Vehicle management.
- Delivery creation.
- Delivery assignment.
- Delivery status management.
- Basic proof of delivery.

**Integration MVP**
- Create delivery from an eligible sales order.
- Link delivery items to sales order items.
- Update delivery status.
- Reflect delivery status in BusinessFlow.

## 9. Out of Scope for Initial MVP

The following features can be introduced in later versions:

- Advanced route optimization.
- Real-time GPS tracking.
- Automated driver navigation.
- Complex accounting.
- Payroll management.
- Advanced forecasting.
- AI-powered business analytics.
- Subscription billing and payment gateway integration.
- Advanced warehouse automation.

## 10. Non-Functional Requirements

### Security
- Secure authentication.
- Backend authorization.
- Tenant isolation.
- Input validation.
- Secure file handling.
- Audit logging.

### Performance
- Server-side pagination.
- Efficient database queries.
- Appropriate database indexing.
- Avoid unnecessary API requests.

### Reliability
- Database transactions.
- Consistent error handling.
- Reliable background processing.
- Data integrity constraints.

### Maintainability
- Modular architecture.
- Reusable shared components.
- Consistent coding conventions.
- Automated tests.
- Version-controlled database migrations.

### Scalability
- Clear module boundaries.
- Efficient database design.
- Ability to scale infrastructure as requirements grow.

## 11. Success Criteria

The initial product will be considered successful when:

1. Multiple companies can independently use the platform.
2. Users can belong to multiple companies.
3. Company data is properly isolated.
4. BusinessFlow can manage products, inventory and transactions.
5. RoutePulse can manage deliveries and assignments.
6. Sales orders can be connected to deliveries.
7. Delivery progress is reflected in business operations.
8. Critical workflows have automated test coverage.
9. The application can be deployed and used reliably.

## 12. Resolved MVP Decisions

All initial scope and architecture decisions are resolved in `.gsd/SPEC.md`, `DECISIONS.md`, `BUSINESS_RULES.md`, and `ARCHITECTURE.md`:

- **Technology stack:** `pnpm` monorepo, TypeScript, NestJS + Drizzle ORM + PostgreSQL 16, Next.js + Tailwind CSS + shadcn/ui, `pg-boss`, S3/MinIO.
- **Authentication:** Email/password with Argon2id, 15m JWT access tokens, rotating opaque refresh tokens in `HttpOnly` cookies.
- **RBAC:** `module.resource.action` permissions with company-scoped `roles` and `membership_roles`.
- **Product & variants:** Always ≥1 `product_variants` row (auto-managed internal default for simple products); manual replacement required when deleting/deactivating a multi-variant default.
- **Inventory & orders:** No negative stock; stock reserved at Sales Order `CONFIRMED`; confirmed orders immutable (cancel + recreate); partial purchase receipts supported.
- **Deliveries & RoutePulse:** Multiple deliveries per sales order supported; required POD fields are `delivered_at` + `received_by` (attachments optional); failed deliveries require `failure_reason` and explicit warehouse return or reschedule; overlapping `IN_TRANSIT` driver/vehicle assignments blocked.
- **Deferred to Phase 2:** Route optimization/stops, Finance/accounting (invoices, payments, expenses), live GPS tracking, full customer RMA returns.

---

**Document Status:** Finalized for MVP implementation (governed by `.gsd/SPEC.md`).