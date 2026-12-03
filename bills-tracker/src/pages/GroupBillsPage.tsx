import React, { useMemo, useState } from 'react';
import { CreditCard, Home, Layers, MapPin, Plus, ShieldCheck } from 'lucide-react';
import { BillRowCard } from '../components/BillRowCard';
import { useLedger } from '../context/LedgerContext';
import type { BillGroup } from '../types/ledger';
import { formatCurrency, formatCurrencyWhole } from '../utils/format';
import { getMonthlySetAside } from '../utils/ledgerEngine';
import { assignBillsToPaydays, generatePaydaysForMonth } from '../utils/paydayEngine';

interface GroupBillsPageProps {
  group: Exclude<BillGroup, 'loans'>;
}

const GROUP_META: Record<
  Exclude<BillGroup, 'loans'>,
  { title: string; subtitle: string; icon: React.ReactNode; accent: string }
> = {
  douglasville: {
    title: 'Douglasville — Georgia Property',
    subtitle: 'Mortgage, electricity, water, gas, internet, HOA & property upkeep',
    icon: <Home size={16} color="var(--accent-cyan)" />,
    accent: 'var(--accent-cyan)',
  },
  valencia: {
    title: 'Valencia — California Rental',
    subtitle: 'Rent, SoCal utilities, internet & renters insurance',
    icon: <MapPin size={16} color="var(--accent-violet)" />,
    accent: 'var(--accent-violet)',
  },
  other: {
    title: 'Other Bills & Set-Asides',
    subtitle: 'Non-property bills, mobile, subscriptions & sinking funds',
    icon: <Layers size={16} color="var(--accent-indigo)" />,
    accent: 'var(--accent-indigo)',
  },
  credit_cards: {
    title: 'Credit Cards',
    subtitle: 'Statement balances & due dates — nicknames only, never card numbers',
    icon: <CreditCard size={16} color="var(--accent-amber)" />,
    accent: 'var(--accent-amber)',
  },
};

type SortKey = 'dueDay' | 'amount' | 'unpaid';

export const GroupBillsPage: React.FC<GroupBillsPageProps> = ({ group }) => {
  const { state, selectedBillId, setSelectedBillId, setQuickAddOpen } = useLedger();
  const [sortBy, setSortBy] = useState<SortKey>('dueDay');

  const meta = GROUP_META[group];

  const items = useMemo(() => {
    const filtered = state.bills.filter((b) => b.group === group);
    return filtered.slice().sort((a, b) => {
      if (sortBy === 'amount') return b.amountDue - a.amountDue;
      if (sortBy === 'unpaid') return Number(a.paid) - Number(b.paid) || a.dueDay - b.dueDay;
      return a.dueDay - b.dueDay;
    });
  }, [state.bills, group, sortBy]);

  const paydays = useMemo(
    () => generatePaydaysForMonth(state.incomeSources, state.activeMonth),
    [state.incomeSources, state.activeMonth]
  );

  const assignmentMap = useMemo(() => {
    const list = assignBillsToPaydays(items, paydays, state.activeMonth);
    return new Map(list.map((a) => [a.bill.id, a]));
  }, [items, paydays, state.activeMonth]);

  const totalDue = items.reduce((s, b) => s + b.amountDue, 0);
  const totalPaid = items.reduce((s, b) => s + (b.paid ? b.amountDue : Math.min(b.amountDue, b.paidAmount)), 0);
  const remaining = Math.max(0, totalDue - totalPaid);
  const autopayCount = items.filter((b) => b.autopay).length;
  const setAsideTotal = items.reduce((s, b) => s + getMonthlySetAside(b), 0);

  const totalCreditLimit = items.reduce((s, b) => s + (b.creditLimit ?? 0), 0);
  const utilization =
    group === 'credit_cards' && totalCreditLimit > 0 ? (totalDue / totalCreditLimit) * 100 : null;

  return (
    <div className="stack">
      {/* Header Banner */}
      <div className="card card-hero">
        <div className="row-between" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <div className="section-title">
              {meta.icon}
              {meta.title}
            </div>
            <div className="section-sub">{meta.subtitle}</div>
          </div>
          <button type="button" className="btn sm primary" onClick={() => setQuickAddOpen(true)}>
            <Plus size={14} /> Add Item
          </button>
        </div>

        <div className="kpi-grid cols-4" style={{ marginTop: 12 }}>
          <div className="kpi-card">
            <div className="kpi-label">Monthly Total</div>
            <div className="kpi-value tabular" style={{ fontSize: 19 }}>
              {formatCurrency(totalDue)}
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Paid</div>
            <div className="kpi-value tabular" style={{ fontSize: 19, color: 'var(--accent-emerald)' }}>
              {formatCurrency(totalPaid)}
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Remaining</div>
            <div className="kpi-value tabular" style={{ fontSize: 19, color: 'var(--accent-amber)' }}>
              {formatCurrency(remaining)}
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">
              {group === 'credit_cards' && utilization !== null
                ? 'Est. Utilization'
                : setAsideTotal > 0
                  ? 'Set-Aside / Mo'
                  : 'Autopay'}
            </div>
            <div className="kpi-value tabular" style={{ fontSize: 19, color: 'var(--accent-cyan)' }}>
              {group === 'credit_cards' && utilization !== null
                ? `${utilization.toFixed(1)}%`
                : setAsideTotal > 0
                  ? formatCurrencyWhole(setAsideTotal)
                  : `${autopayCount}/${items.length}`}
            </div>
          </div>
        </div>
      </div>

      {group === 'credit_cards' && (
        <div
          className="row"
          style={{
            padding: '8px 12px',
            borderRadius: 12,
            background: 'rgba(52, 211, 153, 0.08)',
            border: '1px solid rgba(52, 211, 153, 0.28)',
            fontSize: 12,
            color: 'var(--text-secondary)',
          }}
        >
          <ShieldCheck size={15} color="var(--accent-emerald)" />
          <span>
            Privacy guard active: use card nicknames only. Card numbers, CVVs, and account numbers are automatically blocked.
          </span>
        </div>
      )}

      {/* Sort & Filter Controls */}
      <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
        <div className="segmented">
          <button type="button" className={sortBy === 'dueDay' ? 'active' : ''} onClick={() => setSortBy('dueDay')}>
            By Due Date
          </button>
          <button type="button" className={sortBy === 'unpaid' ? 'active' : ''} onClick={() => setSortBy('unpaid')}>
            Unpaid First
          </button>
          <button type="button" className={sortBy === 'amount' ? 'active' : ''} onClick={() => setSortBy('amount')}>
            Highest $
          </button>
        </div>

        <span className="pill">
          {items.filter((i) => i.paid).length}/{items.length} paid
        </span>
      </div>

      {/* Items List */}
      {items.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: 28, color: 'var(--text-muted)' }}>
          No items in this section yet. Tap <strong>Add Item</strong> to create one.
        </div>
      ) : (
        <div className="stack-sm">
          {items.map((bill) => (
            <BillRowCard
              key={bill.id}
              bill={bill}
              assignment={assignmentMap.get(bill.id)}
              selected={selectedBillId === bill.id}
              onSelect={() => setSelectedBillId(bill.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
};
