import type { BillItem } from '../types/ledger';
import { shiftMonthKey } from './format';

export interface EligibleLoan {
  id: string;
  name: string;
  balance: number;
  apr: number;
  minimumPayment: number;
}

export interface IncompleteLoanInfo {
  id: string;
  name: string;
  missingFields: Array<'balance' | 'apr' | 'minimumPayment'>;
}

export interface LoanPayoffDetail {
  id: string;
  name: string;
  payoffMonthIndex: number;
  payoffMonthKey: string;
  totalInterest: number;
  totalPaid: number;
}

export interface StrategyResult {
  strategy: 'baseline' | 'avalanche' | 'snowball';
  monthsToPayoff: number;
  payoffMonthKey: string;
  totalInterest: number;
  totalPaid: number;
  monthsSaved: number;
  interestSaved: number;
  perLoan: LoanPayoffDetail[];
  monthlyBalances: Array<{ monthIndex: number; monthKey: string; remainingBalance: number }>;
  cappedAtLimit: boolean;
  warnings: string[];
}

export interface PayoffComparison {
  eligibleLoans: EligibleLoan[];
  incompleteLoans: IncompleteLoanInfo[];
  totalStartingBalance: number;
  totalMinimumPayment: number;
  weightedAvgApr: number;
  suggestedExtraMonthly: number;
  extraMonthlyUsed: number;
  baseline: StrategyResult | null;
  avalanche: StrategyResult | null;
  snowball: StrategyResult | null;
  winner: 'avalanche' | 'snowball' | 'tie' | null;
  winnerInterestAdvantage: number;
  winnerMonthsAdvantage: number;
}

const MAX_MONTHS = 600; // 50-year safety cap

