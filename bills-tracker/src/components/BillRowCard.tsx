import React, { useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  Repeat,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { useLedger } from '../context/LedgerContext';
import {
  BILL_CATEGORY_LABELS,
  BILL_GROUP_LABELS,
  FREQUENCY_LABELS,
  type BillItem,
  type BillPaydayAssignment,
} from '../types/ledger';
import { formatCurrency, formatPercent, ordinalDay } from '../utils/format';
import { getMonthlySetAside } from '../utils/ledgerEngine';
import { PaidSwitch } from './PaidSwitch';
import { QuickEditModal } from './QuickEditModal';

interface BillRowCardProps {
  bill: BillItem;
  assignment?: BillPaydayAssignment;
  showGroupBadge?: boolean;
  selected?: boolean;
  onSelect?: () => void;
}

export const BillRowCard: React.FC<BillRowCardProps> = ({
  bill,
  assignment,
  showGroupBadge = false,
  selected = false,
  onSelect,
}) => {
  const { toggleBillPaid } = useLedger();
  const [quickEditFocus, setQuickEditFocus] = useState<'amount' | 'dueDay' | null>(null);

  const hasPartial = !bill.paid && bill.paidAmount > 0 && bill.amountDue > 0;
  const remaining = Math.max(0, bill.amountDue - bill.paidAmount);
  const partialPct = bill.amountDue > 0 ? Math.min(100, (bill.paidAmount / bill.amountDue) * 100) : 0;
  const monthlySetAside = getMonthlySetAside(bill);

  const deltaFromPrev =
    bill.previousAmount !== null && bill.previousAmount > 0
      ? Math.round((bill.amountDue - bill.previousAmount) * 100) / 100
      : 0;

  return (
    <>
      <div
        className={`bill-card ${bill.paid ? 'paid' : ''} ${selected ? 'selected' : ''}`}
        onClick={onSelect}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelect?.();
          }
        }}
      >
        <div className="bill-card-top">
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="bill-name">
              <span className="bill-name-text">{bill.name}</span>
              {bill.paid && (
                <span className="paid-stamp">
                  <Check size={10} strokeWidth={3} /> PAID
                </span>
              )}
            </div>
            <div className="row" style={{ flexWrap: 'wrap', marginTop: 4, gap: 5 }}>
              {showGroupBadge && <span className="pill indigo">{BILL_GROUP_LABELS[bill.group]}</span>}
              <span className="pill">{BILL_CATEGORY_LABELS[bill.category]}</span>
              {bill.autopay && (
                <span className="pill cyan">
                  <Repeat size={10} /> Autopay
                </span>
              )}
              {bill.isVariable && (
                <span className="pill">
                  <Sparkles size={10} /> Variable
                </span>
              )}
              {monthlySetAside > 0 && (
                <span className="pill indigo">
                  {FREQUENCY_LABELS[bill.frequency]} · {formatCurrency(monthlySetAside)}/mo
                </span>
              )}
              {assignment?.isLate && (
                <span className="pill rose">
                  <AlertTriangle size={10} /> Payday {assignment.daysLate}d late
                </span>
              )}
              {Math.abs(deltaFromPrev) >= 5 && (
                <span className={`pill ${deltaFromPrev > 0 ? 'amber' : 'emerald'}`}>
                  <TrendingUp size={10} /> {deltaFromPrev > 0 ? '+' : ''}
                  {formatCurrency(deltaFromPrev)} vs last mo
                </span>
              )}
            </div>
          </div>

          <PaidSwitch
            checked={bill.paid}
            onChange={(next) => toggleBillPaid(bill.id, next, true)}
            label={`Mark ${bill.name} as ${bill.paid ? 'unpaid' : 'paid'}`}
          />
        </div>

        {/* Direct tap-to-edit row for Due Date & Amount Due */}
        <div className="row-between" style={{ flexWrap: 'wrap', gap: 6 }}>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="tap-chip tabular"
              onClick={(e) => {
                e.stopPropagation();
                setQuickEditFocus('dueDay');
              }}
              title="Tap to edit due date"
            >
              <Calendar size={12} color="var(--accent-cyan)" />
              Due {ordinalDay(bill.dueDay)}
            </button>

            <button
              type="button"
              className="tap-chip tabular"
              onClick={(e) => {
                e.stopPropagation();
                setQuickEditFocus('amount');
              }}
              title="Tap to edit amount due"
            >
              {formatCurrency(bill.amountDue)}
            </button>

            {bill.group === 'loans' && (
              <>
                <span className="pill tabular">
                  Bal: {bill.balance != null ? formatCurrency(bill.balance) : '—'}
                </span>
                <span className="pill tabular">
                  APR: {bill.apr != null ? formatPercent(bill.apr, 2) : '—'}
                </span>
              </>
            )}
          </div>

          {assignment?.payday && (
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }} className="tabular">
              Payday: {ordinalDay(assignment.payday.day)}
              {assignment.isOverride ? ' (manual)' : ''}
            </span>
          )}
        </div>

        {hasPartial && (
          <div style={{ marginTop: 2 }}>
            <div className="row-between" style={{ fontSize: 11, color: 'var(--accent-amber)', marginBottom: 4 }}>
              <span>Partial paid: {formatCurrency(bill.paidAmount)}</span>
              <span className="tabular">{formatCurrency(remaining)} left</span>
            </div>
            <div className="progress-track" style={{ height: 6 }}>
              <div className="progress-fill" style={{ width: `${partialPct}%` }} />
            </div>
          </div>
        )}
      </div>

      {quickEditFocus && (
        <QuickEditModal
          bill={bill}
          focusField={quickEditFocus}
          onClose={() => setQuickEditFocus(null)}
        />
      )}
    </>
  );
};
