/**
 * Received transfers for the wallet modal.
 * The built-in Transactions screen asks Thirdweb Insight, and this project's
 * key is not allowed to use Insight, so that list stays empty.
 * These explorers publish the same incoming transfers and allow browser reads.
 */

const RECEIVE_SOURCES = [
  { chainId: 1, symbol: 'ETH', name: 'Ethereum', api: 'https://eth.blockscout.com/api', txUrl: 'https://eth.blockscout.com/tx/' },
  { chainId: 8453, symbol: 'ETH', name: 'Base', api: 'https://base.blockscout.com/api', txUrl: 'https://base.blockscout.com/tx/' },
  { chainId: 137, symbol: 'POL', name: 'Polygon', api: 'https://polygon.blockscout.com/api', txUrl: 'https://polygon.blockscout.com/tx/' },
  { chainId: 10, symbol: 'ETH', name: 'OP Mainnet', api: 'https://explorer.optimism.io/api', txUrl: 'https://explorer.optimism.io/tx/' },
  { chainId: 11155111, symbol: 'ETH', name: 'Sepolia', api: 'https://eth-sepolia.blockscout.com/api', txUrl: 'https://eth-sepolia.blockscout.com/tx/' },
  { chainId: 84532, symbol: 'ETH', name: 'Base Sepolia', api: 'https://base-sepolia.blockscout.com/api', txUrl: 'https://base-sepolia.blockscout.com/tx/' },
  {
    chainId: 80002,
    symbol: 'POL',
    name: 'Polygon Amoy',
    txUrl: 'https://amoy.polygonscan.com/tx/',
    rpc: 'https://polygon-amoy-bor-rpc.publicnode.com',
    tokens: [
      { address: '0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582', symbol: 'USDC', decimals: 6 },
    ],
  },
]

export function receiveSources() {
  return RECEIVE_SOURCES
}

function formatUnits(raw, decimals) {
  let value
  try {
    value = BigInt(raw || '0')
  } catch {
    return ''
  }
  if (value <= 0n) return ''
  const places = Number(decimals)
  const safePlaces = Number.isFinite(places) && places >= 0 && places <= 36 ? places : 18
  const base = 10n ** BigInt(safePlaces)
  const whole = value / base
  const fraction = (value % base).toString().padStart(safePlaces, '0').replace(/0+$/, '')
  const text = fraction ? `${whole}.${fraction.slice(0, 8)}` : `${whole}`
  return text
}

async function readExplorerRows(source, address, action) {
  const url = `${source.api}?module=account&action=${action}&address=${address}&sort=desc&page=1&offset=20`
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${source.name} ${action} returned ${response.status}`)
  const body = await response.json()
  return Array.isArray(body?.result) ? body.result : []
}

function rowDecimals(row) {
  const raw = row?.tokenDecimal
  if (raw === undefined || raw === null || String(raw).trim() === '') return 18
  const places = Number(raw)
  if (!Number.isFinite(places) || places < 0 || places > 36) return 18
  return places
}

function compactSymbol(symbol) {
  return String(symbol || '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase()
}

function receivedRow(source, row, address, kind) {
  const to = String(row?.to || '').toLowerCase()
  if (to !== address.toLowerCase()) return null
  if (row.isError === '1' || row.isError === 1) return null
  const hash = row.hash || row.transactionHash
  const tokenSymbol = String(row?.tokenSymbol || '').trim()
  if (kind === 'token' && (!tokenSymbol || compactSymbol(tokenSymbol) === compactSymbol(source.symbol))) return null
  const symbol = tokenSymbol || source.symbol
  const amount = formatUnits(row.value, rowDecimals(row))
  if (!amount || !hash) return null
  const url = `${source.txUrl}${hash}`
  return {
    id: url.toLowerCase(),
    hash,
    chainId: source.chainId,
    chainName: source.name,
    symbol,
    amount,
    url,
    time: Number(row.timeStamp) || 0,
  }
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

/** Recent incoming token transfers from the chain itself. Amoy has no Blockscout API. */
async function readRpcTokenReceipts(source, address) {
  const headHex = await rpcCall(source.rpc, 'eth_blockNumber', [])
  const head = Number.parseInt(headHex, 16)
  if (!Number.isFinite(head)) return []
  const topicTo = `0x${address.toLowerCase().replace(/^0x/, '').padStart(64, '0')}`
  const rows = []
  const span = 9000
  const oldest = Math.max(0, head - 100000)
  for (const token of source.tokens || []) {
    const logs = []
    for (let end = head; end >= oldest; end -= span) {
      const start = Math.max(oldest, end - span + 1)
      const page = await rpcCall(source.rpc, 'eth_getLogs', [{
        fromBlock: `0x${start.toString(16)}`,
        toBlock: `0x${end.toString(16)}`,
        address: token.address,
        topics: [
          '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef',
          null,
          topicTo,
        ],
      }])
      if (Array.isArray(page)) logs.push(...page)
      if (start === oldest) break
    }
    for (const log of logs) {
      const amount = formatUnits(log.data, token.decimals)
      const hash = log.transactionHash
      if (!amount || !hash) continue
      const url = `${source.txUrl}${hash}`
      rows.push({
        id: url.toLowerCase(),
        hash,
        chainId: source.chainId,
        chainName: source.name,
        symbol: token.symbol,
        amount,
        url,
        time: Number.parseInt(log.blockNumber, 16) || 0,
      })
    }
  }
  return rows
}

/** Incoming native and token transfers for the chains this wallet uses. */
export async function loadReceivedTransfers(address) {
  if (!address) return []
  const lists = await Promise.all(RECEIVE_SOURCES.map(async (source) => {
    if (source.rpc) {
      try {
        return await readRpcTokenReceipts(source, address)
      } catch (error) {
        console.error('Wallet receive history failed', source.name, error)
        return []
      }
    }
    const rows = []
    for (const action of ['txlist', 'txlistinternal', 'tokentx']) {
      try {
        const page = await readExplorerRows(source, address, action)
        for (const row of page) {
          const received = receivedRow(source, row, address, action === 'tokentx' ? 'token' : 'native')
          if (received) rows.push(received)
        }
      } catch (error) {
        console.error('Wallet receive history failed', source.name, action, error)
      }
    }
    return rows
  }))
  const seen = new Set()
  return lists.flat().filter((row) => {
    const key = String(row.url || '').toLowerCase()
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  }).sort((a, b) => b.time - a.time)
}
