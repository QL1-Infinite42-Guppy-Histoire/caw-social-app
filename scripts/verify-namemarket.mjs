/* CAWname search/market verification. No keys, no sends. */
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const BUILD = new URL('./.build-namemarket', import.meta.url).pathname;
let pass = 0;
let fail = 0;
const check = (name, ok, extra = '') => {
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (extra ? ' — ' + extra : ''));
  ok ? pass++ : fail++;
};

execFileSync(
  'npx',
  [
    'tsc', '--ignoreConfig',
    'src/config.ts', 'src/lib/cawCore.ts', 'src/lib/cawApi.ts',
    'src/lib/nameDirectory.ts', 'src/lib/nameMarket.ts',
    'src/lib/mediaApi.ts',
    '--module', 'commonjs', '--target', 'es2022',
    '--outDir', BUILD, '--skipLibCheck', '--esModuleInterop',
  ],
  { cwd: new URL('..', import.meta.url).pathname, stdio: 'inherit' },
);

// nameMarket's write path imports the RN wallet stack; stub it
// so the pure search/decode logic can run in plain Node.
writeFileSync(
  BUILD + '/lib/wallet.js',
  'exports.sendCalldata = async () => { throw new Error("stub"); };\n' +
    'exports.signerFor = () => { throw new Error("stub"); };\n',
);
const market = require(BUILD + '/lib/nameMarket.js');
const config = require(BUILD + '/config.js');

const entries = [
  { id: 1n, name: 'elonmusk' },
  { id: 2n, name: 'donaldtrump' },
  { id: 3n, name: '888' },
  { id: 4n, name: 'abc' },
  { id: 5n, name: 'abcd1234' },
  { id: 6n, name: 'zapzap' },
];
const listings = new Map([
  ['4', { tokenId: 4n, seller: '0x1111111111111111111111111111111111111111', price: 20n, expiresAt: 9999999999n, valid: true }],
  ['6', { tokenId: 6n, seller: '0x2222222222222222222222222222222222222222', price: 10n, expiresAt: 9999999999n, valid: false }],
]);
const mine = new Set(['3', '6']);
const ids = (list) => list.map((e) => e.id.toString()).join(',');

check(
  'default sort is digit-first then alphabetical',
  ids(market.filterNames(entries, listings, mine, {
    query: '', length: 0, scope: 'all', sort: 'default',
  })) === '3,4,5,2,1,6',
);
check(
  'substring + 8+ length filter',
  ids(market.filterNames(entries, listings, mine, {
    query: '123', length: 8, scope: 'all', sort: 'alpha',
  })) === '5',
);
check(
  'listed scope excludes stale + price ascending valid only',
  ids(market.filterNames(entries, listings, mine, {
    query: '', length: 0, scope: 'listed', sort: 'priceAsc',
  })) === '4' &&
    ids(market.filterNames(entries, listings, mine, {
      query: '', length: 0, scope: 'all', sort: 'priceAsc',
    })).startsWith('4,'),
);
check(
  'mine scope + newest',
  ids(market.filterNames(entries, listings, mine, {
    query: '', length: 0, scope: 'mine', sort: 'newest',
  })) === '6,3',
);
check(
  'length sort',
  ids(market.filterNames(entries, listings, mine, {
    query: '', length: 0, scope: 'all', sort: 'length',
  })) === '3,4,6,5,1,2',
);

// Hand-built getListings return: 4 arrays, offsets 128/224/320/416.
const word = (v) => BigInt(v).toString(16).padStart(64, '0');
const addrWord = (a) => a.replace(/^0x/, '').padStart(64, '0');
const encoded =
  '0x' +
  word(128) + word(224) + word(320) + word(416) +
  word(2) + word(4) + word(6) +
  word(2) +
  addrWord('0x1111111111111111111111111111111111111111') +
  addrWord('0x2222222222222222222222222222222222222222') +
  word(2) + word(20) + word(10) +
  word(2) + word(1893456000) + word(1893456001);
