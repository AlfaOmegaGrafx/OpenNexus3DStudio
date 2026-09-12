import React, { useContext, useEffect, useMemo } from 'react'
import { ConnectButton, useActiveAccount, useActiveWallet, useActiveWalletChain } from 'thirdweb/react'
import { AccountContext } from '../context/AccountContext'
import {
  getThirdwebClient,
  getConnectWallets,
  getP0Chain,
  getThirdwebClientId,
} from '../library/thirdwebClient.js'
import { setPaymentWallet } from '../library/paidApiClient.js'

/**
 * P0 ConnectButton — compact modal recipe (2026-09-11).
 * Syncs AccountContext + payment wallet ref for x402 retries.
 */
export default function ConnectWalletButton({ className = '' }) {
  const accountCtx = useContext(AccountContext)
  const clientId = getThirdwebClientId()
  const account = useActiveAccount()
  const wallet = useActiveWallet()
  const activeChain = useActiveWalletChain()

  const client = useMemo(() => {
    try {
      return clientId ? getThirdwebClient() : null
    } catch {
      return null
    }
  }, [clientId])

  const wallets = useMemo(() => getConnectWallets(), [])
  const chain = useMemo(() => getP0Chain(), [])

  useEffect(() => {
    setPaymentWallet(wallet || null)
  }, [wallet])

  useEffect(() => {
    if (!accountCtx) return
    if (account?.address) {
      accountCtx.setWalletAddress?.(account.address)
      accountCtx.setConnected?.(true)
      accountCtx.setChain?.(activeChain?.id === chain.id || !activeChain ? 'base' : String(activeChain.name || 'base').toLowerCase())
      accountCtx.setWalletType?.('thirdweb-inapp')
    } else {
      accountCtx.setWalletAddress?.(null)
      accountCtx.setConnected?.(false)
    }
  }, [account?.address, activeChain, accountCtx, chain.id])

  if (!clientId || !client) {
    return (
      <span
        className={className}
        title="Set VITE_THIRDWEB_CLIENT_ID to enable wallet connect"
        style={{ opacity: 0.65, fontSize: 12, whiteSpace: 'nowrap' }}
      >
        Wallet off
      </span>
    )
  }

  return (
    <div className={className} style={{ display: 'inline-flex', alignItems: 'center' }}>
      <ConnectButton
        client={client}
        chain={chain}
        wallets={wallets}
        connectModal={{ size: 'compact' }}
      />
    </div>
  )
}
