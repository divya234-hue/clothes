import { beforeEach, expect, test, vi } from 'vitest'

// Server ki nakal: uid ek baar hi ginta hai, jaise adjust_stock.
let mem: Map<string, string>, sent: string[], seen: Set<string>, qty: number, answer: 'ok' | 'lost' | 'no' | 'login'
const store = () => ({ get length() { return mem.size }, key: (i: number) => [...mem.keys()][i] ?? null, getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, String(v)), removeItem: (k: string) => void mem.delete(k) })
/** Naya module = page refresh. localStorage wahi rehta hai. */
async function open(find: (c: string) => { id: number; name: string } | null = () => null) {
  vi.resetModules()
  const b = await import('../src/lib/backend'); await b.boot()
  const r = await import('../src/lib/receive'), log: string[] = []
  const stop = r.startLine({ find, done: (_id, q) => log.push(`ok ${q}`), no: (s, m) => log.push(`no ${s.name}: ${m}`) })
  return { r, log, stop }
}
const till = (f: () => boolean) => vi.waitFor(() => { if (!f()) throw Error('abhi nahi') })
beforeEach(() => {
  mem = new Map(); sent = []; seen = new Set(); qty = 5; answer = 'ok'
  vi.stubGlobal('localStorage', store()); vi.stubEnv('VITE_SUPABASE_URL', 'http://localhost:1'); vi.stubEnv('VITE_SUPABASE_KEY', 'x'); vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal('fetch', async (_u: unknown, o: { body: string }) => {
    const a = JSON.parse(o.body), json = (status: number, x: unknown) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } })
    sent.push(a.p_uid)
    if (answer === 'no') return json(400, { code: 'P0001', message: 'Ye size ab list mein nahi hai.' })
    if (answer === 'login') return json(401, { code: 'PGRST301', message: 'jwt expired' })
    if (!seen.has(a.p_uid)) { seen.add(a.p_uid); qty += a.p_delta }
    if (answer === 'lost') throw new TypeError('Failed to fetch')
    return json(200, qty)
  })
})
test('lost answer, then refresh: the same uid goes again and counts once', async () => {
  answer = 'lost'
  const a = await open(); a.r.scan('111', { id: 1, name: 'Kurti' }); await till(() => sent.length === 1 && !!a.r.why())
  expect(a.r.waiting()).toBe(1); a.stop()
  answer = 'ok'; const b = await open(); await till(() => b.r.waiting() === 0)
  expect(sent[1]).toBe(sent[0]); expect(qty).toBe(6); expect(b.log).toEqual(['ok 6'])
})
test('every scan has its own uid and goes in order', async () => {
  const a = await open(); for (const d of [1, 1, 1, -1] as const) a.r.scan('111', { id: 1, name: 'Kurti' }, d)
  await till(() => a.r.waiting() === 0); expect(new Set(sent).size).toBe(4); expect(a.log).toEqual(['ok 6', 'ok 7', 'ok 8', 'ok 7'])
  expect(a.r.tally()).toMatchObject([{ id: 1, n: 2 }])
})
test('a clear refusal drops the scan with its reason; an expired login keeps it', async () => {
  answer = 'login'; const a = await open(); a.r.scan('111', { id: 1, name: 'Kurti' }); await till(() => !!a.r.why()); expect(a.r.waiting()).toBe(1)
  answer = 'no'; a.r.pump(); await till(() => a.r.waiting() === 0)
  expect(a.log).toEqual(['no Kurti: Ye size ab list mein nahi hai.']); expect(a.r.tally()).toEqual([])
})
test('new barcode waits for the form, survives refresh, and is sent by itself if another phone adds it', async () => {
  const a = await open(); a.r.scan('999', null); a.r.scan('999', null); a.r.scan('888', null); a.r.unscan('888')
  expect(a.r.fresh()).toEqual([{ code: '999', n: 2 }]); expect(sent).toEqual([]); a.stop()
  const b = await open(c => c === '999' ? { id: 9, name: 'Topi' } : null); await till(() => qty === 7 && b.r.waiting() === 0); expect(b.r.fresh()).toEqual([])
})
test('scans inside a sent form are never sent again one by one', async () => {
  const a = await open(); a.r.scan('999', null); a.r.scan('999', null)
  a.r.reserve('999', 'form-1'); mem.set(a.r.FORM, JSON.stringify({ p_uid: 'form-1', p_barcode: '999', p_qty: 2 })); a.stop()
  const b = await open(() => ({ id: 9, name: 'Topi' })); b.r.scan('999', null); await till(() => qty === 6)
  await new Promise(r => setTimeout(r, 30)); expect(sent).toHaveLength(1)
  expect(b.r.settle('form-1')).toBe(2); expect(b.r.settle('form-1')).toBe(0)
})
test('1 scan then a written total of 20: one more adjust_stock of 19, counted once even when the answer is lost', async () => {
  const a = await open(); a.r.scan('111', { id: 1, name: 'Kurti' }); await till(() => a.r.waiting() === 0); expect(qty).toBe(6)
  answer = 'lost'; a.r.scan('111', { id: 1, name: 'Kurti' }, 20 - a.r.tally()[0].n); await till(() => !!a.r.why()); expect(a.r.tally()[0].n).toBe(20); a.stop()
  answer = 'ok'; const b = await open(); await till(() => b.r.waiting() === 0)
  expect(sent).toHaveLength(3); expect(sent[2]).toBe(sent[1]); expect(qty).toBe(25)
})
test('pieces written on a new barcode card survive refresh, −1 takes only one, and all go to stock once', async () => {
  const a = await open(); a.r.scan('999', null); a.r.scan('999', null); a.r.scan('888', null)
  expect(a.r.more('999', 18)).toBe(true); expect(a.r.fresh()).toContainEqual({ code: '999', n: 20 })
  a.r.unscan('999'); expect(a.r.fresh()).toContainEqual({ code: '999', n: 19 })
  a.r.more('999', -9); a.r.more('888', -1); expect(a.r.more('777', 5)).toBe(false); expect(sent).toEqual([]); a.stop()
  const c = await open(); expect(c.r.fresh()).toEqual([{ code: '999', n: 10 }]); c.stop()
  const b = await open(x => x === '999' ? { id: 9, name: 'Topi' } : null); await till(() => qty === 15 && b.r.waiting() === 0); expect(b.r.fresh()).toEqual([])
})
