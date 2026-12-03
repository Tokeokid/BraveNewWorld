import type {
  AgentChangeLogEntry,
  AgentPatchOperation,
  AgentPatchPayload,
  BillItem,
  IncomeSource,
  LedgerState,
  SavingsGoal,
} from '../types/ledger';
import { generateId } from './format';
import { checkForSensitiveData, type SensitiveViolation } from './sensitiveGuard';

export interface DiffFieldChange {
  field: string;
  before: string;
  after: string;
}

export interface PreviewDiffItem {
  diffId: string;
  action: 'add' | 'modify' | 'delete';
  entityType: 'bill' | 'income' | 'goal' | 'settings';
  entityLabel: string;
  changes: DiffFieldChange[];
  operation: AgentPatchOperation;
  selected: boolean;
  warning?: string;
}

export interface PatchParseResult {
  ok: boolean;
  error?: string;
  violations?: SensitiveViolation[];
  sourceAgent: string;
  summary: string;
  diffItems: PreviewDiffItem[];
  isFullStateImport?: boolean;
  fullStateCandidate?: LedgerState;
}

function fmtVal(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'number') return String(v);
  if (Array.isArray(v)) return v.join(', ');
  return String(v);
}

function findBill(state: LedgerState, op: AgentPatchOperation): BillItem | undefined {
  if (op.id) {
    const byId = state.bills.find((b) => b.id === op.id);
    if (byId) return byId;
  }
  if (op.matchName) {
    const target = op.matchName.trim().toLowerCase();
    return state.bills.find((b) => b.name.toLowerCase() === target);
  }
  return undefined;
}

function findIncome(state: LedgerState, op: AgentPatchOperation): IncomeSource | undefined {
  if (op.id) {
    const byId = state.incomeSources.find((s) => s.id === op.id);
    if (byId) return byId;
  }
  if (op.matchName) {
    const target = op.matchName.trim().toLowerCase();
    return state.incomeSources.find((s) => s.name.toLowerCase() === target);
  }
  return undefined;
}

function findGoal(state: LedgerState, op: AgentPatchOperation): SavingsGoal | undefined {
  if (op.id) {
    const byId = state.savingsGoals.find((g) => g.id === op.id);
    if (byId) return byId;
  }
  if (op.matchName) {
    const target = op.matchName.trim().toLowerCase();
    return state.savingsGoals.find((g) => g.name.toLowerCase() === target);
  }
  return undefined;
}

function isFullLedgerExport(parsed: unknown): parsed is LedgerState {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
  const obj = parsed as Record<string, unknown>;
  return Array.isArray(obj.bills) && Array.isArray(obj.incomeSources) && typeof obj.activeMonth === 'string';
}

