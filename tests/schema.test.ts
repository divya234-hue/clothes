import { readFileSync } from 'node:fs'
import { randomUUID as uuid } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import { beforeAll, expect, test } from 'vitest'
import { returnMaths, today } from '../src/lib/bill'

let db: PGlite
const M = uuid(), S = uuid(), X = uuid()
async function as<T = any>(who: string | null, fn: string, args: Record<string, unknown> = {}): Promise<T> {
  await db.query(`select set_config('request.jwt.claim.sub',$1,false)`, [who ?? ''])
  await db.exec(`set role ${who ? 'authenticated' : 'anon'}`)
  try {
    const k = Object.keys(args)
    const r = await db.query<any>(`select public.${fn}(${k.map((n, i) => `${n} => $${i + 1}`).join(',')}) x`, k.map(n => args[n]))
    return r.rows[0].x
  } finally { await db.exec('reset role') }
}
const num = async (q: string) => Number((await db.query<any>(q)).rows[0].x)
const bill = (who: string, items: any[], discount: number, total: number, o: any = {}) =>
  as<number>(who, 'make_bill', { p_uid: uuid(), p_items: JSON.stringify(items), p_discount: discount, p_total: total, p_pay: 'CASH', p_customer: 'Asha', p_phone: '9876543210', ...o })
const ret = (who: string, b: number, items: any[], payable: number, o: any = {}) =>
  as<any>(who, 'make_return', { p_uid: uuid(), p_bill: b, p_items: JSON.stringify(items), p_pay: 'CASH', p_payable: payable, ...o })
const product = async (name: string, vs: any[], who = M) => {
  const id = await as<number>(who, 'save_product', { p_id: null, p_name: name, p_category: '', p_variants: JSON.stringify(vs) })
  const s = await as<any[]>(M, 'get_stock'); return s.find(p => p.id == id)
}
const qty = (id: number) => num(`select qty x from variants where id=${id}`)

