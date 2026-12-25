// src/components/ProratedUpgradeModal.tsx
import React, { useState, useEffect } from 'react';
import {
  Workspace,
  SubscriptionPlanTier,
  SubscriptionBillingCycle,
  SubscriptionChangeRequest,
} from '../types';
import {
  X,
  Zap,
  ShieldCheck,
  RefreshCw,
  Send,
  ArrowUpCircle,
  ArrowDownCircle,
  Repeat,
  Info,
} from 'lucide-react';
import {
  PlanTierConfig,
  formatINR,
  getPlanConfig,
  getCachedSubscriptionPlans,
} from '../data/subscriptionPlans';
import { calculateProratedSubscription } from '../lib/prorationCalculator';
import { createSubscriptionChangeRequest } from '../db/subscriptionRequests';
import { getAllSubscriptionPlans } from '../db/subscriptionPlans';
import { FullScreenButton } from './FullScreenButton';

interface ProratedUpgradeModalProps {
  isOpen: boolean;
  onClose: () => void;
  workspace: Workspace | null;
  targetPlan?: SubscriptionPlanTier;
  availablePlans?: PlanTierConfig[];
  requestedByEmail?: string;
  requestedByName?: string;
  onRequestSubmitted?: (request: SubscriptionChangeRequest) => void;
}

