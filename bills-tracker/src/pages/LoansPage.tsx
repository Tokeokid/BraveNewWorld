import React, { useMemo } from 'react';
import {
  AlertCircle,
  Calculator,
  Flame,
  Info,
  Plus,
  Snowflake,
  Trophy,
} from 'lucide-react';
import { BillRowCard } from '../components/BillRowCard';
import { NeonAreaLineChart } from '../components/charts/FuturisticCharts';
import { useLedger } from '../context/LedgerContext';
import {
  formatCurrency,
  formatCurrencyWhole,
  formatMonthLabel,
  formatPercent,
} from '../utils/format';
import { computeSafeToSpend } from '../utils/ledgerEngine';
import { calculateLoanPayoffComparison } from '../utils/loanCalculator';
import { assignBillsToPaydays, generatePaydaysForMonth } from '../utils/paydayEngine';

export const LoansPage: React.FC = () => {
  const {
    state,
    selectedBillId,
    setSelectedBillId,
    setQuickAddOpen,
    updateSettings,
  } = useLedger();

  const loans = useMemo(
    () => state.bills.filter((b) => b.group === 'loans').sort((a, b) => a.dueDay - b.dueDay),
    [state.bills]
  );

  const safe = useMemo(() => computeSafeToSpend(state), [state]);
  const paydays = useMemo(
    () => generatePaydaysForMonth(state.incomeSources, state.activeMonth),
    [state.incomeSources, state.activeMonth]
  );
  const assignmentMap = useMemo(() => {
    const list = assignBillsToPaydays(loans, paydays, state.activeMonth);
    return new Map(list.map((a) => [a.bill.id, a]));
  }, [loans, paydays, state.activeMonth]);

  const payoff = useMemo(
    () =>
      calculateLoanPayoffComparison(
        loans,
        safe.leftoverAfterBills,
        state.settings.extraLoanPaymentOverride,
        state.activeMonth
      ),
    [loans, safe.leftoverAfterBills, state.settings.extraLoanPaymentOverride, state.activeMonth]
  );

  // Sample trajectory points evenly for smooth readable chart
  const chartData = useMemo(() => {
    if (!payoff.baseline || !payoff.avalanche || !payoff.snowball) return null;
    const maxLen = Math.max(
      payoff.baseline.monthlyBalances.length,
      payoff.avalanche.monthlyBalances.length,
      payoff.snowball.monthlyBalances.length
    );
    const step = Math.max(1, Math.ceil(maxLen / 24));
    const labels: string[] = [];
    const baseVals: number[] = [];
    const avalVals: number[] = [];
    const snowVals: number[] = [];

    for (let i = 0; i < maxLen; i += step) {
      const refPt = payoff.baseline.monthlyBalances[Math.min(i, payoff.baseline.monthlyBalances.length - 1)];
      labels.push(formatMonthLabel(refPt.monthKey, true));
      baseVals.push(payoff.baseline.monthlyBalances[i]?.remainingBalance ?? 0);
      avalVals.push(payoff.avalanche.monthlyBalances[i]?.remainingBalance ?? 0);
      snowVals.push(payoff.snowball.monthlyBalances[i]?.remainingBalance ?? 0);
    }

    return { labels, baseVals, avalVals, snowVals };
  }, [payoff]);

  const totalMonthlyLoanPayments = loans.reduce((s, l) => s + l.amountDue, 0);

  return (
    <div className="stack">
      {/* Loans Summary KPIs */}
      <div className="kpi-grid cols-4">
        <div className="kpi-card">
          <div className="kpi-label">Active Loans</div>
          <div className="kpi-value tabular">{loans.length}</div>
          <div className="kpi-foot">{payoff.eligibleLoans.length} ready for calc</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Entered Balance</div>
          <div className="kpi-value tabular" style={{ color: 'var(--accent-cyan)' }}>
            {payoff.eligibleLoans.length > 0 ? formatCurrencyWhole(payoff.totalStartingBalance) : '—'}
          </div>
          <div className="kpi-foot">Blank fields stay blank</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Weighted APR</div>
          <div className="kpi-value tabular" style={{ color: 'var(--accent-amber)' }}>
            {payoff.eligibleLoans.length > 0 ? formatPercent(payoff.weightedAvgApr, 2) : '—'}
          </div>
          <div className="kpi-foot">Across entered loans</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Monthly Loan Due</div>
          <div className="kpi-value tabular">{formatCurrencyWhole(totalMonthlyLoanPayments)}</div>
          <div className="kpi-foot">Current month total</div>
        </div>
      </div>

      {/* Loans List */}
      <div className="card">
        <div className="section-header">
          <div>
            <div className="section-title">Your Loans</div>
            <div className="section-sub">Tap a loan to enter or edit balance, APR, and minimum payment</div>
          </div>
          <button type="button" className="btn sm primary" onClick={() => setQuickAddOpen(true)}>
            <Plus size={13} /> Add Loan
          </button>
        </div>

        {loans.length === 0 ? (
          <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
            No loans yet. Add a loan to track monthly payments and run avalanche vs snowball payoff estimates.
          </div>
        ) : (
          <div className="stack-sm">
            {loans.map((loan) => (
              <BillRowCard
                key={loan.id}
                bill={loan}
                assignment={assignmentMap.get(loan.id)}
                selected={selectedBillId === loan.id}
                onSelect={() => setSelectedBillId(loan.id)}
              />
            ))}
          </div>
        )}
      </div>

      {/* Payoff Calculator */}
      <div className="card card-hero">
        <div className="section-header" style={{ flexWrap: 'wrap' }}>
          <div>
            <div className="section-title">
              <Calculator size={16} color="var(--accent-cyan)" />
              Loan Payoff Calculator — Avalanche vs Snowball
            </div>
            <div className="section-sub">
              Standard monthly amortization · every result below is an estimate, not financial advice
            </div>
          </div>
          <span className="pill amber">
            <Info size={11} /> Estimate · Not financial advice
          </span>
        </div>

        {payoff.incompleteLoans.length > 0 && (
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 12,
              background: 'rgba(251, 191, 36, 0.1)',
              border: '1px solid rgba(251, 191, 36, 0.34)',
              marginBottom: 12,
              fontSize: 12,
            }}
          >
            <div className="row" style={{ fontWeight: 700, color: 'var(--accent-amber)', marginBottom: 4 }}>
              <AlertCircle size={14} /> Excluded from calculation (blank fields are never invented):
            </div>
            {payoff.incompleteLoans.map((inc) => (
              <div key={inc.id} style={{ color: 'var(--text-secondary)' }}>
                •{' '}
                <button
                  type="button"
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--accent-cyan)',
                    fontWeight: 700,
                    cursor: 'pointer',
                    padding: 0,
                    textDecoration: 'underline',
                  }}
                  onClick={() => setSelectedBillId(inc.id)}
                >
                  {inc.name}
                </button>{' '}
                missing: {inc.missingFields.join(', ')}
              </div>
            ))}
          </div>
        )}

        {/* Extra Monthly Payment Control */}
        <div
          className="card"
          style={{ padding: 12, marginBottom: 12, background: 'var(--bg-input)' }}
        >
          <div className="row-between" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
            <div>
              <div className="kpi-label">Extra Monthly Payment Above Minimums</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                Suggested from income leftover ({formatCurrency(safe.leftoverAfterBills)}):{' '}
                <strong className="tabular" style={{ color: 'var(--accent-emerald)' }}>
                  {formatCurrency(payoff.suggestedExtraMonthly)}/mo
                </strong>
              </div>
            </div>
            <div className="row">
              <input
                className="input tabular"
                style={{ width: 110, padding: '7px 10px' }}
                type="number"
                inputMode="decimal"
                min="0"
                step="25"
                value={payoff.extraMonthlyUsed}
                onChange={(e) => {
                  const val = Math.max(0, Number(e.target.value) || 0);
                  updateSettings({ extraLoanPaymentOverride: val });
                }}
              />
              {state.settings.extraLoanPaymentOverride !== null && (
                <button
                  type="button"
                  className="btn sm"
                  onClick={() => updateSettings({ extraLoanPaymentOverride: null })}
                >
                  Use Suggested
                </button>
              )}
            </div>
          </div>

          <input
            type="range"
            min="0"
            max={Math.max(1000, Math.ceil(Math.max(0, safe.leftoverAfterBills) / 50) * 50)}
            step="25"
            value={payoff.extraMonthlyUsed}
            onChange={(e) => updateSettings({ extraLoanPaymentOverride: Number(e.target.value) })}
            style={{ width: '100%', accentColor: 'var(--accent-cyan)' }}
          />
        </div>

        {payoff.avalanche && payoff.snowball && payoff.baseline ? (
          <div className="stack">
            {/* Winner Callout */}
            <div
              className="row-between"
              style={{
                padding: '10px 13px',
                borderRadius: 13,
                background: 'rgba(52, 211, 153, 0.12)',
                border: '1px solid rgba(52, 211, 153, 0.36)',
                flexWrap: 'wrap',
                gap: 8,
              }}
            >
              <div className="row" style={{ fontSize: 13, fontWeight: 750, color: 'var(--accent-emerald)' }}>
                <Trophy size={16} />
                {payoff.winner === 'avalanche' ? (
                  <span>
                    Avalanche saves {formatCurrency(payoff.winnerInterestAdvantage)} more in estimated interest
                    {payoff.winnerMonthsAdvantage > 0 ? ` and ${payoff.winnerMonthsAdvantage} month(s)` : ''} than Snowball.
                  </span>
                ) : payoff.winner === 'snowball' ? (
                  <span>
                    Snowball saves {formatCurrency(payoff.winnerInterestAdvantage)} more in estimated interest than Avalanche.
                  </span>
                ) : (
                  <span>
                    Avalanche and Snowball produce the same estimated interest savings for your current balances.
                  </span>
                )}
              </div>
              <span className="pill emerald">Estimate only</span>
            </div>

            {/* Strategy Cards */}
            <div className="grid-2 stack-xs">
              <div
                className="card"
                style={{
                  borderColor:
                    payoff.winner === 'avalanche' ? 'rgba(34, 211, 238, 0.55)' : 'var(--border-subtle)',
                }}
              >
                <div className="row-between" style={{ marginBottom: 8 }}>
                  <div className="row" style={{ fontWeight: 750, color: 'var(--accent-cyan)' }}>
                    <Flame size={15} /> Avalanche (Highest APR)
                  </div>
                  {payoff.winner === 'avalanche' && <span className="pill cyan">Saves Most</span>}
                </div>
                <div className="stack-sm" style={{ fontSize: 13 }}>
                  <div className="row-between">
                    <span style={{ color: 'var(--text-secondary)' }}>Est. Payoff Date</span>
                    <strong className="tabular">{formatMonthLabel(payoff.avalanche.payoffMonthKey)}</strong>
                  </div>
                  <div className="row-between">
                    <span style={{ color: 'var(--text-secondary)' }}>Est. Months Saved</span>
                    <strong className="tabular" style={{ color: 'var(--accent-emerald)' }}>
                      {payoff.avalanche.monthsSaved} mo ({payoff.avalanche.monthsToPayoff} mo total)
                    </strong>
                  </div>
                  <div className="row-between">
                    <span style={{ color: 'var(--text-secondary)' }}>Est. Interest Saved</span>
                    <strong className="tabular" style={{ color: 'var(--accent-emerald)' }}>
                      {formatCurrency(payoff.avalanche.interestSaved)}
                    </strong>
                  </div>
                  <div className="row-between">
                    <span style={{ color: 'var(--text-secondary)' }}>Est. Total Interest</span>
                    <span className="tabular">{formatCurrency(payoff.avalanche.totalInterest)}</span>
                  </div>
                </div>
                <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 8 }}>
                  Estimate only — not financial advice.
                </div>
              </div>

              <div
                className="card"
                style={{
                  borderColor:
                    payoff.winner === 'snowball' ? 'rgba(129, 140, 248, 0.55)' : 'var(--border-subtle)',
                }}
              >
                <div className="row-between" style={{ marginBottom: 8 }}>
                  <div className="row" style={{ fontWeight: 750, color: 'var(--accent-indigo)' }}>
                    <Snowflake size={15} /> Snowball (Smallest Bal)
                  </div>
                  {payoff.winner === 'snowball' && <span className="pill indigo">Saves Most</span>}
                </div>
                <div className="stack-sm" style={{ fontSize: 13 }}>
                  <div className="row-between">
                    <span style={{ color: 'var(--text-secondary)' }}>Est. Payoff Date</span>
                    <strong className="tabular">{formatMonthLabel(payoff.snowball.payoffMonthKey)}</strong>
                  </div>
                  <div className="row-between">
                    <span style={{ color: 'var(--text-secondary)' }}>Est. Months Saved</span>
                    <strong className="tabular" style={{ color: 'var(--accent-emerald)' }}>
                      {payoff.snowball.monthsSaved} mo ({payoff.snowball.monthsToPayoff} mo total)
                    </strong>
                  </div>
                  <div className="row-between">
                    <span style={{ color: 'var(--text-secondary)' }}>Est. Interest Saved</span>
                    <strong className="tabular" style={{ color: 'var(--accent-emerald)' }}>
                      {formatCurrency(payoff.snowball.interestSaved)}
                    </strong>
                  </div>
                  <div className="row-between">
                    <span style={{ color: 'var(--text-secondary)' }}>Est. Total Interest</span>
                    <span className="tabular">{formatCurrency(payoff.snowball.totalInterest)}</span>
                  </div>
                </div>
                <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 8 }}>
                  Estimate only — not financial advice.
                </div>
              </div>
            </div>

            {/* Balance Trajectory Chart */}
            {chartData && (
              <div className="card" style={{ background: 'var(--bg-input)' }}>
                <div className="section-title" style={{ marginBottom: 8 }}>
                  Estimated Balance Trajectory (Not Financial Advice)
                </div>
                <NeonAreaLineChart
                  labels={chartData.labels}
                  series={[
                    {
                      id: 'baseline',
                      label: 'Min Only',
                      color: '#94a3b8',
                      values: chartData.baseVals,
                      fill: false,
                      dashed: true,
                    },
                    {
                      id: 'avalanche',
                      label: 'Avalanche',
                      color: '#22d3ee',
                      values: chartData.avalVals,
                    },
                    {
                      id: 'snowball',
                      label: 'Snowball',
                      color: '#818cf8',
                      values: chartData.snowVals,
                      fill: false,
                    },
                  ]}
                  valueFormatter={formatCurrencyWhole}
                />
              </div>
            )}
          </div>
        ) : (
          <div style={{ padding: 18, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
            Enter balance, APR, and minimum payment on at least one loan to run the Avalanche vs Snowball payoff calculator.
          </div>
        )}
      </div>
    </div>
  );
};
