import React, { useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';

import { S } from '../components/ui';
import { tr } from '../i18n';
import { backArrow } from '../lib/rtl';

/**
 * Onion mirror (Tor) option, opened from the drawer's
 * 「Onion版（Tor・検閲耐性）」 row — the same entry name and
 * position as the web CAW drawer.
 *
 * The Onion Service itself is not deployed yet (server setup
 * pending), so CAW_ONION_ADDRESS is empty and the screen shows
 * an honest 「準備中」 state with no link. Once the .onion
 * hostname exists, filling the constant in (here and in the
 * web viewer.js) enables the address + copy button.
 *
 * Honesty rule: Tor hides where you connect from; it does not
 * unlink posts from wallet addresses on-chain. The screen
 * says so — censorship resistance for access, not anonymity
 * for posting.
 */
export const CAW_ONION_ADDRESS = '6qbkg4g34dek23ynduxgaj4sx3pvkgkts7ljdpmehqnsrpqvgrumbyyd.onion';

export function OnionModal({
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
        <OnionScreen onClose={onClose} />
      </View>
    </Modal>
  );
}

export default function OnionScreen({ onClose }: { onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const addr = CAW_ONION_ADDRESS.trim();

  return (
    <ScrollView contentContainerStyle={styles.wrap}>
      <Pressable
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel={tr('common.back')}
        style={styles.back}
      >
        <Text style={S.body}>
          {backArrow()} {tr('common.back')}
        </Text>
      </Pressable>
      <View style={styles.card}>
        <View style={styles.head}>
          <Text style={styles.title}>{tr('onion.title')}</Text>
          {!addr ? (
            <Text style={styles.badge}>{tr('onion.comingSoon')}</Text>
          ) : null}
        </View>
        <Text style={[S.small, styles.note]}>{tr('onion.body')}</Text>
        {addr ? (
          <>
            <View style={styles.panel}>
              <Text style={styles.panelLabel}>.onion</Text>
              <Text style={styles.addr} selectable>
                {addr}
              </Text>
            </View>
            <Pressable
              style={[S.bigBtn, styles.cta]}
              accessibilityRole="button"
              onPress={async () => {
                await Clipboard.setStringAsync(addr);
                setCopied(true);
              }}
            >
              <Text style={S.bigBtnText}>
                {copied ? tr('onion.copied') : tr('onion.copy')}
              </Text>
            </Pressable>
          </>
        ) : (
          <View style={[S.bigBtn, S.disabled, styles.cta]}>
            <Text style={S.bigBtnText}>{tr('onion.comingSoon')}</Text>
          </View>
        )}
        <Text style={[S.small, styles.note]}>{tr('onion.note')}</Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: 16 },
  back: { paddingVertical: 8 },
  card: {
    marginTop: 8,
    padding: 20,
    borderWidth: 1,
    borderColor: '#e1e8ed',
    borderRadius: 24,
    backgroundColor: '#fff',
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 6,
  },
  title: { fontSize: 18, fontWeight: '700', color: '#0f1419', flexShrink: 1 },
  badge: {
    fontSize: 12,
    fontWeight: '700',
    color: '#8a6d00',
    backgroundColor: '#fff3cd',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    overflow: 'hidden',
  },
  note: { marginTop: 12 },
  panel: {
    marginTop: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e1e8ed',
    borderRadius: 20,
    backgroundColor: '#f7f9fa',
  },
  panelLabel: { fontSize: 13, color: '#536471', marginBottom: 8 },
  addr: { fontSize: 14, fontWeight: '600', color: '#0f1419' },
  cta: { marginTop: 16 },
});
