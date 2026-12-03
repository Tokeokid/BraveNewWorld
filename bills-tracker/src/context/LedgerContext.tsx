import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createBlankLedgerState, createSampleLedgerState } from '../data/sampleData';
import { setHapticsEnabled, triggerHaptic } from '../platform/haptics';
import { clearLedgerStorage, loadLedgerState, saveLedgerState } from '../platform/storage';
import type {
  AgentChangeLogEntry,
  AppSettings,
  BillItem,
  IncomeSource,
  LedgerState,
  NavPage,
  SavingsGoal,
} from '../types/ledger';
import { applyPreviewedDiff, type PreviewDiffItem } from '../utils/agentDiffEngine';
import { generateId } from '../utils/format';
import { rolloverMonth } from '../utils/ledgerEngine';
import { checkForSensitiveData, type SensitiveViolation } from '../utils/sensitiveGuard';

export interface ToastMessage {
  id: string;
  text: string;
  tone: 'info' | 'success' | 'warning' | 'danger';
}

interface ActionResult {
  ok: boolean;
  error?: string;
  violations?: SensitiveViolation[];
}

interface LedgerContextValue {
  state: LedgerState;
  loaded: boolean;
  activePage: NavPage;
  setActivePage: (page: NavPage) => void;
  selectedBillId: string | null;
  setSelectedBillId: (id: string | null) => void;
  quickAddOpen: boolean;
  setQuickAddOpen: (open: boolean) => void;
  searchOpen: boolean;
  setSearchOpen: (open: boolean) => void;
  toasts: ToastMessage[];
  pushToast: (text: string, tone?: ToastMessage['tone']) => void;
  dismissToast: (id: string) => void;

  // Bill CRUD & payments
  addBill: (bill: Omit<BillItem, 'id' | 'paid' | 'paidAmount' | 'paidAt' | 'partialPayments' | 'previousAmount'>) => ActionResult;
  updateBill: (id: string, patch: Partial<BillItem>) => ActionResult;
  deleteBill: (id: string) => void;
  toggleBillPaid: (id: string, nextPaid: boolean, skipSwitchTrick?: boolean) => void;
  addPartialPayment: (billId: string, amount: number, note?: string) => ActionResult;

  // Income CRUD
  addIncomeSource: (src: Omit<IncomeSource, 'id'>) => ActionResult;
  updateIncomeSource: (id: string, patch: Partial<IncomeSource>) => ActionResult;
  deleteIncomeSource: (id: string) => void;

  // Savings Goals CRUD
  addSavingsGoal: (goal: Omit<SavingsGoal, 'id'>) => ActionResult;
  updateSavingsGoal: (id: string, patch: Partial<SavingsGoal>) => ActionResult;
  deleteSavingsGoal: (id: string) => void;

  // Month & Alerts
  performMonthRollover: () => void;
  dismissAlert: (alertId: string) => void;

  // Settings & Data Management
  updateSettings: (patch: Partial<AppSettings>) => void;
  toggleTheme: () => void;
  clearToBlankSlate: () => void;
  loadSampleDataset: () => void;
  exportFullJson: () => string;

  // Agents
  applyAgentDiff: (diffItems: PreviewDiffItem[], sourceAgent: string, summary: string) => void;
  recordRejectedPatch: (sourceAgent: string, summary: string, diffItems: PreviewDiffItem[]) => void;
  restoreFullState: (incoming: LedgerState) => ActionResult;
  canUndoLastAgentPatch: boolean;
  undoLastAgentPatch: () => void;
}

const LedgerContext = createContext<LedgerContextValue | null>(null);

