# Ledger Duo — Personal Bills & Cash-Flow Tracker (PWA)

Phone-first personal bills, loans, paydays, and cash-flow tracker built as an iPhone PWA for **iPhone Duo** (5.4" folded outer screen + 7.6" unfolded near-square inner screen) and structured to wrap cleanly with **Capacitor** for native iOS haptics and notifications.

---

## 1. Run Locally

Requires Node.js 20+.

```bash
cd bills-tracker
npm install
npm run dev
```

Open `http://127.0.0.1:5173` in your browser.

To run unit tests and build for production:

```bash
npm test
npm run build
npm run preview
```

---

## 2. Add to Home Screen on iPhone (Safari PWA)

iOS Safari installs PWAs from any **HTTPS** origin (for example, your private hosted URL or a local HTTPS tunnel like Tailscale Serve / Cloudflare Tunnel):

1. Open the app URL in **Safari** on your iPhone (not an in-app browser).
2. Tap the **Share** button (square with up arrow).
3. Scroll down and tap **Add to Home Screen**.
4. Confirm the name (**Ledger Duo**) and tap **Add**.
5. Launch from your Home Screen icon for full-screen standalone mode, offline Service Worker caching, and iOS `<input type="checkbox" switch>` haptic feedback when toggling bills paid.

---

## 3. Wrap as a Native iOS App with Capacitor

The app builds to a static `dist/` bundle and already includes `capacitor.config.ts` plus isolated platform bridges in `src/platform/`:
- `src/platform/haptics.ts` — automatically upgrades from the iOS Safari switch-input haptic trick to native `@capacitor/haptics` when running inside Capacitor.
- `src/platform/notifications.ts` — automatically upgrades from Web Notifications to native `@capacitor/local-notifications` when running inside Capacitor.

### Step-by-step Capacitor iOS wrap (on macOS with Xcode installed)

```bash
cd bills-tracker

# 1. Install Capacitor core, CLI, iOS platform, and native plugins
npm install @capacitor/core @capacitor/ios @capacitor/haptics @capacitor/local-notifications
npm install -D @capacitor/cli

# 2. Build the web bundle
npm run build

# 3. Generate the native iOS Xcode project (uses capacitor.config.ts)
npx cap add ios

# 4. Sync web assets & native plugins into the iOS project
npm run cap:sync

# 5. Open in Xcode to sign and deploy to your iPhone
npm run cap:open
```

Whenever you update the web code later, run `npm run cap:sync` and rebuild in Xcode.

---

## 4. Multi-AI Access (Code, Data & Patch Bridge)

Other AIs (Claude, ChatGPT, Cursor, etc.) can inspect or help update Ledger Duo in two ways:

1. **Code & Contract in Git:**
   - Source code: `bills-tracker/src/`
   - AI guide: `bills-tracker/AGENTS.md`
   - Patch JSON Schema: `bills-tracker/data/schema.json`
   - Example patch: `bills-tracker/data/sample-patch.json`
2. **Live Data via the Agents Page:**
   - Open the **Agents** page in the app and tap **Export Full JSON** (or **Copy State JSON**) plus **Copy AI Prompt & Schema**.
   - Share that snapshot with any AI and ask for a JSON patch block.
   - Paste the AI's JSON response back into the **Agents** page -> **Preview Diff** -> selectively accept or reject changes, with every batch logged (and undoable).

---

## 5. Data Privacy & Security

- **Local-first storage:** All ledger state persists locally on-device in **IndexedDB** (`ledger-duo-db`), with JSON export/import for backups.
- **No bank linking or logins:** Never connects to financial institutions or third-party servers.
- **Sensitive Data Guard (`src/utils/sensitiveGuard.ts`):** Automatically inspects every form edit, AI patch, and JSON import and rejects account numbers, credit/debit card numbers (13–19 digits / Luhn), SSNs (`XXX-XX-XXXX`), EINs (`XX-XXXXXXX`), routing numbers, CVVs, and passwords/tokens before anything is stored.
- **Loans stay honest:** Loan balance, APR, and minimum payment fields remain blank unless you enter them; the payoff calculator never invents missing numbers and labels every output as an estimate, not financial advice.
