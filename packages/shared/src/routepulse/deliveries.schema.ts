import { z } from 'zod';
import {
  DeliveryAssignmentStatusSchema,
  DeliveryAttachmentTypeSchema,
  DeliveryStatusSchema,
} from '../common/enums';
import { PaginationQuerySchema } from '../common/pagination.schema';

export const ALLOWED_POD_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
] as const;
export type AllowedPodMimeType = (typeof ALLOWED_POD_MIME_TYPES)[number];

export const MAX_POD_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

export const DeliveryDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be an ISO YYYY-MM-DD date');

const DeliveryQuantitySchema = z
  .number()
  .int('Quantity must be a whole integer')
  .min(1, 'Quantity must be at least 1')
  .max(1_000_000_000);

// Delivery Requests
export const CreateDeliveryItemInputSchema = z.object({
  salesOrderItemId: z.string().uuid('Sales order item ID is required'),
  quantity: DeliveryQuantitySchema,
});
export type CreateDeliveryItemInput = z.infer<typeof CreateDeliveryItemInputSchema>;

export const CreateDeliverySchema = z
  .object({
    salesOrderId: z.string().uuid('Sales order ID is required'),
    deliveryDate: DeliveryDateSchema.optional(),
    deliveryAddressSnapshot: z.string().trim().max(500).nullable().optional(),
    recipientName: z.string().trim().max(120).nullable().optional(),
    recipientPhone: z.string().trim().max(40).nullable().optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
    items: z.array(CreateDeliveryItemInputSchema).min(1, 'At least one delivery item is required'),
  })
  .superRefine((data, ctx) => {
    const seen = new Set<string>();
    data.items.forEach((item, index) => {
      if (seen.has(item.salesOrderItemId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['items', index, 'salesOrderItemId'],
          message: 'Duplicate sales order item in delivery payload',
        });
      }
      seen.add(item.salesOrderItemId);
    });
  });
export type CreateDeliveryInput = z.infer<typeof CreateDeliverySchema>;

export const UpdateDeliverySchema = z
  .object({
    deliveryDate: DeliveryDateSchema.optional(),
    deliveryAddressSnapshot: z.string().trim().max(500).nullable().optional(),
    recipientName: z.string().trim().max(120).nullable().optional(),
    recipientPhone: z.string().trim().max(40).nullable().optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
  })
  .refine(
    (v) =>
      v.deliveryDate !== undefined ||
      v.deliveryAddressSnapshot !== undefined ||
      v.recipientName !== undefined ||
      v.recipientPhone !== undefined ||
      v.notes !== undefined,
    { message: 'At least one delivery field must be provided' },
  );
export type UpdateDeliveryInput = z.infer<typeof UpdateDeliverySchema>;

export const AssignDeliverySchema = z.object({
  driverId: z.string().uuid('Driver ID is required'),
  vehicleId: z.string().uuid('Vehicle ID is required'),
});
export type AssignDeliveryInput = z.infer<typeof AssignDeliverySchema>;

export const CompleteDeliverySchema = z.object({
  deliveredAt: z.string().datetime({ offset: true, message: 'Must be a valid ISO datetime string' }),
  receivedBy: z.string().trim().min(1, 'Recipient name is required').max(120),
  recipientSignatureFileId: z.string().uuid('Invalid signature file ID').nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});
export type CompleteDeliveryInput = z.infer<typeof CompleteDeliverySchema>;

export const FailDeliverySchema = z.object({
  failureReason: z
    .string()
    .trim()
    .min(3, 'Failure reason must be at least 3 characters')
    .max(500),
  notes: z.string().trim().max(1000).nullable().optional(),
});
export type FailDeliveryInput = z.infer<typeof FailDeliverySchema>;

export const ReturnDeliverySchema = z.object({
  warehouseId: z.string().uuid('Invalid warehouse ID').optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});
export type ReturnDeliveryInput = z.infer<typeof ReturnDeliverySchema>;

export const PresignDeliveryAttachmentSchema = z.object({
  fileName: z.string().trim().min(1, 'File name is required').max(255),
  mimeType: z.enum(ALLOWED_POD_MIME_TYPES),
  fileSize: z
    .number()
    .int('File size must be a whole integer')
    .min(1, 'File size must be at least 1 byte')
    .max(MAX_POD_FILE_BYTES, 'File size must not exceed 10 MB'),
  attachmentType: DeliveryAttachmentTypeSchema,
});
export type PresignDeliveryAttachmentInput = z.infer<typeof PresignDeliveryAttachmentSchema>;

export const AttachDeliveryEvidenceSchema = z.object({
  fileId: z.string().uuid('File ID is required'),
  attachmentType: DeliveryAttachmentTypeSchema,
});
export type AttachDeliveryEvidenceInput = z.infer<typeof AttachDeliveryEvidenceSchema>;

export const DeliveryQuerySchema = PaginationQuerySchema.extend({
  status: DeliveryStatusSchema.optional(),
  salesOrderId: z.string().uuid().optional(),
  driverId: z.string().uuid().optional(),
  vehicleId: z.string().uuid().optional(),
  sortBy: z.enum(['delivery_number', 'delivery_date', 'status', 'created_at']).default('created_at'),
});
export type DeliveryQuery = z.infer<typeof DeliveryQuerySchema>;

