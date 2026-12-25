import {
  AGGREGATE_MONEY_REGEX,
  MONEY_REGEX,
  formatMoneyDisplay,
  type BusinessFlowDashboardQuery,
  type BusinessFlowDashboardSummary,
  type RoutePulseDashboardQuery,
  type RoutePulseDashboardSummary,
} from '@workspace/shared';
import { apiRequest } from './api-client';

function toQueryString(params?: Record<string, unknown>): string {
  if (!params) {
    return '';
  }
  const searchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') {
      continue;
    }
    searchParams.set(key, String(value));
  }
  const qs = searchParams.toString();
  return qs ? `?${qs}` : '';
}

export function getBusinessFlowDashboard(
  query?: Partial<BusinessFlowDashboardQuery>,
): Promise<BusinessFlowDashboardSummary> {
  return apiRequest<BusinessFlowDashboardSummary>(
    `/businessflow/dashboard${toQueryString(query)}`,
  );
}

export function getRoutePulseDashboard(
  query?: Partial<RoutePulseDashboardQuery>,
): Promise<RoutePulseDashboardSummary> {
  return apiRequest<RoutePulseDashboardSummary>(`/routepulse/dashboard${toQueryString(query)}`);
}

/**
 * Formats decimal money strings without JS float conversion.
 * Delegates NUMERIC(12, 2) values to @workspace/shared's formatMoneyDisplay,
 * and formats larger NUMERIC(18, 2) aggregate sums via pure string grouping.
 */
export function formatAggregateMoneyDisplay(value: string): string {
  const trimmed = value.trim();
  if (MONEY_REGEX.test(trimmed)) {
    return formatMoneyDisplay(trimmed);
  }
  if (AGGREGATE_MONEY_REGEX.test(trimmed)) {
    const [wholePart, fracPart] = trimmed.split('.');
    const groupedWhole = wholePart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return `${groupedWhole}.${fracPart}`;
  }
  return formatMoneyDisplay(trimmed);
}
