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
  QCAW,
  SEL,
} from '../config';
import { getBytes, sha256 } from 'ethers';

import {
  ethCall,
  ethCallBatch,
  qcawAllowance,
  qcawBalance,
  readUint,
  rpc,
} from './cawApi';
import { encAddr, strip, word } from './cawCore';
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

const uAt = (hex: string, byteOff: number): bigint =>
  BigInt('0x' + (hex.slice(byteOff * 2, byteOff * 2 + 64) || '0'));
const addrAt = (hex: string, byteOff: number): string =>
  '0x' + hex.slice(byteOff * 2 + 24, byteOff * 2 + 64);

/** Decode getListings(uint256,uint256) returns
 *  (uint256[] tokenIds, address[] sellers, uint256[] prices,
 *   uint256[] expiresAts). */
export function decodeListings(hexIn: string): MarketListing[] {
  const hex = strip(hexIn);
  if (hex.length < 64 * 4) return [];
  const idsOff = Number(uAt(hex, 0));
  const sellersOff = Number(uAt(hex, 32));
  const pricesOff = Number(uAt(hex, 64));
  const expiresOff = Number(uAt(hex, 96));
  const n = Number(uAt(hex, idsOff));
  const out: MarketListing[] = [];
  for (let i = 0; i < n; i++) {
    out.push({
      tokenId: uAt(hex, idsOff + 32 + i * 32),
      seller: addrAt(hex, sellersOff + 32 + i * 32),
      price: uAt(hex, pricesOff + 32 + i * 32),
      expiresAt: uAt(hex, expiresOff + 32 + i * 32),
    });
  }
  return out;
}

/** Decode listingDetails(uint256) returns
 *  (address seller, uint256 price, uint256 expiresAt, bool active). */
