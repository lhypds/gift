import { useEffect, useRef } from "react";
import SourceLink from "../SourceLink/SourceLink.jsx";
import { formatTimestamp, formatRelativeTime } from "../../time.js";
import styles from "./event.module.css";

export default function Event({ event, onSelect, hovered = false }) {
  const itemRef = useRef(null);

  // Keep the j/k cursor centered so the page scrolls along with the
  // selection, instead of the row hugging the viewport edge.
  useEffect(() => {
    if (hovered) itemRef.current?.scrollIntoView({ block: "center" });
  }, [hovered]);

  const handleKeyDown = (keyEvent) => {
    if (keyEvent.key !== "Enter" && keyEvent.key !== " ") return;
    keyEvent.preventDefault();
    onSelect(event);
  };

  const relativeTime = formatRelativeTime(event.timestamp);
  // Highlighted only while it reads "just now" — the next poll clears it.
  const fresh = relativeTime === "just now";

  return (
    <div
      ref={itemRef}
      className={`${styles.item} ${styles.clickable}${fresh ? ` ${styles.fresh}` : ""}${hovered ? ` ${styles.hovered}` : ""}`}
      role="button"
      tabIndex={0}
      onClick={() => onSelect(event)}
      onKeyDown={handleKeyDown}
    >
      <div className={styles.itemTop}>
        <span className={styles.timestamp}>
          {formatTimestamp(event.timestamp)}
          {relativeTime && <span className={styles.relativeTime}> ({relativeTime})</span>}
        </span>
        <span className={`${styles.eventState} ${styles[event.tone]}`}>{event.outcome}</span>
      </div>
      <div className={styles.title}>
        {/* Which trigger noticed it, since the list mixes all four. */}
        <span className={styles.trigger}>{event.trigger}</span>{" "}
        [{String(event.event).toUpperCase()}] <SourceLink source={event.source} />
      </div>
      {event.detail && <div className={styles.eventDetail}>{event.detail}</div>}
    </div>
  );
}
