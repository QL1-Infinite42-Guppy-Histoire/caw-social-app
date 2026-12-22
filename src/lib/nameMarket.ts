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
import { CAWNAME_MARKETPLACE, CAW_NAME, QCAW, SEL } from '../config';
import { ethCall, ethCallBatch, qcawAllowance, readUint } from './cawApi';
import { encAddr, strip, word } from './cawCore';
import type { NameEntry } from './nameDirectory';
import { sendCalldata, signerFor } from './wallet';
import type { WalletKind } from './walletStore';

export interface MarketListing {
  tokenId: bigint;
  seller: string;
  price: bigint; // qCAW wei (18 decimals)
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
    if (f.scope === 'listed' && !listings.has(e.id.toString())) return false;
    if (f.scope === 'mine' && !myIds.has(e.id.toString())) return false;
    return true;
  });
  const priceOf = (e: NameEntry): bigint | null =>
    listings.get(e.id.toString())?.price ?? null;
  out.sort((a, b) => {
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
 *  (uint256[] tokenIds, address[] sellers, uint256[] prices). */
export function decodeListings(hexIn: string): MarketListing[] {
  const hex = strip(hexIn);
  if (hex.length < 64 * 3) return [];
  const idsOff = Number(uAt(hex, 0));
  const sellersOff = Number(uAt(hex, 32));
  const pricesOff = Number(uAt(hex, 64));
  const n = Number(uAt(hex, idsOff));
  const out: MarketListing[] = [];
  for (let i = 0; i < n; i++) {
    out.push({
      tokenId: uAt(hex, idsOff + 32 + i * 32),
      seller: addrAt(hex, sellersOff + 32 + i * 32),
      price: uAt(hex, pricesOff + 32 + i * 32),
    });
  }
  return out;
}

/** Decode listingOf(uint256) returns (address,uint256,bool). */
export function decodeListingOf(
  tokenId: bigint,
  hexIn: string,
): MarketListing | null {
  const hex = strip(hexIn);
  if (hex.length < 64 * 3) return null;
  const active = uAt(hex, 64) !== 0n;
  if (!active) return null;
  return { tokenId, seller: addrAt(hex, 0), price: uAt(hex, 32) };
}

const PAGE = 200;

/** Every active listing, paged through getListings. Empty map
 *  while the contract is not configured yet. */
export async function fetchListings(): Promise<
  Map<string, MarketListing>
> {
  const map = new Map<string, MarketListing>();
  if (!marketConfigured()) return map;
  for (let offset = 0; ; offset += PAGE) {
    const hex = await ethCall(
      CAWNAME_MARKETPLACE,
      SEL.marketGetListings + word(offset) + word(PAGE),
    );
    const page = decodeListings(hex);
    for (const l of page) {
      if (l.price > 0n) map.set(l.tokenId.toString(), l);
    }
    if (page.length < PAGE) break;
  }
  return map;
}

export async function fetchListing(
  tokenId: bigint,
): Promise<MarketListing | null> {
  if (!marketConfigured()) return null;
  const hex = await ethCall(
    CAWNAME_MARKETPLACE,
    SEL.marketListingOf + word(tokenId),
  );
  return decodeListingOf(tokenId, hex);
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

async function assertFeeFree(): Promise<void> {
  if (!marketConfigured()) throw new Error('market-not-configured');
  const fee = await readUint(CAWNAME_MARKETPLACE, SEL.marketFeeBps);
  if (fee !== 0n) throw new Error('market-fee-not-zero');
}

export async function listName(
  kind: WalletKind,
  secret: string,
  tokenId: bigint,
  price: bigint,
): Promise<string> {
  await assertFeeFree();
  if (price <= 0n) throw new Error('bad-price');
  const signer = signerFor(kind, secret);
  // NFT approval for exactly this token, only when missing.
  const approved = await ethCall(
    CAW_NAME,
    SEL.getApproved + word(tokenId),
  )
    .then((h) => addrAt(strip(h), 0))
    .catch(() => null);
  let forAll = false;
  if (
    !approved ||
    approved.toLowerCase() !== CAWNAME_MARKETPLACE.toLowerCase()
  ) {
    forAll = await ethCall(
      CAW_NAME,
      SEL.isApprovedForAll +
        encAddr(signer.address) +
        encAddr(CAWNAME_MARKETPLACE),
    )
      .then((h) => uAt(strip(h), 0) !== 0n)
      .catch(() => false);
  }
  if (
    (!approved ||
      approved.toLowerCase() !== CAWNAME_MARKETPLACE.toLowerCase()) &&
    !forAll
  ) {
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

export async function cancelListing(
  kind: WalletKind,
  secret: string,
  tokenId: bigint,
): Promise<string> {
  await assertFeeFree();
  const signer = signerFor(kind, secret);
  return sendCalldata(
    signer,
    CAWNAME_MARKETPLACE,
    SEL.marketCancel + word(tokenId),
  );
}

export async function buyName(
  kind: WalletKind,
  secret: string,
  tokenId: bigint,
  expectedPrice: bigint,
): Promise<string> {
  await assertFeeFree();
  // Re-read the listing right before signing: never buy at a
  // price different from the one the user confirmed.
  const fresh = await fetchListing(tokenId);
  if (!fresh || fresh.price !== expectedPrice) {
    throw new Error('listing-changed');
  }
  const signer = signerFor(kind, secret);
  if (fresh.seller.toLowerCase() === signer.address.toLowerCase()) {
    throw new Error('own-listing');
  }
  const allow = await qcawAllowance(signer.address, CAWNAME_MARKETPLACE);
  if (allow === null || allow < expectedPrice) {
    // Exact-amount approval only.
    await sendCalldata(
      signer,
      QCAW,
      SEL.approve + encAddr(CAWNAME_MARKETPLACE) + word(expectedPrice),
    );
  }
  return sendCalldata(
    signer,
    CAWNAME_MARKETPLACE,
    SEL.marketBuy + word(tokenId),
  );
}
