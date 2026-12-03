import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  Clock,
  CreditCard,
  DollarSign,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useLedger } from '../context/LedgerContext';
import {
  BILL_CATEGORY_LABELS,
  BILL_GROUP_LABELS,
  FREQUENCY_LABELS,
  type BillCategory,
  type BillFrequency,
  type BillGroup,
  type BillItem,
} from '../types/ledger';
import { formatCurrency, ordinalDay } from '../utils/format';
import { computeVariableEstimate, getMonthlySetAside } from '../utils/ledgerEngine';
import { assignBillsToPaydays, generatePaydaysForMonth } from '../utils/paydayEngine';
import { PaidSwitch } from './PaidSwitch';

interface BillDetailPaneProps {
  bill: BillItem;
  onClose?: () => void;
  isSheet?: boolean;
}

export const BillDetailPane: React.FC<BillDetailPaneProps> = ({ bill, onClose, isSheet = false }) => {
  const {
    state,
    updateBill,
    deleteBill,
    toggleBillPaid,
    addPartialPayment,
    pushToast,
  } = useLedger();

  const [name, setName] = useState(bill.name);
  const [group, setGroup] = useState<BillGroup>(bill.group);
  const [category, setCategory] = useState<BillCategory>(bill.category);
  const [dueDay, setDueDay] = useState(String(bill.dueDay));
  const [amountDue, setAmountDue] = useState(String(bill.amountDue));
  const [autopay, setAutopay] = useState(bill.autopay);
  const [frequency, setFrequency] = useState<BillFrequency>(bill.frequency);
  const [setAsideSaved, setSetAsideSaved] = useState(String(bill.setAsideSaved));
  const [isVariable, setIsVariable] = useState(bill.isVariable);
  const [notes, setNotes] = useState(bill.notes);
  const [paydayOverrideId, setPaydayOverrideId] = useState<string>(bill.paydayOverrideId ?? '');

  // Loan fields: strictly blank string when null/undefined — NEVER invented
  const [balance, setBalance] = useState(bill.balance != null ? String(bill.balance) : '');
  const [apr, setApr] = useState(bill.apr != null ? String(bill.apr) : '');
  const [minimumPayment, setMinimumPayment] = useState(
    bill.minimumPayment != null ? String(bill.minimumPayment) : ''
  );

  // Credit card optional limit
  const [creditLimit, setCreditLimit] = useState(bill.creditLimit != null ? String(bill.creditLimit) : '');

  // Partial payment form
  const [partialAmt, setPartialAmt] = useState('');
  const [partialNote, setPartialNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Sync local form whenever user switches selected bill
  useEffect(() => {
    setName(bill.name);
    setGroup(bill.group);
    setCategory(bill.category);
    setDueDay(String(bill.dueDay));
    setAmountDue(String(bill.amountDue));
    setAutopay(bill.autopay);
    setFrequency(bill.frequency);
    setSetAsideSaved(String(bill.setAsideSaved));
    setIsVariable(bill.isVariable);
    setNotes(bill.notes);
    setPaydayOverrideId(bill.paydayOverrideId ?? '');
    setBalance(bill.balance != null ? String(bill.balance) : '');
    setApr(bill.apr != null ? String(bill.apr) : '');
    setMinimumPayment(bill.minimumPayment != null ? String(bill.minimumPayment) : '');
    setCreditLimit(bill.creditLimit != null ? String(bill.creditLimit) : '');
    setPartialAmt('');
    setPartialNote('');
    setError(null);
    setConfirmDelete(false);
  }, [bill]);

  const paydays = useMemo(
    () => generatePaydaysForMonth(state.incomeSources, state.activeMonth),
    [state.incomeSources, state.activeMonth]
  );

  const assignment = useMemo(
    () => assignBillsToPaydays([bill], paydays, state.activeMonth)[0],
    [bill, paydays, state.activeMonth]
  );

  const variableEstimate = useMemo(
    () => (bill.isVariable ? computeVariableEstimate(bill, state.archivedMonths) : null),
    [bill, state.archivedMonths]
  );

  const billLogs = useMemo(
    () => state.paymentLog.filter((l) => l.billId === bill.id).slice(0, 12),
    [state.paymentLog, bill.id]
  );

  const parseOptionalNumber = (raw: string): number | null => {
    const t = raw.trim();
    if (!t) return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsedDue = Math.max(1, Math.min(31, Math.round(Number(dueDay) || 1)));
    const parsedAmount = Math.max(0, Number(amountDue) || 0);

    const res = updateBill(bill.id, {
      name: name.trim() || bill.name,
      group,
      category,
      dueDay: parsedDue,
      amountDue: Math.round(parsedAmount * 100) / 100,
      autopay,
      frequency,
      setAsideSaved: Math.max(0, Number(setAsideSaved) || 0),
      isVariable,
      notes,
      paydayOverrideId: paydayOverrideId || null,
      balance: group === 'loans' ? parseOptionalNumber(balance) : bill.balance,
      apr: group === 'loans' ? parseOptionalNumber(apr) : bill.apr,
      minimumPayment: group === 'loans' ? parseOptionalNumber(minimumPayment) : bill.minimumPayment,
      creditLimit: group === 'credit_cards' ? parseOptionalNumber(creditLimit) : bill.creditLimit,
    });

    if (!res.ok) {
      setError(res.error ?? 'Blocked sensitive data.');
      return;
    }

    pushToast(`Saved "${name.trim() || bill.name}"`, 'success');
  };

  const handleAddPartial = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(partialAmt);
    const res = addPartialPayment(bill.id, amt, partialNote);
    if (!res.ok) {
      setError(res.error ?? 'Invalid partial payment');
      return;
    }
    setPartialAmt('');
    setPartialNote('');
  };

  const monthlySetAside = getMonthlySetAside({
    ...bill,
    amountDue: Number(amountDue) || 0,
    frequency,
  });

  const content = (
    <div className="stack">
      <div className="row-between">
        <div>
          <div style={{ fontSize: 16, fontWeight: 750 }}>{bill.name}</div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            {BILL_GROUP_LABELS[bill.group]} · {BILL_CATEGORY_LABELS[bill.category]}
          </div>
        </div>
        <div className="row">
          <PaidSwitch
            checked={bill.paid}
            onChange={(next) => toggleBillPaid(bill.id, next, true)}
            label="Toggle paid status"
          />
          {onClose && (
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close detail">
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {/* Paid / Remaining Summary Strip */}
      <div
        className="card"
        style={{
          padding: 12,
          background: bill.paid ? 'var(--bg-paid-tint)' : 'var(--bg-input)',
        }}
      >
        <div className="row-between">
          <div>
            <div className="kpi-label">Status</div>
            <div className="row" style={{ marginTop: 3 }}>
              {bill.paid ? (
                <span className="paid-stamp">
                  <Check size={11} strokeWidth={3} /> PAID
                </span>
              ) : bill.paidAmount > 0 ? (
                <span className="pill amber">Partial ({formatCurrency(bill.paidAmount)} paid)</span>
              ) : (
                <span className="pill">Unpaid</span>
              )}
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className="kpi-label">Remaining</div>
            <div className="tabular" style={{ fontSize: 18, fontWeight: 800 }}>
              {formatCurrency(Math.max(0, bill.amountDue - bill.paidAmount))}
            </div>
          </div>
        </div>

        {assignment?.isLate && (
          <div
            className="row"
            style={{
              marginTop: 8,
              padding: '7px 9px',
              borderRadius: 10,
              background: 'rgba(251, 113, 133, 0.14)',
              color: 'var(--accent-rose)',
              fontSize: 12,
              fontWeight: 650,
            }}
          >
            <AlertTriangle size={14} />
            <span>
              Assigned payday ({ordinalDay(assignment.payday!.day)}) is {assignment.daysLate} day
              {assignment.daysLate === 1 ? '' : 's'} after the {ordinalDay(bill.dueDay)} due date.
            </span>
          </div>
        )}
      </div>

      {variableEstimate && (
        <div
          className="row-between"
          style={{
            padding: '10px 12px',
            borderRadius: 13,
            background: 'rgba(34, 211, 238, 0.1)',
            border: '1px solid rgba(34, 211, 238, 0.28)',
            fontSize: 12,
          }}
        >
          <div>
            <div className="row" style={{ fontWeight: 700, color: 'var(--accent-cyan)' }}>
              <Sparkles size={13} /> Variable Bill Estimate
            </div>
            <div style={{ color: 'var(--text-secondary)', marginTop: 2 }}>
              Avg {formatCurrency(variableEstimate.estimatedAmount)} across {variableEstimate.sampleMonths} mo
              (range {formatCurrency(variableEstimate.minAmount)}–{formatCurrency(variableEstimate.maxAmount)})
            </div>
          </div>
          <button
            type="button"
            className="btn sm"
            onClick={() => setAmountDue(variableEstimate.estimatedAmount.toFixed(2))}
          >
            Apply
          </button>
        </div>
      )}

      {/* Main Editable Form */}
      <form onSubmit={handleSave} className="stack-sm">
        <div>
          <label className="field-label">Name (Nickname only — no account/card #)</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} required />
        </div>

        <div className="grid-2">
          <div>
            <label className="field-label">Amount Due ($)</label>
            <input
              className="input tabular"
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              value={amountDue}
              onChange={(e) => setAmountDue(e.target.value)}
            />
          </div>
          <div>
            <label className="field-label">Due Day (1–31)</label>
            <input
              className="input tabular"
              type="number"
              inputMode="numeric"
              min="1"
              max="31"
              value={dueDay}
              onChange={(e) => setDueDay(e.target.value)}
            />
          </div>
        </div>

        <div className="grid-2">
          <div>
            <label className="field-label">Section</label>
            <select className="select" value={group} onChange={(e) => setGroup(e.target.value as BillGroup)}>
              {(Object.keys(BILL_GROUP_LABELS) as BillGroup[]).map((g) => (
                <option key={g} value={g}>
                  {BILL_GROUP_LABELS[g]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="field-label">Category</label>
            <select
              className="select"
              value={category}
              onChange={(e) => setCategory(e.target.value as BillCategory)}
            >
              {(Object.keys(BILL_CATEGORY_LABELS) as BillCategory[]).map((c) => (
                <option key={c} value={c}>
                  {BILL_CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid-2">
          <div>
            <label className="field-label">Billing Frequency</label>
            <select
              className="select"
              value={frequency}
              onChange={(e) => setFrequency(e.target.value as BillFrequency)}
            >
              {(Object.keys(FREQUENCY_LABELS) as BillFrequency[]).map((f) => (
                <option key={f} value={f}>
                  {FREQUENCY_LABELS[f]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="field-label">Payday Assignment</label>
            <select
              className="select"
              value={paydayOverrideId}
              onChange={(e) => setPaydayOverrideId(e.target.value)}
            >
              <option value="">
                Auto (Nearest{assignment?.payday && !assignment.isOverride ? `: ${ordinalDay(assignment.payday.day)}` : ''})
              </option>
              {paydays.map((p) => (
                <option key={p.id} value={p.id}>
                  {ordinalDay(p.day)} — {p.sourceName} ({formatCurrency(p.amount)})
                </option>
              ))}
            </select>
          </div>
        </div>

        {monthlySetAside > 0 && (
          <div
            className="card"
            style={{ padding: 11, background: 'rgba(129, 140, 248, 0.1)', borderColor: 'rgba(129, 140, 248, 0.3)' }}
          >
            <div className="row-between" style={{ marginBottom: 6 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent-indigo)' }}>
                Sinking Fund Set-Aside
              </span>
              <span className="pill indigo tabular">{formatCurrency(monthlySetAside)} / mo</span>
            </div>
            <label className="field-label">Saved So Far ($)</label>
            <input
              className="input tabular"
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              value={setAsideSaved}
              onChange={(e) => setSetAsideSaved(e.target.value)}
            />
          </div>
        )}

        {group === 'loans' && (
          <div className="card" style={{ padding: 11, background: 'var(--bg-input)' }}>
            <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8 }}>
              Loan Payoff Fields <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>(leave blank if unknown)</span>
            </div>
            <div className="grid-2">
              <div>
                <label className="field-label">Balance ($)</label>
                <input
                  className="input tabular"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  placeholder="Blank"
                  value={balance}
                  onChange={(e) => setBalance(e.target.value)}
                />
              </div>
              <div>
                <label className="field-label">APR (%)</label>
                <input
                  className="input tabular"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  placeholder="Blank"
                  value={apr}
                  onChange={(e) => setApr(e.target.value)}
                />
              </div>
            </div>
            <div style={{ marginTop: 8 }}>
              <label className="field-label">Minimum Monthly Payment ($)</label>
              <input
                className="input tabular"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                placeholder="Blank"
                value={minimumPayment}
                onChange={(e) => setMinimumPayment(e.target.value)}
              />
            </div>
          </div>
        )}

        {group === 'credit_cards' && (
          <div>
            <label className="field-label">
              <CreditCard size={11} style={{ verticalAlign: -1 }} /> Optional Credit Limit ($) — Never Card #
            </label>
            <input
              className="input tabular"
              type="number"
              inputMode="decimal"
              step="1"
              min="0"
              placeholder="Blank"
              value={creditLimit}
              onChange={(e) => setCreditLimit(e.target.value)}
            />
          </div>
        )}

        <div className="row" style={{ gap: 16, padding: '4px 0' }}>
          <label className="row" style={{ fontSize: 13, cursor: 'pointer' }}>
            <input type="checkbox" checked={autopay} onChange={(e) => setAutopay(e.target.checked)} />
            Autopay enabled
          </label>
          <label className="row" style={{ fontSize: 13, cursor: 'pointer' }}>
            <input type="checkbox" checked={isVariable} onChange={(e) => setIsVariable(e.target.checked)} />
            Variable amount
          </label>
        </div>

        <div>
          <label className="field-label">Notes</label>
          <textarea
            className="textarea"
            style={{ minHeight: 64 }}
            placeholder="Optional reminder notes (never paste account/card numbers or credentials)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        {error && (
          <div
            className="row"
            style={{
              padding: '8px 10px',
              borderRadius: 10,
              background: 'rgba(251, 113, 133, 0.14)',
              color: 'var(--accent-rose)',
              fontSize: 12,
              fontWeight: 600,
            }}
          >
            <ShieldAlert size={15} />
            <span>{error}</span>
          </div>
        )}

        <div className="row-between" style={{ marginTop: 4 }}>
          {!confirmDelete ? (
            <button type="button" className="btn danger sm" onClick={() => setConfirmDelete(true)}>
              <Trash2 size={13} /> Delete
            </button>
          ) : (
            <div className="row">
              <button
                type="button"
                className="btn danger sm"
                onClick={() => {
                  deleteBill(bill.id);
                  onClose?.();
                }}
              >
                Confirm Delete
              </button>
              <button type="button" className="btn sm" onClick={() => setConfirmDelete(false)}>
                Cancel
              </button>
            </div>
          )}
          <button type="submit" className="btn primary">
            Save Changes
          </button>
        </div>
      </form>

      {/* Record Partial Payment */}
      {!bill.paid && (
        <form onSubmit={handleAddPartial} className="card" style={{ padding: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }} className="row">
            <DollarSign size={14} color="var(--accent-emerald)" /> Record Partial Payment
          </div>
          <div className="grid-2">
            <input
              className="input tabular"
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0.01"
              placeholder="Amount ($)"
              value={partialAmt}
              onChange={(e) => setPartialAmt(e.target.value)}
            />
            <input
              className="input"
              placeholder="Note (optional)"
              value={partialNote}
              onChange={(e) => setPartialNote(e.target.value)}
            />
          </div>
          <button type="submit" className="btn sm emerald" style={{ marginTop: 8, width: '100%' }}>
            <Plus size={14} /> Log Partial Payment
          </button>
        </form>
      )}

      {/* Payment Log for this Bill */}
      <div className="card" style={{ padding: 12 }}>
        <div className="row-between" style={{ marginBottom: 8 }}>
          <div className="row" style={{ fontSize: 13, fontWeight: 700 }}>
            <Clock size={14} color="var(--accent-cyan)" /> Payment Log
          </div>
          <span className="pill">{billLogs.length}</span>
        </div>
        {billLogs.length === 0 ? (
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>No payments logged yet for this item.</div>
        ) : (
          <div className="stack-sm">
            {billLogs.map((log) => (
              <div
                key={log.id}
                className="row-between"
                style={{
                  fontSize: 12,
                  paddingBottom: 6,
                  borderBottom: '1px solid var(--border-subtle)',
                }}
              >
                <div>
                  <div style={{ fontWeight: 650 }}>
                    {log.type === 'full' ? 'Paid in full' : log.type === 'partial' ? 'Partial payment' : 'Reverted'}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    <Calendar size={10} style={{ verticalAlign: -1 }} />{' '}
                    {new Date(log.paidAt).toLocaleDateString()} {log.note ? `· ${log.note}` : ''}
                  </div>
                </div>
                <strong className="tabular">{formatCurrency(log.amount)}</strong>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  if (isSheet) {
    return (
      <div className="sheet-backdrop" onClick={onClose}>
        <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
          {content}
        </div>
      </div>
    );
  }

  return content;
};