// Delivery Responses
export const DeliveryItemSummarySchema = z.object({
  id: z.string().uuid(),
  deliveryId: z.string().uuid(),
  salesOrderItemId: z.string().uuid(),
  productVariantId: z.string().uuid(),
  productNameSnapshot: z.string(),
  variantNameSnapshot: z.string(),
  skuSnapshot: z.string(),
  quantity: z.number().int(),
});
export type DeliveryItemSummary = z.infer<typeof DeliveryItemSummarySchema>;

export const DeliveryAssignmentSummarySchema = z.object({
  id: z.string().uuid(),
  deliveryId: z.string().uuid(),
  driverId: z.string().uuid(),
  driverName: z.string(),
  vehicleId: z.string().uuid(),
  vehicleRegistrationNumber: z.string(),
  assignedBy: z.string().uuid().nullable(),
  assignedAt: z.string().datetime(),
  startedAt: z.string().datetime().nullable(),
  completedAt: z.string().datetime().nullable(),
  status: DeliveryAssignmentStatusSchema,
});
export type DeliveryAssignmentSummary = z.infer<typeof DeliveryAssignmentSummarySchema>;

export const ProofOfDeliverySummarySchema = z.object({
  id: z.string().uuid(),
  deliveryId: z.string().uuid(),
  deliveredAt: z.string().datetime(),
  receivedBy: z.string(),
  recipientSignatureFileId: z.string().uuid().nullable(),
  recipientSignatureUrl: z.string().url().nullable().optional(),
  notes: z.string().nullable(),
  recordedBy: z.string().uuid().nullable(),
  createdAt: z.string().datetime(),
});
export type ProofOfDeliverySummary = z.infer<typeof ProofOfDeliverySummarySchema>;

export const DeliveryAttachmentSummarySchema = z.object({
  id: z.string().uuid(),
  deliveryId: z.string().uuid(),
  fileId: z.string().uuid(),
  fileName: z.string(),
  mimeType: z.string(),
  fileSize: z.number().int(),
  attachmentType: DeliveryAttachmentTypeSchema,
  downloadUrl: z.string().url().nullable().optional(),
  uploadedBy: z.string().uuid().nullable(),
  createdAt: z.string().datetime(),
});
export type DeliveryAttachmentSummary = z.infer<typeof DeliveryAttachmentSummarySchema>;

export const DeliverySummarySchema = z.object({
  id: z.string().uuid(),
  companyId: z.string().uuid(),
  salesOrderId: z.string().uuid(),
  salesOrderNumber: z.string(),
  customerId: z.string().uuid(),
  customerName: z.string(),
  warehouseId: z.string().uuid(),
  warehouseName: z.string(),
  deliveryNumber: z.string(),
  deliveryDate: z.string(),
  status: DeliveryStatusSchema,
  deliveryAddressSnapshot: z.string().nullable(),
  recipientName: z.string().nullable(),
  recipientPhone: z.string().nullable(),
  failureReason: z.string().nullable(),
  notes: z.string().nullable(),
  currentDriverId: z.string().uuid().nullable(),
  currentDriverName: z.string().nullable(),
  currentVehicleId: z.string().uuid().nullable(),
  currentVehicleRegistrationNumber: z.string().nullable(),
  itemCount: z.number().int(),
  totalQuantity: z.number().int(),
  createdBy: z.string().uuid().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type DeliverySummary = z.infer<typeof DeliverySummarySchema>;

export const DeliveryDetailSchema = DeliverySummarySchema.extend({
  items: z.array(DeliveryItemSummarySchema),
  assignments: z.array(DeliveryAssignmentSummarySchema),
  proofOfDelivery: ProofOfDeliverySummarySchema.nullable(),
  attachments: z.array(DeliveryAttachmentSummarySchema),
});
export type DeliveryDetail = z.infer<typeof DeliveryDetailSchema>;

export const PresignedUploadResponseSchema = z.object({
  fileId: z.string().uuid(),
  objectKey: z.string(),
  uploadUrl: z.string().url(),
  mimeType: z.enum(ALLOWED_POD_MIME_TYPES),
  fileSize: z.number().int(),
  expiresAt: z.string().datetime(),
});
export type PresignedUploadResponse = z.infer<typeof PresignedUploadResponseSchema>;

export const EligibleSalesOrderItemSummarySchema = z.object({
  salesOrderItemId: z.string().uuid(),
  productVariantId: z.string().uuid(),
  productNameSnapshot: z.string(),
  variantNameSnapshot: z.string(),
  skuSnapshot: z.string(),
  orderedQuantity: z.number().int(),
  allocatedQuantity: z.number().int(),
  deliveredQuantity: z.number().int(),
  remainingQuantity: z.number().int(),
});
export type EligibleSalesOrderItemSummary = z.infer<typeof EligibleSalesOrderItemSummarySchema>;
