import { describe, expect, it } from 'vitest';
import {
  ALLOWED_POD_MIME_TYPES,
  AssignDeliverySchema,
  AttachDeliveryEvidenceSchema,
  CompleteDeliverySchema,
  CreateDeliverySchema,
  CreateDriverSchema,
  CreateVehicleSchema,
  DeliveryAssignmentStatusSchema,
  DeliveryAttachmentTypeSchema,
  DeliveryQuerySchema,
  DeliveryStatusSchema,
  DriverAvailabilityStatusSchema,
  DriverQuerySchema,
  DriverStatusSchema,
  FailDeliverySchema,
  MAX_POD_FILE_BYTES,
  PresignDeliveryAttachmentSchema,
  ReturnDeliverySchema,
  UpdateDeliverySchema,
  UpdateDriverSchema,
  UpdateVehicleSchema,
  VehicleQuerySchema,
  VehicleStatusSchema,
} from '../index';

const UUID_1 = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';
const UUID_3 = '33333333-3333-4333-8333-333333333333';
const COMPANY_UUID = '99999999-9999-4999-8999-999999999999';

describe('RoutePulse enums', () => {
  it('exports all RoutePulse status and type enums', () => {
    expect(DriverStatusSchema.options).toEqual(['ACTIVE', 'INACTIVE']);
    expect(DriverAvailabilityStatusSchema.options).toEqual([
      'AVAILABLE',
      'UNAVAILABLE',
      'ON_DELIVERY',
    ]);
    expect(VehicleStatusSchema.options).toEqual(['ACTIVE', 'INACTIVE', 'MAINTENANCE']);
    expect(DeliveryStatusSchema.options).toEqual([
      'PENDING',
      'ASSIGNED',
      'IN_TRANSIT',
      'DELIVERED',
      'FAILED',
      'RETURNED',
      'CANCELLED',
    ]);
    expect(DeliveryAssignmentStatusSchema.options).toEqual([
      'ASSIGNED',
      'IN_TRANSIT',
      'COMPLETED',
      'CANCELLED',
    ]);
    expect(DeliveryAttachmentTypeSchema.options).toEqual(['SIGNATURE', 'PHOTO', 'DOCUMENT']);
  });
});

describe('RoutePulse fleet schemas', () => {
  it('validates driver create/update payloads and strips companyId', () => {
    const valid = CreateDriverSchema.safeParse({
      companyId: COMPANY_UUID,
      name: '  Alex Driver  ',
      email: 'ALEX@EXAMPLE.COM',
      phone: '+1-555-0100',
      licenseNumber: 'LIC-1234',
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.name).toBe('Alex Driver');
      expect(valid.data.email).toBe('alex@example.com');
      expect(valid.data.availabilityStatus).toBe('AVAILABLE');
      expect('companyId' in valid.data).toBe(false);
    }

    expect(
      CreateDriverSchema.safeParse({
        name: 'Bad Email Driver',
        email: 'not-an-email',
      }).success,
    ).toBe(false);

    expect(CreateDriverSchema.safeParse({ name: '   ' }).success).toBe(false);

    expect(UpdateDriverSchema.safeParse({}).success).toBe(false);

    const partialUpdate = UpdateDriverSchema.safeParse({
      companyId: COMPANY_UUID,
      status: 'INACTIVE',
    });
    expect(partialUpdate.success).toBe(true);
    if (partialUpdate.success) {
      expect(partialUpdate.data.status).toBe('INACTIVE');
      expect(partialUpdate.data.availabilityStatus).toBeUndefined();
      expect('companyId' in partialUpdate.data).toBe(false);
    }

    expect(DriverQuerySchema.safeParse({ sortBy: 'name', order: 'asc' }).success).toBe(true);
  });

  it('validates vehicle create/update payloads and strips companyId', () => {
    const valid = CreateVehicleSchema.safeParse({
      companyId: COMPANY_UUID,
      registrationNumber: '  TRK-900  ',
      vehicleType: 'Box Truck',
      capacity: '2 tons',
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.registrationNumber).toBe('TRK-900');
      expect('companyId' in valid.data).toBe(false);
    }

    expect(
      CreateVehicleSchema.safeParse({
        registrationNumber: '   ',
        vehicleType: 'Van',
      }).success,
    ).toBe(false);

    expect(
      CreateVehicleSchema.safeParse({
        registrationNumber: 'VAN-01',
        vehicleType: '',
      }).success,
    ).toBe(false);

    expect(UpdateVehicleSchema.safeParse({}).success).toBe(false);

    const validUpdate = UpdateVehicleSchema.safeParse({
      companyId: COMPANY_UUID,
      status: 'MAINTENANCE',
    });
    expect(validUpdate.success).toBe(true);
    if (validUpdate.success) {
      expect(validUpdate.data.status).toBe('MAINTENANCE');
      expect('companyId' in validUpdate.data).toBe(false);
    }

    expect(VehicleQuerySchema.safeParse({ sortBy: 'registration_number' }).success).toBe(true);
  });
});

