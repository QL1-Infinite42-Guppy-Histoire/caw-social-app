/**
 * Name directory — every CAW name on QL1, for partial-match search.
 *
 * A name is fixed at mint and never changes, so the directory is
 * append-only: once an id's name has been read it never needs
 * re-reading, and a later visit only fetches the ids minted since
 * (totalSupply is the watermark). The list is persisted on the
 * device through the injected KV store, so repeat searches are
 * instant.
 *
 * A FAILED slot read is neither a success nor permanent (H9):
 * a null batch slot, an undecodable result, and an empty string
 * (a minted id's usernames(id − 1) slot always carries its name,
 * so '' can only mean the read did not really answer) all leave
 * the id UNKNOWN — names[id] stays '' — while the ids around it
 * are still recorded. The next ensureDirectory() call retries
 * exactly the unknown ids (plus any minted since), so one bad
 * slot can neither poison the persisted directory with a
 * permanent blank nor block every later name behind it. The
 * persisted form is unchanged ({ upTo, names }): a cache written
 * by an older build, blanks and all, heals itself on the next
 * run because blanks inside upTo are exactly the retry list.
 *
 * Names are read through usernames(id − 1) — the corrected slot,
 * which the mint records proved equal to the name on the token's
 * card (see readCardName in cawApi.ts). That read is a short string,
 * far cheaper than pulling every tokenURI (each carries a full SVG
 * card). The directory is a discovery index only: opening a result
 * goes through the profile screen, which resolves the name from the
 * card itself.
 *
 * Pure logic + injected storage, so it can be verified in Node
 * (see scripts/verify-follow.mjs and
 * scripts/verify-namedirectory.mjs).
 */
import { CAW_NAME, SEL } from '../config';
import { decStringRet, word } from './cawCore';
import { ethCallBatch, totalSupply } from './cawApi';
import type { KVStorage } from './myActions';

export interface NameEntry {
  id: bigint;
  name: string;
}

const DIR_KEY = 'caw-name-directory-v1';
const BATCH = 120;

let kv: KVStorage | null = null;
/** names[id] for id >= 1; index 0 unused. '' = unknown: not
 *  fetched yet, or its last read failed and it awaits a retry. */
let names: string[] = [''];
/** Highest id a scan has attempted (the persisted watermark).
 *  Ids at or below it with names[id] === '' are failed slots
 *  to retry, NOT fetched names. */
let scannedUpTo = 0;
/** How many ids currently carry a known (non-empty) name. */
let knownCount = 0;
let loading: Promise<void> | null = null;
let hydrated = false;

export function initNameDirectory(storage: KVStorage): void {
  kv = storage;
}

/** Load the persisted directory into memory without fetching
 *  anything (idempotent). Lets bulk readers answer name lookups
 *  from the on-device copy before paying for chain reads. */
export async function hydrateNameDirectory(): Promise<void> {
  await hydrate();
}

async function hydrate(): Promise<void> {
  if (hydrated) return;
  hydrated = true;
  if (!kv) return;
  try {
    const raw = await kv.getItem(DIR_KEY);
    if (!raw) return;
    const j = JSON.parse(raw);
    if (j && Array.isArray(j.names) && typeof j.upTo === 'number') {
      names = [''].concat(j.names.slice(1).map((n: unknown) => String(n || '')));
      scannedUpTo = Math.max(0, Math.min(j.upTo, names.length - 1));
      knownCount = 0;
      for (let id = 1; id < names.length; id++) {
        if (names[id]) knownCount++;
      }
    }
  } catch {
    /* a broken cache just means a fresh scan */
  }
}

async function persist(): Promise<void> {
  if (!kv) return;
  try {
    await kv.setItem(
      DIR_KEY,
      // Dense array: unknown ids persist as explicit '' blanks
      // (the retry list), never as sparse holes/nulls.
      JSON.stringify({
        upTo: scannedUpTo,
        names: Array.from({ length: names.length }, (_, i) => names[i] || ''),
      }),
    );
  } catch {
    /* persistence is an optimisation, never a blocker */
  }
}

export interface DirectoryProgress {
  done: number;
  total: number;
}

