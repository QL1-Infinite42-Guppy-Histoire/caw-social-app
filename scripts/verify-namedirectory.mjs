/* Verification for H9 + H10 + H12. Run:
 *   node scripts/verify-namedirectory.mjs
 *
 * Fully offline: global fetch is stubbed with a scripted
 * JSON-RPC endpoint, so slot failures and a 1,458-name wallet
 * are exact and repeatable (no live chain, no keys, no sends).
 *
 * H9 — name-directory slot failure is neither permanent nor a
 *   success: a null batch slot, an undecodable result, and an
 *   empty-string answer each leave the id unknown (names after
 *   the gap are still recorded), the persisted cache keeps the
 *   blanks as blanks, the next ensureDirectory() retries
 *   exactly the failed ids, known ids are never re-read, and a
 *   poisoned cache written by an older build heals the same way.
 * H12 — owned-names enumeration past 1,000: balanceOf = 1,458
 *   must enumerate all 1,458 (indices 0..1457 requested, every
 *   id ownerOf-proven), with directory names filled in one
 *   progress paint; MyNamesScreen must be a virtualized
 *   FlatList, not a ScrollView mounting every card.
 * H10 — ErrorBoundary: source-level checks (ui.tsx imports
 *   react-native, so it cannot be required in Node) that the
 *   boundary exists with retry/close/resetKey and that App.tsx
 *   mounts it at the root, around the tab content, around each
 *   modal, and around the drawer.
 */
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFileSync, rmSync } from 'node:fs';

const require = createRequire(import.meta.url);
const ROOT = new URL('..', import.meta.url).pathname;
// Under scripts/ so the compiled modules resolve the repo's
// node_modules (ethers); removed again on exit.
const BUILD = new URL('./.build-namedirectory', import.meta.url).pathname;
process.on('exit', () => rmSync(BUILD, { recursive: true, force: true }));

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => {
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (extra ? ' — ' + extra : ''));
  ok ? pass++ : fail++;
};

/* ---- build the modules under test ---- */
rmSync(BUILD, { recursive: true, force: true });
execFileSync(
  'npx',
  [
    'tsc', '--ignoreConfig',
    'src/config.ts', 'src/lib/cawCore.ts', 'src/lib/cawApi.ts',
    'src/lib/myActions.ts', 'src/lib/nameDirectory.ts',
    '--module', 'commonjs', '--target', 'es2022',
    '--outDir', BUILD, '--skipLibCheck',
  ],
  { cwd: ROOT, stdio: 'inherit' },
);

const { SEL } = require(BUILD + '/config.js');
const core = require(BUILD + '/lib/cawCore.js');
const api = require(BUILD + '/lib/cawApi.js');
const nameDir = require(BUILD + '/lib/nameDirectory.js');

const memKV = (seed) => {
  const m = new Map(seed ? Object.entries(seed) : []);
  return {
    getItem: async (k) => (m.has(k) ? m.get(k) : null),
    setItem: async (k, v) => { m.set(k, v); },
    dump: (k) => m.get(k),
  };
};

/* ---- scripted JSON-RPC stub ---- */
const OWNER = '0x00000000000000000000000000000000000000aa';
const OWNER2 = '0x00000000000000000000000000000000000000bb';
const chain = {
  supply: 6,
  // id -> 'null' | 'garbage' | 'empty' for usernames(id - 1)
  slotFail: new Map(),
  supplyFails: false,
  balances: new Map([[OWNER, 1458], [OWNER2, 3]]),
  log: [], // { sel, arg } per eth_call, in request order
};
const wordAt = (data, i) =>
  BigInt('0x' + data.slice(10 + i * 64, 10 + (i + 1) * 64));
const addrArg = (data) => '0x' + data.slice(10 + 24, 10 + 64);

