import React, { useContext, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { AccountAddress, AccountName, ChainIcon, ChainName, ChainProvider, ConnectButton, SwapWidget, useActiveAccount, useActiveWallet, useActiveWalletChain, useSwitchActiveWalletChain } from 'thirdweb/react'
import { shortenAddress } from 'thirdweb/utils'
import { AccountContext } from '../context/AccountContext'
import {
  getThirdwebClient,
  getConnectWallets,
  getStudioWalletChains,
  getThirdwebClientId,
  studioSolana,
} from '../library/thirdwebClient.js'
import { setPaymentWallet } from '../library/paidApiClient.js'
import { FUNDED_SCAN_CHAIN_IDS, getWalletChainCatalog, readChainAssets } from '../library/walletFundedNetworks.js'
import { loadReceivedTransfers } from '../library/walletActivity.js'
import { loadNativeUsdPrices, nativePriceIntervalMs, usdcEquivalentText } from '../library/walletPrices.js'
import { holdStudioSwapChains } from '../library/walletSwapChains.js'
import { CIRCLE_USDC_CHAINS, bridgeCircleUsdc, circleChainById } from '../library/circleUsdcBridge.js'

function studioChainKey(chain) {
  switch (chain?.id) {
    case 1:
    case 11155111:
      return 'ethereum'
    case 8453:
    case 84532:
      return 'base'
    case 137:
      return 'polygon'
    case 10:
      return 'optimism'
    case studioSolana.id:
      return 'solana'
    default:
      return chain?.name ? String(chain.name).toLowerCase() : null
  }
}

/** Address line of the closed wallet button, with the connected network beside it. */
function WalletButtonName() {
  const chain = useActiveWalletChain()
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, maxWidth: '100%' }}>
      <AccountName
        fallbackComponent={<AccountAddress formatFn={shortenAddress} />}
        loadingComponent={<AccountAddress formatFn={shortenAddress} />}
      />
      {chain?.name ? <span style={{ fontWeight: 400, opacity: 0.72 }}>{chain.name}</span> : null}
    </span>
  )
}

function returnToWalletHome() {
  document.querySelector('.tw-modal__wallet-details .tw-back-button')?.click()
}

/**
 * Network rows switch the wallet and return to the wallet home screen.
 * The built-in row closes the whole modal after a selection.
 */
function WalletNetworkRow({ chain }) {
  const switchChain = useSwitchActiveWalletChain()
  const activeChain = useActiveWalletChain()
  const selected = activeChain?.id === chain.id
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const pick = async () => {
    if (selected) {
      returnToWalletHome()
      return
    }
    setFailed(false)
    setBusy(true)
    try {
      await switchChain(chain)
      returnToWalletHome()
    } catch (error) {
      console.error('Wallet network switch failed', error)
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <ChainProvider chain={chain}>
      <button
        type="button"
        onClick={pick}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 16,
          width: '100%',
          padding: '8px 12px',
          border: 0,
          borderRadius: 12,
          background: selected ? 'rgba(255,255,255,0.08)' : 'transparent',
          color: 'inherit',
          cursor: 'pointer',
          textAlign: 'left',
          fontSize: 16,
          fontWeight: 500,
        }}
      >
        <ChainIcon
          client={getThirdwebClient()}
          style={{ width: 32, height: 32, borderRadius: 99 }}
        />
        <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
          <ChainName />
          {busy ? <span style={{ fontSize: 12, color: '#a8a29e' }}>Switching…</span> : null}
          {failed ? <span style={{ fontSize: 12, color: '#f87171' }}>Switch failed</span> : null}
        </span>
      </button>
    </ChainProvider>
  )
}

const swapColors = {
  bg: 'hsl(0 0% 3.92%)',
  border: 'hsl(0 0% 15%)',
  text: 'hsl(0 0% 98%)',
  muted: 'hsl(0 0% 63%)',
  wash: 'hsl(0 0% 11% / 50%)',
  accent: 'hsl(209.61deg 100% 65.31%)',
  danger: 'hsl(360 72% 55%)',
}

