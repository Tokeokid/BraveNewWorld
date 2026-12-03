import React, { useEffect, useState } from 'react';
import { Calendar, DollarSign, Sparkles, X } from 'lucide-react';
import { useLedger } from '../context/LedgerContext';
import type { BillItem } from '../types/ledger';
import { formatCurrency, ordinalDay } from '../utils/format';
import { computeVariableEstimate } from '../utils/ledgerEngine';

interface QuickEditModalProps {
  bill: BillItem;
  focusField?: 'amount' | 'dueDay';
  onClose: () => void;
}

export const QuickEditModal: React.FC<QuickEditModalProps> = ({ bill, focusField = 'amount', onClose }) => {
  const { state, updateBill, pushToast } = useLedger();
  const [amount, setAmount] = useState(String(bill.amountDue));
  const [dueDay, setDueDay] = useState(String(bill.dueDay));
  const [error, setError] = useState<string | null>(null);

  const estimate = bill.isVariable ? computeVariableEstimate(bill, state.archivedMonths) : null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmount = Number(amount);
    const parsedDay = Math.round(Number(dueDay));

    if (!Number.isFinite(parsedAmount) || parsedAmount < 0) {
      setError('Enter a valid non-negative amount.');
      return;
    }
    if (!Number.isFinite(parsedDay) || parsedDay < 1 || parsedDay > 31) {
      setError('Due day must be between 1 and 31.');
      return;
    }

    const res = updateBill(bill.id, {
      amountDue: Math.round(parsedAmount * 100) / 100,
      dueDay: parsedDay,
    });
    if (!res.ok) {
      setError(res.error ?? 'Could not save changes.');
      return;
    }
    pushToast(`Updated ${bill.name} — ${formatCurrency(parsedAmount)} due ${ordinalDay(parsedDay)}`, 'success');
    onClose();
  };

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet-panel" style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()}>
        <div className="row-between" style={{ marginBottom: 14 }}>
          <div>
            <div style={{ fontWeight: 750, fontSize: 16 }}>{bill.name}</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              Tap edit — carries forward as next month&apos;s default
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSave} className="stack">
          <div className="grid-2">
            <div>
              <label className="field-label" htmlFor="qe-amount">
                <DollarSign size={11} style={{ verticalAlign: -1 }} /> Amount Due
              </label>
              <input
                id="qe-amount"
                className="input tabular"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                autoFocus={focusField === 'amount'}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>

            <div>
              <label className="field-label" htmlFor="qe-due">
                <Calendar size={11} style={{ verticalAlign: -1 }} /> Due Day (1–31)
              </label>
              <input
                id="qe-due"
                className="input tabular"
                type="number"
                inputMode="numeric"
                min="1"
                max="31"
                autoFocus={focusField === 'dueDay'}
                value={dueDay}
                onChange={(e) => setDueDay(e.target.value)}
              />
            </div>
          </div>

          {estimate && (
            <div
              className="row-between"
              style={{
                padding: '9px 11px',
                borderRadius: 12,
                background: 'rgba(34, 211, 238, 0.1)',
                border: '1px solid rgba(34, 211, 238, 0.28)',
                fontSize: 12,
              }}
            >
              <div className="row" style={{ gap: 6 }}>
                <Sparkles size={14} color="var(--accent-cyan)" />
                <span>
                  Variable avg ({estimate.sampleMonths} mo):{' '}
                  <strong className="tabular">{formatCurrency(estimate.estimatedAmount)}</strong>
                </span>
              </div>
              <button
                type="button"
                className="btn sm"
                onClick={() => setAmount(estimate.estimatedAmount.toFixed(2))}
              >
                Use Est.
              </button>
            </div>
          )}

          {error && (
            <div style={{ color: 'var(--accent-rose)', fontSize: 12, fontWeight: 600 }}>{error}</div>
          )}

          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 4 }}>
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn primary">
              Save Changes
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
