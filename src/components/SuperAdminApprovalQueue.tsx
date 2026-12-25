// src/components/SuperAdminApprovalQueue.tsx
import React, { useState } from 'react';
import {
  SubscriptionChangeRequest,
  SubscriptionInvoice,
} from '../types';
import {
  PlanTierConfig,
  formatINR,
  getPlanConfig,
} from '../data/subscriptionPlans';
import {
  approveSubscriptionChangeRequest,
  rejectSubscriptionChangeRequest,
} from '../db/subscriptionRequests';
import {
  CheckCircle2,
  XCircle,
  Clock,
  ArrowUpCircle,
  ArrowDownCircle,
  Repeat,
  RefreshCw,
  ShieldCheck,
  FileText,
  X,
  Building2,
} from 'lucide-react';
import { useDialog } from '../context/DialogContext';
import { FullScreenButton } from './FullScreenButton';

interface SuperAdminApprovalQueueProps {
  requests: SubscriptionChangeRequest[];
  loading: boolean;
  plans: PlanTierConfig[];
  reviewerEmail?: string;
  onRefresh: () => Promise<void> | void;
  onWorkspaceChanged?: () => Promise<void> | void;
}

export const SuperAdminApprovalQueue: React.FC<SuperAdminApprovalQueueProps> = ({
  requests,
  loading,
  plans,
  reviewerEmail,
  onRefresh,
  onWorkspaceChanged,
}) => {
  const dialog = useDialog();
  const [filter, setFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');

  // Active review dialog state
  const [approvingReq, setApprovingReq] = useState<SubscriptionChangeRequest | null>(null);
  const [rejectingReq, setRejectingReq] = useState<SubscriptionChangeRequest | null>(null);
  const [applyMode, setApplyMode] = useState<'full_cycle' | 'keep_period_end'>('full_cycle');
  const [issueInvoice, setIssueInvoice] = useState(true);
  const [paymentMethod, setPaymentMethod] =
    useState<SubscriptionInvoice['paymentMethod']>('Manual Approval');
  const [reviewNotes, setReviewNotes] = useState('');
  const [processing, setProcessing] = useState(false);

  const pendingCount = requests.filter((r) => r.status === 'pending').length;
  const approvedCount = requests.filter((r) => r.status === 'approved').length;
  const rejectedCount = requests.filter((r) => r.status === 'rejected').length;

  const filteredRequests = requests.filter((r) => {
    if (filter === 'all') return true;
    return r.status === filter;
  });

  const openApproveModal = (req: SubscriptionChangeRequest) => {
    setApprovingReq(req);
    setApplyMode(req.requestType === 'downgrade' ? 'keep_period_end' : 'full_cycle');
    setIssueInvoice(req.estimatedTotalPayable > 0);
    setPaymentMethod(req.paymentReference ? 'UPI' : 'Manual Approval');
    setReviewNotes('');
  };

  const openRejectModal = (req: SubscriptionChangeRequest) => {
    setRejectingReq(req);
    setReviewNotes('');
  };

  const handleConfirmApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approvingReq) return;
    setProcessing(true);
    try {
      const res = await approveSubscriptionChangeRequest(approvingReq.id, {
        reviewerEmail,
        reviewNotes: reviewNotes.trim() || undefined,
        applyMode,
        issueInvoice,
        paymentMethod,
        availablePlans: plans,
      });
      dialog.toast.success(
        `Approved ${res.request.requestType.replace('_', ' ')} for ${res.request.businessName}${
          res.invoice ? ` (Invoice #${res.invoice.invoiceNumber})` : ''
        }.`
      );
      setApprovingReq(null);
      await Promise.all([
        Promise.resolve(onRefresh()),
        Promise.resolve(onWorkspaceChanged?.()),
      ]);
    } catch (err: any) {
      console.error('Approval failed:', err);
      dialog.toast.error(err?.message || 'Failed to approve subscription request.');
    } finally {
      setProcessing(false);
    }
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectingReq) return;
    setProcessing(true);
    try {
      await rejectSubscriptionChangeRequest(
        rejectingReq.id,
        reviewNotes.trim() || 'Declined by Super Administrator.',
        reviewerEmail
      );
      dialog.toast.info(`Rejected request for ${rejectingReq.businessName}.`);
      setRejectingReq(null);
      await Promise.resolve(onRefresh());
    } catch (err: any) {
      console.error('Rejection failed:', err);
      dialog.toast.error(err?.message || 'Failed to reject subscription request.');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4 shadow-xl">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-800">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm sm:text-base font-bold text-white">
                Plan Change & Renewal Approvals
              </h3>
              {pendingCount > 0 && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-slate-950">
                  {pendingCount} Pending
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Review workspace upgrade, downgrade, billing cycle change, and renewal requests. No payment gateway is active — plans update only upon your approval.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onRefresh()}
          disabled={loading}
          className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition self-start md:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Queue</span>
        </button>
      </div>

      {/* Filter Pills */}
      <div className="flex items-center gap-2 flex-wrap">
        {[
          { id: 'pending', label: 'Pending', count: pendingCount },
          { id: 'approved', label: 'Approved', count: approvedCount },
          { id: 'rejected', label: 'Rejected', count: rejectedCount },
          { id: 'all', label: 'All Requests', count: requests.length },
        ].map((item) => {
          const isActive = filter === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id as any)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer border ${
                isActive
                  ? 'bg-indigo-600 text-white border-indigo-500 shadow'
                  : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white hover:border-slate-700'
              }`}
            >
              <span>{item.label}</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                  isActive ? 'bg-indigo-950/60 text-indigo-100' : 'bg-slate-800 text-slate-300'
                }`}
              >
                {item.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Queue List */}
      {loading ? (
        <div className="p-6 text-center text-slate-400 text-xs flex items-center justify-center gap-2">
          <RefreshCw className="w-4 h-4 animate-spin text-indigo-400" />
          <span>Loading approval requests...</span>
        </div>
      ) : filteredRequests.length === 0 ? (
        <div className="p-6 text-center text-slate-400 text-xs border border-dashed border-slate-800 rounded-xl bg-slate-950/40">
          {filter === 'pending'
            ? 'All caught up! No pending subscription change requests right now.'
            : `No ${filter === 'all' ? '' : filter} subscription requests found.`}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredRequests.map((req) => {
            const currentPlanName = getPlanConfig(req.currentPlan, plans).name;
            const targetPlanName = getPlanConfig(req.targetPlan, plans).name;
            const TypeIcon =
              req.requestType === 'upgrade'
                ? ArrowUpCircle
                : req.requestType === 'downgrade'
                ? ArrowDownCircle
                : req.requestType === 'cycle_change'
                ? Repeat
                : RefreshCw;

            return (
              <div
                key={req.id}
                className={`p-4 rounded-2xl border flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition ${
                  req.status === 'pending'
                    ? 'bg-slate-950/80 border-amber-500/30'
                    : 'bg-slate-950/40 border-slate-800'
                }`}
              >
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-white text-sm flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                      <span>{req.businessName || req.workspaceName}</span>
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                        req.requestType === 'upgrade'
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                          : req.requestType === 'downgrade'
                          ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                          : 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30'
                      }`}
                    >
                      <TypeIcon className="w-3 h-3" />
                      <span>{req.requestType.replace('_', ' ')}</span>
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                        req.status === 'approved'
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                          : req.status === 'rejected'
                          ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                          : req.status === 'cancelled'
                          ? 'bg-slate-800 text-slate-400 border-slate-700'
                          : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                      }`}
                    >
                      {req.status === 'pending' && <Clock className="w-3 h-3" />}
                      {req.status === 'approved' && <CheckCircle2 className="w-3 h-3" />}
                      {req.status === 'rejected' && <XCircle className="w-3 h-3" />}
                      <span>{req.status}</span>
                    </span>
                  </div>

                  <div className="text-xs text-slate-300 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span>
                      <strong>{currentPlanName}</strong> ({req.currentBillingCycle})
                    </span>
                    <span className="text-slate-500">→</span>
                    <span className="text-white font-bold">
                      {targetPlanName} ({req.targetBillingCycle})
                    </span>
                    <span className="text-slate-600">•</span>
                    <span className="font-mono text-emerald-400 font-semibold">
                      Est. {formatINR(Number(req.estimatedTotalPayable) || 0)}
                    </span>
                    {(Number(req.estimatedCreditRollover) || 0) > 0 && (
                      <span className="text-[11px] text-amber-300 font-mono">
                        (Credit rollover: {formatINR(Number(req.estimatedCreditRollover) || 0)})
                      </span>
                    )}
                  </div>

                  <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span>By: {req.requestedByEmail}</span>
                    <span>
                      Requested:{' '}
                      {req.createdAt
                        ? new Date(req.createdAt).toLocaleDateString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          })
                        : '—'}
                    </span>
                    {req.gstin && <span className="font-mono">GSTIN: {req.gstin}</span>}
                    {req.paymentReference && (
                      <span className="font-mono text-indigo-300">
                        Ref: {req.paymentReference}
                      </span>
                    )}
                    {req.generatedInvoiceNumber && (
                      <span className="font-mono text-emerald-400 inline-flex items-center gap-1">
                        <FileText className="w-3 h-3" />
                        {req.generatedInvoiceNumber}
                      </span>
                    )}
                  </div>

                  {req.notes && (
                    <p className="text-[11px] text-slate-300 bg-slate-900/70 border border-slate-800 rounded-lg px-2.5 py-1.5 inline-block">
                      Tenant Note: {req.notes}
                    </p>
                  )}

                  {req.status !== 'pending' && req.reviewNotes && (
                    <p className="text-[11px] text-slate-400 italic">
                      Admin Note ({req.reviewedByEmail || 'Super Admin'}): {req.reviewNotes}
                    </p>
                  )}
                </div>

                {req.status === 'pending' && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openRejectModal(req)}
                      className="px-3.5 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Reject</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openApproveModal(req)}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-md shadow-emerald-600/20 cursor-pointer transition"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Approve & Apply</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Approve Confirmation Modal */}
      {approvingReq && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-sm">
          <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl p-6 space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                  <span>Approve Plan Change</span>
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  {approvingReq.businessName}:{' '}
                  {getPlanConfig(approvingReq.currentPlan, plans).name} →{' '}
                  <strong className="text-white">
                    {getPlanConfig(approvingReq.targetPlan, plans).name} ({approvingReq.targetBillingCycle})
                  </strong>
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <FullScreenButton mode="modal" />
                <button
                  type="button"
                  onClick={() => setApprovingReq(null)}
                  className="p-1 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <form onSubmit={handleConfirmApprove} className="space-y-4 text-xs">
              <div>
                <label className="text-slate-300 font-semibold block mb-1.5">
                  Subscription Validity Period
                </label>
                <select
                  value={applyMode}
                  onChange={(e) => setApplyMode(e.target.value as any)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-emerald-500"
                >
                  <option value="full_cycle">
                    Start new full {approvingReq.targetBillingCycle === 'annual' ? '12-month' : '1-month'} cycle
                  </option>
                  <option value="keep_period_end">
                    Keep existing expiry date (mid-cycle prorated switch)
                  </option>
                </select>
              </div>

              <label className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-950 border border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={issueInvoice}
                  onChange={(e) => setIssueInvoice(e.target.checked)}
                  className="rounded border-slate-700 text-emerald-500 focus:ring-emerald-500"
                />
                <span className="text-slate-200 font-medium">
                  Generate GST subscription invoice receipt upon approval
                </span>
              </label>

              {issueInvoice && (
                <div>
                  <label className="text-slate-300 font-semibold block mb-1.5">
                    Approval / Settlement Method
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as any)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-emerald-500"
                  >
                    <option value="Manual Approval">Manual Approval (Super Admin)</option>
                    <option value="UPI">Offline UPI Transfer</option>
                    <option value="Bank Transfer">NEFT / RTGS / IMPS Bank Transfer</option>
                    <option value="Admin Grant">Complimentary Admin Grant</option>
                  </select>
                </div>
              )}

              <div>
                <label className="text-slate-300 font-semibold block mb-1.5">
                  Admin Note (Optional)
                </label>
                <textarea
                  rows={2}
                  value={reviewNotes}
                  onChange={(e) => setReviewNotes(e.target.value)}
                  maxLength={500}
                  placeholder="e.g. Verified offline transfer and activated plan."
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setApprovingReq(null)}
                  disabled={processing}
                  className="px-3.5 py-2 rounded-xl text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={processing}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {processing ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  <span>Confirm Approval</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reject Confirmation Modal */}
      {rejectingReq && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-sm">
          <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl p-6 space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <XCircle className="w-5 h-5 text-rose-400" />
                  <span>Reject Plan Change Request</span>
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  Decline request from <strong className="text-white">{rejectingReq.businessName}</strong>. Their current plan remains unchanged.
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <FullScreenButton mode="modal" />
                <button
                  type="button"
                  onClick={() => setRejectingReq(null)}
                  className="p-1 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <form onSubmit={handleConfirmReject} className="space-y-4 text-xs">
              <div>
                <label className="text-slate-300 font-semibold block mb-1.5">
                  Rejection Reason (Shown to Workspace)
                </label>
                <textarea
                  rows={3}
                  value={reviewNotes}
                  onChange={(e) => setReviewNotes(e.target.value)}
                  maxLength={500}
                  placeholder="e.g. Please confirm offline payment reference before upgrading."
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white placeholder-slate-500 focus:outline-none focus:border-rose-500 resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setRejectingReq(null)}
                  disabled={processing}
                  className="px-3.5 py-2 rounded-xl text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={processing}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {processing ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <XCircle className="w-4 h-4" />
                  )}
                  <span>Confirm Reject</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
