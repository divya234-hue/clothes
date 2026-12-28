import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { api, type LinkState } from '../lib/backend'
import { Field } from '../parts/ui'

const Page = ({ children }: { children: ReactNode }) => <main className="login"><div className="brand"><img src="/icon.svg" alt="" /><h1>Dukan</h1><p>Stock aur bill, ek hi jagah.</p></div>{children}</main>
const KEY = 'dukan-link-at', GAP = 60 // sirf samay likha jata hai, email nahi
let at = 0
const left = () => { let t = at; try { t = Math.max(at, Number(localStorage.getItem(KEY))) } catch { /* private mode */ } const s = GAP - (Date.now() - t) / 1000; return s > 0 && s <= GAP ? Math.ceil(s) : 0 }

export function Forgot({ email, old, back }: { email: string; old?: LinkState; back(): void }) {
  const [mail, setMail] = useState(email), [busy, setBusy] = useState(false), [sent, setSent] = useState(false), [err, setErr] = useState(''), [wait, setWait] = useState(left)
  useEffect(() => { if (!wait) return; const t = setInterval(() => setWait(left()), 500); return () => clearInterval(t) }, [!wait])
  const hold = () => { at = Date.now(); try { localStorage.setItem(KEY, String(at)) } catch { /* private mode */ } setWait(GAP) }
  const go = async (e: FormEvent) => { e.preventDefault(); if (busy || wait) return; setBusy(true); setErr(''); setSent(false)
    try { await api.resetLink(mail); setSent(true); hold() }
    catch (x) { const m = (x as Error).message; setErr(m); if (/zyada koshish/.test(m)) hold() } finally { setBusy(false) } }
  return <Page><form onSubmit={go}><h2>Password bhool gaye?</h2>
    {old && !sent && <p className="note bad" role="alert">{old === 'purana' ? 'Ye link purana ho gaya. Naya link mangwaiye.' : 'Link nahi khul paya. Internet dekhkar naya link mangwaiye.'}</p>}
    <Field label="Email" hint="Isi par naya password banane ka link aayega."><input id="f-email" type="email" required autoComplete="username" value={mail} onChange={e => setMail(e.target.value)} /></Field>
    {sent && <p className="note" role="status">Agar is email se account hai to link bhej diya hai. Spam folder bhi dekhiye.</p>}
    {err && <p className="note bad" role="alert">{err}</p>}
    <button className="main" disabled={busy || wait > 0}>{busy ? 'Ruk jaiye…' : wait ? `${wait} second baad dobara bhejein` : 'Link bhejein'}</button>
    {sent && api.openLink && <button type="button" onClick={() => api.openLink!()}>Demo: email wala link kholein</button>}
    <button type="button" className="link" onClick={back}>Login par wapas</button></form></Page>
}

export function NewPassword({ onDone }: { onDone(): void }) {
  const [a, setA] = useState(''), [b, setB] = useState(''), [show, setShow] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const go = async (e: FormEvent) => { e.preventDefault(); if (busy) return
    if (a.length < 6) return setErr('Password kam se kam 6 akshar ka rakhiye.')
    if (a !== b) return setErr('Dono password alag hain. Dobara likhiye.')
    setBusy(true); setErr('')
    try { await api.newPassword(a); onDone() } catch (x) { setErr((x as Error).message) } finally { setBusy(false) } }
  const type = show ? 'text' : 'password'
  return <Page><form onSubmit={go} noValidate><h2>Naya password banaiye</h2>
    <Field label="Naya password" hint="Kam se kam 6 akshar"><input id="n-pw" type={type} autoFocus autoComplete="new-password" autoCapitalize="none" spellCheck={false} value={a} onChange={e => setA(e.target.value)} /></Field>
    <Field label="Dobara wahi password"><input id="n-pw2" type={type} autoComplete="new-password" autoCapitalize="none" spellCheck={false} value={b} onChange={e => setB(e.target.value)} /></Field>
    <button type="button" className="link forgot" aria-pressed={show} onClick={() => setShow(!show)}>{show ? 'Chhupayein' : 'Dikhayein'}</button>
    {err && <p className="note bad" role="alert">{err}</p>}
    <button className="main" disabled={busy}>{busy ? 'Ruk jaiye…' : 'Password save karein'}</button>
    <p className="muted">Save hote hi har phone se logout ho jayega.</p>
    <button type="button" className="link" disabled={busy} onClick={() => api.signOut()}>Rehne dein, login par wapas</button></form></Page>
}
