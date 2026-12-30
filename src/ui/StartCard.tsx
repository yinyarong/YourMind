// What shows when no map is open: two buttons, and a line when the last map could not be opened.
import type { Session } from "../canvas/session";

export default function StartCard({ session, message }: { session: Session; message: string | null }) {
  return (
    <div className="start-wrap">
      <div className="start-card">
        <h1>YourMind</h1>
        <div className="start-buttons">
          <button type="button" className="ym-button primary" onClick={() => void session.newMap()}>
            New map…
          </button>
          <button type="button" className="ym-button" onClick={() => void session.openDialog()}>
            Open map…
          </button>
        </div>
        {message && <p className="start-message">{message}</p>}
      </div>
    </div>
  );
}
