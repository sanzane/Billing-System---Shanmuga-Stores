import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDatabase, openDatabase } from '../src/main/db/database'
import { adjustStock, createCategory, listProducts, listStockMovements, saveProduct } from '../src/main/services/products'
import { getCustomerStatement, getSupplierStatement, listCustomers, listSuppliers, saveCustomer, saveSupplier } from '../src/main/services/parties'
import { cancelInvoice, createInvoice, listInvoices } from '../src/main/services/invoices'
import { cancelPurchase, createPurchase } from '../src/main/services/purchases'
import { createPayment, listPayments } from '../src/main/services/payments'
import { deleteExpense, listExpenses, saveExpense } from '../src/main/services/expenses'
import { getReportSummary } from '../src/main/services/reports'
import { getDashboardSummary } from '../src/main/services/dashboard'

let dir = ''

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'sss-test-'))
  openDatabase(join(dir, 'test.db'))
})

afterEach(() => {
  closeDatabase()
  rmSync(dir, { recursive: true, force: true })
})

describe('domain services end-to-end', () => {
  it('handles products, units, stock ledger, purchases, billing, payments, expenses, cancellation and reports', () => {
    const cat = createCategory('Cups')
    const sup = saveSupplier({ name: 'Apex Paper', phone: '9876543210', openingBalancePaise: 10000 })
    const cust = saveCustomer({ name: 'Sri Hotel', phone: '9000011111', customerType: 'wholesale', stateCode: '33', openingBalancePaise: 0 })

    const prod = saveProduct({
      name: 'Paper Cup 250ml',
      sku: 'PC250',
      categoryId: cat.id,
      supplierId: sup.id,
      baseUnit: 'piece',
      purchasePricePaise: 100, // ₹1.00
      retailPricePaise: 200, // ₹2.00
      wholesalePricePaise: 150, // ₹1.50
      gstRateBp: 1800, // 18%
      hsnCode: '4823',
      minStock: 200,
      openingStock: 500,
      units: [{ unitName: 'box', factorToBase: 100, retailPricePaise: 19000, wholesalePricePaise: 14500, isDefaultSale: true }]
    })
    expect(prod.stockQty).toBe(500)
    expect(prod.units).toHaveLength(1)

    // Adjust stock with reason
    const adj = adjustStock(prod.id, -50, 'Damaged in transit')
    expect(adj.stockQty).toBe(450)
    expect(listStockMovements(prod.id)).toHaveLength(2)

    // Purchase 2 boxes (= 200 pcs)
    const pur = createPurchase({
      supplierId: sup.id,
      supplierName: sup.name,
      supplierBillNo: 'AP-01',
      purchaseDate: '2026-12-19',
      items: [{ productId: prod.id, productName: prod.name, unitName: 'box', quantity: 2, factorToBase: 100, unitCostPaise: 10000, gstRateBp: 1800 }],
      paymentAmountPaise: 10000,
      paymentMethod: 'bank'
    })
    expect(pur.totalPaise).toBe(23600) // 20000 + 18%
    expect(listProducts()[0].stockQty).toBe(650)

    // Check supplier payable: 10000 opening + 23600 purchase - 10000 paid = 23600
    expect(listSuppliers()[0].payablePaise).toBe(23600)
    expect(getSupplierStatement(sup.id).length).toBeGreaterThanOrEqual(3)

    // Create invoice selling 3 boxes (= 300 pcs) at ₹145.00/box, partial payment ₹200
    const inv = createInvoice({
      invoiceDate: '2026-12-19',
      customerId: cust.id,
      customerName: cust.name,
      taxMode: 'cgst_sgst',
      discountPaise: 0,
      items: [{
        productId: prod.id, productName: prod.name, unitName: 'box', quantity: 3,
        factorToBase: 100, unitPricePaise: 14500, discountPaise: 0, gstRateBp: 1800
      }],
      paymentAmountPaise: 20000,
      paymentMethod: 'upi'
    })
    expect(inv.invoiceNo).toMatch(/^INV-2026-27-0001$/)
    expect(inv.taxablePaise).toBe(43500)
    expect(inv.cgstPaise + inv.sgstPaise).toBe(7830)
    expect(inv.grandTotalPaise).toBe(51300) // rounded from 51330
    expect(inv.paymentStatus).toBe('partial')
    expect(listProducts()[0].stockQty).toBe(350) // 650 - 300

    // Customer outstanding: 51300 - 20000 = 31300
    expect(listCustomers()[0].outstandingPaise).toBe(31300)

    // Receive remaining balance
    createPayment({
      direction: 'in', customerId: cust.id, invoiceId: inv.id,
      method: 'cash', amountPaise: 31300, paymentDate: '2026-12-19'
    })
    expect(listCustomers()[0].outstandingPaise).toBe(0)
    expect(listInvoices()[0].paymentStatus).toBe('paid')
    expect(listPayments({ direction: 'in' })).toHaveLength(2)
    expect(getCustomerStatement(cust.id).length).toBe(3)

    // Record expense & delete
    const exp = saveExpense({ expenseDate: '2026-12-19', category: 'Transport', amountPaise: 5000, method: 'cash' })
    expect(listExpenses({ fromDate: '2026-12-01', toDate: '2026-12-31' })).toHaveLength(1)

    // Report summary
    const rep = getReportSummary('2026-12-01', '2026-12-31')
    expect(rep.salesCount).toBe(1)
    expect(rep.totalSalesPaise).toBe(51300)
    expect(rep.collectedInPaise).toBe(51300)
    expect(rep.totalExpensesPaise).toBe(5000)
    expect(rep.costOfGoodsPaise).toBe(30000) // 300 base pcs * 100
    expect(rep.grossProfitPaise).toBe(13500) // 43500 - 30000
    expect(rep.netProfitPaise).toBe(8500) // 13500 - 5000
    expect(rep.gstBreakdown).toHaveLength(1)

    // Dashboard works cleanly
    const dash = getDashboardSummary()
    expect(dash.recent.length).toBeGreaterThan(0)

    // Cancel invoice returns stock
    cancelInvoice(inv.id, 'Customer returned')
    expect(listProducts()[0].stockQty).toBe(650)

    // Cancel purchase reverses stock
    cancelPurchase(pur.id, 'Entered twice')
    expect(listProducts()[0].stockQty).toBe(450)

    deleteExpense(exp.id)
    expect(listExpenses()).toHaveLength(0)
  })
})
