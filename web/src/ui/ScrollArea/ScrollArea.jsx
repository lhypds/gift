import { forwardRef, useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import styles from './scrollarea.module.css';

// Something that scrolls up and down, with the app's own scrollbar: square,
// and drawn in the same two colours as everything else. The browser's bar is
// hidden and this one is drawn beside the content from plain elements, since
// that is the only way it looks the same in every browser — Firefox lets a
// page choose its bar's colours and nothing more.
//
//   always            the bar is there even with nothing to scroll, so the
//                     content does not shift when it comes and goes.
//   invert            swaps the two colours. As it comes, the track is ink
//                     and the current position on it is the surface's colour
//                     — right inside a frame. Inverted, the track is the
//                     surface and the position is ink, for a bar at the
//                     window's own edge, where an ink track runs into
//                     whatever is behind the window.
//   as                the element that scrolls; a div unless told otherwise.
//   className         for the outside: size, place, frame.
//   contentClassName  for the element that scrolls: padding, and how what
//                     is in it is laid out.
//
// Anything else — and the ref — goes to the element that scrolls.

// The current position is never drawn shorter than this, however much there
// is to scroll, so it can still be seen and caught.
const MIN_THUMB = 20;

export default forwardRef(function ScrollArea({
  as: Tag = 'div',
  always = false,
  invert = false,
  className,
  contentClassName,
  children,
  ...rest
}, forwardedRef) {
  const rootRef = useRef(null);
  const viewRef = useRef(null);
  const barRef = useRef(null);
  const thumbRef = useRef(null);

  // Where the current position is drawn, from where the content is scrolled
  // to. Written straight onto the elements: scrolling asks for this many
  // times a second, and nothing else on the page depends on it.
  const update = useCallback(() => {
    const root = rootRef.current;
    const view = viewRef.current;
    const bar = barRef.current;
    const thumb = thumbRef.current;
    if (!root || !view || !bar || !thumb) return;
    const range = view.scrollHeight - view.clientHeight;
    // Said first: it is what shows the bar, and a bar not shown has no height
    // to measure.
    root.dataset.overflows = String(range > 0);
    const track = bar.clientHeight;
    // Nothing to scroll: the whole bar is the current position.
    const height = range > 0
      ? Math.min(track, Math.max(MIN_THUMB, track * (view.clientHeight / view.scrollHeight)))
      : track;
    const top = range > 0 ? (track - height) * (view.scrollTop / range) : 0;
    thumb.style.height = `${height}px`;
    thumb.style.transform = `translateY(${top}px)`;
  }, []);

  // After every render, since what is inside may have grown or shrunk…
  useLayoutEffect(update);

  // …and when this changes size, or what is in it does without a render here.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return undefined;
    const observer = new ResizeObserver(update);
    observer.observe(view);
    for (const child of view.children) observer.observe(child);
    return () => observer.disconnect();
  });

  // Pressing the bar takes hold of the current position. Pressed anywhere
  // else on the track, the position first jumps there, centred on the
  // pointer, and is held from then on.
  const drag = useRef(null);
  const onPointerDown = (event) => {
    if (event.button !== 0) return;
    const view = viewRef.current;
    const bar = barRef.current;
    const thumb = thumbRef.current;
    const range = view.scrollHeight - view.clientHeight;
    const travel = bar.clientHeight - thumb.offsetHeight;
    if (range <= 0 || travel <= 0) return;
    event.preventDefault();
    if (event.target !== thumb) {
      const y = event.clientY - bar.getBoundingClientRect().top - thumb.offsetHeight / 2;
      view.scrollTop = (y / travel) * range;
    }
    drag.current = { y: event.clientY, scrollTop: view.scrollTop, perPixel: range / travel };
    bar.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event) => {
    const held = drag.current;
    if (!held) return;
    viewRef.current.scrollTop = held.scrollTop + (event.clientY - held.y) * held.perPixel;
  };
  const onPointerUp = () => {
    drag.current = null;
  };

  // The element is needed here, and may be wanted by whoever renders this.
  const setViewRef = (el) => {
    viewRef.current = el;
    if (typeof forwardedRef === 'function') forwardedRef(el);
    else if (forwardedRef) forwardedRef.current = el;
  };

  const classes = [styles.area, always && styles.always, invert && styles.invert, className]
    .filter(Boolean)
    .join(' ');

  return (
    <div ref={rootRef} className={classes} data-overflows="false">
      <Tag
        ref={setViewRef}
        className={[styles.view, contentClassName].filter(Boolean).join(' ')}
        onScroll={update}
        {...rest}
      >
        {children}
      </Tag>
      {/* Not for the keyboard or a screen reader: the element that scrolls
          already answers to both. */}
      <div
        ref={barRef}
        className={styles.bar}
        aria-hidden="true"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <div ref={thumbRef} className={styles.thumb} />
      </div>
    </div>
  );
});
