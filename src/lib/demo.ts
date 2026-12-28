// Sirf `npm run demo` ke liye: browser ke andar hi asli Postgres chalta hai, wahi supabase/ ki chaaron SQL files ke saath. Refresh karne par sab naya.
import { PGlite } from '@electric-sql/pglite'
import schema from '../../supabase/schema.sql?raw'
import dinBand from '../../supabase/002_din_band.sql?raw'
import maalScan from '../../supabase/003_maal_scan.sql?raw'
import staffRok from '../../supabase/004_staff_rok.sql?raw'
import stubs from '../../tests/stubs.sql?raw'
import { AppError, type Backend, type Live } from './backend'

export async function demo(): Promise<Backend> {
  const db = new PGlite(), subs = new Set<(r: Live, n: boolean) => void>()
  await db.exec(stubs); await db.exec(schema); await db.exec(dinBand); await db.exec(maalScan); await db.exec(staffRok)
  const users: Record<string, string> = {}
  let cb: Parameters<Backend['onUser']>[0] = () => {}, mail = ''
  const be = async (id: string | null) => { await db.query(`select set_config('request.jwt.claim.sub',$1,false)`, [id ?? '']) }
  const add = async (name: string, email: string) => {
    const r = await db.query<{ id: string }>('insert into auth.users(email,raw_user_meta_data) values ($1,$2) returning id', [email, { name }])
    return (users[email] = r.rows[0].id)
  }
  const rpc = async <T,>(fn: string, args: Record<string, unknown> = {}) => {
    const k = Object.keys(args)
    try {
      const r = await db.query<{ x: T }>(`select public.${fn}(${k.map((n, i) => `${n} => $${i + 1}`).join(',')}) x`, k.map(n => args[n]))
      if (/^(make|adjust|save_p|receive)/.test(fn)) for (const v of (await db.query<Live>('select id,product_id,price::float price,qty,active from variants')).rows) subs.forEach(s => s(v, false))
      return structuredClone(r.rows[0].x)
    } catch (e) { throw new AppError((e as Error).message, (e as { code?: string }).code === 'P0001') }
  }
  const m = await add('Malik', 'malik@demo.in'), s = await add('Ravi', 'staff@demo.in')
  await be(m)
  await rpc('set_staff', { p_id: s, p_role: 'staff', p_active: true })
  await rpc('save_shop', { p: { name: 'Demo Garments', address: 'Johari Bazar, Jaipur', phone: '98765 55501', footer: 'Dhanyavaad! Phir aaiyega.', low_stock: 2, paper: 58 } })
  const mk = (sizes: string[], colours: string[], price: number, cost: number | null, qty: number[]) => colours.flatMap((colour, c) => sizes.map((size, i) => ({ size, colour, price, cost, qty: qty[(i + c * 2) % qty.length] })))
  for (const [n, c, v] of [['Cotton kurti', 'Ladies', mk(['M', 'L', 'XL'], ['Rani', 'Peela'], 649, 380, [6, 4, 2, 5])], ['Formal shirt', 'Gents', mk(['38', '40', '42'], ['Safed', 'Aasmani'], 799, 460, [5, 7, 1, 0])],
    ['Slim jeans', 'Gents', mk(['30', '32', '34'], ['Neela'], 1199, 720, [4, 6, 3])], ['Bachchon ka set', 'Kids', mk(['2-3 saal', '4-5 saal'], ['Laal'], 549, null, [8, 5])]] as const)
    await rpc('save_product', { p_id: null, p_name: n, p_category: c, p_variants: v })
  await be(null)
  return {
    onUser(f) { cb = f; f(null) },
    async signIn(email) { const id = users[email.trim()]; if (!id) throw new AppError('Demo mein malik@demo.in ya staff@demo.in likhiye.', true); await be(id); cb(id) },
    async signUp(name, email) { const id = await add(name, email); await be(id); cb(id); return true },
    async signOut() { await be(null); cb(null) },
    async resetLink(email) { mail = email.trim() },
    openLink() { const id = users[mail]; if (id) void be(id).then(() => cb(id, 'naya')); else cb(null, 'purana') },
    async newPassword() { await be(null); cb(null) },
    rpc, live(f) { subs.add(f); return () => void subs.delete(f) },
  }
}
