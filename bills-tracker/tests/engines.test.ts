import { describe, expect, it } from 'vitest';
import { createBlankLedgerState, createSampleLedgerState } from '../src/data/sampleData';
import type { BillItem, IncomeSource } from '../src/types/ledger';
import { applyPreviewedDiff, parseAndPreviewAgentPatch } from '../src/utils/agentDiffEngine';
import { computeCategoryYtdStats, computeSafeToSpend, rolloverMonth } from '../src/utils/ledgerEngine';
import { calculateLoanPayoffComparison } from '../src/utils/loanCalculator';
import { assignBillsToPaydays, buildPaydayBuckets, generatePaydaysForMonth } from '../src/utils/paydayEngine';
import { checkForSensitiveData } from '../src/utils/sensitiveGuard';

function makeBill(overrides: Partial<BillItem>): BillItem {
  return {
    id: 'b-1',
    name: 'Test Bill',
    group: 'douglasville',
    category: 'electricity',
    dueDay: 1,
    amountDue: 100,
    paid: false,
    paidAmount: 0,
    paidAt: null,
    partialPayments: [],
    autopay: false,
    frequency: 'monthly',
    setAsideSaved: 0,
    isVariable: false,
    previousAmount: null,
    paydayOverrideId: null,
    notes: '',
    ...overrides,
  };
}

describe('Payday auto-assignment & late detection', () => {
  const sources: IncomeSource[] = [
    { id: 'inc-1', name: 'Primary', amount: 3000, schedule: 'semimonthly', payDays: [3, 18], active: true },
  ];

  it('assigns bill due the 1st to nearest payday on the 3rd and flags 2 days late', () => {
    const paydays = generatePaydaysForMonth(sources, '2026-12');
    const bills = [makeBill({ id: 'mortgage', name: 'Mortgage', dueDay: 1, amountDue: 1800 })];
    const [assignment] = assignBillsToPaydays(bills, paydays, '2026-12');

    expect(assignment.payday?.day).toBe(3);
    expect(assignment.isLate).toBe(true);
    expect(assignment.daysLate).toBe(2);
    expect(assignment.isOverride).toBe(false);
  });

  it('respects manual payday override per bill and calculates leftover per payday', () => {
    const paydays = generatePaydaysForMonth(sources, '2026-12');
    const bills = [
      makeBill({ id: 'b1', name: 'Rent', dueDay: 1, amountDue: 2000, paydayOverrideId: 'inc-1:d18' }),
      makeBill({ id: 'b2', name: 'Power', dueDay: 16, amountDue: 200 }),
    ];

    const { buckets } = buildPaydayBuckets(bills, paydays, '2026-12');
    const day3 = buckets.find((b) => b.payday.day === 3)!;
    const day18 = buckets.find((b) => b.payday.day === 18)!;

    expect(day3.billsTotal).toBe(0);
    expect(day3.remainingAfterBills).toBe(3000);
    expect(day18.billsTotal).toBe(2200);
    expect(day18.remainingAfterBills).toBe(800);
    expect(day18.assignments.find((a) => a.bill.id === 'b1')?.isOverride).toBe(true);
  });
});

describe('Loan payoff calculator (Avalanche vs Snowball)', () => {
  it('never invents blank balance, APR, or minimum payment fields', () => {
    const incompleteLoan = makeBill({
      id: 'loan-blank',
      name: 'Unfinished Loan',
      group: 'loans',
      category: 'loan',
      balance: null,
      apr: null,
      minimumPayment: null,
    });

    const result = calculateLoanPayoffComparison([incompleteLoan], 1000, null, '2026-12');
    expect(result.eligibleLoans).toHaveLength(0);
    expect(result.incompleteLoans).toHaveLength(1);
    expect(result.incompleteLoans[0].missingFields).toEqual(['balance', 'apr', 'minimumPayment']);
    expect(result.avalanche).toBeNull();
    expect(result.snowball).toBeNull();
  });

  it('compares Avalanche vs Snowball and finds Avalanche saves more when high-APR loan has larger balance', () => {
    const loans: BillItem[] = [
      makeBill({
        id: 'loan-high-apr',
        name: 'High APR Loan',
        group: 'loans',
        category: 'loan',
        amountDue: 250,
        balance: 9000,
        apr: 19.5,
        minimumPayment: 250,
      }),
      makeBill({
        id: 'loan-small-bal',
        name: 'Small Low APR Loan',
        group: 'loans',
        category: 'loan',
        amountDue: 150,
        balance: 2400,
        apr: 4.0,
        minimumPayment: 150,
      }),
    ];

    const result = calculateLoanPayoffComparison(loans, 800, 300, '2026-12');
    expect(result.avalanche).not.toBeNull();
    expect(result.snowball).not.toBeNull();
    expect(result.winner).toBe('avalanche');
    expect(result.avalanche!.totalInterest).toBeLessThan(result.snowball!.totalInterest);
    expect(result.avalanche!.interestSaved).toBeGreaterThan(0);
    expect(result.suggestedExtraMonthly).toBe(400);
  });
});

