/** All INR amounts are integer paise. Never use floats for stored money. */
export const GST_BP_DENOM = 10000

export function rupeesToPaise(rupees: number | string): number {
  const n = typeof rupees === 'string' ? Number(rupees.replace(/,/g, '')) : rupees
  if (!Number.isFinite(n)) throw new Error('Invalid amount')
  return Math.round(n * 100)
}

export function paiseToRupees(paise: number): number {
  return paise / 100
}

/** Format paise as Indian-grouped rupees, e.g. 123456789 -> "₹12,34,567.89" */
export function formatINR(paise: number): string {
  const neg = paise < 0
  const abs = Math.abs(Math.round(paise))
  const whole = Math.floor(abs / 100).toString()
  const frac = (abs % 100).toString().padStart(2, '0')
  let grouped = whole
  if (whole.length > 3) {
    const last3 = whole.slice(-3)
    const rest = whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')
    grouped = `${rest},${last3}`
  }
  return `${neg ? '-' : ''}₹${grouped}.${frac}`
}

/** Tax on a taxable amount; rate in basis points (1800 = 18%). Rounded half away from zero. */
export function taxFor(taxablePaise: number, rateBp: number): number {
  return Math.round((taxablePaise * rateBp) / GST_BP_DENOM)
}

/** Split GST: same-state => CGST+SGST (odd paise goes to SGST), other state => IGST. */
export function splitGst(taxablePaise: number, rateBp: number, mode: 'cgst_sgst' | 'igst' | 'none') {
  if (mode === 'none') return { cgst: 0, sgst: 0, igst: 0 }
  const total = taxFor(taxablePaise, rateBp)
  if (mode === 'igst') return { cgst: 0, sgst: 0, igst: total }
  const cgst = Math.floor(total / 2)
  return { cgst, sgst: total - cgst, igst: 0 }
}
