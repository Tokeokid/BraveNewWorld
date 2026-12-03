import {
  FREQUENCY_MONTHS,
  type ArchivedMonth,
  type ArchivedMonthSummary,
  type BillCategory,
  type BillItem,
  type LedgerState,
} from '../types/ledger';
import { clampDueDay, nextMonthKey, parseMonthKey } from './format';
import { generatePaydaysForMonth } from './paydayEngine';

export interface SafeToSpendBreakdown {
  totalIncome: number;
  totalBillsAndLoans: number;
  totalLoans: number;
  totalNonLoanBills: number;
  totalPaid: number;
  totalRemainingUnpaid: number;
  monthlySetAsides: number;
  monthlySavingsGoals: number;
  leftoverAfterBills: number;
  safeToSpend: number;
  paidPercent: number;
}

export interface BillChangeAlert {
  id: string;
  billId: string;
  billName: string;
  group: BillItem['group'];
  previousAmount: number;
  currentAmount: number;
  delta: number;
  percentChange: number;
}

export interface VariableBillEstimate {
  estimatedAmount: number;
  sampleMonths: number;
  minAmount: number;
  maxAmount: number;
  varianceVsCurrent: number;
}

export interface CategoryYtdStats {
  category: BillCategory;
  totalYtd: number;
  averageMonthly: number;
  highest: { monthKey: string; amount: number } | null;
  lowest: { monthKey: string; amount: number } | null;
  series: Array<{ monthKey: string; amount: number; isCurrent: boolean }>;
}

export interface MonthlyTrendPoint {
  monthKey: string;
  isCurrent: boolean;
  totalIncome: number;
  totalBills: number;
  totalLoans: number;
  billsPctOfIncome: number;
  douglasville: number;
  valencia: number;
  other: number;
  creditCards: number;
  momDelta: number | null;
  momPercent: number | null;
}

/**
 * For non-monthly bills (quarterly, semiannual, annual), returns the monthly set-aside amount.
 */
export function getMonthlySetAside(bill: BillItem): number {
  const months = FREQUENCY_MONTHS[bill.frequency] ?? 1;
  if (months <= 1) return 0;
  return Math.round((bill.amountDue / months) * 100) / 100;
}

export function computeSafeToSpend(state: LedgerState): SafeToSpendBreakdown {
  const paydays = generatePaydaysForMonth(state.incomeSources, state.activeMonth);
  const totalIncome = paydays.reduce((sum, p) => sum + p.amount, 0);

  let totalBillsAndLoans = 0;
  let totalLoans = 0;
  let totalPaid = 0;
  let monthlySetAsides = 0;

  for (const b of state.bills) {
    totalBillsAndLoans += b.amountDue;
    if (b.group === 'loans') totalLoans += b.amountDue;
    totalPaid += b.paid ? b.amountDue : Math.min(b.amountDue, b.paidAmount);
    monthlySetAsides += getMonthlySetAside(b);
  }

  const totalNonLoanBills = totalBillsAndLoans - totalLoans;
  const totalRemainingUnpaid = Math.max(0, totalBillsAndLoans - totalPaid);
  const monthlySavingsGoals = state.savingsGoals.reduce((sum, g) => sum + g.monthlyContribution, 0);
  const leftoverAfterBills = totalIncome - totalBillsAndLoans;
  const safeToSpend = totalIncome - totalBillsAndLoans - monthlySetAsides - monthlySavingsGoals;
  const paidPercent = totalBillsAndLoans > 0 ? Math.min(100, (totalPaid / totalBillsAndLoans) * 100) : 0;

  return {
    totalIncome,
    totalBillsAndLoans,
    totalLoans,
    totalNonLoanBills,
    totalPaid,
    totalRemainingUnpaid,
    monthlySetAsides,
    monthlySavingsGoals,
    leftoverAfterBills,
    safeToSpend,
    paidPercent,
  };
}

/**
 * Returns unpaid bills due within `dueSoonDays` of today (or already past due within activeMonth).
 */
