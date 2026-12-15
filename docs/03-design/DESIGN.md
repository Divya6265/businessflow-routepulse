# DESIGN.md
# BusinessFlow + RoutePulse — UI/UX Design Specification

## 1. Purpose

This document defines the user interface, user experience, navigation structure, design principles, visual design system, and reusable UI patterns for the BusinessFlow + RoutePulse platform.

The platform must provide a consistent experience across business management and delivery operations while keeping each module easy to understand.

The design must be:

- Simple and intuitive.
- Professional and suitable for business applications.
- Consistent across modules.
- Responsive across desktop, tablet, and mobile.
- Accessible and predictable.
- Scalable as new modules are introduced.
- Focused on productivity and efficient workflows.

---

## 2. Overall Design Direction

Use a modern SaaS dashboard design.

### Design Principles

1. Clarity over decoration: Prioritize useful information over visual effects.
2. Consistency: Reuse the same components, spacing, colors, and interaction patterns.
3. Efficiency: Common tasks should require as few steps as reasonably possible.
4. Feedback: Every important action should provide clear success, error, loading, or confirmation feedback.
5. Safety: Destructive and financially significant actions must require appropriate confirmation.
6. Responsiveness: Screens should adapt to different screen sizes without losing important functionality.
7. Accessibility: Interfaces must be usable through keyboard navigation and assistive technologies.
8. Scalability: New modules must integrate without redesigning the entire application.

Avoid unnecessary animations, excessive gradients, crowded dashboards, and inconsistent page layouts.

---

## 3. Application Layout

Use a shared application shell across all modules.

### 3.1 Desktop Layout

The desktop application should contain:

- Sidebar: Main navigation and module navigation.
- Topbar: Page context, search where applicable, notifications, and user menu.
- Main content: Current page content.
- Breadcrumbs: Show the user's current location within the application where useful.

The sidebar should support collapsing to provide more working space.

### 3.2 Mobile Layout

On smaller screens:

- Replace the permanent sidebar with a navigation drawer or suitable mobile navigation.
- Keep important actions accessible.
- Use responsive tables or mobile-friendly record lists.
- Ensure forms remain usable.
- Avoid horizontal scrolling unless genuinely necessary.
- Maintain accessible navigation and touch targets.

### 3.3 Tenant Context

The currently selected company must be clearly visible.

The application shell must:

- Display the active company.
- Provide a company switcher for users with multiple memberships.
- Refresh tenant-scoped data when switching companies.
- Prevent stale data from the previous tenant being displayed.
- Display only companies the authenticated user is authorized to access.

---

## 4. Navigation Structure

The application should have a shared navigation structure with module-specific sections.

### 4.1 Core Platform

- Dashboard
- Company Profile
- Users
- Roles & Permissions
- Notifications
- Activity Logs
- Settings

### 4.2 BusinessFlow

Expanded into dedicated operational pages (grouped under expandable BusinessFlow sidebar sections in `navigation.ts`):

- Categories (`/businessflow/categories`)
- Products & Variants (`/businessflow/products`)
- Warehouses & Inventory (`/businessflow/inventory`)
- Stock Transfers (`/businessflow/transfers`)
- Customers (`/businessflow/customers`)
- Suppliers (`/businessflow/suppliers`)
- Purchase Orders (`/businessflow/purchase-orders`)
- Sales Orders (`/businessflow/sales-orders`)

### 4.3 RoutePulse

- Dashboard
- Deliveries
- Routes *(Phase 2)*
- Drivers
- Vehicles
- Assignments
- Tracking *(Phase 2)*
- Delivery History
- Reports

Navigation visibility must respect the current user's permissions.

Do not display navigation links for modules or actions the user cannot access.

Frontend navigation visibility is a usability feature, not a security boundary. Backend authorization remains mandatory.

---

## 5. Dashboard Design

Dashboards should provide useful operational summaries rather than displaying every available metric.

### 5.1 Core Dashboard

Potential widgets:

- Accessible companies or workspaces.
- Recent activity.
- Notifications.
- Quick navigation to accessible modules.
- Relevant account information.

Platform-wide metrics must only be visible to authorized platform administrators.

### 5.2 BusinessFlow Dashboard

Potential widgets:

- Total products.
- Low-stock products.
- Inventory value.
- Recent sales.
- Pending purchases.
- Sales summary.
- Recent inventory activity.
- Outstanding payments.

### 5.3 RoutePulse Dashboard

Potential widgets:

- Total deliveries.
- Pending deliveries.
- Deliveries in progress.
- Successfully delivered orders.
- Failed delivery attempts.
- Available drivers.
- Vehicle availability.
- Delivery performance summary.
- Recent delivery activity.

