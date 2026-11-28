// Builds dist/ for Cloudflare Workers Static Assets: client/ at the root and shared/ (incl. generated shared/gen)
// under /shared, i.e. the same URL layout the Node server serves. Run after tools/build-data.mjs.
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const out = path.join(root, 'dist');
if (!fs.existsSync(path.join(root, 'shared/gen/index.json'))) { console.error('shared/gen is missing: run node tools/build-data.mjs first'); process.exit(1); }
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(root, 'client'), out, { recursive: true });
fs.cpSync(path.join(root, 'shared'), path.join(out, 'shared'), { recursive: true });
let n = 0, bytes = 0, big = 0; const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else { n++; const s = fs.statSync(p).size; bytes += s; big = Math.max(big, s); } } }; walk(out);
console.log(`dist/: ${n} files, ${(bytes / 1048576).toFixed(1)} MB (largest ${(big / 1024).toFixed(0)} KB)`);
