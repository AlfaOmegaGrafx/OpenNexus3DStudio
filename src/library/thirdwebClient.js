/**
 * Single Thirdweb client for OpenNexus Studio (P0 revenue wiring).
 * Client id from env only — never hardcode.
 */
import { createThirdwebClient } from 'thirdweb'
import { createWallet, inAppWallet } from 'thirdweb/wallets'
import { base, baseSepolia } from 'thirdweb/chains'

let _client = null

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

/** Compact ConnectButton wallet list (human recipe 2026-09-11). */
export function getConnectWallets() {
  return [
    inAppWallet({
      auth: {
        options: [
          'google',
          'discord',
          'telegram',
          'farcaster',
          'email',
          'x',
          'passkey',
          'phone',
        ],
      },
    }),
    createWallet('io.metamask'),
    createWallet('com.coinbase.wallet'),
    createWallet('me.rainbow'),
    createWallet('io.rabby'),
    createWallet('io.zerion.wallet'),
  ]
}

export default getThirdwebClient
