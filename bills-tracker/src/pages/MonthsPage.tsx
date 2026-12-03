import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Lock,
  RefreshCw,
} from 'lucide-react';
import { useLedger } from '../context/LedgerContext';
import { BILL_CATEGORY_LABELS, BILL_GROUP_LABELS, type ArchivedMonth } from '../types/ledger';
import { formatCurrency, formatCurrencyWhole, formatMonthLabel, nextMonthKey, ordinalDay } from '../utils/format';

export const MonthsPage: React.FC = () => {
  const { state, performMonthRollover } = useLedger();
  const [confirmRollover, setConfirmRollover] = useState(false);

  const sortedArchives = useMemo(
    () => state.archivedMonths.slice().sort((a, b) => b.monthKey.localeCompare(a.monthKey)),
    [state.archivedMonths]
  );

  const [selectedMonthKey, setSelectedMonthKey] = useState<string | null>(
    sortedArchives[0]?.monthKey ?? null
  );

  const inspected: ArchivedMonth | null = useMemo(() => {
    if (sortedArchives.length === 0) return null;
    return sortedArchives.find((m) => m.monthKey === selectedMonthKey) ?? sortedArchives[0];
  }, [sortedArchives, selectedMonthKey]);

  const paidCount = state.bills.filter((b) => b.paid).length;
  const unpaidCount = state.bills.length - paidCount;

  return (
    <div className="stack">
      {/* Month-End Rollover Card */}
      <div className="card card-hero">
        <div className="row-between" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <div className="section-title">
              <RefreshCw size={16} color="var(--accent-cyan)" />
              Month-End Rollover
            </div>
            <div className="section-sub">
              Active month: <strong>{formatMonthLabel(state.activeMonth)}</strong> ({paidCount}/{state.bills.length} paid)
            </div>
          </div>

          {!confirmRollover ? (
            <button
              type="button"
              className="btn primary"
              onClick={() => setConfirmRollover(true)}
            >
              Archive &amp; Start {formatMonthLabel(nextMonthKey(state.activeMonth), true)}{' '}
              <ArrowRight size={14} />
            </button>
          ) : (
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn emerald"
                onClick={() => {
                  const archivedKey = state.activeMonth;
                  performMonthRollover();
                  setSelectedMonthKey(archivedKey);
                  setConfirmRollover(false);
                }}
              >
                Confirm Rollover
              </button>
              <button type="button" className="btn" onClick={() => setConfirmRollover(false)}>
                Cancel
              </button>
            </div>
          )}
        </div>

        <div
          style={{
            marginTop: 10,
            padding: '10px 12px',
            borderRadius: 12,
            background: 'var(--bg-input)',
            fontSize: 12,
            color: 'var(--text-secondary)',
          }}
        >
          Rolling over freezes <strong>{formatMonthLabel(state.activeMonth)}</strong> as read-only in your archive
          (feeding Trends charts automatically) and starts{' '}
          <strong>{formatMonthLabel(nextMonthKey(state.activeMonth))}</strong> fresh: all bills, amounts, and due
          dates carry forward, non-monthly set-asides increment, and every paid switch resets to unpaid.
          {unpaidCount > 0 && (
            <span style={{ color: 'var(--accent-amber)', display: 'block', marginTop: 4 }}>
              Note: {unpaidCount} bill{unpaidCount === 1 ? '' : 's'} currently marked unpaid in{' '}
              {formatMonthLabel(state.activeMonth)}.
            </span>
          )}
        </div>
      </div>

      {/* Archived Months Selector */}
      <div className="card">
        <div className="section-header">
          <div className="section-title">
            <Archive size={16} color="var(--accent-indigo)" />
            Archived Months (Read-Only)
          </div>
          <span className="pill indigo">{sortedArchives.length} archived</span>
        </div>

        {sortedArchives.length === 0 ? (
          <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
            No archived months yet. Roll over your first month above to build historical records and Trends charts.
          </div>
        ) : (
          <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
            {sortedArchives.map((m) => {
              const isSelected = inspected?.monthKey === m.monthKey;
              return (
                <button
                  key={m.monthKey}
                  type="button"
                  className={`btn sm ${isSelected ? 'primary' : ''}`}
                  onClick={() => setSelectedMonthKey(m.monthKey)}
                >
                  <Calendar size={12} /> {formatMonthLabel(m.monthKey, true)} (
                  {formatCurrencyWhole(m.summary.totalBills)})
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Read-Only Archived Month Inspector */}
      {inspected && (
        <div className="card">
          <div className="section-header" style={{ flexWrap: 'wrap' }}>
            <div>
              <div className="section-title">
                <Lock size={15} color="var(--accent-emerald)" />
                {formatMonthLabel(inspected.monthKey)} Snapshot
              </div>
              <div className="section-sub">
                Archived read-only on {new Date(inspected.archivedAt).toLocaleDateString()}
              </div>
            </div>
            <span className="pill emerald">Read-Only Archive</span>
          </div>

          <div className="kpi-grid cols-4" style={{ marginBottom: 14 }}>
            <div className="kpi-card">
              <div className="kpi-label">Income</div>
              <div className="kpi-value tabular" style={{ fontSize: 18, color: 'var(--accent-emerald)' }}>
                {formatCurrency(inspected.summary.totalIncome)}
              </div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Total Bills</div>
              <div className="kpi-value tabular" style={{ fontSize: 18 }}>
                {formatCurrency(inspected.summary.totalBills)}
              </div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Paid</div>
              <div className="kpi-value tabular" style={{ fontSize: 18, color: 'var(--accent-cyan)' }}>
                {formatCurrency(inspected.summary.totalPaid)}
              </div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Leftover</div>
              <div className="kpi-value tabular" style={{ fontSize: 18, color: 'var(--accent-indigo)' }}>
                {formatCurrency(inspected.summary.leftover)}
              </div>
            </div>
          </div>

          <div className="row" style={{ flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
            <span className="pill cyan tabular">
              Douglasville: {formatCurrency(inspected.summary.douglasvilleTotal)}
            </span>
            <span className="pill indigo tabular">
              Valencia: {formatCurrency(inspected.summary.valenciaTotal)}
            </span>
            <span className="pill tabular">Loans: {formatCurrency(inspected.summary.totalLoans)}</span>
            <span className="pill tabular">
              Credit Cards: {formatCurrency(inspected.summary.creditCardsTotal)}
            </span>
            <span className="pill tabular">Other: {formatCurrency(inspected.summary.otherTotal)}</span>
          </div>

          <div className="stack-sm">
            {inspected.bills
              .slice()
              .sort((a, b) => a.dueDay - b.dueDay)
              .map((bill) => (
                <div
                  key={bill.id}
                  className="row-between"
                  style={{
                    padding: '9px 11px',
                    borderRadius: 12,
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <div>
                    <div className="row" style={{ gap: 6 }}>
                      {bill.paid && <CheckCircle2 size={13} color="var(--accent-emerald)" />}
                      <strong style={{ fontSize: 13 }}>{bill.name}</strong>
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                      {BILL_GROUP_LABELS[bill.group]} · {BILL_CATEGORY_LABELS[bill.category]} · Due{' '}
                      {ordinalDay(bill.dueDay)}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <strong className="tabular" style={{ fontSize: 13 }}>
                      {formatCurrency(bill.amountDue)}
                    </strong>
                    <div style={{ fontSize: 11, color: bill.paid ? 'var(--accent-emerald)' : 'var(--accent-amber)' }}>
                      {bill.paid ? 'Paid' : `Unpaid (${formatCurrency(bill.paidAmount)} paid)`}
                    </div>
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  );
};
