import { formatTimestamp, formatRelativeTime } from "../../time.js";
import styles from "./notification.module.css";

// One row of the notification list: the same shape as an event's row, with
// the title where the event names its source and the message underneath.
// Nothing opens — everything a notification has is already on the row. The ×
// at its top right takes it off the list.
export default function Notification({ notification, onDismiss }) {
  const relativeTime = formatRelativeTime(notification.timestamp);
  // Highlighted only while it reads "just now" — the next poll clears it.
  const fresh = relativeTime === "just now";

  return (
    <div className={`${styles.item}${fresh ? ` ${styles.fresh}` : ""}`}>
      <button
        type="button"
        className={styles.dismiss}
        aria-label="Dismiss notification"
        title="Dismiss"
        onClick={() => onDismiss(notification.id)}
      >
        ×
      </button>
      <div className={styles.timestamp}>
        {formatTimestamp(notification.timestamp)}
        {relativeTime && <span className={styles.relativeTime}> ({relativeTime})</span>}
      </div>
      <div className={styles.title}>
        {notification.app && <span className={styles.app}>{notification.app} </span>}
        {notification.title}
      </div>
      {notification.message && <div className={styles.message}>{notification.message}</div>}
    </div>
  );
}
