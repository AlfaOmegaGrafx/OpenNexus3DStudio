import { describe, expect, it } from 'vitest'
import {
  formatPaymentAmount,
  meshBatchChargeSummary,
  meshChargeBatchCovers,
  meshChargeClothingBatchCovers,
  paymentAcceptsWithResourceUrl,
  paymentChargeLabel,
  paymentQuoteFromBody,
  reduceMeshChargeSession,
  singlePaymentRequiredValue,
} from '../library/paidApiClient.js'

describe('singlePaymentRequiredValue', () => {
  it('keeps one payment header when the 402 response sent it twice', () => {
    const once = btoa(JSON.stringify({ x402Version: 2, accepts: [{ scheme: 'exact' }] }))
    const joined = `${once}, ${once}`
    expect(() => atob(joined)).toThrow()
    const single = singlePaymentRequiredValue(joined)
    expect(single).toBe(once)
    expect(JSON.parse(atob(single)).x402Version).toBe(2)
  })

  it('returns the header unchanged when it is already one value', () => {
    const once = btoa('{"ok":true}')
    expect(singlePaymentRequiredValue(once)).toBe(once)
  })

  it('drops a header that is not base64 so the JSON body can be read', () => {
    expect(singlePaymentRequiredValue('not base64')).toBe('')
    expect(singlePaymentRequiredValue('')).toBe('')
  })
})

describe('payment charge label', () => {
  it('states the quoted USDC amount before a mesh charge', () => {
    expect(formatPaymentAmount('400000')).toBe('0.40')
    expect(formatPaymentAmount('750000')).toBe('0.75')
    expect(formatPaymentAmount('1000000')).toBe('1.00')
    expect(
      paymentChargeLabel({
        accepts: [
          {
            maxAmountRequired: '400000',
            extra: { name: 'USDC' },
          },
        ],
      }),
    ).toBe('0.40 USDC')
  })
})

describe('mesh batch charge', () => {
  const quote = paymentQuoteFromBody({
    accepts: [{ maxAmountRequired: '400000', extra: { name: 'USDC' } }],
  })

  it('states the full run total from the quoted mesh price', () => {
    expect(meshBatchChargeSummary(quote.atomic, 6, quote.decimals, quote.asset)).toEqual({
      each: '0.40',
      total: '2.40',
      asset: 'USDC',
      count: 6,
      text: '6 meshes × 0.40 USDC = 2.40 USDC',
    })
  })

  it('keeps later meshes inside one accepted batch at the same quote', () => {
    let session = { left: 6, batched: false, unitAtomic: '', asset: '' }
    session = reduceMeshChargeSession(session, quote, 'batch')
    expect(session.left).toBe(5)
    expect(meshChargeBatchCovers(session, quote)).toBe(true)
    session = reduceMeshChargeSession(session, quote, 'consume')
    expect(session.left).toBe(4)
    expect(meshChargeBatchCovers(session, { ...quote, atomic: '750000' })).toBe(false)
  })

  it('drops the full-run batch when this charge is accepted alone', () => {
    const session = reduceMeshChargeSession(
      { left: 4, batched: false, unitAtomic: '', asset: '' },
      quote,
      'one',
    )
    expect(session.left).toBe(3)
    expect(session.batched).toBe(false)
    expect(meshChargeBatchCovers(session, quote)).toBe(false)
  })

  it('batches only the selected clothing accessories', () => {
    let session = {
      left: 6,
      selectedClothingLeft: 4,
      batched: false,
      clothingBatched: false,
      unitAtomic: '',
      asset: '',
    }
    const body = { ...quote, pendingKind: 'body', pendingSelected: false }
    session = reduceMeshChargeSession(session, body, 'clothing')
    expect(session.clothingBatched).toBe(true)
    expect(session.left).toBe(6)
    expect(session.selectedClothingLeft).toBe(4)
    expect(meshChargeClothingBatchCovers(session, body)).toBe(false)
    expect(meshChargeBatchCovers(session, body)).toBe(false)
    session = reduceMeshChargeSession(session, body, 'one')
    expect(session.left).toBe(5)
    expect(session.selectedClothingLeft).toBe(4)
    const garment = { ...quote, pendingKind: 'clothing', pendingSelected: true }
    expect(meshChargeClothingBatchCovers(session, garment)).toBe(true)
    session = reduceMeshChargeSession(session, garment, 'consume')
    expect(session.left).toBe(4)
    expect(session.selectedClothingLeft).toBe(3)
    const skipped = { ...quote, pendingKind: 'clothing', pendingSelected: false }
    expect(meshChargeClothingBatchCovers(session, skipped)).toBe(false)
  })
})

describe('paymentAcceptsWithResourceUrl', () => {
  it('replaces a path resource with the request URL', () => {
    const fixed = paymentAcceptsWithResourceUrl(
      {
        accepts: [
          { scheme: 'exact', resource: '/api/v1/mesh-generation/image-to-textured-mesh' },
        ],
      },
      'https://192.168.1.32:3000/__dev_dgx_proxy/api/v1/mesh-generation/image-to-textured-mesh',
    )
    expect(fixed.accepts[0].resource).toBe(
      'https://192.168.1.32:3000/__dev_dgx_proxy/api/v1/mesh-generation/image-to-textured-mesh',
    )
  })

  it('leaves a resource that is already a URL', () => {
    const url = 'http://127.0.0.1:7842/api/v1/mesh-generation/image-to-textured-mesh'
    const fixed = paymentAcceptsWithResourceUrl({ accepts: [{ resource: url }] }, 'https://example.test/other')
    expect(fixed.accepts[0].resource).toBe(url)
  })
})
