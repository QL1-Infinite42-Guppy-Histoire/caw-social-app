import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { S } from '../components/ui';
import { ACCENT } from '../config';
import { useApp } from '../context/AppContext';
import { tr } from '../i18n';
import { backArrow } from '../lib/rtl';
import {
  BRIDGE_CHAINS,
  BRIDGE_TOKENS,
  BRIDGE_VAULT,
  fetchBridgeBalance,
  fetchBridgeQuote,
  fetchBridgeTokenCfg,
  formatBridgeAmount,
  otherSide,
  parseBridgeAmount,
  shortAddr,
  type BridgeQuote,
  type BridgeSide,
  type BridgeToken,
  type BridgeTokenCfg,
} from '../lib/ethQl1Bridge';

/**
 * ETH⇄QL1 bridge screen (Uniswap-style card), opened from
 * the drawer's 「ETH⇔QL1（開発段階）」 row — the same entry
 * name and position as the web CAW drawer.
 *
 * State of activation: the bridge contracts are deployed
 * (2026-12-03) and running container-only; whether sending
 * opens to the public is still the user's undecided call.
 * So this screen is READ-ONLY for now: direction switch,
 * token picker, amount input, and the live figures (wallet
 * balance, destination reserve, IGP relay-fee quote, token
 * minimum) all work, but the send button is disabled with
 * the honest 「準備中」 label and no transaction code exists
 * behind it (lib/ethQl1Bridge has no tx building at all).
 *
 * Honesty rules carried from the bridge design: it is a
 * signer-type (署名者型) bridge and says so on screen —
 * never 「分散型」; the recipient is fixed to the connected
 * wallet and cannot be edited; amounts are 1:1 same-token.
 */

export function BridgeModal({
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
        <BridgeScreen onClose={onClose} />
      </View>
    </Modal>
  );
}

