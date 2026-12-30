import { describe, expect, it } from 'vitest'
import { formatINR, rupeesToPaise, splitGst, taxFor } from '../src/shared/money'

describe('money', () => {
  it('converts rupees to integer paise without float drift', () => {
    expect(rupeesToPaise('1,234.56')).toBe(123456)
    expect(rupeesToPaise(0.1 + 0.2)).toBe(30)
  })
  it('formats with Indian grouping', () => {
    expect(formatINR(123456789)).toBe('₹12,34,567.89')
    expect(formatINR(5)).toBe('₹0.05')
    expect(formatINR(-100000)).toBe('-₹1,000.00')
  })
  it('computes and splits GST', () => {
    expect(taxFor(10000, 1800)).toBe(1800)
    expect(splitGst(10050, 1800, 'cgst_sgst')).toEqual({ cgst: 904, sgst: 905, igst: 0 })
    expect(splitGst(10000, 1800, 'igst')).toEqual({ cgst: 0, sgst: 0, igst: 1800 })
    expect(splitGst(10000, 1800, 'none')).toEqual({ cgst: 0, sgst: 0, igst: 0 })
  })
})
