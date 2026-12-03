import React, { useMemo, useState } from 'react';
import { Calendar as CalendarIcon, CheckCircle2, DollarSign } from 'lucide-react';
import { useLedger } from '../context/LedgerContext';
import { BILL_GROUP_LABELS } from '../types/ledger';
import { clampDueDay, daysInMonth, formatCurrency, formatMonthLabel, ordinalDay, parseMonthKey } from '../utils/format';
import { generatePaydaysForMonth } from '../utils/paydayEngine';
import { PaidSwitch } from './PaidSwitch';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const CalendarView: React.FC = () => {
  const { state, setSelectedBillId, toggleBillPaid } = useLedger();
  const { year, month } = parseMonthKey(state.activeMonth);
  const totalDays = daysInMonth(state.activeMonth);
  const firstDow = new Date(year, month - 1, 1).getDay();

  const today = new Date();
  const isCurrentMonth = today.getFullYear() === year && today.getMonth() + 1 === month;
  const [selectedDay, setSelectedDay] = useState<number>(isCurrentMonth ? today.getDate() : 1);

  const paydays = useMemo(
    () => generatePaydaysForMonth(state.incomeSources, state.activeMonth),
    [state.incomeSources, state.activeMonth]
  );

  const byDay = useMemo(() => {
    const map = new Map<
      number,
      { bills: typeof state.bills; paydays: typeof paydays; billTotal: number; incomeTotal: number }
    >();
    for (let d = 1; d <= totalDays; d++) {
      map.set(d, { bills: [], paydays: [], billTotal: 0, incomeTotal: 0 });
    }
    for (const b of state.bills) {
      const d = clampDueDay(b.dueDay, state.activeMonth);
      const entry = map.get(d)!;
      entry.bills.push(b);
      entry.billTotal += b.amountDue;
    }
    for (const p of paydays) {
      const entry = map.get(p.day);
      if (entry) {
        entry.paydays.push(p);
        entry.incomeTotal += p.amount;
      }
    }
    return map;
  }, [state.bills, paydays, state.activeMonth, totalDays]);

  const cells: Array<number | null> = [];
  for (let i = 0; i < firstDow; i++) cells.push(null);
  for (let d = 1; d <= totalDays; d++) cells.push(d);

  const selectedData = byDay.get(selectedDay) ?? { bills: [], paydays: [], billTotal: 0, incomeTotal: 0 };

  return (
    <div className="stack">
      <div className="card">
        <div className="section-header">
          <div className="section-title">
            <CalendarIcon size={16} color="var(--accent-cyan)" />
            {formatMonthLabel(state.activeMonth)} Schedule
          </div>
          <div className="row" style={{ gap: 6 }}>
            <span className="pill emerald">Payday</span>
            <span className="pill cyan">Bill Due</span>
          </div>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
            gap: 4,
            marginBottom: 6,
          }}
        >
          {WEEKDAYS.map((w) => (
            <div
              key={w}
              style={{
                textAlign: 'center',
                fontSize: 10,
                fontWeight: 700,
                color: 'var(--text-muted)',
                textTransform: 'uppercase',
              }}
            >
              {w}
            </div>
          ))}
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
            gap: 4,
          }}
        >
          {cells.map((day, idx) => {
            if (day === null) return <div key={`empty-${idx}`} />;
            const info = byDay.get(day)!;
            const isSelected = day === selectedDay;
            const isToday = isCurrentMonth && day === today.getDate();
            const hasUnpaid = info.bills.some((b) => !b.paid);
            const hasAllPaid = info.bills.length > 0 && !hasUnpaid;
            const hasPayday = info.paydays.length > 0;

            return (
              <button
                key={day}
                type="button"
                onClick={() => setSelectedDay(day)}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  minHeight: 54,
                  padding: '5px 2px',
                  borderRadius: 11,
                  border: isSelected
                    ? '1.5px solid var(--accent-cyan)'
                    : isToday
                      ? '1px solid var(--accent-indigo)'
                      : '1px solid var(--border-subtle)',
                  background: isSelected
                    ? 'rgba(34, 211, 238, 0.16)'
                    : hasPayday
                      ? 'rgba(52, 211, 153, 0.08)'
                      : 'var(--bg-input)',
                  color: 'var(--text-primary)',
                  cursor: 'pointer',
                }}
              >
                <span
                  className="tabular"
                  style={{
                    fontSize: 12,
                    fontWeight: isSelected || isToday ? 800 : 600,
                    color: isSelected ? 'var(--accent-cyan)' : undefined,
                  }}
                >
                  {day}
                </span>

                <div className="row" style={{ gap: 3, justifyContent: 'center' }}>
                  {hasPayday && (
                    <span
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: '50%',
                        background: 'var(--accent-emerald)',
                        boxShadow: '0 0 6px var(--accent-emerald)',
                      }}
                    />
                  )}
                  {hasUnpaid && (
                    <span
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: '50%',
                        background: 'var(--accent-cyan)',
                        boxShadow: '0 0 6px var(--accent-cyan)',
                      }}
                    />
                  )}
                  {hasAllPaid && (
                    <span
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: '50%',
                        background: 'var(--accent-indigo)',
                      }}
                    />
                  )}
                </div>

                <span
                  className="tabular"
                  style={{
                    fontSize: 9,
                    color: hasPayday ? 'var(--accent-emerald)' : 'var(--text-muted)',
                    fontWeight: 650,
                  }}
                >
                  {info.billTotal > 0
                    ? `$${Math.round(info.billTotal)}`
                    : info.incomeTotal > 0
                      ? `+$${Math.round(info.incomeTotal)}`
                      : ''}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Day Agenda */}
      <div className="card">
        <div className="section-header">
          <div className="section-title">
            {formatMonthLabel(state.activeMonth, true)} {ordinalDay(selectedDay)}
          </div>
          <div className="row">
            {selectedData.incomeTotal > 0 && (
              <span className="pill emerald tabular">+{formatCurrency(selectedData.incomeTotal)}</span>
            )}
            {selectedData.billTotal > 0 && (
              <span className="pill cyan tabular">-{formatCurrency(selectedData.billTotal)}</span>
            )}
          </div>
        </div>

        {selectedData.paydays.length === 0 && selectedData.bills.length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
            No paydays or bills scheduled for the {ordinalDay(selectedDay)}.
          </div>
        ) : (
          <div className="stack-sm">
            {selectedData.paydays.map((p) => (
              <div
                key={p.id}
                className="row-between"
                style={{
                  padding: '9px 11px',
                  borderRadius: 12,
                  background: 'rgba(52, 211, 153, 0.12)',
                  border: '1px solid rgba(52, 211, 153, 0.3)',
                }}
              >
                <div className="row">
                  <DollarSign size={15} color="var(--accent-emerald)" />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 13 }}>{p.sourceName}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Scheduled Payday</div>
                  </div>
                </div>
                <strong className="tabular" style={{ color: 'var(--accent-emerald)' }}>
                  +{formatCurrency(p.amount)}
                </strong>
              </div>
            ))}

            {selectedData.bills.map((b) => (
              <div
                key={b.id}
                className={`bill-card ${b.paid ? 'paid' : ''}`}
                onClick={() => setSelectedBillId(b.id)}
              >
                <div className="row-between">
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 13 }} className="row">
                      {b.paid && <CheckCircle2 size={14} color="var(--accent-emerald)" />}
                      {b.name}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                      {BILL_GROUP_LABELS[b.group]} · {formatCurrency(b.amountDue)}
                    </div>
                  </div>
                  <PaidSwitch
                    checked={b.paid}
                    onChange={(next) => toggleBillPaid(b.id, next, true)}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
