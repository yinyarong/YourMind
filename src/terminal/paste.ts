// Pasted text is cleaned before it reaches the shell: control characters (except Tab, line feed and carriage
// return) are removed, so a copied snippet cannot carry an escape sequence, a fake end-of-paste mark or a
// hidden Return of its own. xterm.js 6.0.0 keeps ESC itself.
export function cleanPaste(text: string): string {
  let out = "";
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    const control = (c < 32 && c !== 9 && c !== 10 && c !== 13) || c === 127 || (c >= 128 && c < 160);
    if (!control) out += ch;
  }
  return out;
}