export default function BridgeScreen({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const insets = useSafeAreaInsets();
  const address = app.address ?? '';

  const [src, setSrc] = useState<BridgeSide>('eth');
  const [token, setToken] = useState<BridgeToken>(BRIDGE_TOKENS[0]);
  const [amountText, setAmountText] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);

  const dst = otherSide(src);
  const srcChain = BRIDGE_CHAINS[src];
  const dstChain = BRIDGE_CHAINS[dst];

  const [quote, setQuote] = useState<BridgeQuote | null>(null);
  const [quoteFailed, setQuoteFailed] = useState(false);
  const [balance, setBalance] = useState<bigint | null>(null);
  const [reserve, setReserve] = useState<bigint | null>(null);
  const [cfg, setCfg] = useState<BridgeTokenCfg | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setQuote(null);
    setQuoteFailed(false);
    setBalance(null);
    setReserve(null);
    setCfg(null);
    const [q, bal, res, c] = await Promise.allSettled([
      fetchBridgeQuote(src),
      address
        ? fetchBridgeBalance(src, token, address)
        : Promise.resolve(null),
      fetchBridgeBalance(dst, token, BRIDGE_VAULT),
      fetchBridgeTokenCfg(src, token),
    ]);
    if (q.status === 'fulfilled') setQuote(q.value);
    else setQuoteFailed(true);
    if (bal.status === 'fulfilled') setBalance(bal.value);
    if (res.status === 'fulfilled') setReserve(res.value);
    if (c.status === 'fulfilled') setCfg(c.value);
    setLoading(false);
  }, [src, dst, token, address]);

  useEffect(() => {
    load();
  }, [load]);

  const amount = useMemo(
    () => parseBridgeAmount(amountText, token.decimals),
    [amountText, token.decimals],
  );
  const receiveText = amount
    ? formatBridgeAmount(amount, token.decimals)
    : '0';

  const flip = () => setSrc((s) => otherSide(s));

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.head}>
        <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button">
          <Text style={styles.back}>
            {backArrow()} {tr('common.back')}
          </Text>
        </Pressable>
        <Text style={styles.title}>{tr('bridge.devTitle')}</Text>
        <View style={{ width: 64 }} />
      </View>

      <ScrollView
        style={S.screen}
        contentContainerStyle={[
          styles.pad,
          { paddingBottom: 32 + insets.bottom },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        {/* Uniswap-style swap card */}
        <View style={styles.card}>
          {/* From panel */}
          <View style={styles.panel}>
            <View style={styles.panelHead}>
              <Text style={styles.panelLabel}>
                {tr('bridge.from')} · {srcChain.label}
              </Text>
              {balance !== null ? (
                <Text style={styles.panelSub}>
                  {tr('bridge.balance', {
                    amount: formatBridgeAmount(balance, token.decimals),
                    sym: token[src].sym,
                  })}
                </Text>
              ) : null}
            </View>
            <View style={styles.amountRow}>
              <TextInput
                style={styles.amountInput}
                value={amountText}
                onChangeText={setAmountText}
                placeholder="0"
                placeholderTextColor="#9aa5ad"
                keyboardType="decimal-pad"
                accessibilityLabel={tr('bridge.from')}
              />
              <Pressable
                style={styles.tokenPill}
                onPress={() => setPickerOpen(true)}
                accessibilityRole="button"
                accessibilityLabel={tr('bridge.selectToken')}
              >
                <Text style={styles.tokenPillText}>{token[src].sym}</Text>
                <Text style={styles.tokenPillChevron}>▾</Text>
              </Pressable>
            </View>
          </View>

          {/* Direction switch, overlapping both panels */}
          <View style={styles.flipWrap}>
            <Pressable
              style={styles.flipBtn}
              onPress={flip}
              accessibilityRole="button"
              accessibilityLabel={`${srcChain.label} → ${dstChain.label}`}
            >
              <Text style={styles.flipText}>⇅</Text>
            </Pressable>
          </View>

          {/* To panel */}
          <View style={styles.panel}>
            <View style={styles.panelHead}>
              <Text style={styles.panelLabel}>
                {tr('bridge.to')} · {dstChain.label}
              </Text>
              {reserve !== null ? (
                <Text style={styles.panelSub}>
                  {tr('bridge.reserve', {
                    chain: dstChain.label,
                    amount: formatBridgeAmount(reserve, token.decimals),
                    sym: token[dst].sym,
                  })}
                </Text>
              ) : null}
            </View>
            <View style={styles.amountRow}>
              <Text
                style={[
                  styles.receiveText,
                  !amount && styles.receiveTextDim,
                ]}
                numberOfLines={1}
              >
                {receiveText}
              </Text>
              <View style={[styles.tokenPill, styles.tokenPillStatic]}>
                <Text style={styles.tokenPillText}>{token[dst].sym}</Text>
              </View>
            </View>
            <Text style={styles.panelSub}>{tr('bridge.youReceive')}</Text>
          </View>

          {/* Send — disabled until the user opens sending. */}
          <Pressable
            style={[styles.sendBtn, styles.sendBtnDisabled]}
            disabled
            accessibilityRole="button"
            accessibilityState={{ disabled: true }}
          >
            <Text style={styles.sendBtnText}>{tr('bridge.preparing')}</Text>
          </Pressable>
        </View>

        {/* Live figures */}
        <View style={styles.details}>
          <Text style={styles.detailLine}>
            {tr('bridge.rate', { from: token[src].sym, to: token[dst].sym })}
          </Text>
          {loading ? (
            <View style={[S.row, { marginTop: 6, gap: 8 }]}>
              <ActivityIndicator size="small" color={ACCENT} />
              <Text style={S.small}>{tr('hs.checking')}</Text>
            </View>
          ) : quote ? (
            <Text style={styles.detailLine}>
              {tr('bridge.fee', {
                amount: formatBridgeAmount(quote.feeWei, 18),
                sym: srcChain.nativeSymbol,
              })}
            </Text>
          ) : quoteFailed ? (
            <Text style={[styles.detailLine, { color: '#c62828' }]}>
              {tr('bridge.feeFail')}
            </Text>
          ) : null}
          {cfg && cfg.minPerTx > 0n ? (
            <Text style={styles.detailLine}>
              {tr('bridge.minAmt', {
                amount: formatBridgeAmount(cfg.minPerTx, token.decimals),
                sym: token[src].sym,
              })}
            </Text>
          ) : null}
          {address ? (
            <Text style={styles.detailLine}>
              {tr('bridge.recipient', { addr: shortAddr(address) })}
            </Text>
          ) : null}
        </View>

        {/* Honest framing: signer-type, still in development. */}
        <View style={styles.notice}>
          <Text style={S.body}>{tr('bridge.signerNote')}</Text>
          <Text style={[S.body, { marginTop: 8 }]}>
            {tr('bridge.devBody')}
          </Text>
        </View>
      </ScrollView>

      {/* Token picker */}
      <Modal
        visible={pickerOpen}
        animationType="slide"
        onRequestClose={() => setPickerOpen(false)}
      >
        <View style={[S.screen, { paddingTop: insets.top }]}>
          <View style={styles.head}>
            <Pressable
              onPress={() => setPickerOpen(false)}
              hitSlop={8}
              accessibilityRole="button"
            >
              <Text style={styles.back}>
                {backArrow()} {tr('common.back')}
              </Text>
            </Pressable>
            <Text style={styles.title}>{tr('bridge.selectToken')}</Text>
            <View style={{ width: 64 }} />
          </View>
          <ScrollView contentContainerStyle={styles.pad}>
            {BRIDGE_TOKENS.map((t) => (
              <Pressable
                key={t.key}
                style={({ pressed }) => [
                  styles.tokenRow,
                  pressed && { backgroundColor: '#f7f9f9' },
                ]}
                onPress={() => {
                  setToken(t);
                  setPickerOpen(false);
                }}
                accessibilityRole="button"
              >
                <View style={styles.tokenBadge}>
                  <Text style={styles.tokenBadgeText}>
                    {t.key.slice(0, 1)}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.tokenRowSym}>
                    {t[src].sym} → {t[dst].sym}
                  </Text>
                  <Text style={S.small}>
                    {srcChain.label} → {dstChain.label}
                  </Text>
                </View>
                {t.key === token.key ? (
                  <Text style={styles.tokenRowCheck}>✓</Text>
                ) : null}
              </Pressable>
            ))}
          </ScrollView>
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
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  back: { fontSize: 15, color: ACCENT, fontWeight: '600', width: 64 },
  title: { fontSize: 17, fontWeight: '700', color: '#0f1419' },
  pad: { paddingHorizontal: 16, paddingTop: 8 },
  /* Uniswap-style card: white rounded shell, grey inner
   * panels, pill token selectors, one big action button. */
  card: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#eff3f4',
    borderRadius: 24,
    padding: 8,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  panel: {
    backgroundColor: '#f5f6f7',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  panelHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  panelLabel: { fontSize: 13, fontWeight: '600', color: '#536471' },
  panelSub: { fontSize: 12.5, color: '#536471', marginTop: 2 },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 6,
  },
  amountInput: {
    flex: 1,
    fontSize: 32,
    fontWeight: '600',
    color: '#0f1419',
    paddingVertical: 4,
  },
  receiveText: {
    flex: 1,
    fontSize: 32,
    fontWeight: '600',
    color: '#0f1419',
    paddingVertical: 4,
  },
  receiveTextDim: { color: '#9aa5ad' },
  tokenPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 8,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  tokenPillStatic: { shadowOpacity: 0, elevation: 0 },
  tokenPillText: { fontSize: 16, fontWeight: '700', color: '#0f1419' },
  tokenPillChevron: { fontSize: 13, color: '#536471' },
  flipWrap: { alignItems: 'center', marginVertical: -14, zIndex: 2 },
  flipBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#f5f6f7',
    borderWidth: 4,
    borderColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  flipText: { fontSize: 17, color: '#0f1419', fontWeight: '700' },
  sendBtn: {
    marginTop: 8,
    borderRadius: 20,
    paddingVertical: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: ACCENT,
  },
  sendBtnDisabled: { backgroundColor: '#eef3f6' },
  sendBtnText: { fontSize: 16, fontWeight: '700', color: '#7a8a94' },
  details: { paddingHorizontal: 8, paddingTop: 14 },
  detailLine: { fontSize: 13.5, color: '#536471', lineHeight: 21 },
  notice: {
    marginTop: 16,
    borderWidth: 1,
    borderColor: '#f3d27a',
    backgroundColor: '#fffaf0',
    borderRadius: 16,
    padding: 14,
  },
  tokenRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 8,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: '#eff3f4',
  },
  tokenBadge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#eef3f6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tokenBadgeText: { fontSize: 16, fontWeight: '800', color: '#536471' },
  tokenRowSym: { fontSize: 16, fontWeight: '700', color: '#0f1419' },
  tokenRowCheck: { fontSize: 17, color: ACCENT, fontWeight: '800' },
});