Dashboard metrics must be calculated from actual authorized tenant data.

Do not use hardcoded demonstration values in production.

Dashboard widgets must respect user permissions.

---

## 6. Reusable Page Patterns

Use consistent page structures throughout the application.

### 6.1 List Pages

A typical list page should include:

- Page title and short description.
- Primary action, such as Create Product.
- Search input.
- Relevant filters.
- Data table or responsive list.
- Pagination.
- Loading, empty, and error states.

Tables should support sorting and filtering where useful.

Avoid showing too many columns. Prioritize the information needed to identify and manage each record.

### 6.2 Create and Edit Pages

Forms should:

- Use clear field labels.
- Group related fields.
- Indicate required fields.
- Show validation errors near the relevant fields.
- Preserve entered data when recoverable errors occur.
- Disable duplicate submissions while saving.
- Provide clear save and cancel actions.
- Warn users before losing unsaved changes when appropriate.

Use consistent form layouts for similar entities.

### 6.3 Detail Pages

Detail pages should present:

- Record title and important identifying information.
- Current status.
- Key information grouped into sections.
- Related records.
- Relevant activity history.
- Available actions based on permissions and record state.

### 6.4 Confirmation Dialogs

Require confirmation for destructive or high-impact actions, such as:

- Deleting products or customers.
- Deactivating users.
- Cancelling orders.
- Removing product variants.
- Deleting warehouse records.

Confirmation messages must explain the consequence of the action.

---

## 7. Product and Variant UX

Product management must make variant relationships easy to understand.

### 7.1 Product Form

Organize product information into sections:

1. Basic information.
2. Category and classification.
3. Pricing.
4. Inventory configuration.
5. Product variants.
6. Status.

### 7.2 Variant Management

Each variant should clearly display:

- Variant name or combination of attributes.
- SKU.
- Price where applicable.
- Inventory information where applicable.
- Active or inactive status.
- Default variant indicator.

### 7.3 Default Variant Rule

For products that require variants:

- Exactly one active variant must be the default.
- The default variant cannot be deleted while it remains the default.
- If a user deletes or deactivates the current default, the application must require or perform a valid replacement selection in the same operation.
- Do not allow the product to end up without a valid active default variant.
- If the product has no remaining variants, the operation must follow the product's defined variant configuration rules.

The UI should clearly identify the current default and explain why a replacement is required.

---

## 8. Inventory UX

Inventory screens should make stock levels and stock movements understandable.

Display relevant information such as:

- Product and variant.
- Warehouse.
- Available quantity.
- Reserved quantity, if reservation is implemented.
- On-hand quantity.
- Stock movement history.

Use clear visual indicators for low-stock and out-of-stock conditions.

Stock adjustments should:

- Capture a reason.
- Record the user performing the adjustment.
- Show the resulting quantity.
- Maintain an auditable stock movement record.

Avoid allowing users to edit inventory quantities without an auditable stock adjustment workflow.

---

## 9. Sales and Delivery UX

BusinessFlow and RoutePulse must provide a connected but clearly separated workflow.

### 9.1 BusinessFlow

Users should be able to:

- Create and manage sales orders.
- Review order details.
- Confirm orders.
- Identify orders eligible for delivery.
- View delivery status associated with an order.

### 9.2 RoutePulse

Users should be able to:

- View deliveries created from eligible sales orders.
- Assign drivers and vehicles.
- Manage routes and stops.
- Update delivery progress.
- Record delivery outcomes.
- Capture proof of delivery when supported.

### 9.3 Cross-Module Visibility

A sales order detail page should show its associated delivery and current delivery status.

A delivery detail page should provide a reference to the originating sales order.

The user should not need to manually recreate the same customer and order information in both modules.

Both modules must use the same tenant context and enforce tenant ownership when accessing related records.

---

## 10. Status and Workflow Presentation

Statuses must be displayed consistently using `<StatusBadge />` (text label + semantic pill color—never color alone).

| Status | Visual Tone | Token |
|---|---|---|
| `DRAFT` | Neutral Slate | `neutral` |
| `PENDING` | Neutral / Soft Amber | `neutral` / `warning` |
| `CONFIRMED`, `ASSIGNED` | Info Blue | `info` |
| `PROCESSING`, `PARTIALLY_RECEIVED`, `PARTIALLY_DELIVERED`, `IN_TRANSIT` | Warning Amber | `warning` |
| `RECEIVED`, `DELIVERED`, `COMPLETED`, `ACTIVE` | Success Green | `success` |
| `CANCELLED`, `FAILED`, `RETURNED`, `INACTIVE` | Danger Red / Muted | `danger` / `neutral` |

