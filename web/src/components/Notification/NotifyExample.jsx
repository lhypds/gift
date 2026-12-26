import { useEffect, useRef, useState } from "react";
import styles from "./notification.module.css";

// What the empty list shows: a curl command, addressed to this very server,
// that sends a first notification — and a button that copies it.
export default function NotifyExample() {
  const [copied, setCopied] = useState(false);
  const commandRef = useRef(null);
  const timerRef = useRef(null);
  useEffect(() => () => clearTimeout(timerRef.current), []);

  const command = [
    `curl -X POST ${window.location.origin}/notify \\`,
    `     -H 'content-type: application/json' \\`,
    `     -d '{"title": "Hello", "message": "My first notification", "app": "test"}'`,
  ].join("\n");

  const copy = () => {
    const done = () => {
      setCopied(true);
      clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 2000);
    };
    // The clipboard is only given to a page served over https or from
    // localhost. Anywhere else the command is selected instead, ready for the
    // keyboard's own copy.
    const select = () => {
      const range = document.createRange();
      range.selectNodeContents(commandRef.current);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(command).then(done, select);
    else select();
  };

  return (
    <div className={styles.example}>
      <pre ref={commandRef} className={styles.command}>{command}</pre>
      <button type="button" className={styles.copy} onClick={copy}>
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}
