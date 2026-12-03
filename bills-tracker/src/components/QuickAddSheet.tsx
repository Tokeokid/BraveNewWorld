import React, { useState } from 'react';
import { Plus, ShieldAlert, X } from 'lucide-react';
import { useLedger } from '../context/LedgerContext';
import {
  BILL_CATEGORY_LABELS,
  BILL_GROUP_LABELS,
  FREQUENCY_LABELS,
  type BillCategory,
  type BillFrequency,
  type BillGroup,
  type PayScheduleType,
} from '../types/ledger';

type QuickAddMode = 'bill' | 'income' | 'goal';

export const QuickAddSheet: React.FC = () => {
  const {
    activePage,
    quickAddOpen,
    setQuickAddOpen,
    addBill,
    addIncomeSource,
    addSavingsGoal,
  } = useLedger();

  const defaultGroup: BillGroup =
    activePage === 'douglasville' ||
    activePage === 'valencia' ||
    activePage === 'other' ||
    activePage === 'credit_cards' ||
    activePage === 'loans'
      ? activePage
      : 'douglasville';

  const [mode, setMode] = useState<QuickAddMode>(activePage === 'paydays' ? 'income' : 'bill');
  const [error, setError] = useState<string | null>(null);

  // Bill fields
  const [name, setName] = useState('');
  const [group, setGroup] = useState<BillGroup>(defaultGroup);
  const [category, setCategory] = useState<BillCategory>(
    defaultGroup === 'loans' ? 'loan' : defaultGroup === 'credit_cards' ? 'credit_card' : 'electricity'
  );
  const [amountDue, setAmountDue] = useState('');
  const [dueDay, setDueDay] = useState('1');
  const [autopay, setAutopay] = useState(false);
  const [frequency, setFrequency] = useState<BillFrequency>('monthly');
  const [isVariable, setIsVariable] = useState(false);
  const [balance, setBalance] = useState('');
  const [apr, setApr] = useState('');
  const [minimumPayment, setMinimumPayment] = useState('');
  const [notes, setNotes] = useState('');

  // Income fields
  const [incName, setIncName] = useState('');
  const [incAmount, setIncAmount] = useState('');
  const [incSchedule, setIncSchedule] = useState<PayScheduleType>('semimonthly');
  const [incDays, setIncDays] = useState('3, 18');
  const [incAnchor, setIncAnchor] = useState('');

  // Goal fields
  const [goalName, setGoalName] = useState('');
  const [goalTarget, setGoalTarget] = useState('');
  const [goalCurrent, setGoalCurrent] = useState('0');
  const [goalMonthly, setGoalMonthly] = useState('');

  if (!quickAddOpen) return null;

  const parseOptNum = (raw: string): number | null => {
    const t = raw.trim();
    if (!t) return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  };

  const resetAndClose = () => {
    setError(null);
    setName('');
    setAmountDue('');
    setBalance('');
    setApr('');
    setMinimumPayment('');
    setNotes('');
    setIncName('');
    setIncAmount('');
    setGoalName('');
    setGoalTarget('');
    setGoalMonthly('');
    setQuickAddOpen(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === 'bill') {
      if (!name.trim()) {
        setError('Enter a bill or loan name.');
        return;
      }
      const res = addBill({
        name: name.trim(),
        group,
        category,
        dueDay: Math.max(1, Math.min(31, Math.round(Number(dueDay) || 1))),
        amountDue: Math.max(0, Number(amountDue) || 0),
        autopay,
        frequency,
        setAsideSaved: 0,
        isVariable,
        paydayOverrideId: null,
        notes: notes.trim(),
        balance: group === 'loans' ? parseOptNum(balance) : null,
        apr: group === 'loans' ? parseOptNum(apr) : null,
        minimumPayment: group === 'loans' ? parseOptNum(minimumPayment) : null,
      });
      if (!res.ok) {
        setError(res.error ?? 'Blocked sensitive data.');
        return;
      }
      resetAndClose();
      return;
    }

    if (mode === 'income') {
      if (!incName.trim() || !(Number(incAmount) > 0)) {
        setError('Enter an income name and positive paycheck amount.');
        return;
      }
      const payDays = incDays
        .split(',')
        .map((s) => Math.round(Number(s.trim())))
        .filter((n) => Number.isFinite(n) && n >= 1 && n <= 31);

      const res = addIncomeSource({
        name: incName.trim(),
        amount: Math.round(Number(incAmount) * 100) / 100,
        schedule: incSchedule,
        payDays: payDays.length > 0 ? payDays : [1],
        anchorDate: incAnchor.trim() || null,
        active: true,
        notes: '',
      });
      if (!res.ok) {
        setError(res.error ?? 'Blocked sensitive data.');
        return;
      }
      resetAndClose();
      return;
    }

    if (!goalName.trim() || !(Number(goalTarget) > 0)) {
      setError('Enter a goal name and positive target amount.');
      return;
    }
    const res = addSavingsGoal({
      name: goalName.trim(),
      targetAmount: Number(goalTarget),
      currentAmount: Math.max(0, Number(goalCurrent) || 0),
      monthlyContribution: Math.max(0, Number(goalMonthly) || 0),
      targetDate: null,
      accent: 'cyan',
    });
    if (!res.ok) {
      setError(res.error ?? 'Blocked sensitive data.');
      return;
    }
    resetAndClose();
  };

  return (
    <div className="sheet-backdrop" onClick={resetAndClose}>
      <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
        <div className="row-between" style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 17, fontWeight: 800 }}>Quick Add</div>
          <button type="button" className="icon-btn" onClick={resetAndClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="segmented" style={{ width: '100%', marginBottom: 14 }}>
          <button
            type="button"
            style={{ flex: 1 }}
            className={mode === 'bill' ? 'active' : ''}
            onClick={() => setMode('bill')}
          >
            Bill / Loan / Card
          </button>
          <button
            type="button"
            style={{ flex: 1 }}
            className={mode === 'income' ? 'active' : ''}
            onClick={() => setMode('income')}
          >
            Income
          </button>
          <button
            type="button"
            style={{ flex: 1 }}
            className={mode === 'goal' ? 'active' : ''}
            onClick={() => setMode('goal')}
          >
            Goal
          </button>
        </div>

        <form onSubmit={handleSubmit} className="stack-sm">
          {mode === 'bill' && (
            <>
              <div>
                <label className="field-label">Name</label>
                <input
                  className="input"
                  placeholder="e.g. Georgia Power, Valencia Rent, Auto Loan"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoFocus
                />
              </div>

              <div className="grid-2">
                <div>
                  <label className="field-label">Section</label>
                  <select
                    className="select"
                    value={group}
                    onChange={(e) => {
                      const nextG = e.target.value as BillGroup;
                      setGroup(nextG);
                      if (nextG === 'loans') setCategory('loan');
                      if (nextG === 'credit_cards') setCategory('credit_card');
                    }}
                  >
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
                  <label className="field-label">Amount Due ($)</label>
                  <input
                    className="input tabular"
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    placeholder="0.00"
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

              <div>
                <label className="field-label">Frequency</label>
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

              {group === 'loans' && (
                <div className="card" style={{ padding: 11, background: 'var(--bg-input)' }}>
                  <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
                    Loan Details (leave any unknown fields blank)
                  </div>
                  <div className="grid-2">
                    <div>
                      <label className="field-label">Balance ($)</label>
                      <input
                        className="input tabular"
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        placeholder="Leave blank"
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
                        placeholder="Leave blank"
                        value={apr}
                        onChange={(e) => setApr(e.target.value)}
                      />
                    </div>
                  </div>
                  <div style={{ marginTop: 8 }}>
                    <label className="field-label">Minimum Payment ($)</label>
                    <input
                      className="input tabular"
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      placeholder="Leave blank"
                      value={minimumPayment}
                      onChange={(e) => setMinimumPayment(e.target.value)}
                    />
                  </div>
                </div>
              )}

              <div className="row" style={{ gap: 16 }}>
                <label className="row" style={{ fontSize: 13 }}>
                  <input type="checkbox" checked={autopay} onChange={(e) => setAutopay(e.target.checked)} />
                  Autopay
                </label>
                <label className="row" style={{ fontSize: 13 }}>
                  <input type="checkbox" checked={isVariable} onChange={(e) => setIsVariable(e.target.checked)} />
                  Variable utility
                </label>
              </div>

              <div>
                <label className="field-label">Notes (never account/card numbers)</label>
                <input
                  className="input"
                  placeholder="Optional note"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
            </>
          )}

          {mode === 'income' && (
            <>
              <div>
                <label className="field-label">Income Source Name</label>
                <input
                  className="input"
                  placeholder="e.g. Primary Salary, Rental Income"
                  value={incName}
                  onChange={(e) => setIncName(e.target.value)}
                  autoFocus
                />
              </div>
              <div className="grid-2">
                <div>
                  <label className="field-label">Amount per Paycheck ($)</label>
                  <input
                    className="input tabular"
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    placeholder="0.00"
                    value={incAmount}
                    onChange={(e) => setIncAmount(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label">Schedule</label>
                  <select
                    className="select"
                    value={incSchedule}
                    onChange={(e) => setIncSchedule(e.target.value as PayScheduleType)}
                  >
                    <option value="semimonthly">Semi-Monthly (2x/mo)</option>
                    <option value="monthly">Monthly (1x/mo)</option>
                    <option value="biweekly">Biweekly (Every 14d)</option>
                    <option value="weekly">Weekly (Every 7d)</option>
                    <option value="custom">Custom Days</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="field-label">Pay Days of Month (comma-separated, e.g. 3, 18)</label>
                <input
                  className="input tabular"
                  value={incDays}
                  onChange={(e) => setIncDays(e.target.value)}
                />
              </div>
              {(incSchedule === 'biweekly' || incSchedule === 'weekly') && (
                <div>
                  <label className="field-label">Anchor Pay Date (optional YYYY-MM-DD)</label>
                  <input
                    className="input"
                    type="date"
                    value={incAnchor}
                    onChange={(e) => setIncAnchor(e.target.value)}
                  />
                </div>
              )}
            </>
          )}

          {mode === 'goal' && (
            <>
              <div>
                <label className="field-label">Savings Goal Name</label>
                <input
                  className="input"
                  placeholder="e.g. Emergency Reserve, Property Fund"
                  value={goalName}
                  onChange={(e) => setGoalName(e.target.value)}
                  autoFocus
                />
              </div>
              <div className="grid-2">
                <div>
                  <label className="field-label">Target Amount ($)</label>
                  <input
                    className="input tabular"
                    type="number"
                    inputMode="decimal"
                    value={goalTarget}
                    onChange={(e) => setGoalTarget(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label">Current Saved ($)</label>
                  <input
                    className="input tabular"
                    type="number"
                    inputMode="decimal"
                    value={goalCurrent}
                    onChange={(e) => setGoalCurrent(e.target.value)}
                  />
                </div>
              </div>
              <div>
                <label className="field-label">Monthly Contribution ($)</label>
                <input
                  className="input tabular"
                  type="number"
                  inputMode="decimal"
                  value={goalMonthly}
                  onChange={(e) => setGoalMonthly(e.target.value)}
                />
              </div>
            </>
          )}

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

          <button type="submit" className="btn primary" style={{ marginTop: 6, width: '100%' }}>
            <Plus size={16} /> Add to Ledger
          </button>
        </form>
      </div>
    </div>
  );
};