beforeAll(async () => {
  db = new PGlite()
  await db.exec(readFileSync('tests/stubs.sql', 'utf8')); await db.exec(readFileSync('supabase/schema.sql', 'utf8'))
  for (const f of ['002_din_band', '003_maal_scan', '004_staff_rok']) await db.exec(readFileSync(`supabase/${f}.sql`, 'utf8'))
  for (const [id, e] of [[M, 'malik@x'], [S, 'staff@x'], [X, 'new@x']]) await db.query('insert into auth.users(id,email,raw_user_meta_data) values ($1,$2,$3)', [id, e, JSON.stringify({ name: e.split('@')[0] })])
})
test('first account is owner, others wait', async () => {
  expect(await as(M, 'my_profile')).toMatchObject({ role: 'malik', active: true })
  expect(await as(S, 'my_profile')).toMatchObject({ role: 'staff', active: false })
  await expect(as(S, 'get_stock')).rejects.toThrow(/chalu nahi/)
  await expect(as(S, 'set_staff', { p_id: S, p_role: 'malik', p_active: true })).rejects.toThrow(/sirf malik/)
  await as(M, 'set_staff', { p_id: S, p_role: 'staff', p_active: true })
  expect(await as(S, 'get_stock')).toEqual([])
  await expect(as(M, 'set_staff', { p_id: M, p_role: 'staff', p_active: false })).rejects.toThrow()
})
test('staff and strangers cannot reach cost, profit or tables', async () => {
  const p = await product('Secret', [{ size: 'M', colour: 'Red', price: 500, qty: 5, cost: 300 }])
  expect(p.variants[0].cost).toBe(300)
  expect(JSON.stringify(await as(S, 'get_stock'))).not.toContain('300')
  for (const f of ['get_backup', 'get_staff']) await expect(as(S, f)).rejects.toThrow(/sirf malik/)
  await expect(as(S, 'get_report', { p_from: today(), p_to: today() })).rejects.toThrow(/sirf malik/)
  await expect(as(null, 'get_stock')).rejects.toThrow(/permission denied/)
  expect(await as(null, 'ping')).toBe('ok')
  await db.exec('set role authenticated')
  try {
    for (const t of ['costs', 'bill_item_costs', 'bills', 'profiles', 'returns']) await expect(db.query(`select * from ${t}`)).rejects.toThrow(/permission denied/)
    await expect(db.query('update variants set qty=99')).rejects.toThrow(/permission denied/)
    await expect(db.query(`select _bill(null,null,null,0,0,'CASH','','')`)).rejects.toThrow(/permission denied/)
  } finally { await db.exec('reset role') }
  await db.query(`select set_config('request.jwt.claim.sub',$1,false)`, [X]); await db.exec('set role authenticated')
  try { expect((await db.query('select * from variants')).rows).toHaveLength(0) } finally { await db.exec('reset role') }
})
test('staff cannot set cost', async () => {
  const p = await product('ByStaff', [{ size: 'S', colour: '', price: 200, qty: 1, cost: 1 }], S)
  expect(p.variants[0].cost).toBeNull()
})
test('bill reduces stock once, even on retry; oversell and stale price are refused', async () => {
  const v = (await product('Shirt', [{ size: 'M', colour: 'Blue', price: 500, qty: 3, cost: 300 }])).variants[0]
  const uid = uuid(), a = await bill(S, [{ variant_id: v.id, qty: 1 }, { variant_id: v.id, qty: 1 }], 100, 900, { p_uid: uid })
  expect(await bill(S, [{ variant_id: v.id, qty: 2 }], 100, 900, { p_uid: uid })).toBe(a)
  expect(await qty(v.id)).toBe(1)
  await expect(bill(S, [{ variant_id: v.id, qty: 2 }], 0, 1000)).rejects.toThrow(/sirf 1 piece/)
  await expect(bill(S, [{ variant_id: v.id, qty: 1 }], 0, 400)).rejects.toThrow(/daam abhi badla/)
  await expect(bill(S, [{ variant_id: v.id, qty: 1 }], 600, -100)).rejects.toThrow(/Discount/)
  await expect(bill(S, [{ variant_id: v.id, qty: -1 }], 0, -500)).rejects.toThrow()
  expect(await qty(v.id)).toBe(1)
})
test('returns refund what was paid, never twice; SQL and screen agree', async () => {
  const p = await product('Kurti', [{ size: 'M', colour: '', price: 333.33, qty: 5, cost: 200 }, { size: 'L', colour: '', price: 333.33, qty: 5 }, { size: 'XL', colour: '', price: 450, qty: 5 }])
  const [m, l, xl] = p.variants
  const id = await bill(S, [{ variant_id: m.id, qty: 3 }], 99.99, 900)
  let paid = 0
  for (let i = 0; i < 3; i++) {
    const b = await as<any>(S, 'get_bill', { p_id: id }), it = b.items[0]
    const r = returnMaths(b, [{ item_id: it.id, price: it.price, qty: 1 }]); paid -= Math.round(r.payable * 100)
    const uid = uuid()
    await ret(M, id, [{ item_id: it.id, qty: 1 }], r.payable, { p_uid: uid }); await ret(M, id, [{ item_id: it.id, qty: 1 }], r.payable, { p_uid: uid })
  }
  expect(paid).toBe(90000); expect(await qty(m.id)).toBe(5)
  const it = (await as<any>(S, 'get_bill', { p_id: id })).items[0]
  await expect(ret(M, id, [{ item_id: it.id, qty: 1 }], -300)).rejects.toThrow(/pehle hi wapas/)
  // same price swap: free. dearer: only the difference.
  const id2 = await bill(S, [{ variant_id: m.id, qty: 2 }], 66.66, 600), i2 = (await as<any>(S, 'get_bill', { p_id: id2 })).items[0]
  const r = await ret(M, id2, [{ item_id: i2.id, qty: 1, to_variant: l.id }], 0)
  expect([await qty(m.id), await qty(l.id)]).toEqual([4, 4])
  const nb = await as<any>(M, 'get_bill', { p_id: r.new_bill_id }); expect(nb).toMatchObject({ total: 300, credit: 300, from_bill: id2, customer: 'Asha' })
  const b2 = await as<any>(S, 'get_bill', { p_id: id2 })
  const q = returnMaths(b2, [{ item_id: i2.id, price: i2.price, qty: 1, to: { variant_id: xl.id, price: 450 } }]).payable
  expect(q).toBe(116.67)
  await expect(ret(M, id2, [{ item_id: i2.id, qty: 1, to_variant: xl.id }], 1)).rejects.toThrow(/Hisaab badal/)
  await ret(M, id2, [{ item_id: i2.id, qty: 1, to_variant: xl.id }], q); expect(await qty(xl.id)).toBe(4)
})
test('stock edit: logged, never negative, idempotent, stocked size cannot vanish', async () => {
  const p = await product('Jeans', [{ size: '32', colour: 'Black', price: 900, qty: 2 }]), v = p.variants[0], uid = uuid()
  for (let i = 0; i < 2; i++) await as(S, 'adjust_stock', { p_uid: uid, p_variant: v.id, p_delta: 5, p_reason: 'Naya maal' })
  expect(await qty(v.id)).toBe(7)
  await expect(as(M, 'adjust_stock', { p_uid: uuid(), p_variant: v.id, p_delta: -8, p_reason: '' })).rejects.toThrow(/sirf 7/)
  const save = (vs: any[]) => as(M, 'save_product', { p_id: p.id, p_name: 'Jeans', p_category: '', p_variants: JSON.stringify(vs) })
  await expect(save([{ size: '34', colour: 'Black', price: 900 }])).rejects.toThrow(/stock bacha/)
  await expect(save([{ ...v }, { size: '32', colour: 'black', price: 900 }])).rejects.toThrow(/do baar/)
  await expect(save([{ ...v }, { size: '34', colour: '', price: 900, barcode: v.barcode }])).rejects.toThrow(/barcode/)
  await expect(as(M, 'archive_product', { p_id: p.id })).rejects.toThrow(/stock bacha/)
  await expect(as(S, 'archive_product', { p_id: p.id })).rejects.toThrow(/sirf malik/)
})
test('report adds up to money and cost', async () => {
  await db.exec('truncate return_items, returns, bill_item_costs, bill_items, bills')
  const p = await product('Top', [{ size: 'M', colour: '', price: 500, qty: 9, cost: 300 }, { size: 'L', colour: '', price: 600, qty: 9 }]), [m, l] = p.variants
  const a = await bill(S, [{ variant_id: m.id, qty: 2 }], 100, 900)                       // cash 900, profit 300
  await bill(S, [{ variant_id: l.id, qty: 1 }], 0, 600, { p_pay: 'UPI' })                 // cost unknown
  const it = (await as<any>(S, 'get_bill', { p_id: a })).items[0]
  await ret(M, a, [{ item_id: it.id, qty: 1 }], -450)                                     // cash -450, profit -150
  let r = await as<any>(M, 'get_report', { p_from: today(), p_to: today() })
  expect(r).toMatchObject({ bills: 2, sales: 1500, returns: 450, cash: 450, upi: 600, pieces: 2, profit: 150, no_cost: 1 })
  await as(M, 'save_product', { p_id: p.id, p_name: 'Top', p_category: '', p_variants: JSON.stringify([m, { ...l, cost: 350 }]) })
  r = await as<any>(M, 'get_report', { p_from: today(), p_to: today() })
  expect(r).toMatchObject({ profit: 400, no_cost: 0 }); expect(r.days[0]).toMatchObject({ net: 1050, profit: 400 })
  expect(Object.keys(await as<any>(M, 'get_backup'))).toHaveLength(7)
  expect(await as<any[]>(M, 'get_bills', { p_search: '9876', p_before: null })).toHaveLength(2)
})

