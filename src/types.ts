export type SubscriptionPlanTier = 'free' | 'starter' | 'professional' | 'enterprise' | string;
export type SubscriptionBillingCycle = 'monthly' | 'annual';
export type SubscriptionStatus = 'active' | 'trial' | 'past_due' | 'suspended' | 'cancelled' | 'canceled' | 'expired';

export interface ArchitecturalPillar {
  id: string;
  title: string;
  description: string;
  icon: string;
  colorTheme: 'emerald' | 'indigo' | 'purple' | 'teal' | 'amber' | 'blue' | 'rose' | 'cyan';
  badge?: string;
  order: number;
  isActive: boolean;
  isBuiltIn?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface CustomerReview {
  id: string;
  authorName: string;
  roleOrTitle: string;
  companyName: string;
  location?: string;
  rating: number; // 1 to 5
  reviewText: string;
  badge?: string; // e.g. "Verified CA", "SME Owner", "Tax Consultant", "Enterprise Client"
  avatarUrl?: string;
  avatarBgColor?: 'emerald' | 'indigo' | 'purple' | 'teal' | 'amber' | 'blue' | 'rose' | 'cyan';
  order: number;
  isFeatured: boolean;
  isActive: boolean;
  isBuiltIn?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface FeatureBadge {
  id: string;
  title: string;
  description: string;
  icon: string;
  colorTheme: 'emerald' | 'indigo' | 'purple' | 'teal' | 'amber' | 'blue' | 'rose' | 'cyan';
  badgeText?: string;
  order: number;
  isActive: boolean;
  isBuiltIn?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface SubscriptionPlan {
  id: string;
  name: string;
  tagline: string;
  badge?: string;
  popular?: boolean;
  isBuiltIn?: boolean;
  status: 'active' | 'archived' | 'draft';
  monthlyPrice: number;
  annualPrice: number;
  monthlyEquivalentAnnual: number;
  maxUsers: number; // -1 for unlimited
  maxInvoicesPerMonth: number; // -1 for unlimited
  maxLedgers: number; // -1 for unlimited
  maxBranches: number; // -1 for unlimited
  features: string[];
  color: {
    badge: string;
    border: string;
    gradient: string;
    text: string;
    accent: string;
  };
  createdAt?: string;
  updatedAt?: string;
}

export type SubscriptionChangeRequestType = 'upgrade' | 'downgrade' | 'renewal' | 'cycle_change';
export type SubscriptionChangeRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface SubscriptionInvoice {
  id: string;
  workspaceId: string;
  invoiceNumber: string;
  date: string;
  plan: SubscriptionPlanTier;
  billingCycle: SubscriptionBillingCycle;
  baseAmount: number;
  gstRate: number; // usually 18%
  taxAmount: number;
  totalAmount: number;
  status: 'paid' | 'pending' | 'failed' | 'refunded';
  paymentMethod: 'UPI' | 'Bank Transfer' | 'Admin Grant' | 'Manual Approval' | 'Razorpay' | 'Card';
  transactionReference?: string;
  periodStart: string;
  periodEnd: string;
  notes?: string;
  pdfUrl?: string;
}

export interface SubscriptionChangeRequest {
  id: string;
  workspaceId: string;
  workspaceName: string;
  businessName: string;
  gstin?: string;
  requestedByEmail: string;
  requestedByName?: string;
  currentPlan: SubscriptionPlanTier;
  currentBillingCycle: SubscriptionBillingCycle;
  targetPlan: SubscriptionPlanTier;
  targetBillingCycle: SubscriptionBillingCycle;
  requestType: SubscriptionChangeRequestType;
  status: SubscriptionChangeRequestStatus;
  currentPlanAmount: number;
  targetPlanAmount: number;
  estimatedProratedBase: number;
  estimatedGstAmount: number;
  estimatedTotalPayable: number;
  estimatedCreditRollover: number;
  daysRemaining: number;
  paymentReference?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
  reviewedAt?: string;
  reviewedByEmail?: string;
  reviewNotes?: string;
  generatedInvoiceId?: string;
  generatedInvoiceNumber?: string;
}

export interface RenewalReminderLog {
  id: string;
  date: string;
  daysRemaining: number;
  channel: 'in_app' | 'email' | 'whatsapp';
  message: string;
  plan: SubscriptionPlanTier;
  billingCycle: SubscriptionBillingCycle;
  amount: number;
}

export interface Workspace {
  id: string;
  numericId?: number;
  name: string;
  slug?: string;
  businessName: string;
  tradeName?: string;
  gstin: string;
  stateCode: string;
  stateName: string;
  address: string;
  phone?: string;
  email?: string;
  bankName?: string;
  accountNumber?: string;
  ifscCode?: string;
  upiId?: string;
  ownerEmail: string;
  ownerName?: string;
  plan: SubscriptionPlanTier;
  status: 'active' | 'suspended' | 'trial';
  isDefault?: boolean;
  createdAt: string;
  updatedAt?: string;
  invoicePrefix?: string;
  purchasePrefix?: string;
  receiptPrefix?: string;
  membersCount?: number;
  invoicesCount?: number;
  // Multi-tenant onboarding & setup wizard
  setupCompleted?: boolean;
  onboardingStep?: number;
  filingFrequency?: 'monthly' | 'quarterly';
  financialYearStart?: string;
  // White-labeling & branding
  subdomain?: string;
  customDomain?: string;
  brandPrimaryColor?: string;
  brandLogoUrl?: string;
  digitalSignatureUrl?: string;
  watermarkText?: string;
  // Subscription fields
  billingCycle?: SubscriptionBillingCycle;
  subscriptionStatus?: SubscriptionStatus;
  trialEndsAt?: string;
  currentPeriodStart?: string;
  currentPeriodEnd?: string;
  cancelAtPeriodEnd?: boolean;
  autoRenew?: boolean;
  autoRenewReminderEnabled?: boolean;
  renewalReminderEmail?: string;
  renewalReminderDays?: number[];
  lastRenewalReminderSentAt?: string;
  renewalReminderLogs?: RenewalReminderLog[];
  maxUsers?: number;
  maxInvoicesPerMonth?: number;
  subscriptionInvoices?: SubscriptionInvoice[];
}

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  role: 'super_admin' | 'admin' | 'accountant' | 'auditor' | 'billing_operator';
  avatarUrl?: string;
}

export interface CompanyProfile {
  id?: number;
  workspaceId?: string;
  businessName: string;
  tradeName?: string;
  gstin: string;
  stateCode: string;
  stateName: string;
  address: string;
  phone?: string;
  email?: string;
  panNumber?: string;
  compositeScheme?: boolean;
  msmeNumber?: string;
  cinNumber?: string;
  website?: string;
  financialYear?: string;
  bankName?: string;
  accountNumber?: string;
  ifscCode?: string;
  upiId?: string;
  // Invoice Series & Duplicity Settings
  invoiceNumberingMode?: 'automatic' | 'manual';
  invoicePrefix?: string;
  invoiceSuffix?: string;
  nextInvoiceNumber?: number;
  invoicePadding?: number;
  preventDuplicateInvoiceNo?: boolean;
  purchaseNumberingMode?: 'automatic' | 'manual';
  purchasePrefix?: string;
  nextPurchaseNumber?: number;
  receiptPrefix?: string;
  nextReceiptNumber?: number;
  paymentPrefix?: string;
  nextPaymentNumber?: number;
  journalPrefix?: string;
  nextJournalNumber?: number;
  contraPrefix?: string;
  nextContraNumber?: number;
  // Sale Invoice Design & Layout Preferences
  invoiceDesignTemplate?:
    | 'modern'
    | 'classic'
    | 'compact'
    | 'minimal'
    | 'corporate'
    | 'stylish'
    | 'thermal'
    | 'industrial'
    | 'export';
  invoiceColorTheme?:
    | 'emerald'
    | 'blue'
    | 'indigo'
    | 'slate'
    | 'amber'
    | 'rose'
    | 'teal'
    | 'violet'
    | 'cyan';
  invoiceHeaderTitle?: string;
  invoiceSubtitle?: string;
  invoiceShowLogo?: boolean;
  invoiceLogoUrl?: string;
  invoiceShowBankDetails?: boolean;
  invoiceShowUpiQr?: boolean;
  invoiceShowAuthorizedSignatory?: boolean;
  invoiceSignatoryLabel?: string;
  invoiceSignatureUrl?: string;
  invoiceShowHsnSummary?: boolean;
  invoiceShowTerms?: boolean;
  defaultTerms?: string;
  defaultNotes?: string;
  // White-labeling & branding
  subdomain?: string;
  customDomain?: string;
  brandPrimaryColor?: string;
  brandLogoUrl?: string;
  digitalSignatureUrl?: string;
  watermarkText?: string;
  filingFrequency?: 'monthly' | 'quarterly';
  financialYearStart?: string;
}

export type TallyAddressType =
  | 'Primary / Billing'
  | 'Delivery / Ship-To'
  | 'Registered Office'
  | 'Branch Office'
  | 'Factory / Works'
  | 'Godown / Warehouse'
  | 'Site / Project Location'
  | string;

export interface PartyAddress {
  id: string;
  addressType: TallyAddressType;
  mailingName?: string;
  address: string;
  city?: string;
  pincode?: string;
  stateCode: string;
  stateName: string;
  country?: string;
  gstRegistrationType?: 'Regular' | 'Composition' | 'Unregistered' | 'SEZ';
  gstin?: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  isDefaultBilling?: boolean;
  isDefaultShipping?: boolean;
}

export interface Party {
  id: number;
  userId: number;
  workspaceId?: string;
  partyType: 'customer' | 'vendor';
  name: string;
  mailingName?: string;
  gstRegistrationType?: 'Regular' | 'Composition' | 'Unregistered' | 'SEZ';
  gstin?: string;
  stateCode?: string;
  stateName?: string;
  phone?: string;
  email?: string;
  address?: string;
  city?: string;
  pincode?: string;
  addresses?: PartyAddress[];
  openingBalance: string;
  balanceType: 'dr' | 'cr';
  totalInvoiced?: string;
  totalPaid?: string;
  currentBalance?: string;
  currentBalanceType?: 'dr' | 'cr';
  voucherCount?: number;
}

export interface InventoryItem {
  id: number;
  userId: number;
  workspaceId?: string;
  name: string;
  category?: string;
  sku?: string;
  description?: string;
  defaultWarranty?: string;
  hsnCode: string;
  unit: string;
  sellingPrice: string;
  purchasePrice: string;
  gstRate: string;
  openingStock: string;
  currentStock: string;
  minStockAlert: string;
}

export interface InvoiceItem {
  id?: number;
  itemId?: number;
  itemName: string;
  category?: string;
  description?: string;
  serialNumber?: string;
  warranty?: string;
  hsnCode: string;
  quantity: string;
  unit: string;
  rate: string;
  isTaxInclusive?: boolean;
  discountPercent: string;
  taxableValue: string;
  gstRate: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  total: string;
}

export type PurchaseGstType =
  | 'b2b_itc'         // Table 4(A)(5) - All other ITC (Standard B2B Purchases)
  | 'rcm'             // Table 4(A)(3) + 3.1(d) - Inward supplies liable to reverse charge
  | 'import_goods'    // Table 4(A)(1) - Import of goods
  | 'import_services' // Table 4(A)(2) - Import of services
  | 'ineligible_17_5' // Table 4(B)(1) - As per section 17(5) / blocked credit
  | 'exempt_nil';     // Table 5 - Exempt, Nil-rated and Non-GST inward supplies

export interface Invoice {
  id: number;
  userId: number;
  workspaceId?: string;
  partyId?: number;
  voucherType: 'sales' | 'purchase' | 'receipt' | 'payment';
  invoiceType?: 'tax_invoice' | 'bill_of_supply' | 'purchase_bill' | 'export_invoice' | 'debit_note' | 'credit_note' | string;
  purchaseType?: PurchaseGstType;
  saleType?:
    | 'regular'
    | 'bill_of_supply'
    | 'export_with_tax'
    | 'export_without_tax'
    | 'rcm'
    | 'sez'
    | 'import_overseas'
    | 'exempt_nil'
    | 'unregistered_rcm'
    | 'sez_inward'
    | string;
  taxMode?: 'exclusive' | 'inclusive';
  invoiceNumber: string;
  invoiceDate: string;
  dueDate?: string;
  partyName: string;
  partyGstin?: string;
  partyAddress?: string;
  partyPhone?: string;
  partyEmail?: string;
  partyStateCode?: string;
  partyStateName?: string;
  // Tally-style Multiple Address (Buyer / Bill-To & Consignee / Ship-To) fields
  billingAddressId?: string;
  billingAddressType?: string;
  billingMailingName?: string;
  billingAddress?: string;
  billingStateCode?: string;
  billingStateName?: string;
  billingPincode?: string;
  billingGstin?: string;
  shippingAddressId?: string;
  shippingAddressType?: string;
  consigneeName?: string;
  shippingAddress?: string;
  consigneeStateCode?: string;
  consigneeStateName?: string;
  consigneePincode?: string;
  consigneeGstin?: string;
  consigneeContact?: string;
  isSameAsBillingAddress?: boolean;
  placeOfSupply: string;
  isInterstate: boolean;
  subtotal: string;
  cgstTotal: string;
  sgstTotal: string;
  igstTotal: string;
  taxTotal: string;
  discountTotal: string;
  grandTotal: string;
  paidAmount: string;
  paymentStatus: 'paid' | 'partial' | 'unpaid';
  paymentMode: string;
  notes?: string;
  termsAndConditions?: string;
  ewayBillNumber?: string;
  status: 'active' | 'cancelled';
  createdAt: string;
  items?: InvoiceItem[];
}

export interface PaymentVoucher {
  id: number;
  userId: number;
  workspaceId?: string;
  voucherType: 'receipt' | 'payment';
  voucherNumber: string;
  date: string;
  partyId?: number;
  partyName: string;
  partyType: 'customer' | 'vendor';
  amount: string;
  paymentMode: 'cash' | 'bank_transfer' | 'upi' | 'cheque' | 'neft_rtgs';
  accountType: 'bank' | 'cash';
  bankName?: string;
  referenceNumber?: string;
  invoiceId?: number;
  invoiceNumber?: string;
  notes?: string;
  createdAt: string;
}

export interface JournalEntry {
  id: number;
  userId: number;
  workspaceId?: string;
  entryType: 'journal' | 'contra' | 'debit_note' | 'credit_note' | 'adjustment' | 'opening';
  voucherNumber: string;
  date: string;
  referenceNumber?: string;
  debitAccount: string;
  creditAccount: string;
  debitPartyId?: number;
  creditPartyId?: number;
  amount: string;
  narration: string;
  createdAt: string;
}

export interface DayBookEntry {
  id: string;
  date: string;
  voucherType: 'sales' | 'purchase' | 'receipt' | 'payment' | 'expense' | 'journal' | 'contra' | 'debit_note' | 'credit_note';
  voucherNumber: string;
  account: string;
  oppositeAccount?: string;
  narration: string;
  debitAmount: number;
  creditAmount: number;
  sourceId: number;
}

export interface TrialBalanceItem {
  accountName: string;
  groupName: 'Current Assets' | 'Fixed Assets' | 'Current Liabilities' | 'Capital & Equity' | 'Direct Incomes' | 'Indirect Incomes' | 'Direct Expenses' | 'Indirect Expenses';
  openingDebit: number;
  openingCredit: number;
  debitMovement: number;
  creditMovement: number;
  closingDebit: number;
  closingCredit: number;
}

export interface Expense {
  id: number;
  userId: number;
  workspaceId?: string;
  category: string;
  amount: string;
  date: string;
  paymentMode: string;
  referenceNumber?: string;
  vendorName?: string;
  gstin?: string;
  gstPaid: string;
  itcEligible: boolean;
  receiptUrl?: string;
  description?: string;
}

export interface FinancialSummary {
  totalSales: number;
  totalPurchases: number;
  totalExpenses: number;
  grossProfit: number;
  netProfit: number;
  totalTaxCollected: number;
  totalTaxPaidOnExpenses: number;
  netGstPayable: number;
  totalReceivables: number;
  totalPayables: number;
  totalStockValuation: number;
  totalInvoicesCount: number;
  partiesCount: number;
  inventoryCount: number;
  chequesCount?: number;
  chequesInHandAmount?: number;
}

export interface ActivityLog {
  id: number;
  userId: number;
  workspaceId?: string;
  userEmail: string;
  action: string;
  entityType: string;
  entityId?: string;
  details?: string;
  createdAt: string;
}

export interface ChequeBook {
  id: number;
  userId: number;
  workspaceId?: string;
  bankName: string;
  accountNumber?: string;
  bookName: string;
  seriesPrefix?: string;
  startNumber: number;
  endNumber: number;
  totalLeaves: number;
  usedLeaves: number;
  status: 'active' | 'exhausted' | 'surrendered';
  createdAt: string;
}

export interface Cheque {
  id: number;
  userId: number;
  workspaceId?: string;
  chequeBookId?: number;
  chequeType: 'inward' | 'outward'; // inward = received (customer), outward = issued (vendor/expense)
  chequeNumber: string; // e.g. "000101"
  chequeDate: string; // YYYY-MM-DD
  amount: string;
  partyId?: number;
  payeeName: string; // Drawer or Payee
  bankName: string; // Drawee / Issuing Bank
  branchName?: string;
  ifscCode?: string;
  depositBank?: string; // Company bank where deposited or drawn from
  status: 'in_hand' | 'deposited' | 'cleared' | 'bounced' | 'cancelled' | 'stopped';
  isPdc: boolean; // Post-Dated Cheque
  isAccountPayee: boolean;
  depositDate?: string;
  clearanceDate?: string;
  bounceDate?: string;
  bounceReason?: string;
  bounceCharges?: string;
  voucherId?: number;
  invoiceId?: number;
  referenceNumber?: string;
  remarks?: string;
  createdAt: string;
}

export interface BankTransaction {
  id: string;
  date: string; // YYYY-MM-DD
  valueDate?: string;
  narration: string;
  refNumber?: string;
  withdrawal: number; // Debit / Outflow
  deposit: number; // Credit / Inflow
  balance?: number;
  reconciled: boolean;
  matchedVoucherType?: 'receipt' | 'payment' | 'cheque' | 'expense' | 'journal' | null;
  matchedVoucherId?: number | null;
  matchedVoucherNumber?: string | null;
  matchedPartyName?: string | null;
  matchedAmount?: number | null;
  matchConfidence?: number; // 0 - 100%
  matchReason?: string;
  reconciledAt?: string | null;
  notes?: string | null;
}

export interface BankStatement {
  id: number;
  userId: number;
  workspaceId?: string;
  bankName: string;
  accountNumber?: string;
  fileName: string;
  statementStartDate?: string;
  statementEndDate?: string;
  openingBalance: string;
  closingBalance: string;
  totalCredits: string;
  totalDebits: string;
  transactionsCount: number;
  reconciledCount: number;
  transactions: BankTransaction[];
  status: 'active' | 'archived';
  createdAt: string;
}

export type SettingsTab =
  | 'general'
  | 'numbering'
  | 'design'
  | 'banking'
  | 'terms'
  | 'roles'
  | 'subscription'
  | 'whitelabel'
  | 'migration'
  | 'cloudsql';

export type HomepageSectionKey =
  | 'hero'
  | 'gst-calculator'
  | 'pillars'
  | 'trust-metrics'
  | 'pricing'
  | 'reviews'
  | 'security-compliance'
  | 'faqs'
  | 'cta-banner'
  | string;

export interface HomepageSection {
  id: string;
  key: HomepageSectionKey;
  title: string;
  subtitle?: string;
  category: 'core' | 'tools' | 'social_proof' | 'commercial' | 'compliance';
  icon: string;
  order: number;
  isVisible: boolean;
  isBuiltIn?: boolean;
  customBadge?: string;
  badgeText?: string;
  customHtml?: string;
  description: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface HomepageFaq {
  id: string;
  question: string;
  answer: string;
  category?: string;
  order: number;
  isActive: boolean;
  isBuiltIn?: boolean;
  createdAt?: string;
  updatedAt?: string;
}
