import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar, S } from '../components/ui';
import { ACCENT } from '../config';
import { useApp } from '../context/AppContext';
import { tr } from '../i18n';
import { fmtExactDec, parseAmount } from '../lib/cawCore';
import {
  directoryEntries,
  directoryStatus,
  ensureDirectory,
  type NameEntry,
} from '../lib/nameDirectory';
import {
  buyName,
  cancelListing,
  fetchFreshListing,
  fetchListings,
  fetchNameDetails,
  filterNames,
  listName,
  updateListingPrice,
  marketConfigured,
  type MarketListing,
  type NameDetail,
  type NameScope,
  type NameSort,
} from '../lib/nameMarket';
import { backArrow } from '../lib/rtl';

const PAGE = 80;
const shortAddr = (a: string) =>
  a.length > 12 ? a.slice(0, 6) + '…' + a.slice(-4) : a;
/** Listing-price DISPLAY is integer-part only (user rule).
 *  The raw price itself stays exact everywhere it matters:
 *  input parsing, expectedPrice, allowance and the buy tx
 *  all carry the full fractional amount. Deposited balances
 *  still display exact decimals. */
const fmtSignedExact = (wei: bigint): string =>
  wei < 0n ? '-' + fmtExactDec(-wei, 18) : fmtExactDec(wei, 18);
const fmtPriceInt = (wei: bigint): string =>
  fmtExactDec(wei - (wei % 10n ** 18n), 18) +
  (wei % 10n ** 18n !== 0n ? '+' : '');

export function EthQl1DevModal({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[S.screen, { paddingTop: insets.top }]}>
        <View style={styles.head}>
          <Pressable onPress={onClose} hitSlop={8}>
            <Text style={styles.back}>
              {backArrow()} {tr('common.back')}
            </Text>
          </Pressable>
          <Text style={styles.title}>{tr('bridge.devTitle')}</Text>
          <View style={{ width: 64 }} />
        </View>
        <View style={styles.notice}>
          <Text style={styles.noticeTitle}>{tr('drawer.ethQl1')}</Text>
          <Text style={S.body}>{tr('bridge.devBody')}</Text>
        </View>
      </View>
    </Modal>
  );
}

export function NameMarketModal({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  if (!visible) return null;
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[S.screen, { paddingTop: insets.top }]}>
        <NameMarketScreen onClose={onClose} />
      </View>
    </Modal>
  );
}

