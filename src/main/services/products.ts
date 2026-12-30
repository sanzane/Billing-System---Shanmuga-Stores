import { getDb } from '../db/database'
import type { Category, Product, ProductInput, ProductUnit, StockMovement } from '@shared/ipc'

interface ProductRow {
  id: number; name: string; sku: string | null; category_id: number | null; category_name: string | null
  supplier_id: number | null; supplier_name: string | null; base_unit: string
  purchase_price_paise: number; retail_price_paise: number; wholesale_price_paise: number
  gst_rate_bp: number; hsn_code: string | null; stock_qty: number; min_stock: number
  notes: string | null; is_active: number
}

interface UnitRow {
  id: number; product_id: number; unit_name: string; factor_to_base: number
  retail_price_paise: number | null; wholesale_price_paise: number | null; is_default_sale: number
}

function mapUnit(u: UnitRow): ProductUnit {
  return {
    id: u.id,
    unitName: u.unit_name,
    factorToBase: u.factor_to_base,
    retailPricePaise: u.retail_price_paise,
    wholesalePricePaise: u.wholesale_price_paise,
    isDefaultSale: u.is_default_sale === 1
  }
}

function mapProduct(r: ProductRow, units: ProductUnit[]): Product {
  return {
    id: r.id,
    name: r.name,
    sku: r.sku,
    categoryId: r.category_id,
    categoryName: r.category_name,
    supplierId: r.supplier_id,
    supplierName: r.supplier_name,
    baseUnit: r.base_unit,
    purchasePricePaise: r.purchase_price_paise,
    retailPricePaise: r.retail_price_paise,
    wholesalePricePaise: r.wholesale_price_paise,
    gstRateBp: r.gst_rate_bp,
    hsnCode: r.hsn_code,
    stockQty: r.stock_qty,
    minStock: r.min_stock,
    notes: r.notes,
    isActive: r.is_active === 1,
    units
  }
}

export function listCategories(): Category[] {
  return getDb().prepare('SELECT id, name FROM categories ORDER BY name COLLATE NOCASE').all() as Category[]
}

export function createCategory(name: string): Category {
  const clean = name.trim()
  if (!clean) throw new Error('Category name is required')
  const db = getDb()
  const existing = db.prepare('SELECT id, name FROM categories WHERE name = ? COLLATE NOCASE').get(clean) as Category | undefined
  if (existing) return existing
  const res = db.prepare('INSERT INTO categories (name) VALUES (?)').run(clean)
  return { id: Number(res.lastInsertRowid), name: clean }
}

export function listProducts(search = '', includeInactive = false): Product[] {
  const db = getDb()
  const like = `%${search.trim()}%`
  const where: string[] = []
  const params: unknown[] = []
  if (!includeInactive) where.push('p.is_active = 1')
  if (search.trim()) {
    where.push('(p.name LIKE ? OR COALESCE(p.sku, \'\') LIKE ? OR COALESCE(p.hsn_code, \'\') LIKE ? OR COALESCE(c.name, \'\') LIKE ?)')
    params.push(like, like, like, like)
  }
  const sql = `
    SELECT p.*, c.name category_name, s.name supplier_name
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN suppliers s ON s.id = p.supplier_id
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY p.is_active DESC, p.name COLLATE NOCASE`
  const rows = db.prepare(sql).all(...params) as ProductRow[]
  if (rows.length === 0) return []
  const allUnits = db.prepare('SELECT * FROM product_units ORDER BY factor_to_base ASC').all() as UnitRow[]
  const unitMap = new Map<number, ProductUnit[]>()
  for (const u of allUnits) {
    const arr = unitMap.get(u.product_id) ?? []
    arr.push(mapUnit(u))
    unitMap.set(u.product_id, arr)
  }
  return rows.map((r) => mapProduct(r, unitMap.get(r.id) ?? []))
}

export function getProductById(id: number): Product {
  const db = getDb()
  const row = db.prepare(`
    SELECT p.*, c.name category_name, s.name supplier_name
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN suppliers s ON s.id = p.supplier_id
     WHERE p.id = ?`).get(id) as ProductRow | undefined
  if (!row) throw new Error('Product not found')
  const units = (db.prepare('SELECT * FROM product_units WHERE product_id = ? ORDER BY factor_to_base ASC').all(id) as UnitRow[]).map(mapUnit)
  return mapProduct(row, units)
}

