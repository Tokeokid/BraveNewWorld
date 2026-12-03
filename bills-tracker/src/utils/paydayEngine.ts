import type {
  BillItem,
  BillPaydayAssignment,
  IncomeSource,
  PaydayOccurrence,
} from '../types/ledger';
import { clampDueDay, daysInMonth, parseMonthKey } from './format';

export interface PaydayBucket {
  payday: PaydayOccurrence;
  assignments: BillPaydayAssignment[];
  billsTotal: number;
  unpaidTotal: number;
  remainingAfterBills: number;
  lateCount: number;
}

export interface CashFlowDayPoint {
  day: number;
  dateIso: string;
  incomeIn: number;
  billsOut: number;
  netDay: number;
  runningBalance: number;
  events: Array<{ type: 'income' | 'bill'; label: string; amount: number; paid?: boolean }>;
}

function toIsoDate(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Generates every payday occurrence within `monthKey` (YYYY-MM) across all active income sources.
 */
export function generatePaydaysForMonth(
  incomeSources: IncomeSource[],
  monthKey: string
): PaydayOccurrence[] {
  const { year, month } = parseMonthKey(monthKey);
  const maxDay = daysInMonth(monthKey);
  const occurrences: PaydayOccurrence[] = [];

  for (const source of incomeSources) {
    if (!source.active || !Number.isFinite(source.amount) || source.amount <= 0) continue;

    const days = new Set<number>();

    if (source.schedule === 'monthly' || source.schedule === 'semimonthly' || source.schedule === 'custom') {
      const configured = source.payDays.length > 0 ? source.payDays : [1];
      for (const rawDay of configured) {
        if (Number.isFinite(rawDay) && rawDay >= 1) {
          days.add(Math.min(maxDay, Math.round(rawDay)));
        }
      }
    } else if (source.schedule === 'biweekly' || source.schedule === 'weekly') {
      const intervalDays = source.schedule === 'biweekly' ? 14 : 7;
      if (source.anchorDate) {
        const anchor = new Date(`${source.anchorDate}T12:00:00Z`);
        if (!Number.isNaN(anchor.getTime())) {
          const monthStart = new Date(Date.UTC(year, month - 1, 1, 12, 0, 0));
          const monthEnd = new Date(Date.UTC(year, month - 1, maxDay, 12, 0, 0));
          const diffDays = Math.floor((monthStart.getTime() - anchor.getTime()) / 86_400_000);
          const steps = Math.floor(diffDays / intervalDays);
          let cursor = new Date(anchor.getTime() + steps * intervalDays * 86_400_000);
          while (cursor.getTime() < monthStart.getTime()) {
            cursor = new Date(cursor.getTime() + intervalDays * 86_400_000);
          }
          while (cursor.getTime() <= monthEnd.getTime()) {
            days.add(cursor.getUTCDate());
            cursor = new Date(cursor.getTime() + intervalDays * 86_400_000);
          }
        }
      }

      if (days.size === 0) {
        // Fallback using first configured payDay as starting day in month
        const startDay = Math.max(1, Math.min(intervalDays, source.payDays[0] ?? 1));
        for (let d = startDay; d <= maxDay; d += intervalDays) {
          days.add(d);
        }
      }
    }

    const sortedDays = Array.from(days).sort((a, b) => a - b);
    for (const day of sortedDays) {
      occurrences.push({
        id: `${source.id}:d${day}`,
        sourceId: source.id,
        sourceName: source.name,
        day,
        dateIso: toIsoDate(year, month, day),
        amount: source.amount,
      });
    }
  }

  return occurrences.sort((a, b) => a.day - b.day || a.sourceName.localeCompare(b.sourceName));
}

/**
 * Auto-assigns each bill to its nearest payday (minimum absolute day distance;
 * on an exact tie, prefers the payday on or before the due date).
 * Respects per-bill manual overrides and flags late paydays with exact days late.
 */
export function assignBillsToPaydays(
  bills: BillItem[],
  paydays: PaydayOccurrence[],
  monthKey: string
): BillPaydayAssignment[] {
  return bills.map((bill) => {
    const dueDay = clampDueDay(bill.dueDay, monthKey);
    if (paydays.length === 0) {
      return {
        bill,
        payday: null,
        isOverride: false,
        isLate: false,
        daysLate: 0,
        dayDelta: 0,
      };
    }

    let chosen: PaydayOccurrence | null = null;
    let isOverride = false;

    if (bill.paydayOverrideId) {
      const overrideMatch = paydays.find((p) => p.id === bill.paydayOverrideId);
      if (overrideMatch) {
        chosen = overrideMatch;
        isOverride = true;
      }
    }

    if (!chosen) {
      let best = paydays[0];
      let bestDistance = Math.abs(best.day - dueDay);

      for (let i = 1; i < paydays.length; i++) {
        const candidate = paydays[i];
        const dist = Math.abs(candidate.day - dueDay);
        if (dist < bestDistance) {
          best = candidate;
          bestDistance = dist;
        } else if (dist === bestDistance) {
          // Tie-break: prefer payday on or before due date so it's not late
          if (candidate.day <= dueDay && best.day > dueDay) {
            best = candidate;
          }
        }
      }
      chosen = best;
    }

    const dayDelta = chosen.day - dueDay;
    const isLate = dayDelta > 0;
    const daysLate = isLate ? dayDelta : 0;

    return {
      bill,
      payday: chosen,
      isOverride,
      isLate,
      daysLate,
      dayDelta,
    };
  });
}

export function buildPaydayBuckets(
  bills: BillItem[],
  paydays: PaydayOccurrence[],
  monthKey: string
): {
  buckets: PaydayBucket[];
  assignments: BillPaydayAssignment[];
  unassignedBills: BillItem[];
} {
  const assignments = assignBillsToPaydays(bills, paydays, monthKey);
  const map = new Map<string, BillPaydayAssignment[]>();

  for (const p of paydays) {
    map.set(p.id, []);
  }

  const unassignedBills: BillItem[] = [];
  for (const a of assignments) {
    if (a.payday) {
      const arr = map.get(a.payday.id);
      if (arr) arr.push(a);
    } else {
      unassignedBills.push(a.bill);
    }
  }

  const buckets: PaydayBucket[] = paydays.map((payday) => {
    const bucketAssignments = (map.get(payday.id) ?? []).sort(
      (a, b) => a.bill.dueDay - b.bill.dueDay
    );
    const billsTotal = bucketAssignments.reduce((sum, a) => sum + a.bill.amountDue, 0);
    const unpaidTotal = bucketAssignments.reduce(
      (sum, a) => sum + (a.bill.paid ? 0 : Math.max(0, a.bill.amountDue - a.bill.paidAmount)),
      0
    );
    const lateCount = bucketAssignments.filter((a) => a.isLate).length;

    return {
      payday,
      assignments: bucketAssignments,
      billsTotal,
      unpaidTotal,
      remainingAfterBills: payday.amount - billsTotal,
      lateCount,
    };
  });

  return { buckets, assignments, unassignedBills };
}

/**
 * Computes day-by-day running cash flow for the active month based on paydays and bill due dates.
 */
export function buildCashFlowForecast(
  bills: BillItem[],
  paydays: PaydayOccurrence[],
  monthKey: string
): CashFlowDayPoint[] {
  const { year, month } = parseMonthKey(monthKey);
  const maxDay = daysInMonth(monthKey);
  let running = 0;
  const points: CashFlowDayPoint[] = [];

  for (let day = 1; day <= maxDay; day++) {
    const events: CashFlowDayPoint['events'] = [];
    let incomeIn = 0;
    let billsOut = 0;

    for (const p of paydays) {
      if (p.day === day) {
        incomeIn += p.amount;
        events.push({ type: 'income', label: p.sourceName, amount: p.amount });
      }
    }

    for (const b of bills) {
      if (clampDueDay(b.dueDay, monthKey) === day) {
        billsOut += b.amountDue;
        events.push({ type: 'bill', label: b.name, amount: b.amountDue, paid: b.paid });
      }
    }

    const netDay = incomeIn - billsOut;
    running += netDay;

    points.push({
      day,
      dateIso: toIsoDate(year, month, day),
      incomeIn,
      billsOut,
      netDay,
      runningBalance: Math.round(running * 100) / 100,
      events,
    });
  }

  return points;
}
