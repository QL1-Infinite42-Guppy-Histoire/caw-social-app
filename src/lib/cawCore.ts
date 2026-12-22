/**
 * CAW signing core + calldata codec — TypeScript port of the verified
 * web front end (~/workspace/caw-social-ql1/docs/app.js).
 *
 * The CAW write path on QL1, pinned down from the live CawActions contract:
 * - digest = keccak256(0x1901 || DOMAIN_SEPARATOR || structHash), where
 *   DOMAIN_SEPARATOR is the value the contract itself keeps in storage
 *   slot 2, and structHash = keccak256(TYPEHASH || fields) with the fields
 *   in the contract's own order (the two tip lists are empty in every real
 *   action seen on QL1, so they contribute keccak256('')).
 * - The web version of this exact code was tested off-chain against all
 *   264 actions found in recent real transactions: every signature
 *   recovered its sender, and the batch encoder rebuilt every real
 *   calldata byte for byte. scripts/verify-core.mjs re-runs that same
 *   corpus against THIS port.
 *
 * Only the Keccak primitive differs from the web version (ethers'
 * audited keccak256 instead of the hand-rolled one); every preimage is
 * assembled byte-for-byte the same way.
 */
import {
  decodeBase64,
  getBytes,
  keccak256,
  toUtf8Bytes,
  toUtf8String,
} from 'ethers';

export interface CawAction {
  /** 0 = post, 1 = like, 2 = share (reCaw), 3 = follow, 4 = unfollow */
  type: number;
  senderId: bigint;
  receiverId: bigint;
  /** unix seconds */
  ts: number;
  sender: string;
  cawId: string;
  text: string;
}

export interface CawSignature {
  v: number;
  r: string;
  s: string;
}

/* ---------- hex helpers (same string math as the web version) ---------- */
export const strip = (h: string): string => (h || '').replace(/^0x/, '');
export const word = (v: bigint | number): string =>
  BigInt(v).toString(16).padStart(64, '0');
export const encAddr = (a: string): string =>
  strip(a).toLowerCase().padStart(64, '0');

/** ABI-encode a string argument (offset + length + padded data), hex, no 0x. */
export function encStr(s: string): string {
  const bytes = toUtf8Bytes(s);
  const data = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const paddedLen = Math.ceil(bytes.length / 32) * 64 || 64;
  return word(32) + word(bytes.length) + data.padEnd(paddedLen, '0');
}

const uAt = (hex: string, byteOff: number): bigint =>
  BigInt('0x' + hex.slice(byteOff * 2, byteOff * 2 + 64));
const addrAt = (hex: string, byteOff: number): string =>
  '0x' + hex.slice(byteOff * 2 + 24, byteOff * 2 + 64);
const strAt = (hex: string, byteOff: number): string => {
  const len = Number(uAt(hex, byteOff));
  const raw = hex.slice((byteOff + 32) * 2, (byteOff + 32) * 2 + len * 2);
  const bytes = new Uint8Array(
    (raw.match(/../g) || []).map((h) => parseInt(h, 16)),
  );
  return toUtf8String(bytes);
};

export const decStringRet = (hexIn: string): string => {
  const hex = strip(hexIn);
  return strAt(hex, Number(uAt(hex, 0)));
};
export const decUintRet = (hex: string): bigint => uAt(strip(hex), 0);
export const decAddrRet = (hex: string): string => addrAt(strip(hex), 0);

/**
 * Self-follow test (v0.4.5): a follow is a SELF-follow when the
 * sender name and the receiver name belong to the same owner.
 * The chain itself allows it (a name can follow itself or a
 * sibling name), which reads as nonsense in the UI, so the app
 * blocks it before signing. Pure address comparison — both sides
 * must be known for a verdict; an unknown owner is not a match.
 */
export function isSelfFollowOwners(
  senderOwner: string | null | undefined,
  receiverOwner: string | null | undefined,
): boolean {
  if (!senderOwner || !receiverOwner) return false;
  return senderOwner.toLowerCase() === receiverOwner.toLowerCase();
}

export interface NameToken {
  id: bigint;
  balance: bigint;
  username: string;
}

