import React, { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { useLedger } from '../context/LedgerContext';
import { BILL_CATEGORY_LABELS, BILL_GROUP_LABELS, type NavPage } from '../types/ledger';
import { formatCurrency, ordinalDay } from '../utils/format';
import { assignBillsToPaydays, generatePaydaysForMonth } from '../utils/paydayEngine';

type SearchFilter = 'all' | 'unpaid' | 'autopay' | 'variable' | 'late' | 'nonmonthly';

export const GlobalSearchModal: React.FC = () => {
  const {
    state,
    searchOpen,
    setSearchOpen,
    setActivePage,
    setSelectedBillId,
  } = useLedger();

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<SearchFilter>('all');

  const paydays = useMemo(
    () => generatePaydaysForMonth(state.incomeSources, state.activeMonth),
    [state.incomeSources, state.activeMonth]
  );

  const assignmentMap = useMemo(() => {
    const list = assignBillsToPaydays(state.bills, paydays, state.activeMonth);
    return new Map(list.map((a) => [a.bill.id, a]));
  }, [state.bills, paydays, state.activeMonth]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.bills.filter((b) => {
      if (filter === 'unpaid' && b.paid) return false;
      if (filter === 'autopay' && !b.autopay) return false;
      if (filter === 'variable' && !b.isVariable) return false;
      if (filter === 'nonmonthly' && b.frequency === 'monthly') return false;
      if (filter === 'late' && !assignmentMap.get(b.id)?.isLate) return false;

      if (!q) return true;
      return (
        b.name.toLowerCase().includes(q) ||
        BILL_GROUP_LABELS[b.group].toLowerCase().includes(q) ||
        BILL_CATEGORY_LABELS[b.category].toLowerCase().includes(q) ||
        b.notes.toLowerCase().includes(q)
      );
    });
  }, [state.bills, query, filter, assignmentMap]);

  if (!searchOpen) return null;

  return (
    <div className="sheet-backdrop" onClick={() => setSearchOpen(false)}>
      <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ marginBottom: 12 }}>
          <div style={{ position: 'relative', flex: 1 }}>
            <Search
              size={15}
              style={{
                position: 'absolute',
                left: 11,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--text-muted)',
              }}
            />
            <input
              className="input"
              style={{ paddingLeft: 34 }}
              placeholder="Search bills, properties, loans, categories, notes..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoFocus
            />
          </div>
          <button type="button" className="icon-btn" onClick={() => setSearchOpen(false)} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="row" style={{ flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
          {(
            [
              ['all', 'All'],
              ['unpaid', 'Unpaid'],
              ['late', 'Late Payday'],
              ['autopay', 'Autopay'],
              ['variable', 'Variable'],
              ['nonmonthly', 'Set-Asides'],
            ] as Array<[SearchFilter, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`pill ${filter === key ? 'cyan' : ''}`}
              style={{ cursor: 'pointer' }}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="stack-sm" style={{ maxHeight: '52dvh', overflowY: 'auto' }}>
          {results.length === 0 ? (
            <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
              No matching bills or loans found.
            </div>
          ) : (
            results.map((bill) => {
              const asn = assignmentMap.get(bill.id);
              return (
                <button
                  key={bill.id}
                  type="button"
                  className="bill-card"
                  style={{ textAlign: 'left', width: '100%' }}
                  onClick={() => {
                    setActivePage(bill.group as NavPage);
                    setSelectedBillId(bill.id);
                    setSearchOpen(false);
                  }}
                >
                  <div className="row-between">
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 14 }}>{bill.name}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                        {BILL_GROUP_LABELS[bill.group]} · {BILL_CATEGORY_LABELS[bill.category]} · Due{' '}
                        {ordinalDay(bill.dueDay)}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div className="tabular" style={{ fontWeight: 800, fontSize: 14 }}>
                        {formatCurrency(bill.amountDue)}
                      </div>
                      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 2 }}>
                        {bill.paid ? (
                          <span className="pill emerald">Paid</span>
                        ) : (
                          <span className="pill">Unpaid</span>
                        )}
                        {asn?.isLate && <span className="pill rose">{asn.daysLate}d late</span>}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