function ethCallResult(data) {
  const sel = data.slice(0, 10);
  if (sel === SEL.totalSupply) {
    chain.log.push({ sel });
    if (chain.supplyFails) throw new Error('rpc down');
    return '0x' + core.word(chain.supply);
  }
  if (sel === SEL.usernames) {
    const id = Number(wordAt(data, 0)) + 1;
    chain.log.push({ sel, arg: id });
    const mode = chain.slotFail.get(id);
    if (mode === 'null') return null; // per-slot batch error
    if (mode === 'garbage') return '0x1234'; // undecodable
    if (mode === 'empty') return '0x' + core.encStr('');
    return '0x' + core.encStr('name' + id);
  }
  if (sel === SEL.balanceOf) {
    chain.log.push({ sel });
    return '0x' + core.word(chain.balances.get(addrArg(data)) ?? 0);
  }
  if (sel === SEL.tokenOfOwnerByIndex) {
    const idx = Number(wordAt(data, 1));
    chain.log.push({ sel, arg: idx });
    const count = chain.balances.get(addrArg(data)) ?? 0;
    // Reverse id order; OWNER2's ids live above 2000 so the
    // ownerOf stub can tell the two wallets' tokens apart.
    const base = addrArg(data) === OWNER2 ? 2000 : 0;
    return '0x' + core.word(base + count - idx);
  }
  if (sel === SEL.ownerOf) {
    const id = Number(wordAt(data, 0));
    chain.log.push({ sel, arg: id });
    return '0x' + core.encAddr(id > 2000 ? OWNER2 : OWNER);
  }
  if (sel === SEL.cawBalanceOf) {
    return '0x' + core.word(wordAt(data, 0));
  }
  if (sel === SEL.tokenURI) {
    const id = Number(wordAt(data, 0));
    const meta = Buffer.from(JSON.stringify({ name: 'card' + id })).toString('base64');
    return '0x' + core.encStr('data:application/json;base64,' + meta);
  }
  throw new Error('unexpected selector ' + sel);
}

globalThis.fetch = async (_url, opts) => {
  const payload = JSON.parse(opts.body);
  const one = (req) => {
    try {
      const result = ethCallResult(req.params[0].data);
      if (result === null) {
        return { jsonrpc: '2.0', id: req.id, error: { message: 'slot failed' } };
      }
      return { jsonrpc: '2.0', id: req.id, result };
    } catch (e) {
      return { jsonrpc: '2.0', id: req.id, error: { message: String(e.message || e) } };
    }
  };
  const body = Array.isArray(payload) ? payload.map(one) : one(payload);
  return { ok: true, status: 200, json: async () => body };
};
const requested = (sel) =>
  chain.log.filter((e) => e.sel === sel).map((e) => e.arg);

/* ================= H9 ================= */
{
  const kv = memKV();
  nameDir.resetDirectoryForTest();
  nameDir.initNameDirectory(kv);
  chain.slotFail = new Map([[2, 'null'], [3, 'garbage'], [4, 'empty']]);
  chain.log = [];
  await nameDir.ensureDirectory();

  check('H9: ids before/after failed slots are recorded',
    nameDir.directoryName(1n) === 'name1' &&
    nameDir.directoryName(5n) === 'name5' &&
    nameDir.directoryName(6n) === 'name6');
  check('H9: null/garbage/empty slots stay unknown, not fetched',
    nameDir.directoryName(2n) === undefined &&
    nameDir.directoryName(3n) === undefined &&
    nameDir.directoryName(4n) === undefined);
  const st = nameDir.directoryStatus();
  check('H9: status counts known names only (3 of 6)',
    st.done === 3 && st.total === 6 && st.ready === true,
    JSON.stringify(st));
  check('H9: entries/search skip the failed ids',
    nameDir.directoryEntries().length === 3 &&
    nameDir.searchDirectory('name3').length === 0 &&
    nameDir.searchDirectory('name5')[0]?.id === 5n);
  const persisted = JSON.parse(kv.dump('caw-name-directory-v1'));
  check('H9: persisted cache keeps blanks blank (no fake success)',
    persisted.upTo === 6 &&
    persisted.names[2] === '' && persisted.names[3] === '' &&
    persisted.names[4] === '' && persisted.names[5] === 'name5');

  // Next run: chain healthy — exactly the failed ids retry.
  chain.slotFail = new Map();
  chain.log = [];
  await nameDir.ensureDirectory();
  check('H9: next run retries exactly the failed ids',
    JSON.stringify(requested(SEL.usernames)) === JSON.stringify([2, 3, 4]),
    'requested ' + requested(SEL.usernames).join(','));
  check('H9: directory complete after retry',
    nameDir.directoryStatus().done === 6 &&
    nameDir.directoryName(3n) === 'name3');

  // Complete directory: a further run re-reads nothing.
  chain.log = [];
  await nameDir.ensureDirectory();
  check('H9: known ids are never re-read',
    requested(SEL.usernames).length === 0);

  // Poisoned cache from an older build (blanks inside upTo,
  // recorded as if fetched) heals on the next run.
  const kv2 = memKV({
    'caw-name-directory-v1': JSON.stringify({
      upTo: 6,
      names: ['', 'name1', '', 'name3', '', 'name5', 'name6'],
    }),
  });
  nameDir.resetDirectoryForTest();
  nameDir.initNameDirectory(kv2);
  chain.log = [];
  await nameDir.ensureDirectory();
  check('H9: poisoned old cache retries only its blanks',
    JSON.stringify(requested(SEL.usernames)) === JSON.stringify([2, 4]) &&
    nameDir.directoryStatus().done === 6,
    'requested ' + requested(SEL.usernames).join(','));

  // A totalSupply failure rejects the run but does not wedge
  // the loader: the following call proceeds.
  nameDir.resetDirectoryForTest();
  nameDir.initNameDirectory(memKV());
  chain.supplyFails = true;
  let rejected = false;
  try { await nameDir.ensureDirectory(); } catch { rejected = true; }
  chain.supplyFails = false;
  await nameDir.ensureDirectory();
  check('H9: supply failure rejects once, next call recovers',
    rejected && nameDir.directoryStatus().done === 6);
}

