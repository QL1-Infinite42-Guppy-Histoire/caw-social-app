/**
 * CAWname search + fee-free marketplace reads/writes.
 *
 * Names come from the append-only on-device directory
 * (nameDirectory.ts: totalSupply + usernames(id-1)). Owner and
 * deposited-qCAW details are read only for the rows actually
 * shown, in JSON-RPC batches, so a 5,000+ name directory never
 * turns into 5,000 individual requests on open.
 *
 * The marketplace contract is configured in config.ts
 * (CAWNAME_MARKETPLACE). While that constant is empty the market
 * is honestly unavailable: search still works, no listings are
 * invented, and every write builder refuses to run.
 */
import {
  CAWNAME_MARKETPLACE,
  CAWNAME_MARKETPLACE_CODE_SHA256,
  CAW_NAME,
  CHAIN_ID,
  QCAW,
  RPC,
  SEL,
} from '../config';
import {
  FetchRequest,
  JsonRpcProvider,
  Wallet,
  getBytes,
  sha256,
} from 'ethers';

import {
  ethCall,
  ethCallBatch,
  isHexData,
  isWordData,
  qcawAllowance,
  qcawBalance,
  readUint,
  rpc,
} from './cawApi';
import { UINT256_MAX, encAddr, strip, word } from './cawCore';
import type { NameEntry } from './nameDirectory';
import { sendCalldata, signerFor } from './wallet';
import type { WalletKind } from './walletStore';

export interface MarketListing {
  tokenId: bigint;
  seller: string;
  price: bigint; // qCAW wei (18 decimals)
  expiresAt: bigint; // unix seconds; list() defaults to +30 days
  /** False = stale/expired (seller no longer owner, approval
   *  gone, or past expiry). Stale listings are never buyable;
   *  they stay visible only so seller/owner can cancel them.
   *  Undefined in pure filter tests means "assume valid". */
  valid?: boolean;
}

export interface NameDetail {
  owner: string | null;
  deposited: bigint | null; // qCAW deposited inside the name
}

export type NameScope = 'all' | 'listed' | 'mine';
export type NameSort =
  | 'default'
  | 'alpha'
  | 'length'
  | 'newest'
  | 'priceAsc'
  | 'priceDesc';

export interface NameFilter {
  query: string;
  /** 0 = all lengths, 1..7 exact, 8 = 8 or more. */
  length: number;
  scope: NameScope;
  sort: NameSort;
}

export const marketConfigured = (): boolean =>
  /^0x[0-9a-fA-F]{40}$/.test(CAWNAME_MARKETPLACE) &&
  !/^0x0{40}$/i.test(CAWNAME_MARKETPLACE);

