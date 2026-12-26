import { ActionButton } from '@ui/index.js';

// Shown while the dashboard is locked. `open` is this browser having given the
// password: pressing the button then locks it again.
export default function LockButton({ open, onClick }) {
  const label = open ? 'Lock' : 'Locked';
  return (
    <ActionButton tooltip={label} ariaLabel={label} onClick={onClick}>
      <svg viewBox="0 0 24 24">
        <rect x="5" y="11" width="14" height="10" />
        <path d={open ? 'M8 11V7a4 4 0 0 1 7.5-2' : 'M8 11V7a4 4 0 0 1 8 0v4'} />
      </svg>
    </ActionButton>
  );
}
