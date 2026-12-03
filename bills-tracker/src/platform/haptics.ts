/**
 * Isolated Haptics Bridge for Ledger Duo.
 *
 * Web / iOS Safari PWA:
 *   - iOS Safari doesn't support `navigator.vibrate`.
 *   - Safari 17.4+ triggers genuine Taptic Engine feedback when a native
 *     `<input type="checkbox" switch>` is toggled directly inside a user gesture.
 *   - Our PaidSwitch component renders a real `<input type="checkbox" switch>`
 *     under the user's tap target, and this module also provides a fallback
 *     programmatic switch trigger + `navigator.vibrate` on Android/supporting browsers.
 *
 * Capacitor Native iOS Upgrade:
 *   - When wrapped with Capacitor and `@capacitor/haptics` installed,
 *     `window.Capacitor.Plugins.Haptics` is automatically detected and used for
 *     native `impact` / `notification` / `selectionChanged` haptics.
 */

export type HapticStyle = 'light' | 'medium' | 'heavy' | 'success' | 'warning' | 'error' | 'selection';

interface CapacitorHapticsPlugin {
  impact?: (opts: { style: 'LIGHT' | 'MEDIUM' | 'HEAVY' }) => Promise<void>;
  notification?: (opts: { type: 'SUCCESS' | 'WARNING' | 'ERROR' }) => Promise<void>;
  selectionChanged?: () => Promise<void>;
}

interface CapacitorWindow extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: {
      Haptics?: CapacitorHapticsPlugin;
    };
  };
}

let enabled = true;
let hiddenSwitchLabel: HTMLLabelElement | null = null;
let hiddenSwitchInput: HTMLInputElement | null = null;

function ensureHiddenIosSwitch(): HTMLLabelElement | null {
  if (typeof document === 'undefined') return null;
  if (hiddenSwitchLabel && hiddenSwitchInput && document.body.contains(hiddenSwitchLabel)) {
    return hiddenSwitchLabel;
  }

  const label = document.createElement('label');
  label.setAttribute('aria-hidden', 'true');
  label.style.position = 'fixed';
  label.style.top = '-9999px';
  label.style.left = '-9999px';
  label.style.width = '1px';
  label.style.height = '1px';
  label.style.opacity = '0.001';
  label.style.pointerEvents = 'none';

  const input = document.createElement('input');
  input.type = 'checkbox';
  input.setAttribute('switch', '');
  input.tabIndex = -1;

  label.appendChild(input);
  document.body.appendChild(label);

  hiddenSwitchLabel = label;
  hiddenSwitchInput = input;
  return label;
}

function triggerWebSwitchHaptic(): void {
  try {
    const label = ensureHiddenIosSwitch();
    if (label) {
      label.click();
    }
  } catch {
    // Ignore on non-supporting platforms
  }
}

export function setHapticsEnabled(next: boolean): void {
  enabled = next;
}

export function isCapacitorHapticsAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as CapacitorWindow).Capacitor;
  return Boolean(cap?.isNativePlatform?.() && cap?.Plugins?.Haptics);
}

export function triggerHaptic(style: HapticStyle = 'medium', skipSwitchTrick = false): void {
  if (!enabled || typeof window === 'undefined') return;

  const capHaptics = (window as CapacitorWindow).Capacitor?.Plugins?.Haptics;
  if (capHaptics) {
    try {
      if (style === 'success' || style === 'warning' || style === 'error') {
        void capHaptics.notification?.({ type: style.toUpperCase() as 'SUCCESS' | 'WARNING' | 'ERROR' });
        return;
      }
      if (style === 'selection') {
        void capHaptics.selectionChanged?.();
        return;
      }
      void capHaptics.impact?.({ style: style.toUpperCase() as 'LIGHT' | 'MEDIUM' | 'HEAVY' });
      return;
    } catch {
      // Fall through to web fallback
    }
  }

  // Android / Chrome Vibration API fallback
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    const pattern =
      style === 'success'
        ? [12, 35, 18]
        : style === 'warning'
          ? [18, 40, 18]
          : style === 'error'
            ? [30, 35, 30]
            : style === 'heavy'
              ? [22]
              : style === 'light' || style === 'selection'
                ? [8]
                : [14];
    try {
      navigator.vibrate(pattern);
      return;
    } catch {
      // Fall through to iOS Safari switch trick
    }
  }

  // iOS Safari native <input type="checkbox" switch> haptic trick
  if (!skipSwitchTrick) {
    triggerWebSwitchHaptic();
  }
}
