// src/db/subscriptionRequests.ts
import { db, COLLECTIONS } from './index';
import {
  Workspace,
  SubscriptionPlanTier,
  SubscriptionBillingCycle,
  SubscriptionChangeRequest,
  SubscriptionInvoice,
} from '../types';
import {
  PlanTierConfig,
  getPlanConfig,
  getCachedSubscriptionPlans,
  calculateSubscriptionCost,
  formatINR,
} from '../data/subscriptionPlans';
import { calculateProratedSubscription } from '../lib/prorationCalculator';
import { getAllSubscriptionPlans } from './subscriptionPlans';
import { recordSubscriptionInvoice } from './subscriptions';
import { logActivity } from './dataService';
import { auth } from '../lib/firebase';
import { getStoredSession } from '../lib/sessionSecurity';

const SUPER_ADMIN_EMAIL = 'nawarkuldeep@gmail.com';

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string) {
  const currentAuth = auth?.currentUser;
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: currentAuth?.uid,
      email: currentAuth?.email,
    },
  };
  console.error('Firestore Error in subscription_change_requests:', JSON.stringify(errInfo));
  throw error instanceof Error ? error : new Error(String(error));
}

function dispatchRequestsUpdated() {
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent('subscription_requests_updated'));
    } catch {
      // ignore
    }
  }
}

async function resolvePlans(passedPlans?: PlanTierConfig[]): Promise<PlanTierConfig[]> {
  if (passedPlans && passedPlans.length > 0) return passedPlans;
  try {
    const fetched = await getAllSubscriptionPlans();
    if (fetched && fetched.length > 0) return fetched;
  } catch {
    // fallback to cache
  }
  return getCachedSubscriptionPlans();
}

function assertSuperAdminAccess(reviewerEmail?: string) {
  const authEmail = (auth?.currentUser?.email || '').toLowerCase().trim();
  const session = typeof window !== 'undefined' ? getStoredSession() : null;
  const sessionEmail = (session?.email || '').toLowerCase().trim();
  const sessionRole = session?.role;
  const passedEmail = (reviewerEmail || '').toLowerCase().trim();

  const isAuthorized =
    authEmail === SUPER_ADMIN_EMAIL ||
    sessionEmail === SUPER_ADMIN_EMAIL ||
    sessionRole === 'super_admin' ||
    passedEmail === SUPER_ADMIN_EMAIL;

  if (!isAuthorized) {
    throw new Error('Only the Super Administrator can approve or reject subscription change requests.');
  }
}

/**
 * Fetch all subscription change requests (optionally filtered by workspace)
 */