The actual available statuses must follow the business rules and lifecycle definitions in `BUSINESS_RULES.md`.

Do not allow arbitrary status changes that bypass valid workflow transitions.

---

## 10A. Core Layout Blueprints (Wireframes)

*(Lightweight ASCII references for consistent Next.js + shadcn/ui implementation—no external Figma/Dribbble dependency required.)*

### 10A.1 Shared Application Shell
```text
+--------------------+----------------------------------------------------------+
| [Company Switcher] | Breadcrumbs / Page Title     [Search] [Theme] [User]  |
+--------------------+----------------------------------------------------------+
| Core               |                                                          |
|  - Dashboard       |  PageHeader (Title, Subtitle, Primary Action)            |
|  - Users / Roles   |  +----------------------------------------------------+  |
| BusinessFlow       |  | Main Content Area                                  |  |
|  - Products        |  | (KPI Cards / Filter Bar + DataTable / Form Cards)   |  |
|  - Inventory       |  |                                                    |  |
|  - Sales / Purch.  |  +----------------------------------------------------+  |
| RoutePulse         |                                                          |
|  - Deliveries      |                                                          |
|  - Drivers / Veh.  |                                                          |
+--------------------+----------------------------------------------------------+
```

### 10A.2 Standard List Page
```text
+------------------------------------------------------------------------------+
| Products                                                    [+ New Product]  |
| Manage catalog items, SKUs, and default variants                             |
+------------------------------------------------------------------------------+
| [Search name / SKU...]  [Category v]  [Status v]            [Reset Filters]  |
+------------------------------------------------------------------------------+
| Product / SKU          | Category | Variants | Default Price | Status | Acts |
|------------------------|----------|----------|---------------|--------|------|
| Cotton T-Shirt         | Apparel  | 4 active | $24.00        | Active | ...  |
+------------------------------------------------------------------------------+
| Showing 1-20 of 84                                     [<] [1] [2] [3] [>]   |
+------------------------------------------------------------------------------+
```

### 10A.3 Sales Order ↔ Delivery Detail Split View
```text
+------------------------------------------------------------------------------+
| SO-2026-0042  [CONFIRMED]             [Create Delivery]  [Cancel Order]      |
+-----------------------------------------------+------------------------------+
| Line Items (Immutable after Confirm)          | Fulfillment & Deliveries     |
| - SKU-TS-BLK-M  Qty: 10  Reserved: 10         | DEL-0019 [IN_TRANSIT]        |
| - SKU-TS-BLK-L  Qty:  5  Reserved:  5         |   Driver: A. Khan | Van-04   |
|                                               |   Allocated: 10 / 15 units   |
| Totals: Subtotal | Tax | Discount | Total     | [+ Schedule Next Delivery]   |
+-----------------------------------------------+------------------------------+
```

---

## 11. Design System

Create reusable design tokens for:

- Primary and secondary colors.
- Background and surface colors.
- Text colors.
- Success, warning, error, and informational states.
- Typography.
- Spacing.
- Border radius.
- Shadows.
- Breakpoints.

### 11.1 Color Palette (Light & Dark Tokens)

**Light Mode:**
- Primary: `#2563EB` (Hover: `#1D4ED8`, Light/Tint: `#DBEAFE`)
- Background: `#F8FAFC`, Surface: `#FFFFFF`, Border: `#E2E8F0`
- Primary Text: `#0F172A`, Secondary Text: `#64748B`
- Semantic: Success `#16A34A`, Warning `#D97706`, Danger `#DC2626`, Info `#0284C7`

**Dark Mode (`html.dark`):**
- Primary: `#3B82F6` (Hover: `#60A5FA`, Tint: `#1E3A8A`)
- Background: `#0B1120`, Surface: `#111827`, Border: `#1E293B`
- Primary Text: `#F8FAFC`, Secondary Text: `#94A3B8`
- Semantic: Success `#22C55E`, Warning `#F59E0B`, Danger `#EF4444`, Info `#38BDF8`

All colors must be implemented through centralized CSS variables / Tailwind tokens in `packages/ui/tokens/`. Avoid hardcoding hex values inside feature components.

### 11.2 Typography

Preferred font: Inter.

Typography hierarchy:

- Page heading: 24–30px.
- Section heading: 18–22px.
- Card heading: 16px.
- Body text: 14–16px.
- Secondary text: 12–14px.
- Form labels: 14px.

Maintain consistent font weights and line heights.

### 11.3 Spacing

Use a consistent spacing scale:

- 4px
- 8px
- 12px
- 16px
- 20px
- 24px
- 32px
- 40px
- 48px

### 11.4 Border Radius

- Small controls: 6px.
- Inputs and buttons: 8px.
- Cards: 10px.
- Modals: 12px.

