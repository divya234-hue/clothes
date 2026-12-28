import '@fontsource/mukta/400.css'
import '@fontsource/mukta/600.css'
import '@fontsource/mukta/800.css'
import './styles.css'
import { Component, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { api, boot, DEMO, type LinkState } from './lib/backend'
import { kind } from './lib/bill'
import { C, type Ctx } from './lib/ctx'
import { hideCost, pump, startLine } from './lib/receive'
import type { Product, Profile, Shop } from './lib/types'
import { Field, Icon } from './parts/ui'
import { Billing } from './screens/Billing'
import { BillView } from './screens/BillView'
import { DayClose } from './screens/DayClose'
import { OldBills, Report, Settings } from './screens/Others'
import { Forgot, NewPassword } from './screens/Password'
import { Receive } from './screens/Receive'
import { Stock } from './screens/Stock'

function Login({ note, forgot }: { note: string; forgot(email: string): void }) {
  const [neu, setNeu] = useState(false), [f, setF] = useState({ name: '', email: DEMO ? 'malik@demo.in' : '', pw: DEMO ? 'demo123' : '' }), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false)
  const go = async (e: FormEvent) => { e.preventDefault(); setBusy(true); setMsg('')
    try { if (!neu) await api.signIn(f.email.trim(), f.pw); else if (!(await api.signUp(f.name.trim(), f.email.trim(), f.pw))) { setMsg('Email par aaya link dabaiye, phir yahan login kijiye.'); setNeu(false) } }
    catch (x) { setMsg((x as Error).message) } finally { setBusy(false) } }
  return <main className="login"><div className="brand"><img src="/icon.svg" alt="" /><h1>Dukan</h1><p>Stock aur bill, ek hi jagah.</p></div>
    <form onSubmit={go}><h2>{neu ? 'Naya account' : 'Login'}</h2>{neu && <Field label="Naam"><input id="l-name" required maxLength={60} autoComplete="name" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></Field>}
      <Field label="Email"><input id="l-email" type="email" required autoComplete="username" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} /></Field>
      <Field label="Password" hint={neu ? 'Kam se kam 6 akshar' : undefined}><input id="l-pw" type="password" required minLength={6} autoComplete={neu ? 'new-password' : 'current-password'} value={f.pw} onChange={e => setF({ ...f, pw: e.target.value })} /></Field>
      {!neu && <button type="button" className="link forgot" onClick={() => forgot(f.email.trim())}>Password bhool gaye?</button>}
      {note && !msg && !neu && <p className="note" role="status">{note}</p>}{msg && <p className="note bad" role="alert">{msg}</p>}<button className="main" disabled={busy}>{busy ? 'Ruk jaiye…' : neu ? 'Account banayein' : 'Login karein'}</button>
      <button type="button" className="link" onClick={() => { setNeu(!neu); setMsg('') }}>{neu ? 'Account pehle se hai' : 'Naya account banayein'}</button>{DEMO && <p className="muted">Demo hai: malik@demo.in ya staff@demo.in se dekhiye. Refresh par data mit jata hai.</p>}</form></main>
}

type Job = { el: ReactNode; w: number; h?: number }
function Printer({ job, done }: { job: Job; done(): void }) {
  const r = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    let off = false
    void document.fonts.ready.then(() => { if (off) return
      const h = job.h ?? Math.ceil(r.current!.getBoundingClientRect().height * 25.4 / 96) + 6
      const s = document.createElement('style'); s.textContent = `@page{size:${job.w}mm ${h}mm;margin:0}`; document.head.append(s)
      const end = () => { s.remove(); done() }
      addEventListener('afterprint', end, { once: true }); window.print() })
    return () => { off = true }
  }, [job])
  return <div id="print" ref={r} className={job.h ? 'labels' : ''} style={{ width: job.w + 'mm' }}>{job.el}</div>
}

