import { useRef, useState } from 'react'
import { kind, rakam } from '../lib/bill'
import { useApp, useKept, useWedge } from '../lib/ctx'
import { ahead, FORM, fresh, more, received, reserve, scan, settle, tally, unscan, useLine, waiting, why } from '../lib/receive'
import { Scanner } from '../parts/Scanner'
import { Field, Ginti, Icon, Modal } from '../parts/ui'

type Args = { p_uid: string; p_barcode: string; p_name: string; p_size: string; p_colour: string; p_price: number; p_cost: number | null; p_qty: number }
const SIZES = ['S', 'M', 'L', 'XL', 'XXL', '28', '30', '32', '34', '36', '38', '40', '42']
let last = { name: '', price: '', cost: '' } // pichhla item, agle form mein pehle se bhara

export function Receive() {
  const { stock, find, say, reload } = useApp()
  const [q, setQ] = useState(''), [cam, setCam] = useState(false), [fill, setFill] = useState<string | null>(null)
  const box = useRef<HTMLInputElement>(null)
  useLine()
  const all = stock.flatMap(p => p.variants.map(v => ({ v, label: [p.name, kind(v)].filter(Boolean).join(', ') })))
  const add = (t: string) => {
    const c = t.trim(); if (!c) return
    const f = find(c), name = f ? [f.p.name, kind(f.v)].filter(Boolean).join(', ') : ''
    scan(c, f && { id: f.v.id, name })
    return f ? `+1 ${name}` : `Naya barcode ${c}, ${fresh().find(x => x.code.toLowerCase() === c.toLowerCase())?.n ?? 1} piece`
  }
  useWedge(add)
  const [ask, setAsk] = useState<{ n: number; name: string; go(): void } | null>(null)
  /** Kul ginti likhi: screen par jo ginti hai usse farak hi judta ya ghatta hai. */
  const write = (name: string, shown: number, by: (d: number) => boolean | void) => (n: number) => {
    const d = n - shown; if (!d) return
    const go = () => { if (by(d) === false) say('Ye barcode ab stock mein hai. Neeche list mein piece likhiye.', true); else say(`${name}: kul ${n} piece.`) }
    if (n > 100) setAsk({ n, name, go }); else go()
  }
  const once = useKept<Args>(FORM, say), ruka = once.wait
  const send = async (make: (uid: string) => Args) => {
    let n = 0
    const id = await once.run<number>('receive_new', make, (id, a) => { if (settle(a.p_uid)) { n = a.p_qty; received(id, [a.p_name, kind({ size: a.p_size, colour: a.p_colour })].filter(Boolean).join(', '), a.p_qty) } })
    if (id === undefined) return false
    if (n) say(`${n} piece stock mein jud gaye.`)
    await reload(); return true
  }
  const news = fresh(), came = tally(), wait = waiting(), err = why()
  return <><h1>Maal aaya</h1><p className="muted">Har piece ka barcode scan kijiye, stock khud badhega. Ya ek piece scan karke "Piece likhein" mein likhiye ki kul kitne aaye. Camera se ek jaise do kapdon ke beech 2 second rukiye.</p>
    <div className="scanbar"><input id="maal" ref={box} autoFocus={matchMedia('(pointer:fine)').matches} autoComplete="off" enterKeyHint="done" aria-label="Barcode" placeholder="Barcode scan karein ya likhein" value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(q); setQ('') } }} />
      <button className="cambtn" onClick={() => setCam(true)}><Icon n="scan" />Camera</button></div>
    {wait > 0 && err && <p className="note" role="status"><b>{wait} scan ya ginti phone mein safe hain.</b> {/login/i.test(err) ? err : 'Internet aate hi khud jud jayenge.'}</p>}
    {ruka && <div className="newcode"><div className="row"><b>{ruka.p_name}, {ruka.p_qty} piece<small>Barcode {ruka.p_barcode}. {once.busy ? 'Save ho raha hai…' : 'Jawab nahi aaya, dobara dabaiye.'}</small></b></div><button className="main" disabled={once.busy} onClick={() => setFill(ruka.p_barcode)}>Dobara koshish karein</button></div>}
    {news.map(x => <div className="newcode" key={x.code}><div className="row"><b>Naya barcode, {x.n} piece<small>{x.code}</small></b><Ginti label={`${x.code} kul kitne piece aaye`} hint="Piece likhein" save={write(`Barcode ${x.code}`, x.n, d => more(x.code, d))} onScan={add} /><button aria-label={`${x.code} ek kam karein`} onClick={() => unscan(x.code)}>−1</button></div><button className="main" disabled={!!ruka} onClick={() => setFill(x.code)}>Naam aur daam bharein</button></div>)}
    {came.length > 0 ? <><h2>Aaj is phone se aaya</h2><ul className="lines came">{came.map(x => { const f = all.find(y => y.v.id === x.id), name = f?.label ?? x.name
      return <li key={x.id}><b className="n">{x.n > 0 ? '+' : ''}{x.n}</b><div><b>{name}</b>{f && <small>ab {f.v.qty + ahead(x.id)} piece</small>}</div><Ginti label={`${name} kul kitne piece aaye`} hint="Piece likhein" save={write(name, x.n, d => scan(f?.v.barcode ?? '', { id: x.id, name }, d))} onScan={add} /><button aria-label={`${name} ek kam karein`} disabled={x.n <= 0} onClick={() => scan(f?.v.barcode ?? '', { id: x.id, name }, -1)}>−1</button></li> })}</ul></>
      : !news.length && !ruka && <div className="empty"><Icon n="maal" /><p>Pehla kapda scan kijiye.</p></div>}
    {fill !== null && <Fill code={fill} n={news.find(x => x.code === fill)?.n ?? 0} once={once} send={send} onClose={() => { setFill(null); if (matchMedia('(pointer:fine)').matches) box.current?.focus() }} />}
    {ask && <Modal title={`Sach mein ${ask.n} piece?`} onClose={() => setAsk(null)}><p>{ask.name}</p><div className="row"><button onClick={() => setAsk(null)}>Nahi</button><button className="main" onClick={() => { ask.go(); setAsk(null) }}>Haan, {ask.n} piece</button></div></Modal>}
    {cam && <Scanner keep onCode={add} onClose={() => setCam(false)} />}</>
}

