import React, { useMemo, useState } from 'react';
import {
  Archive,
  BarChart3,
  Bot,
  CalendarClock,
  CreditCard,
  Home,
  Landmark,
  Layers,
  LayoutDashboard,
  MapPin,
  Menu,
  Moon,
  Plus,
  Search,
  Sparkles,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { BillDetailPane } from './components/BillDetailPane';
import { GlobalSearchModal } from './components/GlobalSearchModal';
import { QuickAddSheet } from './components/QuickAddSheet';
import { LedgerProvider, useLedger } from './context/LedgerContext';
import { useDuoLayout } from './hooks/useDuoLayout';
import { AgentsPage } from './pages/AgentsPage';
import { GroupBillsPage } from './pages/GroupBillsPage';
import { LoansPage } from './pages/LoansPage';
import { MonthsPage } from './pages/MonthsPage';
import { OverviewPage } from './pages/OverviewPage';
import { PaydaysPage } from './pages/PaydaysPage';
import { TrendsPage } from './pages/TrendsPage';
import type { NavPage } from './types/ledger';
import { formatCurrency, formatMonthLabel } from './utils/format';
import { computeSafeToSpend } from './utils/ledgerEngine';

interface NavItem {
  id: NavPage;
  label: string;
  shortLabel: string;
  section: 'command' | 'accounts' | 'ops';
  icon: React.ReactNode;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', shortLabel: 'Home', section: 'command', icon: <LayoutDashboard size={17} /> },
  { id: 'trends', label: 'Trends Dashboard', shortLabel: 'Trends', section: 'command', icon: <BarChart3 size={17} /> },
  { id: 'douglasville', label: 'Douglasville', shortLabel: 'GA Home', section: 'accounts', icon: <Home size={17} /> },
  { id: 'valencia', label: 'Valencia', shortLabel: 'CA Rent', section: 'accounts', icon: <MapPin size={17} /> },
  { id: 'other', label: 'Other Bills', shortLabel: 'Other', section: 'accounts', icon: <Layers size={17} /> },
  { id: 'credit_cards', label: 'Credit Cards', shortLabel: 'Cards', section: 'accounts', icon: <CreditCard size={17} /> },
  { id: 'loans', label: 'Loans & Payoff', shortLabel: 'Loans', section: 'accounts', icon: <Landmark size={17} /> },
  { id: 'paydays', label: 'Paydays & Income', shortLabel: 'Paydays', section: 'ops', icon: <CalendarClock size={17} /> },
  { id: 'months', label: 'Months Archive', shortLabel: 'Months', section: 'ops', icon: <Archive size={17} /> },
  { id: 'agents', label: 'Agents & Sync', shortLabel: 'Agents', section: 'ops', icon: <Bot size={17} /> },
];

const PRIMARY_FOLDED_TABS: NavPage[] = ['overview', 'trends', 'loans', 'paydays'];

const AppShell: React.FC = () => {
  const {
    state,
    activePage,
    setActivePage,
    selectedBillId,
    setSelectedBillId,
    setQuickAddOpen,
    setSearchOpen,
    toggleTheme,
    clearToBlankSlate,
    loadSampleDataset,
    toasts,
    dismissToast,
  } = useLedger();

  const layout = useDuoLayout();
  const [moreDrawerOpen, setMoreDrawerOpen] = useState(false);

  const selectedBill = useMemo(
    () => state.bills.find((b) => b.id === selectedBillId) ?? null,
    [state.bills, selectedBillId]
  );

  const safe = useMemo(() => computeSafeToSpend(state), [state]);

  const badgeCountFor = (page: NavPage): string | null => {
    if (
      page === 'douglasville' ||
      page === 'valencia' ||
      page === 'other' ||
      page === 'credit_cards' ||
      page === 'loans'
    ) {
      const unpaid = state.bills.filter((b) => b.group === page && !b.paid).length;
      return unpaid > 0 ? String(unpaid) : null;
    }
    if (page === 'months') {
      return state.archivedMonths.length > 0 ? String(state.archivedMonths.length) : null;
    }
    return null;
  };

  const currentNavMeta = NAV_ITEMS.find((n) => n.id === activePage) ?? NAV_ITEMS[0];

  const renderPage = () => {
    switch (activePage) {
      case 'overview':
        return <OverviewPage />;
      case 'trends':
        return <TrendsPage />;
      case 'loans':
        return <LoansPage />;
      case 'douglasville':
        return <GroupBillsPage group="douglasville" />;
      case 'valencia':
        return <GroupBillsPage group="valencia" />;
      case 'other':
        return <GroupBillsPage group="other" />;
      case 'credit_cards':
        return <GroupBillsPage group="credit_cards" />;
      case 'paydays':
        return <PaydaysPage />;
      case 'months':
        return <MonthsPage />;
      case 'agents':
        return <AgentsPage />;
    }
  };

  const navigate = (page: NavPage) => {
    setActivePage(page);
    setMoreDrawerOpen(false);
  };

  return (
    <div className={`app-shell ${layout.isUnfolded ? 'unfolded' : 'folded'}`}>
      {/* Side Navigation (Unfolded iPhone Duo 7.6" + Desktop) */}
      {layout.isUnfolded && (
        <aside className={`side-nav ${layout.isExpandedNav ? '' : 'compact-rail'}`} aria-label="Primary navigation">
          <div className="brand-block">
            <div className="brand-mark">LD</div>
            <div className="brand-text" style={{ minWidth: 0 }}>
              <div className="brand-title">Ledger Duo</div>
              <div className="brand-sub">iPhone Duo · Local</div>
            </div>
          </div>

          {(['command', 'accounts', 'ops'] as const).map((sec) => (
            <div key={sec} style={{ width: '100%' }}>
              <div className="nav-section-label">
                {sec === 'command' ? 'Command' : sec === 'accounts' ? 'Properties & Debt' : 'Cash & Ops'}
              </div>
              {NAV_ITEMS.filter((i) => i.section === sec).map((item) => {
                const badge = badgeCountFor(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    title={item.label}
                    className={`side-nav-btn ${activePage === item.id ? 'active' : ''}`}
                    onClick={() => navigate(item.id)}
                  >
                    {item.icon}
                    <span className="side-nav-full-label" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {item.label}
                    </span>
                    <span className="side-nav-rail-label">{item.shortLabel}</span>
                    {badge && <span className="side-nav-badge">{badge}</span>}
                  </button>
                );
              })}
            </div>
          ))}

          <div style={{ marginTop: 'auto', paddingTop: 12, borderTop: '1px solid var(--border-subtle)', width: '100%' }}>
            <div className="side-nav-footer-text" style={{ fontSize: 11, color: 'var(--text-muted)', padding: '0 8px 6px' }}>
              Safe to spend: <strong className="tabular">{formatCurrency(safe.safeToSpend)}</strong>
            </div>
            {state.isSampleData ? (
              <button
                type="button"
                className="btn sm danger"
                style={{ width: '100%', padding: layout.isExpandedNav ? undefined : '7px 4px' }}
                title="Clear Sample Data"
                onClick={clearToBlankSlate}
              >
                <Trash2 size={13} />
                {layout.isExpandedNav && <span>Clear Sample Data</span>}
              </button>
            ) : (
              <button
                type="button"
                className="btn sm"
                style={{ width: '100%', padding: layout.isExpandedNav ? undefined : '7px 4px' }}
                title="Load Demo Data"
                onClick={loadSampleDataset}
              >
                <Sparkles size={13} />
                {layout.isExpandedNav && <span>Load Demo Data</span>}
              </button>
            )}
          </div>
        </aside>
      )}

      {/* Main Column */}
      <div className="workspace-column">
        <header className="top-bar">
          <div className="top-bar-left">
            {!layout.isUnfolded && <div className="brand-mark" style={{ width: 30, height: 30, fontSize: 11 }}>LD</div>}
            <h1 className="top-bar-title" style={{ margin: 0 }}>
              {layout.isUnfolded ? currentNavMeta.label : currentNavMeta.shortLabel}
            </h1>
            <span className="month-pill">{formatMonthLabel(state.activeMonth, true)}</span>
          </div>

          <div className="top-bar-actions">
            <button
              type="button"
              className="icon-btn"
              onClick={() => setSearchOpen(true)}
              aria-label="Search bills"
              title="Search (⌘K)"
            >
              <Search size={16} />
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={toggleTheme}
              aria-label="Toggle dark or light theme"
              title="Toggle Theme"
            >
              {state.settings.theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            <button
              type="button"
              className="icon-btn primary"
              onClick={() => setQuickAddOpen(true)}
              aria-label="Quick add"
            >
              <Plus size={16} />
              {layout.isUnfolded && <span>Add</span>}
            </button>
          </div>
        </header>

        {/* Sample Dataset Notice */}
        {state.isSampleData && (
          <div className="sample-banner">
            <div className="row" style={{ gap: 6 }}>
              <Sparkles size={14} color="var(--accent-cyan)" />
              <span>
                <strong>Sample Data Loaded</strong> — explore all 10 screens, then wipe clean to enter your own numbers.
              </span>
            </div>
            <button type="button" className="btn sm danger" onClick={clearToBlankSlate}>
              Clear &amp; Start Fresh
            </button>
          </div>
        )}

        {/* Adaptive Panes: Two-Pane (List + Detail) when Unfolded, Single Column when Folded */}
        <div className="duo-panes">
          <main className="main-pane">{renderPage()}</main>

          {layout.isUnfolded && (
            <aside className="detail-pane" aria-label="Detail inspector">
              {selectedBill ? (
                <BillDetailPane bill={selectedBill} onClose={() => setSelectedBillId(null)} />
              ) : (
                <div className="stack">
                  <div className="card card-hero">
                    <div className="kpi-label" style={{ color: 'var(--accent-cyan)' }}>
                      Duo Detail Pane
                    </div>
                    <div style={{ fontSize: 15, fontWeight: 750, marginTop: 4 }}>
                      Tap any bill or loan to inspect &amp; edit side-by-side
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 6 }}>
                      Edit due dates, record partial payments, apply variable estimates, override paydays, or view
                      per-item payment history without losing your place in the list.
                    </div>
                  </div>

                  <div className="card">
                    <div className="section-title" style={{ marginBottom: 8 }}>
                      Month Snapshot
                    </div>
                    <div className="stack-sm" style={{ fontSize: 13 }}>
                      <div className="row-between">
                        <span style={{ color: 'var(--text-secondary)' }}>Income</span>
                        <strong className="tabular" style={{ color: 'var(--accent-emerald)' }}>
                          {formatCurrency(safe.totalIncome)}
                        </strong>
                      </div>
                      <div className="row-between">
                        <span style={{ color: 'var(--text-secondary)' }}>Bills &amp; Loans</span>
                        <strong className="tabular">{formatCurrency(safe.totalBillsAndLoans)}</strong>
                      </div>
                      <div className="row-between">
                        <span style={{ color: 'var(--text-secondary)' }}>Paid Progress</span>
                        <strong className="tabular" style={{ color: 'var(--accent-cyan)' }}>
                          {safe.paidPercent.toFixed(0)}% ({formatCurrency(safe.totalPaid)})
                        </strong>
                      </div>
                      <div className="row-between">
                        <span style={{ color: 'var(--text-secondary)' }}>Safe to Spend</span>
                        <strong className="tabular">{formatCurrency(safe.safeToSpend)}</strong>
                      </div>
                    </div>
                  </div>

                  <div className="card">
                    <div className="section-title" style={{ marginBottom: 8 }}>
                      Quick Jump
                    </div>
                    <div className="grid-2">
                      {(['douglasville', 'valencia', 'credit_cards', 'agents'] as NavPage[]).map((p) => {
                        const meta = NAV_ITEMS.find((i) => i.id === p)!;
                        return (
                          <button
                            key={p}
                            type="button"
                            className="btn sm"
                            onClick={() => navigate(p)}
                          >
                            {meta.icon} {meta.shortLabel}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </aside>
          )}
        </div>
      </div>

      {/* Folded Mode: Detail opens as slide-up iOS Sheet */}
      {!layout.isUnfolded && selectedBill && (
        <BillDetailPane bill={selectedBill} isSheet onClose={() => setSelectedBillId(null)} />
      )}

      {/* Folded Mode: Bottom Tab Bar */}
      {!layout.isUnfolded && (
        <nav className="bottom-tab-bar" aria-label="Bottom tab navigation">
          {PRIMARY_FOLDED_TABS.map((tabId) => {
            const meta = NAV_ITEMS.find((n) => n.id === tabId)!;
            return (
              <button
                key={tabId}
                type="button"
                className={`tab-btn ${activePage === tabId ? 'active' : ''}`}
                onClick={() => navigate(tabId)}
              >
                {meta.icon}
                <span>{meta.shortLabel}</span>
              </button>
            );
          })}
          <button
            type="button"
            className={`tab-btn ${moreDrawerOpen || !PRIMARY_FOLDED_TABS.includes(activePage) ? 'active' : ''}`}
            onClick={() => setMoreDrawerOpen(true)}
          >
            <Menu size={17} />
            <span>More</span>
          </button>
        </nav>
      )}

      {/* Folded Mode: "More" Navigation Sheet for All 10 Pages */}
      {!layout.isUnfolded && moreDrawerOpen && (
        <div className="sheet-backdrop" onClick={() => setMoreDrawerOpen(false)}>
          <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
            <div className="row-between" style={{ marginBottom: 14 }}>
              <div>
                <div style={{ fontSize: 16, fontWeight: 800 }}>All Pages</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Ledger Duo · 10 workspaces</div>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setMoreDrawerOpen(false)}
                aria-label="Close menu"
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid-2" style={{ gap: 8 }}>
              {NAV_ITEMS.map((item) => {
                const badge = badgeCountFor(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`btn ${activePage === item.id ? 'primary' : ''}`}
                    style={{ justifyContent: 'space-between', padding: '12px 12px' }}
                    onClick={() => navigate(item.id)}
                  >
                    <span className="row" style={{ gap: 7 }}>
                      {item.icon}
                      <span>{item.label}</span>
                    </span>
                    {badge && <span className="pill">{badge}</span>}
                  </button>
                );
              })}
            </div>

            <div className="row-between" style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border-subtle)' }}>
              {state.isSampleData ? (
                <button
                  type="button"
                  className="btn sm danger"
                  onClick={() => {
                    clearToBlankSlate();
                    setMoreDrawerOpen(false);
                  }}
                >
                  <Trash2 size={13} /> Clear Sample Data
                </button>
              ) : (
                <button
                  type="button"
                  className="btn sm"
                  onClick={() => {
                    loadSampleDataset();
                    setMoreDrawerOpen(false);
                  }}
                >
                  <Sparkles size={13} /> Load Sample Data
                </button>
              )}
              <button type="button" className="btn sm" onClick={toggleTheme}>
                {state.settings.theme === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
                {state.settings.theme === 'dark' ? 'Light Theme' : 'Dark Theme'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Add & Global Search */}
      <QuickAddSheet />
      <GlobalSearchModal />

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div className="toast-stack" role="status" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={`toast-item ${t.tone}`}>
              <span>{t.text}</span>
              <button
                type="button"
                style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', padding: 2 }}
                onClick={() => dismissToast(t.id)}
                aria-label="Dismiss notification"
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const App: React.FC = () => (
  <LedgerProvider>
    <AppShell />
  </LedgerProvider>
);

export default App;