function Chip({
  label,
  on,
  onPress,
}: {
  label: string;
  on: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.chip, on && styles.chipOn]}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
    >
      <Text style={[styles.chipText, on && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

export default function NameMarketScreen({
  onClose,
}: {
  onClose: () => void;
}) {
  const app = useApp();
  const [entries, setEntries] = useState<NameEntry[]>(() =>
    directoryEntries(),
  );
  const [progress, setProgress] = useState(directoryStatus());
  const [loadFailed, setLoadFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [length, setLength] = useState(0);
  const [scope, setScope] = useState<NameScope>('all');
  const [sort, setSort] = useState<NameSort>('default');
  const [visibleCount, setVisibleCount] = useState(PAGE);
  const [listings, setListings] = useState<Map<string, MarketListing>>(
    new Map(),
  );
  const [details, setDetails] = useState<Map<string, NameDetail>>(new Map());
  const [status, setStatus] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [listTarget, setListTarget] = useState<NameEntry | null>(null);
  const [priceText, setPriceText] = useState('');
  const [listMode, setListMode] = useState<'list' | 'update' | 'revive'>(
    'list',
  );
  const [sheetDeposited, setSheetDeposited] = useState<bigint | null>(
    null,
  );
  const detailsWanted = useRef<Set<string>>(new Set());
  // Synchronous single-transaction guard: busyId state alone
  // updates too late to stop a fast second tap on another row.
  const txInFlight = useRef(false);

  const myIds = useMemo(
    () => new Set(app.myTokens.map((t) => t.id.toString())),
    [app.myTokens],
  );

  /** Reload listings; resolves false when the read failed
   *  (last known listings stay on screen). Callers that just
   *  sent a transaction use this to tell "sent, but the list
   *  is stale" apart from a plain success. */
  const reloadListings = useCallback(async (): Promise<boolean> => {
    try {
      setListings(await fetchListings());
      return true;
    } catch {
      /* keep the last known listings; actions re-read fresh */
      return false;
    }
  }, []);

  useEffect(() => {
    let live = true;
    ensureDirectory((p) => {
      if (!live) return;
      setProgress({ ...p, ready: p.done > 0 });
      setEntries(directoryEntries());
    })
      .then(() => {
        if (live) setEntries(directoryEntries());
      })
      .catch(() => {
        if (live && directoryStatus().done === 0) setLoadFailed(true);
      });
    reloadListings();
    return () => {
      live = false;
    };
  }, [reloadListings]);

  useEffect(() => {
    setVisibleCount(PAGE);
  }, [query, length, scope, sort]);

  const filtered = useMemo(
    () => filterNames(entries, listings, myIds, { query, length, scope, sort }),
    [entries, listings, myIds, query, length, scope, sort],
  );
  const shown = filtered.slice(0, visibleCount);

  // Owner/deposit details only for shown rows, batched.
  useEffect(() => {
    const missing = shown
      .map((e) => e.id)
      .filter(
        (id) =>
          !details.has(id.toString()) &&
          !detailsWanted.current.has(id.toString()),
      );
    if (missing.length === 0) return;
    missing.forEach((id) => detailsWanted.current.add(id.toString()));
    let live = true;
    fetchNameDetails(missing)
      .then((got) => {
        if (!live) return;
        // Unknown owner/deposit (failed or malformed read) is
        // not a final answer: allow a later retry instead of
        // pinning the row to "unknown" for the whole session.
        got.forEach((v, k) => {
          if (v.owner === null || v.deposited === null) {
            detailsWanted.current.delete(k);
          }
        });
        setDetails((prev) => {
          const next = new Map(prev);
          got.forEach((v, k) => next.set(k, v));
          return next;
        });
      })
      .catch(() => {
        missing.forEach((id) => detailsWanted.current.delete(id.toString()));
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown.map((e) => e.id.toString()).join(',')]);

  const runTx = async (
    entry: NameEntry,
    fn: (kind: 'mnemonic' | 'privateKey', secret: string) => Promise<string>,
    doneNote?: string,
  ) => {
    // One marketplace transaction at a time, across all rows
    // (the library mutex enforces the same rule; this guard
    // gives the user a message instead of a silent reject).
    if (txInFlight.current) {
      setStatus(tr('market.busy'));
      return;
    }
    txInFlight.current = true;
    setBusyId(entry.id.toString());
    setStatus(tr('market.working'));
    try {
      const ok = await app.requireAuth();
      if (!ok) {
        setStatus(null);
        return;
      }
      const sec = app.getSecret();
      if (!sec) throw new Error('no secret');
      await fn(sec.kind, sec.secret);
      // The transaction CONFIRMED. Refreshing the screen is a
      // separate step: its failure must never re-label a
      // success as a failure (the old code threw refresh
      // errors into the same catch as send errors).
      detailsWanted.current.delete(entry.id.toString());
      setDetails((prev) => {
        const next = new Map(prev);
        next.delete(entry.id.toString());
        return next;
      });
      let refreshed = await reloadListings();
      try {
        // Refresh owned names + selected (acting) name after
        // buy/sell: a sold acting name falls back to another
        // owned name; a purchased name does NOT auto-become
        // active when a saved acting name still exists.
        await app.refreshMyTokens();
        await app.refreshBalances();
      } catch {
        refreshed = false;
      }
      setStatus(
        refreshed
          ? (doneNote ?? tr('market.done'))
          : tr('market.doneRefreshFail'),
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      const name = e instanceof Error ? e.name : '';
      const code = (e as { code?: string } | null)?.code ?? '';
      setStatus(
        // Broadcast but unconfirmed: it may have succeeded.
        // Never the plain failure text, never "try again". A
        // provider timeout/network error mid-send is the same
        // shape — the request may have landed — unlike our
        // own 'rpc-timeout' from pre-send reads, where nothing
        // was sent yet.
        msg === 'tx-unconfirmed' ||
          name === 'TxUnconfirmedError' ||
          code === 'TIMEOUT' ||
          code === 'NETWORK_ERROR'
          ? tr('hs.unconfirmed')
          : msg === 'market-busy'
            ? tr('market.busy')
            : msg === 'rpc-unreadable' ||
                msg === 'invalid-rpc-response' ||
                msg === 'rpc-timeout'
              ? tr('market.unreadable')
              : msg === 'listing-changed' ||
                  msg === 'already-listed' ||
                  msg === 'not-owner' ||
                  msg === 'not-seller' ||
                  msg === 'own-listing'
                ? tr('market.changed')
                : msg === 'insufficient-qcaw'
                  ? tr('market.insufficient')
                  : msg === 'bad-price'
                    ? tr('market.badPrice')
                    : tr('market.failed'),
      );
      reloadListings();
    } finally {
      txInFlight.current = false;
      setBusyId(null);
    }
  };

  const confirmBuy = async (entry: NameEntry, listing: MarketListing) => {
    // Fresh price/expiry/deposited for the confirmation itself.
    let freshPrice = listing.price;
    let deposited: bigint | null = null;
    let expiresAt = listing.expiresAt;
    try {
      const fresh = await fetchFreshListing(entry.id);
      if (!fresh.listing || !fresh.valid) {
        setStatus(tr('market.changed'));
        reloadListings();
        return;
      }
      if (fresh.deposited === null) {
        // Unknown deposit is NOT a 0 deposit: without it the
        // confirmation cannot state the effective price and
        // the buy would carry minDeposit 0, dropping the
        // on-chain protection. Refuse before any send.
        setStatus(tr('market.unreadable'));
        reloadListings();
        return;
      }
      freshPrice = fresh.listing.price;
      deposited = fresh.deposited;
      expiresAt = fresh.listing.expiresAt;
    } catch {
      setStatus(tr('market.failed'));
      return;
    }
    Alert.alert(
      tr('market.buyTitle', { name: entry.name }),
      tr('market.buyBody', { amount: fmtExactDec(freshPrice, 18) }) +
        '\n\n' +
        tr('market.depositedAmount', {
          amount:
            deposited === null ? '?' : fmtExactDec(deposited, 18),
        }) +
        (deposited !== null
          ? '\n' +
            tr('market.effective', {
              amount: fmtSignedExact(freshPrice - deposited),
            })
          : '') +
        '\n' +
        tr('market.expires', {
          date: new Date(Number(expiresAt) * 1000).toLocaleString(),
        }) +
        '\n\n' +
        tr('market.adminWarn'),
      [
        { text: tr('common.close'), style: 'cancel' },
        {
          text: tr('market.buy'),
          onPress: () => {
            if (deposited === null) {
              setStatus(tr('market.unreadable'));
              return;
            }
            const minDeposit = deposited;
            runTx(
              entry,
              (kind, secret) =>
                buyName(kind, secret, entry.id, freshPrice, minDeposit),
              tr('market.boughtNote'),
            );
          },
        },
      ],
    );
  };

  const openPriceSheet = async (
    entry: NameEntry,
    mode: 'list' | 'update' | 'revive',
    currentPrice?: bigint,
  ) => {
    setListMode(mode);
    setListTarget(entry);
    setPriceText(
      currentPrice !== undefined
        ? fmtExactDec(currentPrice, 18).replace(/,/g, '')
        : '',
    );
    setSheetDeposited(null);
    try {
      const fresh = await fetchFreshListing(entry.id);
      setSheetDeposited(fresh.deposited);
    } catch {
      /* sheet still shows the generic deposit warning */
    }
  };

  const confirmCancel = (entry: NameEntry, thirdParty = false) => {
    Alert.alert(
      tr(
        thirdParty ? 'market.cancelStaleTitle' : 'market.cancelTitle',
        { name: entry.name },
      ),
      thirdParty ? tr('market.cancelStaleBody') : '',
      [
        { text: tr('common.close'), style: 'cancel' },
        {
          text: tr(thirdParty ? 'market.cancelStale' : 'market.cancel'),
          style: 'destructive',
          onPress: () =>
            runTx(entry, (kind, secret) =>
              cancelListing(kind, secret, entry.id),
            ),
        },
      ],
    );
  };

  const submitList = () => {
    if (!listTarget) return;
    const price = parseAmount(priceText);
    if (price === null || price <= 0n) {
      setStatus(tr('market.badPrice'));
      return;
    }
    const entry = listTarget;
    setListTarget(null);
    setPriceText('');
    runTx(entry, (kind, secret) =>
      // 'revive' is updatePrice on my stale listing (the
      // library re-approves first when approval is gone).
      listMode === 'list'
        ? listName(kind, secret, entry.id, price)
        : updateListingPrice(kind, secret, entry.id, price),
    );
  };

  const loading = progress.total > progress.done;
  const configured = marketConfigured();

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.head}>
        <Pressable onPress={onClose} hitSlop={8}>
          <Text style={styles.back}>
            {backArrow()} {tr('common.back')}
          </Text>
        </Pressable>
        <Text style={styles.title} numberOfLines={1}>
          {tr('market.title')}
        </Text>
        <Pressable
          onPress={async () => {
            setEntries(directoryEntries());
            detailsWanted.current.clear();
            setDetails(new Map());
            if (!(await reloadListings())) {
              setStatus(tr('market.unreadable'));
            }
          }}
          hitSlop={8}
        >
          <Text style={styles.back}>{tr('market.refresh')}</Text>
        </Pressable>
      </View>

      <View style={styles.controls}>
        {!configured ? (
          <Text style={styles.pending}>{tr('market.pending')}</Text>
        ) : null}
        <Text style={S.small}>{tr('market.feeFree')}</Text>
        <TextInput
          style={styles.search}
          value={query}
          onChangeText={setQuery}
          placeholder={tr('market.searchPh')}
          placeholderTextColor="#536471"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          returnKeyType="search"
        />
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={styles.chipRow}>
            <Chip
              label={tr('market.allLengths')}
              on={length === 0}
              onPress={() => setLength(0)}
            />
            {[1, 2, 3, 4, 5, 6, 7].map((n) => (
              <Chip
                key={n}
                label={tr('market.len', { n: String(n) })}
                on={length === n}
                onPress={() => setLength(n)}
              />
            ))}
            <Chip
              label={tr('market.len8')}
              on={length === 8}
              onPress={() => setLength(8)}
            />
          </View>
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={styles.chipRow}>
            <Chip
              label={tr('market.scopeAll')}
              on={scope === 'all'}
              onPress={() => setScope('all')}
            />
            <Chip
              label={tr('market.scopeListed')}
              on={scope === 'listed'}
              onPress={() => setScope('listed')}
            />
            <Chip
              label={tr('market.scopeMine')}
              on={scope === 'mine'}
              onPress={() => setScope('mine')}
            />
            <View style={styles.sep} />
            {(
              [
                ['default', 'market.sortDefault'],
                ['alpha', 'market.sortAlpha'],
                ['length', 'market.sortLength'],
                ['newest', 'market.sortNewest'],
                ['priceAsc', 'market.sortPriceAsc'],
                ['priceDesc', 'market.sortPriceDesc'],
              ] as [NameSort, Parameters<typeof tr>[0]][]
            ).map(([key, label]) => (
              <Chip
                key={key}
                label={tr(label)}
                on={sort === key}
                onPress={() => setSort(key)}
              />
            ))}
          </View>
        </ScrollView>
        <Text style={S.tiny}>
          {tr('market.count', { n: String(filtered.length) })}
          {loading
            ? ' · ' +
              tr('market.loadingNames', {
                done: String(progress.done),
                total: String(progress.total),
              })
            : ''}
        </Text>
        {status ? <Text style={styles.status}>{status}</Text> : null}
      </View>

      {loadFailed ? (
        <View style={styles.center}>
          <Text style={S.err}>{tr('market.loadFail')}</Text>
        </View>
      ) : (
        <FlatList
          data={shown}
          keyExtractor={(e) => e.id.toString()}
          keyboardShouldPersistTaps="handled"
          windowSize={7}
          maxToRenderPerBatch={16}
          initialNumToRender={20}
          onEndReachedThreshold={0.4}
          onEndReached={() =>
            setVisibleCount((c) => Math.min(c + PAGE, filtered.length))
          }
          ListEmptyComponent={
            loading ? (
              <View style={styles.center}>
                <ActivityIndicator color={ACCENT} />
              </View>
            ) : (
              <View style={styles.center}>
                <Text style={S.small}>{tr('market.empty')}</Text>
              </View>
            )
          }
          renderItem={({ item }) => {
            const listing = listings.get(item.id.toString());
            const detail = details.get(item.id.toString());
            const mine = myIds.has(item.id.toString());
            const busy = busyId === item.id.toString();
            return (
              <View style={styles.row}>
                <Pressable
                  style={styles.rowMain}
                  onPress={() => {
                    onClose();
                    app.openProfile(item.name);
                  }}
                >
                  <Avatar nameId={item.id} size={44} />
                  <View style={{ marginStart: 10, flex: 1 }}>
                    <Text style={styles.name} numberOfLines={1}>
                      @{item.name}
                    </Text>
                    <Text style={S.tiny} numberOfLines={2}>
                      #{item.id.toString()} ·{' '}
                      {tr('market.len', { n: String(item.name.length) })}
                      {detail?.owner
                        ? ' · ' +
                          tr('market.owner', {
                            addr: shortAddr(detail.owner),
                          })
                        : ''}
                      {detail?.deposited !== null &&
                      detail?.deposited !== undefined
                        ? '\n' +
                          tr('market.deposited', {
                            amount: fmtExactDec(detail.deposited, 18),
                          })
                        : ''}
                    </Text>
                    {listing ? (
                      <Text style={styles.price}>
                        {tr('market.price', {
                          amount: fmtPriceInt(listing.price),
                        })}
                        {detail?.deposited !== null &&
                        detail?.deposited !== undefined ? (
                          <>
                            {'\n'}
                            <Text style={S.tiny}>
                              {tr('market.effective', {
                                amount: fmtSignedExact(
                                  listing.price - detail.deposited,
                                ),
                              })}
                            </Text>
                          </>
                        ) : null}
                        {'\n'}
                        <Text style={S.tiny}>
                          {listing.valid === false
                            ? tr('market.stale')
                            : tr('market.expires', {
                                date: new Date(
                                  Number(listing.expiresAt) * 1000,
                                ).toLocaleString(),
                              })}
                        </Text>
                      </Text>
                    ) : null}
                  </View>
                </Pressable>
                {configured && !busy && busyId === null ? (
                  (() => {
                    const me = (app.address ?? '').toLowerCase();
                    const iAmSeller =
                      !!listing &&
                      listing.seller.toLowerCase() === me &&
                      me !== '';
                    const valid = !!listing && listing.valid !== false;
                    if (listing && valid && mine) {
                      return (
                        <View style={{ marginStart: 10, gap: 6 }}>
                          <Pressable
                            style={styles.actionBtn}
                            onPress={() =>
                              openPriceSheet(item, 'update', listing.price)
                            }
                          >
                            <Text style={styles.actionText}>
                              {tr('market.updatePrice')}
                            </Text>
                          </Pressable>
                          <Pressable
                            style={styles.actionBtn}
                            onPress={() => confirmCancel(item)}
                          >
                            <Text style={styles.actionText}>
                              {tr('market.cancel')}
                            </Text>
                          </Pressable>
                        </View>
                      );
                    }
                    if (listing && mine && iAmSeller && !valid) {
                      // My stale listing on a name I still own:
                      // revive it (re-approval + updatePrice,
                      // fresh 30-day expiry) or cancel it.
                      return (
                        <View style={{ marginStart: 10, gap: 6 }}>
                          <Pressable
                            style={styles.actionBtn}
                            onPress={() =>
                              openPriceSheet(item, 'revive', listing.price)
                            }
                          >
                            <Text style={styles.actionText}>
                              {tr('market.revive')}
                            </Text>
                          </Pressable>
                          <Pressable
                            style={styles.actionBtn}
                            onPress={() => confirmCancel(item)}
                          >
                            <Text style={styles.actionText}>
                              {tr('market.cancel')}
                            </Text>
                          </Pressable>
                        </View>
                      );
                    }
                    if (listing && (iAmSeller || (mine && !valid))) {
                      // Original seller who transferred away, or
                      // current owner facing a stale listing:
                      // cancel, never buy.
                      return (
                        <Pressable
                          style={styles.actionBtn}
                          onPress={() => confirmCancel(item)}
                        >
                          <Text style={styles.actionText}>
                            {tr('market.cancel')}
                          </Text>
                        </Pressable>
                      );
                    }
                    if (listing && valid && !mine) {
                      return (
                        <Pressable
                          style={[styles.actionBtn, styles.buyBtn]}
                          onPress={() => confirmBuy(item, listing)}
                        >
                          <Text
                            style={[styles.actionText, styles.buyText]}
                          >
                            {tr('market.buy')}
                          </Text>
                        </Pressable>
                      );
                    }
                    if (listing && !valid && !mine && !iAmSeller) {
                      // Third party facing a stale listing:
                      // cancelStale is permissionless. The
                      // library re-reads fresh and refuses
                      // unless staleness is provable, so this
                      // can never clear a live listing.
                      return (
                        <Pressable
                          style={styles.actionBtn}
                          onPress={() => confirmCancel(item, true)}
                        >
                          <Text style={styles.actionText}>
                            {tr('market.cancelStale')}
                          </Text>
                        </Pressable>
                      );
                    }
                    if (!listing && mine) {
                      return (
                        <Pressable
                          style={styles.actionBtn}
                          onPress={() => openPriceSheet(item, 'list')}
                        >
                          <Text style={styles.actionText}>
                            {tr('market.list')}
                          </Text>
                        </Pressable>
                      );
                    }
                    return null;
                  })()
                ) : busy ? (
                  <ActivityIndicator color={ACCENT} size="small" />
                ) : null}
              </View>
            );
          }}
        />
      )}

      <Modal
        visible={listTarget !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setListTarget(null)}
      >
        <View style={styles.sheetWrap}>
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>
              {listTarget
                ? tr(
                    listMode === 'update'
                      ? 'market.updateTitle'
                      : listMode === 'revive'
                        ? 'market.reviveTitle'
                        : 'market.listTitle',
                    { name: listTarget.name },
                  )
                : ''}
            </Text>
            <Text style={S.small}>{tr('market.priceLabel')}</Text>
            <TextInput
              style={styles.priceInput}
              value={priceText}
              onChangeText={setPriceText}
              keyboardType="decimal-pad"
              placeholder="0"
              placeholderTextColor="#536471"
              autoFocus
            />
            <Text style={styles.warn}>{tr('market.depositWarn')}</Text>
            {sheetDeposited !== null ? (
              <Text style={S.small}>
                {tr('market.depositedAmount', {
                  amount: fmtExactDec(sheetDeposited, 18),
                })}
              </Text>
            ) : null}
            <Text style={styles.warn}>
              {tr('market.depositListedWarn')}
            </Text>
            <Text style={S.small}>{tr('market.adminWarn')}</Text>
            {sheetDeposited !== null &&
            parseAmount(priceText) !== null &&
            (parseAmount(priceText) as bigint) < sheetDeposited ? (
              <Text style={styles.warn}>
                {tr('market.priceBelowDeposit')}
              </Text>
            ) : null}
            <Pressable style={S.bigBtn} onPress={submitList}>
              <Text style={S.bigBtnText}>
                {tr(
                  listMode === 'update'
                    ? 'market.updatePrice'
                    : listMode === 'revive'
                      ? 'market.revive'
                      : 'market.list',
                )}
              </Text>
            </Pressable>
            <Pressable
              style={[S.ghostBtn, { marginTop: 10 }]}
              onPress={() => setListTarget(null)}
            >
              <Text style={S.ghostBtnText}>{tr('common.close')}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#eff3f4',
  },
  back: { fontSize: 15, color: ACCENT, fontWeight: '600' },
  title: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '800', color: '#0f1419' },
  controls: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 8,
    gap: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#eff3f4',
  },
  pending: {
    fontSize: 13,
    lineHeight: 18,
    color: '#7a4a00',
    backgroundColor: '#fff4d6',
    borderRadius: 10,
    padding: 10,
    overflow: 'hidden',
  },
  search: {
    backgroundColor: '#eff3f4',
    borderRadius: 999,
    paddingHorizontal: 14,
    minHeight: 42,
    fontSize: 15,
    color: '#0f1419',
  },
  chipRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingEnd: 8 },
  chip: {
    borderWidth: 1,
    borderColor: '#cfd9de',
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
    backgroundColor: '#fff',
  },
  chipOn: { backgroundColor: '#0f1419', borderColor: '#0f1419' },
  chipText: { fontSize: 13, fontWeight: '600', color: '#0f1419' },
  chipTextOn: { color: '#fff' },
  sep: { width: 1, height: 20, backgroundColor: '#cfd9de', marginHorizontal: 4 },
  status: { fontSize: 13, color: '#536471' },
  center: { padding: 32, alignItems: 'center' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#eff3f4',
    backgroundColor: '#fff',
  },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  name: { fontSize: 15, fontWeight: '700', color: '#0f1419' },
  price: { fontSize: 14, fontWeight: '800', color: ACCENT, marginTop: 2 },
  actionBtn: {
    borderWidth: 1,
    borderColor: '#cfd9de',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
    marginStart: 10,
  },
  buyBtn: { backgroundColor: ACCENT, borderColor: ACCENT },
  actionText: { fontSize: 13, fontWeight: '700', color: '#0f1419' },
  buyText: { color: '#fff' },
  notice: { margin: 16, padding: 16, borderRadius: 14, backgroundColor: '#fff4d6', gap: 8 },
  noticeTitle: { fontSize: 17, fontWeight: '800', color: '#0f1419' },
  sheetWrap: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#fff',
    borderTopStartRadius: 18,
    borderTopEndRadius: 18,
    padding: 20,
    gap: 10,
  },
  sheetTitle: { fontSize: 18, fontWeight: '800', color: '#0f1419' },
  priceInput: {
    borderWidth: 1,
    borderColor: '#cfd9de',
    borderRadius: 12,
    paddingHorizontal: 14,
    minHeight: 48,
    fontSize: 17,
    color: '#0f1419',
  },
  warn: { fontSize: 13, lineHeight: 18, color: '#b3261e' },
});
