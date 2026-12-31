import { describe, expect, it } from 'vitest';
import {
  computeHmacSha256Hex,
  verifyTimingSafeHexSignature,
} from './razorpay.service';

describe('Razorpay HMAC-SHA256 signature verification', () => {
  it('accepts valid checkout and webhook signatures', () => {
    const secret = 'whsec_test_secret_123';
    const payload = 'order_ABC123|pay_XYZ789';
    const signature = computeHmacSha256Hex(secret, payload);

    expect(verifyTimingSafeHexSignature(signature, signature)).toBe(true);
    expect(verifyTimingSafeHexSignature(signature, signature.toUpperCase())).toBe(true);
  });

  it('rejects missing, truncated, or tampered signatures', () => {
    const secret = 'whsec_test_secret_123';
    const expected = computeHmacSha256Hex(secret, '{"event":"payment.captured"}');
    const tampered = computeHmacSha256Hex(secret, '{"event":"payment.failed"}');

    expect(verifyTimingSafeHexSignature(expected, undefined)).toBe(false);
    expect(verifyTimingSafeHexSignature(expected, expected.slice(0, 12))).toBe(false);
    expect(verifyTimingSafeHexSignature(expected, tampered)).toBe(false);
  });
});
