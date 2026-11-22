import React, { useId, useLayoutEffect, useState } from "react";

// Keep both regions mounted before adding text. Replacing populated alert
// objects can be ignored as redundant child additions; a short clear/update
// cycle exposes identical successive notices as real text changes instead.
// Neither channel moves focus; dismissing Discard never replays its old notice.
export default function LiveMessage({ event, paused = false }) {
  const id = useId();
  const [muted, setMuted] = useState(null);
  const [message, setMessage] = useState(null);
  useLayoutEffect(() => {
    setMessage(null);
    if (paused) {
      setMuted(event?.id);
      return;
    }
    if (!event || event.id === muted) return;
    const update = setTimeout(() => setMessage(event), 150);
    return () => clearTimeout(update);
  }, [event, paused, muted]);
  const text =
    !paused && event && message && event.id === message.id && event.id !== muted
      ? message.text
      : "\u00a0";
  return (
    <>
      <span id={`${id}-alert`} className="sr-only" role="alert" aria-live="assertive" aria-atomic="true">
        {event?.polite ? "\u00a0" : text}
      </span>
      <span id={`${id}-status`} className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {event?.polite ? text : "\u00a0"}
      </span>
    </>
  );
}
