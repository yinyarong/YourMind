import { describe, expect, it } from "vitest";
import { makePlain } from "./plainTyping";

/** A stand-in for a page element: the tests run without a browser. */
function field(selector: string) {
  const attrs: Record<string, string> = {};
  return {
    attrs,
    matches: (s: string) => s === selector,
    setAttribute: (name: string, value: string) => void (attrs[name] = value),
  };
}

describe("makePlain", () => {
  it("switches off macOS correction, capitals and suggestions in the map's text editor", () => {
    const editor = field("textarea.excalidraw-wysiwyg");
    makePlain(editor);
    expect(editor.attrs).toEqual({ autocorrect: "off", autocapitalize: "off", writingsuggestions: "false" });
  });

  it("leaves other fields and plain text nodes alone", () => {
    const other = field("textarea.xterm-helper-textarea");
    makePlain(other);
    expect(other.attrs).toEqual({});
    expect(() => makePlain({})).not.toThrow();
  });
});
