import { useSyncExternalStore } from 'react'
import { api, AppError } from './backend'
import { today } from './bill'

/** Ek scan, ya likhi hui ginti ka farak (delta 19). id null: naya barcode, form bharna baaki. form: jis form ke saath bheja gaya. */
export type Scan = { uid: string; at: number; code: string; id: number | null; name: string; delta: number; form?: string }
export type Tally = { id: number; name: string; n: number }
type Item = { id: number; name: string }
type Deps = { find(code: string): Item | null; done(id: number, qty: number): void; no(s: Scan, why: string): void }

// Har scan ki apni key: do browser tab ek saath likhein to bhi koi scan na mite.
const PRE = 'dukan-scan:', LIST = 'dukan-maal-list'
/** Naye barcode ka bheja hua form, jiska jawab nahi aaya (useKept isi key par likhta hai). */
export const FORM = 'dukan-maal-ruka'
const extra = new Map<string, Scan>() // phone ki jagah bhar jaye to kam se kam app khula rehne tak
let deps: Deps | null = null, going = false, timer: ReturnType<typeof setTimeout> | undefined, stopped = '', tick = 0, last = 0
const subs = new Set<() => void>()
const bump = () => { tick++; subs.forEach(f => f()) }

const put = (s: Scan) => { try { localStorage.setItem(PRE + s.uid, JSON.stringify(s)); extra.delete(s.uid) } catch { extra.set(s.uid, s) } }
const drop = (s: Scan) => { extra.delete(s.uid); try { localStorage.removeItem(PRE + s.uid) } catch { /* private mode */ } }
function all(): Scan[] {
  const m = new Map(extra)
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)!
      if (k.startsWith(PRE) && !m.has(k.slice(PRE.length))) try { const s = JSON.parse(localStorage.getItem(k)!) as Scan; if (s?.uid) m.set(s.uid, s) } catch { /* kharab line */ }
    }
  } catch { /* private mode */ }
  return [...m.values()].sort((a, b) => a.at - b.at)
}
const inForm = () => { try { return (JSON.parse(localStorage.getItem(FORM) || 'null') as { p_uid: string } | null)?.p_uid } catch { return undefined } }
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
/** Naye barcode ke scan jo kisi bheje hue form mein nahi hain. */
const loose = (s: Scan[], f = inForm()) => s.filter(x => x.id === null && !(x.form && x.form === f))

// Aaj is phone par kya-kya aaya, sirf dikhane ke liye.
let list: Tally[] | null = null, day = ''
function items(): Tally[] {
  if (list && day === today()) return list
  day = today(); list = null
  try { const x = JSON.parse(sessionStorage.getItem(LIST) || 'null'); if (x?.day === day) list = x.list } catch { /* private mode */ }
  if (!list) { list = []; for (const s of all()) if (s.id !== null) count(s.id, s.name, s.delta) }
  return list
}
function count(id: number, name: string, n: number) {
  const l = items(), old = l.find(x => x.id === id)
  list = [{ id, name: name || old?.name || '', n: (old?.n ?? 0) + n }, ...l.filter(x => x.id !== id)].filter(x => x.n !== 0)
  try { sessionStorage.setItem(LIST, JSON.stringify({ day, list })) } catch { /* private mode */ }
}

export const tally = () => items()
/** Kitne scan bhejne baaki hain; id do to us item mein kitne piece judne baaki hain. */
export const waiting = () => all().filter(s => s.id !== null).length
export const ahead = (id: number) => all().reduce((n, s) => s.id === id ? n + s.delta : n, 0)
export const why = () => stopped
export function fresh(): { code: string; n: number }[] {
  const r: { code: string; n: number }[] = []
  for (const s of loose(all())) { const x = r.find(y => same(y.code, s.code)); if (x) x.n += s.delta; else r.unshift({ code: s.code, n: s.delta }) }
  return r
}

