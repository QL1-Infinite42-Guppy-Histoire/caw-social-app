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
check('version bumped', appJson.expo.version === '0.7.16' && appJson.expo.android.versionCode === 64);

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

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
