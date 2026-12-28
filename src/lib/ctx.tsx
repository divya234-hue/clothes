import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { api, AppError } from './backend'
import type { Product, Profile, Shop, Variant } from './types'

export type Found = { p: Product; v: Variant }
export type Ctx = {
  me: Profile; malik: boolean; shop: Shop; stock: Product[]; reload(): Promise<void>
  say(text: string, bad?: boolean): void
  print(el: ReactNode, w: number, h?: number): void
  find(code: string): Found | null
  openBill(id: number, fresh?: boolean): void
}
export const C = createContext<Ctx>(null as never)
export const useApp = () => useContext(C)

/** Paise ya stock badalne wala kaam: ek hi baar ho. Jawab na aaye to wahi uid dobara jata hai aur form band rehta hai. */
export function useOnce(say: Ctx['say']) {
  const uid = useRef(crypto.randomUUID()), lock = useRef(false)
  const [busy, setBusy] = useState(false), [stuck, setStuck] = useState(false)
  async function run<T>(fn: (uid: string) => Promise<T>): Promise<T | undefined> {
    if (lock.current) return
    lock.current = true; setBusy(true)
    try { const r = await fn(uid.current); uid.current = crypto.randomUUID(); setStuck(false); return r }
    catch (e) { setStuck(!(e instanceof AppError && e.known)); say((e as Error).message, true) }
    finally { lock.current = false; setBusy(false) }
  }
  /** Jawab pata chale bina form band na ho, warna kaam do baar ho sakta hai. */
  const guard = (close: () => void) => () => { if (lock.current || stuck) say('Pehle ise poora hone dijiye. Dobara dabaiye.', true); else close() }
  return { busy, stuck, run, guard }
}

const kept = <A,>(key: string): A | null => { try { return JSON.parse(localStorage.getItem(key) || 'null') } catch { return null } }
/** useOnce jaisa, par jis kaam ka jawab nahi aaya wo phone mein likha rehta hai: tab badle ya refresh ho, dobara wahi kaam (wahi uid) jata hai. */
export function useKept<A extends { p_uid: string }>(key: string, say: Ctx['say']) {
  const once = useOnce(say), [wait, setWait] = useState(() => kept<A>(key)), busy = once.busy, stuck = !!wait && !busy
  /** ok: kaam pakka hote hi, line se hatane se pehle. */
  const run = <T,>(fn: string, make: (uid: string) => A, ok?: (r: T, a: A) => void) => once.run(async uid => {
    const a = wait ?? make(uid)
    const done = () => { setWait(null); try { if (kept<A>(key)?.p_uid === a.p_uid) localStorage.removeItem(key) } catch { /* private mode */ } }
    try { localStorage.setItem(key, JSON.stringify(a)) } catch { /* private mode */ }
    setWait(a)
    try { const r = await api.rpc<T>(fn, a); ok?.(r, a); done(); return r }
    catch (e) {
      // Dobara bhejne par login ya server ki galti se pata nahi chalta ki pehli baar kaam hua tha ya nahi, isliye ruka rehne do.
      if (e instanceof AppError && e.known && !(wait && /login|jawab nahi/i.test(e.message))) done()
      throw e
    }
  })
  const guard = (close: () => void) => once.guard(() => { if (stuck) say('Pehle ise poora hone dijiye. Dobara dabaiye.', true); else close() })
  return { busy, stuck, wait, run, guard }
}

/** USB ya Bluetooth scanner keyboard ki tarah tez-tez likhta hai aur Enter dabata hai. */
export function useWedge(on: (code: string) => void) {
  const f = useRef(on); f.current = on
  useEffect(() => {
    let buf = '', last = 0
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.('input,textarea,select') || document.querySelector('dialog[open]')) return
      if (e.timeStamp - last > 100) buf = ''
      last = e.timeStamp
      if (e.key === 'Enter') { if (buf.length >= 4) { e.preventDefault(); f.current(buf) } buf = '' }
      else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) buf += e.key
    }
    addEventListener('keydown', h, true); return () => removeEventListener('keydown', h, true)
  }, [])
}
