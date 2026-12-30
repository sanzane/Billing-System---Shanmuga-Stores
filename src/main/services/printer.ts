import { BrowserWindow, shell } from 'electron'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { getDb } from '../db/database'
import type { PrintOptions, PrinterInfo as AppPrinterInfo } from '@shared/ipc'

interface InvoiceRow {
  id: number
  invoice_no: string
  invoice_date: string
  customer_name: string
  customer_phone: string | null
  customer_address: string | null
  customer_gstin: string | null
  customer_state_code: string | null
  seller_snapshot: string
  tax_mode: 'none' | 'cgst_sgst' | 'igst' | string
  subtotal_paise: number
  discount_paise: number
  taxable_paise: number
  cgst_paise: number
  sgst_paise: number
  igst_paise: number
  round_off_paise: number
  grand_total_paise: number
  amount_paid_paise: number
  status: string
  notes: string | null
}

interface ItemRow {
  line_no: number
  product_name: string
  sku: string | null
  hsn_code: string | null
  unit_name: string
  quantity: number
  unit_price_paise: number
  discount_paise: number
  taxable_paise: number
  gst_rate_bp: number
  cgst_paise: number
  sgst_paise: number
  igst_paise: number
  line_total_paise: number
}

const SHOP_DEFAULTS = {
  company_name: 'SREE SHANMUGA STORES',
  company_address: 'PUSHPA COMPLEX, OPPOSITE MADANA HOSPITAL, AVAYAMBALPURAM, MAYILADUTHURAI.',
  company_phone: '63741 89466',
  company_gstin: '33ASPPL2910F1ZY',
  company_state_code: '33'
}

const STATE_NAMES: Record<string, string> = {
  '01': 'Jammu & Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh',
  '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan',
  '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh',
  '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura',
  '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand',
  '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat',
  '26': 'Dadra & Nagar Haveli and Daman & Diu', '27': 'Maharashtra', '29': 'Karnataka',
  '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu',
  '34': 'Puducherry', '35': 'Andaman & Nicobar Islands', '36': 'Telangana',
  '37': 'Andhra Pradesh', '38': 'Ladakh'
}

let invoiceDir = ''
export function initPrinter(dir: string): void { invoiceDir = dir }

const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

function formatNum(paise: number): string {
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
  return `${neg ? '-' : ''}${grouped}.${frac}`
}

function formatDateDisplay(iso: string): string {
  const parts = iso.split('-')
  if (parts.length === 3) return `${parts[2]}-${parts[1]}-${parts[0]}`
  return iso
}

