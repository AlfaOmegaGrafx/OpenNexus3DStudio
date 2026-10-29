/**
 * Paid API helper for P0 x402 (Base first).
 * Uses thirdweb wrapFetchWithPayment when a wallet is connected.
 * Amounts / maxValue come from env only — never hardcode prices in source comments for chat.
 */
import { wrapFetchWithPayment } from 'thirdweb/x402'
import { getThirdwebClient, getThirdwebClientId } from './thirdwebClient.js'

/** @type {import('thirdweb/wallets').Wallet | null} */
let _paymentWallet = null

export function setPaymentWallet(wallet) {
  _paymentWallet = wallet || null
}

export function getPaymentWallet() {
  return _paymentWallet
}

function maxValueFromEnv() {
  const raw = import.meta.env.VITE_X402_MAX_VALUE_ATOMIC
  if (raw == null || raw === '') return undefined
  try {
    return BigInt(String(raw))
  } catch {
    return undefined
  }
}

/**
 * Fetch joins duplicate payment-required headers with a comma.
 * The 402 response used to send that header twice, and atob then rejects the pair.
 * @param {string|null|undefined} joined
 * @returns {string} one standard-base64 value, or '' when the header cannot be decoded
 */
export function singlePaymentRequiredValue(joined) {
  if (typeof joined !== 'string') return ''
  const comma = joined.indexOf(',')
  const first = (comma === -1 ? joined : joined.slice(0, comma)).trim()
  if (!first || first.length % 4 !== 0) return ''
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(first)) return ''
  return first
}

/**
 * The wallet client rejects a path in accepts[].resource. A full URL passes.
 * @param {object|null|undefined} body
 * @param {string} resourceUrl
 */
