import { z } from 'zod';

export const UserStatusSchema = z.enum(['ACTIVE', 'SUSPENDED']);
export type UserStatus = z.infer<typeof UserStatusSchema>;

export const CompanyStatusSchema = z.enum(['ACTIVE', 'SUSPENDED', 'DEACTIVATED']);
export type CompanyStatus = z.infer<typeof CompanyStatusSchema>;

export const MembershipStatusSchema = z.enum(['ACTIVE', 'SUSPENDED', 'REVOKED']);
export type MembershipStatus = z.infer<typeof MembershipStatusSchema>;

export const InvitationStatusSchema = z.enum(['PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED']);
export type InvitationStatus = z.infer<typeof InvitationStatusSchema>;

export const SortOrderSchema = z.enum(['asc', 'desc']);
export type SortOrder = z.infer<typeof SortOrderSchema>;

export const CatalogStatusSchema = z.enum(['ACTIVE', 'INACTIVE']);
export type CatalogStatus = z.infer<typeof CatalogStatusSchema>;

export const ProductTypeSchema = z.enum(['STOCKED', 'SERVICE']);
export type ProductType = z.infer<typeof ProductTypeSchema>;

export const StockMovementTypeSchema = z.enum([
  'PURCHASE_RECEIPT',
  'SALE',
  'SALE_RETURN',
  'PURCHASE_RETURN',
  'ADJUSTMENT',
  'TRANSFER_IN',
  'TRANSFER_OUT',
  'RESERVATION',
  'RELEASE',
]);
export type StockMovementType = z.infer<typeof StockMovementTypeSchema>;

export const TransferStatusSchema = z.enum(['COMPLETED', 'CANCELLED']);
export type TransferStatus = z.infer<typeof TransferStatusSchema>;

export const PurchaseOrderStatusSchema = z.enum([
  'DRAFT',
  'CONFIRMED',
  'PARTIALLY_RECEIVED',
  'RECEIVED',
  'CANCELLED',
]);
export type PurchaseOrderStatus = z.infer<typeof PurchaseOrderStatusSchema>;

export const SalesOrderStatusSchema = z.enum([
  'DRAFT',
  'CONFIRMED',
  'PROCESSING',
  'PARTIALLY_DELIVERED',
  'DELIVERED',
  'CANCELLED',
]);
export type SalesOrderStatus = z.infer<typeof SalesOrderStatusSchema>;

export const DriverStatusSchema = z.enum(['ACTIVE', 'INACTIVE']);
export type DriverStatus = z.infer<typeof DriverStatusSchema>;

export const DriverAvailabilityStatusSchema = z.enum([
  'AVAILABLE',
  'UNAVAILABLE',
  'ON_DELIVERY',
]);
export type DriverAvailabilityStatus = z.infer<typeof DriverAvailabilityStatusSchema>;

export const VehicleStatusSchema = z.enum(['ACTIVE', 'INACTIVE', 'MAINTENANCE']);
export type VehicleStatus = z.infer<typeof VehicleStatusSchema>;

export const DeliveryStatusSchema = z.enum([
  'PENDING',
  'ASSIGNED',
  'IN_TRANSIT',
  'DELIVERED',
  'FAILED',
  'RETURNED',
  'CANCELLED',
]);
export type DeliveryStatus = z.infer<typeof DeliveryStatusSchema>;

export const DeliveryAssignmentStatusSchema = z.enum([
  'ASSIGNED',
  'IN_TRANSIT',
  'COMPLETED',
  'CANCELLED',
]);
export type DeliveryAssignmentStatus = z.infer<typeof DeliveryAssignmentStatusSchema>;

export const DeliveryAttachmentTypeSchema = z.enum(['SIGNATURE', 'PHOTO', 'DOCUMENT']);
export type DeliveryAttachmentType = z.infer<typeof DeliveryAttachmentTypeSchema>;

export const RouteStatusSchema = z.enum([
  'DRAFT',
  'PLANNED',
  'IN_PROGRESS',
  'COMPLETED',
  'CANCELLED',
]);
export type RouteStatus = z.infer<typeof RouteStatusSchema>;

export const InvoiceStatusSchema = z.enum([
  'DRAFT',
  'ISSUED',
  'PARTIALLY_PAID',
  'PAID',
  'VOID',
]);
export type InvoiceStatus = z.infer<typeof InvoiceStatusSchema>;

export const InvoiceEffectiveStatusSchema = z.enum([
  'DRAFT',
  'ISSUED',
  'PARTIALLY_PAID',
  'PAID',
  'VOID',
  'OVERDUE',
]);
export type InvoiceEffectiveStatus = z.infer<typeof InvoiceEffectiveStatusSchema>;

export const PaymentMethodSchema = z.enum([
  'CASH',
  'BANK_TRANSFER',
  'CARD',
  'CHECK',
  'OTHER',
]);
export type PaymentMethod = z.infer<typeof PaymentMethodSchema>;

export const PaymentStatusSchema = z.enum(['ACTIVE', 'VOIDED']);
export type PaymentStatus = z.infer<typeof PaymentStatusSchema>;

export const ExpenseStatusSchema = z.enum(['DRAFT', 'RECORDED', 'VOIDED']);
export type ExpenseStatus = z.infer<typeof ExpenseStatusSchema>;

export const ExpenseCategoryStatusSchema = z.enum(['ACTIVE', 'INACTIVE']);
export type ExpenseCategoryStatus = z.infer<typeof ExpenseCategoryStatusSchema>;

export const ReturnStatusSchema = z.enum([
  'REQUESTED',
  'APPROVED',
  'RECEIVED',
  'REFUNDED',
  'REJECTED',
  'CANCELLED',
]);
export type ReturnStatus = z.infer<typeof ReturnStatusSchema>;

export const ReturnReasonSchema = z.enum([
  'DAMAGED',
  'DEFECTIVE',
  'WRONG_ITEM',
  'CHANGED_MIND',
  'OTHER',
]);
export type ReturnReason = z.infer<typeof ReturnReasonSchema>;

export const RefundMethodSchema = z.enum([
  'CASH',
  'BANK_TRANSFER',
  'CARD',
  'STORE_CREDIT',
  'OTHER',
]);
export type RefundMethod = z.infer<typeof RefundMethodSchema>;

export const SubscriptionStatusSchema = z.enum([
  'TRIALING',
  'ACTIVE',
  'PAST_DUE',
  'CANCELLED',
]);
export type SubscriptionStatus = z.infer<typeof SubscriptionStatusSchema>;

export const BillingCycleSchema = z.enum(['MONTHLY', 'YEARLY']);
export type BillingCycle = z.infer<typeof BillingCycleSchema>;
