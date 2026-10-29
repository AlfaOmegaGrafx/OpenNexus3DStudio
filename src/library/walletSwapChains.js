import { USDC_BY_CHAIN_ID } from './walletFundedNetworks.js'
import { getStudioWalletChains, studioSolana } from './thirdwebClient.js'

/**
 * Swap chain and token pickers ask https://bridge.thirdweb.com/v1/chains and /v1/tokens.
 * That service answers 401 for this project's client id, so both lists stay empty.
 * While the swap panel is open, a rejected response is replaced with the wallet's
 * networks, and each network's native coin plus Circle USDC where we know it.
 */

const NATIVE_TOKEN_ADDRESS = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'

function requestUrl(input) {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.href
  if (typeof Request !== 'undefined' && input instanceof Request) return input.url
  return ''
}

function requestMethod(input, init) {
  const method = init?.method || (typeof Request !== 'undefined' && input instanceof Request ? input.method : 'GET')
  return String(method || 'GET').toUpperCase()
}

function fallbackBody(url) {
  if (url.includes('bridge.thirdweb.com/v1/chains')) return studioSwapChains()
  if (url.includes('bridge.thirdweb.com/v1/tokens')) return studioSwapTokens(url)
  return null
}

function withPrices(token) {
  if (!token || typeof token !== 'object') return token
  const usd = Number(token.priceUsd)
  const priced = Number.isFinite(usd) ? usd : Number(token.prices?.USD) || 0
  return { ...token, prices: { ...(token.prices || {}), USD: priced } }
}

/** Token lists asked with includePrices=false omit prices. The swap row then reads prices.USD and throws. */
export function tokensForSwapResponse(body, url) {
  const rows = Array.isArray(body?.data)
    ? body.data
    : body?.data && typeof body.data === 'object'
      ? [body.data]
      : []
  const priced = rows.map(withPrices).filter((token) => token && token.address)
  if (priced.length > 0) return priced
  const fallback = fallbackBody(url)
  return Array.isArray(fallback) && fallback.length ? fallback : null
}

function jsonData(data) {
  return new Response(JSON.stringify({ data }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

function chainById(chainId) {
  return studioSwapChains().find((chain) => chain.chainId === Number(chainId))
}

function tokenRecord(chainId, address, symbol, name, decimals, usd) {
  return {
    chainId: Number(chainId),
    address,
    decimals,
    symbol,
    name,
    iconUri: '',
    priceUsd: usd,
    prices: { USD: usd },
  }
}

export function studioSwapTokens(urlString) {
  const url = new URL(urlString, 'https://bridge.thirdweb.com')
  const chainId = url.searchParams.get('chainId')
  const tokenAddress = (url.searchParams.get('tokenAddress') || '').toLowerCase()
  const query = (url.searchParams.get('query') || url.searchParams.get('symbol') || url.searchParams.get('name') || '').toLowerCase()
  const limit = Number(url.searchParams.get('limit') || 100)
  const offset = Number(url.searchParams.get('offset') || 0)
  const chains = chainId ? [chainById(chainId)].filter(Boolean) : studioSwapChains()
  const rows = []
  for (const chain of chains) {
    rows.push(tokenRecord(
      chain.chainId,
      NATIVE_TOKEN_ADDRESS,
      chain.nativeCurrency.symbol,
      chain.nativeCurrency.name,
      chain.nativeCurrency.decimals,
      0,
    ))
    const usdc = USDC_BY_CHAIN_ID[chain.chainId]
    if (usdc) {
      rows.push(tokenRecord(chain.chainId, usdc, 'USDC', 'USD Coin', 6, 1))
    }
  }
  const filtered = rows.filter((token) => {
    if (tokenAddress && token.address.toLowerCase() !== tokenAddress) return false
    if (!query) return true
    return token.symbol.toLowerCase().includes(query) || token.name.toLowerCase().includes(query)
  })
  const start = Number.isFinite(offset) && offset > 0 ? offset : 0
  const end = Number.isFinite(limit) && limit > 0 ? start + limit : undefined
  return filtered.slice(start, end)
}

export function studioSwapChains() {
  return getStudioWalletChains()
    .filter((chain) => chain.id !== studioSolana.id)
    .map((chain) => ({
      chainId: chain.id,
      name: chain.name,
      icon: chain.icon?.url || '',
      nativeCurrency: {
        name: chain.nativeCurrency?.name || chain.nativeCurrency?.symbol || 'ETH',
        symbol: chain.nativeCurrency?.symbol || 'ETH',
        decimals: chain.nativeCurrency?.decimals ?? 18,
      },
    }))
}

let holders = 0
let originalFetch = null

export function holdStudioSwapChains() {
  holders += 1
  if (holders === 1 && typeof window !== 'undefined') {
    originalFetch = window.fetch.bind(window)
    window.fetch = async (input, init) => {
      const response = await originalFetch(input, init)
      const url = requestUrl(input)
      const method = requestMethod(input, init)
      if (method !== 'GET') return response
      const tokens = url.includes('bridge.thirdweb.com/v1/tokens')
      const chains = url.includes('bridge.thirdweb.com/v1/chains')
      if (!tokens && !chains) return response
      if (!response.ok) {
        const data = fallbackBody(url)
        return data ? jsonData(data) : response
      }
      if (!tokens) return response
      let body = null
      try {
        body = await response.clone().json()
      } catch {
        body = null
      }
      const data = tokensForSwapResponse(body, url)
      return data ? jsonData(data) : response
    }
  }
  return function releaseStudioSwapChains() {
    holders = Math.max(0, holders - 1)
    if (holders === 0 && originalFetch) {
      window.fetch = originalFetch
      originalFetch = null
    }
  }
}
