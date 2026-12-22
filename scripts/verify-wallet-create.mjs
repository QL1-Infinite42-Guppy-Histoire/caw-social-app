/* Wallet-creation regression check.
 *
 * v0.7.15 crashed on Android when creating a new wallet:
 * HDNodeWallet.createRandom() -> ethers browser randomBytes() ->
 * globalThis.crypto.getRandomValues, which Hermes/React Native
 * does not provide and no polyfill installed. The fix supplies
 * 128-bit entropy from expo-crypto and derives BIP39/BIP32 with
 * ethers. This script pins that wiring and the derivation result.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { HDNodeWallet, Mnemonic } = require('ethers');

let pass = 0;
let fail = 0;
const check = (name, ok, extra = '') => {
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (extra ? ' — ' + extra : ''));
  ok ? pass++ : fail++;
};

const wallet = readFileSync(new URL('../src/lib/wallet.ts', import.meta.url), 'utf8');
const onboarding = readFileSync(
  new URL('../src/screens/OnboardingScreen.tsx', import.meta.url),
  'utf8',
);
const addWallet = readFileSync(
  new URL('../src/screens/AddWalletModal.tsx', import.meta.url),
  'utf8',
);

check(
  'createWallet does not call HDNodeWallet.createRandom',
  !/=\s*HDNodeWallet\.createRandom\s*\(/.test(wallet),
);
check(
  'createWallet uses expo-crypto secure entropy (16 bytes)',
  /Crypto\.getRandomBytes\(16\)/.test(wallet),
);
check(
  'createWallet derives mnemonic from entropy',
  /Mnemonic\.fromEntropy\(entropy\)/.test(wallet),
);
check(
  'createWallet derives account from mnemonic',
  /HDNodeWallet\.fromMnemonic\(mnemonic\)/.test(wallet),
);
check(
  'both creation screens catch failures instead of crashing',
  onboarding.includes("setCreateErr(tr('wallet.createFailed'))") &&
    addWallet.includes("setCreateErr(tr('wallet.createFailed'))"),
);

// Deterministic BIP39 vector: zero 128-bit entropy.
const mnemonic = Mnemonic.fromEntropy(new Uint8Array(16));
const derived = HDNodeWallet.fromMnemonic(mnemonic);
check(
  'zero-entropy mnemonic is the standard 12-word vector',
  mnemonic.phrase ===
    'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about',
);
check(
  'zero-entropy account address matches BIP32 derivation',
  derived.address === '0x9858EfFD232B4033E47d90003D41EC34EcaEda94',
  derived.address,
);
check(
  'phrase round-trips to the same address',
  HDNodeWallet.fromPhrase(mnemonic.phrase).address === derived.address,
);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