const decoded = market.decodeListings(encoded);
check(
  'getListings ABI decode',
  decoded.length === 2 &&
    decoded[0].tokenId === 4n &&
    decoded[1].price === 10n &&
    decoded[1].seller.endsWith('2222') &&
    decoded[0].expiresAt === 1893456000n,
);
check(
  'listingDetails decode + inactive',
  market.decodeListingDetails(4n, '0x' + addrWord('0x1111111111111111111111111111111111111111') + word(20) + word(1893456000) + word(1))?.expiresAt === 1893456000n &&
    market.decodeListingDetails(4n, '0x' + addrWord('0x1111111111111111111111111111111111111111') + word(20) + word(1893456000) + word(0)) === null,
);
check(
  'listingIsValid: owner/approval/expiry all required',
  market.listingIsValid({ tokenId: 4n, seller: '0x1111111111111111111111111111111111111111', price: 20n, expiresAt: 2000n }, '0x1111111111111111111111111111111111111111', true, 1000) === true &&
    market.listingIsValid({ tokenId: 4n, seller: '0x1111111111111111111111111111111111111111', price: 20n, expiresAt: 2000n }, '0x2222222222222222222222222222222222222222', true, 1000) === false &&
    market.listingIsValid({ tokenId: 4n, seller: '0x1111111111111111111111111111111111111111', price: 20n, expiresAt: 2000n }, '0x1111111111111111111111111111111111111111', false, 1000) === false &&
    market.listingIsValid({ tokenId: 4n, seller: '0x1111111111111111111111111111111111111111', price: 20n, expiresAt: 999n }, '0x1111111111111111111111111111111111111111', true, 1000) === false,
);
check('marketplace configured to deployed address', config.CAWNAME_MARKETPLACE === '0x54f6b49e74c3AeaD1a00e9c3F0fA5fd14F679BFC');
check('market selectors pinned', config.SEL.marketBuyWithMaxPriceAndMinDeposit === '0xdc5d6bcf' && config.SEL.marketListingDetails === '0x3b418004' && config.SEL.marketCancelStale === '0xe333b097' && config.SEL.marketUpdatePrice === '0x82367b2d' && config.SEL.marketFeeBps === '0x24a9d853' && !('marketBuy' in config.SEL));
const marketSrc = readFileSync(new URL('../src/lib/nameMarket.ts', import.meta.url), 'utf8');
check('allowance reset on any difference incl excess', marketSrc.includes('allow !== expectedPrice'));
check('qCAW balance checked before approval', marketSrc.indexOf('qcawBalance(signer.address)') < marketSrc.indexOf('allow !== expectedPrice'));
check('buy uses buyWithMaxPriceAndMinDeposit', marketSrc.includes('SEL.marketBuyWithMaxPriceAndMinDeposit') && marketSrc.includes('word(expectedDeposit)'));
check('fee + constants verified before writes', marketSrc.includes('market-fee-not-zero') && marketSrc.includes('market-constants-unverified'));
check('bytecode sha256 verified before writes, audited hash pinned', marketSrc.includes('market-bytecode-unverified') && marketSrc.includes('eth_getCode') && config.CAWNAME_MARKETPLACE_CODE_SHA256 === 'e1fdb2d855c5cbc69b5415137138dd2807b636a29115c157eadf5bed5a4f0d04');
check('search rank exact>prefix>substring', (() => { const es=[{id:1n,name:'xabc'},{id:2n,name:'abc'},{id:3n,name:'abcd'}]; return ids(market.filterNames(es,new Map(),new Set(),{query:'abc',length:0,scope:'all',sort:'alpha'}))==='2,3,1'; })());
const screenSrc = readFileSync(new URL('../src/screens/NameMarketScreen.tsx', import.meta.url), 'utf8');
check('listing price display integer-part only, raw exact internally', screenSrc.includes('fmtPriceInt(listing.price)') && screenSrc.includes('buyName(kind, secret, entry.id, freshPrice, minDeposit)') && screenSrc.includes("? '+' : ''") && screenSrc.includes('fmtExactDec(freshPrice, 18)'));
check('deposited display stays exact decimal', screenSrc.includes('fmtExactDec(detail.deposited, 18)'));
check('cancelStale + updatePrice wired', marketSrc.includes('SEL.marketCancelStale') && marketSrc.includes('SEL.marketUpdatePrice'));

const drawer = readFileSync(new URL('../src/components/Drawer.tsx', import.meta.url), 'utf8');
check('no X mirror entry in drawer', !/X転写|Mirror/.test(drawer));
check('ETH-QL1 development entry in drawer', drawer.includes('drawer.ethQl1'));
check('name market entry in drawer', drawer.includes('drawer.nameMarket'));

