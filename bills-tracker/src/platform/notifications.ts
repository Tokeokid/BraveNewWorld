import type { BillItem } from '../types/ledger';

/**
 * Isolated Notifications Bridge for Ledger Duo.
 *
 * Web / PWA:
 *   - Uses Web Notification API when granted (supported on iOS 16.4+ when installed to Home Screen).
 *   - Always powers in-app due-soon banners regardless of OS notification permission.
 *
 * Capacitor Native iOS Upgrade:
 *   - Detects `window.Capacitor.Plugins.LocalNotifications` so scheduling native iOS
 *     due-date reminders swaps in without changing UI code.
 */

interface CapacitorLocalNotifications {
  requestPermissions?: () => Promise<{ display: string }>;
  schedule?: (opts: { notifications: Array<{ id: number; title: string; body: string; schedule: { at: Date } }> }) => Promise<void>;
}

interface CapacitorWindow extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: {
      LocalNotifications?: CapacitorLocalNotifications;
    };
  };
}

export function isNativeNotificationsAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as CapacitorWindow).Capacitor;
  return Boolean(cap?.isNativePlatform?.() && cap?.Plugins?.LocalNotifications);
}

export function getWebNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return window.Notification.permission;
}

export async function requestNotificationPermission(): Promise<'granted' | 'denied' | 'unsupported'> {
  if (typeof window === 'undefined') return 'unsupported';

  const capNotif = (window as CapacitorWindow).Capacitor?.Plugins?.LocalNotifications;
  if (capNotif?.requestPermissions) {
    const res = await capNotif.requestPermissions();
    return res.display === 'granted' ? 'granted' : 'denied';
  }

  if (!('Notification' in window)) return 'unsupported';
  try {
    const perm = await window.Notification.requestPermission();
    return perm === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'unsupported';
  }
}

export async function notifyDueSoonBills(bills: BillItem[], dueSoonDays: number): Promise<boolean> {
  if (bills.length === 0 || typeof window === 'undefined') return false;

  const capNotif = (window as CapacitorWindow).Capacitor?.Plugins?.LocalNotifications;
  if (capNotif?.schedule) {
    try {
      await capNotif.schedule({
        notifications: bills.slice(0, 10).map((b, idx) => ({
          id: 1000 + idx,
          title: `Due soon: ${b.name}`,
          body: `$${b.amountDue.toFixed(2)} due on day ${b.dueDay}`,
          schedule: { at: new Date(Date.now() + 2000 + idx * 500) },
        })),
      });
      return true;
    } catch {
      return false;
    }
  }

  if ('Notification' in window && window.Notification.permission === 'granted') {
    const total = bills.reduce((sum, b) => sum + Math.max(0, b.amountDue - b.paidAmount), 0);
    new window.Notification('Ledger Duo — Bills Due Soon', {
      body: `${bills.length} bill${bills.length === 1 ? '' : 's'} due within ${dueSoonDays} days ($${total.toFixed(2)} remaining).`,
      icon: './icons/icon-192.png',
    });
    return true;
  }

  return false;
}