export function paymentAcceptsWithResourceUrl(body, resourceUrl) {
  if (!body || typeof body !== 'object' || !Array.isArray(body.accepts)) return body
  const accepts = body.accepts.map((item) => {
    if (!item || typeof item !== 'object') return item
    if (typeof item.resource === 'string' && /^https?:\/\//i.test(item.resource)) return item
    if (!resourceUrl) return item
    return { ...item, resource: resourceUrl }
  })
  return { ...body, accepts }
}

function absoluteRequestUrl(input) {
  const raw =
    typeof input === 'string' ? input : input && typeof input.url === 'string' ? input.url : ''
  if (!raw) return ''
  try {
    const base =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'http://127.0.0.1:7842'
    return new URL(raw, base).href.split('#')[0].split('?')[0]
  } catch {
    return ''
  }
}

function encodePaymentRequired(body) {
  try {
    return btoa(JSON.stringify(body))
  } catch {
    return ''
  }
}

/**
 * USDC atomic units (6 decimals) as a dollar amount, e.g. 400000 → "0.40".
 * @param {unknown} amount
 * @param {number} [decimals]
 * @returns {string}
 */
export function formatPaymentAmount(amount, decimals = 6) {
  const raw = String(amount ?? '').trim()
  if (!raw) return ''
  if (raw.includes('.')) return raw
  const places = Number.isInteger(decimals) && decimals >= 0 && decimals <= 18 ? decimals : 6
  try {
    const value = BigInt(raw)
    const scale = 10n ** BigInt(places)
    const whole = value / scale
    const frac = (value % scale).toString().padStart(places, '0')
    const shown = places > 2 ? frac.slice(0, 2) : frac.padEnd(2, '0')
    return `${whole}.${shown}`
  } catch {
    return raw
  }
}

/**
 * @param {object|null|undefined} body
 * @returns {string}
 */
/**
 * @param {object|null|undefined} body
 * @returns {{ atomic: string, asset: string, decimals: number, label: string }}
 */
export function paymentQuoteFromBody(body) {
  const accept = body?.accepts?.[0]
  if (!accept || typeof accept !== 'object') {
    return { atomic: '', asset: 'USDC', decimals: 6, label: '' }
  }
  const asset = String(accept.extra?.name || 'USDC').trim() || 'USDC'
  const decimalsRaw = Number(accept.extra?.decimals)
  const decimals = Number.isInteger(decimalsRaw) && decimalsRaw >= 0 && decimalsRaw <= 18
    ? decimalsRaw
    : 6
  const atomic = String(accept.maxAmountRequired ?? accept.amount ?? '').trim()
  const amount = formatPaymentAmount(atomic, decimals)
  return {
    atomic,
    asset,
    decimals,
    label: amount ? `${amount} ${asset}` : '',
  }
}

export function paymentChargeLabel(body) {
  return paymentQuoteFromBody(body).label
}

/**
 * @param {string} unitAtomic
 * @param {number} count
 * @param {number} [decimals]
 * @param {string} [asset]
 * @returns {{ each: string, total: string, asset: string, count: number, text: string } | null}
 */
export function meshBatchChargeSummary(unitAtomic, count, decimals = 6, asset = 'USDC') {
  const n = Number(count)
  const raw = String(unitAtomic ?? '').trim()
  if (!Number.isInteger(n) || n < 1 || !raw || raw.includes('.')) return null
  let totalAtomic = ''
  try {
    totalAtomic = (BigInt(raw) * BigInt(n)).toString()
  } catch {
    return null
  }
  const each = formatPaymentAmount(raw, decimals)
  const total = formatPaymentAmount(totalAtomic, decimals)
  if (!each || !total) return null
  const name = String(asset || 'USDC').trim() || 'USDC'
  return {
    each,
    total,
    asset: name,
    count: n,
    text: `${n} meshes × ${each} ${name} = ${total} ${name}`,
  }
}

let meshChargeSession = null

export function beginMeshChargeSession(plan) {
  const left = Number(plan?.left ?? plan)
  const selected = Number(plan?.selectedClothingLeft)
  meshChargeSession = {
    left: Number.isInteger(left) && left > 0 ? left : 0,
    selectedClothingLeft: Number.isInteger(selected) && selected > 0 ? selected : 0,
    batched: false,
    clothingBatched: false,
    unitAtomic: '',
    asset: '',
    pending: null,
  }
}

export function setPendingMeshCharge(pending) {
  if (!meshChargeSession) return
  meshChargeSession.pending = pending && typeof pending === 'object' ? pending : null
}

function clearPendingMeshCharge() {
  if (meshChargeSession) meshChargeSession.pending = null
}

export function endMeshChargeSession() {
  meshChargeSession = null
}

function copyMeshChargeSession(session) {
  return {
    left: session.left || 0,
    selectedClothingLeft: session.selectedClothingLeft || 0,
    batched: Boolean(session.batched),
    clothingBatched: Boolean(session.clothingBatched),
    unitAtomic: session.unitAtomic || '',
    asset: session.asset || '',
    pending: session.pending || null,
  }
}

function consumeMeshCharge(next, quote) {
  next.left = Math.max(0, next.left - 1)
  if (quote?.pendingKind === 'clothing' && quote?.pendingSelected) {
    next.selectedClothingLeft = Math.max(0, next.selectedClothingLeft - 1)
  }
}

/**
 * @param {object|null} session
 * @param {{ atomic?: string, asset?: string, pendingKind?: string, pendingSelected?: boolean }} quote
 * @param {'consume'|'batch'|'one'|'clothing'|'reset-batch'} choice
 */
export function reduceMeshChargeSession(session, quote, choice) {
  if (!session) return null
  const next = copyMeshChargeSession(session)
  if (choice === 'consume') {
    consumeMeshCharge(next, quote)
    return next
  }
  if (choice === 'batch') {
    next.batched = true
    next.clothingBatched = false
    next.unitAtomic = String(quote?.atomic || '')
    next.asset = String(quote?.asset || '')
    consumeMeshCharge(next, quote)
    return next
  }
  if (choice === 'clothing') {
    next.clothingBatched = true
    next.batched = false
    next.unitAtomic = String(quote?.atomic || '')
    next.asset = String(quote?.asset || '')
    if (quote?.pendingKind === 'clothing' && quote?.pendingSelected) {
      consumeMeshCharge(next, quote)
    }
    return next
  }
  if (choice === 'one') {
    next.batched = false
    consumeMeshCharge(next, quote)
    return next
  }
  if (choice === 'reset-batch') {
    next.batched = false
    next.clothingBatched = false
    next.unitAtomic = ''
    next.asset = ''
    return next
  }
  return next
}

export function meshChargeBatchCovers(session, quote) {
  return Boolean(
    session?.batched &&
      session.left > 0 &&
      session.unitAtomic &&
      session.unitAtomic === String(quote?.atomic || '') &&
      session.asset === String(quote?.asset || ''),
  )
}

export function meshChargeClothingBatchCovers(session, quote) {
  return Boolean(
    session?.clothingBatched &&
      !session?.batched &&
      session.selectedClothingLeft > 0 &&
      (quote?.pendingKind || session?.pending?.kind) === 'clothing' &&
      (quote?.pendingSelected ?? session?.pending?.selected) &&
      session.unitAtomic &&
      session.unitAtomic === String(quote?.atomic || '') &&
      session.asset === String(quote?.asset || ''),
  )
}

function chargeDeclinedError() {
  const err = new Error('Charge declined before payment.')
  err.code = 'charge_declined'
  return err
}

function chargeButton(label, onClick, primary) {
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = label
  Object.assign(button.style, {
    font: 'inherit',
    fontWeight: '600',
    padding: '8px 12px',
    borderRadius: '4px',
    border: '1px solid #555',
    background: primary ? '#f0b429' : '#242424',
    color: primary ? '#1a1404' : '#f2f2f2',
    cursor: 'pointer',
  })
  button.addEventListener('click', onClick)
  return button
}

function askMeshChargeChoice(quote, session) {
  const runSummary = meshBatchChargeSummary(quote.atomic, session?.left, quote.decimals, quote.asset)
  const clothingSummary = meshBatchChargeSummary(
    quote.atomic,
    session?.selectedClothingLeft,
    quote.decimals,
    quote.asset,
  )
  const sameGroup = Boolean(
    runSummary && clothingSummary && runSummary.count === clothingSummary.count,
  )
  const showRun = Boolean(runSummary && runSummary.count > 1 && !sameGroup)
  const showClothing = Boolean(clothingSummary && clothingSummary.count > 0 && (sameGroup ? clothingSummary.count > 1 : true))
  const price = quote.label || 'a USDC payment'
  return new Promise((resolve) => {
    if (typeof document === 'undefined' || (!showRun && !showClothing)) {
      resolve('decline')
      return
    }
    const root = document.createElement('div')
    Object.assign(root.style, {
      position: 'fixed',
      inset: '0',
      zIndex: '100000',
      background: 'rgba(0,0,0,0.55)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '24px',
    })
    const panel = document.createElement('div')
    panel.setAttribute('role', 'dialog')
    panel.setAttribute('aria-modal', 'true')
    panel.setAttribute('aria-labelledby', 'mesh-charge-title')
    Object.assign(panel.style, {
      width: 'min(480px, 100%)',
      background: '#161616',
      color: '#f2f2f2',
      border: '1px solid #3a3a3a',
      padding: '20px',
      font: 'inherit',
    })
    const title = document.createElement('h2')
    title.id = 'mesh-charge-title'
    title.textContent = `This mesh charges ${price}.`
    Object.assign(title.style, { margin: '0 0 8px', font: 'inherit', fontSize: '16px', fontWeight: '600' })
    const detail = document.createElement('p')
    const parts = []
    if (showRun) parts.push(`This run includes ${runSummary.count} mesh charges. ${runSummary.text}.`)
    if (showClothing) parts.push(`Selected clothing accessories: ${clothingSummary.text}.`)
    parts.push('Each mesh settles on its own.')
    detail.textContent = parts.join(' ')
    Object.assign(detail.style, { margin: '0 0 16px', fontWeight: '500' })
    const row = document.createElement('div')
    Object.assign(row.style, { display: 'flex', gap: '8px', flexWrap: 'wrap' })
    const finish = (choice) => {
      document.removeEventListener('keydown', onKey)
      root.remove()
      resolve(choice)
    }
    const onKey = (event) => {
      if (event.key === 'Escape') finish('decline')
    }
    document.addEventListener('keydown', onKey)
    const buttons = [chargeButton('This charge only', () => finish('one'), false)]
    if (showRun) {
      buttons.push(chargeButton(`Batch charge ${runSummary.total} ${runSummary.asset}`, () => finish('batch'), true))
    }
    if (showClothing) {
      buttons.push(
        chargeButton(
          `Batch selected clothing ${clothingSummary.total} ${clothingSummary.asset}`,
          () => finish('clothing'),
          !showRun,
        ),
      )
    }
    buttons.push(chargeButton('Cancel', () => finish('decline'), false))
    row.append(...buttons)
    panel.append(title, detail, row)
    root.append(panel)
    document.body.append(root)
    row.lastChild?.focus()
  })
}

/**
 * @param {{ atomic: string, asset: string, decimals: number, label: string }} quote
 * @returns {Promise<boolean>}
 */
function confirmThisCharge(quote) {
  const ask = typeof window !== 'undefined' ? window.confirm : null
  if (typeof ask !== 'function') return false
  const price = quote.label || 'a USDC payment'
  return ask(`This charges ${price}. Accept the charge?`)
}

async function acceptCharge(quote) {
  const pending = meshChargeSession?.pending || null
  const quoted = {
    ...quote,
    pendingKind: pending?.kind || '',
    pendingSelected: Boolean(pending?.selected),
  }
  if (meshChargeBatchCovers(meshChargeSession, quoted)) {
    meshChargeSession = reduceMeshChargeSession(meshChargeSession, quoted, 'consume')
    clearPendingMeshCharge()
    return true
  }
  if (meshChargeClothingBatchCovers(meshChargeSession, quoted)) {
    meshChargeSession = reduceMeshChargeSession(meshChargeSession, quoted, 'consume')
    clearPendingMeshCharge()
    return true
  }
  const clothingQuoteChanged = Boolean(
    meshChargeSession?.clothingBatched &&
      quoted.pendingKind === 'clothing' &&
      quoted.pendingSelected,
  )
  if (meshChargeSession?.batched || clothingQuoteChanged) {
    meshChargeSession = reduceMeshChargeSession(meshChargeSession, quoted, 'reset-batch')
  }
  const ahead = (meshChargeSession?.left || 0) > 1 && quote.atomic
  if (ahead) {
    const choice = await askMeshChargeChoice(quoted, meshChargeSession)
    if (choice === 'batch') {
      meshChargeSession = reduceMeshChargeSession(meshChargeSession, quoted, 'batch')
      clearPendingMeshCharge()
      return true
    }
    if (choice === 'clothing') {
      meshChargeSession = reduceMeshChargeSession(meshChargeSession, quoted, 'clothing')
      const covered = quoted.pendingKind === 'clothing' && quoted.pendingSelected
      if (!covered) {
        const ok = confirmThisCharge(quoted)
        if (ok && meshChargeSession) {
          meshChargeSession = reduceMeshChargeSession(meshChargeSession, quoted, 'one')
        }
        clearPendingMeshCharge()
        return ok
      }
      clearPendingMeshCharge()
      return true
    }
    if (choice !== 'one') {
      clearPendingMeshCharge()
      return false
    }
    meshChargeSession = reduceMeshChargeSession(meshChargeSession, quoted, 'one')
    clearPendingMeshCharge()
    return true
  }
  const ok = confirmThisCharge(quoted)
  if (ok && meshChargeSession) {
    meshChargeSession = reduceMeshChargeSession(meshChargeSession, quoted, 'one')
  }
  clearPendingMeshCharge()
  return ok
}

async function fetchWithOnePaymentHeader(input, init) {
  const response = await fetch(input, init)
  if (response.status !== 402) return response
  const resourceUrl = absoluteRequestUrl(input)
  const raw = response.headers.get('payment-required')
  const single = singlePaymentRequiredValue(raw)
  let parsed = null
  if (single) {
    try {
      parsed = JSON.parse(atob(single))
    } catch {
      parsed = null
    }
  }
  const payload = await response.arrayBuffer()
  if (!parsed) {
    try {
      parsed = JSON.parse(new TextDecoder().decode(payload))
    } catch {
      parsed = null
    }
  }
  const fixed = paymentAcceptsWithResourceUrl(parsed, resourceUrl)
  const encoded = fixed ? encodePaymentRequired(fixed) : ''
  const headers = new Headers(response.headers)
  if (encoded) headers.set('payment-required', encoded)
  else headers.delete('payment-required')
  const bodyBytes = fixed ? new TextEncoder().encode(JSON.stringify(fixed)) : payload
  headers.set('content-length', String(bodyBytes.byteLength))
  return new Response(bodyBytes, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

/**
 * POST JSON/FormData to a possibly x402-gated endpoint.
 * Falls back to plain fetch when wallet/client unavailable (API may still 402).
 */
export async function paidFetch(url, init = {}) {
  const wallet = _paymentWallet
  const clientId = getThirdwebClientId()
  if (wallet && clientId) {
    const probe = await fetchWithOnePaymentHeader(url, init)
    if (probe.status === 402) {
      let quoted = null
      try {
        quoted = JSON.parse(await probe.clone().text())
      } catch {
        quoted = null
      }
      const quote = paymentQuoteFromBody(quoted)
      if (!(await acceptCharge(quote))) throw chargeDeclinedError()
    } else {
      return probe
    }
    const client = getThirdwebClient()
    const opts = {}
    const maxValue = maxValueFromEnv()
    if (maxValue !== undefined) opts.maxValue = maxValue
    const fetchPay = wrapFetchWithPayment(fetchWithOnePaymentHeader, client, wallet, opts)
    return fetchPay(url, init)
  }
  return fetch(url, init)
}

/**
 * Axios-like JSON post used from taskManager for gated mesh generate.
 * @returns {Promise<{ data: any, status: number, headers: Headers }>}
 */
export async function paidPostJson(url, body, axiosLikeConfig = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(axiosLikeConfig.headers || {}),
  }
  const res = await paidFetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
  const text = await res.text()
  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = { raw: text }
  }
  if (!res.ok) {
    const err = new Error(
      `API request failed: ${res.status} ${res.statusText}. Endpoint: ${url}`
    )
    err.response = { status: res.status, statusText: res.statusText, data, headers: res.headers }
    throw err
  }
  return { data, status: res.status, headers: res.headers }
}
