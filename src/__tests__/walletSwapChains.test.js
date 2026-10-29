import { describe, expect, it } from 'vitest'
import { tokensForSwapResponse } from '../library/walletSwapChains.js'

describe('swap token prices', () => {
  it('fills prices when Thirdweb omits them', () => {
    const rows = tokensForSwapResponse({
      data: [{ chainId: 8453, address: '0xabc', symbol: 'ETH', decimals: 18 }],
    }, 'https://bridge.thirdweb.com/v1/tokens?chainId=8453&includePrices=false')
    expect(rows[0].prices.USD).toBe(0)
  })

  it('keeps a price that arrived with the token', () => {
    const rows = tokensForSwapResponse({
      data: [{ chainId: 8453, address: '0xabc', symbol: 'ETH', decimals: 18, priceUsd: 2300, prices: { USD: 2300 } }],
    }, 'https://bridge.thirdweb.com/v1/tokens?chainId=8453')
    expect(rows[0].prices.USD).toBe(2300)
  })

  it('uses the local token when the chain list is empty', () => {
    const rows = tokensForSwapResponse(
      { data: [] },
      'https://bridge.thirdweb.com/v1/tokens?chainId=80002&tokenAddress=0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
    )
    expect(rows.some((token) => token.prices && typeof token.prices.USD === 'number')).toBe(true)
  })
})
