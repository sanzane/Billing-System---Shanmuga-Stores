export function todayISO(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export function monthStartISO(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-01`
}

export function safeRupeesToPaise(val: string | number): number {
  const n = typeof val === 'string' ? Number(val.replace(/,/g, '').trim()) : val
  if (!Number.isFinite(n)) return 0
  return Math.round(n * 100)
}

export function paiseInputValue(paise: number | null | undefined): string {
  if (paise == null) return ''
  return (paise / 100).toFixed(2)
}

export const GST_RATES_BP = [0, 500, 1200, 1800, 2800]
export const BASE_UNITS = ['piece', 'kg', 'gram', 'liter', 'ml', 'box', 'packet', 'bundle', 'roll', 'dozen', 'meter', 'bag']
export const EXPENSE_CATEGORIES = ['Rent', 'Electricity', 'Wages', 'Transport', 'Packaging', 'Maintenance', 'Tea & Snacks', 'Telephone / Internet', 'Other']