function swapUsd(amount) {
  const value = Number(amount)
  const shown = Number.isFinite(value) && value > 0 ? value : 0
  return `$${shown.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function CircleSwapForm({
  wallet,
  client,
  fromChainId,
  toChainId,
  setFromChainId,
  setToChainId,
  amount,
  setAmount,
  status,
  setStatus,
  busy,
  setBusy,
}) {
  const [picking, setPicking] = useState(null)
  const [failed, setFailed] = useState(false)
  const from = circleChainById(fromChainId)
  const to = circleChainById(toChainId)
  const sameChain = fromChainId === toChainId
  const ready = !busy && !sameChain && Number(amount) > 0

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (!ready) return
        setBusy(true)
        setFailed(false)
        setStatus('Waiting for the wallet…')
        bridgeCircleUsdc({ wallet, client, fromChainId, toChainId, amount })
          .then((result) => {
            const moved = result?.amount ? `${result.amount} ${result.token || 'USDC'}` : 'USDC'
            setFailed(false)
            setStatus(`${moved} ${result?.state || 'submitted'}.`)
          })
          .catch((error) => {
            setFailed(true)
            setStatus(error?.message || 'Circle bridge failed.')
          })
          .finally(() => setBusy(false))
      }}
      style={{ display: 'flex', flexDirection: 'column', padding: '4px 8px 8px' }}
    >
      <CircleSide
        label="SELL"
        chain={from}
        amount={amount}
        editable
        onAmount={setAmount}
        open={picking === 'from'}
        onToggle={() => setPicking(picking === 'from' ? null : 'from')}
        onPick={(id) => {
          setFromChainId(id)
          setPicking(null)
        }}
      />
      <button
        type="button"
        aria-label="Switch chains"
        onClick={() => {
          setFromChainId(toChainId)
          setToChainId(fromChainId)
        }}
        style={{
          alignSelf: 'center',
          margin: '-13px 0',
          zIndex: 2,
          position: 'relative',
          width: 36,
          height: 36,
          borderRadius: 9999,
          border: `1px solid ${swapColors.border}`,
          background: swapColors.bg,
          color: swapColors.text,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          padding: 0,
        }}
      >
        <svg width="20" height="20" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M9.599 2.4v11.2l3.2-3.476M6.4 13.6V2.4L3.2 5.875" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <CircleSide
        label="BUY"
        chain={to}
        amount={amount}
        open={picking === 'to'}
        onToggle={() => setPicking(picking === 'to' ? null : 'to')}
        onPick={(id) => {
          setToChainId(id)
          setPicking(null)
        }}
      />
      {status ? (
        <p style={{
          margin: '16px 0 0',
          textAlign: 'center',
          fontSize: 14,
          color: failed ? swapColors.danger : swapColors.muted,
        }}
        >
          {status}
        </p>
      ) : <div style={{ height: 16 }} />}
      <button
        type="submit"
        disabled={!ready}
        style={{
          width: '100%',
          marginTop: status ? 16 : 0,
          border: 0,
          borderRadius: 9999,
          background: ready ? 'hsl(0 0% 100%)' : swapColors.wash,
          color: ready ? 'hsl(0 0% 0%)' : swapColors.muted,
          fontSize: 16,
          padding: '14px 16px',
          cursor: ready ? 'pointer' : 'not-allowed',
        }}
      >
        {busy ? 'Waiting for the wallet…' : 'Swap'}
      </button>
    </form>
  )
}

function CircleSide({ label, chain, amount, editable, onAmount, open, onToggle, onPick }) {
  return (
    <div style={{ position: 'relative', borderRadius: 20, border: `1px solid ${swapColors.border}`, overflow: 'hidden' }}>
      <div style={{ position: 'absolute', inset: 0, background: swapColors.wash, opacity: 0.5 }} />
      <div style={{ position: 'relative' }}>
        <div style={{ padding: '12px 16px', fontSize: 12, letterSpacing: '0.07em', color: swapColors.text }}>{label}</div>
        <div style={{ background: swapColors.wash, borderTop: `1px solid ${swapColors.border}`, borderRadius: 20 }}>
          <button
            type="button"
            onClick={onToggle}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              width: '100%',
              padding: 16,
              border: 0,
              borderBottom: `1px dashed ${swapColors.border}`,
              background: 'transparent',
              color: swapColors.text,
              cursor: 'pointer',
              textAlign: 'left',
            }}
          >
            <span style={{
              width: 40,
              height: 40,
              borderRadius: 9999,
              background: `linear-gradient(45deg, white, ${swapColors.accent})`,
              flex: '0 0 auto',
            }}
            />
            <span style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
              <span style={{ fontSize: 16, fontWeight: 500 }}>USDC</span>
              <span style={{ fontSize: 12, color: swapColors.muted }}>{chain?.label || 'Chain'}</span>
            </span>
            <span style={{
              marginLeft: 'auto',
              width: 32,
              height: 32,
              borderRadius: 9999,
              border: `1px solid ${swapColors.border}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: swapColors.muted,
            }}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
          </button>
          {open ? (
            <div style={{ maxHeight: 220, overflowY: 'auto' }}>
              {CIRCLE_USDC_CHAINS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => onPick(option.id)}
                  style={{
                    display: 'block',
                    width: '100%',
                    padding: '10px 16px',
                    border: 0,
                    background: option.id === chain?.id ? 'hsl(0 0% 9%)' : 'transparent',
                    color: swapColors.text,
                    textAlign: 'left',
                    fontSize: 14,
                    cursor: 'pointer',
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>
          ) : null}
          <div style={{ padding: 16 }}>
            {editable ? (
              <input
                value={amount}
                onChange={(event) => onAmount(event.target.value)}
                inputMode="decimal"
                placeholder="0"
                aria-label="USDC amount"
                style={{
                  width: '100%',
                  border: 0,
                  outline: 'none',
                  background: 'transparent',
                  color: swapColors.text,
                  fontSize: 24,
                  fontWeight: 500,
                  letterSpacing: '-0.025em',
                  height: 30,
                  padding: 0,
                }}
              />
            ) : (
              <div style={{ fontSize: 24, fontWeight: 500, letterSpacing: '-0.025em', height: 30, color: swapColors.text }}>
                {amount || '0'}
              </div>
            )}
            <div style={{ marginTop: 12, fontSize: 12, color: swapColors.muted }}>{swapUsd(amount)}</div>
          </div>
        </div>
      </div>
    </div>
  )
}

