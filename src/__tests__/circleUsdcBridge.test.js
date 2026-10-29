import { describe, expect, it } from 'vitest'
import { CIRCLE_USDC_CHAINS, circleBridgeRequest, circleChainById } from '../library/circleUsdcBridge.js'

describe('Circle USDC bridge choice', () => {
  it('lists Base, Polygon, and Polygon Amoy', () => {
    expect(circleChainById(8453)?.chain).toBe('Base')
    expect(circleChainById(137)?.chain).toBe('Polygon')
    expect(circleChainById(80002)?.chain).toBe('Polygon_Amoy_Testnet')
    expect(CIRCLE_USDC_CHAINS.some((chain) => chain.chain === 'Solana')).toBe(false)
  })

  it('sends the amount with no app fee', () => {
    const request = circleBridgeRequest('Base', 'Polygon', '1')
    expect(request).toEqual({
      from: { chain: 'Base' },
      to: { chain: 'Polygon' },
      amount: '1',
    })
    expect(request.config).toBeUndefined()
  })
})