export async function getAllSubscriptionChangeRequests(
  workspaceId?: string
): Promise<SubscriptionChangeRequest[]> {
  const path = COLLECTIONS.SUBSCRIPTION_CHANGE_REQUESTS;
  try {
    const snap = await Promise.race([
      db.collection(path).get(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Request timed out loading subscription requests.')), 10000)
      ),
    ]);
    if (!snap || snap.empty) return [];

    let list: SubscriptionChangeRequest[] = snap.docs.map((d: any) => ({
      ...(d.data() as SubscriptionChangeRequest),
      id: d.id,
    }));

    if (workspaceId) {
      list = list.filter((req) => req.workspaceId === workspaceId);
    }

    return list.sort(
      (a, b) => (new Date(b.createdAt || 0).getTime() || 0) - (new Date(a.createdAt || 0).getTime() || 0)
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
    return [];
  }
}

/**
 * Create a new subscription upgrade / downgrade / cycle change / renewal request
 * for Super Admin review & approval. Does NOT modify workspace plan until approved.
 */
export async function createSubscriptionChangeRequest(params: {
  workspace: Workspace;
  targetPlan: SubscriptionPlanTier;
  targetBillingCycle: SubscriptionBillingCycle;
  requestedByEmail?: string;
  requestedByName?: string;
  paymentReference?: string;
  notes?: string;
  availablePlans?: PlanTierConfig[];
  replaceExistingPending?: boolean;
}): Promise<SubscriptionChangeRequest> {
  const {
    workspace,
    targetPlan,
    targetBillingCycle,
    requestedByEmail,
    requestedByName,
    paymentReference = '',
    notes = '',
    availablePlans,
    replaceExistingPending = true,
  } = params;

  const path = COLLECTIONS.SUBSCRIPTION_CHANGE_REQUESTS;

  try {
    const plans = await resolvePlans(availablePlans);
    const proration = calculateProratedSubscription(workspace, targetPlan, targetBillingCycle, plans);
    const currentPlanCost = calculateSubscriptionCost(
      workspace.plan || 'free',
      workspace.billingCycle || 'annual',
      plans
    );
    const targetPlanCost = calculateSubscriptionCost(targetPlan, targetBillingCycle, plans);

    const now = new Date().toISOString();

    // Check for existing pending requests for this workspace
    const existingAll = await getAllSubscriptionChangeRequests(workspace.id);
    const pendingList = existingAll.filter((r) => r.status === 'pending');

    if (pendingList.length > 0 && !replaceExistingPending) {
      throw new Error(
        'You already have a pending plan change request awaiting Super Admin approval. Cancel it first to submit a new request.'
      );
    }

    // Supersede any old pending request cleanly so Super Admin sees only the latest request
    for (const oldReq of pendingList) {
      await db.collection(path).doc(oldReq.id).update({
        status: 'cancelled',
        reviewNotes: 'Superseded by a newer request from workspace.',
        updatedAt: now,
      });
    }

    const requestId = `sub-req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const requesterEmail =
      (requestedByEmail || auth?.currentUser?.email || workspace.ownerEmail || 'workspace-admin@local').trim();

    const newRequest: SubscriptionChangeRequest = {
      id: requestId,
      workspaceId: workspace.id,
      workspaceName: workspace.name || workspace.businessName || 'Workspace',
      businessName: workspace.businessName || workspace.name || 'Business Entity',
      gstin: workspace.gstin || '',
      requestedByEmail: requesterEmail,
      requestedByName: requestedByName || workspace.ownerName || '',
      currentPlan: workspace.plan || 'free',
      currentBillingCycle: workspace.billingCycle || 'annual',
      targetPlan,
      targetBillingCycle,
      requestType: proration.requestType,
      status: 'pending',
      currentPlanAmount: currentPlanCost.totalAmount,
      targetPlanAmount: targetPlanCost.totalAmount,
      estimatedProratedBase: proration.netProratedBase,
      estimatedGstAmount: proration.gstAmount,
      estimatedTotalPayable: proration.totalNetPayable,
      estimatedCreditRollover: proration.creditRollOver,
      daysRemaining: proration.daysRemaining,
      paymentReference: paymentReference.trim().slice(0, 128),
      notes: notes.trim().slice(0, 1000),
      createdAt: now,
      updatedAt: now,
    };

    await db.collection(path).doc(requestId).set(newRequest);

    try {
      await logActivity(
        1,
        requesterEmail,
        'REQUEST_SUBSCRIPTION_CHANGE',
        'subscription_change_request',
        requestId,
        `Requested ${newRequest.requestType.toUpperCase()} for "${newRequest.businessName}": ${newRequest.currentPlan.toUpperCase()} (${newRequest.currentBillingCycle}) → ${newRequest.targetPlan.toUpperCase()} (${newRequest.targetBillingCycle}). Estimated payable: ${formatINR(newRequest.estimatedTotalPayable)}`
      );
    } catch (logErr) {
      console.warn('Could not log subscription request activity:', logErr);
    }

    dispatchRequestsUpdated();
    return newRequest;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
    throw err;
  }
}

/**
 * Cancel a pending request (by the requesting workspace user or Super Admin)
 */
export async function cancelSubscriptionChangeRequest(
  requestId: string,
  actorEmail?: string
): Promise<SubscriptionChangeRequest> {
  const path = `${COLLECTIONS.SUBSCRIPTION_CHANGE_REQUESTS}/${requestId}`;
  try {
    const ref = db.collection(COLLECTIONS.SUBSCRIPTION_CHANGE_REQUESTS).doc(requestId);
    const snap = await ref.get();
    if (!snap.exists) {
      throw new Error('Subscription change request not found.');
    }

    const existing = snap.data() as SubscriptionChangeRequest;
    if (existing.status !== 'pending') {
      throw new Error(`Only pending requests can be cancelled (current status: ${existing.status}).`);
    }

    const now = new Date().toISOString();
    const updatedFields: Partial<SubscriptionChangeRequest> = {
      status: 'cancelled',
      reviewNotes: 'Cancelled by workspace before Super Admin review.',
      updatedAt: now,
    };

    await ref.update(updatedFields);

    try {
      await logActivity(
        1,
        actorEmail || existing.requestedByEmail || 'workspace',
        'CANCEL_SUBSCRIPTION_REQUEST',
        'subscription_change_request',
        requestId,
        `Cancelled pending ${existing.requestType.toUpperCase()} request for "${existing.businessName}"`
      );
    } catch (logErr) {
      console.warn('Could not log cancel activity:', logErr);
    }

    dispatchRequestsUpdated();
    return { ...existing, ...updatedFields, id: requestId };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
    throw err;
  }
}

/**
 * Approve a pending subscription change request (Super Admin ONLY).
 * Applies plan, billing cycle, limits, period dates, and optionally records a GST invoice.
 */
export async function approveSubscriptionChangeRequest(
  requestId: string,
  options?: {
    reviewerEmail?: string;
    reviewNotes?: string;
    applyMode?: 'full_cycle' | 'keep_period_end';
    issueInvoice?: boolean;
    paymentMethod?: SubscriptionInvoice['paymentMethod'];
    availablePlans?: PlanTierConfig[];
  }
): Promise<{
  request: SubscriptionChangeRequest;
  workspace: Workspace;
  invoice: SubscriptionInvoice | null;
}> {
  const reviewerEmail = (
    options?.reviewerEmail ||
    auth?.currentUser?.email ||
    getStoredSession()?.email ||
    SUPER_ADMIN_EMAIL
  ).trim();

  assertSuperAdminAccess(reviewerEmail);

  const reqPath = `${COLLECTIONS.SUBSCRIPTION_CHANGE_REQUESTS}/${requestId}`;
  try {
    const reqRef = db.collection(COLLECTIONS.SUBSCRIPTION_CHANGE_REQUESTS).doc(requestId);
    const reqSnap = await reqRef.get();
    if (!reqSnap.exists) {
      throw new Error('Subscription change request not found.');
    }

    const req = reqSnap.data() as SubscriptionChangeRequest;
    if (req.status !== 'pending') {
      throw new Error(`Request has already been processed (status: ${req.status}).`);
    }

    const wsRef = db.collection(COLLECTIONS.WORKSPACES).doc(req.workspaceId);
    const wsSnap = await wsRef.get();
    if (!wsSnap.exists) {
      throw new Error(`Workspace "${req.workspaceName}" (${req.workspaceId}) no longer exists.`);
    }

    const workspace = wsSnap.data() as Workspace;
    const plans = await resolvePlans(options?.availablePlans);
    const targetPlanCfg = getPlanConfig(req.targetPlan, plans);
    const now = new Date();
    const nowIso = now.toISOString();

    const existingEndMs = workspace.currentPeriodEnd ? new Date(workspace.currentPeriodEnd).getTime() : 0;
    const hasUnexpiredPaidPeriod = workspace.plan !== 'free' && existingEndMs > now.getTime();

    const defaultApplyMode: 'full_cycle' | 'keep_period_end' =
      req.requestType === 'renewal' ||
      req.requestType === 'cycle_change' ||
      !hasUnexpiredPaidPeriod
        ? 'full_cycle'
        : 'full_cycle';
    const applyMode = options?.applyMode || defaultApplyMode;

    let newPeriodStart = nowIso;
    let newPeriodEnd: string;

    if (req.requestType === 'renewal' && hasUnexpiredPaidPeriod) {
      newPeriodStart = workspace.currentPeriodStart || nowIso;
      const nextEnd = new Date(existingEndMs);
      if (req.targetBillingCycle === 'annual') {
        nextEnd.setFullYear(nextEnd.getFullYear() + 1);
      } else {
        nextEnd.setMonth(nextEnd.getMonth() + 1);
      }
      newPeriodEnd = nextEnd.toISOString();
    } else if (applyMode === 'keep_period_end' && hasUnexpiredPaidPeriod && workspace.currentPeriodEnd) {
      newPeriodStart = workspace.currentPeriodStart || nowIso;
      newPeriodEnd = workspace.currentPeriodEnd;
    } else {
      newPeriodStart = nowIso;
      const nextEnd = new Date(now);
      if (req.targetBillingCycle === 'annual') {
        nextEnd.setFullYear(nextEnd.getFullYear() + 1);
      } else {
        nextEnd.setMonth(nextEnd.getMonth() + 1);
      }
      newPeriodEnd = nextEnd.toISOString();
    }

    const shouldIssueInvoice = options?.issueInvoice ?? req.estimatedTotalPayable > 0;
    const paymentMethod: SubscriptionInvoice['paymentMethod'] =
      options?.paymentMethod || (req.paymentReference ? 'UPI' : 'Manual Approval');

    let invoice: SubscriptionInvoice | null = null;
    if (shouldIssueInvoice) {
      const targetCost = calculateSubscriptionCost(req.targetPlan, req.targetBillingCycle, plans);
      const useProratedAmounts = applyMode === 'keep_period_end' && hasUnexpiredPaidPeriod;
      const baseAmount = useProratedAmounts ? req.estimatedProratedBase : targetCost.baseAmount;
      const taxAmount = useProratedAmounts ? req.estimatedGstAmount : targetCost.gstAmount;
      const totalAmount = useProratedAmounts ? req.estimatedTotalPayable : targetCost.totalAmount;

      invoice = await recordSubscriptionInvoice({
        workspaceId: workspace.id,
        plan: req.targetPlan,
        billingCycle: req.targetBillingCycle,
        paymentMethod,
        transactionReference: req.paymentReference || `APP-${requestId.slice(-6).toUpperCase()}`,
        notes: `Super Admin approved ${req.requestType} (${req.currentPlan} → ${req.targetPlan}, ${req.targetBillingCycle}). ${options?.reviewNotes || req.notes || ''}`.trim(),
        creatorEmail: reviewerEmail,
        baseAmountOverride: baseAmount,
        taxAmountOverride: taxAmount,
        totalAmountOverride: totalAmount,
        periodStartOverride: newPeriodStart,
        periodEndOverride: newPeriodEnd,
        availablePlans: plans,
      });
    } else {
      // Directly update workspace without generating a billing invoice
      await wsRef.update({
        plan: req.targetPlan,
        billingCycle: req.targetBillingCycle,
        subscriptionStatus: 'active',
        status: 'active',
        currentPeriodStart: newPeriodStart,
        currentPeriodEnd: newPeriodEnd,
        maxUsers: targetPlanCfg.maxUsers ?? -1,
        maxInvoicesPerMonth: targetPlanCfg.maxInvoicesPerMonth ?? -1,
        updatedAt: nowIso,
      });
    }

    const updatedInvoices = invoice
      ? [invoice, ...(workspace.subscriptionInvoices || []).filter((i) => i.id !== invoice!.id)].slice(0, 50)
      : workspace.subscriptionInvoices;

    const updatedWorkspace: Workspace = {
      ...workspace,
      id: req.workspaceId,
      plan: req.targetPlan,
      billingCycle: req.targetBillingCycle,
      subscriptionStatus: 'active',
      status: 'active',
      currentPeriodStart: newPeriodStart,
      currentPeriodEnd: newPeriodEnd,
      maxUsers: targetPlanCfg.maxUsers ?? -1,
      maxInvoicesPerMonth: targetPlanCfg.maxInvoicesPerMonth ?? -1,
      subscriptionInvoices: updatedInvoices,
      updatedAt: nowIso,
    };

    const reqUpdates: Partial<SubscriptionChangeRequest> = {
      status: 'approved',
      reviewedAt: nowIso,
      reviewedByEmail: reviewerEmail,
      reviewNotes: (options?.reviewNotes || 'Approved by Super Administrator.').trim().slice(0, 1000),
      generatedInvoiceId: invoice?.id || '',
      generatedInvoiceNumber: invoice?.invoiceNumber || '',
      updatedAt: nowIso,
    };

    await reqRef.update(reqUpdates);

    try {
      await logActivity(
        1,
        reviewerEmail,
        'APPROVE_SUBSCRIPTION_CHANGE',
        'subscription_change_request',
        requestId,
        `Approved ${req.requestType.toUpperCase()} for "${req.businessName}": ${req.currentPlan.toUpperCase()} → ${req.targetPlan.toUpperCase()} (${req.targetBillingCycle}).${invoice ? ` Invoice #${invoice.invoiceNumber} issued.` : ' No invoice generated.'}`
      );
    } catch (logErr) {
      console.warn('Could not log approval activity:', logErr);
    }

    dispatchRequestsUpdated();
    return {
      request: { ...req, ...reqUpdates, id: requestId },
      workspace: updatedWorkspace,
      invoice,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, reqPath);
    throw err;
  }
}

/**
 * Reject a pending subscription change request (Super Admin ONLY).
 */
export async function rejectSubscriptionChangeRequest(
  requestId: string,
  reviewNotes: string,
  reviewerEmail?: string
): Promise<SubscriptionChangeRequest> {
  const actorEmail = (
    reviewerEmail ||
    auth?.currentUser?.email ||
    getStoredSession()?.email ||
    SUPER_ADMIN_EMAIL
  ).trim();

  assertSuperAdminAccess(actorEmail);

  const reqPath = `${COLLECTIONS.SUBSCRIPTION_CHANGE_REQUESTS}/${requestId}`;
  try {
    const reqRef = db.collection(COLLECTIONS.SUBSCRIPTION_CHANGE_REQUESTS).doc(requestId);
    const reqSnap = await reqRef.get();
    if (!reqSnap.exists) {
      throw new Error('Subscription change request not found.');
    }

    const req = reqSnap.data() as SubscriptionChangeRequest;
    if (req.status !== 'pending') {
      throw new Error(`Request has already been processed (status: ${req.status}).`);
    }

    const nowIso = new Date().toISOString();
    const reqUpdates: Partial<SubscriptionChangeRequest> = {
      status: 'rejected',
      reviewedAt: nowIso,
      reviewedByEmail: actorEmail,
      reviewNotes: (reviewNotes || 'Request declined by Super Administrator.').trim().slice(0, 1000),
      updatedAt: nowIso,
    };

    await reqRef.update(reqUpdates);

    try {
      await logActivity(
        1,
        actorEmail,
        'REJECT_SUBSCRIPTION_CHANGE',
        'subscription_change_request',
        requestId,
        `Rejected ${req.requestType.toUpperCase()} request for "${req.businessName}" (${req.currentPlan} → ${req.targetPlan}). Reason: ${reqUpdates.reviewNotes}`
      );
    } catch (logErr) {
      console.warn('Could not log rejection activity:', logErr);
    }

    dispatchRequestsUpdated();
    return { ...req, ...reqUpdates, id: requestId };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, reqPath);
    throw err;
  }
}