/* ================= H12 ================= */
{
  chain.log = [];
  let paints = 0;
  let lastPaint = 0;
  const unsub = api.subscribeOwnedTokens((owner, toks) => {
    if (owner === OWNER) { paints++; lastPaint = toks.length; }
  });
  const toks = await api.tokensOf(OWNER, {
    nameOf: (id) => 'n' + id.toString(),
  });
  unsub();
  const idx = requested(SEL.tokenOfOwnerByIndex);
  check('H12: all 1,458 owned names enumerate (no 1,000 cap)',
    toks.length === 1458, 'got ' + toks.length);
  check('H12: every enumeration index 0..1457 was requested',
    idx.length === 1458 && Math.min(...idx) === 0 && Math.max(...idx) === 1457);
  check('H12: every id ownerOf-proven, sorted, named, balanced',
    requested(SEL.ownerOf).length === 1458 &&
    toks[0].id === 1n && toks[1457].id === 1458n &&
    toks[1457].username === 'n1458' && toks[1457].balance === 1458n);
  check('H12: directory names fill in one progress paint',
    paints === 2 && lastPaint === 1458, 'paints=' + paints);

  // Directory-miss path still resolves names from token cards.
  const toks2 = await api.tokensOf(OWNER2);
  check('H12: small wallet + card-name fallback unchanged',
    toks2.length === 3 &&
    toks2.map((t) => t.username).join(',') === 'card2001,card2002,card2003',
    toks2.map((t) => t.username).join(','));

  const apiSrc = readFileSync(ROOT + 'src/lib/cawApi.ts', 'utf8');
  check('H12: the 1,000 cap is gone from cawApi',
    !apiSrc.includes('Math.min(count, 1000)'));
  const mineSrc = readFileSync(ROOT + 'src/screens/MyNamesScreen.tsx', 'utf8');
  check('H12: MyNamesScreen is virtualized (FlatList, no ScrollView)',
    mineSrc.includes('<FlatList') &&
    mineSrc.includes('extraData=') &&
    !mineSrc.includes('<ScrollView'));
}

/* ================= H10 (source level) ================= */
{
  const uiSrc = readFileSync(ROOT + 'src/components/ui.tsx', 'utf8');
  const appSrc = readFileSync(ROOT + 'App.tsx', 'utf8');
  check('H10: ErrorBoundary class with derived error state',
    uiSrc.includes('export class ErrorBoundary') &&
    uiSrc.includes('getDerivedStateFromError'));
  check('H10: fallback offers retry and (when wired) close',
    uiSrc.includes("tr('profile.retry')") &&
    uiSrc.includes("tr('common.close')") &&
    uiSrc.includes('this.props.onClose'));
  check('H10: resetKey change clears a showing error',
    uiSrc.includes('componentDidUpdate') &&
    uiSrc.includes('prev.resetKey !== this.props.resetKey'));
  const mounts = (appSrc.match(/<ErrorBoundary/g) || []).length;
  check('H10: boundaries mounted root/content/modals/drawer (7)',
    mounts === 7, 'mounts=' + mounts);
  check('H10: root boundary wraps AppProvider',
    /<ErrorBoundary>\s*<AppProvider>/.test(appSrc));
  check('H10: tab-content boundary keyed by tab/section',
    appSrc.includes('resetKey={`${tab}:${hubSection}:'));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
