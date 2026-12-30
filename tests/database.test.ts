import Database from 'better-sqlite3'
import { describe, expect, it } from 'vitest'
import { runMigrations, applyPragmas } from '../src/main/db/database'
import { LATEST_SCHEMA_VERSION } from '../src/main/db/migrations'
import { toCsv } from '../src/main/services/csv'

const fresh = () => { const d = new Database(':memory:'); applyPragmas(d); runMigrations(d); return d }

describe('schema', () => {
  it('migrates to latest, is idempotent, seeds settings', () => {
    const d = fresh()
    expect(runMigrations(d)).toBe(LATEST_SCHEMA_VERSION)
    expect((d.prepare(`SELECT value FROM settings WHERE key='brand_name'`).get() as { value: string }).value).toBe('GPSCo')
    expect(d.pragma('foreign_keys', { simple: true })).toBe(1)
  })
  it('stock ledger drives stock and is append-only', () => {
    const d = fresh()
    d.prepare(`INSERT INTO products (id,name) VALUES (1,'Paper cup')`).run()
    d.prepare(`INSERT INTO stock_movements (product_id,movement_type,qty_change_base) VALUES (1,'opening',100)`).run()
    d.prepare(`INSERT INTO stock_movements (product_id,movement_type,qty_change_base) VALUES (1,'sale',-30)`).run()
    expect((d.prepare('SELECT stock_qty q FROM products WHERE id=1').get() as { q: number }).q).toBe(70)
    expect(() => d.prepare('DELETE FROM stock_movements').run()).toThrow(/append-only/)
    expect(() => d.prepare('UPDATE stock_movements SET qty_change_base=1').run()).toThrow(/append-only/)
  })
  it('requires a reason for adjustments', () => {
    const d = fresh()
    d.prepare(`INSERT INTO products (id,name) VALUES (1,'Foil')`).run()
    expect(() => d.prepare(`INSERT INTO stock_movements (product_id,movement_type,qty_change_base) VALUES (1,'adjustment',5)`).run()).toThrow()
    d.prepare(`INSERT INTO stock_movements (product_id,movement_type,qty_change_base,reason) VALUES (1,'adjustment',5,'count correction')`).run()
  })
  it('keeps invoice history when a product is deleted', () => {
    const d = fresh()
    d.prepare(`INSERT INTO products (id,name) VALUES (1,'Tea bag')`).run()
    d.prepare(`INSERT INTO invoices (id,invoice_no,fiscal_year,seq,invoice_date,customer_name) VALUES (1,'INV/1','2026-27',1,'2026-12-19','Walk-in')`).run()
    d.prepare(`INSERT INTO invoice_items (invoice_id,line_no,product_id,product_name,unit_name,quantity,unit_price_paise) VALUES (1,1,1,'Tea bag','pcs',2,500)`).run()
    d.prepare('DELETE FROM products WHERE id=1').run()
    const r = d.prepare('SELECT product_id, product_name FROM invoice_items').get() as { product_id: number | null; product_name: string }
    expect(r).toEqual({ product_id: null, product_name: 'Tea bag' })
  })
})

describe('csv', () => {
  it('escapes and neutralises formulas', () => {
    expect(toCsv([{ a: 'x,y', b: '=1+1', c: 5 }])).toBe('a,b,c\r\n"x,y",\'=1+1,5\r\n')
  })
})