export function parseAndPreviewAgentPatch(rawJson: string, currentState: LedgerState): PatchParseResult {
  const trimmed = rawJson.trim();
  if (!trimmed) {
    return { ok: false, error: 'Paste a JSON patch or full export first.', sourceAgent: '', summary: '', diffItems: [] };
  }

  // Strip optional markdown code fences (```json ... ```) that AIs often include
  const cleaned = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    return {
      ok: false,
      error: `Invalid JSON syntax: ${(err as Error).message}`,
      sourceAgent: '',
      summary: '',
      diffItems: [],
    };
  }

  // Mandatory sensitive-data check BEFORE preview or import
  const guard = checkForSensitiveData(parsed);
  if (!guard.ok) {
    return {
      ok: false,
      error: 'Blocked by security guard: sensitive financial identifiers or credentials were detected and rejected.',
      violations: guard.violations,
      sourceAgent: '',
      summary: '',
      diffItems: [],
    };
  }

  // Full state export detection
  if (isFullLedgerExport(parsed)) {
    const incoming = parsed;
    const diffItems: PreviewDiffItem[] = [
      {
        diffId: 'full-state',
        action: 'modify',
        entityType: 'settings',
        entityLabel: `Full Ledger Restore (${incoming.activeMonth})`,
        changes: [
          { field: 'activeMonth', before: currentState.activeMonth, after: incoming.activeMonth },
          { field: 'bills', before: `${currentState.bills.length} items`, after: `${incoming.bills.length} items` },
          {
            field: 'incomeSources',
            before: `${currentState.incomeSources.length} sources`,
            after: `${incoming.incomeSources.length} sources`,
          },
          {
            field: 'archivedMonths',
            before: `${currentState.archivedMonths.length} months`,
            after: `${(incoming.archivedMonths ?? []).length} months`,
          },
        ],
        operation: { op: 'update_settings', data: {} },
        selected: true,
      },
    ];
    return {
      ok: true,
      sourceAgent: 'JSON Backup Import',
      summary: `Restore full backup for ${incoming.activeMonth}`,
      diffItems,
      isFullStateImport: true,
      fullStateCandidate: {
        ...currentState,
        ...incoming,
        isSampleData: false,
        settings: { ...currentState.settings, ...(incoming.settings ?? {}) },
        updatedAt: new Date().toISOString(),
      },
    };
  }

  let operations: AgentPatchOperation[] = [];
  let sourceAgent = 'External AI Agent';
  let summary = 'Proposed ledger changes';

  if (Array.isArray(parsed)) {
    operations = parsed as AgentPatchOperation[];
  } else if (parsed && typeof parsed === 'object') {
    const payload = parsed as AgentPatchPayload;
    if (Array.isArray(payload.operations)) {
      operations = payload.operations;
    } else {
      return {
        ok: false,
        error: 'JSON must include an "operations" array or be a full Ledger Duo export object.',
        sourceAgent: '',
        summary: '',
        diffItems: [],
      };
    }
    if (payload.sourceAgent) sourceAgent = payload.sourceAgent;
    if (payload.summary) summary = payload.summary;
  }

  if (operations.length === 0) {
    return {
      ok: false,
      error: 'The "operations" array is empty.',
      sourceAgent,
      summary,
      diffItems: [],
    };
  }

  const diffItems: PreviewDiffItem[] = [];

  operations.forEach((op, idx) => {
    const diffId = `diff-${idx}-${op.op}`;
    const data = op.data ?? {};

    if (op.op === 'add_bill') {
      const name = String(data.name ?? 'Untitled Bill');
      const changes: DiffFieldChange[] = Object.entries(data).map(([k, v]) => ({
        field: k,
        before: '—',
        after: fmtVal(v),
      }));
      diffItems.push({
        diffId,
        action: 'add',
        entityType: 'bill',
        entityLabel: name,
        changes,
        operation: op,
        selected: true,
      });
    } else if (op.op === 'update_bill') {
      const existing = findBill(currentState, op);
      if (!existing) {
        diffItems.push({
          diffId,
          action: 'modify',
          entityType: 'bill',
          entityLabel: op.matchName ?? op.id ?? 'Unknown Bill',
          changes: [],
          operation: op,
          selected: false,
          warning: 'No matching bill found by id or matchName.',
        });
        return;
      }
      const changes: DiffFieldChange[] = Object.entries(data)
        .filter(([k, v]) => (existing as unknown as Record<string, unknown>)[k] !== v)
        .map(([k, v]) => ({
          field: k,
          before: fmtVal((existing as unknown as Record<string, unknown>)[k]),
          after: fmtVal(v),
        }));
      diffItems.push({
        diffId,
        action: 'modify',
        entityType: 'bill',
        entityLabel: existing.name,
        changes: changes.length > 0 ? changes : [{ field: 'status', before: 'unchanged', after: 'unchanged' }],
        operation: { ...op, id: existing.id },
        selected: changes.length > 0,
      });
    } else if (op.op === 'delete_bill') {
      const existing = findBill(currentState, op);
      diffItems.push({
        diffId,
        action: 'delete',
        entityType: 'bill',
        entityLabel: existing ? existing.name : op.matchName ?? op.id ?? 'Unknown Bill',
        changes: existing
          ? [{ field: 'amountDue', before: `$${existing.amountDue.toFixed(2)}`, after: 'Removed' }]
          : [],
        operation: existing ? { ...op, id: existing.id } : op,
        selected: Boolean(existing),
        warning: existing ? undefined : 'No matching bill found.',
      });
    } else if (op.op === 'mark_paid') {
      const existing = findBill(currentState, op);
      const nextPaid = op.paid !== undefined ? op.paid : true;
      diffItems.push({
        diffId,
        action: 'modify',
        entityType: 'bill',
        entityLabel: existing ? existing.name : op.matchName ?? op.id ?? 'Unknown Bill',
        changes: existing
          ? [
              { field: 'paid', before: fmtVal(existing.paid), after: fmtVal(nextPaid) },
              ...(op.paidAmount !== undefined
                ? [{ field: 'paidAmount', before: fmtVal(existing.paidAmount), after: fmtVal(op.paidAmount) }]
                : []),
            ]
          : [],
        operation: existing ? { ...op, id: existing.id } : op,
        selected: Boolean(existing),
        warning: existing ? undefined : 'No matching bill found.',
      });
    } else if (op.op === 'add_income') {
      diffItems.push({
        diffId,
        action: 'add',
        entityType: 'income',
        entityLabel: String(data.name ?? 'Income Source'),
        changes: Object.entries(data).map(([k, v]) => ({ field: k, before: '—', after: fmtVal(v) })),
        operation: op,
        selected: true,
      });
    } else if (op.op === 'update_income') {
      const existing = findIncome(currentState, op);
      diffItems.push({
        diffId,
        action: 'modify',
        entityType: 'income',
        entityLabel: existing ? existing.name : op.matchName ?? op.id ?? 'Income Source',
        changes: existing
          ? Object.entries(data).map(([k, v]) => ({
              field: k,
              before: fmtVal((existing as unknown as Record<string, unknown>)[k]),
              after: fmtVal(v),
            }))
          : [],
        operation: existing ? { ...op, id: existing.id } : op,
        selected: Boolean(existing),
        warning: existing ? undefined : 'No matching income source found.',
      });
    } else if (op.op === 'delete_income') {
      const existing = findIncome(currentState, op);
      diffItems.push({
        diffId,
        action: 'delete',
        entityType: 'income',
        entityLabel: existing ? existing.name : op.matchName ?? op.id ?? 'Income Source',
        changes: existing ? [{ field: 'amount', before: `$${existing.amount}`, after: 'Removed' }] : [],
        operation: existing ? { ...op, id: existing.id } : op,
        selected: Boolean(existing),
        warning: existing ? undefined : 'No matching income source found.',
      });
    } else if (op.op === 'add_goal') {
      diffItems.push({
        diffId,
        action: 'add',
        entityType: 'goal',
        entityLabel: String(data.name ?? 'Savings Goal'),
        changes: Object.entries(data).map(([k, v]) => ({ field: k, before: '—', after: fmtVal(v) })),
        operation: op,
        selected: true,
      });
    } else if (op.op === 'update_goal') {
      const existing = findGoal(currentState, op);
      diffItems.push({
        diffId,
        action: 'modify',
        entityType: 'goal',
        entityLabel: existing ? existing.name : op.matchName ?? op.id ?? 'Savings Goal',
        changes: existing
          ? Object.entries(data).map(([k, v]) => ({
              field: k,
              before: fmtVal((existing as unknown as Record<string, unknown>)[k]),
              after: fmtVal(v),
            }))
          : [],
        operation: existing ? { ...op, id: existing.id } : op,
        selected: Boolean(existing),
        warning: existing ? undefined : 'No matching goal found.',
      });
    } else if (op.op === 'delete_goal') {
      const existing = findGoal(currentState, op);
      diffItems.push({
        diffId,
        action: 'delete',
        entityType: 'goal',
        entityLabel: existing ? existing.name : op.matchName ?? op.id ?? 'Savings Goal',
        changes: existing ? [{ field: 'targetAmount', before: `$${existing.targetAmount}`, after: 'Removed' }] : [],
        operation: existing ? { ...op, id: existing.id } : op,
        selected: Boolean(existing),
        warning: existing ? undefined : 'No matching goal found.',
      });
    } else if (op.op === 'update_settings') {
      diffItems.push({
        diffId,
        action: 'modify',
        entityType: 'settings',
        entityLabel: 'App Settings',
        changes: Object.entries(data).map(([k, v]) => ({
          field: k,
          before: fmtVal((currentState.settings as unknown as Record<string, unknown>)[k]),
          after: fmtVal(v),
        })),
        operation: op,
        selected: true,
      });
    }
  });

  return {
    ok: true,
    sourceAgent,
    summary,
    diffItems,
  };
}