const digitFirst = (name: string): number => (/^[0-9]/.test(name) ? 0 : 1);
const byAlpha = (a: NameEntry, b: NameEntry): number =>
  a.name.toLowerCase().localeCompare(b.name.toLowerCase()) ||
  (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Pure filter/sort over directory entries. Default order is the
 * directory convention: digit-starting names first, then
 * alphabetical. Price sorts put listed names first (unlisted
 * names have no price and sink to the end in default order).
 */
export function filterNames(
  entries: NameEntry[],
  listings: Map<string, MarketListing>,
  myIds: Set<string>,
  f: NameFilter,
): NameEntry[] {
  const q = f.query.trim().toLowerCase();
  const out = entries.filter((e) => {
    if (q && !e.name.toLowerCase().includes(q)) return false;
    if (f.length === 8) {
      if (e.name.length < 8) return false;
    } else if (f.length > 0 && e.name.length !== f.length) return false;
    if (f.scope === 'listed') {
      const l = listings.get(e.id.toString());
      if (!l || l.valid === false) return false;
    }
    if (f.scope === 'mine' && !myIds.has(e.id.toString())) return false;
    return true;
  });
  const priceOf = (e: NameEntry): bigint | null => {
    const l = listings.get(e.id.toString());
    return l && l.valid !== false ? l.price : null;
  };
  const rank = (e: NameEntry): number => {
    if (!q) return 0;
    const n = e.name.toLowerCase();
    return n === q ? 0 : n.startsWith(q) ? 1 : 2;
  };
  out.sort((a, b) => {
    const r = rank(a) - rank(b);
    if (r !== 0) return r;
    switch (f.sort) {
      case 'alpha':
        return byAlpha(a, b);
      case 'length':
        return (
          a.name.length - b.name.length ||
          digitFirst(a.name) - digitFirst(b.name) ||
          byAlpha(a, b)
        );
      case 'newest':
        return a.id > b.id ? -1 : a.id < b.id ? 1 : 0;
      case 'priceAsc':
      case 'priceDesc': {
        const pa = priceOf(a);
        const pb = priceOf(b);
        if (pa === null && pb === null)
          return digitFirst(a.name) - digitFirst(b.name) || byAlpha(a, b);
        if (pa === null) return 1;
        if (pb === null) return -1;
        if (pa !== pb) {
          const lt = pa < pb ? -1 : 1;
          return f.sort === 'priceAsc' ? lt : -lt;
        }
        return byAlpha(a, b);
      }
      default:
        return digitFirst(a.name) - digitFirst(b.name) || byAlpha(a, b);
    }
  });
  return out;
}

/* ---------- ABI decoding for the marketplace views ---------- */

/** Word at byteOff, or null when the payload is not well-formed
 *  hex or the word runs past its end. Invalid RPC returndata
 *  must decode to "unknown" (null), never to 0 / zero address:
 *  a fabricated 0 deposit would silently drop the buy path's
 *  minDeposit protection, and a fabricated zero owner would
 *  misclassify listings. */
const wordAt = (hex: string, byteOff: number): bigint | null => {
  if (!/^[0-9a-fA-F]*$/.test(hex) || hex.length % 2 !== 0) return null;
  if (byteOff < 0 || (byteOff + 32) * 2 > hex.length) return null;
  return BigInt('0x' + hex.slice(byteOff * 2, byteOff * 2 + 64));
};
const addrAt = (hex: string, byteOff: number): string | null => {
  if (wordAt(hex, byteOff) === null) return null;
  return '0x' + hex.slice(byteOff * 2 + 24, byteOff * 2 + 64);
};
const ZERO_ADDR = '0x0000000000000000000000000000000000000000';
/** Non-zero address word, or null (unknown / invalid). */
const ownerAt = (hex: string, byteOff: number): string | null => {
  const a = addrAt(hex, byteOff);
  return a && a.toLowerCase() !== ZERO_ADDR ? a : null;
};
/** ABI bool word: true/false, or null when not exactly 0/1. */
const boolAt = (hex: string, byteOff: number): boolean | null => {
  const v = wordAt(hex, byteOff);
  return v === 1n ? true : v === 0n ? false : null;
};

/** Decode getListings(uint256,uint256) returns
 *  (uint256[] tokenIds, address[] sellers, uint256[] prices,
 *   uint256[] expiresAts). Structurally malformed returndata
 *  THROWS 'invalid-rpc-response' so callers keep their last
 *  known listings instead of painting garbage/empty. */
export function decodeListings(hexIn: string): MarketListing[] {
  if (!isHexData(hexIn)) throw new Error('invalid-rpc-response');
  const hex = strip(hexIn);
  const offsets = [0, 32, 64, 96].map((o) => wordAt(hex, o));
  if (offsets.some((o) => o === null)) {
    throw new Error('invalid-rpc-response');
  }
  const arrays: bigint[][] = [];
  let n: bigint | null = null;
  for (const offBig of offsets as bigint[]) {
    if (offBig % 32n !== 0n || offBig > BigInt(hex.length / 2)) {
      throw new Error('invalid-rpc-response');
    }
    const off = Number(offBig);
    const len = wordAt(hex, off);
    if (len === null || (n !== null && len !== n)) {
      throw new Error('invalid-rpc-response');
    }
    n = len;
    // The whole array must fit inside the payload.
    if (BigInt(off + 32) + len * 32n > BigInt(hex.length / 2)) {
      throw new Error('invalid-rpc-response');
    }
    const vals: bigint[] = [];
    for (let i = 0; i < Number(len); i++) {
      const v = wordAt(hex, off + 32 + i * 32);
      if (v === null) throw new Error('invalid-rpc-response');
      vals.push(v);
    }
    arrays.push(vals);
  }
  const [ids, , prices, expires] = arrays;
  const sellersOff = Number(offsets[1]);
  const out: MarketListing[] = [];
  for (let i = 0; i < ids.length; i++) {
    const seller = addrAt(hex, sellersOff + 32 + i * 32);
    if (!seller) throw new Error('invalid-rpc-response');
    out.push({
      tokenId: ids[i],
      seller,
      price: prices[i],
      expiresAt: expires[i],
    });
  }
  return out;
}

/** Decode listingDetails(uint256) returns
 *  (address seller, uint256 price, uint256 expiresAt, bool active).
 *  Null only for a well-formed inactive listing; malformed
 *  returndata (short, non-hex, active not 0/1, active with a
 *  zero seller or zero price) throws 'invalid-rpc-response'
 *  so a write path aborts instead of acting on a phantom. */
export function decodeListingDetails(
  tokenId: bigint,
  hexIn: string,
): MarketListing | null {
  if (!isHexData(hexIn)) throw new Error('invalid-rpc-response');
  const hex = strip(hexIn);
  const seller = addrAt(hex, 0);
  const price = wordAt(hex, 32);
  const expiresAt = wordAt(hex, 64);
  const active = boolAt(hex, 96);
  if (!seller || price === null || expiresAt === null || active === null) {
    throw new Error('invalid-rpc-response');
  }
  if (!active) return null;
  if (seller.toLowerCase() === ZERO_ADDR || price === 0n) {
    throw new Error('invalid-rpc-response');
  }
  return { tokenId, seller, price, expiresAt };
}

/** Owner + deposited qCAW from two batch slots. A missing or
 *  malformed slot stays null (unknown) — never a fake zero
 *  owner/deposit. A real on-chain 0 deposit still reads 0n. */
export function decodeNameDetail(
  ownerHex: string | null,
  balHex: string | null,
): NameDetail {
  return {
    owner:
      ownerHex && isWordData(ownerHex)
        ? ownerAt(strip(ownerHex), 0)
        : null,
    deposited:
      balHex && isWordData(balHex) ? wordAt(strip(balHex), 0) : null,
  };
}

/** A listing is buyable only while unexpired, the seller is
 *  still the current owner, and marketplace approval stands. */
export function listingIsValid(
  l: MarketListing,
  owner: string | null,
  approved: boolean,
  nowSec: number,
): boolean {
  return (
    l.price > 0n &&
    l.expiresAt > BigInt(nowSec) &&
    !!owner &&
    owner.toLowerCase() === l.seller.toLowerCase() &&
    approved
  );
}

/** isApprovedForAll(owner, marketplace): true/false, or null
 *  when the read failed or returned malformed data. */
async function approvedForAll(owner: string): Promise<boolean | null> {
  const hex = await ethCall(
    CAW_NAME,
    SEL.isApprovedForAll + encAddr(owner) + encAddr(CAWNAME_MARKETPLACE),
  ).catch(() => null);
  if (!hex || !isWordData(hex)) return null;
  return boolAt(strip(hex), 0);
}

/** Marketplace approval for this token, tri-state: true =
 *  proven approved (per-token or for-all), false = proven not
 *  approved, null = unreadable. Write paths must treat null
 *  as "abort", not as false — sending a needless approval (or
 *  worse, assuming a listing is stale) on an unreadable read
 *  is how users pay gas for phantom state. */
async function approvalPresent(
  tokenId: bigint,
  owner: string,
): Promise<boolean | null> {
  const hex = await ethCall(
    CAW_NAME,
    SEL.getApproved + word(tokenId),
  ).catch(() => null);
  const approved =
    hex && isWordData(hex) ? addrAt(strip(hex), 0) : null;
  if (
    approved &&
    approved.toLowerCase() === CAWNAME_MARKETPLACE.toLowerCase()
  ) {
    return true;
  }
  const forAll = await approvedForAll(owner);
  if (forAll === true) return true;
  // Proven absent only when BOTH reads answered: per-token
  // approval is some other address (or zero) AND for-all is
  // false. Any unreadable leg leaves the answer unknown.
  if (forAll === false && approved !== null) return false;
  return null;
}

const PAGE = 200;
/** Hard page cap (10,000 listings): a broken/malicious RPC
 *  answering full pages forever must not loop the app. */
const MAX_PAGES = 50;

/** Every active listing, paged through getListings, each
 *  classified valid/stale against current owner + approval +
 *  expiry (batched owner/approval reads). Stale entries stay
 *  in the map with valid=false so seller/owner/anyone can
 *  cancel them; buy paths and the Listed scope ignore them.
 *  Malformed pages throw (callers keep last known listings);
 *  an unreadable owner/approval classifies as not-valid —
 *  the write paths re-read fresh and abort on unknown. */
export async function fetchListings(): Promise<
  Map<string, MarketListing>
> {
  const map = new Map<string, MarketListing>();
  if (!marketConfigured()) return map;
  const all: MarketListing[] = [];
  for (let pageNo = 0; ; pageNo++) {
    if (pageNo >= MAX_PAGES) throw new Error('invalid-rpc-response');
    const hex = await ethCall(
      CAWNAME_MARKETPLACE,
      SEL.marketGetListings + word(pageNo * PAGE) + word(PAGE),
    );
    const page = decodeListings(hex);
    all.push(
      ...page.filter(
        (l) =>
          l.price > 0n && l.seller.toLowerCase() !== ZERO_ADDR,
      ),
    );
    if (page.length < PAGE) break;
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const CHUNK = 60;
  for (let i = 0; i < all.length; i += CHUNK) {
    const slice = all.slice(i, i + CHUNK);
    const calls: { to: string; data: string }[] = [];
    for (const l of slice) {
      calls.push({ to: CAW_NAME, data: SEL.ownerOf + word(l.tokenId) });
      calls.push({
        to: CAW_NAME,
        data: SEL.getApproved + word(l.tokenId),
      });
    }
    const res = await ethCallBatch(calls);
    // isApprovedForAll only where per-token approval is absent,
    // cached per seller.
    const forAllCache = new Map<string, boolean | null>();
    for (let j = 0; j < slice.length; j++) {
      const l = slice[j];
      const owner = decodeNameDetail(res[j * 2], null).owner;
      const apprHex = res[j * 2 + 1];
      const apprAddr =
        apprHex && isWordData(apprHex)
          ? addrAt(strip(apprHex), 0)
          : null;
      let approved: boolean | null =
        apprAddr &&
        apprAddr.toLowerCase() === CAWNAME_MARKETPLACE.toLowerCase()
          ? true
          : null;
      if (approved !== true && owner) {
        const key = owner.toLowerCase();
        if (!forAllCache.has(key)) {
          forAllCache.set(key, await approvedForAll(owner));
        }
        const forAll = forAllCache.get(key) ?? null;
        approved =
          forAll === true
            ? true
            : forAll === false && apprAddr !== null
              ? false
              : null;
      }
      map.set(l.tokenId.toString(), {
        ...l,
        valid: listingIsValid(l, owner, approved === true, nowSec),
      });
    }
  }
  return map;
}

export async function fetchListing(
  tokenId: bigint,
): Promise<MarketListing | null> {
  if (!marketConfigured()) return null;
  const hex = await ethCall(
    CAWNAME_MARKETPLACE,
    SEL.marketListingDetails + word(tokenId),
  );
  // decodeListingDetails throws on malformed returndata; null
  // here means a well-formed inactive listing only.
  return decodeListingDetails(tokenId, hex);
}

export interface FreshListing {
  listing: MarketListing | null;
  owner: string | null;
  deposited: bigint | null;
  /** Tri-state marketplace approval (null = unreadable). */
  approved: boolean | null;
  valid: boolean;
}

/** Fresh listing + owner + approval + deposited qCAW, read
 *  right before a confirmation/write — never stale UI state.
 *  Unknown owner/deposit/approval stay null; `valid` is true
 *  only when every leg is proven. */
export async function fetchFreshListing(
  tokenId: bigint,
): Promise<FreshListing> {
  const [listing, detail] = await Promise.all([
    fetchListing(tokenId),
    fetchNameDetails([tokenId]).then(
      (m) => m.get(tokenId.toString()) ?? null,
    ),
  ]);
  const owner = detail?.owner ?? null;
  const approved =
    listing && owner
      ? await approvalPresent(tokenId, owner)
      : null;
  const valid = listing
    ? listingIsValid(
        listing,
        owner,
        approved === true,
        Math.floor(Date.now() / 1000),
      )
    : false;
  return {
    listing: listing ? { ...listing, valid } : null,
    owner,
    deposited: detail?.deposited ?? null,
    approved,
    valid,
  };
}

/** Owner + deposited qCAW for a page of ids, batched. A failed
 *  or malformed slot stays null (unknown), never a fake
 *  zero/address. */
export async function fetchNameDetails(
  ids: bigint[],
): Promise<Map<string, NameDetail>> {
  const out = new Map<string, NameDetail>();
  const CHUNK = 60; // 2 calls per id -> 120 calls per batch
  for (let i = 0; i < ids.length; i += CHUNK) {
    const slice = ids.slice(i, i + CHUNK);
    const calls: { to: string; data: string }[] = [];
    for (const id of slice) {
      calls.push({ to: CAW_NAME, data: SEL.ownerOf + word(id) });
      calls.push({ to: CAW_NAME, data: SEL.cawBalanceOf + word(id) });
    }
    const res = await ethCallBatch(calls);
    slice.forEach((id, j) => {
      out.set(
        id.toString(),
        decodeNameDetail(res[j * 2], res[j * 2 + 1]),
      );
    });
  }
  return out;
}

/* ---------- writes (in-app wallet) ---------- */

/**
 * Single-execution mutex for ALL marketplace writes. A list /
 * update / cancel / buy is a multi-step sequence (fresh reads,
 * maybe an approval tx, then the market tx) signed from one
 * wallet: two overlapping sequences could interleave approvals
 * and sends, double-submit, or act on each other's state.
 * A second write while one is in flight is REJECTED with
 * 'market-busy' — never queued, because queued intent would
 * execute later against state the user no longer sees.
 */
let marketWriteInFlight = false;
export async function runMarketWriteExclusive<T>(
  fn: () => Promise<T>,
): Promise<T> {
  if (marketWriteInFlight) throw new Error('market-busy');
  marketWriteInFlight = true;
  try {
    return await fn();
  } finally {
    marketWriteInFlight = false;
  }
}
export const marketWriteBusy = (): boolean => marketWriteInFlight;

/**
 * Marketplace signer on a provider whose every HTTP request
 * times out at 15 s. The shared wallet provider carries
 * ethers' 300 s FetchRequest default, so a hung endpoint
 * could stall a send (and hold the mutex above) for five
 * minutes; the receipt-confirmation window in sendCalldata
 * polls independently and is unaffected. Same RPC endpoint
 * and chain as the shared provider — only the timeout
 * differs.
 */
let marketProvider: JsonRpcProvider | null = null;
function marketSigner(kind: WalletKind, secret: string): Wallet {
  const base = signerFor(kind, secret);
  if (!marketProvider) {
    const req = new FetchRequest(RPC);
    req.timeout = 15000;
    marketProvider = new JsonRpcProvider(req, CHAIN_ID, {
      staticNetwork: true,
    });
  }
  return new Wallet(base.privateKey, marketProvider);
}

/** A price that can actually be ABI-encoded as uint256. */
function assertPrice(price: bigint): void {
  if (price <= 0n || price > UINT256_MAX) throw new Error('bad-price');
}

/** Before ANY marketplace write, fail closed unless ALL hold:
 *  - contract address configured;
 *  - runtime bytecode SHA-256 equals the audited constant
 *    (config CAWNAME_MARKETPLACE_CODE_SHA256);
 *  - feeBps() reads exactly 0 (fixed selector);
 *  - cawName() / qCaw() (fixed selectors) return exactly the
 *    configured CAW_NAME / QCAW constants. */
async function assertMarket(): Promise<void> {
  if (!marketConfigured()) throw new Error('market-not-configured');
  if (!/^[0-9a-f]{64}$/.test(CAWNAME_MARKETPLACE_CODE_SHA256)) {
    throw new Error('market-bytecode-unverified');
  }
  const code: unknown = await rpc('eth_getCode', [
    CAWNAME_MARKETPLACE,
    'latest',
  ]).catch(() => null);
  if (!isHexData(code) || code === '0x') {
    throw new Error('market-bytecode-unverified');
  }
  const hash = sha256(getBytes(code)).replace(/^0x/, '');
  if (hash !== CAWNAME_MARKETPLACE_CODE_SHA256) {
    throw new Error('market-bytecode-unverified');
  }
  const fee = await readUint(CAWNAME_MARKETPLACE, SEL.marketFeeBps);
  if (fee !== 0n) throw new Error('market-fee-not-zero');
  const [nameHex, qcawHex] = await Promise.all([
    ethCall(CAWNAME_MARKETPLACE, SEL.marketCawName).catch(() => null),
    ethCall(CAWNAME_MARKETPLACE, SEL.marketQCaw).catch(() => null),
  ]);
  const nameOk =
    !!nameHex &&
    isWordData(nameHex) &&
    addrAt(strip(nameHex), 0)?.toLowerCase() ===
      CAW_NAME.toLowerCase();
  const qcawOk =
    !!qcawHex &&
    isWordData(qcawHex) &&
    addrAt(strip(qcawHex), 0)?.toLowerCase() === QCAW.toLowerCase();
  if (!nameOk || !qcawOk) throw new Error('market-constants-unverified');
}

/** Approve the marketplace for this token when approval is
 *  proven absent; abort on unreadable approval instead of
 *  paying gas for a guess. */
async function ensureApproval(
  signer: Wallet,
  tokenId: bigint,
): Promise<void> {
  const approved = await approvalPresent(tokenId, signer.address);
  if (approved === null) throw new Error('rpc-unreadable');
  if (!approved) {
    await sendCalldata(
      signer,
      CAW_NAME,
      SEL.approve + encAddr(CAWNAME_MARKETPLACE) + word(tokenId),
    );
  }
}

async function listNameInner(
  kind: WalletKind,
  secret: string,
  tokenId: bigint,
  price: bigint,
): Promise<string> {
  assertPrice(price);
  await assertMarket();
  const signer = marketSigner(kind, secret);
  // Fresh owner + listing check BEFORE any NFT approval.
  const fresh = await fetchFreshListing(tokenId);
  if (!fresh.owner) throw new Error('rpc-unreadable');
  if (fresh.owner.toLowerCase() !== signer.address.toLowerCase()) {
    throw new Error('not-owner');
  }
  if (fresh.listing) {
    // A listing record already exists: list() would revert
    // "already listed". Own stale listing -> revive it via
    // updateListingPrice; someone else's stale listing ->
    // cancel it first. Either way, say so before any send.
    throw new Error(
      fresh.listing.seller.toLowerCase() ===
        signer.address.toLowerCase()
        ? 'already-listed'
        : 'listing-changed',
    );
  }
  await ensureApproval(signer, tokenId);
  return sendCalldata(
    signer,
    CAWNAME_MARKETPLACE,
    SEL.marketList + word(tokenId) + word(price),
  );
}

export function listName(
  kind: WalletKind,
  secret: string,
  tokenId: bigint,
  price: bigint,
): Promise<string> {
  return runMarketWriteExclusive(() =>
    listNameInner(kind, secret, tokenId, price),
  );
}

/**
 * Change the price of my listing — and, when my listing has
 * gone stale (expired and/or approval revoked) while I still
 * own the name, REVIVE it: re-approve first if needed, then
 * updatePrice, which the contract extends to a fresh 30-day
 * expiry. A listing whose name I transferred away cannot be
 * revived (owner check); cancel it instead.
 */
async function updateListingPriceInner(
  kind: WalletKind,
  secret: string,
  tokenId: bigint,
  price: bigint,
): Promise<string> {
  assertPrice(price);
  await assertMarket();
  const signer = marketSigner(kind, secret);
  const fresh = await fetchFreshListing(tokenId);
  if (!fresh.listing) throw new Error('listing-changed');
  const me = signer.address.toLowerCase();
  if (fresh.listing.seller.toLowerCase() !== me) {
    throw new Error('not-seller');
  }
  if (!fresh.owner) throw new Error('rpc-unreadable');
  if (fresh.owner.toLowerCase() !== me) {
    throw new Error('not-owner');
  }
  await ensureApproval(signer, tokenId);
  return sendCalldata(
    signer,
    CAWNAME_MARKETPLACE,
    SEL.marketUpdatePrice + word(tokenId) + word(price),
  );
}

export function updateListingPrice(
  kind: WalletKind,
  secret: string,
  tokenId: bigint,
  price: bigint,
): Promise<string> {
  return runMarketWriteExclusive(() =>
    updateListingPriceInner(kind, secret, tokenId, price),
  );
}

async function cancelListingInner(
  kind: WalletKind,
  secret: string,
  tokenId: bigint,
): Promise<string> {
  await assertMarket();
  const signer = marketSigner(kind, secret);
  const fresh = await fetchFreshListing(tokenId);
  if (!fresh.listing) throw new Error('listing-changed');
  const me = signer.address.toLowerCase();
  if (fresh.listing.seller.toLowerCase() === me) {
    // Original seller cancels their own listing — including
    // after transferring the name away (stale listing).
    return sendCalldata(
      signer,
      CAWNAME_MARKETPLACE,
      SEL.marketCancel + word(tokenId),
    );
  }
  // Anyone else may clear a PROVABLY stale listing via
  // cancelStale (expired, seller no longer owner — which
  // includes me as the new owner — or approval proven gone).
  // If staleness rests only on an unreadable owner/approval,
  // abort instead of paying gas for a likely revert: the
  // contract refuses cancelStale on a live listing.
  const nowSec = BigInt(Math.floor(Date.now() / 1000));
  const provablyStale =
    fresh.listing.expiresAt <= nowSec ||
    (fresh.owner !== null &&
      fresh.owner.toLowerCase() !==
        fresh.listing.seller.toLowerCase()) ||
    fresh.approved === false;
  if (provablyStale) {
    return sendCalldata(
      signer,
      CAWNAME_MARKETPLACE,
      SEL.marketCancelStale + word(tokenId),
    );
  }
  if (!fresh.valid) throw new Error('rpc-unreadable');
  throw new Error('not-seller');
}

export function cancelListing(
  kind: WalletKind,
  secret: string,
  tokenId: bigint,
): Promise<string> {
  return runMarketWriteExclusive(() =>
    cancelListingInner(kind, secret, tokenId),
  );
}

async function buyNameInner(
  kind: WalletKind,
  secret: string,
  tokenId: bigint,
  expectedPrice: bigint,
  expectedDeposit: bigint,
): Promise<string> {
  assertPrice(expectedPrice);
  if (expectedDeposit < 0n || expectedDeposit > UINT256_MAX) {
    throw new Error('bad-price');
  }
  await assertMarket();
  const signer = marketSigner(kind, secret);
  // Fresh listing/owner/approval/expiry right before signing:
  // never buy a stale listing or at a changed price, and
  // never with an unknown deposit — an unreadable deposit is
  // NOT a 0 deposit, and buying with minDeposit 0 would drop
  // the on-chain protection the confirmation promised.
  const fresh = await fetchFreshListing(tokenId);
  if (!fresh.listing) throw new Error('listing-changed');
  if (fresh.listing.price !== expectedPrice) {
    throw new Error('listing-changed');
  }
  if (fresh.deposited === null) throw new Error('rpc-unreadable');
  if (fresh.deposited < expectedDeposit) {
    throw new Error('listing-changed');
  }
  if (!fresh.valid) {
    if (!fresh.owner || fresh.approved === null) {
      throw new Error('rpc-unreadable');
    }
    throw new Error('listing-changed');
  }
  const me = signer.address.toLowerCase();
  if (
    fresh.listing.seller.toLowerCase() === me ||
    (fresh.owner && fresh.owner.toLowerCase() === me)
  ) {
    throw new Error('own-listing');
  }
  // Balance BEFORE any approval is sent. Unreadable balance
  // is unknown, not "insufficient".
  const bal = await qcawBalance(signer.address);
  if (bal === null) throw new Error('rpc-unreadable');
  if (bal < expectedPrice) throw new Error('insufficient-qcaw');
  // Allowance must be EXACTLY the price: reset whenever it
  // differs, including excess left from an earlier approval.
  // An unreadable allowance also resets — approve() sets an
  // absolute value, so this is safe, never an increase beyond
  // the confirmed price.
  const allow = await qcawAllowance(signer.address, CAWNAME_MARKETPLACE);
  if (allow === null || allow !== expectedPrice) {
    await sendCalldata(
      signer,
      QCAW,
      SEL.approve + encAddr(CAWNAME_MARKETPLACE) + word(expectedPrice),
    );
  }
  // buyWithMaxPriceAndMinDeposit pins BOTH the confirmed
  // price and the confirmed deposited balance on-chain.
  return sendCalldata(
    signer,
    CAWNAME_MARKETPLACE,
    SEL.marketBuyWithMaxPriceAndMinDeposit +
      word(tokenId) +
      word(expectedPrice) +
      word(expectedDeposit),
  );
}

export function buyName(
  kind: WalletKind,
  secret: string,
  tokenId: bigint,
  expectedPrice: bigint,
  expectedDeposit: bigint,
): Promise<string> {
  return runMarketWriteExclusive(() =>
    buyNameInner(kind, secret, tokenId, expectedPrice, expectedDeposit),
  );
}