/**
 * Swap lives inside the official wallet modal.
 * The row sits with the modal's own menu. Opening it covers that modal
 * with Thirdweb's SwapWidget, which already swaps a token on one chain
 * for a token on the same chain or another.
 */
class SwapPanelBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  render() {
    if (this.state.error) {
      return (
        <p style={{ color: '#a8a29e', fontSize: 13, margin: '0 8px' }}>
          {this.state.error.message || 'Swap could not open.'}
        </p>
      )
    }
    return this.props.children
  }
}

function WalletSwapEntry({ client }) {
  const chain = useActiveWalletChain()
  const wallet = useActiveWallet()
  const [open, setOpen] = useState(false)
  const [provider, setProvider] = useState('thirdweb')
  const [fromChainId, setFromChainId] = useState(8453)
  const [toChainId, setToChainId] = useState(137)
  const [amount, setAmount] = useState('')
  const [circleStatus, setCircleStatus] = useState('')
  const [circleBusy, setCircleBusy] = useState(false)
  const [host, setHost] = useState(null)
  const sellChainId = chain && chain.id !== studioSolana.id ? chain.id : undefined

  useEffect(() => {
    if (!open) return undefined
    return holdStudioSwapChains()
  }, [open])

  useEffect(() => {
    if (!open) {
      setHost(null)
      return undefined
    }
    setHost(document.querySelector('.tw-modal__wallet-details'))
    return undefined
  }, [open])

  const swap = (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 2,
        overflow: 'auto',
        background: '#0c0a09',
        padding: '12px 8px 16px',
      }}
    >
      <button
        type="button"
        onClick={() => setOpen(false)}
        style={{
          margin: '0 8px 8px',
          border: 0,
          background: 'transparent',
          color: '#a8a29e',
          cursor: 'pointer',
          fontSize: 14,
        }}
      >
        Back
      </button>
      <div style={{ display: 'flex', gap: 16, margin: '0 8px 12px' }}>
        {['thirdweb', 'circle'].map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => setProvider(id)}
            style={{
              border: 0,
              borderBottom: provider === id ? '2px solid #fafaf9' : '2px solid transparent',
              background: 'transparent',
              color: provider === id ? '#fafaf9' : '#a8a29e',
              cursor: 'pointer',
              fontSize: 14,
              padding: '4px 0',
            }}
          >
            {id === 'thirdweb' ? 'Thirdweb' : 'Circle'}
          </button>
        ))}
      </div>
      {provider === 'thirdweb' ? (
        <SwapPanelBoundary>
          <SwapWidget
            client={client}
            theme="dark"
            showThirdwebBranding={false}
            persistTokenSelections={false}
            prefill={sellChainId ? { sellToken: { chainId: sellChainId } } : undefined}
            onSuccess={() => setOpen(false)}
            onCancel={() => setOpen(false)}
          />
        </SwapPanelBoundary>
      ) : (
        <CircleSwapForm
          wallet={wallet}
          client={client}
          fromChainId={fromChainId}
          toChainId={toChainId}
          setFromChainId={setFromChainId}
          setToChainId={setToChainId}
          amount={amount}
          setAmount={setAmount}
          status={circleStatus}
          setStatus={setCircleStatus}
          busy={circleBusy}
          setBusy={setCircleBusy}
        />
      )}
    </div>
  )

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          width: '100%',
          margin: 0,
          padding: '12px 8px',
          border: 0,
          borderRadius: 8,
          background: 'transparent',
          color: 'inherit',
          fontSize: 16,
          textAlign: 'left',
          cursor: 'pointer',
        }}
      >
        <span aria-hidden="true" style={{ fontSize: 18, width: 24, textAlign: 'center' }}>⇄</span>
        Swap
      </button>
      {open && host ? createPortal(swap, host) : null}
      {open && !host ? swap : null}
    </>
  )
}