export const LedgerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<LedgerState>(() => createSampleLedgerState());
  const [loaded, setLoaded] = useState(false);
  const [activePage, setActivePage] = useState<NavPage>('overview');
  const [selectedBillId, setSelectedBillId] = useState<string | null>(null);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const lastPreAgentStateRef = useRef<LedgerState | null>(null);
  const [canUndoLastAgentPatch, setCanUndoLastAgentPatch] = useState(false);

  const pushToast = useCallback((text: string, tone: ToastMessage['tone'] = 'info') => {
    const id = generateId('toast');
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Load persisted IndexedDB state on boot
  useEffect(() => {
    let active = true;
    loadLedgerState()
      .then((persisted) => {
        if (!active) return;
        if (persisted && persisted.activeMonth && Array.isArray(persisted.bills)) {
          setState(persisted);
        }
        setLoaded(true);
      })
      .catch(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  // Persist every state change to IndexedDB after initial load
  useEffect(() => {
    if (!loaded) return;
    void saveLedgerState(state);
  }, [state, loaded]);

  // Sync theme attribute & haptic preference
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', state.settings.theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', state.settings.theme === 'dark' ? '#070b14' : '#f4f7fb');
    }
    setHapticsEnabled(state.settings.hapticsEnabled);
  }, [state.settings.theme, state.settings.hapticsEnabled]);

  // Keyboard shortcut Cmd/Ctrl+K for global search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const addBill = useCallback(
    (
      billData: Omit<BillItem, 'id' | 'paid' | 'paidAmount' | 'paidAt' | 'partialPayments' | 'previousAmount'>
    ): ActionResult => {
      const check = checkForSensitiveData(billData);
      if (!check.ok) {
        triggerHaptic('error');
        pushToast(check.violations[0]?.reason ?? 'Blocked sensitive data.', 'danger');
        return { ok: false, error: check.violations[0]?.reason, violations: check.violations };
      }

      const newBill: BillItem = {
        ...billData,
        id: generateId('bill'),
        paid: false,
        paidAmount: 0,
        paidAt: null,
        partialPayments: [],
        previousAmount: null,
      };

      setState((prev) => ({
        ...prev,
        bills: [...prev.bills, newBill],
        updatedAt: new Date().toISOString(),
      }));
      setSelectedBillId(newBill.id);
      triggerHaptic('success');
      pushToast(`Added "${newBill.name}"`, 'success');
      return { ok: true };
    },
    [pushToast]
  );

  const updateBill = useCallback(
    (id: string, patch: Partial<BillItem>): ActionResult => {
      const check = checkForSensitiveData(patch);
      if (!check.ok) {
        triggerHaptic('error');
        pushToast(check.violations[0]?.reason ?? 'Blocked sensitive data.', 'danger');
        return { ok: false, error: check.violations[0]?.reason, violations: check.violations };
      }

      setState((prev) => ({
        ...prev,
        bills: prev.bills.map((b) => (b.id === id ? { ...b, ...patch } : b)),
        updatedAt: new Date().toISOString(),
      }));
      return { ok: true };
    },
    [pushToast]
  );

  const deleteBill = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        bills: prev.bills.filter((b) => b.id !== id),
        updatedAt: new Date().toISOString(),
      }));
      setSelectedBillId((prev) => (prev === id ? null : prev));
      triggerHaptic('warning');
      pushToast('Item removed', 'info');
    },
    [pushToast]
  );

  const toggleBillPaid = useCallback(
    (id: string, nextPaid: boolean, skipSwitchTrick = false) => {
      const nowIso = new Date().toISOString();
      triggerHaptic(nextPaid ? 'success' : 'light', skipSwitchTrick);

      setState((prev) => {
        const target = prev.bills.find((b) => b.id === id);
        if (!target) return prev;

        const nextPaidAmount = nextPaid ? target.amountDue : 0;
        const logEntry = {
          id: generateId('pay'),
          monthKey: prev.activeMonth,
          billId: target.id,
          billName: target.name,
          group: target.group,
          category: target.category,
          amount: nextPaid ? Math.max(0, target.amountDue - target.paidAmount) || target.amountDue : target.paidAmount,
          type: (nextPaid ? 'full' : 'unpaid_revert') as 'full' | 'unpaid_revert',
          paidAt: nowIso,
          note: nextPaid ? 'Marked paid' : 'Reset to unpaid',
        };

        return {
          ...prev,
          bills: prev.bills.map((b) =>
            b.id === id
              ? {
                  ...b,
                  paid: nextPaid,
                  paidAmount: nextPaidAmount,
                  paidAt: nextPaid ? nowIso : null,
                  partialPayments: nextPaid ? b.partialPayments : [],
                }
              : b
          ),
          paymentLog: [logEntry, ...prev.paymentLog],
          updatedAt: nowIso,
        };
      });
    },
    []
  );

  const addPartialPayment = useCallback(
    (billId: string, amount: number, note?: string): ActionResult => {
      if (!Number.isFinite(amount) || amount <= 0) {
        return { ok: false, error: 'Enter a positive payment amount.' };
      }
      const check = checkForSensitiveData({ note });
      if (!check.ok) {
        triggerHaptic('error');
        pushToast(check.violations[0]?.reason ?? 'Blocked sensitive data.', 'danger');
        return { ok: false, error: check.violations[0]?.reason, violations: check.violations };
      }

      const nowIso = new Date().toISOString();
      triggerHaptic('success');

      setState((prev) => {
        const target = prev.bills.find((b) => b.id === billId);
        if (!target) return prev;

        const nextTotalPaid = Math.round((target.paidAmount + amount) * 100) / 100;
        const fullyPaid = nextTotalPaid >= target.amountDue - 0.005;

        const pp = {
          id: generateId('pp'),
          amount: Math.round(amount * 100) / 100,
          paidAt: nowIso,
          note: note?.trim() || undefined,
        };

        return {
          ...prev,
          bills: prev.bills.map((b) =>
            b.id === billId
              ? {
                  ...b,
                  paidAmount: Math.min(b.amountDue, nextTotalPaid),
                  paid: fullyPaid,
                  paidAt: fullyPaid ? nowIso : b.paidAt,
                  partialPayments: [pp, ...b.partialPayments],
                }
              : b
          ),
          paymentLog: [
            {
              id: generateId('pay'),
              monthKey: prev.activeMonth,
              billId: target.id,
              billName: target.name,
              group: target.group,
              category: target.category,
              amount: pp.amount,
              type: fullyPaid ? 'full' : 'partial',
              paidAt: nowIso,
              note: note?.trim() || 'Partial payment',
            },
            ...prev.paymentLog,
          ],
          updatedAt: nowIso,
        };
      });

      pushToast(`Logged $${amount.toFixed(2)} payment`, 'success');
      return { ok: true };
    },
    [pushToast]
  );

  const addIncomeSource = useCallback(
    (src: Omit<IncomeSource, 'id'>): ActionResult => {
      const check = checkForSensitiveData(src);
      if (!check.ok) {
        triggerHaptic('error');
        pushToast(check.violations[0]?.reason ?? 'Blocked sensitive data.', 'danger');
        return { ok: false, error: check.violations[0]?.reason, violations: check.violations };
      }
      const next: IncomeSource = { ...src, id: generateId('inc') };
      setState((prev) => ({
        ...prev,
        incomeSources: [...prev.incomeSources, next],
        updatedAt: new Date().toISOString(),
      }));
      triggerHaptic('success');
      pushToast(`Added income "${next.name}"`, 'success');
      return { ok: true };
    },
    [pushToast]
  );

  const updateIncomeSource = useCallback(
    (id: string, patch: Partial<IncomeSource>): ActionResult => {
      const check = checkForSensitiveData(patch);
      if (!check.ok) {
        triggerHaptic('error');
        pushToast(check.violations[0]?.reason ?? 'Blocked sensitive data.', 'danger');
        return { ok: false, error: check.violations[0]?.reason, violations: check.violations };
      }
      setState((prev) => ({
        ...prev,
        incomeSources: prev.incomeSources.map((s) => (s.id === id ? { ...s, ...patch } : s)),
        updatedAt: new Date().toISOString(),
      }));
      return { ok: true };
    },
    [pushToast]
  );

  const deleteIncomeSource = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        incomeSources: prev.incomeSources.filter((s) => s.id !== id),
        updatedAt: new Date().toISOString(),
      }));
      triggerHaptic('warning');
      pushToast('Income source removed', 'info');
    },
    [pushToast]
  );

  const addSavingsGoal = useCallback(
    (goal: Omit<SavingsGoal, 'id'>): ActionResult => {
      const check = checkForSensitiveData(goal);
      if (!check.ok) {
        triggerHaptic('error');
        pushToast(check.violations[0]?.reason ?? 'Blocked sensitive data.', 'danger');
        return { ok: false, error: check.violations[0]?.reason, violations: check.violations };
      }
      const next: SavingsGoal = { ...goal, id: generateId('goal') };
      setState((prev) => ({
        ...prev,
        savingsGoals: [...prev.savingsGoals, next],
        updatedAt: new Date().toISOString(),
      }));
      triggerHaptic('success');
      pushToast(`Added goal "${next.name}"`, 'success');
      return { ok: true };
    },
    [pushToast]
  );

  const updateSavingsGoal = useCallback(
    (id: string, patch: Partial<SavingsGoal>): ActionResult => {
      const check = checkForSensitiveData(patch);
      if (!check.ok) {
        return { ok: false, error: check.violations[0]?.reason, violations: check.violations };
      }
      setState((prev) => ({
        ...prev,
        savingsGoals: prev.savingsGoals.map((g) => (g.id === id ? { ...g, ...patch } : g)),
        updatedAt: new Date().toISOString(),
      }));
      return { ok: true };
    },
    []
  );

  const deleteSavingsGoal = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        savingsGoals: prev.savingsGoals.filter((g) => g.id !== id),
        updatedAt: new Date().toISOString(),
      }));
      triggerHaptic('warning');
    },
    []
  );

  const performMonthRollover = useCallback(() => {
    setState((prev) => rolloverMonth(prev));
    setSelectedBillId(null);
    triggerHaptic('success');
    pushToast('Month archived read-only & next month started fresh', 'success');
  }, [pushToast]);

  const dismissAlert = useCallback((alertId: string) => {
    setState((prev) => ({
      ...prev,
      dismissedAlerts: prev.dismissedAlerts.includes(alertId)
        ? prev.dismissedAlerts
        : [...prev.dismissedAlerts, alertId],
    }));
  }, []);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setState((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
      updatedAt: new Date().toISOString(),
    }));
  }, []);

  const toggleTheme = useCallback(() => {
    triggerHaptic('selection');
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        theme: prev.settings.theme === 'dark' ? 'light' : 'dark',
      },
      updatedAt: new Date().toISOString(),
    }));
  }, []);

  const clearToBlankSlate = useCallback(() => {
    void clearLedgerStorage();
    setState((prev) => createBlankLedgerState(prev.settings.theme));
    setSelectedBillId(null);
    lastPreAgentStateRef.current = null;
    setCanUndoLastAgentPatch(false);
    triggerHaptic('warning');
    pushToast('Cleared to a fresh personal slate — zero invented data.', 'info');
  }, [pushToast]);

  const loadSampleDataset = useCallback(() => {
    setState((prev) => {
      const sample = createSampleLedgerState();
      return {
        ...sample,
        settings: { ...sample.settings, theme: prev.settings.theme },
      };
    });
    setSelectedBillId(null);
    triggerHaptic('success');
    pushToast('Sample dataset loaded for preview.', 'info');
  }, [pushToast]);

  const exportFullJson = useCallback(() => {
    return JSON.stringify(state, null, 2);
  }, [state]);

  const applyAgentDiff = useCallback(
    (diffItems: PreviewDiffItem[], sourceAgent: string, summary: string) => {
      setState((prev) => {
        lastPreAgentStateRef.current = prev;
        return applyPreviewedDiff(prev, diffItems, sourceAgent, summary);
      });
      setCanUndoLastAgentPatch(true);
      triggerHaptic('success');
      pushToast(`Applied AI patch from ${sourceAgent}`, 'success');
    },
    [pushToast]
  );

  const recordRejectedPatch = useCallback(
    (sourceAgent: string, summary: string, diffItems: PreviewDiffItem[]) => {
      const entry: AgentChangeLogEntry = {
        id: generateId('patch'),
        timestamp: new Date().toISOString(),
        sourceAgent,
        summary,
        status: 'rejected',
        operationCount: diffItems.length,
        operations: diffItems.map((d) => d.operation),
        diffSummary: diffItems.map((d) => `Rejected: ${d.action} ${d.entityLabel}`),
      };
      setState((prev) => ({
        ...prev,
        agentChangeLog: [entry, ...prev.agentChangeLog],
        updatedAt: new Date().toISOString(),
      }));
      triggerHaptic('light');
      pushToast('Proposed changes rejected and logged', 'info');
    },
    [pushToast]
  );

  const restoreFullState = useCallback(
    (incoming: LedgerState): ActionResult => {
      const check = checkForSensitiveData(incoming);
      if (!check.ok) {
        triggerHaptic('error');
        pushToast('Import rejected: sensitive identifiers detected.', 'danger');
        return { ok: false, error: check.violations[0]?.reason, violations: check.violations };
      }
      setState((prev) => {
        lastPreAgentStateRef.current = prev;
        return {
          ...incoming,
          agentChangeLog: [
            {
              id: generateId('patch'),
              timestamp: new Date().toISOString(),
              sourceAgent: 'JSON Backup Import',
              summary: `Imported full backup (${incoming.activeMonth})`,
              status: 'applied',
              operationCount: incoming.bills.length,
              operations: [],
              diffSummary: [`Restored ${incoming.bills.length} bills and ${(incoming.archivedMonths ?? []).length} archived months`],
            },
            ...(incoming.agentChangeLog ?? []),
          ],
          updatedAt: new Date().toISOString(),
        };
      });
      setCanUndoLastAgentPatch(true);
      triggerHaptic('success');
      pushToast('Backup restored to local IndexedDB', 'success');
      return { ok: true };
    },
    [pushToast]
  );

  const undoLastAgentPatch = useCallback(() => {
    const previous = lastPreAgentStateRef.current;
    if (!previous) return;
    setState((curr) => ({
      ...previous,
      agentChangeLog: [
        {
          id: generateId('patch'),
          timestamp: new Date().toISOString(),
          sourceAgent: 'User Rollback',
          summary: 'Rolled back previous AI patch',
          status: 'rolled_back',
          operationCount: 0,
          operations: [],
          diffSummary: ['Restored snapshot prior to last applied AI patch'],
        },
        ...curr.agentChangeLog,
      ],
      updatedAt: new Date().toISOString(),
    }));
    lastPreAgentStateRef.current = null;
    setCanUndoLastAgentPatch(false);
    triggerHaptic('warning');
    pushToast('Rolled back last AI patch', 'warning');
  }, [pushToast]);

  const value = useMemo<LedgerContextValue>(
    () => ({
      state,
      loaded,
      activePage,
      setActivePage,
      selectedBillId,
      setSelectedBillId,
      quickAddOpen,
      setQuickAddOpen,
      searchOpen,
      setSearchOpen,
      toasts,
      pushToast,
      dismissToast,
      addBill,
      updateBill,
      deleteBill,
      toggleBillPaid,
      addPartialPayment,
      addIncomeSource,
      updateIncomeSource,
      deleteIncomeSource,
      addSavingsGoal,
      updateSavingsGoal,
      deleteSavingsGoal,
      performMonthRollover,
      dismissAlert,
      updateSettings,
      toggleTheme,
      clearToBlankSlate,
      loadSampleDataset,
      exportFullJson,
      applyAgentDiff,
      recordRejectedPatch,
      restoreFullState,
      canUndoLastAgentPatch,
      undoLastAgentPatch,
    }),
    [
      state,
      loaded,
      activePage,
      selectedBillId,
      quickAddOpen,
      searchOpen,
      toasts,
      pushToast,
      dismissToast,
      addBill,
      updateBill,
      deleteBill,
      toggleBillPaid,
      addPartialPayment,
      addIncomeSource,
      updateIncomeSource,
      deleteIncomeSource,
      addSavingsGoal,
      updateSavingsGoal,
      deleteSavingsGoal,
      performMonthRollover,
      dismissAlert,
      updateSettings,
      toggleTheme,
      clearToBlankSlate,
      loadSampleDataset,
      exportFullJson,
      applyAgentDiff,
      recordRejectedPatch,
      restoreFullState,
      canUndoLastAgentPatch,
      undoLastAgentPatch,
    ]
  );

  return <LedgerContext.Provider value={value}>{children}</LedgerContext.Provider>;
};

export function useLedger(): LedgerContextValue {
  const ctx = useContext(LedgerContext);
  if (!ctx) throw new Error('useLedger must be used inside LedgerProvider');
  return ctx;
}
