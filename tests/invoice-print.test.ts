import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDatabase, openDatabase } from '../src/main/db/database'
import { saveProduct } from '../src/main/services/products'
import { createInvoice } from '../src/main/services/invoices'
import { amountInWords, renderInvoiceHtml } from '../src/main/services/printer'

let dir = ''

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'sss-print-test-'))
  openDatabase(join(dir, 'test.db'))
})

afterEach(() => {
  closeDatabase()
  rmSync(dir, { recursive: true, force: true })
})

describe('amountInWords', () => {
  it('formats Indian currency amounts accurately', () => {
    expect(amountInWords(324500)).toBe('Rs. Three Thousand Two Hundred Forty Five Only')
    expect(amountInWords(0)).toBe('Rs. Zero Only')
    expect(amountInWords(12345600)).toBe('Rs. One Lakh Twenty Three Thousand Four Hundred Fifty Six Only')
    expect(amountInWords(50050)).toBe('Rs. Five Hundred and Fifty Paise Only')
  })
})

describe('renderInvoiceHtml', () => {
  it('renders SREE SHANMUGA STORES header, removes shipping & signature sections, keeps dynamic customer details', () => {
    const p1 = saveProduct({
      name: 'Disposable Paper Cup 250ml Heavy GSM Printed',
      baseUnit: 'box', purchasePricePaise: 10000, retailPricePaise: 15000,
      wholesalePricePaise: 14000, gstRateBp: 1800, hsnCode: '4823', minStock: 10, units: []
    })
    const p2 = saveProduct({
      name: 'Food Grade Aluminium Foil Roll 72 Meters',
      baseUnit: 'roll', purchasePricePaise: 20000, retailPricePaise: 28000,
      wholesalePricePaise: 26000, gstRateBp: 1200, hsnCode: '7607', minStock: 5, units: []
    })

    const inv = createInvoice({
      invoiceDate: '2026-12-22',
      customerId: null,
      customerName: 'SECRET_CUSTOMER_NAME_SHOULD_NOT_APPEAR',
      customerPhone: '9000099999',
      customerAddress: '45 Industrial Estate, Near Bus Stand, Coimbatore - 641001',
      customerGstin: '33XYZAB9876C1Z2',
      customerStateCode: '33',
      taxMode: 'cgst_sgst',
      discountPaise: 0,
      items: [
        { productId: p1.id, productName: p1.name, hsnCode: '4823', unitName: 'box', quantity: 5, factorToBase: 1, unitPricePaise: 14000, discountPaise: 2000, gstRateBp: 1800 },
        { productId: p2.id, productName: p2.name, hsnCode: '7607', unitName: 'roll', quantity: 3, factorToBase: 1, unitPricePaise: 26000, discountPaise: 0, gstRateBp: 1200 }
      ],
      paymentAmountPaise: 100000,
      paymentMethod: 'upi'
    })

    const html = renderInvoiceHtml(inv.id)
    // Actual shop details
    expect(html).toContain('TAX INVOICE')
    expect(html).toContain('Original for Buyer')
    expect(html).toContain('SREE SHANMUGA STORES')
    expect(html).toContain('PUSHPA COMPLEX, OPPOSITE MADANA HOSPITAL, AVAYAMBALPURAM, MAYILADUTHURAI.')
    expect(html).toContain('63741 89466')
    expect(html).toContain('33ASPPL2910F1ZY')
    expect(html).toContain('ASPPL2910F') // derived PAN
    expect(html).toContain('Tamil Nadu (33)')

    // Removed sections
    expect(html).not.toContain('Shipped To / Consignee Details')
    expect(html).not.toContain('Delivery Address')
    expect(html).not.toContain('Authorized Signatory')
    expect(html).not.toContain('Signature &amp; Stamp')
    expect(html).not.toContain('sig-line')

    // Customer Details shows phone only (name, GSTIN and address omitted)
    expect(html).toContain('Customer Details')
    expect(html).not.toContain('SECRET_CUSTOMER_NAME_SHOULD_NOT_APPEAR')
    expect(html).not.toContain('33XYZAB9876C1Z2')
    expect(html).not.toContain('Coimbatore - 641001')
    expect(html).toContain('9000099999')

    // Totals & GST summary
    expect(html).toContain('Total Amount Before GST')
    expect(html).toContain('TOTAL AMOUNT AFTER GST')
    expect(html).toContain('GST Rate-Wise Summary')
    expect(html).toContain('18%')
    expect(html).toContain('12%')
    expect(html).toContain('Rs. ')
  })

  it('handles IGST mode without applying CGST/SGST and does not leak seller state into empty customer state', () => {
    const inv = createInvoice({
      invoiceDate: '2026-12-22',
      customerId: null,
      customerName: 'Interstate Buyer Co',
      taxMode: 'igst',
      discountPaise: 0,
      items: Array.from({ length: 20 }, (_, idx) => ({
        productId: null,
        productName: `Wholesale Item #${idx + 1}`,
        hsnCode: '4823',
        unitName: 'pcs',
        quantity: 2,
        factorToBase: 1,
        unitPricePaise: 5000,
        discountPaise: 0,
        gstRateBp: idx % 2 === 0 ? 1800 : 500
      })),
      paymentAmountPaise: 0,
      paymentMethod: 'bank'
    })

    const html = renderInvoiceHtml(inv.id)
    expect(html).not.toContain('Interstate Buyer Co')
    expect(html).toContain('IGST (Inter-State)')
    expect(html).toContain('<td class="lbl">IGST</td>')
    expect(html).not.toContain('<td class="lbl">CGST</td>')
    expect(html).not.toContain('<td class="lbl">SGST</td>')
    expect(html).toContain('display: table-header-group')
    expect(html).not.toContain('class="filler"')
  })
})
