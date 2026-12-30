// One question box for every question: the other program changed the file, topics are missing,
// the file was not made by YourMind, or the last change could not be saved.
import { useEffect, useRef } from "react";
import type { Session } from "../canvas/session";
import type { Question } from "../canvas/sessionText";
import { answerReady } from "./askGuard";

export default function Ask({ session, question }: { session: Session; question: Question }) {
  const first = useRef<HTMLButtonElement | null>(null);
  const shownAt = useRef(0);
  // The element that had the focus (the terminal, say) gets it back after the answer.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    shownAt.current = Date.now();
    first.current?.focus();
    return () => {
      if (before && before.isConnected && before !== document.body) before.focus();
    };
  }, [question.id]);
  const choose = (value: string) => {
    if (answerReady(shownAt.current, Date.now())) session.answer(value);
  };
  return (
    <div className="ask-backdrop" data-ym-dialog="true">
      <div className="ask-box" role="dialog" aria-modal="true" aria-label={question.title}>
        <h2>{question.title}</h2>
        <p>{question.body}</p>
        <div className="ask-buttons">
          {question.choices.map((c, i) => (
            <button
              key={c.value}
              ref={i === 0 ? first : undefined}
              type="button"
              className={"ym-button" + (c.primary ? " primary" : "")}
              onClick={() => choose(c.value)}
            >
              {c.label}
            </button>
          ))}
          {question.backups && (
            <button type="button" className="ym-button link" onClick={session.showBackups}>
              Show backups
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