function Main({ me, onPrint }: { me: Profile; onPrint(j: Job): void }) {
  const malik = me.role === 'malik'
  const tabs = [['bill', 'Bill', Billing], ['maal', 'Maal aaya', Receive], ['stock', 'Stock', Stock], ...(malik ? [['old', 'Purane bill', OldBills], ['band', 'Din band', DayClose], ['hisaab', 'Hisaab', Report], ['set', 'Settings', Settings]] : [])] as [string, string, () => ReactNode][]
  const cur = () => tabs.some(t => t[0] === location.hash.slice(1)) ? location.hash.slice(1) : 'bill'
  const [tab, setTab] = useState(cur), [stock, setStock] = useState<Product[] | null>(null), [shop, setShop] = useState<Shop | null>(null), [open, setOpen] = useState<{ id: number; fresh?: boolean } | null>(null), [toast, setToast] = useState<{ t: string; bad?: boolean; k: number } | null>(null), [err, setErr] = useState('')
  useEffect(() => { const h = () => setTab(cur()); addEventListener('hashchange', h); return () => removeEventListener('hashchange', h) }, [])
  const at = useRef(0), turn = useRef(0)
  const reload = useCallback(async () => {
    const n = ++turn.current
    try { const [s, p] = await Promise.all([api.rpc<Shop>('get_shop'), api.rpc<Product[]>('get_stock')]); if (n === turn.current) { setShop(s); setStock(p); setErr(''); at.current = Date.now() } } catch (e) { setErr((e as Error).message) }
  }, [])
  useEffect(() => {
    void reload(); let t = 0
    const off = api.live((r, isNew) => {
      // Sirf ginti ya daam badla ho to wahi badlo; naya ya hata item ho to poori list lo.
      if (isNew || !r.id || !r.active) { clearTimeout(t); t = window.setTimeout(reload, 1500); return }
      setStock(s => s && s.map(p => p.id !== r.product_id ? p : { ...p, variants: p.variants.map(v => v.id === r.id ? { ...v, qty: r.qty, price: Number(r.price) } : v) }))
    })
    const back = () => { if (document.visibilityState === 'visible' && Date.now() - at.current > 60000) void reload() }
    document.addEventListener('visibilitychange', back); addEventListener('online', reload)
    return () => { off(); clearTimeout(t); document.removeEventListener('visibilitychange', back); removeEventListener('online', reload) }
  }, [reload])
  const say = useCallback((t: string, bad?: boolean) => setToast({ t, bad, k: Date.now() }), [])
  useEffect(() => { if (!toast) return; const x = setTimeout(() => setToast(null), toast.bad ? 5000 : 2500); return () => clearTimeout(x) }, [toast])
  const index = useMemo(() => { const m = new Map<string, { p: Product; v: Product['variants'][0] }>(); for (const p of stock ?? []) for (const v of p.variants) { m.set(v.barcode.toLowerCase(), { p, v }) } return m }, [stock])
  const find = (c: string) => { const k = c.trim().toLowerCase(); return index.get(k) ?? index.get('0' + k) ?? index.get(k.replace(/^0/, '')) ?? null }
  // Maal ke scan ki line: tab koi bhi khula ho, chalti rehti hai.
  const look = useRef(find); look.current = find
  useEffect(() => {
    if (!malik) hideCost()
    return startLine({
      find: c => { const f = look.current(c); return f && { id: f.v.id, name: [f.p.name, kind(f.v)].filter(Boolean).join(', ') } },
      done: (id, qty) => setStock(s => s && s.map(p => p.variants.some(v => v.id === id) ? { ...p, variants: p.variants.map(v => v.id === id ? { ...v, qty } : v) } : p)),
      no: (s, m) => say(`${s.name || s.code}: scan nahi juda. ${m}`, true),
    })
  }, [malik, say])
  useEffect(() => { void pump() }, [stock])
  // showModal wale dialog ke upar toast dikhe, isliye popover.
  const pop = useRef<HTMLDivElement>(null)
  useEffect(() => { const p = pop.current; if (!p?.showPopover) return; if (p.matches(':popover-open')) p.hidePopover(); if (toast) p.showPopover() }, [toast])
  if (!stock || !shop) return <main className="wait">{err ? <><p className="note bad">{err}</p><button className="main" onClick={reload}>Dobara koshish karein</button><button onClick={() => api.signOut()}>Logout</button></> : <p>Dukan khul rahi hai…</p>}</main>
  const ctx: Ctx = { me, malik, shop, stock, reload, say, find, print: (el, w, h) => onPrint({ el, w, h }), openBill: (id, fresh) => setOpen({ id, fresh }) }
  const Screen = tabs.find(t => t[0] === tab)?.[2] ?? Billing
  const who = <small className="who">{me.name || me.email}, {malik ? 'Malik' : 'Staff'}</small>, out = !malik && <button className="out" onClick={() => api.signOut()}>Logout</button>
  return <C.Provider value={ctx}><div className="app"><header className="top"><div><strong>{shop.name}</strong>{who}</div>{malik ? <a href="#set" aria-label="Settings" aria-current={tab === 'set' ? 'page' : undefined}><Icon n="set" /></a> : out}</header><nav><strong>{shop.name}</strong><div className="me">{who}{out}</div>{tabs.map(([k, n]) => <a key={k} href={'#' + k} aria-current={tab === k ? 'page' : undefined}><Icon n={k} /><span>{n}</span></a>)}</nav><main className={'scr ' + tab}>{err && <p className="note bad">Stock purana ho sakta hai: {err}</p>}<Screen /></main></div>
    {open && <BillView key={open.id} {...open} onClose={() => setOpen(null)} />}
    <div ref={pop} popover="manual" className={'toast' + (toast?.bad ? ' bad' : '')} role="status">{toast?.t}</div></C.Provider>
}