function formatRatePct(bp: number): string {
  if (!bp) return '0%'
  const pct = bp / 100
  return Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(2).replace(/\.?0+$/, '')}%`
}

function formatStateLabel(code: string | null | undefined): string {
  const clean = (code ?? '').trim()
  if (!clean) return '-'
  const padded = /^\d$/.test(clean) ? `0${clean}` : clean
  const name = STATE_NAMES[padded]
  return name ? `${name} (${padded})` : clean
}

function derivePan(gstin: string | undefined, explicitPan?: string): string {
  if (explicitPan?.trim()) return explicitPan.trim().toUpperCase()
  const clean = (gstin ?? '').trim().toUpperCase()
  if (clean.length >= 12) return clean.slice(2, 12)
  return ''
}

const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
  'Seventeen', 'Eighteen', 'Nineteen'
]
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

function twoDigitsToWords(n: number): string {
  if (n < 20) return ONES[n]
  const t = TENS[Math.floor(n / 10)]
  const o = ONES[n % 10]
  return o ? `${t} ${o}` : t
}

function integerToIndianWords(num: number): string {
  if (num === 0) return 'Zero'
  const parts: string[] = []
  const crore = Math.floor(num / 10000000)
  num %= 10000000
  const lakh = Math.floor(num / 100000)
  num %= 100000
  const thousand = Math.floor(num / 1000)
  num %= 1000
  const hundred = Math.floor(num / 100)
  const rest = num % 100

  if (crore > 0) parts.push(`${integerToIndianWords(crore)} Crore`)
  if (lakh > 0) parts.push(`${twoDigitsToWords(lakh)} Lakh`)
  if (thousand > 0) parts.push(`${twoDigitsToWords(thousand)} Thousand`)
  if (hundred > 0) parts.push(`${ONES[hundred]} Hundred`)
  if (rest > 0) parts.push(twoDigitsToWords(rest))
  return parts.join(' ')
}

export function amountInWords(paise: number): string {
  const neg = paise < 0
  const abs = Math.abs(Math.round(paise))
  const rupees = Math.floor(abs / 100)
  const remPaise = abs % 100
  let words = `Rs. ${integerToIndianWords(rupees)}`
  if (remPaise > 0) {
    words += ` and ${twoDigitsToWords(remPaise)} Paise`
  }
  words += ' Only'
  return neg ? `Minus ${words}` : words
}

/** Only saved invoices can be printed: the invoice must already exist in the database. */
function loadSavedInvoice(id: number): { inv: InvoiceRow; items: ItemRow[] } {
  const db = getDb()
  const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id) as InvoiceRow | undefined
  if (!inv) throw new Error('Invoice is not saved. Save the invoice before printing.')
  if (inv.status === 'cancelled') throw new Error('Cancelled invoices cannot be printed.')
  const items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY line_no').all(id) as ItemRow[]
  return { inv, items }
}

function settingValue(key: string): string {
  const r = getDb().prepare('SELECT value FROM settings WHERE key=?').get(key) as { value: string } | undefined
  return (r?.value ?? '').trim()
}

function settingsNumber(key: string, fallback: number): number {
  const n = Number(settingValue(key))
  return Number.isFinite(n) ? n : fallback
}

/**
 * Traditional Indian wholesale GST tax invoice (A4 portrait, B&W) for SREE SHANMUGA STORES.
 * Preserves existing DB fields and tax calculation logic.
 * - No Shipped To / Consignee section
 * - No Authorized Signatory / Signature / Stamp area
 * - Customer name omitted from Bill To section per prior instruction
 */
export function renderInvoiceHtml(id: number, marginMm?: PrintOptions['marginsMm']): string {
  const { inv, items } = loadSavedInvoice(id)
  const seller = JSON.parse(inv.seller_snapshot || '{}') as Record<string, string>
  const m = marginMm ?? {
    top: settingsNumber('margin_top_mm', 8),
    right: settingsNumber('margin_right_mm', 8),
    bottom: settingsNumber('margin_bottom_mm', 8),
    left: settingsNumber('margin_left_mm', 8)
  }

  const pickSeller = (key: keyof typeof SHOP_DEFAULTS): string => {
    const fromSnap = (seller[key] ?? '').trim()
    const fromSet = settingValue(key)
    // Replace old placeholder 'Sri Shanmuga Stores' with the updated official name
    const val = fromSnap || fromSet || SHOP_DEFAULTS[key]
    if (key === 'company_name' && val.toLowerCase() === 'sri shanmuga stores') {
      return SHOP_DEFAULTS.company_name
    }
    return val
  }

  const businessName = pickSeller('company_name').toUpperCase()
  const businessAddress = pickSeller('company_address')
  const businessPhone = pickSeller('company_phone')
  const businessEmail = (seller.company_email ?? '').trim() || settingValue('company_email')
  const sellerGstin = pickSeller('company_gstin').toUpperCase()
  const sellerStateCode = pickSeller('company_state_code')
  const sellerPan = derivePan(sellerGstin, seller.company_pan || settingValue('company_pan'))
  const termsText = settingValue('invoice_terms')
  const footerText = settingValue('invoice_footer')

  const isIgst = inv.tax_mode === 'igst'
  const isCgstSgst = inv.tax_mode === 'cgst_sgst'
  const docTitle = inv.tax_mode === 'none' ? 'BILL OF SUPPLY' : 'TAX INVOICE'

  const productRows = items.map((i) => {
    const gross = Math.round(i.quantity * i.unit_price_paise)
    const discPct = gross > 0 && i.discount_paise > 0
      ? `${((i.discount_paise / gross) * 100).toFixed(2).replace(/\.?0+$/, '')}%`
      : '0%'
    const halfBp = isCgstSgst ? Math.round(i.gst_rate_bp / 2) : 0
    const cgstAmt = isCgstSgst ? i.cgst_paise : 0
    const sgstAmt = isCgstSgst ? i.sgst_paise : 0
    const qtyStr = Number.isInteger(i.quantity) ? String(i.quantity) : i.quantity.toFixed(2).replace(/\.?0+$/, '')
    const desc = i.unit_name ? `${esc(i.product_name)} (${esc(i.unit_name)})` : esc(i.product_name)
    return `<tr>
      <td class="c">${i.line_no}</td>
      <td class="desc">${desc}</td>
      <td class="c">${esc(i.hsn_code || '-')}</td>
      <td class="r">${esc(qtyStr)}</td>
      <td class="r">${formatNum(i.unit_price_paise)}</td>
      <td class="r">${formatNum(i.taxable_paise)}</td>
      <td class="r">${discPct}</td>
      <td class="r">${formatNum(i.discount_paise)}</td>
      <td class="r">${isCgstSgst ? formatRatePct(halfBp) : '0%'}</td>
      <td class="r">${formatNum(cgstAmt)}</td>
      <td class="r">${isCgstSgst ? formatRatePct(halfBp) : '0%'}</td>
      <td class="r">${formatNum(sgstAmt)}</td>
      <td class="r b">${formatNum(i.line_total_paise)}</td>
    </tr>`
  }).join('')

  // More usable space for the product table now that Shipped To and Signatory sections are removed
  const minRows = 16
  const fillerCount = Math.max(0, minRows - items.length)
  const fillerRows = fillerCount > 0
    ? Array.from({ length: fillerCount }, () =>
      `<tr class="filler"><td>&nbsp;</td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>`
    ).join('')
    : ''

  // Build GST rate-wise summary from invoice items
  const gstBuckets = new Map<number, { rateBp: number; taxable: number; cgst: number; sgst: number; igst: number }>()
  for (const i of items) {
    const key = inv.tax_mode === 'none' ? 0 : i.gst_rate_bp
    const cur = gstBuckets.get(key) ?? { rateBp: key, taxable: 0, cgst: 0, sgst: 0, igst: 0 }
    cur.taxable += i.taxable_paise
    cur.cgst += isCgstSgst ? i.cgst_paise : 0
    cur.sgst += isCgstSgst ? i.sgst_paise : 0
    cur.igst += isIgst ? i.igst_paise : 0
    gstBuckets.set(key, cur)
  }
  const sortedBuckets = [...gstBuckets.values()].sort((a, b) => a.rateBp - b.rateBp)
  const gstSummaryRows = sortedBuckets.map((g) => `<tr>
    <td class="c">${formatRatePct(g.rateBp)}</td>
    <td class="r">${formatNum(g.taxable)}</td>
    <td class="r">${formatNum(g.cgst)}</td>
    <td class="r">${formatNum(g.sgst)}</td>
    <td class="r">${formatNum(g.igst)}</td>
    <td class="r b">${formatNum(g.cgst + g.sgst + g.igst)}</td>
  </tr>`).join('')

  const taxTotalLines = isIgst
    ? `<tr><td class="lbl">IGST</td><td class="amt">${formatNum(inv.igst_paise)}</td></tr>`
    : isCgstSgst
      ? `<tr><td class="lbl">CGST</td><td class="amt">${formatNum(inv.cgst_paise)}</td></tr>
         <tr><td class="lbl">SGST</td><td class="amt">${formatNum(inv.sgst_paise)}</td></tr>`
      : ''

  const termsLines = termsText
    ? termsText.split(/\r?\n/).filter((l) => l.trim()).map((l) => `<div>${esc(l.trim())}</div>`).join('')
    : `<div>1. Goods once sold will not be taken back or exchanged.</div>
       <div>2. All disputes are subject to Mayiladuthurai jurisdiction only.</div>
       <div>3. E. &amp; O. E.</div>`

  const notesBlock = inv.notes ? `<div class="notes-line"><b>Notes:</b> ${esc(inv.notes)}</div>` : ''
  const customerPhoneText = inv.customer_phone ? esc(inv.customer_phone) : '-'

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>${esc(inv.invoice_no)}</title>
<style>
  @page {
    size: A4 portrait;
    margin: ${m.top}mm ${m.right}mm ${m.bottom}mm ${m.left}mm;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: #fff;
    color: #000;
    font-family: Arial, Helvetica, sans-serif;
    font-size: 9.5px;
    line-height: 1.28;
  }
  .sheet {
    width: 100%;
    border: 1px solid #000;
  }
  .c { text-align: center; }
  .r { text-align: right; }
  .b { font-weight: bold; }

  /* HEADER */
  .doc-header {
    position: relative;
    padding: 7px 8px 6px;
    border-bottom: 1px solid #000;
    text-align: center;
  }
  .doc-title {
    font-size: 10px;
    font-weight: bold;
    letter-spacing: 0.6px;
    text-decoration: underline;
    margin-bottom: 2px;
  }
  .copy-tag {
    position: absolute;
    top: 6px;
    right: 8px;
    font-size: 8px;
    font-weight: normal;
    font-style: italic;
  }
  .biz-name {
    font-size: 19px;
    font-weight: bold;
    letter-spacing: 0.5px;
    line-height: 1.15;
    margin: 2px 0 3px;
  }
  .biz-sub {
    font-size: 8.8px;
    line-height: 1.3;
  }

  /* TABLES GENERAL */
  table {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
  }
  .meta-tbl td, .party-tbl td {
    border-bottom: 1px solid #000;
    padding: 3.5px 6px;
    vertical-align: top;
    word-wrap: break-word;
    overflow-wrap: break-word;
  }
  .meta-tbl td.vr, .party-tbl td.vr {
    border-right: 1px solid #000;
  }
  .sec-bar {
    background: #fff;
    border-bottom: 1px solid #000;
    padding: 2.5px 6px;
    font-size: 8.2px;
    font-weight: bold;
    text-transform: uppercase;
    letter-spacing: 0.3px;
  }
  .kv { margin: 1px 0; font-size: 8.8px; }
  .kv b { font-weight: bold; }

  /* PRODUCT TABLE */
  .items-tbl {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
  }
  .items-tbl thead {
    display: table-header-group;
  }
  .items-tbl th {
    border-right: 1px solid #000;
    border-bottom: 1px solid #000;
    padding: 3.5px 2px;
    font-size: 7.4px;
    font-weight: bold;
    text-align: center;
    vertical-align: middle;
    line-height: 1.15;
    word-wrap: break-word;
  }
  .items-tbl th:last-child, .items-tbl td:last-child {
    border-right: none;
  }
  .items-tbl td {
    border-right: 1px solid #555;
    border-bottom: 1px solid #ddd;
    padding: 3px 3px;
    font-size: 8.2px;
    vertical-align: top;
    word-wrap: break-word;
    overflow-wrap: break-word;
  }
  .items-tbl tr {
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .items-tbl td.desc {
    text-align: left;
  }
  .items-tbl tr.filler td {
    border-bottom: none;
    height: 18px;
    padding: 0;
  }
  .items-tbl tbody tr:last-child td {
    border-bottom: 1px solid #000;
  }

  /* KEEP BOTTOM SUMMARY TOGETHER */
  .bottom-wrap {
    page-break-inside: avoid;
    break-inside: avoid;
  }

  /* TOTALS */
  .totals-tbl {
    border-bottom: 1px solid #000;
  }
  .totals-tbl td {
    padding: 2.5px 6px;
    font-size: 8.6px;
    border-bottom: 1px solid #bbb;
  }
  .totals-tbl td.notes-cell {
    border-right: 1px solid #000;
    border-bottom: none;
    vertical-align: top;
    font-size: 8px;
  }
  .totals-tbl td.lbl {
    width: 30%;
    text-align: left;
    border-right: 1px solid #bbb;
  }
  .totals-tbl td.amt {
    width: 18%;
    text-align: right;
  }
  .totals-tbl tr.grand td {
    border-top: 1px solid #000;
    border-bottom: none;
    font-size: 9.8px;
    font-weight: bold;
    padding: 4px 6px;
  }

  /* WORDS */
  .words-box {
    border-bottom: 1px solid #000;
    padding: 4.5px 6px;
    font-size: 8.8px;
  }

  /* TERMS */
  .terms-box {
    border-bottom: 1px solid #000;
    padding: 4px 6px;
    font-size: 7.8px;
    line-height: 1.3;
  }
  .terms-title {
    font-weight: bold;
    text-decoration: underline;
    margin-bottom: 2px;
    font-size: 8px;
  }
  .notes-line {
    margin-top: 3px;
    font-size: 8px;
  }

  /* GST SUMMARY (FULL WIDTH, NO SIGNATURE/STAMP) */
  .gst-wrap {
    padding: 5px 6px 6px;
  }
  .gst-title {
    font-size: 8.2px;
    font-weight: bold;
    text-transform: uppercase;
    margin-bottom: 3px;
  }
  .gst-tbl th, .gst-tbl td {
    border: 1px solid #000;
    padding: 2.5px 4px;
    font-size: 8px;
  }
  .gst-tbl th {
    font-weight: bold;
    text-align: center;
  }
  .footer-note {
    text-align: center;
    font-size: 7.4px;
    padding: 3px 4px 0;
  }
</style>
</head>
<body>
  <div class="sheet">
    <!-- HEADER -->
    <div class="doc-header">
      <div class="doc-title">${docTitle}</div>
      <div class="copy-tag">Original for Buyer</div>
      <div class="biz-name">${esc(businessName)}</div>
      <div class="biz-sub">${esc(businessAddress).replace(/\r?\n/g, ', ')}</div>
      <div class="biz-sub">Phone: ${esc(businessPhone)}${businessEmail ? ` &nbsp;|&nbsp; Email: ${esc(businessEmail)}` : ''}</div>
      <div class="biz-sub"><b>GSTIN:</b> ${esc(sellerGstin)} &nbsp;|&nbsp; <b>State:</b> ${esc(formatStateLabel(sellerStateCode))}</div>
    </div>

    <!-- INVOICE INFORMATION -->
    <table class="meta-tbl">
      <tr>
        <td class="vr" style="width:52%;">
          <div class="kv"><b>Invoice No.:</b> ${esc(inv.invoice_no)}</div>
          <div class="kv"><b>Invoice Date:</b> ${esc(formatDateDisplay(inv.invoice_date))}</div>
          <div class="kv"><b>Tax Mode:</b> ${isIgst ? 'IGST (Inter-State)' : isCgstSgst ? 'CGST + SGST (Intra-State)' : 'Non-GST'}</div>
        </td>
        <td style="width:48%;">
          <div class="kv"><b>GSTIN:</b> ${esc(sellerGstin)}</div>
          ${sellerPan ? `<div class="kv"><b>PAN Number:</b> ${esc(sellerPan)}</div>` : ''}
          <div class="kv"><b>State &amp; Code:</b> ${esc(formatStateLabel(sellerStateCode))}</div>
        </td>
      </tr>
    </table>

    <!-- CUSTOMER PHONE ONLY (name, GSTIN and address omitted per request) -->
    <div class="sec-bar">Customer Details</div>
    <table class="party-tbl">
      <tr>
        <td>
          <div class="kv"><b>Phone:</b> ${customerPhoneText}</div>
        </td>
      </tr>
    </table>

    <!-- PRODUCT TABLE (exact 13 columns) -->
    <table class="items-tbl">
      <colgroup>
        <col style="width:4%;">
        <col style="width:20%;">
        <col style="width:7%;">
        <col style="width:5.5%;">
        <col style="width:7.5%;">
        <col style="width:8.5%;">
        <col style="width:5.5%;">
        <col style="width:6.5%;">
        <col style="width:5.2%;">
        <col style="width:7%;">
        <col style="width:5.2%;">
        <col style="width:7%;">
        <col style="width:11.1%;">
      </colgroup>
      <thead>
        <tr>
          <th>S.<br>No.</th>
          <th>Description of Goods</th>
          <th>HSN/<br>SAC</th>
          <th>Qty</th>
          <th>Rate<br>(&#8377;)</th>
          <th>Taxable<br>Value</th>
          <th>Disc.<br>Rate</th>
          <th>Disc.<br>Amt.</th>
          <th>CGST<br>Rate</th>
          <th>CGST<br>Amt.</th>
          <th>SGST<br>Rate</th>
          <th>SGST<br>Amt.</th>
          <th>Total<br>Amount (&#8377;)</th>
        </tr>
      </thead>
      <tbody>
        ${productRows}
        ${fillerRows}
      </tbody>
    </table>

    <!-- TOTALS, WORDS, TERMS, GST SUMMARY -->
    <div class="bottom-wrap">
      <table class="totals-tbl">
        <tr>
          <td class="notes-cell" rowspan="${isIgst ? 6 : isCgstSgst ? 7 : 5}" style="width:52%;">
            <div class="kv"><b>Payment Summary</b></div>
            <div class="kv">Amount Paid: &#8377;${formatNum(inv.amount_paid_paise)}</div>
            <div class="kv">Balance Due: &#8377;${formatNum(inv.grand_total_paise - inv.amount_paid_paise)}</div>
            ${notesBlock}
          </td>
          <td class="lbl">Total Amount Before GST</td>
          <td class="amt">${formatNum(inv.taxable_paise)}</td>
        </tr>
        <tr>
          <td class="lbl">Total Discount</td>
          <td class="amt">${formatNum(inv.discount_paise)}</td>
        </tr>
        <tr>
          <td class="lbl">Additional Charges</td>
          <td class="amt">0.00</td>
        </tr>
        ${taxTotalLines}
        <tr>
          <td class="lbl">Round Off</td>
          <td class="amt">${formatNum(inv.round_off_paise)}</td>
        </tr>
        <tr class="grand">
          <td class="lbl">TOTAL AMOUNT AFTER GST</td>
          <td class="amt">&#8377;${formatNum(inv.grand_total_paise)}</td>
        </tr>
      </table>

      <div class="words-box">
        <b>Amount in Words:</b> ${esc(amountInWords(inv.grand_total_paise))}
      </div>

      <div class="terms-box">
        <div class="terms-title">Terms &amp; Conditions</div>
        ${termsLines}
      </div>

      <div class="gst-wrap">
        <div class="gst-title">GST Rate-Wise Summary</div>
        <table class="gst-tbl">
          <thead>
            <tr>
              <th>GST Rate</th>
              <th>Taxable Amt.</th>
              <th>CGST Amt.</th>
              <th>SGST Amt.</th>
              <th>IGST Amt.</th>
              <th>Total Tax</th>
            </tr>
          </thead>
          <tbody>
            ${gstSummaryRows}
            <tr class="b">
              <td class="c">Total</td>
              <td class="r">${formatNum(inv.taxable_paise)}</td>
              <td class="r">${formatNum(isCgstSgst ? inv.cgst_paise : 0)}</td>
              <td class="r">${formatNum(isCgstSgst ? inv.sgst_paise : 0)}</td>
              <td class="r">${formatNum(isIgst ? inv.igst_paise : 0)}</td>
              <td class="r">${formatNum((isCgstSgst ? inv.cgst_paise + inv.sgst_paise : 0) + (isIgst ? inv.igst_paise : 0))}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
  ${footerText ? `<div class="footer-note">${esc(footerText)}</div>` : `<div class="footer-note">This is a computer-generated invoice.</div>`}
</body>
</html>`
}