describe('Monthly rollover & Trends analytics', () => {
  it('archives active month read-only and starts next month with paid reset and amounts carried forward', () => {
    const state = createSampleLedgerState();
    const initialMonth = state.activeMonth;
    const initialArchiveCount = state.archivedMonths.length;

    const rolled = rolloverMonth(state, '2027-01-01T00:00:00.000Z');
    expect(rolled.archivedMonths.length).toBe(initialArchiveCount + 1);
    expect(rolled.archivedMonths.some((m) => m.monthKey === initialMonth)).toBe(true);
    expect(rolled.activeMonth).not.toBe(initialMonth);
    expect(rolled.bills.every((b) => b.paid === false && b.paidAmount === 0)).toBe(true);
    expect(rolled.bills.length).toBe(state.bills.length);

    // Non-monthly quarterly HOA set-aside should increment by $90 ($270 / 3)
    const hoaBefore = state.bills.find((b) => b.id === 'sample-dv-hoa')!;
    const hoaAfter = rolled.bills.find((b) => b.id === 'sample-dv-hoa')!;
    expect(hoaAfter.setAsideSaved).toBeCloseTo(hoaBefore.setAsideSaved + 90, 2);

    // Trends category stats should compute YTD metrics cleanly
    const elec = computeCategoryYtdStats(rolled, 'electricity', 'all');
    expect(elec.series.length).toBeGreaterThan(0);
    expect(computeSafeToSpend(rolled).totalPaid).toBe(0);
  });
});

describe('Sensitive data security guard', () => {
  it('blocks credit card numbers, SSNs, EINs, and banned field names', () => {
    expect(checkForSensitiveData({ notes: 'Card 4532 0151 1283 0366' }).ok).toBe(false);
    expect(checkForSensitiveData({ notes: 'SSN 123-45-6789' }).ok).toBe(false);
    expect(checkForSensitiveData({ notes: 'EIN 12-3456789' }).ok).toBe(false);
    expect(checkForSensitiveData({ accountNumber: '12345' }).ok).toBe(false);
    expect(checkForSensitiveData({ cvv: '842' }).ok).toBe(false);
    expect(checkForSensitiveData({ password: 'secret' }).ok).toBe(false);
  });

  it('allows legitimate bill and ledger records', () => {
    const clean = createSampleLedgerState();
    expect(checkForSensitiveData(clean).ok).toBe(true);
  });
});

describe('Agent JSON diff engine', () => {
  it('rejects patches containing sensitive identifiers before preview', () => {
    const state = createBlankLedgerState();
    const malicious = JSON.stringify({
      sourceAgent: 'Bad Bot',
      operations: [{ op: 'add_bill', data: { name: 'Card', cardNumber: '4111-1111-1111-1111', amountDue: 50 } }],
    });
    const res = parseAndPreviewAgentPatch(malicious, state);
    expect(res.ok).toBe(false);
    expect(res.violations?.length).toBeGreaterThan(0);
  });

  it('previews, applies, and audit-logs valid AI patches', () => {
    const state = createSampleLedgerState();
    const patch = `\`\`\`json
    {
      "sourceAgent": "Claude",
      "summary": "Raise Georgia Power to 215",
      "operations": [
        { "op": "update_bill", "matchName": "Georgia Power (Douglasville)", "data": { "amountDue": 215 } }
      ]
    }
    \`\`\``;

    const preview = parseAndPreviewAgentPatch(patch, state);
    expect(preview.ok).toBe(true);
    expect(preview.diffItems).toHaveLength(1);
    expect(preview.diffItems[0].action).toBe('modify');

    const updated = applyPreviewedDiff(state, preview.diffItems, preview.sourceAgent, preview.summary);
    const gp = updated.bills.find((b) => b.name === 'Georgia Power (Douglasville)')!;
    expect(gp.amountDue).toBe(215);
    expect(updated.agentChangeLog[0].sourceAgent).toBe('Claude');
    expect(updated.agentChangeLog[0].status).toBe('applied');
  });
});