const appJson = JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8'));
check('version bumped', appJson.expo.version === '0.7.17' && appJson.expo.android.versionCode === 65);

const media = require(BUILD + '/lib/mediaApi.js');
check(
  'delete-own signed message exact',
  media.buildOwnPostMessage({
    action: 'delete-own',
    nameId: '4062',
    cawId: '0xABCDEF',
    txHash: '0x1234ABCD',
    ts: 1766467200,
  }) ===
    [
      'CAW Media v1',
      'action: delete-own',
      'name: 4062',
      'sha256: e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      'caw: 0xabcdef',
      'tx: 0x1234abcd',
      'ts: 1766467200',
    ].join('\n'),
);
const mediaSrc = readFileSync(new URL('../src/lib/mediaApi.ts', import.meta.url), 'utf8');
check('post op endpoint + body fields', mediaSrc.includes("'/v1/post/op'") && mediaSrc.includes('nameId: String(fields.nameId)'));
const uiSrc = readFileSync(new URL('../src/components/ui.tsx', import.meta.url), 'utf8');
check('own-post gate on delete button', uiSrc.includes('app.myTokens.some((t) => t.id === item.senderId)'));
const i18nSrc = readFileSync(new URL('../src/i18n.ts', import.meta.url), 'utf8');
check('honest delete wording JA', i18nSrc.includes('チェーン上の投稿は消せず'));
check('restore availability wording JA', i18nSrc.includes('削除した自分の投稿'));


/* ---- RPC timeout / invalid-response / mutex / cap (H5-H8) ---- */
const core = require(BUILD + '/lib/cawCore.js');
const api = require(BUILD + '/lib/cawApi.js');

check('RPC timeout is 15s (10-20s band)', api.RPC_TIMEOUT_MS === 15000);
check(
  'parseAmount uint256 cap',
  core.parseAmount('1.5') === 15n * 10n ** 17n &&
    core.parseAmount(
      // floor((2^256-1)/1e18) whole tokens still parses; +1 token overflows
      ((2n ** 256n - 1n) / 10n ** 18n).toString(),
    ) !== null &&
    core.parseAmount(
      ((2n ** 256n - 1n) / 10n ** 18n + 1n).toString(),
    ) === null &&
    core.parseAmount('9'.repeat(200)) === null &&
    core.parseAmount('0') === 0n,
);
check(
  'decodeNameDetail: invalid slot is null, real zero stays 0',
  (() => {
    const zeroWord = '0x' + '0'.repeat(64);
    const ownerWord = '0x' + '0'.repeat(24) + '11'.repeat(20);
    const a = market.decodeNameDetail('0x', '0x');
    const b = market.decodeNameDetail(ownerWord, zeroWord);
    const c = market.decodeNameDetail(zeroWord, 'garbage');
    const d = market.decodeNameDetail(null, null);
    return (
      a.owner === null && a.deposited === null &&
      b.owner.endsWith('1111') && b.deposited === 0n &&
      c.owner === null && c.deposited === null &&
      d.owner === null && d.deposited === null
    );
  })(),
);
check(
  'decodeListingDetails: malformed throws, inactive is null',
  (() => {
    const throws = (h) => {
      try { market.decodeListingDetails(4n, h); return false; }
      catch (e) { return e.message === 'invalid-rpc-response'; }
    };
    return (
      throws('0x') &&
      throws('0xzz') &&
      // active=1 but zero seller / zero price
      throws('0x' + word(0) + word(0) + word(1893456000) + word(1)) &&
      // active not 0/1
      throws('0x' + addrWord('0x1111111111111111111111111111111111111111') + word(20) + word(1893456000) + word(2)) &&
      market.decodeListingDetails(4n, '0x' + word(0) + word(0) + word(0) + word(0)) === null
    );
  })(),
);
check(
  'decodeListings: malformed throws instead of garbage/empty',
  (() => {
    const throws = (h) => {
      try { market.decodeListings(h); return false; }
      catch (e) { return e.message === 'invalid-rpc-response'; }
    };
    return (
      throws('0x') &&
      throws('not hex') &&
      // offsets point past the payload
      throws('0x' + word(9999) + word(224) + word(320) + word(416)) &&
      // array lengths disagree (ids 2, sellers 1)
      throws(
        '0x' + word(128) + word(224) + word(288) + word(384) +
        word(2) + word(4) + word(6) +
        word(1) + addrWord('0x1111111111111111111111111111111111111111') +
        word(2) + word(20) + word(10) +
        word(2) + word(1893456000) + word(1893456001),
      )
    );
  })(),
);