function App() {
  const [uid, setUid] = useState<string | null | undefined>(), [me, setMe] = useState<Profile | null>(null), [err, setErr] = useState(''), [job, setJob] = useState<Job | null>(null)
  const [link, setLink] = useState<LinkState>(), [mail, setMail] = useState<string | null>(null), [note, setNote] = useState(''), naya = link === 'naya'
  const load = useCallback(() => { setErr(''); return api.rpc<Profile | null>('my_profile').then(p => p ? setMe(p) : setErr('Account ki jankari nahi mili.'), e => setErr(e.message)) }, [])
  // purana/kharab link ka message tab tak rahe jab tak user khud wapas na jaye; naya har baar backend se aata hai.
  useEffect(() => api.onUser((id, l) => { setUid(id); setLink(x => l ?? (x === 'naya' ? undefined : x)); if (id) { setNote(''); setMail(null) } }), [])
  useEffect(() => { setMe(null); if (uid && naya) return; if (uid) void load(); else if (uid === null) try { if (!localStorage.getItem('dukan-bill-ruka')) localStorage.removeItem('dukan-cart') } catch { /* private mode */ } }, [uid, naya, load])
  if (uid === undefined) return <main className="wait"><p>Khul raha hai…</p></main>
  if (uid && naya) return <NewPassword onDone={() => setNote('Password badal gaya. Naye password se login kijiye.')} />
  if (link || (!uid && mail !== null)) return <Forgot key={link ?? ''} email={mail ?? ''} old={link} back={() => { setLink(undefined); setMail(null) }} />
  if (!uid) return <Login note={note} forgot={e => { setNote(''); setMail(e) }} />
  if (!me) return <main className="wait">{err ? <><p className="note bad">{err}</p><button className="main" onClick={load}>Dobara koshish karein</button><button onClick={() => api.signOut()}>Logout</button></> : <p>Khul raha hai…</p>}</main>
  if (!me.active) return <main className="wait"><h1>Account ban gaya</h1><p>Malik ko boliye ki Settings mein "Staff" ke neeche {me.email} ko chalu karein.</p><button className="main" onClick={load}>Chalu ho gaya, dekhein</button><button onClick={() => api.signOut()}>Logout</button></main>
  return <><Main key={me.id} me={me} onPrint={j => flushSync(() => setJob({ ...j }))} />{job && <Printer job={job} done={() => setJob(null)} />}</>
}
class Safe extends Component<{ children: ReactNode }, { bad: boolean }> { state = { bad: false }; static getDerivedStateFromError() { return { bad: true } }
  render() { return this.state.bad ? <main className="wait"><h1>App mein gadbad ho gayi</h1><p>Aapka data safe hai.</p><button className="main" onClick={() => location.reload()}>App dobara kholein</button></main> : this.props.children } }

const root = createRoot(document.getElementById('root')!)
boot().then(ok => root.render(ok ? <Safe><App /></Safe> : <main className="wait"><h1>Supabase jodna baaki hai</h1><p>.env file mein VITE_SUPABASE_URL aur VITE_SUPABASE_KEY bhariye. Steps README.md mein hain.</p></main>), e => { console.error(e); root.render(<main className="wait"><p className="note bad">App shuru nahi hua: {String(e.message)}</p></main>) })