// ---------- Din band karna ----------
const entry = (who: string, kind: string, amount: number, o: any = {}) =>
  as<number>(who, 'add_cash_entry', { p_uid: uuid(), p_kind: kind, p_category: kind === 'kharcha' ? 'Chai-nashta' : '', p_note: '', p_amount: amount, p_pay: 'CASH', ...o })
const close = (who: string, counted: number, opening: number | null = null, o: any = {}) =>
  as<any>(who, 'close_day', { p_uid: uuid(), p_counted: counted, p_opening: opening, p_note: '', ...o })
const wipe = () => db.exec('truncate cash_entries, day_closes, return_items, returns, bill_item_costs, bill_items, bills')
const report = () => as<any>(M, 'get_report', { p_from: today(), p_to: today() })
const line = async (b: number) => (await as<any>(M, 'get_bill', { p_id: b })).items[0]

test('expected cash: cash bill, UPI bill, cash refund, exchange, kharcha, nikala and dala together', async () => {
  await wipe()
  const [m, l, xs] = (await product('Galla', [{ size: 'M', colour: '', price: 500, qty: 20 }, { size: 'L', colour: '', price: 700, qty: 20 }, { size: 'XS', colour: '', price: 400, qty: 20 }])).variants
  const a = await bill(S, [{ variant_id: m.id, qty: 4 }], 0, 2000)                          // +2000
  const u = await bill(S, [{ variant_id: m.id, qty: 1 }], 0, 500, { p_pay: 'UPI' })         // 0
  const ia = await line(a), iu = await line(u)
  await ret(M, a, [{ item_id: ia.id, qty: 1 }], -500)                                       // -500
  await ret(M, a, [{ item_id: ia.id, qty: 1, to_variant: l.id }], 200)                      // +200
  await ret(M, a, [{ item_id: ia.id, qty: 1, to_variant: xs.id }], -100)                    // -100
  await ret(M, u, [{ item_id: iu.id, qty: 1 }], -500, { p_pay: 'UPI' })                     // 0
  await entry(M, 'kharcha', 60); await entry(M, 'kharcha', 900, { p_pay: 'UPI' })           // -60
  await entry(M, 'nikala', 300); await entry(M, 'dala', 50, { p_pay: 'UPI' })               // -300 +50, hamesha cash
  expect(await close(M, 2240, 1000)).toMatchObject({ opening: 1000, expected: 2290, counted: 2240, diff: -50 })
  expect(await num('select (select count(*) from bills where close_id is null) + (select count(*) from returns where close_id is null) + (select count(*) from cash_entries where close_id is null) x')).toBe(0)
  expect(await as(M, 'get_cash_entries')).toEqual([])
})
test('second close starts from the first counted amount and counts only new rows', async () => {
  await wipe()
  const [v] = (await product('Doosra din', [{ size: 'M', colour: '', price: 100, qty: 9 }])).variants
  await bill(S, [{ variant_id: v.id, qty: 1 }], 0, 100)
  await close(M, 580, 500)
  // Date se nahi, close_id se: purani tareekh wali khuli entry bhi agle close mein ginti hai.
  const b = await bill(S, [{ variant_id: v.id, qty: 2 }], 0, 200)
  await db.query(`update bills set created_at = now() - interval '2 days' where id = $1`, [b])
  expect(await close(M, 780, 9999)).toMatchObject({ opening: 580, expected: 780, diff: 0 })
  expect(await close(M, 790)).toMatchObject({ opening: 780, expected: 780, diff: 10 })
})
test('first close: only malik, needs opening cash, counts only today but stamps older rows', async () => {
  await wipe()
  const [v] = (await product('Pehla', [{ size: 'M', colour: '', price: 100, qty: 9 }])).variants
  const old = await bill(S, [{ variant_id: v.id, qty: 3 }], 0, 300), e = await entry(M, 'nikala', 40)
  await db.query(`update bills set created_at = (date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata') - interval '1 minute' where id = $1`, [old])
  await db.query(`update cash_entries set created_at = now() - interval '1 day' where id = $1`, [e])
  await bill(S, [{ variant_id: v.id, qty: 1 }], 0, 100)
  await expect(close(S, 100, 0)).rejects.toThrow(/sirf malik/)
  await expect(close(M, 100)).rejects.toThrow(/pehle se kitna cash/)
  expect(await num('select count(*) x from day_closes')).toBe(0)
  expect(await close(M, 300, 200)).toMatchObject({ expected: 300, diff: 0 })
  expect(await num('select count(*) x from bills where close_id is null')).toBe(0)
  expect(await close(M, 300)).toMatchObject({ expected: 300, diff: 0 })
})
test('retry with the same uid adds an expense or a close only once', async () => {
  await wipe()
  const a = uuid(), c = uuid(), d = uuid()
  const id = await entry(M, 'kharcha', 100, { p_uid: a })
  expect(await entry(M, 'kharcha', 100, { p_uid: a })).toBe(id)
  expect(await as<any[]>(M, 'get_cash_entries')).toHaveLength(1)
  const r = await close(M, 400, 500, { p_uid: c })
  await entry(M, 'kharcha', 30)
  expect(await close(M, 1, 2, { p_uid: c })).toEqual(r)
  expect(await num('select count(*) x from day_closes')).toBe(1)
  expect(await as<any[]>(M, 'get_cash_entries')).toHaveLength(1)
  expect(await close(M, 370, null, { p_uid: d })).toEqual(await close(M, 370, null, { p_uid: d }))
  expect(await num('select count(*) x from day_closes')).toBe(2)
})
test('cancelled kharcha is ignored and kept; a closed one cannot be cancelled; staff cannot cancel', async () => {
  await wipe()
  const a = await entry(M, 'kharcha', 100), b = await entry(M, 'kharcha', 30)
  await expect(as(S, 'cancel_cash_entry', { p_id: a })).rejects.toThrow(/sirf malik/)
  await as(M, 'cancel_cash_entry', { p_id: a }); await as(M, 'cancel_cash_entry', { p_id: a }) // retry par bhi theek
  expect(await report()).toMatchObject({ kharcha: 30 })
  expect(await close(M, 470, 500)).toMatchObject({ expected: 470, diff: 0 })
  await expect(as(M, 'cancel_cash_entry', { p_id: b })).rejects.toThrow(/din band/)
  await expect(as(M, 'cancel_cash_entry', { p_id: 999999 })).rejects.toThrow(/nahi mili/)
  expect(await num('select count(*) x from cash_entries')).toBe(2)
  expect(await report()).toMatchObject({ kharcha: 30 })
})
test('strangers cannot reach kharcha or din band', async () => {
  await expect(as(X, 'get_cash_entries')).rejects.toThrow(/chalu nahi/)
  await expect(entry(X, 'kharcha', 5)).rejects.toThrow(/chalu nahi/); await expect(close(X, 5)).rejects.toThrow(/chalu nahi/)
  for (const f of ['get_cash_entries', 'get_closes', 'get_report', 'get_backup']) await expect(as(null, f, f === 'get_report' ? { p_from: today(), p_to: today() } : {})).rejects.toThrow(/permission denied/)
  await db.exec('set role authenticated')
  try { for (const t of ['cash_entries', 'day_closes']) await expect(db.query(`select * from ${t}`)).rejects.toThrow(/permission denied/) } finally { await db.exec('reset role') }
})
test('bad amounts and kinds are refused in plain words', async () => {
  await wipe()
  for (const n of [0, -5, 0.001, 'NaN', null] as any[]) await expect(entry(M, 'kharcha', n)).rejects.toThrow(/Rakam/)
  await expect(entry(M, 'udhaar', 5)).rejects.toThrow(/galat/)
  await expect(entry(M, 'kharcha', 5, { p_pay: 'CARD' })).rejects.toThrow(/Cash ya UPI/)
  for (const n of [-1, 'NaN', null] as any[]) { await expect(close(M, n, 0)).rejects.toThrow(/ginti/); if (n !== null) await expect(close(M, 0, n)).rejects.toThrow(/pehle se kitna cash/) }
})
test('report: kharcha and net_profit are right, nikala and dala do not touch profit', async () => {
  await wipe()
  const [v] = (await product('Munafa', [{ size: 'M', colour: '', price: 500, qty: 9, cost: 300 }])).variants
  await bill(S, [{ variant_id: v.id, qty: 2 }], 0, 1000)
  await entry(M, 'kharcha', 50.5); await entry(M, 'kharcha', 100, { p_pay: 'UPI' }); await entry(M, 'nikala', 500); await entry(M, 'dala', 70)
  const y = await entry(M, 'kharcha', 999)
  await db.query(`update cash_entries set created_at = now() - interval '1 day' where id = $1`, [y])
  expect(await report()).toMatchObject({ sales: 1000, cash: 1000, profit: 400, kharcha: 150.5, net_profit: 249.5 })
  await close(M, 0, 0)
  expect(await report()).toMatchObject({ profit: 400, kharcha: 150.5, net_profit: 249.5 })
  const b = await as<any>(M, 'get_backup')
  expect(b.Kharcha).toHaveLength(5); expect(b['Din band']).toHaveLength(1)
})
test('002 runs on a database that already has bills and returns', async () => {
  const main = db; db = new PGlite()
  try {
    for (const f of ['tests/stubs.sql', 'supabase/schema.sql']) await db.exec(readFileSync(f, 'utf8'))
    await db.query('insert into auth.users(id,email) values ($1,$2)', [M, 'malik@x'])
    const [v] = (await product('Purana', [{ size: 'M', colour: '', price: 100, qty: 9, cost: 60 }])).variants
    const b = await bill(M, [{ variant_id: v.id, qty: 3 }], 0, 300), it = (await as<any>(M, 'get_bill', { p_id: b })).items[0]
    await ret(M, b, [{ item_id: it.id, qty: 1 }], -100)
    const all = async () => [await as(M, 'get_bill', { p_id: b }), await as(M, 'get_stock')], before = await all(), rep = await report(), bk = await as<any>(M, 'get_backup')
    await db.exec(readFileSync('supabase/002_din_band.sql', 'utf8'))
    expect(await all()).toEqual(before)
    expect(await report()).toEqual({ ...rep, kharcha: 0, net_profit: rep.profit })
    expect(await as(M, 'get_backup')).toEqual({ ...bk, Kharcha: [], 'Din band': [] })
    expect(await close(M, 700, 500)).toMatchObject({ expected: 700, diff: 0 })
  } finally { await db.close(); db = main }
})