export function applyPreviewedDiff(
  state: LedgerState,
  diffItems: PreviewDiffItem[],
  sourceAgent: string,
  summary: string
): LedgerState {
  const nowIso = new Date().toISOString();
  const selected = diffItems.filter((item) => item.selected && !item.warning);

  let bills = state.bills.map((b) => ({ ...b, partialPayments: [...b.partialPayments] }));
  let incomeSources = state.incomeSources.map((s) => ({ ...s, payDays: [...s.payDays] }));
  let savingsGoals = state.savingsGoals.map((g) => ({ ...g }));
  let paymentLog = [...state.paymentLog];
  let settings = { ...state.settings };

  const appliedOps: AgentPatchOperation[] = [];
  const diffSummary: string[] = [];

  for (const item of selected) {
    const op = item.operation;
    const data = op.data ?? {};
    appliedOps.push(op);

    if (op.op === 'add_bill') {
      const newBill: BillItem = {
        id: (typeof data.id === 'string' && data.id) || generateId('bill'),
        name: String(data.name ?? 'New Bill'),
        group: (data.group as BillItem['group']) ?? 'other',
        category: (data.category as BillItem['category']) ?? 'other',
        dueDay: Math.max(1, Math.min(31, Number(data.dueDay ?? 1))),
        amountDue: Math.max(0, Number(data.amountDue ?? 0)),
        paid: Boolean(data.paid ?? false),
        paidAmount: Boolean(data.paid) ? Math.max(0, Number(data.amountDue ?? 0)) : Math.max(0, Number(data.paidAmount ?? 0)),
        paidAt: Boolean(data.paid) ? nowIso : null,
        partialPayments: [],
        autopay: Boolean(data.autopay ?? false),
        frequency: (data.frequency as BillItem['frequency']) ?? 'monthly',
        setAsideSaved: Math.max(0, Number(data.setAsideSaved ?? 0)),
        isVariable: Boolean(data.isVariable ?? false),
        previousAmount: data.previousAmount !== undefined ? Number(data.previousAmount) : null,
        paydayOverrideId: typeof data.paydayOverrideId === 'string' ? data.paydayOverrideId : null,
        notes: String(data.notes ?? ''),
        balance: data.balance !== undefined && data.balance !== null ? Number(data.balance) : null,
        apr: data.apr !== undefined && data.apr !== null ? Number(data.apr) : null,
        minimumPayment:
          data.minimumPayment !== undefined && data.minimumPayment !== null ? Number(data.minimumPayment) : null,
        creditLimit: data.creditLimit !== undefined && data.creditLimit !== null ? Number(data.creditLimit) : null,
        statementBalance:
          data.statementBalance !== undefined && data.statementBalance !== null ? Number(data.statementBalance) : null,
      };
      bills.push(newBill);
      diffSummary.push(`Added bill "${newBill.name}" ($${newBill.amountDue.toFixed(2)})`);
    } else if (op.op === 'update_bill') {
      bills = bills.map((b) => {
        if (b.id !== op.id) return b;
        const nextAmount = data.amountDue !== undefined ? Math.max(0, Number(data.amountDue)) : b.amountDue;
        return {
          ...b,
          ...(data.name !== undefined ? { name: String(data.name) } : {}),
          ...(data.group !== undefined ? { group: data.group as BillItem['group'] } : {}),
          ...(data.category !== undefined ? { category: data.category as BillItem['category'] } : {}),
          ...(data.dueDay !== undefined ? { dueDay: Math.max(1, Math.min(31, Number(data.dueDay))) } : {}),
          ...(data.amountDue !== undefined ? { amountDue: nextAmount } : {}),
          ...(data.autopay !== undefined ? { autopay: Boolean(data.autopay) } : {}),
          ...(data.frequency !== undefined ? { frequency: data.frequency as BillItem['frequency'] } : {}),
          ...(data.isVariable !== undefined ? { isVariable: Boolean(data.isVariable) } : {}),
          ...(data.notes !== undefined ? { notes: String(data.notes) } : {}),
          ...(data.paydayOverrideId !== undefined
            ? { paydayOverrideId: data.paydayOverrideId ? String(data.paydayOverrideId) : null }
            : {}),
          ...(data.balance !== undefined ? { balance: data.balance === null ? null : Number(data.balance) } : {}),
          ...(data.apr !== undefined ? { apr: data.apr === null ? null : Number(data.apr) } : {}),
          ...(data.minimumPayment !== undefined
            ? { minimumPayment: data.minimumPayment === null ? null : Number(data.minimumPayment) }
            : {}),
        };
      });
      diffSummary.push(`Updated bill "${item.entityLabel}"`);
    } else if (op.op === 'delete_bill') {
      bills = bills.filter((b) => b.id !== op.id);
      diffSummary.push(`Deleted bill "${item.entityLabel}"`);
    } else if (op.op === 'mark_paid') {
      const targetPaid = op.paid !== undefined ? op.paid : true;
      bills = bills.map((b) => {
        if (b.id !== op.id) return b;
        const paidAmount = targetPaid ? (op.paidAmount ?? b.amountDue) : 0;
        paymentLog = [
          {
            id: generateId('pay'),
            monthKey: state.activeMonth,
            billId: b.id,
            billName: b.name,
            group: b.group,
            category: b.category,
            amount: targetPaid ? paidAmount : b.paidAmount,
            type: targetPaid ? (paidAmount < b.amountDue ? 'partial' : 'full') : 'unpaid_revert',
            paidAt: nowIso,
            note: op.note ?? `Updated by ${sourceAgent}`,
          },
          ...paymentLog,
        ];
        return {
          ...b,
          paid: targetPaid && paidAmount >= b.amountDue,
          paidAmount,
          paidAt: targetPaid ? nowIso : null,
        };
      });
      diffSummary.push(`Marked "${item.entityLabel}" ${targetPaid ? 'paid' : 'unpaid'}`);
    } else if (op.op === 'add_income') {
      const nextSrc: IncomeSource = {
        id: generateId('inc'),
        name: String(data.name ?? 'Income Source'),
        amount: Math.max(0, Number(data.amount ?? 0)),
        schedule: (data.schedule as IncomeSource['schedule']) ?? 'semimonthly',
        payDays: Array.isArray(data.payDays) ? data.payDays.map(Number) : [1, 15],
        anchorDate: typeof data.anchorDate === 'string' ? data.anchorDate : null,
        active: data.active !== undefined ? Boolean(data.active) : true,
        notes: typeof data.notes === 'string' ? data.notes : '',
      };
      incomeSources.push(nextSrc);
      diffSummary.push(`Added income "${nextSrc.name}" ($${nextSrc.amount.toFixed(2)})`);
    } else if (op.op === 'update_income') {
      incomeSources = incomeSources.map((s) =>
        s.id === op.id
          ? {
              ...s,
              ...(data.name !== undefined ? { name: String(data.name) } : {}),
              ...(data.amount !== undefined ? { amount: Math.max(0, Number(data.amount)) } : {}),
              ...(data.schedule !== undefined ? { schedule: data.schedule as IncomeSource['schedule'] } : {}),
              ...(Array.isArray(data.payDays) ? { payDays: data.payDays.map(Number) } : {}),
              ...(data.active !== undefined ? { active: Boolean(data.active) } : {}),
            }
          : s
      );
      diffSummary.push(`Updated income "${item.entityLabel}"`);
    } else if (op.op === 'delete_income') {
      incomeSources = incomeSources.filter((s) => s.id !== op.id);
      diffSummary.push(`Deleted income "${item.entityLabel}"`);
    } else if (op.op === 'add_goal') {
      const goal: SavingsGoal = {
        id: generateId('goal'),
        name: String(data.name ?? 'Savings Goal'),
        targetAmount: Math.max(0, Number(data.targetAmount ?? 1000)),
        currentAmount: Math.max(0, Number(data.currentAmount ?? 0)),
        monthlyContribution: Math.max(0, Number(data.monthlyContribution ?? 0)),
        targetDate: typeof data.targetDate === 'string' ? data.targetDate : null,
        accent: (data.accent as SavingsGoal['accent']) ?? 'cyan',
        notes: typeof data.notes === 'string' ? data.notes : '',
      };
      savingsGoals.push(goal);
      diffSummary.push(`Added savings goal "${goal.name}"`);
    } else if (op.op === 'update_goal') {
      savingsGoals = savingsGoals.map((g) =>
        g.id === op.id
          ? {
              ...g,
              ...(data.name !== undefined ? { name: String(data.name) } : {}),
              ...(data.targetAmount !== undefined ? { targetAmount: Math.max(0, Number(data.targetAmount)) } : {}),
              ...(data.currentAmount !== undefined ? { currentAmount: Math.max(0, Number(data.currentAmount)) } : {}),
              ...(data.monthlyContribution !== undefined
                ? { monthlyContribution: Math.max(0, Number(data.monthlyContribution)) }
                : {}),
            }
          : g
      );
      diffSummary.push(`Updated goal "${item.entityLabel}"`);
    } else if (op.op === 'delete_goal') {
      savingsGoals = savingsGoals.filter((g) => g.id !== op.id);
      diffSummary.push(`Deleted goal "${item.entityLabel}"`);
    } else if (op.op === 'update_settings') {
      settings = {
        ...settings,
        ...(data.theme === 'dark' || data.theme === 'light' ? { theme: data.theme } : {}),
        ...(data.dueSoonDays !== undefined ? { dueSoonDays: Math.max(1, Math.min(30, Number(data.dueSoonDays))) } : {}),
        ...(data.hapticsEnabled !== undefined ? { hapticsEnabled: Boolean(data.hapticsEnabled) } : {}),
      };
      diffSummary.push('Updated app settings');
    }
  }

  const logEntry: AgentChangeLogEntry = {
    id: generateId('patch'),
    timestamp: nowIso,
    sourceAgent,
    summary,
    status: 'applied',
    operationCount: appliedOps.length,
    operations: appliedOps,
    diffSummary,
  };

  return {
    ...state,
    bills,
    incomeSources,
    savingsGoals,
    paymentLog,
    settings,
    agentChangeLog: [logEntry, ...state.agentChangeLog],
    updatedAt: nowIso,
  };
}
