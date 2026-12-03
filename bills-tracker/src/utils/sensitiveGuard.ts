export interface SensitiveViolation {
  path: string;
  reason: string;
}

export interface SensitiveCheckResult {
  ok: boolean;
  violations: SensitiveViolation[];
}

const BANNED_KEY_PATTERNS: Array<{ regex: RegExp; label: string }> = [
  { regex: /account[_\s-]?num(ber)?|acct[_\s-]?num(ber)?|bank[_\s-]?acct/i, label: 'Account numbers are not allowed' },
  { regex: /card[_\s-]?num(ber)?|\bpan\b|primary[_\s-]?account/i, label: 'Card numbers are not allowed' },
  { regex: /\b(cvv|cvc|cvv2|cid|security[_\s-]?code)\b/i, label: 'Card security codes are not allowed' },
  { regex: /\b(ssn|social[_\s-]?security|tax[_\s-]?id|tin|ein|itin)\b/i, label: 'Tax IDs / SSNs are not allowed' },
  { regex: /routing[_\s-]?num(ber)?|\baba\b|\biban\b|\bswift\b/i, label: 'Bank routing / IBAN numbers are not allowed' },
  { regex: /(password|passcode|passwd|\bpin\b|secret|api[_\s-]?key|access[_\s-]?token|credentials|login[_\s-]?id)/i, label: 'Credentials, PINs, and secrets are not allowed' },
];

const SSN_REGEX = /\b(?!000|666|9\d{2})\d{3}-\d{2}-\d{4}\b/;
const EIN_REGEX = /\b\d{2}-\d{7}\b/;
const CARD_CANDIDATE_REGEX = /(?<!\d)(?:\d[ -]?){13,19}(?!\d)/g;
const LABELED_SENSITIVE_REGEX = /\b(acct|account|routing|aba|ssn|tin|ein|cvv|cvc|pin|password|passcode|card\s*#|card\s*no)\s*[:#=-]?\s*[A-Za-z0-9*-]{3,}/i;
const RAW_LONG_DIGITS_REGEX = /(?<!\d)\d{9,}(?!\d)/;

// Safe metadata keys that legitimately contain timestamps or structured IDs
const SAFE_ID_OR_DATE_KEYS = new Set([
  'id',
  'billId',
  'sourceId',
  'paydayOverrideId',
  'paidAt',
  'archivedAt',
  'timestamp',
  'updatedAt',
  'targetDate',
  'anchorDate',
  'dateIso',
  'monthKey',
  'activeMonth',
]);

function passesLuhn(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let digit = digits.charCodeAt(i) - 48;
    if (digit < 0 || digit > 9) return false;
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

function isIsoDateOrAppId(value: string): boolean {
  // ISO 8601 date/time or UUID or app-generated id prefix like "bill-..." / "log-..."
  if (/^\d{4}-\d{2}(-\d{2})?(T\d{2}:\d{2}:\d{2}(\.\d+)?Z?)?$/.test(value)) return true;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) return true;
  if (/^(bill|inc|goal|log|pay|patch|op|sample)-[a-z0-9_-]+$/i.test(value)) return true;
  return false;
}

function inspectString(value: string, keyName: string, path: string, violations: SensitiveViolation[]): void {
  const trimmed = value.trim();
  if (!trimmed) return;

  if (SAFE_ID_OR_DATE_KEYS.has(keyName) && isIsoDateOrAppId(trimmed)) {
    return;
  }

  if (SSN_REGEX.test(trimmed)) {
    violations.push({ path, reason: 'Detected SSN-formatted tax ID (XXX-XX-XXXX), which is blocked.' });
    return;
  }

  if (EIN_REGEX.test(trimmed)) {
    violations.push({ path, reason: 'Detected EIN-formatted tax ID (XX-XXXXXXX), which is blocked.' });
    return;
  }

  // Check card number candidates (13-19 digits with optional spaces/dashes)
  const cardMatches = trimmed.match(CARD_CANDIDATE_REGEX);
  if (cardMatches) {
    for (const candidate of cardMatches) {
      const digitsOnly = candidate.replace(/\D/g, '');
      if (digitsOnly.length >= 13 && digitsOnly.length <= 19) {
        if (passesLuhn(digitsOnly) || digitsOnly.length === 15 || digitsOnly.length === 16) {
          violations.push({
            path,
            reason: 'Detected a payment card / account number sequence (13–19 digits), which is blocked.',
          });
          return;
        }
      }
    }
  }

  if (LABELED_SENSITIVE_REGEX.test(trimmed)) {
    violations.push({
      path,
      reason: 'Detected labeled account, routing, card, tax ID, or credential text, which is blocked.',
    });
    return;
  }

  // Block raw 9+ consecutive digit sequences (e.g., routing/account numbers) outside safe ID fields
  if (!SAFE_ID_OR_DATE_KEYS.has(keyName) && RAW_LONG_DIGITS_REGEX.test(trimmed)) {
    violations.push({
      path,
      reason: 'Detected a 9+ digit number sequence resembling a bank account or routing number, which is blocked.',
    });
  }
}

function walkValue(value: unknown, keyName: string, path: string, violations: SensitiveViolation[], depth: number): void {
  if (depth > 25 || value === null || value === undefined) return;

  if (typeof value === 'string') {
    inspectString(value, keyName, path, violations);
    return;
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return;
    const asInt = Math.trunc(Math.abs(value));
    if (asInt >= 100_000_000 && !SAFE_ID_OR_DATE_KEYS.has(keyName)) {
      violations.push({
        path,
        reason: 'Detected a 9+ digit numeric identifier resembling an account, routing, or card number.',
      });
    }
    return;
  }

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      walkValue(value[i], keyName, `${path}[${i}]`, violations, depth + 1);
    }
    return;
  }

  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const childPath = path ? `${path}.${k}` : k;
      for (const banned of BANNED_KEY_PATTERNS) {
        if (banned.regex.test(k)) {
          violations.push({
            path: childPath,
            reason: `${banned.label} (field "${k}").`,
          });
        }
      }
      walkValue(v, k, childPath, violations, depth + 1);
    }
  }
}

/**
 * Validates any payload (form input, AI patch, or JSON backup import) to ensure no
 * account numbers, card numbers, credentials, or tax IDs enter the app or IndexedDB.
 */
export function checkForSensitiveData(payload: unknown): SensitiveCheckResult {
  const violations: SensitiveViolation[] = [];
  walkValue(payload, '', '', violations, 0);
  return {
    ok: violations.length === 0,
    violations,
  };
}
