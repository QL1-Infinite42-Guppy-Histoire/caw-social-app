/**
 * Read layer for CAW on QL1 — public RPC + Blockscout API, ported from
 * the verified web front end. No keys are handled here; writes go
 * through src/lib/wallet.ts with the in-app signer.
 */
import { decodeBase64, toUtf8String } from 'ethers';

import { API, CAT42, CAW_ACTIONS, CAW_NAME, EXPLORER, HAWK, KET42, MINTER, O_TOKEN, PHOENIX, QCAW, RPC, RPC_ALT, SEL } from '../config';
import { HS_CHAINS } from './chains';
import {
  CawAction,
  NameToken,
  decodeActions,
  decAddrRet,
  decStringRet,
  decUintRet,
  encAddr,
  encStr,
  strip,
  word,
} from './cawCore';
import { parsePostText, type PostRefKind } from './postRef';

export interface TimelineItem extends CawAction {
  hash: string;
  blockTs?: string;
  /** Block number + transaction index inside the block — the exact
   *  on-chain order of the action (the follow index sorts by these). */
  block?: number;
  txIndex?: number;
}

export interface Page<T> {
  items: T[];
  next: Record<string, unknown> | null;
}

/* ---------- read-only RPC ---------- */
/**
 * Every RPC HTTP request — headers AND body — must finish
 * inside this window. This layer used to fetch with no
 * AbortController at all, so one hung endpoint hung the caller
 * forever (in the marketplace: a permanently spinning row and
 * pre-write checks that never resolved). 15 s is generous for
 * these public endpoints and short enough that the user gets
 * an honest failure instead of a freeze.
 */
export const RPC_TIMEOUT_MS = 15000;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** POST JSON and parse the JSON body inside ONE abort window:
 *  the timer is cleared only after res.json() settles, so a
 *  response whose body trickles forever still times out.
 *  Non-JSON bodies and HTTP errors are invalid responses,
 *  never values a caller could mistake for chain data. */
