// The outline part of a map file: writing it from the tree, and reading it back tolerantly.
// Plain code, no browser. Reading never drops a line that has words in it.
import { escapeTopic, unescapeTopic } from "./escape";

export type OutlineNode = { text: string; children: OutlineNode[] };

/** One topic of an outline in reading order. `path` is the child numbers from the main topic. */
export type FlatItem = { path: number[]; text: string; parent: number; depth: number };

export function flatten(root: OutlineNode): FlatItem[] {
  const out: FlatItem[] = [];
  const visit = (n: OutlineNode, path: number[], parent: number) => {
    const index = out.length;
    out.push({ path, text: n.text, parent, depth: path.length });
    n.children.forEach((c, i) => visit(c, [...path, i], index));
  };
  visit(root, [], -1);
  return out;
}

/** `# Main`, blank line, `## First level` with nested `- ` bullets, a blank line after each section. */
export function writeOutline(root: OutlineNode): string {
  const lines = [("# " + escapeTopic(root.text)).trimEnd(), ""];
  const bullets = (n: OutlineNode, depth: number) => {
    for (const c of n.children) {
      lines.push(" ".repeat(2 * (depth - 2)) + "- " + escapeTopic(c.text));
      bullets(c, depth + 1);
    }
  };
  for (const section of root.children) {
    lines.push(("## " + escapeTopic(section.text)).trimEnd());
    bullets(section, 2);
    lines.push("");
  }
  return lines.join("\n") + "\n";
}

const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/;
const BULLET = /^( *)([-*+]|\d{1,9}[.)])(?:[ \t]+(.*?))?[ \t]*$/;
const SEPARATOR = /^ *([-*_=])( *\1){2,} *$/;

const indentOf = (line: string) => line.length - line.trimStart().length;

/** Leading Tabs count as 4 columns. */
function expandLeadingTabs(line: string): string {
  const m = /^[ \t]*/.exec(line);
  const lead = (m ? m[0] : "").replace(/\t/g, "    ");
  return lead + line.slice(m ? m[0].length : 0);
}

/**
 * Reads outline text into a tree. The main topic is the first `#` heading, or the file name.
 * Text the grammar does not know becomes topics, so every word survives.
 */
export function parseOutline(text: string, fileStem: string): OutlineNode {
  const root: OutlineNode = { text: fileStem, children: [] };
  let rootSet = false;
  const headings: Array<{ level: number; node: OutlineNode }> = [{ level: 1, node: root }];
  let bulletStack: Array<{ indent: number; node: OutlineNode }> = [];
  let paragraph: OutlineNode | null = null; // the topic a following text line continues
  let lastBullet: OutlineNode | null = null; // a bullet an indented line may continue

  const lines = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
  for (const raw of lines) {
    const line = expandLeadingTabs(raw).replace(/\s+$/, "");
    if (line.trim() === "") {
      paragraph = null;
      lastBullet = null;
      continue;
    }
    if (SEPARATOR.test(line)) {
      paragraph = null;
      lastBullet = null;
      continue;
    }
    const h = HEADING.exec(line);
    if (h) {
      const body = (h[2] ?? "").replace(/(^|[ \t]+)#+[ \t]*$/, "");
      const t = unescapeTopic(body.trim());
      let level = h[1].length;
      paragraph = null;
      lastBullet = null;
      bulletStack = [];
      if (level === 1 && !rootSet) {
        rootSet = true;
        root.text = t;
        headings.length = 1;
        continue;
      }
      if (level === 1) level = 2; // a second "#" becomes a first-level topic
      while (headings.length > 1 && headings[headings.length - 1].level >= level) headings.pop();
      const node: OutlineNode = { text: t, children: [] };
      headings[headings.length - 1].node.children.push(node);
      headings.push({ level, node });
      continue;
    }
    const b = BULLET.exec(line);
    if (b) {
      const indent = b[1].length;
      while (bulletStack.length && bulletStack[bulletStack.length - 1].indent >= indent) bulletStack.pop();
      const parent = bulletStack.length ? bulletStack[bulletStack.length - 1].node : headings[headings.length - 1].node;
      const node: OutlineNode = { text: unescapeTopic((b[3] ?? "").trim()), children: [] };
      parent.children.push(node);
      bulletStack.push({ indent, node });
      lastBullet = node;
      paragraph = null;
      continue;
    }
    const t = unescapeTopic(line.trim());
    if (lastBullet && bulletStack.length && indentOf(line) > bulletStack[bulletStack.length - 1].indent) {
      lastBullet.text += (lastBullet.text ? "\n" : "") + t;
      continue;
    }
    if (paragraph) {
      paragraph.text += "\n" + t;
      continue;
    }
    const node: OutlineNode = { text: t, children: [] };
    headings[headings.length - 1].node.children.push(node);
    bulletStack = [];
    lastBullet = null;
    paragraph = node;
  }
  return root;
}
