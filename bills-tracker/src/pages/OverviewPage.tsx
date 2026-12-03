import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Calendar,
  CheckCircle2,
  Clock,
  Layers,
  Plus,
  Sparkles,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { BillRowCard } from '../components/BillRowCard';
import { CalendarView } from '../components/CalendarView';
import { NeonAreaLineChart, NeonRadialGauge } from '../components/charts/FuturisticCharts';
import { useLedger } from '../context/LedgerContext';
import { notifyDueSoonBills, requestNotificationPermission } from '../platform/notifications';
import { BILL_GROUP_LABELS } from '../types/ledger';
import { formatCurrency, formatCurrencyWhole, formatMonthLabel, ordinalDay } from '../utils/format';
import {
  computeBillChangeAlerts,
  computeDueSoonBills,
  computeSafeToSpend,
  getMonthlySetAside,
} from '../utils/ledgerEngine';
import { assignBillsToPaydays, buildCashFlowForecast, generatePaydaysForMonth } from '../utils/paydayEngine';

type OverviewTab = 'glance' | 'calendar' | 'cashflow';

export const OverviewPage: React.FC = () => {
  const {
    state,
    selectedBillId,
    setSelectedBillId,
    setActivePage,
    setQuickAddOpen,
    dismissAlert,
    updateSettings,
    pushToast,
  } = useLedger();

  const [tab, setTab] = useState<OverviewTab>('glance');
  const [showFormula, setShowFormula] = useState(false);

  const safe = useMemo(() => computeSafeToSpend(state), [state]);
  const paydays = useMemo(
    () => generatePaydaysForMonth(state.incomeSources, state.activeMonth),
    [state.incomeSources, state.activeMonth]
  );
  const assignments = useMemo(
    () => assignBillsToPaydays(state.bills, paydays, state.activeMonth),
    [state.bills, paydays, state.activeMonth]
  );
  const assignmentMap = useMemo(
    () => new Map(assignments.map((a) => [a.bill.id, a])),
    [assignments]
  );
  const lateAssignments = useMemo(() => assignments.filter((a) => a.isLate && !a.bill.paid), [assignments]);

  const dueSoon = useMemo(
    () => computeDueSoonBills(state.bills, state.activeMonth, state.settings.dueSoonDays),
    [state.bills, state.activeMonth, state.settings.dueSoonDays]
  );

  const changeAlerts = useMemo(
    () => computeBillChangeAlerts(state.bills, state.dismissedAlerts),
    [state.bills, state.dismissedAlerts]
  );

  const cashFlow = useMemo(
    () => buildCashFlowForecast(state.bills, paydays, state.activeMonth),
    [state.bills, paydays, state.activeMonth]
  );

  const lowestCashFlow = useMemo(() => {
    if (cashFlow.length === 0) return null;
    return cashFlow.reduce((min, pt) => (pt.runningBalance < min.runningBalance ? pt : min), cashFlow[0]);
  }, [cashFlow]);

  const upcomingUnpaid = useMemo(() => {
    return state.bills
      .filter((b) => !b.paid)
      .slice()
      .sort((a, b) => a.dueDay - b.dueDay)
      .slice(0, 7);
  }, [state.bills]);

  const nonMonthlyBills = useMemo(
    () => state.bills.filter((b) => getMonthlySetAside(b) > 0),
    [state.bills]
  );

  const paidCount = state.bills.filter((b) => b.paid).length;

  const handleEnableReminders = async () => {
    const perm = await requestNotificationPermission();
    if (perm === 'granted') {
      updateSettings({ notificationsEnabled: true });
      await notifyDueSoonBills(
        dueSoon.map((d) => d.bill),
        state.settings.dueSoonDays
      );
      pushToast('Due-soon reminders enabled', 'success');
    } else if (perm === 'unsupported') {
      pushToast('In-app reminders active (OS push unlocks when added to Home Screen / Capacitor).', 'info');
    } else {
      pushToast('Notification permission denied — in-app banners remain active.', 'warning');
    }
  };

  return (
    <div className="stack">
      {/* Segmented View Switcher */}
      <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
        <div className="segmented">
          <button type="button" className={tab === 'glance' ? 'active' : ''} onClick={() => setTab('glance')}>
            At a Glance
          </button>
          <button type="button" className={tab === 'calendar' ? 'active' : ''} onClick={() => setTab('calendar')}>
            Calendar
          </button>
          <button type="button" className={tab === 'cashflow' ? 'active' : ''} onClick={() => setTab('cashflow')}>
            Cash Flow
          </button>
        </div>

        <button type="button" className="btn sm" onClick={() => setActivePage('months')}>
          Roll Over Month <ArrowRight size={13} />
        </button>
      </div>

      {tab === 'calendar' && <CalendarView />}

      {tab === 'cashflow' && (
        <div className="stack">
          <div className="card">
            <div className="section-header">
              <div>
                <div className="section-title">
                  <TrendingUp size={16} color="var(--accent-cyan)" />
                  {formatMonthLabel(state.activeMonth)} Cash-Flow Forecast
                </div>
                <div className="section-sub">Running net cash flow across paydays &amp; bill due dates</div>
              </div>
              {lowestCashFlow && (
                <span className={`pill ${lowestCashFlow.runningBalance < 0 ? 'rose' : 'emerald'} tabular`}>
                  Low: {formatCurrency(lowestCashFlow.runningBalance)} (Day {lowestCashFlow.day})
                </span>
              )}
            </div>

            <NeonAreaLineChart
              labels={cashFlow.map((p) => `D${p.day}`)}
              series={[
                {
                  id: 'running',
                  label: 'Running Net',
                  color: '#22d3ee',
                  values: cashFlow.map((p) => p.runningBalance),
                },
              ]}
              valueFormatter={formatCurrencyWhole}
            />
          </div>

          <div className="card">
            <div className="section-title" style={{ marginBottom: 10 }}>
              <Calendar size={15} color="var(--accent-indigo)" /> Scheduled Cash Events
            </div>
            <div className="stack-sm">
              {cashFlow
                .filter((p) => p.events.length > 0)
                .map((pt) => (
                  <div
                    key={pt.day}
                    className="row-between"
                    style={{
                      padding: '8px 10px',
                      borderRadius: 12,
                      background: 'var(--bg-input)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <div>
                      <div className="row" style={{ gap: 6 }}>
                        <span className="pill cyan tabular">{ordinalDay(pt.day)}</span>
                        <span style={{ fontSize: 13, fontWeight: 650 }}>
                          {pt.events.map((e) => e.label).join(', ')}
                        </span>
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div
                        className="tabular"
                        style={{
                          fontSize: 13,
                          fontWeight: 750,
                          color: pt.netDay >= 0 ? 'var(--accent-emerald)' : 'var(--accent-rose)',
                        }}
                      >
                        {pt.netDay >= 0 ? '+' : ''}
                        {formatCurrency(pt.netDay)}
                      </div>
                      <div className="tabular" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        Bal: {formatCurrency(pt.runningBalance)}
                      </div>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'glance' && (
        <>
          {/* Hero Safe-to-Spend + Paid Progress Card */}
          <div className="card card-hero">
            <div className="row-between" style={{ gap: 14, alignItems: 'center' }}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="row" style={{ gap: 6, marginBottom: 4 }}>
                  <Wallet size={14} color="var(--accent-cyan)" />
                  <span className="kpi-label" style={{ color: 'var(--accent-cyan)' }}>
                    Safe to Spend ({formatMonthLabel(state.activeMonth, true)})
                  </span>
                </div>
                <div
                  className="tabular"
                  style={{
                    fontSize: 32,
                    fontWeight: 850,
                    letterSpacing: '-0.03em',
                    color: safe.safeToSpend >= 0 ? 'var(--text-primary)' : 'var(--accent-rose)',
                  }}
                >
                  {formatCurrency(safe.safeToSpend)}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                  Left after bills: <strong className="tabular">{formatCurrency(safe.leftoverAfterBills)}</strong> ·{' '}
                  Unpaid remaining: <strong className="tabular">{formatCurrency(safe.totalRemainingUnpaid)}</strong>
                </div>

                <div className="row" style={{ marginTop: 10, flexWrap: 'wrap', gap: 6 }}>
                  <button type="button" className="btn sm" onClick={() => setShowFormula((v) => !v)}>
                    {showFormula ? 'Hide Formula' : 'How it’s calculated'}
                  </button>
                  <button type="button" className="btn sm" onClick={handleEnableReminders}>
                    <Bell size={12} /> Reminders ({state.settings.dueSoonDays}d)
                  </button>
                </div>
              </div>

              <NeonRadialGauge
                percent={safe.paidPercent}
                label="Paid"
                sublabel={`${paidCount}/${state.bills.length}`}
                colorStart="#22d3ee"
                colorEnd="#34d399"
                size={104}
              />
            </div>

            {showFormula && (
              <div
                style={{
                  marginTop: 12,
                  paddingTop: 12,
                  borderTop: '1px solid var(--border-subtle)',
                  display: 'grid',
                  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                  gap: 8,
                  fontSize: 12,
                }}
              >
                <div>
                  <span style={{ color: 'var(--text-muted)' }}>Monthly Income:</span>{' '}
                  <strong className="tabular">{formatCurrency(safe.totalIncome)}</strong>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted)' }}>Bills &amp; Loans:</span>{' '}
                  <strong className="tabular">-{formatCurrency(safe.totalBillsAndLoans)}</strong>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted)' }}>Non-Monthly Set-Asides:</span>{' '}
                  <strong className="tabular">-{formatCurrency(safe.monthlySetAsides)}</strong>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted)' }}>Savings Goals:</span>{' '}
                  <strong className="tabular">-{formatCurrency(safe.monthlySavingsGoals)}</strong>
                </div>
              </div>
            )}
          </div>

          {/* 4-Up KPI Strip */}
          <div className="kpi-grid cols-4">
            <div className="kpi-card">
              <div className="kpi-label">Monthly Income</div>
              <div className="kpi-value tabular" style={{ color: 'var(--accent-emerald)' }}>
                {formatCurrencyWhole(safe.totalIncome)}
              </div>
              <div className="kpi-foot">{paydays.length} payday{paydays.length === 1 ? '' : 's'}</div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">Total Obligations</div>
              <div className="kpi-value tabular">{formatCurrencyWhole(safe.totalBillsAndLoans)}</div>
              <div className="kpi-foot">
                {safe.totalIncome > 0
                  ? `${((safe.totalBillsAndLoans / safe.totalIncome) * 100).toFixed(0)}% of income`
                  : 'Add income to track %'}
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">Paid So Far</div>
              <div className="kpi-value tabular" style={{ color: 'var(--accent-cyan)' }}>
                {formatCurrencyWhole(safe.totalPaid)}
              </div>
              <div className="kpi-foot">{paidCount} of {state.bills.length} items</div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">Left Over</div>
              <div
                className="kpi-value tabular"
                style={{ color: safe.leftoverAfterBills >= 0 ? 'var(--accent-indigo)' : 'var(--accent-rose)' }}
              >
                {formatCurrencyWhole(safe.leftoverAfterBills)}
              </div>
              <div className="kpi-foot">After all bills &amp; loans</div>
            </div>
          </div>

          {/* Alerts: Due Soon, Late Paydays, Bill Amount Changes */}
          {(dueSoon.length > 0 || lateAssignments.length > 0 || changeAlerts.length > 0) && (
            <div className="stack-sm">
              {dueSoon.length > 0 && (
                <div
                  className="card"
                  style={{
                    padding: 12,
                    borderColor: 'rgba(251, 191, 36, 0.42)',
                    background: 'rgba(251, 191, 36, 0.08)',
                  }}
                >
                  <div className="row-between">
                    <div className="row" style={{ fontWeight: 700, fontSize: 13, color: 'var(--accent-amber)' }}>
                      <Bell size={14} />
                      {dueSoon.length} Bill{dueSoon.length === 1 ? '' : 's'} Due Within {state.settings.dueSoonDays} Days
                    </div>
                    <span className="pill amber tabular">
                      {formatCurrency(
                        dueSoon.reduce((s, d) => s + Math.max(0, d.bill.amountDue - d.bill.paidAmount), 0)
                      )}
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                    {dueSoon
                      .slice(0, 4)
                      .map((d) => `${d.bill.name} (${d.isOverdue ? `${Math.abs(d.daysUntilDue)}d past` : d.daysUntilDue === 0 ? 'Today' : `in ${d.daysUntilDue}d`})`)
                      .join(' · ')}
                  </div>
                </div>
              )}

              {lateAssignments.length > 0 && (
                <div
                  className="card"
                  style={{
                    padding: 12,
                    borderColor: 'rgba(251, 113, 133, 0.45)',
                    background: 'rgba(251, 113, 133, 0.08)',
                    cursor: 'pointer',
                  }}
                  onClick={() => setActivePage('paydays')}
                >
                  <div className="row-between" style={{ flexWrap: 'wrap', gap: 6 }}>
                    <div className="row" style={{ fontWeight: 700, fontSize: 13, color: 'var(--accent-rose)' }}>
                      <AlertTriangle size={14} />
                      {lateAssignments.length} Unpaid Bill{lateAssignments.length === 1 ? '' : 's'} Assigned to a Late Payday
                    </div>
                    <span className="pill rose" style={{ flexShrink: 0 }}>Review Paydays →</span>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                    {lateAssignments
                      .slice(0, 3)
                      .map((a) => `${a.bill.name} (${a.daysLate}d after due date)`)
                      .join(' · ')}
                  </div>
                </div>
              )}

              {changeAlerts.slice(0, 3).map((alert) => (
                <div
                  key={alert.id}
                  className="row-between"
                  style={{
                    padding: '9px 12px',
                    borderRadius: 13,
                    background: 'var(--bg-surface)',
                    border: '1px solid rgba(34, 211, 238, 0.28)',
                    fontSize: 12,
                  }}
                >
                  <div className="row" style={{ gap: 7, minWidth: 0 }}>
                    <Sparkles size={14} color={alert.delta > 0 ? 'var(--accent-amber)' : 'var(--accent-emerald)'} />
                    <span>
                      <strong>{alert.billName}</strong> changed{' '}
                      <strong
                        className="tabular"
                        style={{ color: alert.delta > 0 ? 'var(--accent-amber)' : 'var(--accent-emerald)' }}
                      >
                        {alert.delta > 0 ? '+' : ''}
                        {formatCurrency(alert.delta)} ({alert.percentChange > 0 ? '+' : ''}
                        {alert.percentChange.toFixed(0)}%)
                      </strong>{' '}
                      vs last month
                    </span>
                  </div>
                  <button
                    type="button"
                    className="icon-btn"
                    style={{ height: 26, minWidth: 26, padding: 0 }}
                    onClick={() => dismissAlert(alert.id)}
                    aria-label="Dismiss alert"
                  >
                    <X size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* What's Due Next */}
          <div className="card">
            <div className="section-header">
              <div>
                <div className="section-title">
                  <Clock size={15} color="var(--accent-cyan)" /> What&apos;s Due Soon
                </div>
                <div className="section-sub">Tap due date or amount to edit · flip switch to mark paid</div>
              </div>
              <button type="button" className="btn sm primary" onClick={() => setQuickAddOpen(true)}>
                <Plus size={13} /> Add
              </button>
            </div>

            {state.bills.length === 0 ? (
              <div style={{ padding: 18, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
                No bills entered yet. Tap <strong>+ Add</strong> to add your first bill, loan, or income source.
              </div>
            ) : upcomingUnpaid.length === 0 ? (
              <div className="row" style={{ padding: 14, color: 'var(--accent-emerald)', fontWeight: 700 }}>
                <CheckCircle2 size={18} /> All bills &amp; loans are paid for {formatMonthLabel(state.activeMonth)}!
              </div>
            ) : (
              <div className="stack-sm">
                {upcomingUnpaid.map((bill) => (
                  <BillRowCard
                    key={bill.id}
                    bill={bill}
                    assignment={assignmentMap.get(bill.id)}
                    showGroupBadge
                    selected={selectedBillId === bill.id}
                    onSelect={() => setSelectedBillId(bill.id)}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Savings Goals & Non-Monthly Set-Asides */}
          <div className="grid-2 stack-xs">
            <div className="card">
              <div className="section-header">
                <div className="section-title">
                  <Sparkles size={15} color="var(--accent-emerald)" /> Savings Goals
                </div>
                <span className="pill emerald tabular">
                  {formatCurrencyWhole(safe.monthlySavingsGoals)}/mo
                </span>
              </div>
              {state.savingsGoals.length === 0 ? (
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Add a savings goal with Quick Add to track targets alongside Safe to Spend.
                </div>
              ) : (
                <div className="stack-sm">
                  {state.savingsGoals.map((g) => {
                    const pct = g.targetAmount > 0 ? Math.min(100, (g.currentAmount / g.targetAmount) * 100) : 0;
                    return (
                      <div key={g.id}>
                        <div className="row-between" style={{ fontSize: 12, marginBottom: 4 }}>
                          <strong>{g.name}</strong>
                          <span className="tabular" style={{ color: 'var(--text-secondary)' }}>
                            {formatCurrencyWhole(g.currentAmount)} / {formatCurrencyWhole(g.targetAmount)}
                          </span>
                        </div>
                        <div className="progress-track">
                          <div className="progress-fill" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="card">
              <div className="section-header">
                <div className="section-title">
                  <Layers size={15} color="var(--accent-indigo)" /> Non-Monthly Set-Asides
                </div>
                <span className="pill indigo tabular">{formatCurrency(safe.monthlySetAsides)}/mo</span>
              </div>
              {nonMonthlyBills.length === 0 ? (
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Set any bill&apos;s frequency to Quarterly, Semi-Annual, or Annual to auto-track sinking funds.
                </div>
              ) : (
                <div className="stack-sm">
                  {nonMonthlyBills.map((b) => {
                    const monthly = getMonthlySetAside(b);
                    const pct = b.amountDue > 0 ? Math.min(100, (b.setAsideSaved / b.amountDue) * 100) : 0;
                    return (
                      <div
                        key={b.id}
                        style={{ cursor: 'pointer' }}
                        onClick={() => setSelectedBillId(b.id)}
                      >
                        <div className="row-between" style={{ fontSize: 12, marginBottom: 4 }}>
                          <span>
                            <strong>{b.name}</strong> ({formatCurrency(monthly)}/mo)
                          </span>
                          <span className="tabular" style={{ color: 'var(--text-secondary)' }}>
                            {formatCurrencyWhole(b.setAsideSaved)} / {formatCurrencyWhole(b.amountDue)}
                          </span>
                        </div>
                        <div className="progress-track">
                          <div className="progress-fill" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Recent Payment Log */}
          {state.paymentLog.length > 0 && (
            <div className="card">
              <div className="section-header">
                <div className="section-title">
                  <CheckCircle2 size={15} color="var(--accent-emerald)" /> Recent Payment Log
                </div>
                <span className="pill">{state.paymentLog.length} events</span>
              </div>
              <div className="stack-sm">
                {state.paymentLog.slice(0, 5).map((entry) => (
                  <div
                    key={entry.id}
                    className="row-between"
                    style={{
                      fontSize: 12,
                      paddingBottom: 7,
                      borderBottom: '1px solid var(--border-subtle)',
                    }}
                  >
                    <div>
                      <strong>{entry.billName}</strong>{' '}
                      <span style={{ color: 'var(--text-muted)' }}>
                        · {BILL_GROUP_LABELS[entry.group]} · {entry.type}
                      </span>
                      {entry.note && (
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{entry.note}</div>
                      )}
                    </div>
                    <strong className="tabular" style={{ color: 'var(--accent-emerald)' }}>
                      {formatCurrency(entry.amount)}
                    </strong>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