function Fill({ code, n, once, send, onClose }: { code: string; n: number; once: ReturnType<typeof useKept<Args>>; send(make: (uid: string) => Args): Promise<boolean>; onClose(): void }) {
  const { stock, malik } = useApp(), w = once.wait
  const [f, setF] = useState(() => w ? { name: w.p_name, size: w.p_size, colour: w.p_colour, price: String(w.p_price), cost: malik && w.p_cost != null ? String(w.p_cost) : '' } : { ...last, cost: malik ? last.cost : '', size: '', colour: '' })
  const set = (x: Partial<typeof f>) => setF({ ...f, ...x }), price = rakam(f.price), cost = f.cost.trim() ? rakam(f.cost) : null, qty = w?.p_qty ?? n
  const bad = !qty ? 'Ye barcode ab stock mein hai, iske piece khud jud gaye.' : !f.name.trim() ? 'Kapde ka naam likhiye.' : !price ? 'Bikri daam likhiye.' : f.cost.trim() && cost === null ? 'Kharid daam sirf number mein likhiye.' : ''
  const old = stock.find(p => p.name.trim().toLowerCase() === f.name.trim().toLowerCase())
  const sizes = [...new Set([...(old?.variants.map(v => v.size).filter(Boolean) ?? []), ...SIZES])]
  const go = async () => {
    const ok = await send(uid => { reserve(code, uid); return { p_uid: uid, p_barcode: code, p_name: f.name.trim(), p_size: f.size.trim(), p_colour: f.colour.trim(), p_price: price!, p_cost: malik ? cost : null, p_qty: n } })
    if (ok) { last = { name: f.name.trim(), price: f.price, cost: malik ? f.cost : '' }; onClose() }
  }
  return <Modal title="Naam aur daam" onClose={once.guard(onClose)}>
    <p className="muted">Barcode {code}, {qty} piece</p>
    <fieldset disabled={once.busy || once.stuck}>
      <Field label="Kapde ka naam"><input id="m-name" list="m-names" autoFocus={!f.name} autoComplete="off" placeholder="Cotton kurti" value={f.name} onChange={e => set({ name: e.target.value })} /></Field>
      <datalist id="m-names">{[...new Set(stock.map(p => p.name))].map(x => <option key={x} value={x} />)}</datalist>
      <Field label="Size"><input id="m-size" autoComplete="off" placeholder="Neeche dabaiye ya likhiye" value={f.size} onChange={e => set({ size: e.target.value })} /></Field>
      <div className="chips" role="group" aria-label="Size chuniye">{sizes.map(s => <button key={s} aria-pressed={f.size === s} onClick={() => set({ size: f.size === s ? '' : s })}>{s}</button>)}</div>
      <Field label="Colour"><input id="m-colour" autoComplete="off" value={f.colour} onChange={e => set({ colour: e.target.value })} /></Field>
      <div className={malik ? 'two' : ''}><Field label="Bikri daam ₹"><input id="m-price" inputMode="decimal" autoComplete="off" value={f.price} onChange={e => set({ price: e.target.value })} /></Field>
        {malik && <Field label="Kharid daam ₹"><input id="m-cost" inputMode="decimal" autoComplete="off" value={f.cost} onChange={e => set({ cost: e.target.value })} /></Field>}</div>
    </fieldset>
    {bad && <p className="muted">{bad}</p>}
    <button className="main" disabled={once.busy || (!once.stuck && !!bad)} onClick={go}>{once.busy ? 'Save ho raha hai…' : once.stuck ? 'Dobara koshish karein' : `${qty} piece stock mein jodein`}</button>
  </Modal>
}
