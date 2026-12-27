import { z } from 'zod';

const MAX_MINOR_UNITS = 999_999_999_999n; // NUMERIC(12, 2) max = 9999999999.99
const MAX_SIGNED_AGGREGATE_MINOR_UNITS = 999_999_999_999_999_999n; // NUMERIC(18, 2) max = 9999999999999999.99

export const MONEY_REGEX = /^(0|[1-9]\d{0,9})(\.\d{1,2})?$/;
export const SIGNED_AGGREGATE_MONEY_REGEX = /^-?(0|[1-9]\d{0,15})(\.\d{2})$/;

export const MoneyStringSchema = z
  .string()
  .trim()
  .regex(
    MONEY_REGEX,
    'Must be a valid non-negative decimal amount with up to 2 decimal places',
  );
export type MoneyString = z.infer<typeof MoneyStringSchema>;

export const PositiveMoneyStringSchema = MoneyStringSchema.refine(
  (v) => MONEY_REGEX.test(v) && parseMoneyToMinorUnits(v) > 0n,
  'Amount must be greater than 0.00',
);
export type PositiveMoneyString = z.infer<typeof PositiveMoneyStringSchema>;

export const SignedAggregateMoneyStringSchema = z
  .string()
  .regex(
    SIGNED_AGGREGATE_MONEY_REGEX,
    'Must be a valid decimal amount with exactly 2 decimal places',
  )
  .refine((v) => v !== '-0.00', 'Negative zero is not allowed');
export type SignedAggregateMoneyString = z.infer<typeof SignedAggregateMoneyStringSchema>;

/** Parses a non-negative NUMERIC(12, 2) string into exact integer minor units (cents). */
export function parseMoneyToMinorUnits(value: string): bigint {
  const trimmed = value.trim();
  if (!MONEY_REGEX.test(trimmed)) {
    throw new Error(`Invalid decimal money string: "${value}"`);
  }

  const [wholePart, fracPart = ''] = trimmed.split('.');
  const paddedFrac = fracPart.padEnd(2, '0');
  const minorUnits = BigInt(wholePart) * 100n + BigInt(paddedFrac);

  if (minorUnits < 0n || minorUnits > MAX_MINOR_UNITS) {
    throw new Error(`Money value out of NUMERIC(12, 2) range: "${value}"`);
  }

  return minorUnits;
}

/** Formats non-negative bigint minor units into a canonical "X.YY" string. */
export function formatMinorUnitsToMoney(minorUnits: bigint): string {
  if (minorUnits < 0n || minorUnits > MAX_MINOR_UNITS) {
    throw new Error(`Minor units out of NUMERIC(12, 2) range: ${minorUnits.toString()}`);
  }

  const wholePart = minorUnits / 100n;
  const fracPart = minorUnits % 100n;
  return `${wholePart.toString()}.${fracPart.toString().padStart(2, '0')}`;
}

/** Normalizes valid decimal strings (e.g. "12" -> "12.00", "12.5" -> "12.50") without floats. */
export function normalizeMoneyString(value: string): string {
  return formatMinorUnitsToMoney(parseMoneyToMinorUnits(value));
}

