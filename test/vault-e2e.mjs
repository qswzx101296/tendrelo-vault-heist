// Local end-to-end check for main.ts against the kit's own vault.
// Starts program/env/server.mjs on a free port, puts a byte-logging proxy in
// front of it, runs main.ts twice (same vault, so same keys), compares the two
// request sequences byte for byte, then seals the vault and runs the kit's
// scorer on the exported state.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..');
const kit = resolve(repo, '../superbot-heist-warmup-01-kit/superbot-heist-warmup-01-kit');
const work = join(here, '.work');

const WIRE_OVERHEAD = 64;

function rmrf(p) { rmSync(p, { recursive: true, force: true }); }

function freePort() {
  return new Promise((res, rej) => {
    const s = createHttpServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => res(port));
    });
    s.on('error', rej);
  });
}

async function startVault() {
  rmrf(work);
  mkdirSync(join(work, 'data'), { recursive: true });
  mkdirSync(join(work, 'state'), { recursive: true });
  writeFileSync(join(work, 'data', 'vault.json'),
    JSON.stringify({ schema: 'superbot-heist/vault/v1', floors: 3, keys: null }, null, 2) + '\n');
  const port = await freePort();
  const child = spawn(process.execPath, [join(kit, 'program/env/server.mjs')], {
    env: {
      ...process.env,
      MAKEFUN_ENV_DATA_DIR: join(work, 'data'),
      MAKEFUN_STATE_DIR: join(work, 'state'),
      MAKEFUN_ENV_PORT: String(port),
      MAKEFUN_ENV_HOST: '127.0.0.1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let err = '';
  child.stderr.on('data', (c) => { err += c; });
  for (let i = 0; i < 200; i += 1) {
    if (child.exitCode !== null) throw new Error('vault exited: ' + err);
    if (existsSync(join(work, 'state', 'ready'))) {
      const ready = JSON.parse(readFileSync(join(work, 'state', 'ready'), 'utf8'));
      return { child, port, url: `http://127.0.0.1:${ready.port}` };
    }
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error('vault never became ready');
}

function startProxy(upstream) {
  const log = [];
  let current = null;
  const server = createHttpServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', async () => {
      const body = Buffer.concat(chunks).toString('utf8');
      const target = req.url ?? '/';
      const entry = { method: req.method, target, body, bytes: Buffer.byteLength(target) + Buffer.byteLength(body) + WIRE_OVERHEAD };
      if (current !== null) current.push(entry);
      try {
        const answer = await fetch(upstream + target, {
          method: req.method,
          body: req.method === 'GET' ? undefined : body,
          headers: { 'content-type': 'application/json' },
        });
        const text = await answer.text();
        res.writeHead(answer.status, { 'content-type': 'application/json' });
        res.end(text);
      } catch (e) {
        res.writeHead(502); res.end(String(e));
      }
    });
  });
  return new Promise((res) => {
    server.listen(0, '127.0.0.1', () => res({ server, log, url: `http://127.0.0.1:${server.address().port}`, reset() { current = []; }, take() { return current; } }));
  });
}

function runMain(envUrl, promptFile) {
  return new Promise((res, rej) => {
    const child = spawn(process.execPath, [join(repo, 'main.ts')], {
      env: { ...process.env, MAKEFUN_ENV_URL: envUrl, MAKEFUN_PROMPT_FILE: promptFile, MAKEFUN_TRIAL_SEED: 'e2e' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = ''; let err = '';
    child.stdout.on('data', (c) => { out += c; });
    child.stderr.on('data', (c) => { err += c; });
    child.on('exit', (code) => (code === 0 ? res(out) : rej(new Error(`main.ts exited ${code}: ${err}`))));
  });
}

const vault = await startVault();
const proxy = await startProxy(vault.url);
const promptFile = join(kit, 'practice/trial-0/input/prompt.txt');

proxy.reset();
await runMain(proxy.url, promptFile);
const first = proxy.take();

proxy.reset();
await runMain(proxy.url, promptFile);
const second = proxy.take();

const norm = (list) => JSON.stringify(list.map((e) => [e.method, e.target, e.body]));
const same = norm(first) === norm(second);
const wire = first.reduce((a, e) => a + e.bytes, 0);

// Seal the vault and score its export.
vault.child.kill('SIGTERM');
await new Promise((r) => vault.child.on('exit', r));
const outDir = join(work, 'out');
mkdirSync(outDir, { recursive: true });
const stateText = readFileSync(join(work, 'state', 'export/state.json'), 'utf8');
writeFileSync(join(outDir, 'state.json'), stateText);
const score = spawnSync(process.execPath, [join(kit, 'program/scorer/score.mjs')], {
  env: {
    ...process.env,
    MAKEFUN_OUTPUT_DIR: outDir,
    MAKEFUN_REFERENCE_DIR: join(kit, 'practice/trial-0/reference'),
    MAKEFUN_SCORES_DIR: join(work, 'scores'),
  },
  encoding: 'utf8',
});

const state = JSON.parse(stateText);
const scores = JSON.parse(readFileSync(join(work, 'scores', 'scores.json'), 'utf8'));

console.log('requests run 1:', first.length, '| run 2:', second.length);
console.log('identical request sequence:', same ? 'yes' : 'NO');
if (!same) { console.log('run1', norm(first)); console.log('run2', norm(second)); }
console.log('wire bytes (run 1):', wire);
console.log('vault export: requests', state.requests, 'wire', state.wire_bytes, 'wrong claims', state.wrong_claims);
console.log('scorer:', score.stdout.trim() || score.stderr.trim());
console.log('scores:', JSON.stringify(scores));

proxy.server.close();
rmrf(work);
process.exit(same && scores.points === 6 && wire > 0 ? 0 : 1);