function formatAssetAmount(amount) {
  const value = Number(amount)
  if (!Number.isFinite(value)) return ''
  if (value === 0) return '0'
  return value.toFixed(8).replace(/0+$/, '').replace(/\.$/, '')
}

function transferGroups(rows) {
  const groups = []
  const index = new Map()
  for (const row of rows) {
    let group = index.get(row.chainId)
    if (!group) {
      group = { id: row.chainId, name: row.chainName || 'Network', rows: [] }
      index.set(row.chainId, group)
      groups.push(group)
    }
    group.rows.push(row)
  }
  return groups
}

function WalletLedger({ client, address, mode, onBack }) {
  const [transfers, setTransfers] = useState(null)
  const [assets, setAssets] = useState(null)
  const [prices, setPrices] = useState({})

  useEffect(() => {
    let cancel = false
    const pull = () => {
      if (mode === 'transactions') {
        loadReceivedTransfers(address).then((rows) => {
          if (!cancel) setTransfers(rows)
        })
        return
      }
      const ids = new Set([...FUNDED_SCAN_CHAIN_IDS, 84532])
      const chains = getWalletChainCatalog().filter((chain) => ids.has(chain.id) && chain.id !== studioSolana.id)
      Promise.all(chains.map((chain) => readChainAssets(client, address, chain))).then((groups) => {
        if (!cancel) setAssets(groups.flat())
      })
    }
    pull()
    const timer = window.setInterval(pull, 15000)
    const onWake = () => {
      if (document.visibilityState === 'visible') pull()
    }
    window.addEventListener('focus', onWake)
    document.addEventListener('visibilitychange', onWake)
    return () => {
      cancel = true
      window.clearInterval(timer)
      window.removeEventListener('focus', onWake)
      document.removeEventListener('visibilitychange', onWake)
    }
  }, [address, client, mode])

  useEffect(() => {
    if (mode !== 'assets') return undefined
    let cancel = false
    const pull = () => {
      loadNativeUsdPrices().then((next) => {
        if (!cancel) setPrices(next)
      })
    }
    pull()
    const timer = setInterval(pull, nativePriceIntervalMs())
    return () => {
      cancel = true
      clearInterval(timer)
    }
  }, [mode])

  const title = mode === 'transactions' ? 'Transactions' : 'Assets'
  const waiting = mode === 'transactions' ? transfers == null : assets == null
  return (
    <div style={{ position: 'absolute', inset: 0, zIndex: 2, overflow: 'auto', background: '#0c0a09', color: '#fafaf9', padding: '16px 16px 20px' }}>
      <button
        type="button"
        onClick={onBack}
        style={{ border: 0, background: 'transparent', color: '#a8a29e', cursor: 'pointer', fontSize: 14, marginBottom: 12 }}
      >
        Back
      </button>
      <div style={{ fontSize: 18, fontWeight: 600, marginBottom: 12 }}>{title}</div>
      {waiting ? <div style={{ color: '#a8a29e', fontSize: 14 }}>Loading…</div> : null}
      {mode === 'transactions' && transfers?.length ? transferGroups(transfers).map((group) => (
        <section key={group.id} style={{ marginTop: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: '#a8a29e' }}>{group.name}</div>
          {group.rows.map((row) => (
            <a
              key={row.id}
              href={row.url}
              target="_blank"
              rel="noreferrer"
              style={{ display: 'block', color: 'inherit', textDecoration: 'none', padding: '10px 0 10px 12px', borderTop: '1px solid #292524' }}
            >
              <div style={{ fontSize: 15 }}>Received {row.amount} {row.symbol}</div>
            </a>
          ))}
        </section>
      )) : null}
      {mode === 'transactions' && transfers && transfers.length === 0 ? (
        <div style={{ color: '#a8a29e', fontSize: 14 }}>No received transfers yet.</div>
      ) : null}
      {mode === 'assets' && assets?.length ? transferGroups(assets).map((group) => (
        <section key={group.id} style={{ marginTop: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: '#a8a29e' }}>{group.name}</div>
          {group.rows.map((row) => {
            const usdc = usdcEquivalentText(row.amount, row.symbol, prices)
            return (
              <div key={row.id} style={{ padding: '10px 0 10px 12px', borderTop: '1px solid #292524', fontSize: 15 }}>
                {formatAssetAmount(row.amount)} {row.symbol}
                {usdc ? <span style={{ color: '#a8a29e' }}> · ${usdc} USDC</span> : null}
              </div>
            )
          })}
        </section>
      )) : null}
      {mode === 'assets' && assets && assets.length === 0 ? (
        <div style={{ color: '#a8a29e', fontSize: 14 }}>No token balance on these networks yet.</div>
      ) : null}
    </div>
  )
}

