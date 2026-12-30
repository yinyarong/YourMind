// Copies Excalidraw's fonts into public/fonts so the app works offline.
// Liberation Sans is left out: the file Excalidraw ships is version 1.05, which is under
// GPL v2 with exceptions, and its font picker does not offer it.
import { cpSync, existsSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "node_modules", "@excalidraw", "excalidraw", "dist", "prod", "fonts");
const target = join(root, "public", "fonts");

if (!existsSync(source)) {
  console.error("Excalidraw fonts not found: run npm install");
  process.exit(1);
}
rmSync(target, { recursive: true, force: true });
cpSync(source, target, { recursive: true, filter: (path) => basename(path) !== "Liberation" });
console.log("Excalidraw fonts copied to public/fonts");
