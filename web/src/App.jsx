import { useCallback, useEffect, useRef, useState } from 'react';
import Event from './components/Event/Event.jsx';
import Notification from './components/Notification/Notification.jsx';
import NotifyExample from './components/Notification/NotifyExample.jsx';
import Detail from './components/Event/Detail/Detail.jsx';
import EmptyState from './components/EmptyState/EmptyState.jsx';
import RefreshButton from './components/RefreshButton/RefreshButton.jsx';
import InfoButton from './components/InfoButton/InfoButton.jsx';
import LockButton from './components/LockButton/LockButton.jsx';
import PasswordForm from './components/PasswordForm/PasswordForm.jsx';
import MonitorButton from './components/MonitorButton/MonitorButton.jsx';
import { ScrollArea } from '@ui/index.js';
import { POLL_MS } from './pollInterval.js';

// One list for all four triggers, newest first: a webhook delivery, a clipboard
// change, a page that came back different and a file that was written are the
// same kind of thing here — something happened, and these hooks ran.
//
// When the server is locked (`password` set in config.json) the list is only
// given to a browser that has entered the password, and a lock button sits at
// the top right: it locks this browser again.

function post(path, body) {
  return fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export default function App() {
  const [data, setData] = useState(null);
  // Locked, and this browser has not given the password.
  const [shut, setShut] = useState(false);
  const passwordRef = useRef(null);
  const [refreshing, setRefreshing] = useState(false);
  const [selected, setSelected] = useState(null);
  const [cursor, setCursor] = useState(null);
  const cancelledRef = useRef(false);

  const load = useCallback(() => {
    setRefreshing(true);
    return fetch('/api/status')
      .then((res) => {
        if (res.status === 401) return { shut: true };
        if (!res.ok) throw new Error(`status ${res.status}`);
        return res.json();
      })
      .then((json) => {
        if (cancelledRef.current) return;
        setShut(Boolean(json.shut));
        setData(json.shut ? null : json);
        if (json.shut) setSelected(null);
      })
      .catch(() => {
        /* transient network error — the next poll tries again */
      })
      .finally(() => {
        if (!cancelledRef.current) setRefreshing(false);
      });
  }, []);

  useEffect(() => {
    cancelledRef.current = false;
    load();
    const id = setInterval(load, POLL_MS);
    return () => {
      cancelledRef.current = true;
      clearInterval(id);
    };
  }, [load]);

  /** Resolves to what went wrong, or to nothing when the password was right. */
  const enter = useCallback((password) => (
    post('/api/login', { password })
      .then((res) => {
        if (res.ok) return load().then(() => '');
        if (res.status === 401) return 'Wrong password.';
        if (res.status === 429) return 'Too many attempts. Try again in a minute.';
        return 'That did not work. Try again.';
      })
      .catch(() => 'The server could not be reached.')
  ), [load]);

  // The × on a notification. It leaves the list at once; the reload after
  // shows what the server ended up with, so one that could not be removed
  // comes back.
  const dismiss = useCallback((id) => {
    setData((current) => (current?.notifications
      ? { ...current, notifications: current.notifications.filter((n) => n.id !== id) }
      : current));
    fetch(`/api/notifications/${encodeURIComponent(id)}`, { method: 'DELETE' })
      .catch(() => {
        /* the reload below puts it back */
      })
      .then(load);
  }, [load]);

  const lock = useCallback(() => {
    if (shut) {
      passwordRef.current?.focus();
      return;
    }
    post('/api/logout', {})
      .catch(() => {
        /* the reload below shows what the server ended up with */
      })
      .then(load);
  }, [shut, load]);

  // The page scrolls inside its own area, not the window, so the keys that
  // scroll — arrows, Page Up and Down — need it to have the keyboard from the
  // start. A click anywhere inside gives it back.
  const pageRef = useRef(null);
  useEffect(() => {
    pageRef.current?.focus({ preventScroll: true });
  }, []);

  const events = data?.events;
  const notifications = data?.notifications;
  const locked = shut || Boolean(data?.locked);
  // Re-read the selected event from the latest poll, so output that's still
  // streaming in appears in an already-open modal. An event with no id (the
  // "No id" placeholder) can't be matched back up reliably, so it just keeps
  // showing the snapshot taken at click time.
  const selectedEvent = selected
    ? (events?.find((e) => e.id === selected.id && e.id !== 'No id') ?? selected)
    : null;

  // Vim-style list navigation: j starts at the top, j/k move, Enter or Space
  // opens, Space closes again. Inert while a real control has focus so typing
  // or the items' own Enter/Space handling doesn't collide with it.
  useEffect(() => {
    const handleKeyDown = (keyEvent) => {
      if (keyEvent.metaKey || keyEvent.ctrlKey || keyEvent.altKey) return;
      if (selected) {
        // A row opened by click keeps focus, so this can't use the full
        // control guard below: the row's own Space handler re-selects, but
        // this close runs in the same batch and wins.
        if (keyEvent.key === ' ' && !keyEvent.target.closest?.('input, textarea, select')) {
          keyEvent.preventDefault();
          setSelected(null);
        }
        return;
      }
      if (keyEvent.target.closest?.('input, textarea, select, button, a, [role="button"]')) return;
      const count = events?.length ?? 0;
      if (count === 0) return;

      if (keyEvent.key === 'j') {
        keyEvent.preventDefault();
        setCursor((c) => (c === null ? 0 : Math.min(c + 1, count - 1)));
      } else if (keyEvent.key === 'k') {
        keyEvent.preventDefault();
        setCursor((c) => (c === null ? 0 : Math.max(c - 1, 0)));
      } else if ((keyEvent.key === 'Enter' || keyEvent.key === ' ') && cursor !== null) {
        keyEvent.preventDefault();
        setSelected(events[Math.min(cursor, count - 1)]);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [events, selected, cursor]);

  return (
    <ScrollArea ref={pageRef} always invert className="page" tabIndex={-1}>
    <main>
      <div className="page-header">
        <h1>gift</h1>
        <div className="header-actions">
          {!shut && <MonitorButton />}
          {!shut && <InfoButton />}
          <RefreshButton onRefresh={load} loading={refreshing} />
          {locked && <LockButton open={!shut} onClick={lock} />}
        </div>
      </div>

      {shut && <PasswordForm inputRef={passwordRef} onSubmit={enter} />}

      {shut && (
        <section>
          <EmptyState>
            <p>This page is locked.</p>
          </EmptyState>
        </section>
      )}

      {/* What POST /notify was sent, newest first. Above the events: a
          notification is something somebody meant to be seen. */}
      {notifications && (
        <section aria-label="Notifications">
          <h2>Notifications</h2>
          {notifications.length === 0 && (
            <EmptyState>
              <p>No notifications yet. Send one to try it:</p>
              <NotifyExample />
            </EmptyState>
          )}
          {notifications.length > 0 && (
            <div className="list">
              {notifications.map((notification) => (
                <Notification key={notification.id} notification={notification} onDismiss={dismiss} />
              ))}
            </div>
          )}
        </section>
      )}

      {events && (
      <section aria-label="Events">
        <h2>Events</h2>
        {events && events.length === 0 && (
          <EmptyState>
            <p>Nothing has happened yet.</p>
          </EmptyState>
        )}
        {events && events.length > 0 && (
          <div className="list">
            {events.map((event, index) => (
              <Event key={index} event={event} onSelect={setSelected} hovered={index === cursor} />
            ))}
          </div>
        )}
      </section>
      )}

      <Detail event={selectedEvent} onClose={() => setSelected(null)} />
    </main>
    </ScrollArea>
  );
}
