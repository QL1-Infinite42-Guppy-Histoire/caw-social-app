/**
 * ETH⇄QL1 Hyperlane bridge — constants and READ-ONLY helpers
 * for the in-app bridge screen.
 *
 * The bridge itself (deployed 2026-12-03, container-only
 * trial with the operator's own funds) is a signer-type
 * (署名者型) lock-and-release vault pair: the same 9 tokens
 * on Ethereum and QL1, 1:1, recipient fixed to the sender's
 * own address, the sender pays only the IGP relay-gas quote.
 * It is NOT decentralised and the screen says so plainly.
 *
 * Activation state: sending from the app is DISABLED until
 * the user decides to enable it (public operation is still
 * undecided). This module therefore contains no transaction
 * building at all — only the live reads the screen shows
 * (IGP quote, balances, destination reserve, token config).
 * When sending is enabled, the deposit call is
 * vault.deposit(destDomain, token, amount, recipient) with
 * msg.value = the IGP quote (excess is refunded by the
 * vault), preceded by an ERC-20 approve of the exact amount.
 *
 * Every address below is copied from the deployed bridge
 * frontend CONFIG (~/workspace/new-usdt-bridge/hyperlane/
 * frontend/index.html, verified live 2026-12-03) — not from
 * memory. Vault and IGP share one address on both chains
 * (same deployer + nonce sequence, CREATE-derived).
 *
 * NOTE: keep this module free of Expo-runtime imports — the
 * Node verification harness compiles and loads lib modules
 * outside React Native. (ethCallAt is a plain fetch wrapper.)
 */
import { ethCallAt } from './cawApi';

export type BridgeSide = 'eth' | 'ql1';

export const BRIDGE_VAULT = '0xF993dBA1D451716E5620a445c766d515EeEcAC3a';
export const BRIDGE_IGP_FALLBACK =
  '0x3f6325b29c44bC3bbbf6D003E08c20fcF503AE25';

export interface BridgeChainDef {
  side: BridgeSide;
  /** Hyperlane domain (= EVM chain id on both sides here). */
  domain: number;
  chainId: number;
  label: string;
  nativeSymbol: string;
  rpcs: string[];
}

export const BRIDGE_CHAINS: Record<BridgeSide, BridgeChainDef> = {
  eth: {
    side: 'eth',
    domain: 1,
    chainId: 1,
    label: 'Ethereum',
    nativeSymbol: 'ETH',
    rpcs: ['https://ethereum-rpc.publicnode.com', 'https://eth.drpc.org'],
  },
  ql1: {
    side: 'ql1',
    domain: 766,
    chainId: 766,
    label: 'QL1',
    nativeSymbol: 'QOM',
    rpcs: [
      'https://evm-rpc-ql1.mschihuahua.org',
      'https://evm-rpc-ql1.foxxone.one',
    ],
  },
};

export interface BridgeToken {
  key: string;
  decimals: number;
  eth: { sym: string; addr: string };
  ql1: { sym: string; addr: string };
}

