import * as Crypto from 'expo-crypto';
import { HDNodeWallet, Wallet } from 'ethers';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';

import { tr } from '../i18n';
import {
  checkPwRecord,
  makePwRecord,
  parsePwThrottle,
  pwNoteFailure,
  pwNoteSuccess,
  pwWaitMs,
  type PwThrottleState,
} from './pwVerifier';

/**
 * Wallet secret storage (multiple wallets since v0.2.0, QL1 only).
 *
 * The secret words / private keys live ONLY here, inside
 * expo-secure-store (Android Keystore-backed,
 * WHEN_UNLOCKED_THIS_DEVICE_ONLY) — one record per wallet address.
 * They are never written to AsyncStorage, files, or logs, and never
 * sent anywhere. A public registry (addresses + kinds only) lets
 * the UI list wallets and show the active address while locked.
 *
 * v0.1.x kept a single wallet under the legacy keys below. On first
 * use the legacy wallet is adopted into the registry and its secret
 * is copied to the per-address key (verified by reading it back
 * before the legacy secret is removed), so existing users keep
 * their wallet untouched.
 *
 * Unlock: an app password (scrypt verifier since v0.5.0-fix —
 * legacy salted-SHA-256 records verify once and migrate; the
 * password itself is never stored) and/or device biometrics —
 * one app-level gate for all wallets, checked when the app opens
 * and again before every signature, like the user's other wallet.
 */

const SECRET_KEY = 'caw.wallet.secret.v1';
const PUBLIC_KEY = 'caw.wallet.public.v1';
const LIST_KEY = 'caw.wallets.list.v2';
const ACTIVE_KEY = 'caw.wallets.active.v2';
const secretKeyFor = (address: string) =>
  'caw.wallet.secret.' + address.toLowerCase();
const UNLOCK_METHOD_KEY = 'caw.wallet.unlockMethod.v1';
const PW_VERIFIER_KEY = 'caw.wallet.pwVerifier.v1';
const PW_THROTTLE_KEY = 'caw.wallet.pwThrottle.v1';
const STORE_OPTIONS = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
} as const;

export type WalletKind = 'mnemonic' | 'privateKey';

export interface WalletPublicInfo {
  kind: WalletKind;
  address: string;
}

interface WalletSecret {
  kind: WalletKind;
  secret: string;
}

export type UnlockMethod = 'biometric' | 'password';

/* ---------- biometrics ---------- */
export async function isBiometricAvailable(): Promise<boolean> {
  const [hasHardware, isEnrolled] = await Promise.all([
    LocalAuthentication.hasHardwareAsync(),
    LocalAuthentication.isEnrolledAsync(),
  ]);
  return hasHardware && isEnrolled;
}

/** Gate a sensitive action behind device biometrics / device PIN.
 *  Fail closed: a native error is a refusal, never an exception
 *  a caller might accidentally treat as "proceed". */
export async function authenticate(
  reason: string = tr('auth.reason'),
): Promise<boolean> {
  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: reason,
      disableDeviceFallback: false,
    });
    return result.success;
  } catch {
    return false;
  }
}

/* ---------- unlock method ---------- */
export async function getUnlockMethod(): Promise<UnlockMethod> {
  try {
    const v = await SecureStore.getItemAsync(UNLOCK_METHOD_KEY, STORE_OPTIONS);
    return v === 'password' ? 'password' : 'biometric';
  } catch {
    return 'biometric';
  }
}
export async function setUnlockMethodStored(
  method: UnlockMethod,
): Promise<void> {
  await SecureStore.setItemAsync(UNLOCK_METHOD_KEY, method, STORE_OPTIONS);
}

/* ---------- password verifier (v2 scrypt; legacy migrates) ----------
 * The record shapes and KDF live in lib/pwVerifier.ts (pure,
 * harness-pinned). v0.5.0-fix (audit M3): new records are
 * scrypt (memory-hard). A legacy single-round SHA-256 record
 * (every install up to vc36) still verifies — and on that
 * first successful verify it is transparently REWRITTEN in
 * the v2 format, so the upgrade never locks anyone out. */
function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
export async function setPasswordVerifier(password: string): Promise<void> {
  const salt = bytesToHex(await Crypto.getRandomBytesAsync(16));
  const record = await makePwRecord(password, salt);
  await SecureStore.setItemAsync(
    PW_VERIFIER_KEY,
    JSON.stringify(record),
    STORE_OPTIONS,
  );
}
/**
 * True when a password verifier record exists. A store READ
 * ERROR throws instead of answering "no verifier" (audit H1):
 * the reveal flow creates a verifier when this says false, so
 * a transient read failure must never let it overwrite the
 * real verifier with a password an attacker just chose.
 */