/**
 * Official Thirdweb wallet. Crypto actions stay in its details modal:
 * networks, balances, icons, send, receive, buy, and swap.
 */
export default function ConnectWalletButton({ className = '' }) {
  const accountCtx = useContext(AccountContext)
  const clientId = getThirdwebClientId()
  const account = useActiveAccount()
  const wallet = useActiveWallet()
  const activeChain = useActiveWalletChain()
  const chainKey = studioChainKey(activeChain)

  const client = useMemo(() => {
    try {
      return clientId ? getThirdwebClient() : null
    } catch {
      return null
    }
  }, [clientId])
  const wallets = useMemo(() => getConnectWallets(), [])
  const chains = useMemo(() => getStudioWalletChains(), [])
  const [ledger, setLedger] = useState(null)
  const [ledgerHost, setLedgerHost] = useState(null)

  useEffect(() => {
    const onClick = (event) => {
      const element = event.target instanceof Element ? event.target : null
      if (!element) return
      const transactions = element.closest('.tw-view-transactions-button')
      const assets = element.closest('.tw-view-assets-button')
      if (!transactions && !assets) return
      const host = document.querySelector('.tw-modal__wallet-details')
      if (!host) return
      event.preventDefault()
      event.stopPropagation()
      setLedgerHost(host)
      setLedger(transactions ? 'transactions' : 'assets')
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [])

  useEffect(() => {
    setPaymentWallet(wallet || null)
  }, [wallet])

  useEffect(() => {
    if (!accountCtx) return
    if (account?.address) {
      accountCtx.setWalletAddress?.(account.address)
      accountCtx.setConnected?.(true)
      accountCtx.setChain?.(chainKey)
      accountCtx.setWalletType?.('thirdweb-inapp')
    } else {
      accountCtx.setWalletAddress?.(null)
      accountCtx.setConnected?.(false)
      accountCtx.setChain?.(null)
    }
  }, [account?.address, accountCtx, chainKey])

  if (!clientId || !client) {
    return (
      <span className={className} title="Set VITE_THIRDWEB_CLIENT_ID to enable wallet connect" style={{ opacity: 0.65, fontSize: 12, whiteSpace: 'nowrap' }}>
        Wallet off
      </span>
    )
  }

  return (
    <div className={className} style={{ display: 'inline-flex', alignItems: 'center' }}>
      <ConnectButton
        client={client}
        chains={chains}
        wallets={wallets}
        connectModal={{ size: 'compact', title: 'Connect' }}
        detailsButton={{
          connectedAccountName: <WalletButtonName />,
        }}
        detailsModal={{
          footer: () => <WalletSwapEntry client={client} />,
          networkSelector: {
            renderChain: (props) => <WalletNetworkRow chain={props.chain} />,
          },
        }}
      />
      {ledger && ledgerHost && account?.address ? createPortal(
        <WalletLedger
          address={account.address}
          client={client}
          mode={ledger}
          onBack={() => setLedger(null)}
        />,
        ledgerHost,
      ) : null}
    </div>
  )
}
