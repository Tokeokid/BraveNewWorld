import React, { useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Building2,
  Clock,
  Percent,
  Repeat,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  NeonAreaLineChart,
  NeonGroupedBarChart,
  NeonRadialGauge,
} from '../components/charts/FuturisticCharts';
import { useLedger } from '../context/LedgerContext';
import { BILL_CATEGORY_LABELS, type BillCategory, type BillGroup } from '../types/ledger';
import {
  formatCurrency,
  formatCurrencyWhole,
  formatMonthLabel,
  formatPercent,
  ordinalDay,
} from '../utils/format';
import {
  computeCategoryYtdStats,
  computeMonthlyTrends,
  computeSafeToSpend,
} from '../utils/ledgerEngine';
import { generatePaydaysForMonth } from '../utils/paydayEngine';

const CATEGORY_OPTIONS: BillCategory[] = [
  'electricity',
  'gas',
  'water',
  'internet',
  'mortgage',
  'rent',
  'insurance',
  'credit_card',
  'loan',
  'phone',
  'subscriptions',
  'hoa',
];

export const TrendsPage: React.FC = () => {
  const { state, setSelectedBillId } = useLedger();
  const [selectedCategory, setSelectedCategory] = useState<BillCategory>('electricity');
  const [propertyFilter, setPropertyFilter] = useState<'all' | BillGroup>('all');

  const trends = useMemo(() => computeMonthlyTrends(state), [state]);
  const categoryStats = useMemo(
    () => computeCategoryYtdStats(state, selectedCategory, propertyFilter),
    [state, selectedCategory, propertyFilter]
  );
  const safe = useMemo(() => computeSafeToSpend(state), [state]);
  const paydays = useMemo(
    () => generatePaydaysForMonth(state.incomeSources, state.activeMonth),
    [state.incomeSources, state.activeMonth]
  );

  const latestTrend = trends[trends.length - 1];
  const autopayBills = state.bills.filter((b) => b.autopay);
  const autopayPctCount = state.bills.length > 0 ? (autopayBills.length / state.bills.length) * 100 : 0;
  const autopayDollarTotal = autopayBills.reduce((s, b) => s + b.amountDue, 0);
  const autopayPctDollars =
    safe.totalBillsAndLoans > 0 ? (autopayDollarTotal / safe.totalBillsAndLoans) * 100 : 0;

  const dvCurrent = state.bills
    .filter((b) => b.group === 'douglasville')
    .reduce((s, b) => s + b.amountDue, 0);
  const vaCurrent = state.bills
    .filter((b) => b.group === 'valencia')
    .reduce((s, b) => s + b.amountDue, 0);

  const timelineItems = useMemo(() => {
    const events: Array<{
      id: string;
      day: number;
      type: 'bill' | 'payday';
      label: string;
      amount: number;
      paid?: boolean;
      billId?: string;
    }> = [
      ...state.bills.map((b) => ({
        id: `b-${b.id}`,
        day: b.dueDay,
        type: 'bill' as const,
        label: b.name,
        amount: b.amountDue,
        paid: b.paid,
        billId: b.id,
      })),
      ...paydays.map((p) => ({
        id: `p-${p.id}`,
        day: p.day,
        type: 'payday' as const,
        label: p.sourceName,
        amount: p.amount,
      })),
    ];
    return events.sort((a, b) => a.day - b.day);
  }, [state.bills, paydays]);

  const monthLabels = trends.map((t) => formatMonthLabel(t.monthKey, true));

  return (
    <div className="stack">
      {/* Category YTD Analytics Card */}
      <div className="card card-hero">
        <div className="section-header" style={{ flexWrap: 'wrap' }}>
          <div>
            <div className="section-title">
              <Activity size={16} color="var(--accent-cyan)" />
              Category YTD Analytics
            </div>
            <div className="section-sub">
              Archived months + {formatMonthLabel(state.activeMonth)} feed every chart automatically
            </div>
          </div>

          <div className="row" style={{ flexWrap: 'wrap' }}>
            <select
              className="select"
              style={{ width: 'auto', padding: '6px 10px', fontSize: 12 }}
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value as BillCategory)}
              aria-label="Select category"
            >
              {CATEGORY_OPTIONS.map((c) => (
                <option key={c} value={c}>
                  {BILL_CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
            <select
              className="select"
              style={{ width: 'auto', padding: '6px 10px', fontSize: 12 }}
              value={propertyFilter}
              onChange={(e) => setPropertyFilter(e.target.value as 'all' | BillGroup)}
              aria-label="Filter by property"
            >
              <option value="all">All Properties</option>
              <option value="douglasville">Douglasville (GA)</option>
              <option value="valencia">Valencia (CA)</option>
              <option value="other">Other</option>
              <option value="credit_cards">Credit Cards</option>
              <option value="loans">Loans</option>
            </select>
          </div>
        </div>

        <div className="kpi-grid cols-4" style={{ marginBottom: 14 }}>
          <div className="kpi-card">
            <div className="kpi-label">Paid YTD</div>
            <div className="kpi-value tabular" style={{ color: 'var(--accent-cyan)', fontSize: 19 }}>
              {formatCurrency(categoryStats.totalYtd)}
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Monthly Avg</div>
            <div className="kpi-value tabular" style={{ fontSize: 19 }}>
              {formatCurrency(categoryStats.averageMonthly)}
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Highest YTD</div>
            <div className="kpi-value tabular" style={{ color: 'var(--accent-amber)', fontSize: 19 }}>
              {categoryStats.highest ? formatCurrency(categoryStats.highest.amount) : '—'}
            </div>
            <div className="kpi-foot">
              {categoryStats.highest ? formatMonthLabel(categoryStats.highest.monthKey, true) : 'No data'}
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Lowest YTD</div>
            <div className="kpi-value tabular" style={{ color: 'var(--accent-emerald)', fontSize: 19 }}>
              {categoryStats.lowest ? formatCurrency(categoryStats.lowest.amount) : '—'}
            </div>
            <div className="kpi-foot">
              {categoryStats.lowest ? formatMonthLabel(categoryStats.lowest.monthKey, true) : 'No data'}
            </div>
          </div>
        </div>

        <NeonAreaLineChart
          labels={categoryStats.series.map((s) => formatMonthLabel(s.monthKey, true))}
          series={[
            {
              id: 'cat',
              label: BILL_CATEGORY_LABELS[selectedCategory],
              color: '#22d3ee',
              values: categoryStats.series.map((s) => s.amount),
            },
          ]}
          valueFormatter={formatCurrency}
        />
      </div>

      {/* Total Monthly Bills & Total Monthly Loans + MoM Change */}
      <div className="card">
        <div className="section-header" style={{ flexWrap: 'wrap' }}>
          <div>
            <div className="section-title">
              <BarChart3 size={16} color="var(--accent-indigo)" />
              Total Monthly Bills &amp; Loans
            </div>
            <div className="section-sub">Month-over-month spend trajectory</div>
          </div>

          {latestTrend && latestTrend.momDelta !== null && (
            <span className={`pill ${latestTrend.momDelta > 0 ? 'amber' : 'emerald'} tabular`}>
              {latestTrend.momDelta > 0 ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
              MoM: {latestTrend.momDelta > 0 ? '+' : ''}
              {formatCurrency(latestTrend.momDelta)} (
              {latestTrend.momPercent !== null
                ? `${latestTrend.momPercent > 0 ? '+' : ''}${latestTrend.momPercent.toFixed(1)}%`
                : '—'}
              )
            </span>
          )}
        </div>

        <NeonGroupedBarChart
          labels={monthLabels}
          series={[
            {
              id: 'bills',
              label: 'Total Bills',
              color: '#22d3ee',
              values: trends.map((t) => t.totalBills),
            },
            {
              id: 'loans',
              label: 'Total Loans',
              color: '#818cf8',
              values: trends.map((t) => t.totalLoans),
            },
          ]}
          valueFormatter={formatCurrencyWhole}
        />
      </div>

      {/* Bills as % of Income Over Time */}
      <div className="card">
        <div className="section-header">
          <div>
            <div className="section-title">
              <Percent size={16} color="var(--accent-emerald)" />
              Bills as % of Income Over Time
            </div>
            <div className="section-sub">Lower percentage increases Safe to Spend &amp; debt payoff velocity</div>
          </div>
          {latestTrend && (
            <span className="pill emerald tabular">
              Now: {formatPercent(latestTrend.billsPctOfIncome)}
            </span>
          )}
        </div>

        <NeonAreaLineChart
          labels={monthLabels}
          series={[
            {
              id: 'pct',
              label: 'Bills / Income',
              color: '#34d399',
              values: trends.map((t) => Math.round(t.billsPctOfIncome * 10) / 10),
            },
          ]}
          valueFormatter={(v) => `${v.toFixed(0)}%`}
        />
      </div>

      {/* Douglasville vs Valencia Comparison */}
      <div className="card">
        <div className="section-header" style={{ flexWrap: 'wrap' }}>
          <div>
            <div className="section-title">
              <Building2 size={16} color="var(--accent-cyan)" />
              Douglasville (GA) vs Valencia (CA)
            </div>
            <div className="section-sub">Monthly property cost comparison over time</div>
          </div>
          <div className="row">
            <span className="pill cyan tabular">GA: {formatCurrencyWhole(dvCurrent)}</span>
            <span className="pill indigo tabular">CA: {formatCurrencyWhole(vaCurrent)}</span>
          </div>
        </div>

        <NeonGroupedBarChart
          labels={monthLabels}
          series={[
            {
              id: 'dv',
              label: 'Douglasville',
              color: '#22d3ee',
              values: trends.map((t) => t.douglasville),
            },
            {
              id: 'va',
              label: 'Valencia',
              color: '#c084fc',
              values: trends.map((t) => t.valencia),
            },
          ]}
          valueFormatter={formatCurrencyWhole}
        />
      </div>

      {/* Paid vs Unpaid Progress & Autopay Coverage Gauges */}
      <div className="grid-2 stack-xs">
        <div className="card">
          <div className="section-title" style={{ marginBottom: 10 }}>
            Paid vs Unpaid Progress
          </div>
          <div className="row" style={{ gap: 14 }}>
            <NeonRadialGauge
              percent={safe.paidPercent}
              label="Paid"
              colorStart="#22d3ee"
              colorEnd="#34d399"
              size={104}
            />
            <div className="stack-sm" style={{ flex: 1 }}>
              <div>
                <div className="kpi-label">Paid</div>
                <div className="tabular" style={{ fontWeight: 800, color: 'var(--accent-emerald)' }}>
                  {formatCurrency(safe.totalPaid)}
                </div>
              </div>
              <div>
                <div className="kpi-label">Remaining Unpaid</div>
                <div className="tabular" style={{ fontWeight: 800, color: 'var(--accent-amber)' }}>
                  {formatCurrency(safe.totalRemainingUnpaid)}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="card">
          <div className="section-title" style={{ marginBottom: 10 }}>
            <Repeat size={15} color="var(--accent-indigo)" /> Autopay Coverage
          </div>
          <div className="row" style={{ gap: 14 }}>
            <NeonRadialGauge
              percent={autopayPctCount}
              label="Autopay"
              sublabel={`${autopayBills.length}/${state.bills.length}`}
              colorStart="#818cf8"
              colorEnd="#22d3ee"
              size={104}
            />
            <div className="stack-sm" style={{ flex: 1 }}>
              <div>
                <div className="kpi-label">Autopay Dollars</div>
                <div className="tabular" style={{ fontWeight: 800, color: 'var(--accent-cyan)' }}>
                  {formatCurrency(autopayDollarTotal)} ({autopayPctDollars.toFixed(0)}%)
                </div>
              </div>
              <div>
                <div className="kpi-label">Manual Action Needed</div>
                <div className="tabular" style={{ fontWeight: 700, color: 'var(--text-secondary)' }}>
                  {state.bills.length - autopayBills.length} bill
                  {state.bills.length - autopayBills.length === 1 ? '' : 's'}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Upcoming-Due Timeline */}
      <div className="card">
        <div className="section-header">
          <div className="section-title">
            <Clock size={15} color="var(--accent-cyan)" /> Monthly Due &amp; Payday Timeline
          </div>
          <span className="pill">{formatMonthLabel(state.activeMonth, true)}</span>
        </div>

        <div className="stack-sm">
          {timelineItems.map((item) => (
            <div
              key={item.id}
              className="row-between"
              style={{
                padding: '8px 10px',
                borderRadius: 12,
                background:
                  item.type === 'payday'
                    ? 'rgba(52, 211, 153, 0.1)'
                    : item.paid
                      ? 'var(--bg-paid-tint)'
                      : 'var(--bg-input)',
                border: '1px solid var(--border-subtle)',
                cursor: item.billId ? 'pointer' : 'default',
              }}
              onClick={() => item.billId && setSelectedBillId(item.billId)}
            >
              <div className="row">
                <span className={`pill ${item.type === 'payday' ? 'emerald' : item.paid ? 'indigo' : 'cyan'} tabular`}>
                  {ordinalDay(item.day)}
                </span>
                <span style={{ fontSize: 13, fontWeight: 650 }}>{item.label}</span>
                {item.paid && <span className="pill emerald">Paid</span>}
              </div>
              <strong
                className="tabular"
                style={{
                  fontSize: 13,
                  color: item.type === 'payday' ? 'var(--accent-emerald)' : 'var(--text-primary)',
                }}
              >
                {item.type === 'payday' ? '+' : '-'}
                {formatCurrency(item.amount)}
              </strong>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