export async function hasPasswordVerifier(): Promise<boolean> {
  return (
    (await SecureStore.getItemAsync(PW_VERIFIER_KEY, STORE_OPTIONS)) !== null
  );
}
export async function verifyPassword(password: string): Promise<boolean> {
  try {
    const raw = await SecureStore.getItemAsync(PW_VERIFIER_KEY, STORE_OPTIONS);
    if (!raw) return false;
    const { ok, legacy } = await checkPwRecord(JSON.parse(raw), password);
    if (ok && legacy) {
      // Transparent migration: the password just proved
      // itself against the legacy record — re-hash it into
      // the v2 scrypt format. A failure to rewrite leaves
      // the legacy record in place (it still verifies).
      await setPasswordVerifier(password).catch(() => {});
    }
    return ok;
  } catch {
    return false;
  }
}

/* ---------- password attempt throttle (audit M3) ----------
 * Consecutive-failure state, persisted in the secure store
 * so an app restart does NOT reset it. verifyPasswordThrottled
 * is the path the unlock prompt and the secret-reveal gate
 * use: it waits out the progressive delay (5 s → 60 s after
 * the free failures), verifies, and records the outcome. */
async function loadPwThrottle(): Promise<PwThrottleState> {
  try {
    return parsePwThrottle(
      await SecureStore.getItemAsync(PW_THROTTLE_KEY, STORE_OPTIONS),
    );
  } catch {
    return { fails: 0, lastFailAt: 0 };
  }
}
async function savePwThrottle(state: PwThrottleState): Promise<void> {
  try {
    await SecureStore.setItemAsync(
      PW_THROTTLE_KEY,
      JSON.stringify(state),
      STORE_OPTIONS,
    );
  } catch {
    /* a store failure must not block a legitimate unlock */
  }
}
const sleepMs = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));
export async function verifyPasswordThrottled(
  password: string,
): Promise<boolean> {
  const state = await loadPwThrottle();
  const wait = pwWaitMs(state, Date.now());
  if (wait > 0) await sleepMs(wait);
  const ok = await verifyPassword(password);
  await savePwThrottle(
    ok ? pwNoteSuccess() : pwNoteFailure(state, Date.now()),
  );
  return ok;
}


/* ---------- wallet records (multi-wallet registry) ---------- */

/**
 * Registry reads distinguish MISSING from ERROR/CORRUPT
 * (audit H3). The old readList collapsed both to null, and
 * migration then treated a corrupt-but-populated registry as
 * "no registry yet": it overwrote the list with the single
 * legacy wallet (orphaning every other wallet's secret), and
 * a fresh save did the same. Now:
 *  - 'missing'  the key is absent — migration / first save
 *               may create the registry;
 *  - 'error'    the store read failed, the JSON is corrupt,
 *               or an entry is malformed — NOTHING may write
 *               the registry (migration, save and delete all
 *               refuse), so existing wallets are preserved
 *               for recovery instead of being overwritten.
 */
type ListRead =
  | { status: 'ok'; list: WalletPublicInfo[] }
  | { status: 'missing' }
  | { status: 'error' };

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

function parsePublicInfo(raw: unknown): WalletPublicInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const { kind, address } = raw as { kind?: unknown; address?: unknown };
  if (kind !== 'mnemonic' && kind !== 'privateKey') return null;
  if (typeof address !== 'string' || !ADDRESS_RE.test(address)) return null;
  return { kind, address };
}

async function readList(): Promise<ListRead> {
  let raw: string | null;
  try {
    raw = await SecureStore.getItemAsync(LIST_KEY, STORE_OPTIONS);
  } catch {
    return { status: 'error' };
  }
  if (raw === null) return { status: 'missing' };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return { status: 'error' };
    const list: WalletPublicInfo[] = [];
    const seen = new Set<string>();
    for (const entry of parsed) {
      const info = parsePublicInfo(entry);
      // One malformed (or duplicated) entry poisons the read:
      // silently dropping it would orphan that wallet.
      if (!info || seen.has(info.address.toLowerCase())) {
        return { status: 'error' };
      }
      seen.add(info.address.toLowerCase());
      list.push(info);
    }
    return { status: 'ok', list };
  } catch {
    return { status: 'error' };
  }
}