/** Formats a valid decimal string with grouping separators using string manipulation only. */
export function formatMoneyDisplay(value: string): string {
  const normalized = normalizeMoneyString(value);
  const [wholePart, fracPart] = normalized.split('.');
  const groupedWhole = wholePart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${groupedWhole}.${fracPart}`;
}

/** Parses a signed NUMERIC(18, 2) string into exact integer minor units (cents). */
export function parseSignedMoneyToMinorUnits(value: string): bigint {
  const trimmed = value.trim();
  if (!SIGNED_AGGREGATE_MONEY_REGEX.test(trimmed)) {
    throw new Error(`Invalid signed decimal money string: "${value}"`);
  }

  const isNegative = trimmed.startsWith('-');
  const unsigned = isNegative ? trimmed.slice(1) : trimmed;
  const [wholePart, fracPart] = unsigned.split('.');
  const magnitude = BigInt(wholePart) * 100n + BigInt(fracPart);

  if (magnitude > MAX_SIGNED_AGGREGATE_MINOR_UNITS) {
    throw new Error(`Signed money value out of NUMERIC(18, 2) range: "${value}"`);
  }

  if (magnitude === 0n) {
    return 0n;
  }

  return isNegative ? -magnitude : magnitude;
}

/** Formats signed bigint minor units into a canonical "X.YY" or "-X.YY" string. */
export function formatSignedMinorUnitsToMoney(minorUnits: bigint): string {
  if (
    minorUnits < -MAX_SIGNED_AGGREGATE_MINOR_UNITS ||
    minorUnits > MAX_SIGNED_AGGREGATE_MINOR_UNITS
  ) {
    throw new Error(`Signed minor units out of NUMERIC(18, 2) range: ${minorUnits.toString()}`);
  }

  if (minorUnits === 0n) {
    return '0.00';
  }

  const isNegative = minorUnits < 0n;
  const abs = isNegative ? -minorUnits : minorUnits;
  const wholePart = abs / 100n;
  const fracPart = abs % 100n;
  return `${isNegative ? '-' : ''}${wholePart.toString()}.${fracPart.toString().padStart(2, '0')}`;
}

/** Formats a signed decimal string with grouping separators using string/bigint manipulation only. */
export function formatSignedMoneyDisplay(value: string): string {
  const normalized = formatSignedMinorUnitsToMoney(parseSignedMoneyToMinorUnits(value));
  const isNegative = normalized.startsWith('-');
  const unsigned = isNegative ? normalized.slice(1) : normalized;
  const [wholePart, fracPart] = unsigned.split('.');
  const groupedWhole = wholePart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${isNegative ? '-' : ''}${groupedWhole}.${fracPart}`;
}

export interface OrderLineInput {
  quantity: number;
  unitAmount: string;
  discountAmount?: string;
  taxAmount?: string;
}

export interface CalculatedOrderLineTotals {
  lineGrossMinor: bigint;
  discountMinor: bigint;
  taxMinor: bigint;
  totalMinor: bigint;
  lineGross: string;
  discountAmount: string;
  taxAmount: string;
  totalAmount: string;
}

/** Computes exact order line totals using integer quantity and bigint minor units. */
export function calculateOrderLineTotals(input: OrderLineInput): CalculatedOrderLineTotals {
  if (!Number.isInteger(input.quantity) || input.quantity < 1) {
    throw new Error(`Order line quantity must be an integer >= 1 (received ${input.quantity})`);
  }

  const unitMinor = parseMoneyToMinorUnits(input.unitAmount);
  const discountMinor = parseMoneyToMinorUnits(input.discountAmount ?? '0.00');
  const taxMinor = parseMoneyToMinorUnits(input.taxAmount ?? '0.00');

  const lineGrossMinor = BigInt(input.quantity) * unitMinor;
  if (discountMinor > lineGrossMinor) {
    throw new Error('Line discount amount cannot exceed line gross subtotal');
  }

  const totalMinor = lineGrossMinor - discountMinor + taxMinor;

  return {
    lineGrossMinor,
    discountMinor,
    taxMinor,
    totalMinor,
    lineGross: formatMinorUnitsToMoney(lineGrossMinor),
    discountAmount: formatMinorUnitsToMoney(discountMinor),
    taxAmount: formatMinorUnitsToMoney(taxMinor),
    totalAmount: formatMinorUnitsToMoney(totalMinor),
  };
}

export interface CalculatedOrderHeaderTotals {
  subtotalMinor: bigint;
  discountMinor: bigint;
  taxMinor: bigint;
  totalMinor: bigint;
  subtotal: string;
  discountAmount: string;
  taxAmount: string;
  totalAmount: string;
  lines: CalculatedOrderLineTotals[];
}

/** Computes exact order header totals by summing line-level bigint minor units. */
export function calculateOrderHeaderTotals(
  inputs: readonly OrderLineInput[],
): CalculatedOrderHeaderTotals {
  const lines = inputs.map((item) => calculateOrderLineTotals(item));

  let subtotalMinor = 0n;
  let discountMinor = 0n;
  let taxMinor = 0n;
  let totalMinor = 0n;

  for (const line of lines) {
    subtotalMinor += line.lineGrossMinor;
    discountMinor += line.discountMinor;
    taxMinor += line.taxMinor;
    totalMinor += line.totalMinor;
  }

  return {
    subtotalMinor,
    discountMinor,
    taxMinor,
    totalMinor,
    subtotal: formatMinorUnitsToMoney(subtotalMinor),
    discountAmount: formatMinorUnitsToMoney(discountMinor),
    taxAmount: formatMinorUnitsToMoney(taxMinor),
    totalAmount: formatMinorUnitsToMoney(totalMinor),
    lines,
  };
}
