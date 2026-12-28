import { useEffect, useRef, useState } from 'react'
import { api, AppError } from '../lib/backend'
import { billMaths, kind, paise, rs, subtotal } from '../lib/bill'
import { useApp, useOnce, useWedge, type Found } from '../lib/ctx'
import type { Pay } from '../lib/types'
import { Scanner } from '../parts/Scanner'
import { Icon, Modal, PayPick, Qty } from '../parts/ui'

const KEY = 'dukan-cart'
// Jis bill ka jawab nahi aaya, wo poora yahan likha rehta hai: tab badle ya refresh ho, dobara wahi bill (wahi uid) jayega.
export const PEND = 'dukan-bill-ruka'
type Pend = { p_uid: string; p_items: { variant_id: number; qty: number }[]; p_discount: number; p_total: number; p_pay: Pay; p_customer: string; p_phone: string }
const pending = (): Pend | null => { try { return JSON.parse(localStorage.getItem(PEND) || 'null') } catch { return null } }
const saved = (): [number, number][] => { try { const x = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(x) ? x : [] } catch { return [] } }

export function Billing() {
  const { stock, find, say, reload, openBill } = useApp(), once = useOnce(say)
  const [wait, setWait] = useState(pending), stuck = !!wait && !once.busy
  const [cart, setCart] = useState(() => wait ? wait.p_items.map((i): [number, number] => [i.variant_id, i.qty]) : saved()), [q, setQ] = useState(''), [cam, setCam] = useState(false), [clear, setClear] = useState(false)
  const [disc, setDisc] = useState(wait?.p_discount ? String(wait.p_discount) : ''), [pct, setPct] = useState(false), [pay, setPay] = useState<Pay>(wait?.p_pay ?? 'CASH'), [name, setName] = useState(wait?.p_customer ?? ''), [phone, setPhone] = useState(wait?.p_phone ?? '')
  const box = useRef<HTMLInputElement>(null), now = useRef(cart); now.current = cart
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(cart)) } catch { /* private mode */ } }, [cart])
  const all: Found[] = stock.flatMap(p => p.variants.map(v => ({ p, v })))
  const lines = cart.flatMap(([id, n]) => { const f = all.find(x => x.v.id === id); return f ? [{ ...f, n }] : [] })
  const sub = subtotal(lines.map(l => ({ qty: l.n, price: l.v.price }))), { off: d, total, bad } = billMaths(sub, lines.length ? disc : '', pct)
  // Ruka hua bill wahi dikhe jo bheja gaya tha, chahe is beech daam badal gaya ho.
  const show = stuck ? { sub: (paise(wait.p_total) + paise(wait.p_discount)) / 100, off: wait.p_discount, total: wait.p_total } : { sub, off: d, total }
  const over = lines.find(l => l.n > l.v.qty)

  const add = (f: Found): string => {
    if (stuck || once.busy) return 'Pehle ruka hua bill poora kijiye.'
    const c = now.current, has = c.find(x => x[0] === f.v.id)?.[1] ?? 0, label = `${f.p.name} ${kind(f.v)}`
    if (has + 1 > f.v.qty) { const m = `${label}: sirf ${f.v.qty} piece hain.`; say(m, true); return m }
    now.current = has ? c.map(x => x[0] === f.v.id ? [x[0], has + 1] : x) : [[f.v.id, 1], ...c]
    setCart(now.current); return `${label} juda, ${rs(f.v.price)}`
  }
  const setN = (id: number, n: number) => { const c = now.current; now.current = n ? c.map(x => x[0] === id ? [x[0], n] : x) : c.filter(x => x[0] !== id); setCart(now.current) }
  const cut = useRef(0) // stock se zyada likhkar seedha "Bill banayein" dabaya: pehle badli hui ginti dikhe, bill agli baar bane
  const write = (f: Found, n: number) => { if (n > f.v.qty) { cut.current = Date.now(); say(`Sirf ${f.v.qty} piece hain`, true) } setN(f.v.id, Math.min(n, f.v.qty)) }
  const code = (t: string) => { const f = find(t); if (f) return add(f); const m = `${t}: ye barcode list mein nahi hai.`; say(m, true); return m }
  useWedge(code)
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const hits = words.length ? all.filter(x => { const s = `${x.p.name} ${x.v.size} ${x.v.colour} ${x.v.barcode}`.toLowerCase(); return words.every(w => s.includes(w)) }).slice(0, 12) : []
  const enter = () => { if (!q.trim()) return; if (find(q)) { code(q); setQ('') } else if (hits.length === 1) { add(hits[0]); setQ('') } else if (!hits.length) { code(q.trim()); setQ('') } }
  const reset = () => { setCart([]); setDisc(''); setPct(false); setName(''); setPhone(''); setPay('CASH') }
  const make = async () => {
    if (Date.now() - cut.current < 600) return
    const id = await once.run(async uid => {
      const b: Pend = wait ?? { p_uid: uid, p_items: lines.map(l => ({ variant_id: l.v.id, qty: l.n })), p_discount: d, p_total: total, p_pay: pay, p_customer: name, p_phone: phone }
      const done = () => { setWait(null); try { if (pending()?.p_uid === b.p_uid) localStorage.removeItem(PEND) } catch { /* private mode */ } }
      try { localStorage.setItem(PEND, JSON.stringify(b)) } catch { /* private mode */ }
      setWait(b)
      try {
        const r = await api.rpc<number>('make_bill', b)
        done(); try { localStorage.removeItem(KEY) } catch { /* private mode */ } // tab badal chuka ho to bhi purana cart wapas na aaye
        return r
      } catch (e) {
        // Dobara bhejne par login ya server ki galti se ye pata nahi chalta ki pehli baar bill bana tha ya nahi, isliye tab ruka rehne do.
        if (e instanceof AppError && e.known && !(wait && /login|jawab nahi/i.test(e.message))) done()
        throw e
      }
    })
    if (id) { reset(); openBill(id, true) }
    void reload()
  }
  return <div className="billing">
    <fieldset className="pick" disabled={stuck || once.busy}>
      <h1>Naya bill</h1>
      <div className="scanbar"><input id="scan" ref={box} autoFocus={matchMedia('(pointer:fine)').matches} autoComplete="off" enterKeyHint="done" aria-label="Barcode ya naam" placeholder="Barcode scan karein ya naam likhein" value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); enter() } }} />
        <button className="cambtn" onClick={() => setCam(true)}><Icon n="scan" />Camera</button></div>
      {hits.length > 0 && <ul className="hits">{hits.map(h => <li key={h.v.id}><button disabled={!h.v.qty} onClick={() => { add(h); setQ(''); if (matchMedia('(pointer:fine)').matches) box.current?.focus() }}><span><b>{h.p.name}</b> {kind(h.v)}</span><small>{h.v.qty ? `${h.v.qty} piece` : 'Khatam'}</small><strong>{rs(h.v.price)}</strong></button></li>)}</ul>}
      {words.length > 0 && !hits.length && <p className="muted">"{q}" naam ka kuch nahi mila.</p>}
      {lines.length ? <ul className="lines cart">{lines.map(l => <li key={l.v.id}><div><b>{l.p.name}</b><small>{[kind(l.v), rs(l.v.price)].filter(Boolean).join(', ')}{l.n > l.v.qty && <em> sirf {l.v.qty} bache</em>}</small></div>
        <Qty n={l.n} max={l.v.qty} min={0} set={n => setN(l.v.id, n)} write={{ label: `${l.p.name} ${kind(l.v)} kitne piece`, save: n => write(l, n), onScan: code }} /><strong>{rs(paise(l.v.price) * l.n / 100)}</strong></li>)}</ul>
        : <div className="empty"><Icon n="scan" /><p>Kapda scan karte hi yahan jud jayega.</p></div>}
    </fieldset>
    <aside className="pay"><fieldset disabled={stuck || once.busy || !lines.length}>
      <div className="disc"><label htmlFor="disc">Discount</label><div>
        <input id="disc" inputMode="decimal" autoComplete="off" maxLength={10} placeholder="0" value={disc} aria-invalid={!!bad} aria-describedby="disc-now" onChange={e => { const t = e.target.value; if (/%\s*$/.test(t)) { setPct(true); setDisc(t.replace(/\s*%\s*$/, '')) } else setDisc(t) }} />
        <div className="seg" role="group" aria-label="Discount rupaye mein ya percent mein"><button type="button" aria-label="Rupaye" aria-pressed={!pct} onClick={() => setPct(false)}>₹</button><button type="button" aria-label="Percent" aria-pressed={pct} onClick={() => setPct(true)}>%</button></div></div>
        <p id="disc-now" role="status">{bad ? <b className="bad">{bad}</b> : show.off > 0 && <span>{rs(show.sub)} − {rs(show.off)} = <b>{rs(show.total)}</b></span>}</p></div>
      <PayPick v={pay} set={setPay} />
      <div className="two"><label className="field"><span>Grahak ka naam</span><input id="cust" value={name} maxLength={60} onChange={e => setName(e.target.value)} /></label><label className="field"><span>WhatsApp number</span><input id="cphone" type="tel" value={phone} maxLength={16} onChange={e => setPhone(e.target.value)} /></label></div>
      <button className="link" onClick={() => setClear(true)}>Poora bill hatayein</button></fieldset>
      <div className="total"><div>{(show.off > 0 || bad) && <dl><dt>Kul daam</dt><dd>{rs(show.sub)}</dd><dt>Discount</dt><dd>{bad ? 'galat' : `-${rs(show.off)}`}</dd></dl>}
        <small>Grahak dega <span>({(stuck ? wait.p_items.map(i => i.qty) : lines.map(l => l.n)).reduce((s, n) => s + n, 0)} piece)</span></small><output>{bad ? '-' : rs(show.total)}</output></div>
        <button className="main" disabled={once.busy || (!stuck && (!lines.length || !!bad || !!over))} onClick={make}>{once.busy ? 'Ban raha hai…' : stuck ? 'Dobara koshish karein' : 'Bill banayein'}</button></div>
    </aside>
    {cam && <Scanner keep onCode={code} onClose={() => setCam(false)} />}
    {clear && <Modal title="Poora bill hatayein?" onClose={() => setClear(false)}><p>{lines.length} item is bill se hat jayenge. Stock par koi asar nahi hoga.</p><div className="row"><button onClick={() => setClear(false)}>Rehne dein</button><button className="main" onClick={() => { reset(); setClear(false) }}>Hatayein</button></div></Modal>}
  </div>
}