/**
 * Decode the return of CawName.tokens(owner): (uint256, uint256, string)[]
 *
 * The username in each row is the token's true (minted) name — the
 * rows agree with the tokenURI cards and the mint records. The one
 * shifted getter on this contract is usernames(): usernames(n)
 * returns token n+1's name. (An earlier version of this comment
 * claimed the opposite; the mint transactions — e.g. mint("neptune")
 * creating token 190, whose tokens() row and card both say
 * "neptune" — settled which side is shifted.) The app still builds
 * "my names" from tokenOfOwnerByIndex + ownerOf with card names, so
 * this decoder serves the verification scripts.
 */
export function decTokensRet(hexIn: string): NameToken[] {
  const hex = strip(hexIn);
  const arrOff = Number(uAt(hex, 0));
  const n = Number(uAt(hex, arrOff));
  const out: NameToken[] = [];
  for (let i = 0; i < n; i++) {
    const elemOff = arrOff + 32 + Number(uAt(hex, arrOff + 32 + i * 32));
    out.push({
      id: uAt(hex, elemOff),
      balance: uAt(hex, elemOff + 32),
      username: strAt(hex, elemOff + Number(uAt(hex, elemOff + 64))),
    });
  }
  return out;
}

/* ---------- generated avatars (fallback) ---------- */
/**
 * Fallback avatar, generated from a name's card name (the tokenURI
 * name field — the mint truth): the initial letter on a colour
 * hashed from that name. Used while the card picture loads, when a
 * token has no picture, and for names whose card cannot be read.
 * The picture itself comes from tokenURI (see avatarFor in
 * cawApi.ts) and a user's own on-device custom picture, when set,
 * still wins over both (see profileCustom.ts).
 */
const AVATAR_COLORS = [
  '#1d9bf0', '#6c4bd8', '#e0245e', '#e8590c',
  '#00ba7c', '#0f7ae5', '#7c3aed', '#c9184a',
  '#087f5b', '#1971c2', '#a61e4d', '#5f3dc4',
];