export function computeDueSoonBills(
  bills: BillItem[],
  monthKey: string,
  dueSoonDays: number,
  referenceDate: Date = new Date()
): Array<{ bill: BillItem; daysUntilDue: number; isOverdue: boolean }> {
  const { year, month } = parseMonthKey(monthKey);
  const todayStart = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );

  const results: Array<{ bill: BillItem; daysUntilDue: number; isOverdue: boolean }> = [];

  for (const bill of bills) {
    if (bill.paid) continue;
    const dueDay = clampDueDay(bill.dueDay, monthKey);
    const dueDate = new Date(year, month - 1, dueDay);
    const diffDays = Math.round((dueDate.getTime() - todayStart.getTime()) / 86_400_000);
    if (diffDays <= dueSoonDays) {
      results.push({
        bill,
        daysUntilDue: diffDays,
        isOverdue: diffDays < 0,
      });
    }
  }

  return results.sort((a, b) => a.daysUntilDue - b.daysUntilDue);
}

/**
 * Detects bills whose amount due changed noticeably compared to last month's amount.
 */
export function computeBillChangeAlerts(
  bills: BillItem[],
  dismissedAlerts: string[]
): BillChangeAlert[] {
  const alerts: BillChangeAlert[] = [];

  for (const bill of bills) {
    if (bill.previousAmount === null || bill.previousAmount <= 0) continue;
    const delta = Math.round((bill.amountDue - bill.previousAmount) * 100) / 100;
    if (Math.abs(delta) < 1) continue;
    const percentChange = (delta / bill.previousAmount) * 100;
    const id = `chg:${bill.id}:${bill.previousAmount.toFixed(2)}:${bill.amountDue.toFixed(2)}`;
    if (dismissedAlerts.includes(id)) continue;

    alerts.push({
      id,
      billId: bill.id,
      billName: bill.name,
      group: bill.group,
      previousAmount: bill.previousAmount,
      currentAmount: bill.amountDue,
      delta,
      percentChange,
    });
  }

  return alerts.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
}

/**
 * Computes a rolling estimate for a variable bill from archived months.
 */
export function computeVariableEstimate(
  bill: BillItem,
  archivedMonths: ArchivedMonth[]
): VariableBillEstimate | null {
  const historicalAmounts: number[] = [];

  for (const arc of archivedMonths) {
    const match = arc.bills.find(
      (b) => b.id === bill.id || (b.name.toLowerCase() === bill.name.toLowerCase() && b.group === bill.group)
    );
    if (match && match.amountDue > 0) {
      historicalAmounts.push(match.amountDue);
    }
  }

  if (historicalAmounts.length === 0) return null;

  const avg = historicalAmounts.reduce((s, v) => s + v, 0) / historicalAmounts.length;
  const roundedAvg = Math.round(avg * 100) / 100;

  return {
    estimatedAmount: roundedAvg,
    sampleMonths: historicalAmounts.length,
    minAmount: Math.min(...historicalAmounts),
    maxAmount: Math.max(...historicalAmounts),
    varianceVsCurrent: Math.round((bill.amountDue - roundedAvg) * 100) / 100,
  };
}