async function rpcHttpJson(
  url: string,
  payload: unknown,
  timeoutMs: number = RPC_TIMEOUT_MS,
): Promise<unknown> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: ctl.signal,
    });
    const j: unknown = await res.json().catch(() => {
      throw new Error('invalid-rpc-response');
    });
    // Real fetch Responses always carry a boolean ok; only an
    // explicit false is an HTTP failure.
    if (res.ok === false) throw new Error('rpc-http-' + res.status);
    return j;
  } catch (e) {
    if (ctl.signal.aborted) throw new Error('rpc-timeout');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/** The result of a single JSON-RPC response object. Anything
 *  that is not an object carrying a result (or an error) is an
 *  invalid response and throws — it must never reach a decoder
 *  that would turn it into 0 / the zero address. A null result
 *  stays null: it is a real answer for some methods. */
function rpcResultOf(j: unknown): unknown {
  if (!isRecord(j)) throw new Error('invalid-rpc-response');
  if (j.error !== undefined && j.error !== null) {
    const msg =
      isRecord(j.error) && typeof j.error.message === 'string'
        ? j.error.message
        : 'rpc error';
    throw new Error(msg);
  }
  if (!('result' in j)) throw new Error('invalid-rpc-response');
  return j.result;
}

const HEX_DATA_RE = /^0x(?:[0-9a-fA-F]{2})*$/;
/** True for a well-formed 0x hex byte string ('0x' included). */
export const isHexData = (v: unknown): v is string =>
  typeof v === 'string' && HEX_DATA_RE.test(v);
/** True when the value carries at least one 32-byte ABI word.
 *  Every view this app reads returns at least one word, so
 *  '0x' / short / non-hex returndata is an invalid response,
 *  not a zero value. */
export const isWordData = (v: unknown): v is string =>
  isHexData(v) && v.length >= 66;

let rpcSeq = 0;
/** One JSON-RPC call against an explicit endpoint. */
export async function rpcAt(
  url: string,
  method: string,
  params: unknown[],
  timeoutMs: number = RPC_TIMEOUT_MS,
): Promise<any> {
  const j = await rpcHttpJson(
    url,
    { jsonrpc: '2.0', id: ++rpcSeq, method, params },
    timeoutMs,
  );
  return rpcResultOf(j);
}
export async function rpc(method: string, params: unknown[]): Promise<any> {
  return rpcAt(RPC, method, params);
}

/** eth_call whose returndata is at least well-formed hex.
 *  '0x' (empty) passes here and is rejected by the word-level
 *  readers below / by callers that need actual data. */
async function ethCallHex(url: string, to: string, data: string) {
  const r: unknown = await rpcAt(url, 'eth_call', [{ to, data }, 'latest']);
  if (!isHexData(r)) throw new Error('invalid-rpc-response');
  return r;
}
export const ethCall = (to: string, data: string): Promise<string> =>
  ethCallHex(RPC, to, data);

/** eth_call against an explicit endpoint (the M1 cross-check
 *  reads through RPC_ALT; see nameOwnerAlt). */
export const ethCallAt = (
  url: string,
  to: string,
  data: string,
): Promise<string> => ethCallHex(url, to, data);

/* ---------- JSON-RPC batches ---------- */

type BatchCall = { method: string; params: unknown[] };
type BatchOutcome =
  | { kind: 'ok'; slots: any[] }
  | { kind: 'unsupported' };

/**
 * One batched HTTP request. Throws on transport failure
 * (timeout / HTTP error / non-JSON body). A valid JSON reply
 * that is not an array means the endpoint refuses batches —
 * reported as 'unsupported' so the caller may fall back to
 * sequential calls. Per-slot discipline: an error slot, a
 * missing slot, a duplicate id, or a result the caller's
 * validator rejects all stay null ("unknown"), never a
 * fabricated zero.
 */
async function tryRpcBatch(
  url: string,
  calls: BatchCall[],
  slotOk: (v: unknown) => boolean,
): Promise<BatchOutcome> {
  const payload = calls.map((c, i) => ({
    jsonrpc: '2.0',
    id: i + 1,
    method: c.method,
    params: c.params,
  }));
  const j = await rpcHttpJson(url, payload);
  if (!Array.isArray(j) || j.length === 0) return { kind: 'unsupported' };
  const slots: any[] = new Array(calls.length).fill(null);
  const seen = new Set<number>();
  for (const r of j) {
    if (!isRecord(r)) continue;
    const id = r.id;
    if (
      typeof id !== 'number' ||
      !Number.isInteger(id) ||
      id < 1 ||
      id > calls.length ||
      seen.has(id)
    ) {
      continue;
    }
    seen.add(id);
    if (r.error !== undefined && r.error !== null) continue;
    if ('result' in r && slotOk(r.result)) slots[id - 1] = r.result;
  }
  return { kind: 'ok', slots };
}

/** Sequential fallback for endpoints that refuse batches,
 *  bounded by an overall deadline so a slow endpoint cannot
 *  turn one batch into minutes of one-by-one timeouts;
 *  slots past the deadline stay null. */
async function sequentialBatch(
  calls: BatchCall[],
  one: (c: BatchCall) => Promise<unknown>,
  slotOk: (v: unknown) => boolean,
): Promise<any[]> {
  const deadline = Date.now() + 20000;
  const out: any[] = [];
  for (const c of calls) {
    if (Date.now() > deadline) {
      out.push(null);
      continue;
    }
    try {
      const v = await one(c);
      out.push(slotOk(v) ? v : null);
    } catch {
      out.push(null);
    }
  }
  return out;
}

/**
 * Many QL1 calls in ONE HTTP request (JSON-RPC batch), the QL1
 * twin of rpc42Batch. If the endpoint refuses batches, the
 * calls fall back to sequential rpc() (deadline-bounded). A
 * transport failure of the batch itself yields null slots
 * directly — fanning out into N sequential calls against an
 * endpoint that just timed out would multiply the hang.
 * A per-call failure yields null in that slot. (v0.5.0: the
 * marked-burn scanner fetches many transaction inputs this
 * way.)
 */
export async function rpcBatch(calls: BatchCall[]): Promise<any[]> {
  if (calls.length === 0) return [];
  const slotOk = (v: unknown) => v !== undefined;
  let outcome: BatchOutcome;
  try {
    outcome = await tryRpcBatch(RPC, calls, slotOk);
  } catch {
    return new Array(calls.length).fill(null);
  }
  if (outcome.kind === 'ok') return outcome.slots;
  return sequentialBatch(calls, (c) => rpc(c.method, c.params), slotOk);
}

/* ---------- 42 Chain reads (v0.4.8) ---------- */
let rpc42Seq = 0;
/**
 * JSON-RPC against 42 Chain, through the endpoint table the app
 * already uses for HuntersDEX (HS_CHAINS.infinite — no new
 * endpoint is introduced). Each listed RPC is tried in order
 * (each with the same timeout + response validation); the
 * last error is thrown when all of them fail.
 */
export async function rpc42(method: string, params: unknown[]): Promise<any> {
  let lastErr: unknown = null;
  for (const url of HS_CHAINS.infinite.rpcs) {
    try {
      const j = await rpcHttpJson(url, {
        jsonrpc: '2.0',
        id: ++rpc42Seq,
        method,
        params,
      });
      return rpcResultOf(j);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

export const ethCall42 = async (
  to: string,
  data: string,
): Promise<string> => {
  const r: unknown = await rpc42('eth_call', [{ to, data }, 'latest']);
  if (!isHexData(r)) throw new Error('invalid-rpc-response');
  return r;
};

/**
 * Many 42 Chain calls in ONE HTTP request (JSON-RPC batch,
 * same pattern as ethCallBatch): each endpoint is tried with
 * the batched payload; if every endpoint refuses batches, the
 * calls fall back to sequential rpc42 (deadline-bounded). If
 * every endpoint fails at transport level, slots stay null
 * rather than fanning out. A per-call failure yields null.
 */
export async function rpc42Batch(calls: BatchCall[]): Promise<any[]> {
  if (calls.length === 0) return [];
  const slotOk = (v: unknown) => v !== undefined;
  let unsupported = false;
  for (const url of HS_CHAINS.infinite.rpcs) {
    try {
      const outcome = await tryRpcBatch(url, calls, slotOk);
      if (outcome.kind === 'ok') return outcome.slots;
      unsupported = true;
    } catch {
      /* transport failure: try the next endpoint */
    }
  }
  if (!unsupported) return new Array(calls.length).fill(null);
  return sequentialBatch(calls, (c) => rpc42(c.method, c.params), slotOk);
}

/**
 * Many eth_calls in ONE HTTP request (JSON-RPC batch). A slot
 * is the returndata only when it carries at least one ABI
 * word; '0x', short, non-hex or error slots stay null so no
 * caller can decode them into a zero owner/balance. Batch
 * refusal falls back to sequential calls (deadline-bounded);
 * batch transport failure yields null slots directly.
 */
export async function ethCallBatch(
  calls: { to: string; data: string }[],
): Promise<(string | null)[]> {
  if (calls.length === 0) return [];
  const batchCalls: BatchCall[] = calls.map((c) => ({
    method: 'eth_call',
    params: [{ to: c.to, data: c.data }, 'latest'],
  }));
  let outcome: BatchOutcome;
  try {
    outcome = await tryRpcBatch(RPC, batchCalls, isWordData);
  } catch {
    return new Array(calls.length).fill(null);
  }
  if (outcome.kind === 'ok') return outcome.slots;
  return sequentialBatch(
    batchCalls,
    (c) => {
      const p = c.params[0] as { to: string; data: string };
      return ethCall(p.to, p.data);
    },
    isWordData,
  );
}

/** Word-level readers: invalid/short returndata THROWS (so
 *  null-on-failure callers get their honest null) instead of
 *  decoding into 0n / the zero address. */
export const readUint = async (to: string, data: string): Promise<bigint> => {
  const h = await ethCall(to, data);
  if (!isWordData(h)) throw new Error('invalid-rpc-response');
  return decUintRet(h);
};
export const readAddr = async (to: string, data: string): Promise<string> => {
  const h = await ethCall(to, data);
  if (!isWordData(h)) throw new Error('invalid-rpc-response');
  return decAddrRet(h);
};
/** readAddr against an explicit endpoint (cross-checks). */
export const readAddrAt = async (
  url: string,
  to: string,
  data: string,
): Promise<string> => {
  const h = await ethCallAt(url, to, data);
  if (!isWordData(h)) throw new Error('invalid-rpc-response');
  return decAddrRet(h);
};
export const readStr = async (to: string, data: string): Promise<string> => {
  const h = await ethCall(to, data);
  if (!isWordData(h)) throw new Error('invalid-rpc-response');
  // Validate the ABI string layout (offset, then length, then
  // bytes) against the actual payload before decoding, so a
  // malformed reply throws instead of decoding into garbage.
  const hex = strip(h);
  const wordAt = (byteOff: bigint): bigint | null => {
    if (byteOff < 0n || byteOff + 32n > BigInt(hex.length / 2)) return null;
    const o = Number(byteOff) * 2;
    return BigInt('0x' + hex.slice(o, o + 64));
  };
  const off = wordAt(0n);
  const len = off === null ? null : wordAt(off);
  if (
    off === null ||
    len === null ||
    off + 32n + len > BigInt(hex.length / 2)
  ) {
    throw new Error('invalid-rpc-response');
  }
  return decStringRet(h);
};

/** Retry a read a few times (public RPCs can hiccup). */
export async function withRetry<T>(
  fn: () => Promise<T>,
  tries = 3,
  delayMs = 700,
): Promise<T> {
  let lastErr: unknown = null;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      if (i < tries - 1) await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastErr;
}

/* ---------- names ---------- */
/** Parse the JSON metadata a tokenURI returns (data: base64). */
function metaFromUri(uri: string): Record<string, unknown> | null {
  try {
    if (uri.startsWith('data:application/json;base64,')) {
      return JSON.parse(toUtf8String(decodeBase64(uri.split(',')[1])));
    }
    if (uri.startsWith('data:application/json')) {
      return JSON.parse(decodeURIComponent(uri.split(',').slice(1).join(',')));
    }
  } catch {
    /* not parseable metadata */
  }
  return null;
}

/**
 * The name of a token — from its CARD (the tokenURI name field).
 *
 * Which source is true was settled by the mint transactions
 * themselves (verified on-chain): Minter.mint("dreamin") created
 * token 189 (tx 0xc4ac11ad…, block 5189285) and Minter.mint(
 * "neptune") created token 190 (tx 0x9c374074…, block 5189287) —
 * exactly the names the two tokens' cards carry. The one broken
 * getter is usernames(): usernames(n) returns the minted name of
 * token n+1 (it is a 0-based list read against 1-based token ids;
 * slot 0 holds token 1's name, "elonmusk"). tokenURI, tokens() and
 * idByUsername all agree with the mint records; only usernames()
 * is shifted, so it is used solely as a fallback in its corrected
 * form usernames(id − 1), which returns this token's minted name.
 *
 * (v0.1.2 had this backwards — it treated usernames(id) as the
 * truth — which is why the user's own "neptune" (#190) was shown
 * to him as "loveforqom". Corrected in v0.1.3.)
 */
export async function readCardName(idIn: bigint): Promise<string> {
  const id = BigInt(idIn);
  try {
    const uri = await withRetry(
      () => readStr(CAW_NAME, SEL.tokenURI + word(id)),
      2,
      400,
    );
    const meta = metaFromUri(uri);
    const n = meta && typeof meta.name === 'string' ? meta.name : '';
    if (n) return n;
  } catch {
    /* fall through to the corrected usernames slot */
  }
  if (id >= 1n) {
    const n = await withRetry(
      () => readStr(CAW_NAME, SEL.usernames + word(id - 1n)),
      2,
      400,
    );
    if (n) return n;
  }
  return '';
}

/**
 * IMPORTANT — identity ("which names are MINE") is built ONLY from
 * the ERC-721 enumeration, cross-checked against ownerOf:
 *
 *   balanceOf(owner) → tokenOfOwnerByIndex(owner, i) → ownerOf(id)
 *
 * Names come from each token's card (see readCardName), balances
 * from cawBalanceOf(id). An id is included ONLY when ownerOf(id)
 * really returns this wallet — somebody else's name can never
 * appear in the list, whatever any helper view returns. A failed
 * name read leaves the username empty (the UI shows "#id") rather
 * than somebody else's name.
 */
/* Partial-result listeners for the enumeration below (v0.4.5):
 * the same subscribe pattern the follow index uses, so screens
 * can paint proven names as soon as the batched reads land
 * instead of waiting for every name's card read. */
const ownedListeners = new Set<
  (owner: string, tokens: NameToken[]) => void
>();
export function subscribeOwnedTokens(
  fn: (owner: string, tokens: NameToken[]) => void,
): () => void {
  ownedListeners.add(fn);
  return () => {
    ownedListeners.delete(fn);
  };
}
function notifyOwned(owner: string, tokens: NameToken[]): void {
  for (const fn of [...ownedListeners]) {
    try {
      fn(owner, tokens);
    } catch {
      /* a broken listener must not break the enumeration */
    }
  }
}

/** How many names a wallet holds, straight from the chain (one
 *  read). Lets callers tell a TRUE empty list apart from an
 *  enumeration that has not finished or failed. */
export async function nameCountOf(owner: string): Promise<bigint> {
  return withRetry(() =>
    readUint(CAW_NAME, SEL.balanceOf + encAddr(owner)),
  );
}

const BATCH = 60;

async function enumerateOwnedTokens(
  owner: string,
  opts?: { nameOf?: (id: bigint) => string | undefined },
): Promise<NameToken[]> {
  const count = Number(await nameCountOf(owner));
  // No enumeration cap (H12): a wallet can hold well over a
  // thousand names (the user's holds 1,458), and truncating at
  // 1,000 silently hid the rest. Every wave below already runs
  // in fixed-size batches, so the full count only means more
  // batches, never a bigger single request.
  const limit = count;
  if (limit === 0) return [];

  // Wave 1 — every enumeration index, batched: one HTTP request
  // per BATCH indices instead of one round trip per name. (The
  // pre-v0.4.5 walk chained index → ownerOf → card → balance
  // sequentially per token in chunks of 6; a 60-name wallet
  // needed ~50 round trips and tens of seconds.)
  const ids: (bigint | null)[] = new Array(limit).fill(null);
  for (let base = 0; base < limit; base += BATCH) {
    const calls: { to: string; data: string }[] = [];
    for (let i = base; i < Math.min(base + BATCH, limit); i++) {
      calls.push({
        to: CAW_NAME,
        data: SEL.tokenOfOwnerByIndex + encAddr(owner) + word(i),
      });
    }
    const res = await ethCallBatch(calls);
    res.forEach((r, j) => {
      if (!r) return;
      try {
        ids[base + j] = decUintRet(r);
      } catch {
        /* a hole in the list must not kill the whole list */
      }
    });
  }

  // Wave 2 — the ownerOf proof + the in-name balance for every
  // candidate id, again batched (two calls per id in one list).
  const uniq: bigint[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (id === null) continue;
    const k = id.toString();
    if (seen.has(k)) continue;
    seen.add(k);
    uniq.push(id);
  }
  const owners = new Map<string, string>();
  const balances = new Map<string, bigint>();
  for (let base = 0; base < uniq.length; base += BATCH / 2) {
    const slice = uniq.slice(base, base + BATCH / 2);
    const calls: { to: string; data: string }[] = [];
    for (const id of slice) {
      calls.push({ to: CAW_NAME, data: SEL.ownerOf + word(id) });
      calls.push({ to: CAW_NAME, data: SEL.cawBalanceOf + word(id) });
    }
    const res = await ethCallBatch(calls);
    slice.forEach((id, j) => {
      const k = id.toString();
      const o = res[j * 2];
      if (o) {
        try {
          owners.set(k, decAddrRet(o));
        } catch {
          /* unproven — filtered below */
        }
      }
      const b = res[j * 2 + 1];
      if (b) {
        try {
          balances.set(k, decUintRet(b));
        } catch {
          /* a balance hiccup must not drop the name itself */
        }
      }
    });
  }

  // Ownership proof, exactly as before: an id is included ONLY
  // when ownerOf really returns this wallet.
  const proven: NameToken[] = [];
  for (const id of uniq) {
    const k = id.toString();
    const realOwner = owners.get(k);
    if (!realOwner || realOwner.toLowerCase() !== owner.toLowerCase()) {
      continue;
    }
    proven.push({ id, balance: balances.get(k) ?? 0n, username: '' });
  }
  proven.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  // Paint what is already proven; names fill in below.
  notifyOwned(owner, proven);

  // Names: the on-device directory answers most ids from its
  // persisted copy; only a miss pays for a card read. (Never
  // resolveName here — its fallback consults tokensOf, which is
  // this very enumeration.)
  const named: NameToken[] = new Array(proven.length);
  // Directory hits are synchronous and free, so fill them all in
  // one pass with ONE progress paint (H12): at 1,458 names the
  // old chunk-of-8 walk repainted the full list ~180 times even
  // when every name was already on the device. Only the misses
  // below pay for card reads, chunked as before.
  const misses: number[] = [];
  proven.forEach((t, i) => {
    const username = opts?.nameOf?.(t.id) || '';
    if (username) named[i] = { ...t, username };
    else misses.push(i);
  });
  if (misses.length < proven.length) {
    notifyOwned(
      owner,
      proven.map((t, i) => named[i] ?? t),
    );
  }
  for (let base = 0; base < misses.length; base += 8) {
    const slice = misses.slice(base, base + 8);
    await Promise.all(
      slice.map(async (i): Promise<void> => {
        let username = '';
        try {
          username = (await readCardName(proven[i].id)) || '';
        } catch {
          username = '';
        }
        named[i] = { ...proven[i], username };
      }),
    );
    // Progress = the FULL proven list with the names resolved so
    // far filled in (never a shrinking prefix subset, which the
    // painter would have to discard as "less complete").
    notifyOwned(
      owner,
      proven.map((t, i) => named[i] ?? t),
    );
  }
  return named;
}

const ownerTokensCache = new Map<string, Promise<NameToken[]>>();
export function tokensOf(
  owner: string,
  opts?: { nameOf?: (id: bigint) => string | undefined },
): Promise<NameToken[]> {
  const key = owner.toLowerCase();
  if (!ownerTokensCache.has(key)) {
    const p = (async (): Promise<NameToken[]> => {
      try {
        return await enumerateOwnedTokens(owner, opts);
      } catch {
        // Do not let one transient RPC failure poison the whole
        // session: drop the cache entry so the next call retries.
        ownerTokensCache.delete(key);
        return [];
      }
    })();
    ownerTokensCache.set(key, p);
  }
  return ownerTokensCache.get(key)!;
}
export function clearNameCaches(): void {
  ownerTokensCache.clear();
  nameCache.clear();
  avatarCache.clear();
}

const nameCache = new Map<bigint, Promise<string | null>>();
export function resolveName(idIn: bigint): Promise<string | null> {
  const id = BigInt(idIn);
  if (!nameCache.has(id)) {
    const p = (async (): Promise<string | null> => {
      let result: string | null = null;
      // The token's card (tokenURI name) is the authoritative name
      // source — it matches the mint records (see readCardName).
      try {
        const n = await readCardName(id);
        if (n) result = n;
      } catch {
        /* fall through to the token list */
      }
      if (!result) {
        try {
          const owner = await readAddr(CAW_NAME, SEL.ownerOf + word(id));
          const toks = await tokensOf(owner);
          const hit = toks.find((t) => t.id === id);
          if (hit && hit.username) result = hit.username;
        } catch {
          /* fall through */
        }
      }
      // A miss caused by a transient read failure must not stick for
      // the whole session — evict so the next render retries.
      if (!result) nameCache.delete(id);
      return result;
    })();
    nameCache.set(id, p);
  }
  return nameCache.get(id)!;
}

export type ResolveResult =
  | { status: 'ok'; id: bigint; username: string }
  | { status: 'notfound' };

/**
 * Resolve a username to its token id, verified against the token's
 * card. idByUsername(name) returns the TRUE token id (it agrees with
 * the mint records and the cards — the "+1" once suspected here was
 * an artifact of comparing it against the shifted usernames()).
 * The answer is still never trusted on its own: the id (and, as a
 * belt-and-braces measure, its neighbours) must carry exactly this
 * name on its card. Returns 'notfound' for a genuinely free/unknown
 * name and THROWS when the reads themselves failed (callers show a
 * load error, never a false "not found").
 */
export async function resolveNameId(rawName: string): Promise<ResolveResult> {
  const q = String(rawName || '').trim().toLowerCase();
  if (!q) return { status: 'notfound' };
  const id0 = await withRetry(() => readUint(MINTER, SEL.idByUsername + encStr(q)));
  if (id0 === 0n) return { status: 'notfound' };
  const cands = [id0, id0 - 1n, id0 + 1n].filter((c) => c >= 1n);
  let readFailed = false;
  for (const c of cands) {
    let uname: string | null = null;
    try {
      uname = await readCardName(c);
    } catch {
      readFailed = true;
    }
    if (uname === q) return { status: 'ok', id: c, username: uname };
  }
  if (readFailed) throw new Error('name lookup reads failed');
  return { status: 'notfound' };
}

/* ---------- avatars ---------- */
const avatarCache = new Map<bigint, Promise<string | null>>();
/**
 * Avatar image for a name id, from its card (tokenURI) metadata.
 * The card picture belongs to the same metadata whose name field
 * matches the mint records, so the picture and the displayed name
 * always describe the same name. (The brief v0.1.3 detour that
 * dropped this reader rested on the same backwards reading of
 * usernames() as v0.1.2; the mint transactions settled it.)
 */
export function avatarFor(idIn: bigint): Promise<string | null> {
  const id = BigInt(idIn);
  if (!avatarCache.has(id)) {
    const p = (async (): Promise<string | null> => {
      let result: string | null = null;
      try {
        const uri = await withRetry(
          () => readStr(CAW_NAME, SEL.tokenURI + word(id)),
          2,
          400,
        );
        const meta = metaFromUri(uri);
        const image =
          meta && typeof meta.image === 'string' ? meta.image : '';
        if (image) {
          result = image.startsWith('ipfs://')
            ? 'https://ipfs.io/ipfs/' + image.slice(7)
            : image;
        } else if (uri.startsWith('http')) {
          result = uri;
        }
      } catch {
        /* no picture, or a transient failure */
      }
      // Same rule as names: a failure-driven null must not stick.
      if (!result) avatarCache.delete(id);
      return result;
    })();
    avatarCache.set(id, p);
  }
  return avatarCache.get(id)!;
}

/* ---------- balances & counts ---------- */
/**
 * One ERC-20 balance at the decimals its own contract reports
 * (v0.4.10). `raw` is the unscaled balanceOf result; formatting
 * happens at display time against `decimals` — the value is
 * read from the contract on every refresh, never assumed.
 */
export interface TokenBalance {
  raw: bigint;
  decimals: number;
}

export interface WalletBalances {
  qom: bigint | null;
  qcaw: bigint | null;
  f42: bigint | null;
  cat42: bigint | null;
  oTok: TokenBalance | null;
  ket: TokenBalance | null;
  /** HAWK and PHOENIX on QL1 (v0.7.0), read like oTok. The
   *  wallet screen shows these two; f42 / cat42 above stay
   *  read for their remaining consumers but are no longer
   *  displayed there (user decision 2026-11-18). */
  hawk: TokenBalance | null;
  phoenix: TokenBalance | null;
}

async function fetchWalletBalances(
  address: string,
): Promise<WalletBalances> {
  // A field is null when its read never succeeded — the caller
  // keeps whatever it already shows (or the honest "—" before the
  // first read). v0.4.7: the pre-fix version caught failures into
  // 0n, so one failed eth_getBalance at startup (the read races
  // the feed + name-enumeration flood) painted a permanent-
  // looking numeric "0 QOM" on the Home / name cards even though
  // the wallet held QOM. A REAL on-chain zero still returns 0n —
  // null is only ever "no successful read", never a value.
  // v0.4.8 adds the same wallet's two 42 Chain balances under the
  // identical rule: the native [42] (eth_getBalance via rpc42)
  // and CAT42, the SuperLike currency (ERC-20 balanceOf via
  // ethCall42). Both are retried like the native QL1 read — the
  // startup flood races these endpoints too.
  // v0.4.10 adds two more ERC-20s under the same rule, each as a
  // TokenBalance whose decimals are read from the contract:
  // O ("Childhoods End") — the user's address is a QL1 contract
  // (see config.ts), so it is read over the QL1 RPC — and KET on
  // 42 Chain via ethCall42. The entry is null when EITHER the
  // balance or the decimals read never succeeded.
  const tokenQl1 = async (token: string): Promise<TokenBalance | null> => {
    const [raw, dec] = await Promise.all([
      withRetry(() => readUint(token, SEL.balanceOf + encAddr(address))).catch(
        () => null,
      ),
      withRetry(() => readUint(token, SEL.decimals)).catch(() => null),
    ]);
    return raw === null || dec === null
      ? null
      : { raw, decimals: Number(dec) };
  };
  const token42 = async (token: string): Promise<TokenBalance | null> => {
    const [raw, dec] = await Promise.all([
      withRetry(() =>
        ethCall42(token, SEL.balanceOf + encAddr(address)).then((h) =>
          decUintRet(h),
        ),
      ).catch(() => null),
      withRetry(() =>
        ethCall42(token, SEL.decimals).then((h) => decUintRet(h)),
      ).catch(() => null),
    ]);
    return raw === null || dec === null
      ? null
      : { raw, decimals: Number(dec) };
  };
  const [qom, qcaw, f42, cat42, oTok, ket, hawk, phoenix] = await Promise.all([
    withRetry(() =>
      rpc('eth_getBalance', [address, 'latest']).then((h: string) =>
        BigInt(h),
      ),
    ).catch(() => null),
    readUint(QCAW, SEL.balanceOf + encAddr(address)).catch(() => null),
    withRetry(() =>
      rpc42('eth_getBalance', [address, 'latest']).then((h: string) =>
        BigInt(h),
      ),
    ).catch(() => null),
    withRetry(() =>
      ethCall42(CAT42, SEL.balanceOf + encAddr(address)).then((h) =>
        decUintRet(h),
      ),
    ).catch(() => null),
    tokenQl1(O_TOKEN),
    token42(KET42),
    tokenQl1(HAWK),
    tokenQl1(PHOENIX),
  ]);
  return { qom, qcaw, f42, cat42, oTok, ket, hawk, phoenix };
}

/* In-flight dedupe (v0.5.1, F2): unlock and the timeline
 * mount both fire refreshBalances at startup, which used to
 * run this 8-RPC set TWICE in parallel competition. Concurrent
 * calls for the same address now share the one in-flight
 * fetch. The entry is dropped the moment the fetch settles,
 * so this is NOT a result cache: the next explicit refresh
 * always reads fresh values, exactly as before. The promise
 * never rejects (every field resolves null on failure inside
 * fetchWalletBalances), and each field keeps its own
 * success/failure — sharing the fetch cannot turn one token's
 * failed read into another token's value. */
const balancesInFlight = new Map<string, Promise<WalletBalances>>();
export function walletBalances(address: string): Promise<WalletBalances> {
  const key = address.toLowerCase();
  const hit = balancesInFlight.get(key);
  if (hit) return hit;
  const p = fetchWalletBalances(address);
  balancesInFlight.set(key, p);
  const evict = () => {
    if (balancesInFlight.get(key) === p) balancesInFlight.delete(key);
  };
  p.then(evict, evict);
  return p;
}

export const followerCount = (id: bigint): Promise<bigint> =>
  readUint(CAW_ACTIONS, SEL.followerCount + word(id));

export const nameBalance = (id: bigint): Promise<bigint> =>
  readUint(CAW_NAME, SEL.cawBalanceOf + word(id));

export const totalSupply = (): Promise<bigint> =>
  readUint(CAW_NAME, SEL.totalSupply);

export const likesCount = (a: CawAction): Promise<bigint> =>
  readUint(CAW_ACTIONS, SEL.likes + word(a.senderId) + strip(a.cawId));

export const nameOwner = (id: bigint): Promise<string> =>
  readAddr(CAW_NAME, SEL.ownerOf + word(id));

/**
 * The same ownerOf read through the SECOND independent QL1
 * endpoint (config RPC_ALT — the explorer's eth-rpc proxy).
 * Exists for the tip-recipient cross-check (audit M1): the
 * primary resolution decides, this one can only VETO it when
 * the two disagree. Throws on any read failure, like
 * nameOwner — callers treat a throw as "no cross-check
 * available", never as agreement.
 */
export const nameOwnerAlt = (id: bigint): Promise<string> =>
  readAddrAt(RPC_ALT, CAW_NAME, SEL.ownerOf + word(id));

/* ---------- name check (for minting) ---------- */
export interface NameCheck {
  valid: boolean;
  taken: boolean;
  cost: bigint;
}
export async function checkName(name: string): Promise<NameCheck> {
  const enc = encStr(name);
  const [valid, res, cost] = await Promise.all([
    ethCall(MINTER, SEL.isValidUsername + enc).then(
      (h) => decUintRet(h) !== 0n,
    ),
    resolveNameId(name).catch(() => ({ status: 'error' as const })),
    readUint(MINTER, SEL.costOfName + enc),
  ]);
  if (valid && res.status === 'error') throw new Error('lookup failed');
  return { valid, taken: res.status === 'ok', cost };
}

/**
 * qCAW allowance / balance with the v0.4.7 discipline
 * (restored in v0.5.0-fix, audit L1): a failed read resolves
 * NULL — "unreadable" — never a fake 0. Callers must treat
 * null as unknown (gate closed / approve-to-be-sure), not as
 * an empty wallet.
 */
export const qcawAllowance = (
  owner: string,
  spender: string,
): Promise<bigint | null> =>
  readUint(QCAW, SEL.allowance + encAddr(owner) + encAddr(spender)).catch(
    () => null,
  );
export const qcawBalance = (owner: string): Promise<bigint | null> =>
  readUint(QCAW, SEL.balanceOf + encAddr(owner)).catch(() => null);

/* ---------- timeline & profile posts (Blockscout) ---------- */
function qs(params: Record<string, unknown>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null) p.set(k, String(v));
  }
  const s = p.toString();
  return s ? '?' + s : '';
}

/**
 * In-memory index of posts (type 0) seen while reading the feed, by
 * cawId. Like/share entries carry the target post's cawId, so this is
 * how their content gets found for display.
 */
const postIndex = new Map<string, TimelineItem>();

/* ---------- reply / quote reference index (v0.4.0) ----------
 * Replies and quote Recaws are ordinary posts whose text ends
 * with a parent-reference marker (see lib/postRef.ts). Every
 * type-0 action the feed reads pass through here, so the
 * children of a post can be found without a contract getter
 * (none exists). Keyed by the PARENT's cawId, then the child's
 * own cawId; plain recaws (type 2) never enter this index —
 * they are counted by fetchPostReactions instead, which keeps
 * quotes and recaws cleanly separate. */
export interface RefChild extends TimelineItem {
  refKind: PostRefKind;
}

const refIndex = new Map<string, Map<string, RefChild>>();

/** Index one post's parent reference, when it carries one. */
export function indexPostRef(item: TimelineItem): void {
  if (item.type !== 0) return;
  const { ref } = parsePostText(item.text);
  if (!ref) return;
  const parentKey = ref.parentCawId.toLowerCase();
  let kids = refIndex.get(parentKey);
  if (!kids) {
    kids = new Map();
    refIndex.set(parentKey, kids);
  }
  kids.set(item.cawId.toLowerCase(), { ...item, refKind: ref.kind });
}

function refChildren(cawId: string, kind: PostRefKind): RefChild[] {
  const kids = refIndex.get((cawId || '').toLowerCase());
  if (!kids) return [];
  return [...kids.values()].filter((k) => k.refKind === kind);
}

/** Replies to a post that the feed reads have indexed so far. */
export const knownRepliesOf = (cawId: string): RefChild[] =>
  refChildren(cawId, 'reply');

/** Quote Recaws of a post indexed so far (distinct from recaws). */
export const knownQuotesOf = (cawId: string): RefChild[] =>
  refChildren(cawId, 'quote');

/** Reply count from what has been indexed so far (rows display). */
export const knownReplyCount = (cawId: string): number =>
  refChildren(cawId, 'reply').length;

/* ---------- recaw count index (v0.6.0) ----------
 * Plain recaws (type 2) carry the ORIGINAL post's cawId, and
 * there is no contract getter for their count (unlike likes,
 * which CawActions answers directly). The X-style row shows
 * a recaw count, so — with exactly the reply index's honest
 * semantics — this counts the DISTINCT recawers the feed
 * reads have indexed SO FAR, keyed by the original's cawId.
 * It can undercount until the pages carrying older recaws
 * have been walked (fetchPostReactions remains the complete
 * count, used by the post detail); it never invents one. */
const recawIndex = new Map<string, Set<string>>();

/** Index one action's recaw, when it is one. Called for
 *  every decoded action by the page reader below. */
export function indexRecaw(item: TimelineItem): void {
  if (item.type !== 2) return;
  const key = (item.cawId || '').toLowerCase();
  if (!key) return;
  let senders = recawIndex.get(key);
  if (!senders) {
    senders = new Set();
    recawIndex.set(key, senders);
  }
  senders.add(item.senderId.toString());
}

/** Recaw count from what has been indexed so far (rows display). */
export const knownRecawCount = (cawId: string): number =>
  recawIndex.get((cawId || '').toLowerCase())?.size ?? 0;

/** Drop the recaw index (tests). */
export function resetRecawIndexForTest(): void {
  recawIndex.clear();
}

/** Drop the reference index (tests). */
export function resetRefIndexForTest(): void {
  refIndex.clear();
}

/** Optional hook: notified for every decoded action (used to seed the
 *  on-device "my actions" memory without a circular import). */
let actionObserver: ((a: CawAction) => void) | null = null;
export function setActionObserver(fn: ((a: CawAction) => void) | null): void {
  actionObserver = fn;
}

/**
 * Session page cache: the timeline, profile scans and the follow
 * index all walk the same newest-first transaction pages. Caching
 * each fetched page (by its cursor) for the session means a profile
 * visit reuses what the timeline already downloaded instead of
 * re-fetching the same 50-transaction pages again and again.
 *
 * The HEAD page (cursor null) is the one exception — and the
 * v0.3.12 bug: caching it settled for the whole session meant
 * every later "refresh" (timeline mount, pull-to-refresh, the
 * Following walk) was served the first page exactly as it looked
 * at the session's first fetch, so a post confirmed on-chain
 * never appeared until the app process restarted. The head is
 * therefore only shared while its fetch is IN FLIGHT (concurrent
 * walks still dedupe to one request) and is never served once
 * settled: any caller asking for the head gets a fresh read.
 */
const pageCache = new Map<string, Promise<Page<TimelineItem>>>();
const PAGE_CACHE_MAX = 160;
const HEAD_KEY = '__first__';

/**
 * Drop any in-flight head-page fetch from the cache, so the next
 * head read starts a new request. The post path calls this when a
 * send confirms; with the head never served settled it is a
 * belt-and-braces no-op in most timings, kept so the invalidation
 * intent is explicit at the call site.
 */
export function invalidateFeedHead(): void {
  pageCache.delete(HEAD_KEY);
}

async function fetchActionPageUncached(
  next: Record<string, unknown> | null,
): Promise<Page<TimelineItem>> {
  let url = API + '/addresses/' + CAW_ACTIONS + '/transactions';
  if (next) url += qs(next);
  const res = await fetch(url);
  if (!res.ok) throw new Error('api ' + res.status);
  const j = await res.json();
  const items: TimelineItem[] = [];
  for (const it of j.items || []) {
    if (!it.raw_input || (it.status && it.status !== 'ok')) continue;
    // A batch can carry several actions — render every one of them,
    // not just the first.
    for (const a of decodeActions(it.raw_input)) {
      const item: TimelineItem = {
        ...a,
        hash: it.hash,
        blockTs: it.timestamp,
        block: typeof it.block_number === 'number' ? it.block_number : undefined,
        txIndex: typeof it.index === 'number' ? it.index : undefined,
      };
      items.push(item);
      if (a.type === 0) {
        postIndex.set(a.cawId.toLowerCase(), item);
        indexPostRef(item);
      }
      if (a.type === 2) {
        indexRecaw(item);
      }
      if (actionObserver) {
        try {
          actionObserver(a);
        } catch {
          /* the observer must never break the feed */
        }
      }
    }
  }
  return { items, next: j.next_page_params || null };
}

function fetchActionPage(
  next: Record<string, unknown> | null,
): Promise<Page<TimelineItem>> {
  const key = next ? JSON.stringify(next) : HEAD_KEY;
  const hit = pageCache.get(key);
  if (hit) return hit;
  const p = fetchActionPageUncached(next).catch((e) => {
    pageCache.delete(key); // a failed page must not stick
    throw e;
  });
  if (next === null) {
    // Head page: share the in-flight promise only. The moment it
    // settles it leaves the cache, so the next head read is a
    // genuine refetch — the feed's head can never go stale for
    // the rest of the session again.
    pageCache.set(key, p);
    const evict = () => {
      if (pageCache.get(key) === p) pageCache.delete(key);
    };
    p.then(evict, evict);
    return p;
  }
  if (pageCache.size >= PAGE_CACHE_MAX) {
    const oldest = pageCache.keys().next().value;
    if (oldest) pageCache.delete(oldest);
  }
  pageCache.set(key, p);
  return p;
}

export const fetchTimelinePage = fetchActionPage;

/**
 * Find the original post for a cawId (the target of a like / share).
 * Checks everything the feed reads have already indexed, then scans
 * up to 12 fresh pages. Returns null when it cannot be found nearby —
 * the entry then simply shows without the quoted post.
 */
export async function findPostByCawId(
  cawId: string,
): Promise<TimelineItem | null> {
  const key = (cawId || '').toLowerCase();
  const hit = postIndex.get(key);
  if (hit) return hit;
  let cursor: Record<string, unknown> | null = null;
  for (let p = 0; p < 12; p++) {
    const page = await fetchActionPage(cursor);
    const h2 = postIndex.get(key);
    if (h2) return h2;
    cursor = page.next;
    if (!cursor) break;
  }
  return null;
}

/**
 * Who liked / shared one post (v0.2.0 post detail). A reaction can
 * only exist after its post does, so the walk starts at the newest
 * feed item and stops once a whole page is older than the post —
 * every reaction to it sits inside that window. Sender ids are
 * de-duplicated (a name's repeated identical action adds nothing
 * to a "who" list). `complete` is false when the page cap stopped
 * the walk first — possible only for extremely reacted-to old
 * posts.
 */
export async function fetchPostReactions(
  post: TimelineItem,
  maxPages = 80,
): Promise<{ likes: bigint[]; shares: bigint[]; complete: boolean }> {
  const likes: bigint[] = [];
  const shares: bigint[] = [];
  const seenLikes = new Set<string>();
  const seenShares = new Set<string>();
  let cursor: Record<string, unknown> | null = null;
  let complete = false;
  for (let page = 0; page < maxPages; page++) {
    const { items, next } = await fetchActionPage(cursor);
    if (items.length === 0) {
      complete = true;
      break;
    }
    for (const it of items) {
      if (it.cawId !== post.cawId) continue;
      if (it.type === 1 && !seenLikes.has(it.senderId.toString())) {
        seenLikes.add(it.senderId.toString());
        likes.push(it.senderId);
      } else if (it.type === 2 && !seenShares.has(it.senderId.toString())) {
        seenShares.add(it.senderId.toString());
        shares.push(it.senderId);
      }
    }
    const lastBlock = items[items.length - 1].block ?? 0;
    if ((post.block ?? 0) > 0 && lastBlock < (post.block ?? 0)) {
      complete = true;
      break;
    }
    if (!next) {
      complete = true;
      break;
    }
    cursor = next;
  }
  return { likes, shares, complete };
}

/**
 * The reply thread of one post (v0.4.0): every type-0 post whose
 * parent-reference marker names this post, oldest first. A reply
 * can only exist after its parent, so — exactly like
 * fetchPostReactions — the walk starts at the newest feed item
 * and stops once a whole page is older than the post. Children
 * the session already indexed (including ones this walk passes
 * again) are merged and de-duplicated by their own cawId.
 * `complete` is false when the page cap stopped the walk first.
 * Quote children are NOT replies and never appear here; plain
 * recaws (type 2) neither.
 */
export async function fetchPostThread(
  post: TimelineItem,
  maxPages = 80,
): Promise<{ replies: RefChild[]; complete: boolean }> {
  const found = new Map<string, RefChild>();
  const key = post.cawId.toLowerCase();
  const consider = (it: TimelineItem) => {
    if (it.type !== 0) return;
    const { ref } = parsePostText(it.text);
    if (
      ref &&
      ref.kind === 'reply' &&
      ref.parentCawId.toLowerCase() === key &&
      it.cawId.toLowerCase() !== key
    ) {
      found.set(it.cawId.toLowerCase(), { ...it, refKind: 'reply' });
    }
  };
  let cursor: Record<string, unknown> | null = null;
  let complete = false;
  for (let page = 0; page < maxPages; page++) {
    const { items, next } = await fetchActionPage(cursor);
    if (items.length === 0) {
      complete = true;
      break;
    }
    for (const it of items) consider(it);
    const lastBlock = items[items.length - 1].block ?? 0;
    if ((post.block ?? 0) > 0 && lastBlock < (post.block ?? 0)) {
      complete = true;
      break;
    }
    if (!next) {
      complete = true;
      break;
    }
    cursor = next;
  }
  for (const kid of knownRepliesOf(post.cawId)) {
    if (!found.has(kid.cawId.toLowerCase())) {
      found.set(kid.cawId.toLowerCase(), kid);
    }
  }
  const replies = [...found.values()].sort(
    (a, b) =>
      (a.block ?? 0) - (b.block ?? 0) ||
      (a.txIndex ?? 0) - (b.txIndex ?? 0) ||
      a.ts - b.ts,
  );
  return { replies, complete };
}

/**
 * Up to 10 actions by one name. Almost every action on QL1 is
 * submitted by a relay address, so a profile cannot be read from the
 * owner's own transaction list — the contract feed itself has to be
 * scanned. The old budget of 4 pages (200 txs) found NOTHING for
 * less-active names (measured: name #189's first action sits on page
 * 21), so profiles looked empty. One call now scans up to 30 pages,
 * and "see more" continues from the returned cursor.
 */
export async function fetchProfilePosts(
  nameId: bigint,
  next: Record<string, unknown> | null,
): Promise<Page<TimelineItem> & { done: boolean }> {
  const found: TimelineItem[] = [];
  let cursor = next;
  let pages = 0;
  let done = false;
  while (found.length < 10 && pages < 30 && !done) {
    const page = await fetchActionPage(cursor);
    cursor = page.next;
    if (!cursor) done = true;
    pages++;
    for (const a of page.items) {
      if (a.senderId === nameId) found.push(a);
    }
  }
  return { items: found, next: cursor, done };
}

/** ISO timestamp of the day a name was made (first mint transfer), or null. */
export async function mintDateOf(id: bigint): Promise<string | null> {
  let url: string | null =
    API + '/tokens/' + CAW_NAME + '/instances/' + id.toString() + '/transfers';
  for (let page = 0; page < 8 && url; page++) {
    try {
      const res: Response = await fetch(url);
      if (!res.ok) return null;
      const j: any = await res.json();
      for (const it of j.items || []) {
        const from = (it.from && it.from.hash) || '';
        if (from.toLowerCase() === '0x0000000000000000000000000000000000000000') {
          return it.timestamp as string;
        }
      }
      url = j.next_page_params
        ? API +
          '/tokens/' +
          CAW_NAME +
          '/instances/' +
          id.toString() +
          '/transfers' +
          qs(j.next_page_params)
        : null;
    } catch {
      return null;
    }
  }
  return null;
}

export const txUrl = (hash: string): string => EXPLORER + '/tx/' + hash;
export const addressUrl = (addr: string): string =>
  EXPLORER + '/address/' + addr;