// ---------- Maal aaya (scan) ----------
const maal = (who: string | null, code: string | null, o: any = {}) =>
  as<number>(who, 'receive_new', { p_uid: uuid(), p_barcode: code, p_name: 'Scan kurti', p_size: 'M', p_colour: 'Laal', p_price: 500, p_cost: 300, p_qty: 2, ...o })
const cost = (id: number) => num(`select coalesce((select cost from costs where variant_id=${id}),-1) x`)

test('new barcode makes the item once, with stock, cost and a log line; same uid changes nothing', async () => {
  const uid = uuid(), id = await maal(M, ' 890001 ', { p_uid: uid })
  expect(await maal(M, '890001', { p_uid: uid, p_qty: 7, p_price: 1 })).toBe(id)
  expect(await qty(id)).toBe(2); expect(await cost(id)).toBe(300)
  const p = (await as<any[]>(S, 'get_stock')).filter(x => x.name === 'Scan kurti')
  expect(p).toHaveLength(1); expect(p[0].variants).toMatchObject([{ id, barcode: '890001', size: 'M', colour: 'Laal', price: 500, qty: 2, cost: null }])
  expect((await db.query<any>('select delta, staff_name from stock_moves where uid = $1', [uid])).rows).toEqual([{ delta: 2, staff_name: 'malik' }])
})
test('a barcode already in stock only gains pieces', async () => {
  const id = await maal(S, '890001', { p_name: 'Kuch aur', p_price: 1, p_cost: 1, p_qty: 3 })
  expect(await qty(id)).toBe(5); expect(await cost(id)).toBe(300)
  expect(await num(`select price x from variants where id=${id}`)).toBe(500)
  expect(await num("select count(*) x from products where name = 'Kuch aur'")).toBe(0)
})
test('same name in any case joins the same item; staff cost is not saved', async () => {
  const id = await maal(S, '890002', { p_name: ' SCAN Kurti ', p_size: 'L' })
  expect(await cost(id)).toBe(-1)
  expect(await num("select count(*) x from products where lower(name) = 'scan kurti'")).toBe(1)
  await expect(maal(M, '890003', { p_size: 'l', p_colour: 'laal' })).rejects.toThrow(/doosre barcode/)
  await db.query("update products set active = false where name = 'Scan kurti'")
  await maal(M, '890004'); expect(await num("select count(*) x from products where lower(name) = 'scan kurti'")).toBe(2)
})
test('scan: bad price, name, barcode, pieces and strangers are refused, nothing is saved', async () => {
  const n = await num('select (select count(*) from variants) + (select count(*) from products) + (select count(*) from stock_moves) x')
  for (const p of [0, -1, 0.001, 'NaN', null] as any[]) await expect(maal(M, '890009', { p_price: p })).rejects.toThrow(/Bikri daam/)
  for (const p of [-1, 'NaN'] as any[]) await expect(maal(M, '890009', { p_cost: p })).rejects.toThrow(/Kharid daam/)
  for (const p of ['  ', null]) { await expect(maal(M, '890009', { p_name: p })).rejects.toThrow(/naam/); await expect(maal(M, p)).rejects.toThrow(/Barcode/) }
  for (const p of [0, -2, null]) await expect(maal(M, '890009', { p_qty: p })).rejects.toThrow(/piece/)
  await expect(maal(X, '890009')).rejects.toThrow(/chalu nahi/); await expect(maal(null, '890009')).rejects.toThrow(/permission denied/)
  expect(await num('select (select count(*) from variants) + (select count(*) from products) + (select count(*) from stock_moves) x')).toBe(n)
})