export function buildMonthSummary(bills: BillItem[], totalIncome: number): ArchivedMonthSummary {
  let totalBills = 0;
  let totalLoans = 0;
  let totalPaid = 0;
  let autopayCount = 0;
  let douglasvilleTotal = 0;
  let valenciaTotal = 0;
  let otherTotal = 0;
  let creditCardsTotal = 0;
  const byCategory: Record<string, number> = {};

  for (const b of bills) {
    totalBills += b.amountDue;
    if (b.group === 'loans') totalLoans += b.amountDue;
    if (b.group === 'douglasville') douglasvilleTotal += b.amountDue;
    if (b.group === 'valencia') valenciaTotal += b.amountDue;
    if (b.group === 'other') otherTotal += b.amountDue;
    if (b.group === 'credit_cards') creditCardsTotal += b.amountDue;
    if (b.autopay) autopayCount++;
    totalPaid += b.paid ? b.amountDue : Math.min(b.amountDue, b.paidAmount);
    byCategory[b.category] = Math.round(((byCategory[b.category] ?? 0) + b.amountDue) * 100) / 100;
  }

  return {
    totalIncome: Math.round(totalIncome * 100) / 100,
    totalBills: Math.round(totalBills * 100) / 100,
    totalLoans: Math.round(totalLoans * 100) / 100,
    totalPaid: Math.round(totalPaid * 100) / 100,
    totalUnpaid: Math.round(Math.max(0, totalBills - totalPaid) * 100) / 100,
    leftover: Math.round((totalIncome - totalBills) * 100) / 100,
    autopayCount,
    billCount: bills.length,
    douglasvilleTotal: Math.round(douglasvilleTotal * 100) / 100,
    valenciaTotal: Math.round(valenciaTotal * 100) / 100,
    otherTotal: Math.round(otherTotal * 100) / 100,
    creditCardsTotal: Math.round(creditCardsTotal * 100) / 100,
    byCategory,
  };
}

/**
 * Archives the active month as read-only and rolls forward to the next calendar month:
 * same bills, amounts and due dates carried forward, every paid status reset to unpaid.
 */
export function rolloverMonth(state: LedgerState, nowIso: string = new Date().toISOString()): LedgerState {
  const paydays = generatePaydaysForMonth(state.incomeSources, state.activeMonth);
  const totalIncome = paydays.reduce((sum, p) => sum + p.amount, 0);
  const monthPayments = state.paymentLog.filter((entry) => entry.monthKey === state.activeMonth);

  const archivedSnapshot: ArchivedMonth = {
    monthKey: state.activeMonth,
    archivedAt: nowIso,
    bills: state.bills.map((b) => ({
      ...b,
      partialPayments: [...b.partialPayments],
    })),
    incomeSources: state.incomeSources.map((s) => ({ ...s, payDays: [...s.payDays] })),
    paydays,
    paymentLog: monthPayments,
    summary: buildMonthSummary(state.bills, totalIncome),
  };

  // Replace existing archive with same monthKey if rolled over again, keep sorted newest-last
  const filteredArchives = state.archivedMonths.filter((m) => m.monthKey !== state.activeMonth);
  const updatedArchives = [...filteredArchives, archivedSnapshot].sort((a, b) =>
    a.monthKey.localeCompare(b.monthKey)
  );

  const nextBills: BillItem[] = state.bills.map((b) => {
    const monthlySetAside = getMonthlySetAside(b);
    return {
      ...b,
      previousAmount: b.amountDue,
      paid: false,
      paidAmount: 0,
      paidAt: null,
      partialPayments: [],
      setAsideSaved:
        monthlySetAside > 0
          ? Math.round((b.setAsideSaved + monthlySetAside) * 100) / 100
          : b.setAsideSaved,
    };
  });

  return {
    ...state,
    activeMonth: nextMonthKey(state.activeMonth),
    bills: nextBills,
    archivedMonths: updatedArchives,
    dismissedAlerts: [],
    updatedAt: nowIso,
  };
}

/**
 * Computes monthly trend series (archived months + current month) for the Trends Dashboard.
 */
