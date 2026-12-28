import { createClient } from '@supabase/supabase-js'

export type Live = { id: number; product_id: number; price: number; qty: number; active: boolean }
/** naya: password wale link se aaya, pehle naya password banaye. purana: link khatam. kharab: link jaancha nahi ja saka. */
export type LinkState = 'naya' | 'purana' | 'kharab'
export interface Backend {
  onUser(cb: (id: string | null, link?: LinkState) => void): void
  /** Password bhoolne par email link. Account hai ya nahi, ye kabhi nahi batata. */
  resetLink(email: string): Promise<void>
  /** Link se aaye account ka password badal kar har jagah se logout. */
  newPassword(password: string): Promise<void>
  /** Sirf demo: email wala link kholna. */
  openLink?(): void
  signIn(email: string, password: string): Promise<void>
  /** false: email par aaya link dabana baaki hai */
  signUp(name: string, email: string, password: string): Promise<boolean>
  signOut(): Promise<void>
  rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T>
  live(cb: (row: Live, isNew: boolean) => void): () => void
}
/** known: database ne saaf mana kiya. Warna pata nahi ki kaam hua ya nahi (internet). */
export class AppError extends Error { constructor(m: string, public known: boolean) { super(m) } }
// Kis account ko app se pehle naya password banana hai. Sirf id, koi raaz nahi. Refresh aur doosre browser tab mein bhi yaad rahe.
const NAYA = 'dukan-naya-pw'
let naya: string | null = null
const mark = (id: string | null) => { naya = id; try { if (id) localStorage.setItem(NAYA, id); else localStorage.removeItem(NAYA) } catch { /* private mode */ } }
const marked = () => { try { return localStorage.getItem(NAYA) } catch { return naya } }
const NET = 'Internet ya server se jawab nahi aaya. Dobara dabaiye.'

