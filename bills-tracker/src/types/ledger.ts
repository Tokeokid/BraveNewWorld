export type BillGroup = 'douglasville' | 'valencia' | 'other' | 'credit_cards' | 'loans';

export type BillCategory =
  | 'mortgage'
  | 'rent'
  | 'electricity'
  | 'gas'
  | 'water'
  | 'internet'
  | 'trash'
  | 'hoa'
  | 'insurance'
  | 'phone'
  | 'subscriptions'
  | 'credit_card'
  | 'loan'
  | 'maintenance'
  | 'taxes'
  | 'other';

export type BillFrequency = 'monthly' | 'quarterly' | 'semiannual' | 'annual';

export type PayScheduleType = 'monthly' | 'semimonthly' | 'biweekly' | 'weekly' | 'custom';

export type NavPage =
  | 'overview'
  | 'trends'
  | 'loans'
  | 'douglasville'
  | 'valencia'
  | 'other'
  | 'credit_cards'
  | 'paydays'
  | 'months'
  | 'agents';

export interface PartialPayment {
  id: string;
  amount: number;
  paidAt: string;
  note?: string;
}

export interface BillItem {
  id: string;
  name: string;
  group: BillGroup;
  category: BillCategory;
  /** Day of month (1-31) when due */
  dueDay: number;
  /** Monthly amount due (or cycle amount for non-monthly bills) */
  amountDue: number;
  /** Whether fully paid for the active month */
  paid: boolean;
  /** Total paid so far this month (supports partial payments) */
  paidAmount: number;
  /** ISO timestamp when marked paid */
  paidAt: string | null;
  /** Partial payment records for the active month */
  partialPayments: PartialPayment[];
  /** Whether enrolled in autopay */
  autopay: boolean;
  /** Billing cycle frequency; non-monthly bills calculate monthly set-asides */
  frequency: BillFrequency;
  /** Accumulated sinking-fund set-aside balance for non-monthly bills */
  setAsideSaved: number;
  /** True for variable utility bills (electricity, gas, water) to compute rolling estimates */
  isVariable: boolean;
  /** Last month's amount due, used to trigger bill-change alerts */
  previousAmount: number | null;
  /** Manual payday override (PaydayEvent.id or IncomeSource.id + day key); null means auto-assign */
  paydayOverrideId: string | null;
  /** Optional freeform notes (must never contain account/card/tax IDs) */
  notes: string;

  // Loan-specific fields (blank stays null — never invented)
  balance?: number | null;
  apr?: number | null;
  minimumPayment?: number | null;

  // Credit card optional fields (blank stays null — never card numbers)
  creditLimit?: number | null;
  statementBalance?: number | null;
}

export interface IncomeSource {
  id: string;
  name: string;
  /** Net take-home amount per paycheck */
  amount: number;
  schedule: PayScheduleType;
  /** Days of month (1-31) for monthly, semimonthly, or custom schedules */
  payDays: number[];
  /** Reference ISO date (YYYY-MM-DD) for biweekly or weekly schedules */
  anchorDate?: string | null;
  active: boolean;
  notes?: string;
}

export interface PaydayOccurrence {
  /** Stable occurrence id within the month, e.g. `${sourceId}:d${day}` */
  id: string;
  sourceId: string;
  sourceName: string;
  day: number;
  dateIso: string;
  amount: number;
}

export interface BillPaydayAssignment {
  bill: BillItem;
  payday: PaydayOccurrence | null;
  isOverride: boolean;
  isLate: boolean;
  daysLate: number;
  /** Signed distance in days: payday.day - bill.dueDay */
  dayDelta: number;
}

export interface SavingsGoal {
  id: string;
  name: string;
  targetAmount: number;
  currentAmount: number;
  monthlyContribution: number;
  targetDate: string | null;
  accent: 'cyan' | 'emerald' | 'indigo' | 'amber' | 'rose';
  notes?: string;
}

export interface PaymentLogEntry {
  id: string;
  monthKey: string;
  billId: string;
  billName: string;
  group: BillGroup;
  category: BillCategory;
  amount: number;
  type: 'full' | 'partial' | 'unpaid_revert';
  paidAt: string;
  note?: string;
}