### 11.5 Themes

Support light and dark themes.

Requirements:

- Centralized theme tokens.
- Consistent contrast.
- Readable text.
- Appropriate surface colors.
- Consistent component styling.

Theme preference should be saved per user.

---

## 12. Reusable UI Components

Build reusable components instead of implementing the same UI separately in every module.

Expected shared components include:

- ApplicationLayout
- Sidebar
- Topbar
- TenantSwitcher
- Breadcrumbs
- PageHeader
- DataTable
- SearchInput
- FilterPanel
- Pagination
- FormField
- SelectInput
- DatePicker
- StatusBadge
- ConfirmationDialog
- DropdownMenu
- EmptyState
- LoadingState
- ErrorState
- ToastNotification
- PermissionGuard

Module-specific components should be built on top of shared components where practical.

### Shared UI Package (`Tailwind CSS` + `shadcn/ui`)

Implement `packages/ui` on top of **Tailwind CSS** and **shadcn/ui (Radix UI primitives)** using CSS custom properties for the light/dark tokens in §11.1.

```text
packages/
└── ui/
    ├── components/
    │   ├── button/
    │   ├── input/
    │   ├── select/
    │   ├── dialog/
    │   ├── table/
    │   ├── card/
    │   ├── badge/
    │   └── toast/
    ├── layouts/
    ├── hooks/
    ├── tokens/
    ├── themes/
    └── index.ts
```

Both BusinessFlow and RoutePulse must consume the shared UI package.

Do not put business-specific logic inside generic presentation components.

---

## 13. Feedback and Error Handling

Every user action should have appropriate feedback.

### Loading

- Show loading indicators during data fetching and submissions.
- Use skeleton loaders where appropriate.
- Prevent duplicate submissions.

### Success

Show a clear success message after successful operations.

### Validation

Explain what needs to be corrected and identify the relevant fields.

### Errors

Display understandable error messages.

Avoid exposing database errors, stack traces, or sensitive internal information.

### Empty States

Explain why a list is empty and provide a relevant action where appropriate.

For example, an empty product list may provide a Create Product action if the user has permission.

---

## 14. Accessibility

Follow WCAG 2.2 AA accessibility principles.

Requirements:

- Use semantic HTML.
- Associate form labels with inputs.
- Support keyboard navigation.
- Provide visible focus indicators.
- Maintain sufficient text contrast.
- Use accessible dialog behavior.
- Provide text alternatives for meaningful icons.
- Do not communicate status using color alone.
- Ensure interactive elements have accessible names.
- Support appropriate touch target sizes.

---

## 15. Responsive Behavior

Support the following initial breakpoints:

- Mobile: Below 768px.
- Tablet: 768px–1023px.
- Desktop: 1024px and above.

Responsive requirements:

- Sidebar becomes a drawer on mobile.
- Dashboard cards use responsive grids.
- Forms adapt to available width.
- Tables support horizontal scrolling or mobile-friendly record lists.
- Dialogs fit mobile screens.
- Important actions remain accessible.

Important workflows must remain usable on mobile, particularly:

- Viewing deliveries.
- Updating delivery status.
- Searching for products.
- Checking inventory.
- Viewing customer and order details.

---

## 16. Implementation Guidelines

Implementation must follow this sequence:

1. Build the shared application shell.
2. Establish design tokens and reusable components.
3. Implement common list, form, and detail page patterns.
4. Build Core Platform screens.
5. Build BusinessFlow screens.
6. Build RoutePulse screens.
7. Integrate cross-module workflows.
8. Test responsive layouts and accessibility.

Do not duplicate shared UI components between modules without a clear reason.

Do not put business logic inside presentation components.

UI visibility is not a replacement for backend authorization. Every protected operation must also be authorized by the backend.

---

## 17. Design Acceptance Criteria

The design implementation is acceptable when:

- All modules use a consistent application shell.
- Navigation reflects user permissions.
- Active tenant context is clearly visible.
- List, form, and detail pages follow reusable patterns.
- Important actions provide feedback.
- Destructive actions have appropriate confirmation.
- Product default-variant rules are clearly represented.
- Inventory changes follow auditable workflows.
- BusinessFlow and RoutePulse workflows are connected.
- Responsive layouts work across supported screen sizes.
- Accessibility requirements are addressed.
- The interface does not expose unauthorized tenant data or actions.

---

## 18. Future Design Considerations

The design should leave room for future capabilities such as:

- Advanced analytics.
- Custom dashboard widgets.
- Additional business modules.
- Mobile-first driver experience.
- Map-based route visualization.
- Bulk operations.
- Exportable reports.
- Customizable company settings.

These features should not be implemented until their requirements are defined.