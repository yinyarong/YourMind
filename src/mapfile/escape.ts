// Topic text <-> one line of Markdown. Plain code, no browser.

const ANYWHERE = new Set(["\\", "`", "*", "_", "[", "]", "<", "~", "$"]);
const AT_START = new Set(["#", ">", "-", "+", "=", "|"]);
const PUNCT = /[!-/:-@[-`{-~]/; // ASCII punctuation: a backslash before one of these is an escape

/**
 * What a topic's text becomes when it is stored: line breaks as "\n", control characters
 * (except Tab) as a space, leading and trailing spaces dropped.
 */
export function normalizeTopicText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ")
    .trim();
}

function escapeLine(line: string, atStart: boolean): string {
  let out = "";
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (ANYWHERE.has(c) || (atStart && i === 0 && AT_START.has(c))) out += "\\" + c;
    else if (c === "&" && /^&(#|[A-Za-z][A-Za-z0-9]*;)/.test(line.slice(i))) out += "\\&";
    else out += c;
  }
  if (atStart) out = out.replace(/^(\d{1,9})([.)])/, "$1\\$2");
  // A closing run of # after a space would be read as the end of a heading.
  return out.replace(/( )(#+)$/, (_m, sp: string, run: string) => sp + run.replace(/#/g, "\\#"));
}

/** One line of Markdown for a topic's text (see "File format" in the plan). */
export function escapeTopic(text: string): string {
  const lines = normalizeTopicText(text).split("\n");
  return lines.map((l, i) => escapeLine(l, i === 0)).join("<br>");
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** The text a Markdown topic line stands for. */
export function unescapeTopic(md: string): string {
  let out = "";
  for (let i = 0; i < md.length; i++) {
    const c = md[i];
    if (c === "\\" && i + 1 < md.length && PUNCT.test(md[i + 1])) {
      out += md[++i];
      continue;
    }
    if (c === "<") {
      const m = /^<br\s*\/?>/i.exec(md.slice(i));
      if (m) {
        out += "\n";
        i += m[0].length - 1;
        continue;
      }
    }
    if (c === "&") {
      const m = /^&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|(amp|lt|gt|quot|apos));/.exec(md.slice(i));
      if (m) {
        const code = m[1] ? parseInt(m[1], 10) : m[2] ? parseInt(m[2], 16) : NaN;
        if (m[3]) out += ENTITIES[m[3]];
        else if (code > 0 && code <= 0x10ffff) out += String.fromCodePoint(code);
        else out += m[0];
        i += m[0].length - 1;
        continue;
      }
    }
    out += c;
  }
  return out;
}

/** For comparing two texts: spaces and Tabs inside a line are collapsed, lines are trimmed. */
export function normText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/[ \t\u00a0]+/g, " ").trim())
    .join("\n")
    .trim();
}
