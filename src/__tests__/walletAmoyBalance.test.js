import { describe, expect, it } from 'vitest'
import { FUNDED_SCAN_CHAIN_IDS, formatRawTokenAmount, USDC_BY_CHAIN_ID } from '../library/walletFundedNetworks.js'
import { receiveSources } from '../library/walletActivity.js'

describe('Polygon Amoy wallet reads', () => {
  it('scans Amoy and the Circle USDC contract that holds the 20 USDC transfer', () => {
    expect(FUNDED_SCAN_CHAIN_IDS).toContain(80002)
    expect(USDC_BY_CHAIN_ID[80002]).toBe('0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582')
    expect(formatRawTokenAmount('0x1312d00', 6)).toBe('20')
  })

  it('reads incoming Amoy token transfers from the chain', () => {
    const amoy = receiveSources().find((source) => source.chainId === 80002)
    expect(amoy?.rpc).toContain('polygon-amoy')
    expect(amoy?.tokens?.[0]?.address).toBe('0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582')
    expect(amoy?.txUrl).toBe('https://amoy.polygonscan.com/tx/')
  })
})
