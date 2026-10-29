/**
 * Single Thirdweb client for OpenNexus Studio (P0 revenue wiring).
 * Client id from env only — never hardcode.
 */
import { createThirdwebClient } from 'thirdweb'
import { createWallet, inAppWallet } from 'thirdweb/wallets'
import * as chainExports from 'thirdweb/chains'
import { defineChain, base, baseSepolia } from 'thirdweb/chains'

/**
 * Thirdweb's own image host answers 401 for chain and token icons.
 * Pinata serves the same IPFS files the networks publish.
 * resolveScheme splits on "/ipfs", so the URL must contain that segment.
 */
const CHAIN_ICON_GATEWAY = 'https://gateway.pinata.cloud/ipfs/{cid}'
const LOCAL_DEV_CHAIN_IDS = new Set([1337, 31337])

let _client = null

/** Compact ConnectButton / Connect modal auth options (human recipe 2026-09-11). */
export const CONNECT_INAPP_AUTH_OPTIONS = Object.freeze([
  'google',
  'discord',
  'telegram',
  'farcaster',
  'email',
  'x',
  'passkey',
  'phone',
])

export function getThirdwebClientId() {
  return import.meta.env.VITE_THIRDWEB_CLIENT_ID || ''
}

/** @returns {import('thirdweb').ThirdwebClient} */
export function getThirdwebClient() {
  if (_client) return _client
  const clientId = getThirdwebClientId()
  if (!clientId) {
    throw new Error('VITE_THIRDWEB_CLIENT_ID is not set')
  }
  _client = createThirdwebClient({
    clientId,
    config: { storage: { gatewayUrl: CHAIN_ICON_GATEWAY } },
  })
  return _client
}

/** Alias used by older wallet helpers. */
export function createOpenNexusThirdwebClient() {
  return getThirdwebClient()
}

/** P0 pay chain: Base first (+ Sepolia while testnet is on). */
export function getP0Chain() {
  const test =
    String(import.meta.env.VITE_X402_TESTNET || '').toLowerCase() === '1' ||
    String(import.meta.env.VITE_X402_NETWORK || '').toLowerCase().includes('sepolia')
  return test ? baseSepolia : base
}

/**
 * Solana row in the wallet network list.
 * The connected in-app wallet switches onto this chain directly.
 * A browser Solana extension is not used. That popup was declining the switch.
 */
export const studioSolana = defineChain({
  id: 900000001,
  name: 'Solana',
  nativeCurrency: { name: 'Solana', symbol: 'SOL', decimals: 9 },
  blockExplorers: [{ name: 'Solscan', url: 'https://solscan.io' }],
})

/**
 * Every named network shipped with this Thirdweb build, plus Solana.
 * The wallet details modal lists these. Do not pass a single `chain` into
 * ConnectButton — that replaces the wallet with a one-network switch button.
 */
export function getStudioWalletChains() {
  const byId = new Map()
  for (const value of Object.values(chainExports)) {
    if (!value || typeof value !== 'object') continue
    if (typeof value.id !== 'number' || !value.name) continue
    if (LOCAL_DEV_CHAIN_IDS.has(value.id)) continue
    if (!byId.has(value.id)) byId.set(value.id, value)
  }
  byId.set(studioSolana.id, studioSolana)
  return [...byId.values()].sort((a, b) => String(a.name).localeCompare(String(b.name)))
}

/** Network rows for the wallet details modal. */
export function getStudioNetworkChoices() {
  return getStudioWalletChains().map((chain) => ({
    id: String(chain.id),
    name: chain.name,
    chain,
  }))
}

/** Chain the header wallet displays. Base mainnet holds the connected wallet's ETH. */
export function getWalletDisplayChain() {
  return base
}

/**
 * In-app wallet matching the ConnectButton recipe.
 * @param {{ smart?: boolean, chain?: import('thirdweb/chains').Chain, sponsorGas?: boolean }} [opts]
 */
export function createRecipeInAppWallet(opts = {}) {
  const smart = Boolean(opts.smart)
  const chain = opts.chain || getP0Chain()
  const sponsorGas = opts.sponsorGas !== false
  return inAppWallet({
    auth: { options: [...CONNECT_INAPP_AUTH_OPTIONS] },
    ...(smart
      ? {
          executionMode: {
            mode: 'EIP4337',
            smartAccount: { chain, sponsorGas },
          },
        }
      : {}),
  })
}

/** Compact ConnectButton wallet list (human recipe 2026-09-11). */
export function getConnectWallets() {
  return [
    createRecipeInAppWallet(),
    createWallet('io.metamask'),
    createWallet('com.coinbase.wallet'),
    createWallet('me.rainbow'),
    createWallet('io.rabby'),
    createWallet('io.zerion.wallet'),
  ]
}

export default getThirdwebClient
