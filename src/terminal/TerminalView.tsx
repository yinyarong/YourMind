// The terminal screen inside the panel: hands the host element to the controller, fits after a resize has
// settled (150 ms, one fit and one resize message), cleans pasted text, and saves the map when the focus enters.
import { useEffect, useRef } from "react";
import { terminal } from "./controller";
import { cleanPaste } from "./paste";

export default function TerminalView() {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    terminal.attach(el);
    let timer = 0;
    // Nothing is re-fitted during a divider drag: every resize makes an AI tool redraw its whole screen.
    const ro = new ResizeObserver(() => {
      if (terminal.dragging) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => terminal.refit(), 150);
    });
    ro.observe(el);
    const onPaste = (ev: ClipboardEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      terminal.paste(cleanPaste(ev.clipboardData?.getData("text/plain") ?? ""));
    };
    // The map is saved when the keyboard focus enters the terminal: the AI reads the newest file.
    const onFocusIn = (ev: FocusEvent) => {
      if (!el.contains(ev.relatedTarget as Node | null)) void terminal.flush();
    };
    el.addEventListener("paste", onPaste, true);
    el.addEventListener("focusin", onFocusIn);
    terminal.opened();
    return () => {
      window.clearTimeout(timer);
      ro.disconnect();
      el.removeEventListener("paste", onPaste, true);
      el.removeEventListener("focusin", onFocusIn);
    };
  }, []);

  return <div className="ym-term-body" ref={host} />;
}
