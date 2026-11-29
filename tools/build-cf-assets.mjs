// Builds dist/ for Cloudflare Workers Static Assets: client/ at the root and shared/ (incl. generated shared/gen)
// under /shared, i.e. the same URL layout the Node server serves. Run after tools/build-data.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { WEAPON_TYPES } from '../shared/data/weaponTypes.js';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const out = path.join(root, 'dist');
if (!fs.existsSync(path.join(root, 'shared/gen/index.json'))) { console.error('shared/gen is missing: run node tools/build-data.mjs first'); process.exit(1); }
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(root, 'client'), out, { recursive: true });
fs.cpSync(path.join(root, 'shared'), path.join(out, 'shared'), { recursive: true });
// Server bundles: the Durable Object needs 110 generated files at boot, and every env.ASSETS.fetch() is a subrequest
// (Workers Free: 50 per invocation). Pack exactly those files into a few parts of ~4 MB each, plus a manifest, so the
// boot needs 1 + parts fetches. Each part is {"<original path under shared/gen>": <the original file text, verbatim>}:
// the raw text is concatenated (not re-serialized), so every file's content is byte-for-byte what the browser gets.
// The browser keeps using the individual files; shared/gen and the Node server are not touched.
const PART_BYTES = 4 * 1048576;
const serverFiles = [...WEAPON_TYPES.map(wt => `types/${wt.id}.json`), 'jobs.json', 'levelSkills.json', 'spells.json', 'content.json'];
const MAX_PARTS = 20; // each part is one boot subrequest; stay far below the Workers Free limit of 50
const dupes = serverFiles.filter((f, i) => serverFiles.indexOf(f) !== i);
if (dupes.length) { console.error('server bundle: duplicate file names: ' + [...new Set(dupes)].join(', ')); process.exit(1); }
const sdir = path.join(out, 'shared/gen/server'); fs.mkdirSync(sdir, { recursive: true });
const parts = []; let cur = null;
const closePart = () => { if (!cur) return; fs.writeSync(cur.fd, '}'); fs.closeSync(cur.fd); parts.push({ file: cur.file, files: cur.files, bytes: cur.bytes + 1 }); cur = null; };
for (const f of serverFiles) {
  const text = fs.readFileSync(path.join(root, 'shared/gen', f), 'utf8'); JSON.parse(text); // fails the build on a broken file
  if (cur && cur.bytes + Buffer.byteLength(text) > PART_BYTES) closePart();
  if (!cur) { const file = `part-${parts.length}.json`; cur = { file, fd: fs.openSync(path.join(sdir, file), 'w'), files: [], bytes: 1 }; fs.writeSync(cur.fd, '{'); }
  const chunk = (cur.files.length ? ',' : '') + JSON.stringify(f) + ':' + text; fs.writeSync(cur.fd, chunk); cur.bytes += Buffer.byteLength(chunk); cur.files.push(f);
}
closePart();
if (parts.length > MAX_PARTS) { console.error(`server bundle: ${parts.length} parts > ${MAX_PARTS} (each is a boot subrequest)`); process.exit(1); }
fs.writeFileSync(path.join(sdir, 'manifest.json'), JSON.stringify({ count: serverFiles.length, parts }));
console.log(`server bundle: ${serverFiles.length} files → ${parts.length} parts (${parts.map(p => (p.bytes / 1048576).toFixed(1) + ' MB').join(', ')})`);

let n = 0, bytes = 0, big = 0; const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else { n++; const s = fs.statSync(p).size; bytes += s; big = Math.max(big, s); } } }; walk(out);
console.log(`dist/: ${n} files, ${(bytes / 1048576).toFixed(1)} MB (largest ${(big / 1024).toFixed(0)} KB)`);