async function writeList(list: WalletPublicInfo[]): Promise<void> {
  await SecureStore.setItemAsync(
    LIST_KEY,
    JSON.stringify(list),
    STORE_OPTIONS,
  );
}

/** The legacy (v0.1.x) public record, with the same
 *  missing-vs-error distinction as the registry. */
type LegacyPublicRead =
  | { status: 'ok'; info: WalletPublicInfo }
  | { status: 'missing' }
  | { status: 'error' };

async function readLegacyPublic(): Promise<LegacyPublicRead> {
  let raw: string | null;
  try {
    raw = await SecureStore.getItemAsync(PUBLIC_KEY, STORE_OPTIONS);
  } catch {
    return { status: 'error' };
  }
  if (raw === null) return { status: 'missing' };
  try {
    const info = parsePublicInfo(JSON.parse(raw));
    return info ? { status: 'ok', info } : { status: 'error' };
  } catch {
    return { status: 'error' };
  }
}

/* ---------- secret records: shape + address proof (H2) ---------- */

function parseSecretRecord(raw: string | null): WalletSecret | null {
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw) as { kind?: unknown; secret?: unknown };
    if (parsed.kind !== 'mnemonic' && parsed.kind !== 'privateKey') {
      return null;
    }
    if (typeof parsed.secret !== 'string' || parsed.secret.trim() === '') {
      return null;
    }
    return { kind: parsed.kind, secret: parsed.secret };
  } catch {
    return null;
  }
}

/** Address a stored secret actually controls, or null when the
 *  secret is malformed. Derivation mirrors lib/wallet.ts
 *  (mnemonic account 0 / raw key) without importing it — that
 *  module pulls the whole RPC graph into the store. */
function derivedAddress(record: WalletSecret): string | null {
  try {
    if (record.kind === 'privateKey') {
      const pk = record.secret.trim();
      if (!/^0x[0-9a-fA-F]{64}$/.test(pk)) return null;
      return new Wallet(pk).address;
    }
    const phrase = record.secret.trim().toLowerCase().replace(/\s+/g, ' ');
    const words = phrase.split(' ').filter(Boolean);
    if (words.length !== 12 && words.length !== 24) return null;
    return HDNodeWallet.fromPhrase(phrase).address;
  } catch {
    return null;
  }
}

/** The record only counts as `address`'s secret when it
 *  provably derives that address (audit H2). */
function secretMatchesAddress(
  record: WalletSecret | null,
  address: string,
): record is WalletSecret {
  if (!record) return false;
  const derived = derivedAddress(record);
  return derived !== null && derived.toLowerCase() === address.toLowerCase();
}

type SecretRead =
  | { status: 'ok'; raw: string; record: WalletSecret }
  | { status: 'missing' }
  | { status: 'error' };

/** Read one secret slot. 'error' covers a failed store read
 *  AND a present-but-corrupt record — both must block any
 *  fallback that could substitute a different wallet. */
async function readSecretSlot(key: string): Promise<SecretRead> {
  let raw: string | null;
  try {
    raw = await SecureStore.getItemAsync(key, STORE_OPTIONS);
  } catch {
    return { status: 'error' };
  }
  if (raw === null) return { status: 'missing' };
  const record = parseSecretRecord(raw);
  return record ? { status: 'ok', raw, record } : { status: 'error' };
}

/**
 * Adopt the v0.1.x single wallet into the registry, once.
 *
 * Order matters (audit H3): the secret is copied to its
 * per-address slot and read back BEFORE the registry is
 * written, and the legacy secret is deleted only after the
 * registry write succeeds — a crash anywhere leaves a state
 * the next launch can finish, never a registry pointing at a
 * secret that was already deleted. A corrupt registry or a
 * legacy secret that does not derive the legacy address
 * blocks migration entirely (no writes at all); the legacy
 * records stay readable as the fallback. Concurrent callers
 * share one in-flight migration, and a blocked/failed attempt
 * is retried on the next call instead of being latched.
 */
let migrated = false;
let migrationInFlight: Promise<void> | null = null;

