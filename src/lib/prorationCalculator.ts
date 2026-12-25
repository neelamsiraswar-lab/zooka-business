// src/lib/prorationCalculator.ts
import {
  Workspace,
  SubscriptionPlanTier,
  SubscriptionBillingCycle,
  SubscriptionChangeRequestType,
} from '../types';
import { PlanTierConfig, calculateSubscriptionCost, getPlanConfig } from '../data/subscriptionPlans';

export interface ProrationDetails {
  currentTier: string;
  targetTier: string;
  currentCycle: SubscriptionBillingCycle;
  targetCycle: SubscriptionBillingCycle;
  totalPeriodDays: number;
  daysElapsed: number;
  daysRemaining: number;
  currentPlanBaseCost: number;
  currentDailyRate: number;
  unusedPlanCredit: number;
  targetPlanBaseCost: number;
  targetDailyRate: number;
  targetRemainingCost: number;
  netProratedBase: number;
  gstAmount: number;
  totalNetPayable: number;
  creditRollOver: number;
  isUpgrade: boolean;
  isDowngrade: boolean;
  isSameTier: boolean;
  isCycleChange: boolean;
  isRenewal: boolean;
  requestType: SubscriptionChangeRequestType;
  periodEndDate: string;
  hasActivePaidPeriod: boolean;
}

