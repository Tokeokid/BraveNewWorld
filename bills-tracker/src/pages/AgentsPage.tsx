import React, { useRef, useState } from 'react';
import {
  Bot,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  FileJson,
  FolderGit2,
  History,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { useLedger } from '../context/LedgerContext';
import {
  parseAndPreviewAgentPatch,
  type PatchParseResult,
  type PreviewDiffItem,
} from '../utils/agentDiffEngine';

const EXAMPLE_AI_PATCH = `{
  "schemaVersion": 1,
  "sourceAgent": "Claude / Cursor Assistant",
  "summary": "Update Georgia Power bill and add water filter set-aside",
  "operations": [
    {
      "op": "update_bill",
      "matchName": "Georgia Power (Douglasville)",
      "data": { "amountDue": 212.75, "notes": "Updated from latest statement" }
    },
    {
      "op": "add_bill",
      "data": {
        "name": "HVAC Filter & Tune-Up",
        "group": "douglasville",
        "category": "maintenance",
        "dueDay": 15,
        "amountDue": 180,
        "frequency": "semiannual",
        "autopay": false
      }
    }
  ]
}`;

const AI_SYSTEM_PROMPT = `You are helping update my personal Ledger Duo bills tracker.
Return ONLY a valid JSON block matching this patch contract (NEVER include account numbers, card numbers, SSNs, tax IDs, routing numbers, CVVs, or passwords):

{
  "schemaVersion": 1,
  "sourceAgent": "<your model name>",
  "summary": "<one-line summary of changes>",
  "operations": [
    { "op": "add_bill", "data": { "name": "...", "group": "douglasville|valencia|other|credit_cards|loans", "category": "mortgage|rent|electricity|gas|water|internet|trash|hoa|insurance|phone|subscriptions|credit_card|loan|maintenance|taxes|other", "dueDay": 1, "amountDue": 100, "autopay": false, "frequency": "monthly|quarterly|semiannual|annual", "isVariable": false } },
    { "op": "update_bill", "matchName": "<exact bill name>", "data": { "amountDue": 125.50, "dueDay": 15 } },
    { "op": "mark_paid", "matchName": "<exact bill name>", "paid": true },
    { "op": "delete_bill", "matchName": "<exact bill name>" },
    { "op": "add_income", "data": { "name": "...", "amount": 3500, "schedule": "semimonthly|monthly|biweekly|weekly|custom", "payDays": [3, 18] } }
  ]
}`;

export const AgentsPage: React.FC = () => {
  const {
    state,
    exportFullJson,
    applyAgentDiff,
    recordRejectedPatch,
    restoreFullState,
    canUndoLastAgentPatch,
    undoLastAgentPatch,
    pushToast,
  } = useLedger();

  const [rawJson, setRawJson] = useState('');
  const [preview, setPreview] = useState<PatchParseResult | null>(null);
  const [diffItems, setDiffItems] = useState<PreviewDiffItem[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handlePreview = (inputText?: string) => {
    const text = inputText !== undefined ? inputText : rawJson;
    const result = parseAndPreviewAgentPatch(text, state);
    setPreview(result);
    setDiffItems(result.diffItems);
  };

  const toggleItem = (diffId: string) => {
    setDiffItems((prev) =>
      prev.map((item) => (item.diffId === diffId ? { ...item, selected: !item.selected } : item))
    );
  };

  const handleApply = () => {
    if (!preview || !preview.ok) return;

    if (preview.isFullStateImport && preview.fullStateCandidate) {
      const res = restoreFullState(preview.fullStateCandidate);
      if (res.ok) {
        setPreview(null);
        setDiffItems([]);
        setRawJson('');
      }
      return;
    }

    const selectedCount = diffItems.filter((d) => d.selected && !d.warning).length;
    if (selectedCount === 0) {
      pushToast('Select at least one valid change to apply.', 'warning');
      return;
    }
    applyAgentDiff(diffItems, preview.sourceAgent, preview.summary);
    setPreview(null);
    setDiffItems([]);
    setRawJson('');
  };

  const handleReject = () => {
    if (!preview || !preview.ok) return;
    recordRejectedPatch(preview.sourceAgent, preview.summary, diffItems);
    setPreview(null);
    setDiffItems([]);
  };

  const handleDownloadJson = () => {
    const json = exportFullJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ledger-duo-${state.activeMonth}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    pushToast(`Exported ledger-duo-${state.activeMonth}.json`, 'success');
  };

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(exportFullJson());
      pushToast('Full JSON copied to clipboard for your AI assistant', 'success');
    } catch {
      pushToast('Clipboard unavailable — use Download JSON instead.', 'warning');
    }
  };

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(AI_SYSTEM_PROMPT);
      pushToast('AI Patch Contract prompt copied to clipboard', 'success');
    } catch {
      pushToast('Could not copy prompt automatically.', 'warning');
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? '');
      setRawJson(text);
      handlePreview(text);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="stack">
      {/* Backup & Export/Import Bar */}
      <div className="card card-hero">
        <div className="section-header" style={{ flexWrap: 'wrap' }}>
          <div>
            <div className="section-title">
              <Bot size={16} color="var(--accent-cyan)" />
              AI Agent Patch Bridge &amp; JSON Backup
            </div>
            <div className="section-sub">
              Paste proposed changes from any AI, inspect field-by-field diffs, and apply or reject with full audit logging
            </div>
          </div>
          <span className="pill emerald">
            <ShieldCheck size={11} /> Sensitive Data Guard Active
          </span>
        </div>

        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          <button type="button" className="btn sm primary" onClick={handleDownloadJson}>
            <Download size={13} /> Export Full JSON
          </button>
          <button type="button" className="btn sm" onClick={handleCopyJson}>
            <ClipboardCopy size={13} /> Copy State JSON
          </button>
          <button type="button" className="btn sm" onClick={() => fileInputRef.current?.click()}>
            <Upload size={13} /> Import JSON File
          </button>
          <button type="button" className="btn sm" onClick={handleCopyPrompt}>
            <Sparkles size={13} /> Copy AI Prompt &amp; Schema
          </button>
          {canUndoLastAgentPatch && (
            <button type="button" className="btn sm danger" onClick={undoLastAgentPatch}>
              <RotateCcw size={13} /> Undo Last Patch
            </button>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={handleFileUpload}
          />
        </div>
      </div>

      {/* Paste AI JSON Proposal */}
      <div className="card">
        <div className="section-header" style={{ flexWrap: 'wrap' }}>
          <div className="section-title">
            <FileJson size={15} color="var(--accent-indigo)" />
            Paste AI Proposed JSON Patch (or Full Backup)
          </div>
          <button
            type="button"
            className="btn sm"
            onClick={() => {
              setRawJson(EXAMPLE_AI_PATCH);
              handlePreview(EXAMPLE_AI_PATCH);
            }}
          >
            Load Example Patch
          </button>
        </div>

        <textarea
          className="textarea mono"
          style={{ minHeight: 150, fontSize: 12 }}
          placeholder='Paste JSON patch block ({ "sourceAgent": "...", "operations": [...] }) or full backup JSON here...'
          value={rawJson}
          onChange={(e) => setRawJson(e.target.value)}
        />

        <div className="row-between" style={{ marginTop: 10, flexWrap: 'wrap', gap: 8 }}>
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            Blocks account numbers, card numbers, SSNs/EINs, routing numbers &amp; credentials automatically.
          </span>
          <div className="row">
            {rawJson && (
              <button
                type="button"
                className="btn sm"
                onClick={() => {
                  setRawJson('');
                  setPreview(null);
                  setDiffItems([]);
                }}
              >
                Clear
              </button>
            )}
            <button type="button" className="btn primary sm" onClick={() => handlePreview()}>
              Preview Diff
            </button>
          </div>
        </div>

        {/* Security / Validation Error Box */}
        {preview && !preview.ok && (
          <div
            style={{
              marginTop: 12,
              padding: 12,
              borderRadius: 13,
              background: 'rgba(251, 113, 133, 0.12)',
              border: '1px solid rgba(251, 113, 133, 0.45)',
              color: 'var(--accent-rose)',
              fontSize: 12,
            }}
          >
            <div className="row" style={{ fontWeight: 750, marginBottom: 4 }}>
              <ShieldAlert size={16} /> {preview.error}
            </div>
            {preview.violations && preview.violations.length > 0 && (
              <ul style={{ margin: '6px 0 0 18px', padding: 0 }}>
                {preview.violations.map((v, i) => (
                  <li key={i}>
                    <span className="mono">{v.path || 'root'}</span>: {v.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Diff Preview Panel */}
      {preview && preview.ok && (
        <div className="card" style={{ borderColor: 'var(--border-accent)' }}>
          <div className="section-header" style={{ flexWrap: 'wrap' }}>
            <div>
              <div className="section-title">
                Diff Preview — {preview.sourceAgent}
              </div>
              <div className="section-sub">{preview.summary}</div>
            </div>
            <div className="row">
              <button type="button" className="btn sm danger" onClick={handleReject}>
                <X size={13} /> Reject
              </button>
              <button type="button" className="btn sm emerald" onClick={handleApply}>
                <Check size={13} /> Apply Selected ({diffItems.filter((d) => d.selected && !d.warning).length})
              </button>
            </div>
          </div>

          <div className="stack-sm">
            {diffItems.map((item) => (
              <div
                key={item.diffId}
                style={{
                  padding: '10px 12px',
                  borderRadius: 13,
                  background: 'var(--bg-input)',
                  border: `1px solid ${
                    item.warning
                      ? 'rgba(251, 191, 36, 0.4)'
                      : item.action === 'add'
                        ? 'rgba(52, 211, 153, 0.4)'
                        : item.action === 'delete'
                          ? 'rgba(251, 113, 133, 0.45)'
                          : 'rgba(34, 211, 238, 0.4)'
                  }`,
                }}
              >
                <div className="row-between" style={{ marginBottom: 6 }}>
                  <label className="row" style={{ cursor: item.warning ? 'not-allowed' : 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={item.selected}
                      disabled={Boolean(item.warning)}
                      onChange={() => toggleItem(item.diffId)}
                    />
                    <span
                      className={`pill ${
                        item.action === 'add' ? 'emerald' : item.action === 'delete' ? 'rose' : 'amber'
                      }`}
                    >
                      {item.action.toUpperCase()}
                    </span>
                    <strong style={{ fontSize: 13 }}>{item.entityLabel}</strong>
                  </label>
                  <span className="pill">{item.entityType}</span>
                </div>

                {item.warning ? (
                  <div style={{ fontSize: 12, color: 'var(--accent-amber)' }}>{item.warning}</div>
                ) : (
                  <div className="stack-sm" style={{ gap: 4 }}>
                    {item.changes.map((c, idx) => (
                      <div key={idx} className="row" style={{ fontSize: 12, flexWrap: 'wrap' }}>
                        <span className="mono" style={{ color: 'var(--text-muted)' }}>
                          {c.field}:
                        </span>
                        <span style={{ color: 'var(--accent-rose)', textDecoration: item.action === 'modify' ? 'line-through' : 'none' }}>
                          {c.before}
                        </span>
                        <span style={{ color: 'var(--text-muted)' }}>→</span>
                        <strong style={{ color: 'var(--accent-emerald)' }}>{c.after}</strong>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Where Other AIs Can Read & Edit */}
      <div className="card">
        <div className="section-title" style={{ marginBottom: 6 }}>
          <FolderGit2 size={15} color="var(--accent-cyan)" />
          Multi-AI Access Locations
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
          <div>
            • <strong>App Source Code:</strong> <span className="mono">bills-tracker/src/</span> in this GitHub repository
          </div>
          <div>
            • <strong>AI Patch Contract &amp; Schema:</strong>{' '}
            <span className="mono">bills-tracker/AGENTS.md</span>,{' '}
            <span className="mono">bills-tracker/data/schema.json</span>, and{' '}
            <span className="mono">bills-tracker/data/sample-patch.json</span>
          </div>
          <div>
            • <strong>Your Live Device Data:</strong> Stored privately on-device in IndexedDB (
            <span className="mono">ledger-duo-db</span>). Export JSON above to hand a snapshot to Claude, ChatGPT, or
            Cursor, then paste their JSON patch back here to preview and apply safely.
          </div>
        </div>
      </div>

      {/* Agent Change Audit Log */}
      <div className="card">
        <div className="section-header">
          <div className="section-title">
            <History size={15} color="var(--accent-indigo)" />
            Agent Change Audit Log
          </div>
          <span className="pill">{state.agentChangeLog.length} logged</span>
        </div>

        {state.agentChangeLog.length === 0 ? (
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Every applied, rejected, or rolled-back AI proposal will appear here with timestamps and change summaries.
          </div>
        ) : (
          <div className="stack-sm">
            {state.agentChangeLog.map((entry) => (
              <div
                key={entry.id}
                style={{
                  padding: '9px 11px',
                  borderRadius: 12,
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div className="row-between" style={{ marginBottom: 4 }}>
                  <div className="row" style={{ gap: 6 }}>
                    <CheckCircle2
                      size={14}
                      color={
                        entry.status === 'applied'
                          ? 'var(--accent-emerald)'
                          : entry.status === 'rejected'
                            ? 'var(--accent-rose)'
                            : 'var(--accent-amber)'
                      }
                    />
                    <strong style={{ fontSize: 13 }}>{entry.sourceAgent}</strong>
                    <span
                      className={`pill ${
                        entry.status === 'applied'
                          ? 'emerald'
                          : entry.status === 'rejected'
                            ? 'rose'
                            : 'amber'
                      }`}
                    >
                      {entry.status}
                    </span>
                  </div>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    {new Date(entry.timestamp).toLocaleString()}
                  </span>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{entry.summary}</div>
                {entry.diffSummary.length > 0 && (
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                    {entry.diffSummary.join(' · ')}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