async function runMigration(): Promise<void> {
  const listRead = await readList();
  if (listRead.status === 'error') return; // preserve; retry later
  if (listRead.status === 'ok') {
    // Registry exists. Finish an interrupted migration if the
    // legacy secret is still around: copy it to its wallet's
    // slot when that slot is empty, then remove the legacy
    // copy once the per-address slot provably holds the same
    // secret. Anything ambiguous is left untouched.
    const legacy = await readSecretSlot(SECRET_KEY);
    if (legacy.status === 'ok') {
      const owner = listRead.list.find((w) =>
        secretMatchesAddress(legacy.record, w.address),
      );
      if (owner) {
        const slot = await readSecretSlot(secretKeyFor(owner.address));
        if (slot.status === 'missing') {
          await SecureStore.setItemAsync(
            secretKeyFor(owner.address),
            legacy.raw,
            STORE_OPTIONS,
          );
          const check = await readSecretSlot(secretKeyFor(owner.address));
          if (check.status === 'ok' && check.raw === legacy.raw) {
            await SecureStore.deleteItemAsync(SECRET_KEY, STORE_OPTIONS);
          }
        } else if (slot.status === 'ok' && slot.raw === legacy.raw) {
          await SecureStore.deleteItemAsync(SECRET_KEY, STORE_OPTIONS);
        }
      }
    }
    migrated = true;
    return;
  }

  // No registry yet: adopt the legacy wallet, if there is one.
  const legacyPublic = await readLegacyPublic();
  if (legacyPublic.status === 'error') return; // preserve; retry later
  const legacySecret = await readSecretSlot(SECRET_KEY);
  if (legacySecret.status === 'error') return; // corrupt secret: hands off

  let info: WalletPublicInfo;
  if (legacyPublic.status === 'ok') {
    info = legacyPublic.info;
    if (
      legacySecret.status === 'ok' &&
      !secretMatchesAddress(legacySecret.record, info.address)
    ) {
      // The legacy secret belongs to a DIFFERENT wallet than
      // the legacy public record claims. Adopting either one
      // would orphan the other — write nothing.
      return;
    }
  } else if (legacySecret.status === 'ok') {
    // Public record gone but the secret survives: its derived
    // address is proof enough to rebuild the registry entry.
    const address = derivedAddress(legacySecret.record);
    if (!address) return;
    info = { kind: legacySecret.record.kind, address };
  } else {
    migrated = true; // genuinely fresh install
    return;
  }

  if (legacySecret.status === 'ok') {
    const slot = await readSecretSlot(secretKeyFor(info.address));
    if (slot.status === 'error') return;
    if (slot.status === 'ok' && slot.raw !== legacySecret.raw) {
      // A different secret already sits in this wallet's slot.
      // Never overwrite it with the legacy copy.
      if (!secretMatchesAddress(slot.record, info.address)) return;
      // Both derive this address (e.g. phrase vs raw key):
      // keep both, register the wallet, delete nothing.
      await writeList([info]);
      await SecureStore.setItemAsync(ACTIVE_KEY, info.address, STORE_OPTIONS);
      migrated = true;
      return;
    }
    if (slot.status === 'missing') {
      await SecureStore.setItemAsync(
        secretKeyFor(info.address),
        legacySecret.raw,
        STORE_OPTIONS,
      );
      const check = await readSecretSlot(secretKeyFor(info.address));
      if (check.status !== 'ok' || check.raw !== legacySecret.raw) {
        return; // copy unproven — legacy stays authoritative
      }
    }
  }
  await writeList([info]);
  await SecureStore.setItemAsync(ACTIVE_KEY, info.address, STORE_OPTIONS);
  if (legacySecret.status === 'ok') {
    await SecureStore.deleteItemAsync(SECRET_KEY, STORE_OPTIONS);
  }
  migrated = true;
}

async function ensureMigrated(): Promise<void> {
  if (migrated) return;
  if (!migrationInFlight) {
    migrationInFlight = runMigration()
      .catch(() => {
        /* blocked/failed: legacy reads still work; retry next call */
      })
      .finally(() => {
        migrationInFlight = null;
      });
  }
  await migrationInFlight;
}

export async function listWallets(): Promise<WalletPublicInfo[]> {
  await ensureMigrated();
  const listRead = await readList();
  if (listRead.status === 'ok') return listRead.list;
  // Registry missing (migration blocked) or corrupt: surface
  // the legacy wallet so startup still sees an existing
  // wallet instead of onboarding over it. Writes stay refused
  // while the registry is unreadable (see saveWallet).
  const legacy = await readLegacyPublic();
  return legacy.status === 'ok' ? [legacy.info] : [];
}

