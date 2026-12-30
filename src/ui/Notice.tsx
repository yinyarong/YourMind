// A short message at the bottom that goes away after 6 seconds.
import { useEffect } from "react";
import type { Session } from "../canvas/session";
import type { Notice as NoticeData } from "../canvas/sessionText";

export default function Notice({ session, notice }: { session: Session; notice: NoticeData }) {
  useEffect(() => {
    const t = setTimeout(session.dismissNotice, 6000);
    return () => clearTimeout(t);
  }, [notice.id, session]);
  return (
    <div className="ym-notice" role="status">
      <span>{notice.text}</span>
      {notice.backups && (
        <button type="button" className="ym-button link" onClick={session.showBackups}>
          Show backups
        </button>
      )}
      <button type="button" className="ym-button link" aria-label="Close" onClick={session.dismissNotice}>
        ×
      </button>
    </div>
  );
}