function avatarHash(seed: string): number {
  // FNV-1a, 32-bit — small, deterministic on every platform.
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function avatarSpec(
  username: string | null | undefined,
  id: bigint,
): { letter: string; bg: string } {
  const name = (username || '').trim();
  const letter = name ? name.charAt(0).toUpperCase() : '?';
  const seed = name ? name.toLowerCase() : 'id:' + id.toString();
  return { letter, bg: AVATAR_COLORS[avatarHash(seed) % AVATAR_COLORS.length] };
}

/**
 * Decode a card image URI to its SVG text (v0.4.9 fix).
 *
 * The CAW_NAME card image is `data:image/svg+xml;base64,<…>` —
 * the payload is BASE64, not percent-encoding. The pre-fix
 * Avatar ran decodeURIComponent over the payload, which returns
 * the base64 text unchanged; react-native-svg's parser rejects
 * that text, <SvgXml> renders nothing, and because the element
 * was already assigned, the initial-letter fallback never ran —
 * every name without an on-device custom picture showed as a
 * plain gray circle (user report, 2026-11-10; reproduced
 * off-device against live tokenURI data for tokens 1/190/410
 * with the library's own parser). Own names were unaffected
 * only because their device-local custom picture short-circuits
 * this path.
 *
 * Returns the SVG text, or null when the URI is not an SVG data
 * URI or does not decode to something that looks like SVG —
 * callers then fall through to the raster branch / letter
 * fallback instead of rendering a dead element.
 */
export function svgFromImageUri(
  img: string | null | undefined,
): string | null {
  if (!img) return null;
  let svg: string | null = null;
  try {
    if (img.startsWith('data:image/svg+xml;base64,')) {
      svg = toUtf8String(decodeBase64(img.slice(img.indexOf(',') + 1)));
    } else if (img.startsWith('data:image/svg+xml')) {
      const comma = img.indexOf(',');
      if (comma < 0) return null;
      svg = decodeURIComponent(img.slice(comma + 1));
    } else {
      return null;
    }
  } catch {
    return null;
  }
  if (!svg) return null;
  const trimmed = svg.trim();
  return trimmed.startsWith('<') && trimmed.includes('<svg') ? svg : null;
}

/**
 * Mintable-username FORMAT (v0.4.9): the CawName minter accepts
 * ONLY lowercase letters and digits — underscores and every
 * other character are rejected on-chain (probed 2026-11-08;
 * the web viewer enforces the same rule). This is the local,
 * no-chain-read gate for the mint form: applied to the
 * NORMALIZED name (trimmed + lowercased — the form lowercases
 * as the user types), it keeps an impossible name out of the
 * availability check entirely instead of letting it fail
 * later. The chain's own isValidUsername stays as a second
 * layer behind it (it may know further rules, e.g. length).
 * Note the app's older copy claimed underscores were allowed;
 * that was wrong and is corrected wherever it appeared.
 */
export function isMintableUsername(normalizedName: string): boolean {
  return /^[a-z0-9]+$/.test(normalizedName);
}

/** Format an 18-decimal amount for display (up to 6 fraction digits). */
export function fmtAmount(wei: bigint): string {
  const s = BigInt(wei).toString().padStart(19, '0');
  const whole = s.slice(0, -18).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const frac = s.slice(-18).replace(/0+$/, '');
  return frac ? whole + '.' + frac.slice(0, 6) : whole;
}

/**
 * Format an 18-decimal amount for the summary balance frames
 * (name card + Home wallet card, v0.4.6): thousands separators
 * and at most TWO fraction digits, TRUNCATED — never rounded
 * up, so the card can never promise more than the wallet holds.
 * Both digits are kept when either is non-zero (594,867,714.50,
 * not .5); a sub-0.01 remainder shows as the whole part only.
 * Display only — the full-precision fmtAmount still serves the
 * detail screens (My names, profile, confirm sheets).
 */
export function fmtAmountCard(wei: bigint): string {
  return fmtAmountCardDec(wei, 18);
}

/** Split a raw token amount into whole / fraction digit strings
 *  at the token's own decimals (v0.4.10: O and KET balances are
 *  formatted at the decimals their contracts report, not an
 *  assumed 18). */
function splitAmount(
  raw: bigint,
  decimals: number,
): { whole: string; frac: string } {
  const s = BigInt(raw).toString().padStart(decimals + 1, '0');
  return {
    whole: s.slice(0, s.length - decimals) || '0',
    frac: decimals > 0 ? s.slice(s.length - decimals) : '',
  };
}

/** fmtAmountCard at the token's own decimals: thousands
 *  separators, at most two fraction digits, truncated. */
export function fmtAmountCardDec(raw: bigint, decimals: number): string {
  const { whole, frac } = splitAmount(raw, decimals);
  const w = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const frac2 = frac.slice(0, 2);
  return frac2 === '' || frac2 === '00' ? w : w + '.' + frac2;
}

/**
 * The exact full figure of a raw amount (v0.4.10): every digit
 * the chain reports, thousands separators in the whole part,
 * the fraction complete with only trailing zeros trimmed. The
 * balance grid shows this when a cell is tapped, so an
 * abbreviated card figure can always be checked against the
 * real number.
 */
export function fmtExactDec(raw: bigint, decimals: number): string {
  const { whole, frac } = splitAmount(raw, decimals);
  const w = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const f = frac.replace(/0+$/, '');
  return f ? w + '.' + f : w;
}

/**
 * Compact card notation for big balances (v0.4.10, user
 * request): at or above a million tokens the figure becomes
 * "x.xxM", at or above a billion "x.xxB" — always two
 * decimals, TRUNCATED, never rounded (3,281,416,300.24 ->
 * "3.28B"; 99,939,279.89 -> "99.94M"). Returns null below a
 * million, where the caller shows fmtAmountCardDec instead.
 */
export function fmtAmountAbbr(
  raw: bigint,
  decimals: number,
): string | null {
  const scale = 10n ** BigInt(decimals);
  const scaled100 = (bound: bigint, suffix: string): string => {
    const v = (BigInt(raw) * 100n) / (scale * bound);
    return (
      (v / 100n).toString() +
      '.' +
      (v % 100n).toString().padStart(2, '0') +
      suffix
    );
  };
  if (BigInt(raw) >= scale * 1_000_000_000n) {
    return scaled100(1_000_000_000n, 'B');
  }
  if (BigInt(raw) >= scale * 1_000_000n) {
    return scaled100(1_000_000n, 'M');
  }
  return null;
}

/**
 * What a balance-grid cell shows (v0.4.10): the abbreviated
 * figure when fmtAmountAbbr applies, otherwise the normal
 * card figure. `abbreviated` tells the caller the shown
 * figure is the compact one (its exact form is fmtExactDec).
 */
export function fmtCardDisplay(
  raw: bigint,
  decimals: number,
): { text: string; abbreviated: boolean } {
  const abbr = fmtAmountAbbr(raw, decimals);
  return abbr !== null
    ? { text: abbr, abbreviated: true }
    : { text: fmtAmountCardDec(raw, decimals), abbreviated: false };
}

/** Largest value an EVM uint256 word can hold. Prices/amounts
 *  above it cannot be ABI-encoded — word() would silently emit
 *  an over-long, malformed calldata word — so they are refused
 *  at parse/assert time, never truncated. */
export const UINT256_MAX = 2n ** 256n - 1n;

/** Parse a plain decimal amount (up to 18 decimals) into wei,
 *  or null when malformed or above the uint256 cap. */
export function parseAmount(str: string): bigint | null {
  const s = (str || '').trim();
  // uint256 wei is ~1.16e77, i.e. at most 60 integer digits at
  // 18 decimals; anything far longer is over the cap (and a
  // pasted megabyte of digits must not become a giant BigInt).
  if (s.length > 100) return null;
  const m = /^(\d+)(?:\.(\d{1,18}))?$/.exec(s);
  if (!m) return null;
  const v = BigInt(m[1]) * 10n ** 18n + BigInt((m[2] || '').padEnd(18, '0'));
  return v > UINT256_MAX ? null : v;
}

/* ==== signing core (verified) ==== */
const SC_DS =
  '1131b7219bb3aaedaa16d8f6e50191b447828129c4c2c5b3fa55263a6f37c96d';
const SC_TYPEHASH =
  'd2f7d9453bd20ea9069ffefabd584b9d0b624994852fb9b9568a2a8ecc3517ac';
const SC_EMPTY_HASH = strip(keccak256(new Uint8Array(0)));

const kec = (hexNoPrefix: string): string =>
  strip(keccak256(getBytes('0x' + hexNoPrefix)));

/**
 * The digest a name owner signs for one action. Returns '0x…' hex.
 *
 * NOTE (audit S2, not fixable from the app): whether a
 * captured signature can be REPLAYED depends on the legacy
 * CawActions contract's internals (nonce/consumed-digest
 * tracking), which cannot be verified from the client. The
 * app side does its part: it always signs a FRESH timestamp,
 * so it never replays its own signatures; third-party
 * resubmission resistance rests with the contract.
 */
export function actionDigest(a: CawAction): string {
  const textHash = strip(keccak256(toUtf8Bytes(a.text)));
  const structHash = kec(
    SC_TYPEHASH +
      word(a.type) +
      word(a.senderId) +
      word(a.receiverId) +
      SC_EMPTY_HASH +
      word(a.ts) +
      SC_EMPTY_HASH +
      encAddr(a.sender) +
      strip(a.cawId) +
      textHash,
  );
  return '0x' + kec('1901' + SC_DS + structHash);
}

function encodeAction(a: CawAction): string {
  const tb = toUtf8Bytes(a.text);
  const textTail =
    word(tb.length) +
    Array.from(tb)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .padEnd(Math.ceil(tb.length / 32) * 64 || 64, '0');
  return (
    word(a.type) +
    word(a.senderId) +
    word(a.receiverId) +
    word(0x120) +
    word(a.ts) +
    encAddr(a.sender) +
    word(0x140) +
    strip(a.cawId) +
    word(0x160) +
    word(0) +
    word(0) +
    textTail
  ); // the two tip lists are always empty here
}

/** Full calldata for the processAction batch call. */
export function encodeBatch(actions: CawAction[], sigs: CawSignature[]): string {
  const n = actions.length;
  const tails = actions.map(encodeAction);
  let acts = word(n);
  let off = n * 32;
  const offs = tails.map((t) => {
    const o = off;
    off += t.length / 2;
    return o;
  });
  acts += offs.map((o) => word(o)).join('') + tails.join('');
  const vs = word(n) + sigs.map((s) => word(s.v)).join('');
  const rs = word(n) + sigs.map((s) => strip(s.r)).join('');
  const ss = word(n) + sigs.map((s) => strip(s.s)).join('');
  const head =
    word(0x80) +
    word(0x80 + acts.length / 2) +
    word(0x80 + acts.length / 2 + vs.length / 2) +
    word(0x80 + acts.length / 2 + vs.length / 2 + rs.length / 2);
  return '0x84e33f2f' + word(1) + word(0x40) + head + acts + vs + rs + ss;
}

/**
 * Decode ALL actions out of processAction calldata by walking the batch
 * structure (array offsets first, then each action's own field offsets —
 * the text is found through the action's text-offset field, so actions
 * with non-empty tip lists decode correctly too).
 *
 * On QL1 every real batch seen so far carries a single action, but the
 * decoder must not silently drop or misread a batch if that ever
 * changes. Returns [] when the calldata is not a decodable batch (the
 * deployer's no-op calls with zero actions land here too).
 */
export function decodeActions(raw: string): CawAction[] {
  if (!raw || !raw.startsWith('0x84e33f2f')) return [];
  const hex = strip(raw);
  const body = hex.slice(8); // after the 4-byte selector
  const wAt = (i: number): string => body.slice(i * 64, i * 64 + 64);
  const wi = (i: number): number => {
    const w = wAt(i);
    if (w.length < 64) throw new Error('short calldata');
    return Number(BigInt('0x' + w));
  };
  try {
    // word 0: a constant (1 in every real batch), word 1: offset of the
    // head (four array offsets: actions, v, r, s).
    const headAt = wi(1) / 32;
    const actsAt = headAt + wi(headAt) / 32;
    const n = wi(actsAt);
    if (n < 0 || n > 64) return [];
    const out: CawAction[] = [];
    for (let k = 0; k < n; k++) {
      const tOff = actsAt + 1 + wi(actsAt + 1 + k) / 32;
      const f = (i: number): string => wAt(tOff + i);
      const fi = (i: number): bigint => BigInt('0x' + f(i));
      const type = Number(fi(0));
      // Types 0..4 are real (4 = unfollow, text "UNFOLLOW" — 25 such
      // actions exist on QL1 and the follow index needs them; earlier
      // versions silently dropped them, which also hid those batches
      // from the timeline). Anything above 4 is not a known action.
      if (type > 4) continue;
      // field 8 is the offset of the text tail, relative to the action
      const textWord = tOff + Number(fi(8)) / 32;
      const textLen = wi(textWord);
      if (textLen < 0 || textLen > 4096) continue;
      const textHex = body.slice(
        (textWord + 1) * 64,
        (textWord + 1) * 64 + textLen * 2,
      );
      let text = '';
      try {
        text = toUtf8String(
          new Uint8Array(
            (textHex.match(/../g) || []).map((h) => parseInt(h, 16)),
          ),
        );
      } catch {
        text = '';
      }
      out.push({
        type,
        senderId: fi(1),
        receiverId: fi(2),
        ts: Number(fi(4)),
        sender: '0x' + f(5).slice(24),
        cawId: '0x' + f(7),
        text,
      });
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Decode one action out of processAction calldata (the first action of
 * a batch). Returns null when the calldata carries no decodable action.
 */
export function decodeAction(raw: string): CawAction | null {
  const all = decodeActions(raw);
  return all.length ? all[0] : null;
}

/** UTF-8 byte length — the 420 limit counts bytes (a Japanese letter = 3). */
export const textBytes = (s: string): number => toUtf8Bytes(s).length;
