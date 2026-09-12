/**
 * Single Thirdweb client for OpenNexus Studio (P0 revenue wiring).
 * Client id from env only — never hardcode.
 */
import { createThirdwebClient } from 'thirdweb'
import { createWallet, inAppWallet } from 'thirdweb/wallets'
import { base, baseSepolia } from 'thirdweb/chains'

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
  _client = createThirdwebClient({ clientId })
  return _client
}

/** Alias used by older wallet helpers. */
export function createOpenNexusThirdwebClient() {
  return getThirdwebClient()
}

/** P0 chain lock: Base first (+ Sepolia for test). */
export function getP0Chain() {
  const test =
    String(import.meta.env.VITE_X402_TESTNET || '').toLowerCase() === '1' ||
    String(import.meta.env.VITE_X402_NETWORK || '').toLowerCase().includes('sepolia')
  return test ? baseSepolia : base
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
