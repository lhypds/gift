import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActionButton, Modal } from '@ui/index.js';
import { POLL_MS } from '../../pollInterval.js';
import styles from './MonitorButton.module.css';

// What each app has reported to POST /track, in two panes. On the left the
// apps, busiest first, one of them selected; on the right that app's counts,
// its actions, and what the selected action's count is made of — which pages
// an "open" opened, and from which address. The last button, "ip source", adds
// the app's events up by the address they came from instead. Polls like the hooks panel does — only while the modal is
// open — and the button beside the close button asks again straight away.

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

// One event's info on one line: the page it came from is already the heading
// of its own list, so what is left is what only this event said.
function infoText(info) {
  if (info === null || info === undefined) return '';
  if (typeof info !== 'object' || Array.isArray(info)) return JSON.stringify(info);
  const { host, path, ...rest } = info;
  const page = `${typeof host === 'string' ? host : ''}${typeof path === 'string' ? path : ''}`;
  const others = Object.entries(rest).map(
    ([key, value]) => `${key}=${typeof value === 'string' ? value : JSON.stringify(value)}`,
  );
  return [page, ...others].filter(Boolean).join('  ');
}

function Details({ details, error, onIgnore }) {
  if (error) return <p className={styles.note}>{error}</p>;
  if (!details) return <p className={styles.note}>Loading…</p>;
  if (details.total === 0) return <p className={styles.note}>Nothing in the last {details.days} days.</p>;
  return (
    <>
      {details.fields.map(({ field, distinct, values }) => (
        <div key={field} className={styles.field}>
          <div className={styles.fieldName}>
            {field}
            {distinct > values.length && ` (top ${values.length} of ${distinct})`}
          </div>
          <ul className={styles.values}>
            {values.map(({ value, count, last }) => (
              <li key={value}>
                <span className={styles.value} title={value}>{value}</span>
                <span className={styles.count}>{count}</span>
                <span className={styles.when} title={last ?? undefined}>{ago(last)}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div className={styles.field}>
        <div className={styles.fieldName}>
          {details.events.length < details.total
            ? `latest ${details.events.length} of ${details.total}`
            : 'events'}
        </div>
        <ul className={styles.values}>
          {details.events.map((event, index) => (
            // Events have no id of their own; the list is replaced whole on each load.
            // eslint-disable-next-line react/no-array-index-key
            <li key={index}>
              <span className={styles.value} title={JSON.stringify(event.info)}>{infoText(event.info) || '—'}</span>
              <Address from={event.from} onIgnore={onIgnore} />
              <span className={styles.when} title={event.at ?? undefined}>{ago(event.at)}</span>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

// An address, with a × that shows when it is pointed at: pressing it adds the
// address to the track_ignore setting, and its events leave every count.
function Address({ from, onIgnore }) {
  if (!from) return <span className={styles.from}>—</span>;
  return (
    <span className={styles.from}>
      {from}
      <button
        type="button"
        className={styles.ignore}
        aria-label={`Ignore ${from}`}
        title={`Ignore events from ${from}`}
        onClick={() => onIgnore(from)}
      >
        ×
      </button>
    </span>
  );
}

// What the "ip source" button is picked as: not an action any app could
// report, since a label cannot be empty.
const SOURCES = '';

// One app's events by the address they came from, most first.
function Sources({ sources, error, onIgnore }) {
  if (error) return <p className={styles.note}>{error}</p>;
  if (!sources) return <p className={styles.note}>Loading…</p>;
  if (sources.total === 0) return <p className={styles.note}>Nothing in the last {sources.days} days.</p>;
  return (
    <div className={styles.field}>
      <div className={styles.fieldName}>
        {sources.sources.length} {sources.sources.length === 1 ? 'address' : 'addresses'}, {sources.total} events
      </div>
      <ul className={styles.values}>
        {sources.sources.map(({ from, count, last, actions }) => (
          <li key={from ?? ''}>
            <Address from={from} onIgnore={onIgnore} />
            <span className={styles.value}>
              {actions.map((item) => `${item.action} ${item.count}`).join('  ')}
            </span>
            <span className={styles.count}>{count}</span>
            <span className={styles.when} title={last ?? undefined}>{ago(last)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function MonitorButton() {
  const [open, setOpen] = useState(false);
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  // What was chosen, by name. Until something is — or once it is gone from the
  // summary — the first app and its most reported action stand in.
  const [pickedApp, setPickedApp] = useState(null);
  const [pickedAction, setPickedAction] = useState(null);
  const [details, setDetails] = useState(null);
  const [detailsError, setDetailsError] = useState(null);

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

  const apps = summary?.apps ?? [];
  const current = apps.find((entry) => entry.app === pickedApp) ?? apps[0] ?? null;
  const bySource = pickedAction === SOURCES;
  const action = current && !bySource
    ? (current.actions.find((item) => item.action === pickedAction) ?? current.actions[0])?.action ?? null
    : null;
  // What the right pane is showing: one action's details, or the sources.
  const view = bySource ? SOURCES : action;
  const appName = current?.app ?? null;

  // The details are counted from the same files as the summary, so they are
  // asked for again whenever it is: a count and its breakdown that disagree
  // would be worse than either being a poll behind.
  useEffect(() => {
    if (!open || !appName || view === null) return undefined;
    let stale = false;
    const url = view === SOURCES
      ? `/api/track/sources?${new URLSearchParams({ app: appName })}`
      : `/api/track/events?${new URLSearchParams({ app: appName, action: view })}`;
    fetch(url, { cache: 'no-store' })
      .then((res) => {
        if (!res.ok) throw new Error(String(res.status));
        return res.json();
      })
      .then((json) => {
        if (stale) return;
        setDetails({ ...json, view });
        setDetailsError(null);
      })
      .catch(() => {
        if (!stale) setDetailsError('Could not load the details.');
      });
    return () => {
      stale = true;
    };
  }, [open, appName, view, summary]);

  // What is on screen belongs to another action until its own answer arrives.
  const shown = details && details.app === appName && details.view === view ? details : null;

  // Whether the right pane has more than fits. With nothing to scroll the
  // whole bar is the current position, and is drawn as one; CSS alone cannot
  // tell, so it is measured after each render that may have changed it, and
  // when the window — and with it the pane — changes size.
  const detailRef = useRef(null);
  const [overflows, setOverflows] = useState(false);
  useLayoutEffect(() => {
    const el = detailRef.current;
    if (!el) return undefined;
    const measure = () => setOverflows(el.scrollHeight > el.clientHeight);
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [open, shown, view, appName, detailsError]);

  // The × beside an address. The summary is asked for again afterwards, and
  // the details follow it, so every count drops what that address sent.
  const ignore = (ip) => {
    fetch('/api/track/ignore', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ip }),
    })
      .then((res) => {
        if (!res.ok) throw new Error(String(res.status));
        return load();
      })
      .catch(() => setDetailsError(`Could not ignore ${ip}.`));
  };

  const pickApp = (name) => {
    setPickedApp(name);
    setPickedAction(null);
    setDetailsError(null);
  };

  const pickAction = (name) => {
    setPickedAction(name);
    setDetailsError(null);
  };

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
        <div className={styles.body}>
        {error && <p className={styles.note}>{error}</p>}
        {!error && !summary && <p className={styles.note}>Loading…</p>}
        {!error && summary && apps.length === 0 && (
          <p className={styles.note}>No app has reported anything in the last {summary.days} days.</p>
        )}
        {!error && summary && current && (
          <div className={styles.panes}>
            <ul className={styles.apps} aria-label="Apps">
              {apps.map((entry) => (
                <li key={entry.app}>
                  <button
                    type="button"
                    className={styles.appButton}
                    aria-current={entry.app === appName}
                    onClick={() => pickApp(entry.app)}
                  >
                    <span className={styles.app}>{entry.app}</span>
                    <span className={styles.count}>{entry.total}</span>
                    <span className={styles.appLast} title={entry.last ?? undefined}>{ago(entry.last)}</span>
                  </button>
                </li>
              ))}
            </ul>
            <div ref={detailRef} className={styles.detail} data-overflows={overflows}>
              <dl className={styles.stats}>
                <div><dt>Today</dt><dd>{current.today}</dd></div>
                <div><dt>7 days</dt><dd>{current.week}</dd></div>
                <div><dt>{summary.days} days</dt><dd>{current.total}</dd></div>
                <div><dt>Last</dt><dd title={current.last ?? undefined}>{ago(current.last)}</dd></div>
              </dl>
              <div className={styles.actions}>
                {current.actions.map((item) => (
                  <button
                    key={item.action}
                    type="button"
                    className={styles.action}
                    aria-pressed={item.action === action}
                    onClick={() => pickAction(item.action)}
                  >
                    {item.action} {item.count}
                  </button>
                ))}
                <button
                  type="button"
                  className={`${styles.action} ${styles.sourceButton}`}
                  aria-pressed={bySource}
                  onClick={() => pickAction(SOURCES)}
                >
                  ip source
                </button>
              </div>
              {bySource
                ? <Sources sources={shown} error={detailsError} onIgnore={ignore} />
                : <Details details={shown} error={detailsError} onIgnore={ignore} />}
            </div>
          </div>
        )}
        </div>
      </Modal>
    </>
  );
}