export async function getActiveWalletInfo(): Promise<WalletPublicInfo | null> {
  const list = await listWallets();
  if (list.length === 0) return null;
  try {
    const active = await SecureStore.getItemAsync(ACTIVE_KEY, STORE_OPTIONS);
    const found = active
      ? list.find((w) => w.address.toLowerCase() === active.toLowerCase())
      : undefined;
    return found ?? list[0];
  } catch {
    return list[0];
  }
}

/** The ACTIVE wallet's public info (kept name from the single-wallet era). */
export async function getWalletPublicInfo(): Promise<WalletPublicInfo | null> {
  return getActiveWalletInfo();
}

export async function setActiveWallet(address: string): Promise<void> {
  await ensureMigrated();
  await SecureStore.setItemAsync(ACTIVE_KEY, address, STORE_OPTIONS);
}

export async function saveWallet(
  kind: WalletKind,
  secret: string,
  info: WalletPublicInfo,
): Promise<void> {
  // The secret must provably belong to the address it is filed
  // under — otherwise every later load would (rightly) refuse
  // it and the wallet would be stranded.
  if (
    info.kind !== kind ||
    !secretMatchesAddress({ kind, secret }, info.address)
  ) {
    throw new Error('wallet-secret-mismatch');
  }
  await ensureMigrated();
  const listRead = await readList();
  if (listRead.status === 'error') {
    // Refuse to overwrite an unreadable registry: writing a
    // fresh one-entry list here would orphan every existing
    // wallet (audit H3). The caller surfaces a failure and
    // the stored wallets survive for recovery.
    throw new Error('wallet-registry-unreadable');
  }
  let list: WalletPublicInfo[];
  if (listRead.status === 'ok') {
    list = listRead.list;
  } else {
    // No registry: only a genuinely fresh install may create
    // one. Legacy records that migration could not adopt are
    // still an existing wallet — do not orphan them.
    const legacyPublic = await readLegacyPublic();
    const legacySecret = await readSecretSlot(SECRET_KEY);
    if (
      legacyPublic.status !== 'missing' ||
      legacySecret.status !== 'missing'
    ) {
      throw new Error('wallet-registry-unreadable');
    }
    list = [];
  }
  const secretRecord: WalletSecret = { kind, secret };
  await SecureStore.setItemAsync(
    secretKeyFor(info.address),
    JSON.stringify(secretRecord),
    STORE_OPTIONS,
  );
  const next = list.filter(
    (w) => w.address.toLowerCase() !== info.address.toLowerCase(),
  );
  next.push(info);
  await writeList(next);
  await SecureStore.setItemAsync(ACTIVE_KEY, info.address, STORE_OPTIONS);
  // Keep the legacy public record pointing at the active wallet so
  // any older code path still sees a consistent address.
  await SecureStore.setItemAsync(
    PUBLIC_KEY,
    JSON.stringify(info),
    STORE_OPTIONS,
  );
}

/**
 * Secret of the given wallet, or of the active one when
 * omitted. The returned secret ALWAYS derives the requested
 * address (audit H2): a per-address record that is corrupt or
 * derives a different address yields null, and the legacy
 * slot is consulted only when the per-address slot is absent
 * AND the legacy secret provably belongs to the requested
 * wallet. The old code returned the legacy secret for ANY
 * requested address, so one wallet's phrase could be shown —
 * or signed with — as another's.
 */
export async function loadWalletSecret(
  address?: string,
): Promise<WalletSecret | null> {
  await ensureMigrated();
  const target = address ?? (await getActiveWalletInfo())?.address ?? null;
  if (!target || !ADDRESS_RE.test(target)) return null;
  const slot = await readSecretSlot(secretKeyFor(target));
  if (slot.status === 'ok') {
    return secretMatchesAddress(slot.record, target) ? slot.record : null;
  }
  if (slot.status === 'error') return null; // no substitution
  const legacy = await readSecretSlot(SECRET_KEY);
  if (legacy.status !== 'ok') return null;
  return secretMatchesAddress(legacy.record, target) ? legacy.record : null;
}

