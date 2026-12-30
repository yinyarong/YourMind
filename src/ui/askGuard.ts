// A question ignores clicks and keys for its first 800 ms: a Return typed for something else (the
// terminal, a topic) just as the question appears must not answer it.
export const GUARD_MS = 800;

export function answerReady(shownAt: number, now: number): boolean {
  return now - shownAt >= GUARD_MS;
}
