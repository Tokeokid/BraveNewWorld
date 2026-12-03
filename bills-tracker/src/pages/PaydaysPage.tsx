import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  DollarSign,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { NeonAreaLineChart } from '../components/charts/FuturisticCharts';
import { useLedger } from '../context/LedgerContext';
import type { PayScheduleType } from '../types/ledger';
import { formatCurrency, formatCurrencyWhole, formatMonthLabel, ordinalDay } from '../utils/format';
import {
  buildCashFlowForecast,
  buildPaydayBuckets,
  generatePaydaysForMonth,
} from '../utils/paydayEngine';

const SCHEDULE_LABELS: Record<PayScheduleType, string> = {
  monthly: 'Monthly',
  semimonthly: 'Semi-Monthly',
  biweekly: 'Biweekly (14d)',
  weekly: 'Weekly (7d)',
  custom: 'Custom Days',
};

export const PaydaysPage: React.FC = () => {
  const {
    state,
    addIncomeSource,
    updateIncomeSource,
    deleteIncomeSource,
    updateBill,
    setSelectedBillId,
    pushToast,
  } = useLedger();

  const [showAddForm, setShowAddForm] = useState(false);
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [schedule, setSchedule] = useState<PayScheduleType>('semimonthly');
  const [payDaysRaw, setPayDaysRaw] = useState('3, 18');
  const [anchorDate, setAnchorDate] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const paydays = useMemo(
    () => generatePaydaysForMonth(state.incomeSources, state.activeMonth),
    [state.incomeSources, state.activeMonth]
  );

  const { buckets, assignments } = useMemo(
    () => buildPaydayBuckets(state.bills, paydays, state.activeMonth),
    [state.bills, paydays, state.activeMonth]
  );

  const lateAssignments = useMemo(() => assignments.filter((a) => a.isLate), [assignments]);

  const cashFlow = useMemo(
    () => buildCashFlowForecast(state.bills, paydays, state.activeMonth),
    [state.bills, paydays, state.activeMonth]
  );

  const totalIncome = paydays.reduce((s, p) => s + p.amount, 0);
  const totalBills = state.bills.reduce((s, b) => s + b.amountDue, 0);

  const handleAddSource = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const numAmt = Number(amount);
    if (!name.trim() || !Number.isFinite(numAmt) || numAmt <= 0) {
      setFormError('Enter a name and positive paycheck amount.');
      return;
    }
    const parsedDays = payDaysRaw
      .split(',')
      .map((s) => Math.round(Number(s.trim())))
      .filter((d) => Number.isFinite(d) && d >= 1 && d <= 31);

    const res = addIncomeSource({
      name: name.trim(),
      amount: Math.round(numAmt * 100) / 100,
      schedule,
      payDays: parsedDays.length > 0 ? parsedDays : [1],
      anchorDate: anchorDate.trim() || null,
      active: true,
      notes: '',
    });

    if (!res.ok) {
      setFormError(res.error ?? 'Could not add income source.');
      return;
    }

    setName('');
    setAmount('');
    setShowAddForm(false);
  };

  return (
    <div className="stack">
      {/* Income Sources Card */}
      <div className="card card-hero">
        <div className="section-header" style={{ flexWrap: 'wrap' }}>
          <div>
            <div className="section-title">
              <DollarSign size={16} color="var(--accent-emerald)" />
              Income Sources &amp; Pay Schedules
            </div>
            <div className="section-sub">
              Each bill auto-assigns to its nearest payday; late assignments are flagged automatically
            </div>
          </div>
          <button
            type="button"
            className="btn sm primary"
            onClick={() => setShowAddForm((v) => !v)}
          >
            <Plus size={14} /> {showAddForm ? 'Close' : 'Add Income'}
          </button>
        </div>

        <div className="kpi-grid cols-4" style={{ marginBottom: 12 }}>
          <div className="kpi-card">
            <div className="kpi-label">Monthly Income</div>
            <div className="kpi-value tabular" style={{ fontSize: 19, color: 'var(--accent-emerald)' }}>
              {formatCurrency(totalIncome)}
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Paydays This Mo</div>
            <div className="kpi-value tabular" style={{ fontSize: 19 }}>
              {paydays.length}
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Assigned Bills</div>
            <div className="kpi-value tabular" style={{ fontSize: 19 }}>
              {formatCurrency(totalBills)}
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Late Paydays</div>
            <div
              className="kpi-value tabular"
              style={{
                fontSize: 19,
                color: lateAssignments.length > 0 ? 'var(--accent-rose)' : 'var(--accent-emerald)',
              }}
            >
              {lateAssignments.length}
            </div>
          </div>
        </div>

        {showAddForm && (
          <form
            onSubmit={handleAddSource}
            className="card"
            style={{ background: 'var(--bg-input)', marginBottom: 12 }}
          >
            <div className="stack-sm">
              <div className="grid-2">
                <div>
                  <label className="field-label">Source Name</label>
                  <input
                    className="input"
                    placeholder="e.g. Primary Salary"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label">Net Amount / Paycheck ($)</label>
                  <input
                    className="input tabular"
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    placeholder="0.00"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid-2">
                <div>
                  <label className="field-label">Schedule</label>
                  <select
                    className="select"
                    value={schedule}
                    onChange={(e) => setSchedule(e.target.value as PayScheduleType)}
                  >
                    {(Object.keys(SCHEDULE_LABELS) as PayScheduleType[]).map((k) => (
                      <option key={k} value={k}>
                        {SCHEDULE_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="field-label">Pay Days (e.g. 3, 18)</label>
                  <input
                    className="input tabular"
                    value={payDaysRaw}
                    onChange={(e) => setPayDaysRaw(e.target.value)}
                  />
                </div>
              </div>

              {(schedule === 'biweekly' || schedule === 'weekly') && (
                <div>
                  <label className="field-label">Anchor Pay Date (optional)</label>
                  <input
                    className="input"
                    type="date"
                    value={anchorDate}
                    onChange={(e) => setAnchorDate(e.target.value)}
                  />
                </div>
              )}

              {formError && (
                <div style={{ color: 'var(--accent-rose)', fontSize: 12, fontWeight: 600 }}>{formError}</div>
              )}

              <button type="submit" className="btn primary sm">
                Save Income Source
              </button>
            </div>
          </form>
        )}

        {state.incomeSources.length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--text-muted)', padding: 10 }}>
            Add your income sources and pay days above to auto-assign bills and compute cash flow.
          </div>
        ) : (
          <div className="stack-sm">
            {state.incomeSources.map((src) => (
              <div
                key={src.id}
                className="row-between"
                style={{
                  padding: '10px 12px',
                  borderRadius: 13,
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border-subtle)',
                  flexWrap: 'wrap',
                  gap: 8,
                }}
              >
                <div>
                  <div className="row" style={{ gap: 8 }}>
                    <strong style={{ fontSize: 14 }}>{src.name}</strong>
                    <span className="pill cyan">{SCHEDULE_LABELS[src.schedule]}</span>
                    {!src.active && <span className="pill">Paused</span>}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                    <span className="tabular">{formatCurrency(src.amount)}</span> per check · Days:{' '}
                    {src.payDays.map(ordinalDay).join(', ')}
                  </div>
                </div>

                <div className="row">
                  <button
                    type="button"
                    className="btn sm"
                    onClick={() => updateIncomeSource(src.id, { active: !src.active })}
                  >
                    {src.active ? 'Pause' : 'Resume'}
                  </button>
                  <button
                    type="button"
                    className="btn sm danger"
                    onClick={() => deleteIncomeSource(src.id)}
                    aria-label={`Delete ${src.name}`}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Flagged Late Payday Bills */}
      {lateAssignments.length > 0 && (
        <div
          className="card"
          style={{
            borderColor: 'rgba(251, 113, 133, 0.45)',
            background: 'rgba(251, 113, 133, 0.06)',
          }}
        >
          <div className="section-header">
            <div className="section-title" style={{ color: 'var(--accent-rose)' }}>
              <AlertTriangle size={16} /> Bills Whose Assigned Payday Falls After Due Date
            </div>
            <span className="pill rose">{lateAssignments.length} flagged</span>
          </div>
          <div className="stack-sm">
            {lateAssignments.map((a) => (
              <div
                key={a.bill.id}
                className="row-between"
                style={{
                  padding: '9px 11px',
                  borderRadius: 12,
                  background: 'var(--bg-surface)',
                  border: '1px solid rgba(251, 113, 133, 0.3)',
                  flexWrap: 'wrap',
                  gap: 8,
                }}
              >
                <div style={{ cursor: 'pointer' }} onClick={() => setSelectedBillId(a.bill.id)}>
                  <div style={{ fontWeight: 700, fontSize: 13 }}>{a.bill.name}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    Due {ordinalDay(a.bill.dueDay)} · Assigned to {ordinalDay(a.payday!.day)} (
                    <strong style={{ color: 'var(--accent-rose)' }}>
                      {a.daysLate} day{a.daysLate === 1 ? '' : 's'} late
                    </strong>
                    )
                  </div>
                </div>

                <select
                  className="select"
                  style={{ width: 'auto', maxWidth: '100%', padding: '6px 9px', fontSize: 12 }}
                  value={a.bill.paydayOverrideId ?? ''}
                  onChange={(e) => {
                    const val = e.target.value || null;
                    updateBill(a.bill.id, { paydayOverrideId: val });
                    pushToast(
                      val ? `Overrode payday for ${a.bill.name}` : `Reset ${a.bill.name} to auto payday`,
                      'info'
                    );
                  }}
                >
                  <option value="">Auto (Nearest)</option>
                  {paydays.map((p) => (
                    <option key={p.id} value={p.id}>
                      {ordinalDay(p.day)} — {p.sourceName}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Per-Payday Breakdown */}
      <div className="stack">
        {buckets.map((bucket) => (
          <div key={bucket.payday.id} className="card">
            <div className="section-header" style={{ flexWrap: 'wrap' }}>
              <div>
                <div className="section-title">
                  <CalendarClock size={15} color="var(--accent-cyan)" />
                  {formatMonthLabel(state.activeMonth, true)} {ordinalDay(bucket.payday.day)} —{' '}
                  {bucket.payday.sourceName}
                </div>
                <div className="section-sub">
                  Paycheck: <strong className="tabular">{formatCurrency(bucket.payday.amount)}</strong> · Covers{' '}
                  {bucket.assignments.length} bill{bucket.assignments.length === 1 ? '' : 's'} (
                  <strong className="tabular">{formatCurrency(bucket.billsTotal)}</strong>)
                </div>
              </div>

              <div className="row">
                {bucket.lateCount > 0 && (
                  <span className="pill rose">{bucket.lateCount} late</span>
                )}
                <span
                  className={`pill ${bucket.remainingAfterBills >= 0 ? 'emerald' : 'rose'} tabular`}
                  style={{ fontSize: 12, padding: '4px 10px' }}
                >
                  Left after bills: {formatCurrency(bucket.remainingAfterBills)}
                </span>
              </div>
            </div>

            {bucket.assignments.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                No bills assigned to this payday — entire paycheck available for savings or debt payoff.
              </div>
            ) : (
              <div className="stack-sm">
                {bucket.assignments.map((a) => (
                  <div
                    key={a.bill.id}
                    className="row-between"
                    style={{
                      padding: '8px 10px',
                      borderRadius: 12,
                      background: a.bill.paid ? 'var(--bg-paid-tint)' : 'var(--bg-input)',
                      border: '1px solid var(--border-subtle)',
                      flexWrap: 'wrap',
                      gap: 8,
                    }}
                  >
                    <div
                      style={{ cursor: 'pointer', minWidth: 0, flex: 1 }}
                      onClick={() => setSelectedBillId(a.bill.id)}
                    >
                      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: 13 }}>{a.bill.name}</strong>
                        <span className="pill tabular">Due {ordinalDay(a.bill.dueDay)}</span>
                        {a.bill.paid && <span className="pill emerald">Paid</span>}
                        {a.isLate && (
                          <span className="pill rose">
                            <AlertTriangle size={10} /> {a.daysLate}d late
                          </span>
                        )}
                        {a.isOverride && <span className="pill indigo">Manual</span>}
                      </div>
                    </div>

                    <div className="row" style={{ gap: 8 }}>
                      <strong className="tabular" style={{ fontSize: 13 }}>
                        {formatCurrency(a.bill.amountDue)}
                      </strong>
                      <select
                        className="select"
                        style={{ width: 'auto', maxWidth: 150, padding: '5px 8px', fontSize: 11 }}
                        value={a.bill.paydayOverrideId ?? ''}
                        onChange={(e) =>
                          updateBill(a.bill.id, { paydayOverrideId: e.target.value || null })
                        }
                        aria-label={`Override payday for ${a.bill.name}`}
                      >
                        <option value="">Auto</option>
                        {paydays.map((p) => (
                          <option key={p.id} value={p.id}>
                            {ordinalDay(p.day)} ({p.sourceName})
                          </option>
                        ))}
                      </select>
                      {a.isOverride && (
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ height: 28, minWidth: 28, padding: 0 }}
                          title="Reset to Auto"
                          onClick={() => updateBill(a.bill.id, { paydayOverrideId: null })}
                        >
                          <RotateCcw size={12} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Cash-Flow Mini Chart */}
      {paydays.length > 0 && (
        <div className="card">
          <div className="section-title" style={{ marginBottom: 8 }}>
            Monthly Cash-Flow Running Net
          </div>
          <NeonAreaLineChart
            labels={cashFlow.map((c) => `D${c.day}`)}
            series={[
              {
                id: 'cf',
                label: 'Running Net',
                color: '#34d399',
                values: cashFlow.map((c) => c.runningBalance),
              },
            ]}
            valueFormatter={formatCurrencyWhole}
            height={165}
          />
        </div>
      )}
    </div>
  );
};