// Mutex: concurrent write rejected, never queued; released on throw.
{
  let release;
  const gate = new Promise((r) => { release = r; });
  const first = market.runMarketWriteExclusive(async () => {
    await gate;
    return 'first';
  });
  let busyMsg = '';
  try {
    await market.runMarketWriteExclusive(async () => 'second');
  } catch (e) { busyMsg = e.message; }
  release();
  const firstResult = await first;
  let threw = false;
  try {
    await market.runMarketWriteExclusive(async () => { throw new Error('x'); });
  } catch { threw = true; }
  const after = await market.runMarketWriteExclusive(async () => 'after');
  check(
    'market write mutex rejects concurrent, releases after throw',
    busyMsg === 'market-busy' && firstResult === 'first' && threw && after === 'after' && market.marketWriteBusy() === false,
  );
}

// RPC layer with a stubbed fetch.
{
  const realFetch = globalThis.fetch;
  const jsonRes = (body, ok = true, status = 200) => ({
    ok, status, json: async () => body,
  });
  const wordHex = (v) => '0x' + BigInt(v).toString(16).padStart(64, '0');
  try {
    // Valid word read.
    globalThis.fetch = async () => jsonRes({ jsonrpc: '2.0', id: 1, result: wordHex(7) });
    check('readUint valid word', (await api.readUint('0x' + '11'.repeat(20), '0x00')) === 7n);
    // '0x' returndata must throw, not decode to 0.
    globalThis.fetch = async () => jsonRes({ result: '0x' });
    let m1 = '';
    try { await api.readUint('0x' + '11'.repeat(20), '0x00'); } catch (e) { m1 = e.message; }
    // Non-hex / wrong-type result must throw.
    globalThis.fetch = async () => jsonRes({ result: 123 });
    let m2 = '';
    try { await api.ethCall('0x' + '11'.repeat(20), '0x00'); } catch (e) { m2 = e.message; }
    // Missing result must throw.
    globalThis.fetch = async () => jsonRes({ jsonrpc: '2.0', id: 1 });
    let m3 = '';
    try { await api.rpc('eth_blockNumber', []); } catch (e) { m3 = e.message; }
    // HTTP error must throw even with a JSON body.
    globalThis.fetch = async () => jsonRes({ result: wordHex(1) }, false, 500);
    let m4 = '';
    try { await api.rpc('eth_blockNumber', []); } catch (e) { m4 = e.message; }
    check(
      'invalid RPC responses throw, never 0',
      m1 === 'invalid-rpc-response' && m2 === 'invalid-rpc-response' &&
        m3 === 'invalid-rpc-response' && m4 === 'rpc-http-500',
    );
    // Batch slots: error / '0x' / short stay null, valid passes.
    globalThis.fetch = async () => jsonRes([
      { id: 1, result: wordHex(5) },
      { id: 2, error: { message: 'revert' } },
      { id: 3, result: '0x' },
      { id: 4, result: '0x1234' },
    ]);
    const slots = await api.ethCallBatch([
      { to: '0x' + '11'.repeat(20), data: '0x00' },
      { to: '0x' + '11'.repeat(20), data: '0x00' },
      { to: '0x' + '11'.repeat(20), data: '0x00' },
      { to: '0x' + '11'.repeat(20), data: '0x00' },
    ]);
    check(
      'batch invalid slots are null, not zero',
      slots[0] === wordHex(5) && slots[1] === null && slots[2] === null && slots[3] === null,
    );
    // Batch transport failure: null slots, NO sequential fan-out.
    let fetchCalls = 0;
    globalThis.fetch = async () => { fetchCalls++; throw new Error('down'); };
    const downSlots = await api.ethCallBatch([
      { to: '0x' + '11'.repeat(20), data: '0x00' },
      { to: '0x' + '11'.repeat(20), data: '0x00' },
    ]);
    check(
      'batch transport failure yields nulls without fan-out',
      downSlots.every((v) => v === null) && fetchCalls === 1,
    );
    // Batch refused (non-array JSON): sequential fallback still works.
    fetchCalls = 0;
    globalThis.fetch = async (url, init) => {
      fetchCalls++;
      const body = JSON.parse(init.body);
      if (Array.isArray(body)) return jsonRes({ error: { message: 'batch not supported' } });
      return jsonRes({ result: wordHex(9) });
    };
    const fbSlots = await api.ethCallBatch([
      { to: '0x' + '11'.repeat(20), data: '0x00' },
      { to: '0x' + '11'.repeat(20), data: '0x00' },
    ]);
    check(
      'batch refusal falls back to sequential calls',
      fbSlots.every((v) => v === wordHex(9)) && fetchCalls === 3,
    );
    // Timeout covers a hung request AND a hung body.
    const hangUntilAbort = (signal) => new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(new Error('aborted')));
    });
    globalThis.fetch = (url, init) => hangUntilAbort(init.signal);
    let t1 = '';
    try { await api.rpcAt('https://example.invalid', 'eth_blockNumber', [], 50); }
    catch (e) { t1 = e.message; }
    globalThis.fetch = async (url, init) => ({
      ok: true, status: 200, json: () => hangUntilAbort(init.signal),
    });
    let t2 = '';
    try { await api.rpcAt('https://example.invalid', 'eth_blockNumber', [], 50); }
    catch (e) { t2 = e.message; }
    check('RPC timeout covers headers and body', t1 === 'rpc-timeout' && t2 === 'rpc-timeout');
  } finally {
    globalThis.fetch = realFetch;
  }
}