export const ProratedUpgradeModal: React.FC<ProratedUpgradeModalProps> = ({
  isOpen,
  onClose,
  workspace,
  targetPlan,
  availablePlans,
  requestedByEmail,
  requestedByName,
  onRequestSubmitted,
}) => {
  const [plansList, setPlansList] = useState<PlanTierConfig[]>(
    availablePlans && availablePlans.length > 0 ? availablePlans : getCachedSubscriptionPlans()
  );

  useEffect(() => {
    if (availablePlans && availablePlans.length > 0) {
      setPlansList(availablePlans);
    } else if (isOpen) {
      getAllSubscriptionPlans()
        .then((res) => {
          if (res && res.length > 0) setPlansList(res);
        })
        .catch(console.warn);
    }

    const handlePlansUpdated = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (Array.isArray(detail) && detail.length > 0) {
        setPlansList(detail);
      } else if (isOpen) {
        getAllSubscriptionPlans()
          .then((res) => {
            if (res && res.length > 0) setPlansList(res);
          })
          .catch(console.warn);
      }
    };

    window.addEventListener('subscription_plans_updated', handlePlansUpdated as EventListener);
    return () => {
      window.removeEventListener('subscription_plans_updated', handlePlansUpdated as EventListener);
    };
  }, [availablePlans, isOpen]);

  const currentPlanTier = (workspace?.plan || 'free') as SubscriptionPlanTier;
  const currentCycle = (workspace?.billingCycle || 'annual') as SubscriptionBillingCycle;

  const [targetTier, setTargetTier] = useState<SubscriptionPlanTier>(() => {
    if (targetPlan) return targetPlan;
    if (currentPlanTier === 'free') return 'starter';
    if (currentPlanTier === 'starter') return 'professional';
    if (currentPlanTier === 'professional') return 'enterprise';
    return 'enterprise';
  });
  const [targetCycle, setTargetCycle] = useState<SubscriptionBillingCycle>(currentCycle);
  const [paymentReference, setPaymentReference] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (targetPlan) {
      setTargetTier(targetPlan);
    } else if (workspace?.plan === 'free') {
      setTargetTier('starter');
    } else if (workspace?.plan === 'starter') {
      setTargetTier('professional');
    } else if (workspace?.plan === 'professional') {
      setTargetTier('enterprise');
    } else if (workspace?.plan) {
      setTargetTier(workspace.plan);
    }
    setTargetCycle((workspace?.billingCycle || 'annual') as SubscriptionBillingCycle);
    setPaymentReference('');
    setNotes('');
    setError(null);
  }, [workspace?.plan, workspace?.billingCycle, targetPlan, isOpen]);

  if (!isOpen || !workspace) return null;

  const proration = calculateProratedSubscription(workspace, targetTier, targetCycle, plansList);
  const selectedPlanConfig = getPlanConfig(targetTier, plansList);

  const actionMeta =
    proration.requestType === 'upgrade'
      ? { label: 'Upgrade', badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30', Icon: ArrowUpCircle }
      : proration.requestType === 'downgrade'
      ? { label: 'Downgrade', badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30', Icon: ArrowDownCircle }
      : proration.requestType === 'cycle_change'
      ? { label: 'Cycle Change', badgeClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30', Icon: Repeat }
      : { label: 'Renewal', badgeClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30', Icon: RefreshCw };

  const ActionIcon = actionMeta.Icon;

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const request = await createSubscriptionChangeRequest({
        workspace,
        targetPlan: targetTier,
        targetBillingCycle: targetCycle,
        requestedByEmail: requestedByEmail || workspace.ownerEmail,
        requestedByName: requestedByName || workspace.ownerName,
        paymentReference,
        notes,
        availablePlans: plansList,
        replaceExistingPending: true,
      });

      onRequestSubmitted?.(request);
      onClose();
    } catch (err: any) {
      console.error('Failed to submit prorated plan change request:', err);
      setError(err?.message || 'Failed to submit plan change request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm overflow-y-auto ${
        isExpanded ? 'fs-backdrop-expanded' : ''
      }`}
    >
      <div
        className={`relative w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl p-6 sm:p-8 space-y-5 my-8 max-h-[92vh] overflow-y-auto ${
          isExpanded ? 'fs-modal-expanded' : ''
        }`}
      >
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-800 pb-4 gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="w-8 h-8 rounded-xl bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
                <Zap className="w-4 h-4" />
              </div>
              <h3 className="text-xl font-bold text-white tracking-tight">
                Prorated Plan Change Request
              </h3>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border uppercase ${actionMeta.badgeClass}`}
              >
                <ActionIcon className="w-3 h-3" />
                <span>{actionMeta.label}</span>
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Estimate day-level credits and submit your {actionMeta.label.toLowerCase()} for Super Admin approval ({workspace.businessName}).
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <FullScreenButton isFullScreen={isExpanded} onToggle={() => setIsExpanded((v) => !v)} />
            <button
              type="button"
              onClick={onClose}
              className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Approval Notice */}
        <div className="p-3 rounded-xl bg-indigo-500/10 border border-indigo-500/25 text-xs text-indigo-200 flex items-center gap-2.5">
          <Info className="w-4 h-4 text-indigo-400 shrink-0" />
          <span>
            No payment gateway charge is taken here. Changes take effect once approved by the Super Admin.
          </span>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmitRequest} className="space-y-5">
          {/* Tier Selector Grid */}
          <div className="space-y-3">
            <label className="text-xs font-semibold text-slate-300 block">
              Select Target Subscription Tier
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {plansList
                .filter((p) => p.status !== 'archived' || p.id === currentPlanTier)
                .map((plan) => {
                  const isSelected = targetTier === plan.id;
                  const isCurrent = currentPlanTier === plan.id;
                  return (
                    <button
                      key={plan.id}
                      type="button"
                      onClick={() => setTargetTier(plan.id as SubscriptionPlanTier)}
                      className={`p-3 rounded-2xl border text-left transition relative cursor-pointer ${
                        isSelected
                          ? 'border-indigo-500 bg-indigo-950/40 shadow-lg shadow-indigo-500/10 ring-1 ring-indigo-500'
                          : 'border-slate-800 bg-slate-950/40 hover:border-slate-700 text-slate-400'
                      }`}
                    >
                      {isCurrent && (
                        <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-800 text-slate-300 border border-slate-700">
                          Current
                        </span>
                      )}
                      <div className="text-xs font-bold text-white pr-12 truncate">{plan.name}</div>
                      <div className="text-[11px] text-slate-400 mt-1 font-mono">
                        {targetCycle === 'annual'
                          ? `${formatINR(plan.annualPrice)} / yr`
                          : `${formatINR(plan.monthlyPrice)} / mo`}
                      </div>
                      <div className="text-[10px] text-indigo-300 mt-2">
                        {plan.maxUsers === -1 ? 'Unlimited' : plan.maxUsers} Users •{' '}
                        {plan.maxInvoicesPerMonth === -1 ? 'Unlimited' : plan.maxInvoicesPerMonth} Inv
                      </div>
                    </button>
                  );
                })}
            </div>
          </div>

          {/* Billing Cycle Toggle */}
          <div className="flex items-center justify-between p-3 rounded-2xl bg-slate-950 border border-slate-800 text-xs">
            <span className="text-slate-300 font-medium">Billing Cycle:</span>
            <div className="flex items-center gap-1.5 bg-slate-900 p-1 rounded-xl border border-slate-800">
              <button
                type="button"
                onClick={() => setTargetCycle('monthly')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  targetCycle === 'monthly'
                    ? 'bg-indigo-600 text-white shadow'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setTargetCycle('annual')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1 ${
                  targetCycle === 'annual'
                    ? 'bg-indigo-600 text-white shadow'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <span>Annual</span>
                <span className="text-[9px] px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 font-bold">
                  Save ~17%
                </span>
              </button>
            </div>
          </div>

          {/* Proration Mathematical Breakdown Box */}
          <div className="p-4 sm:p-5 rounded-2xl bg-slate-950/80 border border-indigo-500/20 space-y-3">
            <div className="flex items-center justify-between text-xs pb-2 border-b border-slate-800">
              <span className="text-slate-400">Active Plan Period:</span>
              <span className="font-semibold text-white">
                {proration.hasActivePaidPeriod
                  ? `${proration.daysRemaining} days remaining (of ${proration.totalPeriodDays} days)`
                  : 'New billing cycle from approval date'}
              </span>
            </div>

            <div className="space-y-2 text-xs text-slate-300">
              <div className="flex justify-between">
                <span className="text-slate-400">
                  Target Allocation ({selectedPlanConfig.name} - {targetCycle}):
                </span>
                <span className="font-mono text-slate-200">
                  {formatINR(proration.targetRemainingCost)}
                </span>
              </div>

              {proration.unusedPlanCredit > 0 && (
                <div className="flex justify-between text-emerald-400">
                  <span>Unused Plan Credit ({proration.currentTier}):</span>
                  <span className="font-mono font-semibold">
                    - {formatINR(proration.unusedPlanCredit)}
                  </span>
                </div>
              )}

              <div className="flex justify-between text-slate-400 pt-1 border-t border-slate-800/80">
                <span>Estimated Net Taxable Base:</span>
                <span className="font-mono text-slate-200">
                  {formatINR(proration.netProratedBase)}
                </span>
              </div>

              <div className="flex justify-between text-slate-400">
                <span>18% GST (SAC 998315):</span>
                <span className="font-mono text-slate-200">
                  {formatINR(proration.gstAmount)}
                </span>
              </div>

              {proration.creditRollOver > 0 && (
                <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-[11px] flex items-center justify-between">
                  <span>Surplus Credit Rollover (Adjusted by Super Admin):</span>
                  <span className="font-mono font-bold">{formatINR(proration.creditRollOver)}</span>
                </div>
              )}

              <div className="pt-2 border-t border-slate-800 flex justify-between items-baseline font-bold text-sm text-white">
                <span>Estimated Net Payable on Approval:</span>
                <span className="font-mono text-lg text-emerald-400">
                  {formatINR(proration.totalNetPayable)}
                </span>
              </div>
            </div>
          </div>

          {/* Optional Offline Ref & Notes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] text-slate-400 block mb-1">
                Offline Bank / UPI UTR Ref (Optional)
              </label>
              <input
                type="text"
                value={paymentReference}
                onChange={(e) => setPaymentReference(e.target.value)}
                maxLength={128}
                placeholder="e.g. UPI/420192839211"
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs placeholder:text-slate-600 focus:outline-none focus:border-indigo-500 font-mono"
              />
            </div>

            <div>
              <label className="text-[11px] text-slate-400 block mb-1">
                Notes for Super Admin (Optional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={500}
                placeholder="Reason for upgrade, downgrade, or renewal"
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs placeholder:text-slate-600 focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center justify-between gap-3 pt-4 border-t border-slate-800 flex-wrap">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span>Pending Super Admin approval before plan switches</span>
            </div>
            <div className="flex items-center gap-2.5 ml-auto">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold transition shadow-lg shadow-indigo-500/25 flex items-center gap-2 cursor-pointer"
              >
                {submitting ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin text-white" />
                    <span>Submitting Request...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    <span>Submit {actionMeta.label} for Approval</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
