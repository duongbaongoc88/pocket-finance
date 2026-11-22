import React, { useLayoutEffect, useState } from "react";

// Keep the live region mounted, but give each event new content identity even
// when its wording repeats. Commit it with the review rather than on a timer
// behind the native selects' accessibility events. Discard never replays it.
export default function LiveMessage({ event, paused = false }) {
  const [muted, setMuted] = useState(null);
  useLayoutEffect(() => {
    if (paused) setMuted(event?.id);
  }, [event, paused]);
  return (
    <>
      {[false, true].map((polite) => (
        <span
          key={String(polite)}
          className="sr-only"
          aria-live={polite ? "polite" : "assertive"}
          aria-atomic="true"
        >
          {!paused && event && !!event.polite === polite && event.id !== muted && (
            <span key={event.id}>{event.text}</span>
          )}
        </span>
      ))}
    </>
  );
}
