// Post-build check (§13): fail the build if any server secret ends up in dist/.
// supabase-js itself contains the text "sb_secret_" (it checks key prefixes), so we look for
// real-looking keys and for 10 characters of each secret (after any sb_secret_ prefix) set in this environment.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] ?? 'dist';
const needles = [];
for (const name of ['PROD_SUPABASE_SECRET_KEY', 'DEV_SUPABASE_SECRET_KEY', 'PROD_DAILY_SECRET', 'DEV_DAILY_SECRET']) {
  const v = process.env[name];
  // Skip the shared "sb_secret_" prefix: it's the same for every key.
  const body = v?.replace(/^sb_secret_/, '');
  if (body && body.length >= 10) needles.push({ name, text: body.slice(0, 10) });
}
const keyPattern = /sb_secret_[A-Za-z0-9_-]{8,}/;

const bad = [];
const walk = (d) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    const text = readFileSync(p).toString('latin1');
    if (keyPattern.test(text)) bad.push(`${p}: looks like a Supabase secret key`);
    for (const n of needles) if (text.includes(n.text)) bad.push(`${p}: contains the start of ${n.name}`);
  }
};
walk(dir);
if (bad.length) {
  console.error('SECRET CHECK FAILED\n' + bad.join('\n'));
  process.exit(1);
}
console.log(`secret check: ${dir}/ is clean (${needles.length} secret values checked)`);