check(
  'all four market writes run under the mutex',
  ['listNameInner', 'updateListingPriceInner', 'cancelListingInner', 'buyNameInner']
    .every((n) => marketSrc.includes(n)) &&
    (marketSrc.match(/return runMarketWriteExclusive\(/g) || []).length === 4,
);
check(
  'provider request timeout set for market sends',
  marketSrc.includes('new FetchRequest(RPC)') && marketSrc.includes('req.timeout = 15000'),
);
check(
  'revive path: re-approval before updatePrice, owner-gated',
  marketSrc.includes('ensureApproval(signer, tokenId)') &&
    marketSrc.indexOf('ensureApproval(signer, tokenId)') <
      marketSrc.indexOf('SEL.marketUpdatePrice') &&
    marketSrc.includes("'already-listed'"),
);
check(
  'cancelStale only when provably stale',
  marketSrc.includes('provablyStale') && marketSrc.includes('fresh.approved === false'),
);
check(
  'unknown balance/deposit abort as rpc-unreadable, not insufficient/zero',
  marketSrc.includes("if (bal === null) throw new Error('rpc-unreadable')") &&
    marketSrc.includes("if (fresh.deposited === null) throw new Error('rpc-unreadable')"),
);
check(
  'price asserted within uint256 before sends',
  marketSrc.includes('price > UINT256_MAX') && marketSrc.includes('assertPrice(expectedPrice)'),
);
check(
  'screen: success vs refresh-failure vs unconfirmed messaging',
  screenSrc.includes("tr('market.doneRefreshFail')") &&
    screenSrc.includes("tr('hs.unconfirmed')") &&
    screenSrc.includes("tr('market.busy')") &&
    screenSrc.includes("tr('market.unreadable')"),
);
check(
  'screen: revive + third-party cancelStale UI wired',
  screenSrc.includes("openPriceSheet(item, 'revive'") &&
    screenSrc.includes('confirmCancel(item, true)') &&
    screenSrc.includes("tr('market.cancelStale')"),
);
check(
  'screen: unknown deposit blocks buy confirmation',
  screenSrc.includes('if (fresh.deposited === null)'),
);
const i18nMarket = readFileSync(new URL('../src/i18n.ts', import.meta.url), 'utf8');
check(
  'new market i18n keys in EN + JA (all dicts carry the key)',
  ['market.doneRefreshFail', 'market.busy', 'market.unreadable', 'market.revive', 'market.cancelStale', 'market.cancelStaleBody']
    .every((k) => (i18nMarket.split("'" + k + "'").length - 1) === 20) &&
    i18nMarket.includes('出品を復活') && i18nMarket.includes('古い出品を消す'),
);
const apiSrc = readFileSync(new URL('../src/lib/cawApi.ts', import.meta.url), 'utf8');
check(
  'cawApi RPC fetches carry an abort signal',
  apiSrc.includes('new AbortController()') && apiSrc.includes('signal: ctl.signal') &&
    apiSrc.includes('RPC_TIMEOUT_MS = 15000'),
);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