export function decodeListingDetails(
  tokenId: bigint,
  hexIn: string,
): MarketListing | null {
  const hex = strip(hexIn);
  if (hex.length < 64 * 4) return null;
  if (uAt(hex, 96) === 0n) return null;
  return {
    tokenId,
    seller: addrAt(hex, 0),
    price: uAt(hex, 32),
    expiresAt: uAt(hex, 64),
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

async function approvalPresent(
  tokenId: bigint,
  owner: string,
): Promise<boolean> {
  const approved = await ethCall(
    CAW_NAME,
    SEL.getApproved + word(tokenId),
  )
    .then((h) => addrAt(strip(h), 0))
    .catch(() => null);
  if (
    approved &&
    approved.toLowerCase() === CAWNAME_MARKETPLACE.toLowerCase()
  ) {
    return true;
  }
  return ethCall(
    CAW_NAME,
    SEL.isApprovedForAll + encAddr(owner) + encAddr(CAWNAME_MARKETPLACE),
  )
    .then((h) => uAt(strip(h), 0) !== 0n)
    .catch(() => false);
}

const PAGE = 200;

/** Every active listing, paged through getListings, each
 *  classified valid/stale against current owner + approval +
 *  expiry (batched owner/approval reads). Stale entries stay
 *  in the map with valid=false so seller/owner can cancel;
 *  buy paths and the Listed scope ignore them. */
export async function fetchListings(): Promise<
  Map<string, MarketListing>
> {
  const map = new Map<string, MarketListing>();
  if (!marketConfigured()) return map;
  const all: MarketListing[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const hex = await ethCall(
      CAWNAME_MARKETPLACE,
      SEL.marketGetListings + word(offset) + word(PAGE),
    );
    const page = decodeListings(hex);
    all.push(...page.filter((l) => l.price > 0n));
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
    const forAllCache = new Map<string, boolean>();
    for (let j = 0; j < slice.length; j++) {
      const l = slice[j];
      const ownerHex = res[j * 2];
      const apprHex = res[j * 2 + 1];
      const owner = ownerHex ? addrAt(strip(ownerHex), 0) : null;
      let approved =
        !!apprHex &&
        addrAt(strip(apprHex), 0).toLowerCase() ===
          CAWNAME_MARKETPLACE.toLowerCase();
      if (!approved && owner) {
        const key = owner.toLowerCase();
        if (!forAllCache.has(key)) {
          forAllCache.set(
            key,
            await ethCall(
              CAW_NAME,
              SEL.isApprovedForAll +
                encAddr(owner) +
                encAddr(CAWNAME_MARKETPLACE),
            )
              .then((h) => uAt(strip(h), 0) !== 0n)
              .catch(() => false),
          );
        }
        approved = forAllCache.get(key) ?? false;
      }
      map.set(l.tokenId.toString(), {
        ...l,
        valid: listingIsValid(l, owner, approved, nowSec),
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
  return decodeListingDetails(tokenId, hex);
}

export interface FreshListing {
  listing: MarketListing | null;
  owner: string | null;
  deposited: bigint | null;
  valid: boolean;
}

/** Fresh listing + owner + approval + deposited qCAW, read
 *  right before a confirmation/write — never stale UI state. */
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
      : false;
  const valid = listing
    ? listingIsValid(
        listing,
        owner,
        approved,
        Math.floor(Date.now() / 1000),
      )
    : false;
  return {
    listing: listing ? { ...listing, valid } : null,
    owner,
    deposited: detail?.deposited ?? null,
    valid,
  };
}

/** Owner + deposited qCAW for a page of ids, batched. A failed
 *  slot stays null (unknown), never a fake zero/address. */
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
      const ownerHex = res[j * 2];
      const balHex = res[j * 2 + 1];
      out.set(id.toString(), {
        owner: ownerHex ? addrAt(strip(ownerHex), 0) : null,
        deposited: balHex ? uAt(strip(balHex), 0) : null,
      });
    });
  }
  return out;
}

/* ---------- writes (in-app wallet) ---------- */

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
  const code = await rpc('eth_getCode', [
    CAWNAME_MARKETPLACE,
    'latest',
  ]).catch(() => null);
  if (typeof code !== 'string' || code === '0x') {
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
    strip(nameHex).length >= 64 &&
    addrAt(strip(nameHex), 0).toLowerCase() === CAW_NAME.toLowerCase();
  const qcawOk =
    !!qcawHex &&
    strip(qcawHex).length >= 64 &&
    addrAt(strip(qcawHex), 0).toLowerCase() === QCAW.toLowerCase();
  if (!nameOk || !qcawOk) throw new Error('market-constants-unverified');
}

export async function listName(
  kind: WalletKind,
  secret: string,
  tokenId: bigint,
  price: bigint,
): Promise<string> {
  await assertMarket();
  if (price <= 0n) throw new Error('bad-price');
  const signer = signerFor(kind, secret);
  // Fresh owner + listing check BEFORE any NFT approval.
  const fresh = await fetchFreshListing(tokenId);
  if (
    !fresh.owner ||
    fresh.owner.toLowerCase() !== signer.address.toLowerCase()
  ) {
    throw new Error('not-owner');
  }
  if (fresh.listing && fresh.valid) {
    throw new Error('already-listed');
  }
  if (!(await approvalPresent(tokenId, signer.address))) {
    await sendCalldata(
      signer,
      CAW_NAME,
      SEL.approve + encAddr(CAWNAME_MARKETPLACE) + word(tokenId),
    );
  }
  return sendCalldata(
    signer,
    CAWNAME_MARKETPLACE,
    SEL.marketList + word(tokenId) + word(price),
  );
}

export async function updateListingPrice(
  kind: WalletKind,
  secret: string,
  tokenId: bigint,
  price: bigint,
): Promise<string> {
  await assertMarket();
  if (price <= 0n) throw new Error('bad-price');
  const signer = signerFor(kind, secret);
  const fresh = await fetchFreshListing(tokenId);
  if (
    !fresh.listing ||
    !fresh.valid ||
    fresh.listing.seller.toLowerCase() !==
      signer.address.toLowerCase() ||
    !fresh.owner ||
    fresh.owner.toLowerCase() !== signer.address.toLowerCase()
  ) {
    throw new Error('listing-changed');
  }
  return sendCalldata(
    signer,
    CAWNAME_MARKETPLACE,
    SEL.marketUpdatePrice + word(tokenId) + word(price),
  );
}

export async function cancelListing(
  kind: WalletKind,
  secret: string,
  tokenId: bigint,
): Promise<string> {
  await assertMarket();
  const signer = signerFor(kind, secret);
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
  if (
    (fresh.owner && fresh.owner.toLowerCase() === me) ||
    !fresh.valid
  ) {
    // Current owner (or anyone, for expired/stale) clears a
    // stale listing permissionlessly.
    return sendCalldata(
      signer,
      CAWNAME_MARKETPLACE,
      SEL.marketCancelStale + word(tokenId),
    );
  }
  throw new Error('not-seller');
}

export async function buyName(
  kind: WalletKind,
  secret: string,
  tokenId: bigint,
  expectedPrice: bigint,
  expectedDeposit: bigint,
): Promise<string> {
  await assertMarket();
  const signer = signerFor(kind, secret);
  // Fresh listing/owner/approval/expiry right before signing:
  // never buy a stale listing or at a changed price.
  const fresh = await fetchFreshListing(tokenId);
  if (
    !fresh.listing ||
    !fresh.valid ||
    fresh.listing.price !== expectedPrice ||
    fresh.deposited === null ||
    fresh.deposited < expectedDeposit
  ) {
    throw new Error('listing-changed');
  }
  const me = signer.address.toLowerCase();
  if (
    fresh.listing.seller.toLowerCase() === me ||
    (fresh.owner && fresh.owner.toLowerCase() === me)
  ) {
    throw new Error('own-listing');
  }
  // Balance BEFORE any approval is sent.
  const bal = await qcawBalance(signer.address);
  if (bal === null || bal < expectedPrice) {
    throw new Error('insufficient-qcaw');
  }
  // Allowance must be EXACTLY the price: reset whenever it
  // differs, including excess left from an earlier approval.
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
