// src/components/PlanChangeRequestModal.tsx
import React, { useState, useEffect } from 'react';
import {
  Workspace,
  SubscriptionPlanTier,
  SubscriptionBillingCycle,
  SubscriptionChangeRequest,
} from '../types';
import {
  X,
  ShieldCheck,
  Calendar,
  Check,
  RefreshCw,
  Sparkles,
  ArrowRight,
  Clock,
  Layers,
  Receipt,
  Send,
  ArrowUpCircle,
  ArrowDownCircle,
  Repeat,
  Info,
  Building2,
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

interface PlanChangeRequestModalProps {
  isOpen: boolean;
  onClose: () => void;
  workspace: Workspace | null;
  initialPlan?: SubscriptionPlanTier;
  initialCycle?: SubscriptionBillingCycle;
  availablePlans?: PlanTierConfig[];
  requestedByEmail?: string;
  requestedByName?: string;
  hasPendingRequest?: boolean;
  onRequestSubmitted: (request: SubscriptionChangeRequest) => void;
}

export const PlanChangeRequestModal: React.FC<PlanChangeRequestModalProps> = ({
  isOpen,
  onClose,
  workspace,
  initialPlan,
  initialCycle,
  availablePlans,
  requestedByEmail,
  requestedByName,
  hasPendingRequest = false,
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
      }
    };
    window.addEventListener('subscription_plans_updated', handlePlansUpdated as EventListener);
    return () => window.removeEventListener('subscription_plans_updated', handlePlansUpdated as EventListener);
  }, [availablePlans, isOpen]);

  const [selectedPlanTier, setSelectedPlanTier] = useState<SubscriptionPlanTier>(
    initialPlan || (workspace?.plan as SubscriptionPlanTier) || 'professional'
  );
  const [billingCycle, setBillingCycle] = useState<SubscriptionBillingCycle>(
    initialCycle || workspace?.billingCycle || 'annual'
  );
  const [paymentReference, setPaymentReference] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedPlanTier(initialPlan || (workspace?.plan as SubscriptionPlanTier) || 'professional');
    setBillingCycle(initialCycle || workspace?.billingCycle || 'annual');
    setPaymentReference('');
    setNotes('');
    setError(null);
    setSubmitting(false);
  }, [isOpen, initialPlan, initialCycle, workspace?.id]);

  if (!isOpen || !workspace) return null;

  const proration = calculateProratedSubscription(workspace, selectedPlanTier, billingCycle, plansList);
  const currentPlanCfg = getPlanConfig(workspace.plan || 'free', plansList);
  const targetPlanCfg = getPlanConfig(selectedPlanTier, plansList);

  const typeMeta =
    proration.requestType === 'upgrade'
      ? {
          label: 'Plan Upgrade',
          badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
          btnClass: 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-600/25',
          Icon: ArrowUpCircle,
        }
      : proration.requestType === 'downgrade'
      ? {
          label: 'Plan Downgrade',
          badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
          btnClass: 'bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-amber-500/25',
          Icon: ArrowDownCircle,
        }
      : proration.requestType === 'cycle_change'
      ? {
          label: 'Billing Cycle Switch',
          badgeClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
          btnClass: 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-indigo-600/25',
          Icon: Repeat,
        }
      : {
          label: 'Plan Renewal',
          badgeClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
          btnClass: 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-indigo-600/25',
          Icon: RefreshCw,
        };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const request = await createSubscriptionChangeRequest({
        workspace,
        targetPlan: selectedPlanTier,
        targetBillingCycle: billingCycle,
        requestedByEmail: requestedByEmail || workspace.ownerEmail,
        requestedByName: requestedByName || workspace.ownerName,
        paymentReference,
        notes,
        availablePlans: plansList,
        replaceExistingPending: true,
      });

      onRequestSubmitted(request);
      onClose();
    } catch (err: any) {
      console.error('Failed to submit plan change request:', err);
      setError(err?.message || 'Failed to submit plan change request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const TypeIcon = typeMeta.Icon;

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/85 backdrop-blur-md overflow-y-auto ${
        isExpanded ? 'fs-backdrop-expanded' : ''
      }`}
    >
      <div
        className={`relative w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl p-5 sm:p-7 space-y-5 my-6 max-h-[92vh] overflow-y-auto ${
          isExpanded ? 'fs-modal-expanded' : ''
        }`}
      >
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-800/80 pb-4 gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400 shrink-0">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-lg font-bold text-white tracking-tight">
                  Request Subscription Change
                </h3>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border uppercase ${typeMeta.badgeClass}`}
                >
                  <TypeIcon className="w-3 h-3" />
                  <span>{typeMeta.label}</span>
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5 truncate">
                Workspace: <span className="text-slate-200 font-semibold">{workspace.businessName || workspace.name}</span>
                {workspace.gstin && <span className="ml-2 font-mono text-[11px]">({workspace.gstin})</span>}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <FullScreenButton isFullScreen={isExpanded} onToggle={() => setIsExpanded((v) => !v)} />
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer disabled:opacity-50"
              title="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Approval Notice */}
        <div className="p-3.5 rounded-2xl bg-indigo-500/10 border border-indigo-500/25 text-xs text-indigo-200 flex items-start gap-2.5">
          <Info className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-semibold">Super Admin Approval Required</p>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              Online payment gateway is disabled. Submit this {typeMeta.label.toLowerCase()} request and the Super Admin will review and activate your updated plan and limits.
              {hasPendingRequest && (
                <span className="block text-amber-300 font-medium mt-1">
                  Submitting a new request will replace your currently pending request.
                </span>
              )}
            </p>
          </div>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
            <X className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5 text-xs">
          {/* Step 1: Billing Cycle */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-white flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-indigo-400" />
                <span>1. Select Billing Cycle</span>
              </label>
              <span className="text-[11px] text-slate-400">
                Current: <strong className="text-slate-200 capitalize">{workspace.billingCycle || 'annual'}</strong>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setBillingCycle('monthly')}
                className={`p-3.5 rounded-2xl border text-left transition cursor-pointer ${
                  billingCycle === 'monthly'
                    ? 'border-indigo-500 bg-indigo-950/30 ring-1 ring-indigo-500'
                    : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm text-white flex items-center gap-2">
                    <Clock className="w-4 h-4 text-indigo-400" />
                    <span>Monthly</span>
                  </span>
                  <span
                    className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                      billingCycle === 'monthly'
                        ? 'border-indigo-500 bg-indigo-500 text-white'
                        : 'border-slate-700 bg-slate-900'
                    }`}
                  >
                    {billingCycle === 'monthly' && <Check className="w-3 h-3 stroke-[3]" />}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  {formatINR(targetPlanCfg.monthlyPrice)} / month
                </p>
              </button>

              <button
                type="button"
                onClick={() => setBillingCycle('annual')}
                className={`p-3.5 rounded-2xl border text-left transition cursor-pointer relative ${
                  billingCycle === 'annual'
                    ? 'border-emerald-500 bg-emerald-950/30 ring-1 ring-emerald-500'
                    : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                }`}
              >
                <div className="absolute -top-2.5 right-3 px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase bg-emerald-500 text-slate-950">
                  Best Value
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm text-white flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-emerald-400" />
                    <span>Annual</span>
                  </span>
                  <span
                    className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                      billingCycle === 'annual'
                        ? 'border-emerald-500 bg-emerald-500 text-slate-950'
                        : 'border-slate-700 bg-slate-900'
                    }`}
                  >
                    {billingCycle === 'annual' && <Check className="w-3 h-3 stroke-[3]" />}
                  </span>
                </div>
                <p className="text-[11px] text-emerald-400 mt-1">
                  {formatINR(targetPlanCfg.annualPrice)} / year ({formatINR(targetPlanCfg.monthlyEquivalentAnnual)}/mo)
                </p>
              </button>
            </div>
          </div>

          {/* Step 2: Target Plan Tier */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-white flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-indigo-400" />
                <span>2. Select Target Plan Tier</span>
              </label>
              <span className="text-[11px] text-slate-400">
                Active: <strong className="text-indigo-300">{currentPlanCfg.name}</strong>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {plansList
                .filter((p) => p.status !== 'archived' || p.id === workspace.plan)
                .map((plan) => {
                  const isSelected = selectedPlanTier === plan.id;
                  const isCurrent = workspace.plan === plan.id;
                  const price = billingCycle === 'annual' ? plan.annualPrice : plan.monthlyPrice;

                  return (
                    <button
                      type="button"
                      key={plan.id}
                      onClick={() => setSelectedPlanTier(plan.id as SubscriptionPlanTier)}
                      className={`p-3 rounded-2xl border text-left transition flex flex-col justify-between cursor-pointer ${
                        isSelected
                          ? 'border-indigo-500 bg-indigo-950/40 ring-1 ring-indigo-500'
                          : 'border-slate-800 bg-slate-950/50 hover:border-slate-700'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-1 mb-1">
                          <span className="font-bold text-xs text-white truncate">{plan.name}</span>
                          {isCurrent && (
                            <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-slate-800 text-slate-300 border border-slate-700 shrink-0">
                              Current
                            </span>
                          )}
                        </div>
                        <div className="text-sm font-extrabold text-white font-mono">
                          {formatINR(price)}
                          <span className="text-[10px] font-normal text-slate-400">
                            /{billingCycle === 'annual' ? 'yr' : 'mo'}
                          </span>
                        </div>
                      </div>
                      <div className="mt-2 pt-2 border-t border-slate-800/80 text-[10px] text-slate-400">
                        {plan.maxUsers === -1 ? 'Unlimited' : `${plan.maxUsers}`} Users •{' '}
                        {plan.maxInvoicesPerMonth === -1 ? 'Unlimited' : plan.maxInvoicesPerMonth} Inv/mo
                      </div>
                    </button>
                  );
                })}
            </div>
          </div>

          {/* Step 3: Change & Estimated Summary */}
          <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between pb-2 border-b border-slate-800/80">
              <span className="font-bold text-xs text-white flex items-center gap-1.5">
                <Receipt className="w-4 h-4 text-emerald-400" />
                <span>3. Estimated Summary</span>
              </span>
              <span className="text-[11px] font-semibold text-slate-300">
                {currentPlanCfg.name} ({workspace.billingCycle || 'annual'}) →{' '}
                <strong className="text-white">{targetPlanCfg.name} ({billingCycle})</strong>
              </span>
            </div>

            {proration.hasActivePaidPeriod && (
              <div className="flex justify-between text-slate-400">
                <span>Remaining Active Days:</span>
                <span className="text-slate-200 font-medium">
                  {proration.daysRemaining} days left (Unused credit: {formatINR(proration.unusedPlanCredit)})
                </span>
              </div>
            )}

            <div className="flex justify-between text-slate-400">
              <span>{targetPlanCfg.name} ({billingCycle}) Estimate:</span>
              <span className="font-mono text-slate-200">{formatINR(proration.targetPlanBaseCost)}</span>
            </div>

            <div className="flex justify-between text-slate-400">
              <span>Estimated Prorated Base:</span>
              <span className="font-mono text-slate-200">{formatINR(proration.netProratedBase)}</span>
            </div>

            <div className="flex justify-between text-slate-400">
              <span>GST @ 18% (SAC 998315):</span>
              <span className="font-mono text-slate-200">{formatINR(proration.gstAmount)}</span>
            </div>

            {proration.creditRollOver > 0 && (
              <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-[11px] flex items-center justify-between">
                <span>Estimated Credit Rollover on Downgrade:</span>
                <span className="font-mono font-bold">{formatINR(proration.creditRollOver)}</span>
              </div>
            )}

            <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-sm">
              <div>
                <span className="font-bold text-white block">Estimated Net Amount</span>
                <span className="text-[10px] text-slate-400 font-normal">
                  No charge occurs now — Super Admin confirms billing upon approval
                </span>
              </div>
              <span className="text-xl font-black text-emerald-400 font-mono">
                {formatINR(proration.totalNetPayable)}
              </span>
            </div>
          </div>

          {/* Step 4: Optional Offline Reference & Notes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5 mb-1">
                <Building2 className="w-3.5 h-3.5 text-slate-400" />
                <span>Offline Payment / UTR Ref (Optional)</span>
              </label>
              <input
                type="text"
                value={paymentReference}
                onChange={(e) => setPaymentReference(e.target.value)}
                maxLength={128}
                placeholder="e.g. NEFT/UPI ref if paid offline"
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-mono text-xs placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-300 block mb-1">
                Notes / Reason for Request (Optional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={500}
                placeholder="e.g. Need more user seats / scaling down"
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          {/* Actions */}
          <div className="pt-3 border-t border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3">
            <span className="text-[11px] text-slate-400 self-start sm:self-auto">
              Status starts as <strong className="text-amber-400">Pending Super Admin Approval</strong>
            </span>
            <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="px-4 py-2.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className={`w-full sm:w-auto px-5 py-2.5 rounded-xl font-bold text-xs transition flex items-center justify-center gap-2 cursor-pointer shadow-lg disabled:opacity-50 ${typeMeta.btnClass}`}
              >
                {submitting ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Submitting Request...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    <span>Submit {typeMeta.label} Request</span>
                    <ArrowRight className="w-3.5 h-3.5" />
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