export function calculateProratedSubscription(
  workspace: Workspace | null | undefined,
  targetTier: SubscriptionPlanTier | string,
  targetCycle: SubscriptionBillingCycle,
  allPlans: PlanTierConfig[]
): ProrationDetails {
  const currentTier = (workspace?.plan || 'free') as SubscriptionPlanTier;
  const currentCycle = (workspace?.billingCycle || 'annual') as SubscriptionBillingCycle;

  const currentPlanCfg = getPlanConfig(currentTier, allPlans);
  const targetPlanCfg = getPlanConfig(targetTier, allPlans);

  const now = Date.now();
  const isFreeCurrent = currentTier === 'free' || (currentPlanCfg.monthlyPrice <= 0 && currentPlanCfg.annualPrice <= 0);

  // Determine exact active period days & remaining days
  let totalPeriodDays = currentCycle === 'annual' ? 365 : 30;
  let daysRemaining = 0;
  let daysElapsed = totalPeriodDays;
  let hasActivePaidPeriod = false;

  if (!isFreeCurrent && workspace?.currentPeriodEnd) {
    const endMs = new Date(workspace.currentPeriodEnd).getTime();
    const startMs = workspace.currentPeriodStart
      ? new Date(workspace.currentPeriodStart).getTime()
      : endMs - totalPeriodDays * 86400000;

    if (!isNaN(endMs) && endMs > now) {
      hasActivePaidPeriod = true;
      if (!isNaN(startMs) && endMs > startMs) {
        totalPeriodDays = Math.max(1, Math.round((endMs - startMs) / 86400000));
      }
      daysRemaining = Math.max(0, Math.min(totalPeriodDays, Math.ceil((endMs - now) / 86400000)));
      daysElapsed = Math.max(0, totalPeriodDays - daysRemaining);
    }
  }

  // Calculate full cycle pricing for both tiers
  const currentCost = calculateSubscriptionCost(currentTier, currentCycle, allPlans);
  const targetCost = calculateSubscriptionCost(targetTier as SubscriptionPlanTier, targetCycle, allPlans);

  // Classify change accurately by tier monthly price (not mismatched annual vs monthly totals)
  const isSamePlanName = targetTier === currentTier;
  const isRenewal = isSamePlanName && targetCycle === currentCycle;
  const isSameTier = isRenewal;
  const isCycleChange = isSamePlanName && targetCycle !== currentCycle;

  const currentTierRankPrice = currentPlanCfg.monthlyPrice || 0;
  const targetTierRankPrice = targetPlanCfg.monthlyPrice || 0;

  let requestType: SubscriptionChangeRequestType;
  if (isRenewal) {
    requestType = 'renewal';
  } else if (isCycleChange) {
    requestType = 'cycle_change';
  } else if (targetTierRankPrice > currentTierRankPrice) {
    requestType = 'upgrade';
  } else if (targetTierRankPrice < currentTierRankPrice) {
    requestType = 'downgrade';
  } else {
    // Fallback if two custom plans share monthly price: compare annual price
    requestType = targetPlanCfg.annualPrice >= currentPlanCfg.annualPrice ? 'upgrade' : 'downgrade';
  }

  const isUpgrade = requestType === 'upgrade';
  const isDowngrade = requestType === 'downgrade';

  // Compute daily rates & unused credit
  const currentDailyRate =
    hasActivePaidPeriod && currentCost.baseAmount > 0 ? currentCost.baseAmount / totalPeriodDays : 0;
  const unusedPlanCredit = hasActivePaidPeriod ? Math.max(0, Math.round(currentDailyRate * daysRemaining)) : 0;

  const targetCycleDays = targetCycle === 'annual' ? 365 : 30;
  const targetDailyRate = targetCost.baseAmount > 0 ? targetCost.baseAmount / targetCycleDays : 0;

  // For renewals, free upgrades, expired plans, or billing cycle switches, charge the full target cycle
  // (minus any unused credit on an active paid period for cycle switches).
  const useRemainingWindow = hasActivePaidPeriod && !isRenewal && !isCycleChange;
  const targetRemainingCost = useRemainingWindow
    ? Math.round(targetDailyRate * daysRemaining)
    : targetCost.baseAmount;

  let netProratedBase = 0;
  let creditRollOver = 0;

  if (isRenewal) {
    netProratedBase = targetCost.baseAmount;
  } else if (!hasActivePaidPeriod) {
    netProratedBase = targetCost.baseAmount;
  } else {
    const rawDifference = targetRemainingCost - unusedPlanCredit;
    if (rawDifference > 0) {
      netProratedBase = Math.round(rawDifference);
    } else if (rawDifference < 0) {
      creditRollOver = Math.round(Math.abs(rawDifference));
      netProratedBase = 0;
    }
  }

  // 18% GST (SAC 998315)
  const gstAmount = Math.round(netProratedBase * 0.18);
  const totalNetPayable = netProratedBase + gstAmount;

  // Projected period end label
  let endTimestamp: number;
  if (isRenewal && hasActivePaidPeriod && workspace?.currentPeriodEnd) {
    const nextEnd = new Date(workspace.currentPeriodEnd);
    if (targetCycle === 'annual') {
      nextEnd.setFullYear(nextEnd.getFullYear() + 1);
    } else {
      nextEnd.setMonth(nextEnd.getMonth() + 1);
    }
    endTimestamp = nextEnd.getTime();
  } else if (useRemainingWindow && workspace?.currentPeriodEnd) {
    endTimestamp = new Date(workspace.currentPeriodEnd).getTime();
  } else {
    const nextEnd = new Date(now);
    if (targetCycle === 'annual') {
      nextEnd.setFullYear(nextEnd.getFullYear() + 1);
    } else {
      nextEnd.setMonth(nextEnd.getMonth() + 1);
    }
    endTimestamp = nextEnd.getTime();
  }

  const periodEndDate = new Date(endTimestamp).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  return {
    currentTier,
    targetTier,
    currentCycle,
    targetCycle,
    totalPeriodDays,
    daysElapsed,
    daysRemaining,
    currentPlanBaseCost: currentCost.baseAmount,
    currentDailyRate: Number(currentDailyRate.toFixed(2)),
    unusedPlanCredit,
    targetPlanBaseCost: targetCost.baseAmount,
    targetDailyRate: Number(targetDailyRate.toFixed(2)),
    targetRemainingCost,
    netProratedBase,
    gstAmount,
    totalNetPayable,
    creditRollOver,
    isUpgrade,
    isDowngrade,
    isSameTier,
    isCycleChange,
    isRenewal,
    requestType,
    periodEndDate,
    hasActivePaidPeriod,
  };
}