/** The 9 old-bridge token pairs. Decimals match on both sides. */
export const BRIDGE_TOKENS: BridgeToken[] = [
  { key: 'USDT', decimals: 6, eth: { sym: 'USDT', addr: '0xdAC17F958D2ee523a2206206994597C13D831ec7' }, ql1: { sym: 'qUSDT', addr: '0xC276b91c0e8D10260af7b67009d2683bB7776308' } },
  { key: 'USDC', decimals: 6, eth: { sym: 'USDC', addr: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' }, ql1: { sym: 'qUSDC', addr: '0xb0a125E9673DC8e12BbCD0769c1257Cf4A836D54' } },
  { key: 'DAI', decimals: 18, eth: { sym: 'DAI', addr: '0x6B175474E89094C44Da98b954EedeAC495271d0F' }, ql1: { sym: 'qDAI', addr: '0x8CB00ee173Ae1c35d66118b7E08a69a0D4da06F2' } },
  { key: 'WETH', decimals: 18, eth: { sym: 'WETH', addr: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2' }, ql1: { sym: 'WETH', addr: '0xBF0DD7C17d6dc894dFB22Ad2Ccc62c90d25f4146' } },
  { key: 'CAW', decimals: 18, eth: { sym: 'CAW', addr: '0xf3b9569F82B18aEf890De263B84189bd33EBe452' }, ql1: { sym: 'qCAW', addr: '0xd2140E16aDf37194036865E90BbCA1139b739d0D' } },
  { key: 'OSAK', decimals: 18, eth: { sym: 'OSAK', addr: '0xa21Af1050F7B26e0cff45ee51548254C41ED6b5c' }, ql1: { sym: 'qOSAK', addr: '0x5b6aF20880A583128170d8C1fC319889fF405a5A' } },
  { key: 'DOGS', decimals: 18, eth: { sym: 'DOGS', addr: '0x23a5a5Ad7Ac5FB8CbC71185F90AC831365698d5D' }, ql1: { sym: 'qDOGS', addr: '0xAC0d6D4DC3f34B489A5bC580D83884aF2A33ebad' } },
  { key: 'SLACK', decimals: 18, eth: { sym: 'SLACK', addr: '0xfEF4C6B56e011a684dC2054aFd576d83817C2620' }, ql1: { sym: 'qSLACK', addr: '0x837bfD2D076d3326cA78fAb3B13246852638Bb1D' } },
  { key: 'xFUND', decimals: 9, eth: { sym: 'xFUND', addr: '0x892A6f9dF0147e5f079b0993F486F9acA3c87881' }, ql1: { sym: 'xFUND', addr: '0x0d2FDD551199513D89D64d766E053E6fBC838831' } },
];

export const otherSide = (s: BridgeSide): BridgeSide =>
  s === 'eth' ? 'ql1' : 'eth';

/* ---------- selectors (ethers id(), computed once) ---------- */
const SEL = {
  balanceOf: '0x70a08231',
  tokenCfg: '0x0109b104',
  destGasAmount: '0xcc793be8',
  igp: '0xf28b2daa',
  quoteGasPayment: '0xa6929793',
} as const;

const wordUint = (v: bigint | number): string =>
  BigInt(v).toString(16).padStart(64, '0');
const wordAddr = (a: string): string =>
  a.toLowerCase().replace(/^0x/, '').padStart(64, '0');

function uintAt(hex: string, word: number): bigint {
  const h = hex.replace(/^0x/, '');
  const slice = h.slice(word * 64, word * 64 + 64);
  if (slice.length < 64) throw new Error('short-return');
  return BigInt('0x' + slice);
}

/** eth_call with per-chain RPC fallback; throws only if all fail. */
async function callSide(
  side: BridgeSide,
  to: string,
  data: string,
): Promise<string> {
  let lastErr: unknown = null;
  for (const rpc of BRIDGE_CHAINS[side].rpcs) {
    try {
      return await ethCallAt(rpc, to, data);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('rpc-failed');
}

export interface BridgeQuote {
  /** IGP relay-gas quote, in the source chain's native token (wei). */
  feeWei: bigint;
  /** The vault's configured destination gas amount the quote used. */
  destGasAmount: bigint;
}

/**
 * The live IGP quote for one transfer src -> dst, read the
 * same way the vault itself computes it at deposit time:
 * igp = vault.igp() (fallback constant if unreadable),
 * gas = vault.destGasAmount(dstDomain),
 * quote = igp.quoteGasPayment(dstDomain, gas).
 */
export async function fetchBridgeQuote(
  src: BridgeSide,
): Promise<BridgeQuote> {
  const dstDomain = BRIDGE_CHAINS[otherSide(src)].domain;
  const [igpHex, gasHex] = await Promise.all([
    callSide(src, BRIDGE_VAULT, SEL.igp).catch(() => null),
    callSide(src, BRIDGE_VAULT, SEL.destGasAmount + wordUint(dstDomain)),
  ]);
  let igp = BRIDGE_IGP_FALLBACK;
  if (igpHex) {
    const addr = '0x' + igpHex.replace(/^0x/, '').slice(24, 64);
    if (/^0x[0-9a-fA-F]{40}$/.test(addr) && !/^0x0+$/.test(addr)) igp = addr;
  }
  const destGasAmount = uintAt(gasHex, 0);
  const quoteHex = await callSide(
    src,
    igp,
    SEL.quoteGasPayment + wordUint(dstDomain) + wordUint(destGasAmount),
  );
  return { feeWei: uintAt(quoteHex, 0), destGasAmount };
}

/** ERC-20 balance of `owner` for the token's `side` contract. */
export async function fetchBridgeBalance(
  side: BridgeSide,
  token: BridgeToken,
  owner: string,
): Promise<bigint> {
  const hex = await callSide(
    side,
    token[side].addr,
    SEL.balanceOf + wordAddr(owner),
  );
  return uintAt(hex, 0);
}

export interface BridgeTokenCfg {
  enabled: boolean;
  maxPerTx: bigint;
  minPerTx: bigint;
  dailyMax: bigint;
}

/** The source vault's per-token config (enabled / min / max). */
export async function fetchBridgeTokenCfg(
  src: BridgeSide,
  token: BridgeToken,
): Promise<BridgeTokenCfg> {
  const hex = await callSide(
    src,
    BRIDGE_VAULT,
    SEL.tokenCfg + wordAddr(token[src].addr),
  );
  return {
    enabled: uintAt(hex, 0) !== 0n,
    maxPerTx: uintAt(hex, 1),
    minPerTx: uintAt(hex, 2),
    dailyMax: uintAt(hex, 3),
  };
}

/* ---------- amount formatting / parsing (pure) ---------- */

/**
 * Display format: grouped integer part, fraction truncated
 * (never rounded up) to at most `maxFrac` digits, trailing
 * zeros removed. A non-zero amount smaller than the last
 * shown digit renders as "<0.00000001"-style, never as 0.
 */
export function formatBridgeAmount(
  value: bigint,
  decimals: number,
  maxFrac = 8,
): string {
  if (value === 0n) return '0';
  const neg = value < 0n;
  const v = neg ? -value : value;
  const base = 10n ** BigInt(decimals);
  const whole = v / base;
  const frac = v % base;
  const wholeStr = whole
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  if (frac === 0n) return (neg ? '-' : '') + wholeStr;
  const fracFull = frac.toString().padStart(decimals, '0');
  const shown = fracFull.slice(0, maxFrac).replace(/0+$/, '');
  if (!shown) {
    // Below display precision but not zero.
    return (neg ? '-' : '') + '<0.' + '0'.repeat(maxFrac - 1) + '1';
  }
  return (neg ? '-' : '') + wholeStr + '.' + shown;
}

/** Parse a user-typed amount; null when not a valid positive amount. */
export function parseBridgeAmount(
  text: string,
  decimals: number,
): bigint | null {
  const t = text.trim().replace(/,/g, '');
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const [whole, frac = ''] = t.split('.');
  if (frac.length > decimals) return null;
  const v =
    BigInt(whole) * 10n ** BigInt(decimals) +
    BigInt(frac.padEnd(decimals, '0') || '0');
  return v > 0n ? v : null;
}

export const shortAddr = (a: string): string =>
  a.length > 12 ? a.slice(0, 6) + '…' + a.slice(-4) : a;
