// The hidden data block at the end of a map file. Plain code, no browser.
// Layout: a header line, a note line, the JSON (one element per line), then `-->` on its own line.

export type MapEl = Record<string, unknown> & { id: string };
export type BlockData = { background: string; elements: MapEl[] };
export type BlockStatus = "ok" | "missing" | "damaged";

export const BLOCK_HEADER = "<!-- mindmap-data";
export const BLOCK_NOTE = "YourMind layout data. Edit the outline above, not this block; YourMind repairs it.";
const VOLATILE = new Set(["version", "versionNonce", "updated"]);
const BS = String.fromCharCode(92);

function clean(v: unknown): unknown {
  if (typeof v === "number") return Math.round(v * 1000) / 1000;
  if (Array.isArray(v)) return v.map(clean);
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(o).sort()) if (o[k] !== undefined) out[k] = clean(o[k]);
    return out;
  }
  return v;
}

/** < > & written as JSON escapes, so `-->` and tags can never appear inside the block. */
function escapeAngles(json: string): string {
  return json
    .replace(/</g, BS + "u003c")
    .replace(/>/g, BS + "u003e")
    .replace(/&/g, BS + "u0026");
}

const oneElement = (e: MapEl) => {
  const o: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(e)) if (!VOLATILE.has(k)) o[k] = v;
  return escapeAngles(JSON.stringify(clean(o)));
};

export function writeBlock(data: BlockData): string {
  const head = escapeAngles(JSON.stringify({ format: "yourmind-map", version: 1, background: data.background }));
  // Re-open the object so the elements array can follow on its own lines.
  const open = head.slice(0, -1) + ',"elements":[';
  const body = data.elements.map(oneElement).join(",\n");
  return [BLOCK_HEADER, BLOCK_NOTE, open, ...(body ? [body] : []), "]}", "-->", ""].join("\n");
}

function parseBlock(json: string): BlockData | null {
  let v: unknown;
  try {
    v = JSON.parse(json);
  } catch {
    return null;
  }
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (o.format !== "yourmind-map" || typeof o.version !== "number" || o.version > 1 || !Array.isArray(o.elements)) return null;
  const elements: MapEl[] = [];
  for (const e of o.elements) {
    if (!e || typeof e !== "object" || typeof (e as { id?: unknown }).id !== "string") return null;
    elements.push(e as MapEl);
  }
  return { background: typeof o.background === "string" ? o.background : "#ffffff", elements };
}

export type Split = { outline: string; status: BlockStatus; data: BlockData | null };

/**
 * Splits a file into outline text and block. The data zone runs from the last header line to the
 * last `-->` line after it (to the end when there is none). Lines after the zone are outline.
 */
export function splitFile(text: string): Split {
  const lines = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
  let start = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].startsWith(BLOCK_HEADER)) {
      start = i;
      break;
    }
  }
  if (start < 0) return { outline: lines.join("\n"), status: "missing", data: null };
  let end = -1;
  for (let i = lines.length - 1; i > start; i--) {
    if (lines[i].trim() === "-->") {
      end = i;
      break;
    }
  }
  const zoneEnd = end < 0 ? lines.length : end;
  const outline = [...lines.slice(0, start), ...lines.slice(end < 0 ? lines.length : end + 1)].join("\n");
  const body = lines.slice(start + 1, zoneEnd);
  const first = body.findIndex((l) => l.startsWith("{"));
  const data = end < 0 || first < 0 ? null : parseBlock(body.slice(first).join("\n"));
  return { outline, status: data ? "ok" : "damaged", data };
}
