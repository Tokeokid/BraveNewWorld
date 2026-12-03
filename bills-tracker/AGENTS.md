# Ledger Duo — AI Agent Guide

This folder (`bills-tracker/`) contains the **Ledger Duo** personal bills & expense tracker PWA.

## Where Things Live
- **UI & Pages:** `bills-tracker/src/pages/` (all 10 pages)
- **Financial & Security Engines:**
  - `bills-tracker/src/utils/paydayEngine.ts` — Payday scheduling, nearest-payday auto-assignment, late-payday detection, cash-flow forecast
  - `bills-tracker/src/utils/loanCalculator.ts` — Standard amortization, Avalanche vs Snowball comparison (blank loan fields stay blank)
  - `bills-tracker/src/utils/ledgerEngine.ts` — Safe-to-spend, monthly rollover, category YTD stats, variable estimates, bill change alerts
  - `bills-tracker/src/utils/agentDiffEngine.ts` — JSON patch parser, diff generator, and applier
  - `bills-tracker/src/utils/sensitiveGuard.ts` — Blocks account numbers, card numbers, SSNs/EINs, routing numbers, CVVs, and credentials
- **Native / Platform Bridges:**
  - `bills-tracker/src/platform/haptics.ts` — iOS Safari `<input type="checkbox" switch>` haptic trick + Capacitor Haptics hook
  - `bills-tracker/src/platform/notifications.ts` — Web Notification API + Capacitor LocalNotifications hook
  - `bills-tracker/src/platform/storage.ts` — IndexedDB persistence (`ledger-duo-db`)
- **AI Patch Contract:**
  - `bills-tracker/data/schema.json`
  - `bills-tracker/data/sample-patch.json`

## Proposing Data Updates as an AI
1. Ask the user to export their current state JSON from the **Agents** page.
2. Produce a patch JSON matching `bills-tracker/data/schema.json` (never invent missing loan fields and never include account numbers, card numbers, SSNs/tax IDs, or credentials).
3. The user pastes your JSON block into the **Agents** page, previews the field-by-field diff, and applies or rejects it.
