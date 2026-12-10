// Lists the licence of every production dependency (and its dependencies) and fails on licences we have not reviewed.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
const ok = /^(MIT|ISC|BSD-2-Clause|BSD-3-Clause|Apache-2\.0|0BSD|BlueOak-1\.0\.0|CC0-1\.0|Unlicense|Python-2\.0)$/;
const root = process.cwd();
const seen = new Map();
const walk = (name, from) => {
  let dir = from;
  let file;
  for (;;) { const f = join(dir, 'node_modules', name, 'package.json'); if (existsSync(f)) { file = f; break; } const up = join(dir, '..'); if (up === dir) return; dir = up; }
  const pkg = JSON.parse(readFileSync(file, 'utf8'));
  if (seen.has(pkg.name + '@' + pkg.version)) return;
  seen.set(pkg.name + '@' + pkg.version, typeof pkg.license === 'string' ? pkg.license : JSON.stringify(pkg.license));
  for (const d of Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies })) walk(d, join(file, '..'));
};
const top = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
for (const d of Object.keys(top.dependencies ?? {})) walk(d, root);
let bad = 0;
for (const [k, v] of [...seen].sort()) { const pass = ok.test(v); if (!pass) bad++; console.log(`${pass ? 'ok  ' : 'CHECK'} ${k}  ${v}`); }
console.log(`${seen.size} production packages, ${bad} need review`);
process.exit(bad ? 1 : 0);
