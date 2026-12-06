import { useCallback, useEffect, useState } from 'react';
import { ActionButton, Modal } from '@ui/index.js';
import { POLL_MS } from '../../pollInterval.js';
import styles from './MonitorButton.module.css';

// How much each app has reported to POST /track: one row per app, busiest
// first, with what it reported underneath. Polls like the hooks panel does —
// only while the modal is open — and the button beside the close button asks
// again straight away.

function ago(iso) {
  if (!iso) return '—';
  const seconds = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

export default function MonitorButton() {
  const [open, setOpen] = useState(false);
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState(null);

  const [loading, setLoading] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    return fetch('/api/track', { cache: 'no-store' })
      .then((res) => {
        if (!res.ok) throw new Error(String(res.status));
        return res.json();
      })
      .then((json) => {
        setSummary(json);
        setError(null);
      })
      .catch(() => setError('Could not load the tracking summary.'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    load();
    const id = setInterval(load, POLL_MS);
    return () => clearInterval(id);
  }, [open, load]);

  const refresh = (
    <button
      type="button"
      className={styles.refresh}
      onClick={load}
      disabled={loading}
      aria-label="Refresh"
      title={loading ? 'Refreshing…' : 'Refresh'}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M20 12a8 8 0 1 1-2.34-5.66" />
        <path d="M20 4v5h-5" />
      </svg>
    </button>
  );

  const apps = summary?.apps ?? [];
  const sum = (key) => apps.reduce((total, entry) => total + entry[key], 0);

  return (
    <>
      <ActionButton tooltip="Monitor" ariaLabel="Show tracking by app" onClick={() => setOpen(true)}>
        <svg viewBox="0 0 24 24">
          <path d="M4 20V10" />
          <path d="M10 20V4" />
          <path d="M16 20v-7" />
          <path d="M22 20H2" />
        </svg>
      </ActionButton>
      <Modal isOpen={open} onClose={() => setOpen(false)} title="Monitor" closeOnOverlay className={styles.wide} headerActions={refresh}>
        {error && <p className={styles.note}>{error}</p>}
        {!error && !summary && <p className={styles.note}>Loading…</p>}
        {!error && summary && apps.length === 0 && (
          <p className={styles.note}>No app has reported anything in the last {summary.days} days.</p>
        )}
        {!error && summary && apps.length > 0 && (
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">App</th>
                <th scope="col" className={styles.number}>Today</th>
                <th scope="col" className={styles.number}>7 days</th>
                <th scope="col" className={styles.number}>{summary.days} days</th>
                <th scope="col" className={styles.number}>Last</th>
              </tr>
            </thead>
            <tbody>
              {apps.map((entry) => (
                <tr key={entry.app}>
                  <td>
                    <div className={styles.app}>{entry.app}</div>
                    <div className={styles.actions}>
                      {entry.actions.map(({ action, count }) => (
                        <span key={action} className={styles.action}>
                          {action} {count}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className={styles.number}>{entry.today}</td>
                  <td className={styles.number}>{entry.week}</td>
                  <td className={styles.number}>{entry.total}</td>
                  <td className={styles.number} title={entry.last ?? undefined}>{ago(entry.last)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>{apps.length} {apps.length === 1 ? 'app' : 'apps'}</td>
                <td className={styles.number}>{sum('today')}</td>
                <td className={styles.number}>{sum('week')}</td>
                <td className={styles.number}>{summary.total}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        )}
      </Modal>
    </>
  );
}