async function withHiddenWindow<T>(html: string, fn: (win: BrowserWindow) => Promise<T>): Promise<T> {
  const win = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false }
  })
  try {
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
    return await fn(win)
  } finally {
    win.destroy()
  }
}

export function resolveInvoiceDir(): string {
  const custom = settingValue('pdf_output_dir')
  const dir = custom || invoiceDir
  if (dir) mkdirSync(dir, { recursive: true })
  return dir
}

export async function saveInvoicePdf(id: number, scalePercent = 100): Promise<string> {
  const html = renderInvoiceHtml(id)
  const { inv } = loadSavedInvoice(id)
  const pdf = await withHiddenWindow(html, (w) =>
    w.webContents.printToPDF({ pageSize: 'A4', landscape: false, preferCSSPageSize: true, printBackground: false, scale: scalePercent / 100 }))
  const path = join(resolveInvoiceDir(), `${inv.invoice_no.replace(/[^\w.-]+/g, '_')}.pdf`)
  writeFileSync(path, pdf)
  getDb().prepare(`UPDATE invoices SET pdf_path=?, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`).run(path, id)
  return path
}

/** Preview = generate the PDF and open it in the system PDF viewer. */
export async function previewInvoice(id: number): Promise<string> {
  const path = await saveInvoicePdf(id)
  const err = await shell.openPath(path)
  if (err) throw new Error(err)
  return path
}

