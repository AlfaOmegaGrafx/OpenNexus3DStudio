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
 * POST JSON/FormData to a possibly x402-gated endpoint.
 * Falls back to plain fetch when wallet/client unavailable (API may still 402).
 */
export async function paidFetch(url, init = {}) {
  const wallet = _paymentWallet
  const clientId = getThirdwebClientId()
  if (wallet && clientId) {
    const client = getThirdwebClient()
    const opts = {}
    const maxValue = maxValueFromEnv()
    if (maxValue !== undefined) opts.maxValue = maxValue
    const fetchPay = wrapFetchWithPayment(fetch, client, wallet, opts)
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