export interface ArchivedMonthSummary {
  totalIncome: number;
  totalBills: number;
  totalLoans: number;
  totalPaid: number;
  totalUnpaid: number;
  leftover: number;
  autopayCount: number;
  billCount: number;
  douglasvilleTotal: number;
  valenciaTotal: number;
  otherTotal: number;
  creditCardsTotal: number;
  byCategory: Record<string, number>;
}

export interface ArchivedMonth {
  monthKey: string; // YYYY-MM
  archivedAt: string;
  bills: BillItem[];
  incomeSources: IncomeSource[];
  paydays: PaydayOccurrence[];
  paymentLog: PaymentLogEntry[];
  summary: ArchivedMonthSummary;
}

export type AgentPatchOpType =
  | 'add_bill'
  | 'update_bill'
  | 'delete_bill'
  | 'mark_paid'
  | 'add_income'
  | 'update_income'
  | 'delete_income'
  | 'add_goal'
  | 'update_goal'
  | 'delete_goal'
  | 'update_settings';

export interface AgentPatchOperation {
  op: AgentPatchOpType;
  id?: string;
  /** Optional name match fallback when updating/deleting by name */
  matchName?: string;
  data?: Record<string, unknown>;
  paid?: boolean;
  paidAmount?: number;
  note?: string;
}

export interface AgentPatchPayload {
  schemaVersion?: number;
  sourceAgent?: string;
  summary?: string;
  operations?: AgentPatchOperation[];
  /** Optional full state import */
  fullState?: Partial<LedgerState>;
}

export interface AgentChangeLogEntry {
  id: string;
  timestamp: string;
  sourceAgent: string;
  summary: string;
  status: 'applied' | 'rejected' | 'rolled_back';
  operationCount: number;
  operations: AgentPatchOperation[];
  diffSummary: string[];
}

export interface AppSettings {
  theme: 'dark' | 'light';
  dueSoonDays: number;
  notificationsEnabled: boolean;
  hapticsEnabled: boolean;
  /** Optional manual override for extra monthly loan payoff amount; null = use income surplus suggestion */
  extraLoanPaymentOverride: number | null;
}

export interface LedgerState {
  schemaVersion: number;
  activeMonth: string; // YYYY-MM
  isSampleData: boolean;
  bills: BillItem[];
  incomeSources: IncomeSource[];
  savingsGoals: SavingsGoal[];
  paymentLog: PaymentLogEntry[];
  archivedMonths: ArchivedMonth[];
  agentChangeLog: AgentChangeLogEntry[];
  dismissedAlerts: string[];
  settings: AppSettings;
  updatedAt: string;
}

export const BILL_GROUP_LABELS: Record<BillGroup, string> = {
  douglasville: 'Douglasville',
  valencia: 'Valencia',
  other: 'Other',
  credit_cards: 'Credit Cards',
  loans: 'Loans',
};

export const BILL_CATEGORY_LABELS: Record<BillCategory, string> = {
  mortgage: 'Mortgage',
  rent: 'Rent',
  electricity: 'Electricity',
  gas: 'Gas',
  water: 'Water',
  internet: 'Internet',
  trash: 'Trash & Recycling',
  hoa: 'HOA',
  insurance: 'Insurance',
  phone: 'Phone',
  subscriptions: 'Subscriptions',
  credit_card: 'Credit Card',
  loan: 'Loan',
  maintenance: 'Maintenance',
  taxes: 'Property Tax',
  other: 'Other',
};

export const FREQUENCY_MONTHS: Record<BillFrequency, number> = {
  monthly: 1,
  quarterly: 3,
  semiannual: 6,
  annual: 12,
};

export const FREQUENCY_LABELS: Record<BillFrequency, string> = {
  monthly: 'Monthly',
  quarterly: 'Quarterly (3 mo)',
  semiannual: 'Semi-Annual (6 mo)',
  annual: 'Annual (12 mo)',
};
