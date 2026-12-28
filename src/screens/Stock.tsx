import { useEffect, useState } from 'react'
import { api } from '../lib/backend'
import { kind, paise, rs, when } from '../lib/bill'
import { useApp, useOnce, useWedge, type Found } from '../lib/ctx'
import type { Product } from '../lib/types'
import { Labels } from '../parts/Print'
import { Scanner } from '../parts/Scanner'
import { Field, Icon, Modal } from '../parts/ui'

export function Stock() {
  const { stock, shop, malik, find, say } = useApp()
  const [q, setQ] = useState(''), [f, setF] = useState('sab'), [edit, setEdit] = useState<Product | 'new' | null>(null), [adj, setAdj] = useState<Found | null>(null), [lab, setLab] = useState<Product | null>(null), [cam, setCam] = useState(false), [show, setShow] = useState(60)
  const code = (c: string) => { const x = find(c); if (x) setAdj(x); else say('Ye barcode list mein nahi hai. "Maal scan karein" se jodiye.', true) }
  useWedge(code)
  const all = stock.flatMap(p => p.variants), low = (n: number) => n > 0 && n <= shop.low_stock
  const tests: Record<string, (p: Product) => boolean> = { sab: () => true, kam: p => p.variants.some(v => low(v.qty)), khatam: p => p.variants.some(v => v.qty === 0), daam: p => p.variants.some(v => v.cost == null) }
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const list = stock.filter(tests[f]).filter(p => { const s = `${p.name} ${p.category} ${p.variants.map(v => `${v.size} ${v.colour} ${v.barcode}`).join(' ')}`.toLowerCase(); return words.every(w => s.includes(w)) })
  const chips: [string, string][] = [['sab', 'Sab'], ['kam', `Kam bacha ${all.filter(v => low(v.qty)).length}`], ['khatam', `Khatam ${all.filter(v => !v.qty).length}`]]
  if (malik) chips.push(['daam', `Kharid daam baaki ${all.filter(v => v.cost == null).length}`])
  return <>
    <div className="head"><div><h1>{all.reduce((s, v) => s + v.qty, 0).toLocaleString('en-IN')} piece dukan mein</h1><p className="muted">{stock.length} item{malik && `, bikri daam se ${rs(all.reduce((s, v) => s + paise(v.price) * v.qty, 0) / 100)}, kharid daam se ${rs(all.reduce((s, v) => s + paise(v.cost ?? 0) * v.qty, 0) / 100)}`}</p></div><div className="row"><a className="btn main big" href="#maal"><Icon n="maal" />Maal scan karein</a><button onClick={() => setEdit('new')}>Bina barcode wala item</button></div></div>
    <div className="scanbar"><input id="stockq" aria-label="Stock mein dhundhein" placeholder="Naam, size, colour ya barcode" value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && find(q)) { code(q); setQ('') } }} /><button className="cambtn" onClick={() => setCam(true)}><Icon n="scan" />Camera</button></div>
    <div className="chips">{chips.map(([k, t]) => <button key={k} aria-pressed={f === k} onClick={() => setF(k)}>{t}</button>)}</div>
    {!list.length && <div className="empty"><Icon n="stock" /><p>{stock.length ? 'Is chunav mein kuch nahi hai.' : 'Abhi stock khaali hai. "Maal scan karein" se pehla kapda jodiye.'}</p></div>}
    <div className="prods">{list.slice(0, show).map(p => <article key={p.id}><header><div><h2>{p.name}</h2><small>{[p.category, `${p.variants.reduce((s, v) => s + v.qty, 0)} piece`].filter(Boolean).join(', ')}</small></div><button onClick={() => setLab(p)}>Sticker</button>{malik && <button onClick={() => setEdit(p)}>Badlein</button>}</header>
      <div className="vars">{p.variants.map(v => <button key={v.id} className={!v.qty ? 'out' : low(v.qty) ? 'low' : ''} aria-label={`${p.name} ${kind(v)}, ${v.qty} piece, stock badlein`} onClick={() => setAdj({ p, v })}><b>{v.qty}</b><span>{kind(v) || 'Ek size'}</span><small>{rs(v.price)}</small></button>)}</div></article>)}</div>
    {list.length > show && <button onClick={() => setShow(show + 60)}>Aur dikhayein</button>}
    {edit && <Edit p={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    {adj && <Adjust f={adj} onClose={() => setAdj(null)} />}
    {lab && <Stickers p={lab} onClose={() => setLab(null)} />}
    {cam && <Scanner onCode={code} onClose={() => setCam(false)} />}
  </>
}

function Adjust({ f: { p, v }, onClose }: { f: Found; onClose(): void }) {
  const { malik, say, reload } = useApp(), once = useOnce(say)
  const [dir, setDir] = useState(1), [n, setN] = useState(''), [why, setWhy] = useState('Naya maal'), [log, setLog] = useState<{ id: number; delta: number; reason: string; staff_name: string; created_at: string }[]>([])
  useEffect(() => { if (malik) api.rpc<typeof log>('get_moves', { p_variant: v.id }).then(setLog, () => {}) }, [v.id, malik])
  const k = /^\d{1,5}$/.test(n) ? Number(n) : 0
  const go = async () => { const r = await once.run(uid => api.rpc<number>('adjust_stock', { p_uid: uid, p_variant: v.id, p_delta: k * dir, p_reason: why })); if (r !== undefined) { say(`${p.name} ${kind(v)}: ab ${r} piece`); void reload(); onClose() } }
  return <Modal title={`${p.name}${kind(v) ? `, ${kind(v)}` : ''}`} onClose={once.guard(onClose)}>
    <p className="verdict">Abhi {v.qty} piece</p>
    <fieldset disabled={once.busy || once.stuck}>{malik && <div className="seg" role="group" aria-label="Stock"><button aria-pressed={dir > 0} onClick={() => { setDir(1); setWhy('Naya maal') }}>Maal aaya</button><button aria-pressed={dir < 0} onClick={() => { setDir(-1); setWhy('Kharab ya phata') }}>Kam karna hai</button></div>}
      <div className="two"><Field label="Kitne piece"><input id="adj" autoFocus inputMode="numeric" value={n} onChange={e => setN(e.target.value.trim())} onKeyDown={e => e.key === 'Enter' && k && go()} /></Field>
        <Field label="Wajah"><select id="why" value={why} onChange={e => setWhy(e.target.value)}>{(dir > 0 ? ['Naya maal', 'Ginti theek ki'] : ['Kharab ya phata', 'Ginti theek ki', 'Supplier ko wapas', 'Ghar ke liye']).map(x => <option key={x}>{x}</option>)}</select></Field></div></fieldset>
    <button className="main" disabled={!k || once.busy || (dir < 0 && k > v.qty)} onClick={go}>{once.stuck ? 'Dobara koshish karein' : k ? `Stock ${v.qty + k * dir} piece karein` : 'Piece likhiye'}</button>
    {log.length > 0 && <><h3>Ab tak ka hisaab</h3><ul className="log">{log.map(m => <li key={m.id}><b>{m.delta > 0 ? '+' : ''}{m.delta}</b><span>{m.reason}<small>{when(m.created_at)}, {m.staff_name}</small></span></li>)}</ul></>}
  </Modal>
}

type Row = { key: number; id?: number; size: string; colour: string; price: string; cost: string; qty: string; barcode: string }
let seq = 0
const blank = (r: Partial<Row> = {}): Row => ({ key: ++seq, size: '', colour: '', price: '', cost: '', qty: '', barcode: '', ...r })
const split = (s: string) => { const x = [...new Set(s.split(',').map(t => t.trim()).filter(Boolean))]; return x.length ? x : [''] }
function Edit({ p, onClose }: { p: Product | null; onClose(): void }) {
  const { stock, malik, say, reload } = useApp(), once = useOnce(say)
  const [name, setName] = useState(p?.name ?? ''), [cat, setCat] = useState(p?.category ?? ''), [scan, setScan] = useState<number | null>(null), [gone, setGone] = useState(false)
  const [rows, setRows] = useState<Row[]>(() => p ? p.variants.map(v => blank({ id: v.id, size: v.size, colour: v.colour, price: String(v.price), cost: v.cost == null ? '' : String(v.cost), barcode: v.barcode })) : [])
  const [g, setG] = useState({ sizes: '', colours: '', price: '', cost: '', qty: '' })
  const put = (key: number, x: Partial<Row>) => setRows(r => r.map(o => o.key === key ? { ...o, ...x } : o))
  const money = (s: string) => /^\d{1,7}(\.\d{1,2})?$/.test(s.trim()), int = (s: string) => /^\d{0,5}$/.test(s.trim())
  const okG = money(g.price) && Number(g.price) > 0 && int(g.qty) && (!g.cost || money(g.cost))
  const gen = () => { const have = new Set(rows.map(r => `${r.size}|${r.colour}`.toLowerCase())); const add = split(g.colours).flatMap(colour => split(g.sizes).map(size => blank({ size, colour, price: g.price, cost: g.cost, qty: g.qty }))).filter(r => !have.has(`${r.size}|${r.colour}`.toLowerCase())); setRows([...rows, ...add]); setG({ ...g, sizes: '', colours: '' }) }
  const bad = !name.trim() ? 'Item ka naam likhiye.' : !rows.length ? 'Upar size aur daam bharkar list banaiye.' : rows.some(r => !money(r.price) || !Number(r.price)) ? 'Har size ka bikri daam likhiye.' : rows.some(r => r.cost && !money(r.cost)) ? 'Kharid daam sirf number mein likhiye.' : rows.some(r => !int(r.qty)) ? 'Piece sirf number mein likhiye.' : ''
  const save = async () => {
    const r = await once.run(uid => api.rpc<number>('save_product', { p_id: p?.id ?? null, p_name: name, p_category: cat, p_uid: uid, p_variants: rows.map(r => ({ id: r.id ?? null, size: r.size, colour: r.colour, barcode: r.barcode, price: Number(r.price), ...(r.id ? {} : { qty: Number(r.qty) || 0 }), ...(malik && r.cost ? { cost: Number(r.cost) } : {}) })) }))
    if (r) { say(`${name.trim()} save ho gaya.`); void reload(); onClose() }
  }
  const remove = async () => { const r = await once.run(() => api.rpc('archive_product', { p_id: p!.id }).then(() => true)); if (r) { say('Item hat gaya.'); void reload(); onClose() } }
  return <Modal wide title={p ? 'Item badlein' : 'Bina barcode wala item'} onClose={once.guard(onClose)}>
    <fieldset disabled={once.busy || once.stuck}>
      <div className="two"><Field label="Naam"><input id="pname" autoFocus={!p} placeholder="Cotton kurti" value={name} onChange={e => setName(e.target.value)} /></Field><Field label="Category"><input id="pcat" list="cats" placeholder="Ladies" value={cat} onChange={e => setCat(e.target.value)} /></Field></div>
      <datalist id="cats">{[...new Set(stock.map(x => x.category).filter(Boolean))].map(c => <option key={c} value={c} />)}</datalist>
      <section className="gen"><h3>{p ? 'Aur size ya colour jodein' : 'Size aur colour'}</h3>
        <div className="two"><Field label="Size, comma lagakar"><input id="gs" placeholder="M, L, XL" value={g.sizes} onChange={e => setG({ ...g, sizes: e.target.value })} /></Field><Field label="Colour, comma lagakar"><input id="gc" placeholder="Laal, Neela" value={g.colours} onChange={e => setG({ ...g, colours: e.target.value })} /></Field></div>
        <div className={malik ? 'three' : 'two'}><Field label="Bikri daam ₹"><input id="gp" inputMode="decimal" value={g.price} onChange={e => setG({ ...g, price: e.target.value })} /></Field>{malik && <Field label="Kharid daam ₹"><input id="gk" inputMode="decimal" value={g.cost} onChange={e => setG({ ...g, cost: e.target.value })} /></Field>}<Field label="Har ek ke piece"><input id="gq" inputMode="numeric" value={g.qty} onChange={e => setG({ ...g, qty: e.target.value })} /></Field></div>
        <button disabled={!okG} onClick={gen}>List mein jodein</button></section>
      {rows.length > 0 && <div className="rows">{rows.map(r => <div className="vrow" key={r.key}>
        <Field label="Size"><input value={r.size} onChange={e => put(r.key, { size: e.target.value })} /></Field><Field label="Colour"><input value={r.colour} onChange={e => put(r.key, { colour: e.target.value })} /></Field>
        <Field label="Bikri ₹"><input inputMode="decimal" value={r.price} onChange={e => put(r.key, { price: e.target.value })} /></Field>{malik && <Field label="Kharid ₹"><input inputMode="decimal" value={r.cost} onChange={e => put(r.key, { cost: e.target.value })} /></Field>}
        {!p || !r.id ? <Field label="Piece"><input inputMode="numeric" value={r.qty} onChange={e => put(r.key, { qty: e.target.value })} /></Field> : <Field label="Piece"><input disabled value={p.variants.find(v => v.id === r.id)?.qty ?? 0} /></Field>}
        <div className="bc"><Field label="Barcode"><input placeholder="Khud banega" value={r.barcode} onChange={e => put(r.key, { barcode: e.target.value })} /></Field><button className="icon" aria-label="Barcode scan" onClick={() => setScan(r.key)}><Icon n="scan" /></button><button className="icon" aria-label={`${r.size} ${r.colour} hatayein`} onClick={() => setRows(rows.filter(x => x.key !== r.key))}><Icon n="x" /></button></div></div>)}</div>}
    </fieldset>
    {bad && <p className="muted">{bad}</p>}
    <button className="main" disabled={!!bad || once.busy} onClick={save}>{once.busy ? 'Save ho raha hai…' : once.stuck ? 'Dobara koshish karein' : 'Save karein'}</button>
    {p && malik && (gone ? <div className="row"><span>"{p.name}" list se hatayein? Purane bill bane rahenge.</span><button onClick={() => setGone(false)}>Nahi</button><button onClick={remove}>Haan, hatayein</button></div> : <button className="link" onClick={() => setGone(true)}>Item list se hatayein</button>)}
    {scan !== null && <Scanner onClose={() => setScan(null)} onCode={c => put(scan, { barcode: c })} />}
  </Modal>
}

function Stickers({ p, onClose }: { p: Product; onClose(): void }) {
  const { print, shop } = useApp()
  const [n, setN] = useState<Record<number, string>>(() => Object.fromEntries(p.variants.map(v => [v.id, String(v.qty)]))), [size, setSize] = useState('50x25')
  const [w, h] = size.split('x').map(Number), cnt = (id: number) => Math.min(500, Math.max(0, parseInt(n[id]) || 0)), sum = p.variants.reduce((s, v) => s + cnt(v.id), 0)
  return <Modal title={`${p.name}: sticker`} onClose={onClose}>
    <Field label="Sticker ka size"><select id="lsize" value={size} onChange={e => setSize(e.target.value)}><option value="50x25">50 x 25 mm</option><option value="38x25">38 x 25 mm</option><option value="50x38">50 x 38 mm</option></select></Field>
    <ul className="lines">{p.variants.map(v => <li key={v.id}><div><b>{kind(v) || 'Ek size'}</b><small>{v.barcode}</small></div><input className="num" inputMode="numeric" aria-label={`${kind(v)} ke sticker`} value={n[v.id]} onChange={e => setN({ ...n, [v.id]: e.target.value })} /></li>)}</ul>
    <button className="main" disabled={!sum} onClick={() => print(<Labels shop={shop.name} w={w} h={h} list={p.variants.map(v => ({ name: p.name, kind: kind(v), price: v.price, barcode: v.barcode, n: cnt(v.id) }))} />, w, h)}>{sum} sticker print karein</button>
  </Modal>
}