export function scan(code: string, item: Item | null, delta = 1) {
  last = Math.max(last + 1, Date.now())
  if (item) items() // purani line pehle gin lo, warna ye scan do baar dikhega
  put({ uid: crypto.randomUUID(), at: last, code, id: item?.id ?? null, name: item?.name ?? '', delta })
  if (item) count(item.id, item.name, delta)
  bump(); void pump()
}
/** Naye barcode ka ek galat scan hatao. Ye abhi kahin bheja nahi gaya. */
export function unscan(code: string) { const s = loose(all()).filter(x => same(x.code, code)).at(-1); if (s) { if (s.delta > 1) put({ ...s, delta: s.delta - 1 }); else drop(s); bump() } }
/** Naye barcode ki ginti likhi: d piece aur (ya kam). Kuch bheja nahi gaya, isliye ek hi line mein jod do. false: barcode ab stock mein hai. */
export function more(code: string, d: number) {
  const [s, ...rest] = loose(all()).filter(x => same(x.code, code)); if (!s) return false
  const n = rest.reduce((t, x) => t + x.delta, s.delta) + d
  if (n > 0) put({ ...s, delta: n }); else drop(s)
  rest.forEach(drop); bump(); return true
}
/** Form bhejne se pehle: iske scan ab form ke saath hi judenge, alag se nahi. */
export function reserve(code: string, form: string) { for (const s of loose(all())) if (same(s.code, code)) put({ ...s, form }); bump() }
/** Form save ho gaya: uske scan line se hatao. Kitne hate, wo lautata hai. */
export function settle(form: string) { const x = all().filter(s => s.id === null && s.form === form); x.forEach(drop); bump(); return x.length }
export const received = (id: number, name: string, n: number) => { count(id, name, n); bump() }
/** Malik ka kharid daam ruke hue form se hatao, taaki isi phone par staff na dekhe. */
export function hideCost() { try { const f = JSON.parse(localStorage.getItem(FORM) || 'null'); if (f?.p_cost != null) localStorage.setItem(FORM, JSON.stringify({ ...f, p_cost: null })) } catch { /* private mode */ } }

/** Line ka agla scan. Naya barcode ab stock mein mil jaye (doosre phone ne joda) to wo bhi. */
function next(): Scan | null {
  const l = all(), f = inForm()
  for (const s of l) {
    if (s.id !== null) return s
    if (s.form && s.form === f) continue
    const x = deps!.find(s.code)
    if (x) { items(); const r = { ...s, id: x.id, name: x.name, form: undefined }; put(r); count(x.id, x.name, s.delta); return r }
  }
  return null
}
export async function pump() {
  if (going || !deps) return
  going = true; clearTimeout(timer)
  try {
    for (let s; deps && (s = next());) {
      try {
        const q = await api.rpc<number>('adjust_stock', { p_uid: s.uid, p_variant: s.id, p_delta: s.delta, p_reason: s.delta > 0 ? 'Naya maal' : 'Galat scan' })
        drop(s); stopped = ''; (deps as Deps | null)?.done(s.id!, q)
      } catch (e) {
        const m = (e as Error).message
        // Login khatam ya server chup: scan rakho. Sirf saaf mana hone par hatao.
        if (!(e instanceof AppError && e.known) || /login|jawab nahi/i.test(m)) { stopped = m; timer = setTimeout(pump, 5000); break }
        drop(s); count(s.id!, s.name, -s.delta); stopped = ''; (deps as Deps | null)?.no(s, m)
      }
      bump()
    }
  } finally { going = false; bump() }
}
/** Login rehne tak har tab par chalta hai. */
export function startLine(d: Deps) {
  deps = d
  const go = () => void pump(), other = (e: StorageEvent) => { if (e.key?.startsWith(PRE) || e.key === FORM) bump() }
  globalThis.addEventListener?.('online', go); globalThis.addEventListener?.('storage', other)
  go()
  return () => { globalThis.removeEventListener?.('online', go); globalThis.removeEventListener?.('storage', other); if (deps === d) { deps = null; clearTimeout(timer) } }
}
export const useLine = () => useSyncExternalStore(f => { subs.add(f); return () => void subs.delete(f) }, () => tick)
