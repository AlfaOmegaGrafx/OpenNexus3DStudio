import * as chainExports from 'thirdweb/chains'
import { getWalletBalance } from 'thirdweb/wallets'
import { studioSolana } from './thirdwebClient.js'

const STORAGE_PREFIX = 'opennexus.wallet.fundedNetworks.'

/** Chains checked on connect so a funded network is remembered after the first balance read. */
export const FUNDED_SCAN_CHAIN_IDS = Object.freeze([1, 8453, 137, 10, 11155111, 80002])

const LOCAL_DEV_CHAIN_IDS = new Set([1337, 31337])

function chainSymbol(chain) {
  return chain?.nativeCurrency?.symbol || 'ETH'
}

export function formatFundAmount(amount, symbol) {
  const value = Number(amount)
  if (!Number.isFinite(value)) return ''
  if (value === 0) return `0 ${symbol || ''}`.trim()
  const digits = value >= 1 ? 4 : 8
  const text = value.toFixed(digits).replace(/0+$/, '').replace(/\.$/, '')
  return `${text} ${symbol || ''}`.trim()
}

/** Named chains shipped with this Thirdweb build, plus Solana. */
export function getWalletChainCatalog() {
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

export function readFundedNetworks(address) {
  if (!address || typeof localStorage === 'undefined') return []
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_PREFIX + address.toLowerCase()) || '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.filter((row) => row && Number(row.amount) > 0 && row.id != null)
  } catch {
    return []
  }
}

export function writeFundedNetworks(address, rows) {
  if (!address || typeof localStorage === 'undefined') return
  const funded = (rows || []).filter((row) => row && Number(row.amount) > 0)
  localStorage.setItem(STORAGE_PREFIX + address.toLowerCase(), JSON.stringify(funded))
}

export function mergeFundedRows(previous, updates) {
  const map = new Map((previous || []).map((row) => [Number(row.id), row]))
  for (const update of updates || []) {
    if (!update || update.id == null) continue
    if (Number(update.amount) > 0) map.set(Number(update.id), update)
    else map.delete(Number(update.id))
  }
  return [...map.values()]
}

/** Circle-issued USDC on the networks this wallet already checks. */
export const USDC_BY_CHAIN_ID = Object.freeze({
  1: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
  8453: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  84532: '0x036CbD53842c5426634e7929541eC2318f3dCF7e',
  137: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359',
  10: '0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85',
  11155111: '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238',
  // Circle USDC on Polygon Amoy. Confirmed by the 20 USDC transfer
  // 0x2dff495faaffed72edb35cc5a0f66607f8bc144cdc594504782e82ef0d01bd40.
  80002: '0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582',
})

/** Public RPCs for networks whose Thirdweb chain record has no working RPC. */
const PUBLIC_RPC_BY_CHAIN_ID = Object.freeze({
  80002: 'https://polygon-amoy-bor-rpc.publicnode.com',
})

export function formatRawTokenAmount(raw, decimals = 6) {
  let value
  try {
    value = typeof raw === 'bigint' ? raw : BigInt(raw)
  } catch {
    return ''
  }
  if (value < 0n) return ''
  const places = Number(decimals)
  const safe = Number.isFinite(places) && places >= 0 && places <= 36 ? places : 6
  const base = 10n ** BigInt(safe)
  const whole = value / base
  const fraction = (value % base).toString().padStart(safe, '0').replace(/0+$/, '')
  return fraction ? `${whole}.${fraction}` : `${whole}`
}

async function rpcCall(rpc, method, params) {
  const response = await fetch(rpc, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  if (!response.ok) throw new Error(`${method} returned ${response.status}`)
  const body = await response.json()
  if (body.error) throw new Error(body.error.message || method)
  return body.result
}

async function readPublicToken(rpc, tokenAddress, holder, decimals, symbol) {
  const data = `0x70a08231${holder.toLowerCase().replace(/^0x/, '').padStart(64, '0')}`
  const result = await rpcCall(rpc, 'eth_call', [{ to: tokenAddress, data }, 'latest'])
  const displayValue = formatRawTokenAmount(result, decimals)
  return { displayValue, symbol }
}

function fundRow(chain, balance, fallbackSymbol) {
  const amount = Number(balance?.displayValue)
  const symbol = balance?.symbol || fallbackSymbol
  return {
    id: `${chain.id}:${symbol}`,
    chainId: chain.id,
    chainName: chain.name,
    name: chain.name,
    symbol,
    amount: Number.isFinite(amount) ? amount : 0,
  }
}

export async function readNativeFund(client, address, chain) {
  const balance = await getWalletBalance({ address, client, chain })
  return fundRow(chain, balance, chainSymbol(chain))
}

export async function readChainAssets(client, address, chain) {
  const rows = []
  try {
    const native = await readNativeFund(client, address, chain)
    if (native.amount > 0) rows.push(native)
  } catch (error) {
    console.error('Wallet asset read failed', chain?.name, error)
  }
  const usdc = USDC_BY_CHAIN_ID[chain?.id]
  if (!usdc) return rows
  const rpc = PUBLIC_RPC_BY_CHAIN_ID[chain.id]
  try {
    const balance = rpc
      ? await readPublicToken(rpc, usdc, address, 6, 'USDC')
      : await getWalletBalance({
        address,
        client,
        chain,
        tokenAddress: usdc,
      })
    const row = fundRow(chain, balance, 'USDC')
    if (row.amount > 0) rows.push(row)
  } catch (error) {
    console.error('Wallet USDC read failed', chain?.name, error)
  }
  return rows
}

/** Public gateway. Thirdweb's own image host answers 401 for these chain icons. */
const ICON_GATEWAY = 'https://gateway.pinata.cloud/ipfs/'
const ETH_TOKEN_ICON = 'ipfs://QmcxZHpyJa8T4i63xqjPYrZ6tKrt55tZJpbXcjSDKuKaf9/ethereum/512.png'
const SOLANA_ICON = 'https://cdn.jsdelivr.net/gh/trustwallet/assets@master/blockchains/solana/info/logo.png'

const iconCache = new Map()

export function httpIconFromIpfs(uri) {
  if (!uri) return ''
  if (uri.startsWith('http://') || uri.startsWith('https://')) return uri
  if (uri.startsWith('ipfs://')) return ICON_GATEWAY + uri.slice('ipfs://'.length)
  return ''
}

export function solanaIconSet() {
  return { chainIcon: SOLANA_ICON, tokenIcon: SOLANA_ICON, symbol: 'SOL' }
}

/** Chain logo from the network record, plus the native token logo. */
export async function loadChainIconSet(chainId) {
  if (iconCache.has(chainId)) return iconCache.get(chainId)
  const pending = (async () => {
    const response = await fetch(`https://api.thirdweb.com/v1/chains/${chainId}`)
    if (!response.ok) throw new Error(`Chain icon metadata ${chainId} returned ${response.status}`)
    const body = await response.json()
    const data = body?.data || {}
    const chainIcon = httpIconFromIpfs(data.icon?.url)
    const symbol = data.nativeCurrency?.symbol || ''
    const tokenIcon = symbol === 'ETH' ? httpIconFromIpfs(ETH_TOKEN_ICON) : chainIcon
    return { chainIcon, tokenIcon, symbol }
  })()
  iconCache.set(chainId, pending)
  try {
    return await pending
  } catch (error) {
    iconCache.delete(chainId)
    throw error
  }
}