export async function listPrinters(): Promise<AppPrinterInfo[]> {
  const win = BrowserWindow.getAllWindows()[0]
  if (!win) return []
  const list = await win.webContents.getPrintersAsync()
  // Electron's typings omit isDefault/status, but the Windows driver list provides them at runtime.
  return list.map((p) => {
    const x = p as typeof p & { isDefault?: boolean; status?: number }
    return { name: p.name, displayName: p.displayName || p.name, isDefault: !!x.isDefault, status: x.status ?? 0 }
  })
}

export async function printInvoice(id: number, o: PrintOptions): Promise<void> {
  const html = renderInvoiceHtml(id, o.marginsMm) // throws if the invoice isn't saved
  await saveInvoicePdf(id, o.scalePercent) // keep a local PDF copy for reprint/audit
  await withHiddenWindow(html, (w) =>
    new Promise<void>((resolve, reject) => {
      w.webContents.print(
        {
          silent: o.silent,
          deviceName: o.printerName || undefined, // undefined => system default / print dialog
          copies: Math.max(1, Math.min(99, Math.floor(o.copies))),
          pageSize: 'A4', landscape: false, color: false, printBackground: false,
          scaleFactor: o.scalePercent,
          margins: { marginType: 'none' } // margins come from the CSS @page rule
        },
        (success, reason) => (success ? resolve() : reject(new Error(reason || 'Printing failed')))
      )
    }))
  getDb().prepare('UPDATE invoices SET print_count = print_count + 1 WHERE id = ?').run(id)
}