/**
 * Fetch every name not yet known to the directory (batched RPC
 * reads): ids minted since the last scan AND ids whose earlier
 * slot read failed. Safe to call repeatedly; concurrent calls
 * share one run, and each id is attempted at most once per run,
 * so a persistently failing slot ends the run still unknown —
 * never recorded as fetched — and is retried by the next call.
 * Reports progress as (known names / current totalSupply).
 */
export function ensureDirectory(
  onProgress?: (p: DirectoryProgress) => void,
): Promise<void> {
  if (!loading) {
    loading = (async () => {
      try {
        await hydrate();
        const supply = Number(await totalSupply());
        if (onProgress) onProgress({ done: knownCount, total: supply });
        // The work list for this run, snapshotted once: every
        // unknown id up to the current supply. Known ids are
        // never re-read (a minted name cannot change).
        const todo: number[] = [];
        for (let id = 1; id <= supply; id++) {
          if (!names[id]) todo.push(id);
        }
        for (let base = 0; base < todo.length; base += BATCH) {
          const slice = todo.slice(base, base + BATCH);
          const calls = slice.map((id) => ({
            to: CAW_NAME,
            data: SEL.usernames + word(BigInt(id - 1)),
          }));
          const results = await ethCallBatch(calls);
          slice.forEach((id, i) => {
            const r = results[i];
            if (r === null || r === undefined) return; // unknown; retry next run
            let n = '';
            try {
              n = decStringRet(r);
            } catch {
              return; // undecodable — not a fetched name
            }
            if (!n) return; // empty slot answer — not a fetched name
            if (!names[id]) knownCount++;
            names[id] = n;
          });
          if (onProgress) onProgress({ done: knownCount, total: supply });
        }
        // The watermark records how far scans have ATTEMPTED;
        // blanks at or below it are the next run's retry list,
        // so advancing it past a failed slot loses nothing.
        if (supply > scannedUpTo) scannedUpTo = supply;
        await persist();
      } finally {
        loading = null;
      }
    })();
  }
  return loading;
}

export function directoryStatus(): DirectoryProgress & { ready: boolean } {
  return {
    done: knownCount,
    total: Math.max(scannedUpTo, names.length - 1),
    ready: knownCount > 0,
  };
}

/**
 * The directory's already-fetched name for one id, synchronously
 * (undefined when the id is not known yet — never scanned, or
 * its slot read failed and awaits a retry). The directory reads
 * names from the same card family as readCardName, so this is a
 * safe cache answer for bulk readers (v0.4.5: the my-names
 * enumeration consults it before paying for a tokenURI read
 * per name).
 */
export function directoryName(idIn: bigint): string | undefined {
  const id = Number(idIn);
  if (!Number.isSafeInteger(id) || id < 1) {
    return undefined;
  }
  return names[id] || undefined;
}

/** All known entries (id order); unknown/failed ids are absent. */
export function directoryEntries(): NameEntry[] {
  const out: NameEntry[] = [];
  const limit = Math.max(scannedUpTo, names.length - 1);
  for (let id = 1; id <= limit; id++) {
    if (names[id]) out.push({ id: BigInt(id), name: names[id] });
  }
  return out;
}

/**
 * Partial-match search over the known directory. Ranking: exact
 * match first, then prefix matches, then substring matches (each
 * group in id order). Case-insensitive; the query is trimmed.
 */
export function searchDirectory(query: string, limit = 50): NameEntry[] {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [];
  const exact: NameEntry[] = [];
  const prefix: NameEntry[] = [];
  const sub: NameEntry[] = [];
  const scanned = Math.max(scannedUpTo, names.length - 1);
  for (let id = 1; id <= scanned; id++) {
    const n = names[id];
    if (!n) continue;
    const ln = n.toLowerCase();
    if (ln === q) exact.push({ id: BigInt(id), name: n });
    else if (ln.startsWith(q)) prefix.push({ id: BigInt(id), name: n });
    else if (ln.includes(q)) sub.push({ id: BigInt(id), name: n });
    if (exact.length + prefix.length + sub.length > limit * 4) break;
  }
  return [...exact, ...prefix, ...sub].slice(0, limit);
}

/** Drop the in-memory directory (tests / a fresh start). */
export function resetDirectoryForTest(): void {
  names = [''];
  scannedUpTo = 0;
  knownCount = 0;
  loading = null;
  hydrated = false;
}