/** Remove one wallet (secret + registry entry); fixes the active pointer. */
export async function deleteWalletByAddress(address: string): Promise<void> {
  await ensureMigrated();
  const listRead = await readList();
  if (listRead.status === 'error') {
    // Cannot enumerate the registry — deleting the secret now
    // could strand the other wallets' entries (audit H3).
    throw new Error('wallet-registry-unreadable');
  }
  if (listRead.status === 'missing') {
    // Legacy-only wallet (migration blocked): remove exactly
    // the records that provably belong to this address.
    const legacyPublic = await readLegacyPublic();
    if (
      legacyPublic.status !== 'ok' ||
      legacyPublic.info.address.toLowerCase() !== address.toLowerCase()
    ) {
      throw new Error('wallet-registry-unreadable');
    }
    await SecureStore.deleteItemAsync(secretKeyFor(address), STORE_OPTIONS);
    const legacy = await readSecretSlot(SECRET_KEY);
    if (legacy.status === 'ok' && secretMatchesAddress(legacy.record, address)) {
      await SecureStore.deleteItemAsync(SECRET_KEY, STORE_OPTIONS);
    }
    await SecureStore.deleteItemAsync(PUBLIC_KEY, STORE_OPTIONS);
    const active = await SecureStore.getItemAsync(
      ACTIVE_KEY,
      STORE_OPTIONS,
    ).catch(() => null);
    if (active && active.toLowerCase() === address.toLowerCase()) {
      await SecureStore.deleteItemAsync(ACTIVE_KEY, STORE_OPTIONS);
    }
    return;
  }
  const list = listRead.list.filter(
    (w) => w.address.toLowerCase() !== address.toLowerCase(),
  );
  await SecureStore.deleteItemAsync(secretKeyFor(address), STORE_OPTIONS);
  // A legacy copy of THIS wallet's secret must not survive the
  // deletion (it would resurrect the wallet on next launch);
  // a legacy secret for a different wallet is not ours to erase.
  const legacy = await readSecretSlot(SECRET_KEY);
  if (legacy.status === 'ok' && secretMatchesAddress(legacy.record, address)) {
    await SecureStore.deleteItemAsync(SECRET_KEY, STORE_OPTIONS);
  }
  await writeList(list);
  if (list.length > 0) {
    const active = await SecureStore.getItemAsync(
      ACTIVE_KEY,
      STORE_OPTIONS,
    ).catch(() => null);
    const keep =
      list.find(
        (w) => active && w.address.toLowerCase() === active.toLowerCase(),
      ) ?? list[0];
    await SecureStore.setItemAsync(ACTIVE_KEY, keep.address, STORE_OPTIONS);
    await SecureStore.setItemAsync(
      PUBLIC_KEY,
      JSON.stringify(keep),
      STORE_OPTIONS,
    );
  } else {
    await SecureStore.deleteItemAsync(ACTIVE_KEY, STORE_OPTIONS);
    await SecureStore.deleteItemAsync(PUBLIC_KEY, STORE_OPTIONS);
  }
}

/** Remove ALL wallets and the app unlock setup (the Settings danger zone). */
export async function deleteWallet(): Promise<void> {
  await ensureMigrated();
  const listRead = await readList();
  if (listRead.status === 'error') {
    // The per-address secrets cannot be enumerated, so a
    // "delete everything" now would erase the registry and
    // verifier while leaving secrets orphaned in the store —
    // the opposite of what the user asked for (audit H3).
    throw new Error('wallet-registry-unreadable');
  }
  const addresses = new Set<string>();
  if (listRead.status === 'ok') {
    for (const w of listRead.list) addresses.add(w.address.toLowerCase());
  }
  const legacyPublic = await readLegacyPublic();
  if (legacyPublic.status === 'ok') {
    addresses.add(legacyPublic.info.address.toLowerCase());
  }
  const legacy = await readSecretSlot(SECRET_KEY);
  if (legacy.status === 'ok') {
    const derived = derivedAddress(legacy.record);
    if (derived) addresses.add(derived.toLowerCase());
  }
  for (const addr of addresses) {
    await SecureStore.deleteItemAsync(secretKeyFor(addr), STORE_OPTIONS);
  }
  await SecureStore.deleteItemAsync(SECRET_KEY, STORE_OPTIONS);
  await SecureStore.deleteItemAsync(PUBLIC_KEY, STORE_OPTIONS);
  await SecureStore.deleteItemAsync(LIST_KEY, STORE_OPTIONS);
  await SecureStore.deleteItemAsync(ACTIVE_KEY, STORE_OPTIONS);
  await SecureStore.deleteItemAsync(UNLOCK_METHOD_KEY, STORE_OPTIONS);
  await SecureStore.deleteItemAsync(PW_VERIFIER_KEY, STORE_OPTIONS);
  await SecureStore.deleteItemAsync(PW_THROTTLE_KEY, STORE_OPTIONS);
  // The registry is gone on purpose; a later save starts
  // fresh without re-running migration over the empty store.
  migrated = true;
}
