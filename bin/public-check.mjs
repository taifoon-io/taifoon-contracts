#!/usr/bin/env node
// public-check.mjs: the guard a public repo of ours carries (vendored by lang/emit/public-guard.mjs, with public-guard-hashes.json beside it).
// Refuses (1) any address whose normal form hashes into the list of addresses of ours, and (2) a funding word on the same line as one of our
// account words. It prints file, line and the kind, never the token. Dependency-free; reads `git ls-files` (or the paths given).
//   node bin/public-check.mjs [path ...]
// bin/public-check.ignore: one path per line (text after # is the reason) whose funding words are not checked; `addresses <path>` also lets
// an address of ours stay in that file (a constant the code needs at run time, a recorded fixture its digest pins). Each line is an owner exception.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const vendored = () => new Set(JSON.parse(readFileSync(join(HERE, 'public-guard-hashes.json'), 'utf8')).hashes);
const SELF = new Set(['public-check.mjs', 'public-guard-hashes.json', 'public-check.ignore']);
const sha = (s) => createHash('sha256').update(s).digest('hex');
const HEX = /0x[0-9a-fA-F]{40,64}/g;
const B58 = /[1-9A-HJ-NP-Za-km-z]{32,44}/g;
const FUND = '(?:fund(?:s|ed|ing)?|top-?ups?|cctp(?: v2)?)';
const ACCOUNT = '(?:payee|vault|treasury)';
// the two words within five words of each other, either order (a minified file is one line, so the line is no unit)
const NEAR = new RegExp(`\\b${FUND}\\b(?:\\W+\\w+){0,5}?\\W+\\b${ACCOUNT}\\b|\\b${ACCOUNT}\\b(?:\\W+\\w+){0,5}?\\W+\\b${FUND}\\b`, 'i');
const normHex = (a) => a.slice(2).toLowerCase().replace(/^0+/, '');

/** the findings of one text: [{line, kind}] (pure) */
export function scan(text, hashes = vendored(), { funding = true, addresses = true } = {}) {
  const out = [];
  text.split('\n').forEach((ln, i) => {
    if (addresses && (ln.match(HEX) ?? []).some((a) => hashes.has(sha(normHex(a))))) out.push({ line: i + 1, kind: 'address of ours' });
    else if (addresses && (ln.match(B58) ?? []).some((a) => hashes.has(sha(a)))) out.push({ line: i + 1, kind: 'address of ours' });
    if (funding && NEAR.test(ln)) out.push({ line: i + 1, kind: 'funding of an account of ours' });
  });
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const given = process.argv.slice(2);
  const HASHES = vendored();
  const files = given.length ? given : execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8', maxBuffer: 1 << 28 }).split('\0').filter(Boolean);
  const rows = existsSync(join(HERE, 'public-check.ignore')) ? readFileSync(join(HERE, 'public-check.ignore'), 'utf8').split('\n').map((l) => l.split('#')[0].trim()).filter(Boolean) : [];
  const ignored = new Set(rows.filter((r) => !r.startsWith('addresses ')));
  const keepAddr = new Set(rows.filter((r) => r.startsWith('addresses ')).map((r) => r.slice(10).trim()));
  let bad = 0;
  for (const f of files) {
    if (SELF.has(basename(f))) continue;
    let buf; try { buf = readFileSync(f); } catch { continue; }
    if (buf.includes(0)) continue;
    for (const h of scan(buf.toString('utf8'), HASHES, { funding: !ignored.has(f) && !keepAddr.has(f), addresses: !keepAddr.has(f) })) { bad++; console.error(`public-check: ${f}:${h.line}: ${h.kind}`); }
  }
  if (bad) { console.error(`public-check: ${bad} finding(s); describe the account instead of naming it (coord docs/agents RULES, public material)`); process.exit(1); }
  console.log(`public-check: ${files.length} files clean (${HASHES.size} hashes)`);
}