describe('RoutePulse delivery, POD, and attachment schemas', () => {
  it('validates CreateDeliverySchema and rejects empty, non-positive, fractional, or duplicate items', () => {
    const valid = CreateDeliverySchema.safeParse({
      companyId: COMPANY_UUID,
      salesOrderId: UUID_1,
      deliveryDate: '2026-12-22',
      deliveryAddressSnapshot: '123 Main St',
      recipientName: 'Jane Doe',
      recipientPhone: '555-0199',
      items: [
        { salesOrderItemId: UUID_2, quantity: 3 },
        { salesOrderItemId: UUID_3, quantity: 1 },
      ],
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect('companyId' in valid.data).toBe(false);
    }

    // Empty items
    expect(
      CreateDeliverySchema.safeParse({
        salesOrderId: UUID_1,
        items: [],
      }).success,
    ).toBe(false);

    // Zero quantity
    expect(
      CreateDeliverySchema.safeParse({
        salesOrderId: UUID_1,
        items: [{ salesOrderItemId: UUID_2, quantity: 0 }],
      }).success,
    ).toBe(false);

    // Negative quantity
    expect(
      CreateDeliverySchema.safeParse({
        salesOrderId: UUID_1,
        items: [{ salesOrderItemId: UUID_2, quantity: -2 }],
      }).success,
    ).toBe(false);

    // Fractional quantity
    expect(
      CreateDeliverySchema.safeParse({
        salesOrderId: UUID_1,
        items: [{ salesOrderItemId: UUID_2, quantity: 1.5 }],
      }).success,
    ).toBe(false);

    // Duplicate salesOrderItemId
    expect(
      CreateDeliverySchema.safeParse({
        salesOrderId: UUID_1,
        items: [
          { salesOrderItemId: UUID_2, quantity: 1 },
          { salesOrderItemId: UUID_2, quantity: 2 },
        ],
      }).success,
    ).toBe(false);

    expect(UpdateDeliverySchema.safeParse({}).success).toBe(false);
    expect(UpdateDeliverySchema.safeParse({ notes: 'Leave at dock B' }).success).toBe(true);
    expect(AssignDeliverySchema.safeParse({ driverId: UUID_1, vehicleId: UUID_2 }).success).toBe(
      true,
    );
    expect(ReturnDeliverySchema.safeParse({ warehouseId: UUID_3 }).success).toBe(true);
    expect(
      AttachDeliveryEvidenceSchema.safeParse({
        fileId: UUID_1,
        attachmentType: 'PHOTO',
      }).success,
    ).toBe(true);
    expect(DeliveryQuerySchema.safeParse({ sortBy: 'delivery_number' }).success).toBe(true);
  });

  it('requires non-empty receivedBy and valid ISO deliveredAt on CompleteDeliverySchema', () => {
    expect(
      CompleteDeliverySchema.safeParse({
        deliveredAt: '2026-12-22T15:30:00Z',
        receivedBy: 'Sam Receiver',
        recipientSignatureFileId: UUID_1,
        notes: 'Signed at front desk',
      }).success,
    ).toBe(true);

    expect(
      CompleteDeliverySchema.safeParse({
        deliveredAt: '2026-12-22T21:00:00+05:30',
        receivedBy: 'Sam Receiver',
      }).success,
    ).toBe(true);

    expect(
      CompleteDeliverySchema.safeParse({
        deliveredAt: '2026-12-22T15:30:00Z',
        receivedBy: '   ',
      }).success,
    ).toBe(false);

    expect(
      CompleteDeliverySchema.safeParse({
        deliveredAt: 'not-a-date',
        receivedBy: 'Sam Receiver',
      }).success,
    ).toBe(false);

    expect(
      CompleteDeliverySchema.safeParse({
        deliveredAt: '2026-12-22',
        receivedBy: 'Sam Receiver',
      }).success,
    ).toBe(false);
  });

  it('requires failureReason of at least 3 chars on FailDeliverySchema', () => {
    expect(FailDeliverySchema.safeParse({ failureReason: 'No' }).success).toBe(false);
    expect(FailDeliverySchema.safeParse({ failureReason: '  ab  ' }).success).toBe(false);
    expect(
      FailDeliverySchema.safeParse({
        failureReason: 'Customer unavailable',
        notes: 'Left notice card',
      }).success,
    ).toBe(true);
  });

  it('enforces allowed POD MIME types and 10 MB size limit on PresignDeliveryAttachmentSchema', () => {
    for (const mimeType of ALLOWED_POD_MIME_TYPES) {
      expect(
        PresignDeliveryAttachmentSchema.safeParse({
          fileName: 'evidence.bin',
          mimeType,
          fileSize: MAX_POD_FILE_BYTES,
          attachmentType: 'PHOTO',
        }).success,
      ).toBe(true);
    }

    expect(
      PresignDeliveryAttachmentSchema.safeParse({
        fileName: 'bad.html',
        mimeType: 'text/html',
        fileSize: 1024,
        attachmentType: 'DOCUMENT',
      }).success,
    ).toBe(false);

    expect(
      PresignDeliveryAttachmentSchema.safeParse({
        fileName: 'bad.js',
        mimeType: 'application/javascript',
        fileSize: 1024,
        attachmentType: 'DOCUMENT',
      }).success,
    ).toBe(false);

    expect(
      PresignDeliveryAttachmentSchema.safeParse({
        fileName: 'huge.png',
        mimeType: 'image/png',
        fileSize: MAX_POD_FILE_BYTES + 1,
        attachmentType: 'PHOTO',
      }).success,
    ).toBe(false);

    expect(
      PresignDeliveryAttachmentSchema.safeParse({
        fileName: 'empty.png',
        mimeType: 'image/png',
        fileSize: 0,
        attachmentType: 'SIGNATURE',
      }).success,
    ).toBe(false);
  });
});
