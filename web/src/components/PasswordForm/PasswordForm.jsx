import { useState } from 'react';
import styles from './PasswordForm.module.css';

// What a locked dashboard shows instead of the list: a modal over the page,
// asking for the password. Enter sends it; the modal goes once it was right.
export default function PasswordForm({ inputRef, onSubmit }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = (event) => {
    event.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError('');
    onSubmit(password)
      .then((problem) => {
        if (!problem) return;
        setError(problem);
        setPassword('');
      })
      .finally(() => setBusy(false));
  };

  return (
    <div className={styles.overlay}>
      <form
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-label="This page is locked."
        onSubmit={submit}
      >
        <div className={styles.fields}>
          <input
            ref={inputRef}
            className={styles.input}
            type="password"
            autoComplete="current-password"
            aria-label="Password"
            placeholder="Password"
            autoFocus
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          <button className={styles.submit} type="submit" disabled={!password || busy}>Unlock</button>
        </div>
        {error && <p className={styles.error} role="alert">{error}</p>}
      </form>
    </div>
  );
}
