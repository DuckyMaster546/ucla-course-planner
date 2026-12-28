// Copies the pdf.js worker into apps/web/public so transcript PDFs are parsed
// entirely in the browser with a same-origin worker (no CDN). Runs before
// dev/build; the copied file is generated, not committed.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(path.join(root, "apps/web/package.json"));
const pkg = require.resolve("pdfjs-dist/package.json");
const src = path.join(path.dirname(pkg), "build", "pdf.worker.min.mjs");
const destDir = path.join(root, "apps/web/public");
if (!existsSync(src)) {
  console.error(`pdf.js worker not found at ${src}. Run npm ci first.`);
  process.exit(1);
}
mkdirSync(destDir, { recursive: true });
copyFileSync(src, path.join(destDir, "pdf.worker.min.mjs"));
