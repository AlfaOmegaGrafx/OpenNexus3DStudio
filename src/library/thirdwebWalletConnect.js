/**
 * Thirdweb wallet connect — MetaMask + enterprise smart / in-app paths.
 * Prefer this over raw window.ethereum so onboarding can grow into branded wallets.
 *
 * Smart / In-app UI must use thirdweb/react `useConnectModal` (or ConnectButton).
 * Do not call createWallet('inApp') + strategy:'inApp' — that throws Invalid param: inApp.
 */

import {
  createOpenNexusThirdwebClient,
  createRecipeInAppWallet,
} from './thirdwebClient.js'
import { createWallet } from 'thirdweb/wallets'
import { base, baseSepolia, ethereum, polygon } from 'thirdweb/chains'
import { ethers6Adapter } from 'thirdweb/adapters/ethers6'

/** @typedef {'metamask' | 'thirdweb-smart' | 'thirdweb-inapp'} ThirdwebWalletKind */

const CHAIN_BY_NETWORK = {
  ethereum,
  polygon,
  base,
  'base-sepolia': baseSepolia,
  baseSepolia,
}

/**
 * @param {string} [network]
 */
export function resolveThirdwebChain(network = 'base') {
  const key = String(network || 'polygon').toLowerCase()
  return CHAIN_BY_NETWORK[key] || polygon
}

export { createOpenNexusThirdwebClient } from './thirdwebClient.js'

/**
 * Build modal options for Load / Mint Smart or In-app buttons (Connect recipe).
 * Pass the result to `useConnectModal().connect(opts)`.
 *
 * @param {'thirdweb-smart' | 'thirdweb-inapp'} walletKind
 * @param {string} [network]
 */
export function getConnectModalOptionsForKind(walletKind, network = 'base') {
  const chain = resolveThirdwebChain(network)
  const client = createOpenNexusThirdwebClient()
  const smart = walletKind === 'thirdweb-smart'
  return {
    client,
    chain,
    size: 'compact',
    wallets: [createRecipeInAppWallet({ smart, chain, sponsorGas: true })],
    ...(smart
      ? {
          accountAbstraction: {
            chain,
            sponsorGas: true,
          },
        }
      : {}),
  }
}

/**
 * Connect via Thirdweb.
 * MetaMask works headless. Smart / In-app require a connected wallet from useConnectModal
 * (pass `connectedWallet`) — callers must not use strategy:'inApp'.
 *
 * @param {object} [options]
 * @param {ThirdwebWalletKind} [options.walletKind] - default metamask (io.metamask)
 * @param {string} [options.network] - ethereum | polygon | base
 * @param {import('thirdweb/wallets').Wallet} [options.connectedWallet] - from useConnectModal
 * @returns {Promise<{
 *   address: string,
 *   account: object,
 *   wallet: object | null,
 *   client: object,
 *   chain: object,
 *   provider: import('ethers').Provider,
 *   walletType: ThirdwebWalletKind,
 * }>}
 */
export async function connectWithThirdweb(options = {}) {
  const walletKind = options.walletKind || 'metamask'
  const network = options.network || 'base'
  const chain = resolveThirdwebChain(network)
  const client = createOpenNexusThirdwebClient()

  if (walletKind === 'thirdweb-smart' || walletKind === 'thirdweb-inapp') {
    const wallet = options.connectedWallet
    if (!wallet) {
      throw new Error(
        'Smart / In-app wallet must open via Connect modal (useConnectModal). Invalid param: inApp is not a connect strategy.',
      )
    }
    const account = wallet.getAccount?.()
    if (!account?.address) {
      throw new Error('Wallet connected but no account address')
    }
    const provider = ethers6Adapter.provider.toEthers({ client, chain })
    return {
      address: account.address,
      account,
      wallet,
      client,
      chain,
      provider,
      walletType: walletKind,
    }
  }

  // MetaMask (and compatible injected) through Thirdweb — not raw eth_requestAccounts
  const wallet = createWallet('io.metamask')
  const account = await wallet.connect({ client, chain })
  const provider = ethers6Adapter.provider.toEthers({ client, chain })

  return {
    address: account.address,
    account,
    wallet,
    client,
    chain,
    provider,
    walletType: 'metamask',
  }
}