function simulateStrategy(
  loans: EligibleLoan[],
  strategy: 'baseline' | 'avalanche' | 'snowball',
  extraMonthly: number,
  startMonthKey: string,
  baselineRef?: { monthsToPayoff: number; totalInterest: number }
): StrategyResult {
  const active = loans.map((l) => ({
    ...l,
    remaining: l.balance,
    interestPaid: 0,
    totalPaid: 0,
    payoffMonthIndex: 0,
  }));

  const warnings: string[] = [];
  const totalBaseBudget =
    active.reduce((sum, l) => sum + l.minimumPayment, 0) +
    (strategy === 'baseline' ? 0 : Math.max(0, extraMonthly));

  // Detect any loan whose minimum payment doesn't cover first month's interest
  for (const l of active) {
    const firstInterest = l.remaining * (l.apr / 100 / 12);
    if (l.minimumPayment <= firstInterest && strategy === 'baseline') {
      warnings.push(
        `${l.name}: minimum payment ($${l.minimumPayment.toFixed(2)}) does not cover monthly interest ($${firstInterest.toFixed(2)}).`
      );
    }
  }

  const monthlyBalances: StrategyResult['monthlyBalances'] = [
    {
      monthIndex: 0,
      monthKey: startMonthKey,
      remainingBalance: Math.round(active.reduce((s, l) => s + l.remaining, 0) * 100) / 100,
    },
  ];

  let monthIndex = 0;
  let totalInterest = 0;
  let totalPaid = 0;

  while (monthIndex < MAX_MONTHS && active.some((l) => l.remaining > 0.005)) {
    monthIndex++;

    // 1. Accrue monthly interest
    for (const loan of active) {
      if (loan.remaining <= 0.005) continue;
      const monthlyRate = loan.apr / 100 / 12;
      const interest = loan.remaining * monthlyRate;
      loan.remaining += interest;
      loan.interestPaid += interest;
      totalInterest += interest;
    }

    // 2. Pay required minimum on every remaining loan
    let spentThisMonth = 0;
    for (const loan of active) {
      if (loan.remaining <= 0.005) continue;
      const pay = Math.min(loan.remaining, loan.minimumPayment);
      loan.remaining -= pay;
      loan.totalPaid += pay;
      spentThisMonth += pay;
      totalPaid += pay;
      if (loan.remaining <= 0.005) {
        loan.remaining = 0;
        if (loan.payoffMonthIndex === 0) loan.payoffMonthIndex = monthIndex;
      }
    }

    // 3. Cascade leftover budget (extra payment + freed minimums from paid-off loans)
    let surplus = strategy === 'baseline' ? 0 : Math.max(0, totalBaseBudget - spentThisMonth);
    if (surplus > 0.005) {
      const openLoans = active.filter((l) => l.remaining > 0.005);
      openLoans.sort((a, b) => {
        if (strategy === 'avalanche') {
          return b.apr - a.apr || a.remaining - b.remaining;
        }
        return a.remaining - b.remaining || b.apr - a.apr;
      });

      for (const loan of openLoans) {
        if (surplus <= 0.005) break;
        const extraPay = Math.min(loan.remaining, surplus);
        loan.remaining -= extraPay;
        loan.totalPaid += extraPay;
        totalPaid += extraPay;
        surplus -= extraPay;
        if (loan.remaining <= 0.005) {
          loan.remaining = 0;
          if (loan.payoffMonthIndex === 0) loan.payoffMonthIndex = monthIndex;
        }
      }
    }

    const totalRem = active.reduce((s, l) => s + l.remaining, 0);
    monthlyBalances.push({
      monthIndex,
      monthKey: shiftMonthKey(startMonthKey, monthIndex),
      remainingBalance: Math.round(totalRem * 100) / 100,
    });
  }

  const cappedAtLimit = active.some((l) => l.remaining > 0.01);
  if (cappedAtLimit) {
    warnings.push('One or more loans did not pay off within 50 years at the current payment level.');
  }

  const perLoan: LoanPayoffDetail[] = active.map((l) => {
    const idx = l.payoffMonthIndex || monthIndex;
    return {
      id: l.id,
      name: l.name,
      payoffMonthIndex: idx,
      payoffMonthKey: shiftMonthKey(startMonthKey, idx),
      totalInterest: Math.round(l.interestPaid * 100) / 100,
      totalPaid: Math.round(l.totalPaid * 100) / 100,
    };
  });

  const roundedInterest = Math.round(totalInterest * 100) / 100;
  const roundedPaid = Math.round(totalPaid * 100) / 100;

  return {
    strategy,
    monthsToPayoff: monthIndex,
    payoffMonthKey: shiftMonthKey(startMonthKey, monthIndex),
    totalInterest: roundedInterest,
    totalPaid: roundedPaid,
    monthsSaved: baselineRef ? Math.max(0, baselineRef.monthsToPayoff - monthIndex) : 0,
    interestSaved: baselineRef
      ? Math.max(0, Math.round((baselineRef.totalInterest - roundedInterest) * 100) / 100)
      : 0,
    perLoan,
    monthlyBalances,
    cappedAtLimit,
    warnings,
  };
}

/**
 * Evaluates all loans strictly using user-entered numbers (never inventing blank balance, APR, or minimum payment).
 */