export function computeMonthlyTrends(state: LedgerState): MonthlyTrendPoint[] {
  const currentPaydays = generatePaydaysForMonth(state.incomeSources, state.activeMonth);
  const currentIncome = currentPaydays.reduce((sum, p) => sum + p.amount, 0);
  const currentSummary = buildMonthSummary(state.bills, currentIncome);

  const rawPoints: Array<{
    monthKey: string;
    isCurrent: boolean;
    summary: ArchivedMonthSummary;
  }> = [
    ...state.archivedMonths
      .slice()
      .sort((a, b) => a.monthKey.localeCompare(b.monthKey))
      .map((m) => ({ monthKey: m.monthKey, isCurrent: false, summary: m.summary })),
    { monthKey: state.activeMonth, isCurrent: true, summary: currentSummary },
  ];

  return rawPoints.map((pt, idx) => {
    const prev = idx > 0 ? rawPoints[idx - 1].summary : null;
    const momDelta = prev ? Math.round((pt.summary.totalBills - prev.totalBills) * 100) / 100 : null;
    const momPercent =
      prev && prev.totalBills > 0 ? ((pt.summary.totalBills - prev.totalBills) / prev.totalBills) * 100 : null;

    return {
      monthKey: pt.monthKey,
      isCurrent: pt.isCurrent,
      totalIncome: pt.summary.totalIncome,
      totalBills: pt.summary.totalBills,
      totalLoans: pt.summary.totalLoans,
      billsPctOfIncome:
        pt.summary.totalIncome > 0 ? (pt.summary.totalBills / pt.summary.totalIncome) * 100 : 0,
      douglasville: pt.summary.douglasvilleTotal,
      valencia: pt.summary.valenciaTotal,
      other: pt.summary.otherTotal,
      creditCards: pt.summary.creditCardsTotal,
      momDelta,
      momPercent,
    };
  });
}

/**
 * Computes YTD stats (total paid YTD, average, highest, lowest) for a specific category,
 * optionally filtered by property group ('all' | 'douglasville' | 'valencia' | 'other').
 */
export function computeCategoryYtdStats(
  state: LedgerState,
  category: BillCategory,
  propertyFilter: 'all' | 'douglasville' | 'valencia' | 'other' | 'credit_cards' | 'loans' = 'all'
): CategoryYtdStats {
  const activeYear = parseMonthKey(state.activeMonth).year;

  const allMonths: Array<{ monthKey: string; isCurrent: boolean; bills: BillItem[] }> = [
    ...state.archivedMonths
      .slice()
      .sort((a, b) => a.monthKey.localeCompare(b.monthKey))
      .map((m) => ({ monthKey: m.monthKey, isCurrent: false, bills: m.bills })),
    { monthKey: state.activeMonth, isCurrent: true, bills: state.bills },
  ];

  const series: CategoryYtdStats['series'] = [];

  for (const m of allMonths) {
    const matching = m.bills.filter(
      (b) => b.category === category && (propertyFilter === 'all' || b.group === propertyFilter)
    );
    const amount = Math.round(matching.reduce((sum, b) => sum + b.amountDue, 0) * 100) / 100;
    series.push({ monthKey: m.monthKey, amount, isCurrent: m.isCurrent });
  }

  const ytdMonths = allMonths.filter((m) => parseMonthKey(m.monthKey).year === activeYear);
  const ytdSeries = ytdMonths.map((m) => {
    const matching = m.bills.filter(
      (b) => b.category === category && (propertyFilter === 'all' || b.group === propertyFilter)
    );
    const paidSum = matching.reduce(
      (sum, b) => sum + (b.paid ? b.amountDue : Math.min(b.amountDue, b.paidAmount)),
      0
    );
    const billedSum = matching.reduce((sum, b) => sum + b.amountDue, 0);
    return { monthKey: m.monthKey, paidSum, billedSum };
  });

  const nonZeroYtd = ytdSeries.filter((x) => x.billedSum > 0);
  const totalYtd = Math.round(ytdSeries.reduce((s, x) => s + x.paidSum, 0) * 100) / 100;
  const averageMonthly =
    nonZeroYtd.length > 0
      ? Math.round((nonZeroYtd.reduce((s, x) => s + x.billedSum, 0) / nonZeroYtd.length) * 100) / 100
      : 0;

  let highest: CategoryYtdStats['highest'] = null;
  let lowest: CategoryYtdStats['lowest'] = null;

  for (const item of nonZeroYtd) {
    if (!highest || item.billedSum > highest.amount) {
      highest = { monthKey: item.monthKey, amount: item.billedSum };
    }
    if (!lowest || item.billedSum < lowest.amount) {
      lowest = { monthKey: item.monthKey, amount: item.billedSum };
    }
  }

  return {
    category,
    totalYtd,
    averageMonthly,
    highest,
    lowest,
    series,
  };
}
