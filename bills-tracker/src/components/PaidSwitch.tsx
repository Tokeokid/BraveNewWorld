import React from 'react';
import { Check } from 'lucide-react';

interface PaidSwitchProps {
  checked: boolean;
  onChange: (nextChecked: boolean) => void;
  label?: string;
}

/**
 * Renders a native `<input type="checkbox" switch>` directly inside a `<label>`
 * so iOS Safari 17.4+ triggers authentic Taptic Engine haptics on user tap,
 * while rendering our custom animated neon switch + check visuals on top.
 *
 * When wrapped in Capacitor, `toggleBillPaid` invokes Capacitor Haptics via `src/platform/haptics.ts`.
 */
export const PaidSwitch: React.FC<PaidSwitchProps> = ({ checked, onChange, label = 'Mark paid' }) => {
  // React 18 doesn't include Safari's boolean `switch` attribute in its JSX types yet.
  const switchAttr = { switch: '' } as Record<string, string>;

  return (
    <label
      className={`paid-switch-wrap ${checked ? 'checked' : ''}`}
      onClick={(e) => e.stopPropagation()}
      aria-label={label}
    >
      <input
        type="checkbox"
        className="paid-switch-native"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        {...switchAttr}
      />
      <span className="paid-switch-track" aria-hidden="true">
        <span className="paid-switch-thumb">{checked ? <Check size={14} strokeWidth={3} /> : null}</span>
      </span>
    </label>
  );
};
