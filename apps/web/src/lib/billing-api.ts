import type {
  BillingPlanSummary,
  ChangePlanInput,
  CompanySubscriptionDetail,
} from '@workspace/shared';
import { apiRequest } from './api-client';

export function listBillingPlans(): Promise<BillingPlanSummary[]> {
  return apiRequest<BillingPlanSummary[]>('/billing/plans');
}

export function getCompanySubscription(): Promise<CompanySubscriptionDetail> {
  return apiRequest<CompanySubscriptionDetail>('/billing/subscription');
}

export function changeSubscriptionPlan(
  input: ChangePlanInput,
): Promise<CompanySubscriptionDetail> {
  return apiRequest<CompanySubscriptionDetail>('/billing/subscription/change-plan', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function cancelCompanySubscription(): Promise<CompanySubscriptionDetail> {
  return apiRequest<CompanySubscriptionDetail>('/billing/subscription/cancel', {
    method: 'POST',
  });
}

export function resumeCompanySubscription(): Promise<CompanySubscriptionDetail> {
  return apiRequest<CompanySubscriptionDetail>('/billing/subscription/resume', {
    method: 'POST',
  });
}
