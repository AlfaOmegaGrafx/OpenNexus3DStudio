/**
 * USDC value of a native balance.
 * One Chainlink read per asset, from that network's public RPC.
 * ETH is one price for every ETH chain. POL is one price for Polygon.
 * USDC is one-to-one. These calls do not use the Thirdweb RPC quota.
 */

const PRICE_INTERVAL_MS = 60 * 1000
const LATEST_ROUND_DATA = '0xfeaf968c'

const FEEDS = [
  {
    key: 'ETH',
    feed: '0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419',
    rpcs: ['https://cloudflare-eth.com', 'https://ethereum.publicnode.com'],
  },
  {
    key: 'POL',
    feed: '0xAB594600376Ec9fD91F8e885dADF0CE036862dE0',
    rpcs: ['https://polygon-rpc.com', 'https://polygon-bor-rpc.publicnode.com'],
  },
]

let cached = { at: 0, prices: {} }
let inflight = null

function decodeAnswer(hex) {
  if (typeof hex !== 'string' || hex.length < 2 + 128) return null
  let value = BigInt(`0x${hex.slice(2 + 64, 2 + 128)}`)
  if (value >= 1n << 255n) value -= 1n << 256n
  if (value <= 0n) return null
  return Number(value) / 1e8
}

async function readFeed(rpc, feed) {
  const response = await fetch(rpc, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'eth_call',
      params: [{ to: feed, data: LATEST_ROUND_DATA }, 'latest'],
    }),
  })
  if (!response.ok) throw new Error(`${rpc} returned ${response.status}`)
  const body = await response.json()
  const price = decodeAnswer(body?.result)
  if (price == null) throw new Error(body?.error?.message || 'empty price')
  return price
}

async function readFeedFromNetwork(item) {
  let lastError = null
  for (const rpc of item.rpcs) {
    try {
      return await readFeed(rpc, item.feed)
    } catch (error) {
      lastError = error
    }
  }
  throw lastError
}

export function nativePriceIntervalMs() {
  return PRICE_INTERVAL_MS
}

/** Cached Chainlink prices. A fresh read happens at most once a minute. */
export function loadNativeUsdPrices() {
  if (cached.at && Date.now() - cached.at < PRICE_INTERVAL_MS) return Promise.resolve(cached.prices)
  if (inflight) return inflight
  inflight = Promise.all(FEEDS.map(async (item) => {
    try {
      return [item.key, await readFeedFromNetwork(item)]
    } catch (error) {
      console.error('Wallet price read failed', item.key, error)
      return [item.key, cached.prices[item.key] ?? null]
    }
  })).then((rows) => {
    const prices = { ...cached.prices }
    for (const [key, price] of rows) {
      if (price > 0) prices[key] = price
    }
    cached = { at: Date.now(), prices }
    return prices
  }).finally(() => {
    inflight = null
  })
  return inflight
}

export function usdcEquivalentText(amount, symbol, prices) {
  const key = String(symbol || '').toUpperCase()
  if (key === 'USDC') return ''
  const price = key === 'ETH' ? prices?.ETH : (key === 'POL' || key === 'MATIC' ? prices?.POL : null)
  const quantity = Number(amount)
  if (!(price > 0) || !(quantity > 0)) return ''
  const value = quantity * price
  const digits = value >= 1 ? 2 : 4
  return value.toFixed(digits).replace(/0+$/, '').replace(/\.$/, '')
}