export function saveProduct(input: ProductInput): Product {
  const name = input.name.trim()
  if (!name) throw new Error('Product name is required')
  const baseUnit = (input.baseUnit || 'piece').trim()
  const sku = input.sku?.trim() || null
  const hsnCode = input.hsnCode?.trim() || null
  const notes = input.notes?.trim() || null
  const purchase = Math.max(0, Math.round(input.purchasePricePaise || 0))
  const retail = Math.max(0, Math.round(input.retailPricePaise || 0))
  const wholesale = Math.max(0, Math.round(input.wholesalePricePaise || 0))
  const gstBp = Math.max(0, Math.min(10000, Math.round(input.gstRateBp || 0)))
  const minStock = Number.isFinite(input.minStock) ? Math.max(0, input.minStock) : 0
  const isActive = input.isActive === false ? 0 : 1

  const db = getDb()
  const tx = db.transaction(() => {
    let id: number
    if (input.id) {
      db.prepare(`
        UPDATE products SET
          name=?, sku=?, category_id=?, supplier_id=?, base_unit=?,
          purchase_price_paise=?, retail_price_paise=?, wholesale_price_paise=?,
          gst_rate_bp=?, hsn_code=?, min_stock=?, notes=?, is_active=?,
          updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id=?`).run(
        name, sku, input.categoryId || null, input.supplierId || null, baseUnit,
        purchase, retail, wholesale, gstBp, hsnCode, minStock, notes, isActive, input.id
      )
      id = input.id
    } else {
      const res = db.prepare(`
        INSERT INTO products (
          name, sku, category_id, supplier_id, base_unit,
          purchase_price_paise, retail_price_paise, wholesale_price_paise,
          gst_rate_bp, hsn_code, min_stock, notes, is_active
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        name, sku, input.categoryId || null, input.supplierId || null, baseUnit,
        purchase, retail, wholesale, gstBp, hsnCode, minStock, notes, isActive
      )
      id = Number(res.lastInsertRowid)
      const opening = Number(input.openingStock ?? 0)
      if (Number.isFinite(opening) && opening !== 0) {
        db.prepare(`
          INSERT INTO stock_movements (product_id, movement_type, qty_change_base, unit_cost_paise, reason)
          VALUES (?, 'opening', ?, ?, 'Opening stock')`).run(id, opening, purchase)
      }
    }

    db.prepare('DELETE FROM product_units WHERE product_id = ?').run(id)
    const insertUnit = db.prepare(`
      INSERT INTO product_units (product_id, unit_name, factor_to_base, retail_price_paise, wholesale_price_paise, is_default_sale)
      VALUES (?,?,?,?,?,?)`)
    const seen = new Set<string>()
    for (const u of input.units || []) {
      const uName = u.unitName.trim()
      if (!uName || uName.toLowerCase() === baseUnit.toLowerCase() || seen.has(uName.toLowerCase())) continue
      const factor = Number(u.factorToBase)
      if (!Number.isFinite(factor) || factor <= 0) throw new Error(`Invalid conversion factor for unit "${uName}"`)
      seen.add(uName.toLowerCase())
      insertUnit.run(
        id, uName, factor,
        u.retailPricePaise == null ? null : Math.max(0, Math.round(u.retailPricePaise)),
        u.wholesalePricePaise == null ? null : Math.max(0, Math.round(u.wholesalePricePaise)),
        u.isDefaultSale ? 1 : 0
      )
    }
    return id
  })

  const id = tx()
  return getProductById(id)
}

export function adjustStock(productId: number, qtyChangeBase: number, reason: string): Product {
  const cleanReason = reason.trim()
  if (!cleanReason) throw new Error('A reason is required for stock adjustments')
  if (!Number.isFinite(qtyChangeBase) || qtyChangeBase === 0) throw new Error('Quantity change must be non-zero')
  const db = getDb()
  db.prepare(`
    INSERT INTO stock_movements (product_id, movement_type, qty_change_base, reason)
    VALUES (?, 'adjustment', ?, ?)`).run(productId, qtyChangeBase, cleanReason)
  return getProductById(productId)
}

export function listStockMovements(productId: number): StockMovement[] {
  return getDb().prepare(`
    SELECT id, product_id productId, movement_type movementType, qty_change_base qtyChangeBase,
           unit_cost_paise unitCostPaise, reference_type referenceType, reference_id referenceId,
           reason, created_at createdAt
      FROM stock_movements WHERE product_id = ? ORDER BY id DESC LIMIT 100`).all(productId) as StockMovement[]
}
