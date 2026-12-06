import { forwardRef, useLayoutEffect, useRef, useState } from 'react';
import styles from './scrollarea.module.css';

// Something that scrolls up and down, with the app's own scrollbar: square,
// and drawn in the same two colours as everything else.
//
//   always  the bar is there even with nothing to scroll, so the content
//           does not shift when it comes and goes.
//   invert  swaps the two colours. As it comes, the track is ink and the
//           current position on it is the surface's colour — right inside a
//           frame. Inverted, the track is the surface and the position is
//           ink, for a bar at the window's own edge, where an ink track runs
//           into whatever is behind the window.
//   as      the element to render; a div unless told otherwise.

export default forwardRef(function ScrollArea({
  as: Tag = 'div',
  always = false,
  invert = false,
  className,
  children,
  ...rest
}, forwardedRef) {
  // Whether there is more than fits. With nothing to scroll the whole bar is
  // the current position, and is drawn as one; CSS alone cannot tell, so it
  // is measured after every render, and when the window — and with it this —
  // changes size.
  const ref = useRef(null);
  const [overflows, setOverflows] = useState(false);
  // Whether the bar takes room of its own beside the content — it does not
  // where bars are laid over the content and fade away, as on a Mac.
  const [hasBar, setHasBar] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => {
      setOverflows(el.scrollHeight > el.clientHeight);
      const style = getComputedStyle(el);
      const borders = parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth);
      setHasBar(el.offsetWidth - el.clientWidth - borders > 0);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  });

  // The element is needed here, and may be wanted by whoever renders this.
  const setRef = (el) => {
    ref.current = el;
    if (typeof forwardedRef === 'function') forwardedRef(el);
    else if (forwardedRef) forwardedRef.current = el;
  };

  const classes = [styles.area, always && styles.always, invert && styles.invert, className]
    .filter(Boolean)
    .join(' ');

  return (
    <Tag ref={setRef} className={classes} data-overflows={overflows} data-bar={hasBar} {...rest}>
      {children}
    </Tag>
  );
});