// ---------- Staff ki rok (004) ----------
const ROK = 'Ye sirf malik kar sakte hain.'
const adj = (who: string, v: number, d: number, o: any = {}) => as<number>(who, 'adjust_stock', { p_uid: uuid(), p_variant: v, p_delta: d, p_reason: 'Galat scan', ...o })

test('staff calling any malik-only function directly is refused and nothing is saved', async () => {
  await wipe()
  const [v] = (await product('Rok', [{ size: 'M', colour: '', price: 100, qty: 9 }])).variants
  const b = await bill(S, [{ variant_id: v.id, qty: 1 }], 0, 100), it = await line(b), e = await entry(M, 'kharcha', 10)
  await close(M, 90, 0)
  const all = () => as(M, 'get_backup'), before = await all(), day = { p_from: today(), p_to: today() }
  const calls: [string, any][] = [['get_bills', { p_search: '', p_before: null }], ['get_cash_entries', {}], ['get_closes', {}], ['get_moves', { p_variant: v.id }], ['cancel_cash_entry', { p_id: e }],
    ['make_return', { p_uid: uuid(), p_bill: b, p_items: JSON.stringify([{ item_id: it.id, qty: 1 }]), p_pay: 'CASH', p_payable: -100 }],
    ...['kharcha', 'nikala', 'dala'].map((k): [string, any] => ['add_cash_entry', { p_uid: uuid(), p_kind: k, p_category: '', p_note: '', p_amount: 5, p_pay: 'CASH' }]),
    ['close_day', { p_uid: uuid(), p_counted: 90, p_opening: null, p_note: '' }], ['get_report', day], ['get_backup', {}], ['get_staff', {}], ['archive_product', { p_id: 1 }],
    ['set_staff', { p_id: S, p_role: 'malik', p_active: true }], ['save_shop', { p: '{}' }]]
  for (const [f, a] of calls) await expect(as(S, f, a), f).rejects.toThrow(ROK)
  expect(await all()).toEqual(before)
})
test('staff make a new item but cannot touch an old one: name, price, size, barcode', async () => {
  const p = await product('Staff ka naya', [{ size: 'M', colour: '', price: 100, qty: 2, cost: 5 }], S), v = p.variants[0]
  expect(v).toMatchObject({ qty: 2, cost: null })
  const save = (who: string, id: number | null, vs: any[]) => as(who, 'save_product', { p_id: id, p_name: 'Badla', p_category: '', p_variants: JSON.stringify(vs) })
  for (const x of [{ price: 1 }, { size: 'L' }, { barcode: '777' }]) await expect(save(S, p.id, [{ ...v, ...x }])).rejects.toThrow(ROK)
  await expect(save(S, p.id, [{ ...v }, { size: 'XL', colour: '', price: 5 }])).rejects.toThrow(ROK)
  await expect(save(S, null, [{ ...v, price: 1 }])).rejects.toThrow() // naye item ke bahane purane size ki id
  expect((await as<any[]>(M, 'get_stock')).find(x => x.id === p.id)).toEqual(p)
  await save(M, p.id, [{ ...v, price: 150 }]); expect(await num(`select price x from variants where id=${v.id}`)).toBe(150)
})
test('staff open only their own bill of today; no cost inside; malik opens all', async () => {
  const [v] = (await product('Bill rok', [{ size: 'M', colour: '', price: 100, qty: 9, cost: 77 }])).variants
  const mine = await bill(S, [{ variant_id: v.id, qty: 1 }], 0, 100), other = await bill(M, [{ variant_id: v.id, qty: 1 }], 0, 100), old = await bill(S, [{ variant_id: v.id, qty: 1 }], 0, 100)
  const at = (t: string) => db.query(`update bills set created_at = (date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata') ${t} where id = $1`, [old])
  const see = (who: string, id: number) => as<any>(who, 'get_bill', { p_id: id })
  const b = await see(S, mine); expect(b).toMatchObject({ id: mine, total: 100 }); expect(JSON.stringify(b)).not.toMatch(/cost|77/)
  await at('+ interval \'0\''); expect(await see(S, old)).toMatchObject({ id: old })
  await at("- interval '1 second'"); for (const id of [other, old, 999999]) await expect(see(S, id)).rejects.toThrow(ROK)
  for (const id of [mine, other, old]) expect(await see(M, id)).toMatchObject({ id })
  expect(await see(M, 999999)).toBeNull()
})
test('staff add freely, but take back only what they themselves added to that item today', async () => {
  const [v, w] = (await product('Ghata', [{ size: 'M', colour: '', price: 100, qty: 10 }, { size: 'L', colour: '', price: 100, qty: 10 }])).variants
  await expect(adj(S, v.id, -1)).rejects.toThrow(ROK)
  await adj(M, v.id, 5); await expect(adj(S, v.id, -1)).rejects.toThrow(ROK) // malik ka joda hua
  await adj(S, v.id, 1); await adj(S, v.id, 19)
  await expect(adj(S, w.id, -1)).rejects.toThrow(ROK); await expect(adj(S, v.id, -21)).rejects.toThrow(ROK)
  await bill(S, [{ variant_id: v.id, qty: 2 }], 0, 200) // bechna alag baat hai, chhoot nahi ghatati
  const uid = uuid(); await adj(S, v.id, -5, { p_uid: uid }); expect(await adj(S, v.id, -5, { p_uid: uid })).toBe(28)
  await expect(adj(S, v.id, -16, { p_reason: 'Bill #1' })).rejects.toThrow(ROK)
  await expect(adj(S, v.id, -1, { p_uid: null, p_reason: 'Bill #1' })).rejects.toThrow()
  await adj(S, v.id, -15); await expect(adj(S, v.id, -1)).rejects.toThrow(ROK); expect(await qty(v.id)).toBe(13)
  await adj(M, v.id, -13); expect(await qty(v.id)).toBe(0)
})
test('own pieces from a new barcode or new item can be taken back; yesterday’s cannot; same name is not same person', async () => {
  const a = await maal(S, '890777', { p_name: 'Wapas', p_qty: 3 }); await adj(S, a, -3); expect(await qty(a)).toBe(0)
  const [v] = (await product('Wapas naya', [{ size: 'M', colour: '', price: 100, qty: 4 }], S)).variants; await adj(S, v.id, -1)
  const T = uuid(); await db.query('insert into auth.users(id,email,raw_user_meta_data) values ($1,$2,$3)', [T, 'doosra@x', JSON.stringify({ name: 'staff' })])
  await as(M, 'set_staff', { p_id: T, p_role: 'staff', p_active: true }); await expect(adj(T, v.id, -1)).rejects.toThrow(ROK)
  await db.query(`update stock_moves set created_at = (date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata') - interval '1 second' where variant_id = $1`, [v.id])
  await expect(adj(S, v.id, -1)).rejects.toThrow(ROK); expect(await qty(v.id)).toBe(3)
})
test('004 on a running shop: data, grants and signatures stay the same, and it can run twice', async () => {
  const main = db; db = new PGlite()
  try {
    for (const f of ['tests/stubs.sql', 'supabase/schema.sql', 'supabase/002_din_band.sql', 'supabase/003_maal_scan.sql']) await db.exec(readFileSync(f, 'utf8'))
    for (const [id, e] of [[M, 'malik@x'], [S, 'staff@x']]) await db.query('insert into auth.users(id,email) values ($1,$2)', [id, e])
    await as(M, 'set_staff', { p_id: S, p_role: 'staff', p_active: true })
    const [v] = (await product('Purana', [{ size: 'M', colour: '', price: 100, qty: 9, cost: 60 }])).variants
    const b = await bill(S, [{ variant_id: v.id, qty: 3 }], 0, 300), it = await line(b)
    await ret(S, b, [{ item_id: it.id, qty: 1 }], -100); await entry(S, 'kharcha', 20); await close(M, 700, 500); await adj(S, v.id, 1)
    const fns = async () => (await db.query(`select p.oid::regprocedure::text f, pg_get_function_arguments(p.oid) a, prorettype::regtype::text r, provolatile v, prosecdef d, proconfig c, proacl::text g from pg_proc p where pronamespace = 'public'::regnamespace order by 1`)).rows
    const all = async () => [await fns(), await as(M, 'get_backup'), await as(M, 'get_bill', { p_id: b }), await as(M, 'get_stock'), await as(M, 'get_moves', { p_variant: v.id }), await as(M, 'get_closes'), await report()], before = await all()
    for (let i = 0; i < 2; i++) { await db.exec(readFileSync('supabase/004_staff_rok.sql', 'utf8')); expect(await all()).toEqual(before) }
    await expect(as(S, 'get_closes')).rejects.toThrow(ROK)
  } finally { await db.close(); db = main }
})