export function calculateLoanPayoffComparison(
  loanBills: BillItem[],
  monthlySurplusAfterBills: number,
  extraOverride: number | null,
  startMonthKey: string
): PayoffComparison {
  const eligibleLoans: EligibleLoan[] = [];
  const incompleteLoans: IncompleteLoanInfo[] = [];

  for (const bill of loanBills) {
    const missing: IncompleteLoanInfo['missingFields'] = [];
    const bal = bill.balance;
    const apr = bill.apr;
    const minPay = bill.minimumPayment;

    if (bal === null || bal === undefined || !Number.isFinite(bal) || bal <= 0) {
      missing.push('balance');
    }
    if (apr === null || apr === undefined || !Number.isFinite(apr) || apr < 0) {
      missing.push('apr');
    }
    if (minPay === null || minPay === undefined || !Number.isFinite(minPay) || minPay <= 0) {
      missing.push('minimumPayment');
    }

    if (missing.length > 0) {
      incompleteLoans.push({ id: bill.id, name: bill.name, missingFields: missing });
    } else {
      eligibleLoans.push({
        id: bill.id,
        name: bill.name,
        balance: bal!,
        apr: apr!,
        minimumPayment: minPay!,
      });
    }
  }

  // Recommend 50% of positive leftover cash after bills (rounded to nearest $25, minimum $0)
  const rawSuggested = monthlySurplusAfterBills > 50 ? Math.floor((monthlySurplusAfterBills * 0.5) / 25) * 25 : 0;
  const suggestedExtraMonthly = Math.max(0, rawSuggested);
  const extraMonthlyUsed =
    extraOverride !== null && Number.isFinite(extraOverride) && extraOverride >= 0
      ? extraOverride
      : suggestedExtraMonthly;

  const totalStartingBalance = eligibleLoans.reduce((s, l) => s + l.balance, 0);
  const totalMinimumPayment = eligibleLoans.reduce((s, l) => s + l.minimumPayment, 0);
  const weightedAvgApr =
    totalStartingBalance > 0
      ? eligibleLoans.reduce((s, l) => s + l.apr * l.balance, 0) / totalStartingBalance
      : 0;

  if (eligibleLoans.length === 0) {
    return {
      eligibleLoans,
      incompleteLoans,
      totalStartingBalance: 0,
      totalMinimumPayment: 0,
      weightedAvgApr: 0,
      suggestedExtraMonthly,
      extraMonthlyUsed,
      baseline: null,
      avalanche: null,
      snowball: null,
      winner: null,
      winnerInterestAdvantage: 0,
      winnerMonthsAdvantage: 0,
    };
  }

  const baseline = simulateStrategy(eligibleLoans, 'baseline', 0, startMonthKey);
  const avalanche = simulateStrategy(eligibleLoans, 'avalanche', extraMonthlyUsed, startMonthKey, {
    monthsToPayoff: baseline.monthsToPayoff,
    totalInterest: baseline.totalInterest,
  });
  const snowball = simulateStrategy(eligibleLoans, 'snowball', extraMonthlyUsed, startMonthKey, {
    monthsToPayoff: baseline.monthsToPayoff,
    totalInterest: baseline.totalInterest,
  });

  const interestDiff = Math.round((snowball.totalInterest - avalanche.totalInterest) * 100) / 100;
  let winner: PayoffComparison['winner'] = 'tie';
  let winnerInterestAdvantage = 0;
  let winnerMonthsAdvantage = 0;

  if (Math.abs(interestDiff) >= 0.01) {
    if (interestDiff > 0) {
      winner = 'avalanche';
      winnerInterestAdvantage = interestDiff;
      winnerMonthsAdvantage = Math.max(0, snowball.monthsToPayoff - avalanche.monthsToPayoff);
    } else {
      winner = 'snowball';
      winnerInterestAdvantage = Math.abs(interestDiff);
      winnerMonthsAdvantage = Math.max(0, avalanche.monthsToPayoff - snowball.monthsToPayoff);
    }
  } else if (avalanche.monthsToPayoff !== snowball.monthsToPayoff) {
    winner = avalanche.monthsToPayoff < snowball.monthsToPayoff ? 'avalanche' : 'snowball';
    winnerMonthsAdvantage = Math.abs(avalanche.monthsToPayoff - snowball.monthsToPayoff);
  }

  return {
    eligibleLoans,
    incompleteLoans,
    totalStartingBalance,
    totalMinimumPayment,
    weightedAvgApr,
    suggestedExtraMonthly,
    extraMonthlyUsed,
    baseline,
    avalanche,
    snowball,
    winner,
    winnerInterestAdvantage,
    winnerMonthsAdvantage,
  };
}