function supabase(url: string, key: string): Backend {
  let link: LinkState | undefined, tried = false, lost = '', before: string | null = null, tell: (id: string | null, link?: LinkState) => void = () => {}
  // Supabase link padhta hai to pehle yahan poochta hai: usi pal URL saaf, taaki token history mein na bache aur # wale tab se na takraye.
  const detectSessionInUrl = (_u: URL, p: Record<string, string>) => {
    const hit = !!(p.access_token || p.error || p.error_code || p.error_description)
    if (!hit) return false
    history.replaceState(null, '', location.pathname)
    if (p.access_token) {
      tried = true
      // Session save hone se pehle hi likh do, warna beech mein refresh karke app khul sakta hai.
      if (p.type === 'recovery') try { before = marked(); mark(JSON.parse(atob(p.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub) } catch { /* neeche PASSWORD_RECOVERY se pata chalega */ }
    } else link = p.error_code === 'otp_expired' ? 'purana' : 'kharab'
    return true
  }
  const sb = createClient(url, key, { auth: { detectSessionInUrl }, global: { fetch: (u, o) => fetch(u, { ...o, signal: o?.signal ?? AbortSignal.timeout(20000) }) } })
  const auth = (e: { message: string; code?: string }) => new AppError(
    e.code === 'invalid_credentials' || /invalid login/i.test(e.message) ? 'Email ya password galat hai.' : e.code === 'email_not_confirmed' || /not confirmed/i.test(e.message) ? 'Pehle email par aaya link dabaiye.'
    : e.code === 'user_already_exists' ? 'Is email se account pehle se hai. Login kijiye.' : e.code === 'weak_password' ? 'Password kam se kam 6 akshar ka rakhiye.' : e.message, true)
  void sb.auth.initialize().then(({ error }) => {
    if (!tried || !error) return
    mark(before); link = error.status === 401 || error.status === 403 ? 'purana' : 'kharab'
  })
  // Khule app mein hi koi link chipka de to page naya khulta nahi, isliye khud kholo.
  globalThis.addEventListener?.('hashchange', () => { if (/[#&](access_token|error_code)=/.test(location.hash)) location.reload() })
  const net = (e: { name: string; status?: number }) => e.name === 'AuthRetryableFetchError' && !e.status
  return {
    onUser(cb) {
      tell = (id, l) => cb(id, l ?? (id && id === marked() ? 'naya' : undefined))
      sb.auth.onAuthStateChange((e, s) => {
        if (e === 'PASSWORD_RECOVERY' && s) mark(s.user.id)
        if (e === 'SIGNED_OUT') mark(null)
        setTimeout(() => { const l = link; link = undefined; tell(s?.user.id ?? null, l) })
      })
    },
    async signIn(email, password) {
      const { data, error } = await sb.auth.signInWithPassword({ email, password }); if (error) throw auth(error)
      mark(null); tell(data.user.id) // password pata hai, to adhoora reset ab zaroori nahi
    },
    async resetLink(email) {
      const { error: e } = await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: location.origin + '/' })
      // "only request this after N seconds" sirf us email par aata hai jiska account hai. Link abhi hi gaya hai, isliye alag mat dikhao.
      if (!e || /only request this after/i.test(e.message)) return
      throw new AppError(net(e) ? 'Internet nahi chal raha. Dobara koshish kijiye.'
        : e.status === 429 || /rate_limit/.test(e.code ?? '') ? 'Bahut zyada koshish ho gayi. Thodi der baad dobara dabaiye.'
        : (e.status ?? 0) >= 500 || /^email_(provider_disabled|address_not_authorized)$|unexpected_failure/.test(e.code ?? '') ? 'Email bhejne wali service abhi band hai. Thodi der baad koshish kijiye, ya malik ko batayein.'
        : /validation_failed|email_address_invalid/.test(e.code ?? '') ? 'Email sahi likhiye.' : 'Link nahi bheja ja saka. Thodi der baad koshish kijiye.', true)
    },
    async newPassword(password) {
      const { error: e } = await sb.auth.updateUser({ password })
      // Pichhli baar jawab nahi aaya tha aur wahi password ab "same" hai: matlab badal chuka hai.
      if (e && !(e.code === 'same_password' && lost === password)) {
        lost = net(e) ? password : ''
        if (e.name === 'AuthSessionMissingError' || e.status === 401 || e.status === 403 || /session|reauthentication/.test(e.code ?? '')) { link = 'purana'; await sb.auth.signOut({ scope: 'local' }); if (link) { link = undefined; tell(null, 'purana') } }
        throw new AppError(net(e) ? NET : e.code === 'same_password' ? 'Ye purana wala hi password hai. Koi naya password likhiye.' : e.code === 'weak_password' ? 'Ye password kamzor hai. Thoda lamba, akshar aur number milakar likhiye.'
          : e.status === 429 ? 'Bahut zyada koshish ho gayi. Thodi der baad dobara dabaiye.' : 'Password nahi badla. Thodi der baad dobara dabaiye.', true)
      }
      lost = ''
      const { error } = await sb.auth.signOut({ scope: 'global' })
      if (error) await sb.auth.signOut({ scope: 'local' })
    },
    async signUp(name, email, password) { const { data, error } = await sb.auth.signUp({ email, password, options: { data: { name } } }); if (error) throw auth(error); return !!data.session },
    async signOut() { await sb.auth.signOut({ scope: 'local' }) },
    async rpc<T>(fn: string, args = {}) {
      const { data, error } = await sb.rpc(fn, args)
      if (!error) return data as T
      if (error.code === 'P0001') throw new AppError(error.message, true)
      if (error.code === '42501' || error.code?.startsWith('PGRST3')) throw new AppError('Login khatam ho gaya. Page refresh karke dobara login kijiye.', true)
      console.error(fn, error)
      const rolledBack = !!error.code && !/^(08|PGRST0)/.test(error.code)
      throw new AppError(rolledBack && !/^5/.test(error.code) ? `App mein gadbad: ${error.message}` : NET, rolledBack)
    },
    live(cb) {
      const ch = sb.channel('stock').on('postgres_changes', { event: '*', schema: 'public', table: 'variants' }, p => cb(p.new as Live, p.eventType === 'INSERT')).subscribe()
      return () => void sb.removeChannel(ch)
    },
  }
}
const url = import.meta.env.VITE_SUPABASE_URL, key = import.meta.env.VITE_SUPABASE_KEY
export const DEMO = import.meta.env.MODE === 'demo'
export let api: Backend
export async function boot(): Promise<boolean> {
  if (import.meta.env.MODE === 'demo') api = await (await import('./demo')).demo()
  else if (url && key) api = supabase(url, key)
  return !!api
}
