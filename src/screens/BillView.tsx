import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/backend'
import { billText, kind, paise, payLine, returnMaths, rs, waNumber, when } from '../lib/bill'
import { billImage } from '../lib/billImage'
import { useApp, useOnce } from '../lib/ctx'
import type { Bill, Pay } from '../lib/types'
import { Receipt } from '../parts/Print'
import { Scanner } from '../parts/Scanner'
import { Modal, PayPick, Qty } from '../parts/ui'

export function BillView({ id, fresh, onClose }: { id: number; fresh?: boolean; onClose(): void }) {
  const { shop, malik, say, print, openBill } = useApp()
  const [b, setB] = useState<Bill | null>(null), [ret, setRet] = useState(false), [ph, setPh] = useState(''), [err, setErr] = useState('')
  const load = useCallback(() => api.rpc<Bill | null>('get_bill', { p_id: id }).then(x => { if (x) { setB(x); setPh(x.phone) } else setErr('Ye bill nahi mila.') }, e => setErr(e.message)), [id])
  useEffect(() => { setB(null); setRet(false); setErr(''); void load() }, [load])
  const [img, setImg] = useState<File | null>(null)
  useEffect(() => { let ok = true; setImg(null); if (b) billImage(shop, b).then(f => { if (ok) setImg(f) }, () => {}); return () => { ok = false } }, [b, shop])
  // Photo pehle se tayyar rehti hai, kyunki phone share ko sirf turant button dabane par kholta hai.
  const send = async () => {
    if (!img) return say('Bill ki photo ban rahi hai, ek pal rukiye.', true)
    if (navigator.canShare?.({ files: [img] })) { try { await navigator.share({ files: [img] }); return } catch (e) { if ((e as Error).name === 'AbortError') return } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(img); a.download = img.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000)
    say('Bill ki photo save ho gayi. Ab WhatsApp mein bhej dijiye.')
  }
  if (err) return <Modal title={`Bill #${id}`} onClose={onClose}><p className="note bad">{err}</p><button className="main" onClick={() => { setErr(''); void load() }}>Dobara dekhein</button></Modal>
  if (!b) return <Modal title={`Bill #${id}`} onClose={onClose}><p>Khul raha hai…</p></Modal>
  if (ret) return <Return b={b} onClose={() => setRet(false)} onDone={nb => { setRet(false); if (nb) openBill(nb, true); else void load() }} />
  const wa = waNumber(ph), left = b.items.some(i => i.returned < i.qty)
  return <Modal title={fresh ? `Bill #${id} ban gaya` : `Bill #${id}`} onClose={onClose}>
    <p className="muted">{when(b.created_at)}{b.staff_name && `, ${b.staff_name}`}{b.customer && `, ${b.customer}`}{b.from_bill && `, bill #${b.from_bill} ke badle`}</p>
    <ul className="lines">{b.items.map(i => <li key={i.id}><div><b>{i.name}</b><small>{[kind(i), `${i.qty} x ${rs(i.price)}`].filter(Boolean).join(', ')}{i.returned > 0 && <em> {i.returned} wapas</em>}</small></div><strong>{rs(paise(i.price) * i.qty / 100)}</strong></li>)}</ul>
    <dl className="sum">{b.discount > 0 && <><dt>Discount</dt><dd>-{rs(b.discount)}</dd></>}<dt className="big">Total</dt><dd className="big">{rs(b.total)}</dd>
      {b.credit > 0 ? <><dt>Purana maal wapas</dt><dd>-{rs(b.credit)}</dd><dt>{payLine(b)}</dt><dd>{b.credit !== b.total && (b.pay === 'CASH' ? 'Cash' : 'UPI')}</dd></> : <><dt>Payment</dt><dd>{b.pay === 'CASH' ? 'Cash' : 'UPI'}</dd></>}</dl>
    {b.returns.map(r => <p className="note" key={r.id}>{when(r.created_at)}: {rs(r.value)} ka maal wapas aaya.{r.refund > 0 && ` ${rs(r.refund)} lautaye (${r.pay === 'CASH' ? 'Cash' : 'UPI'}).`}{malik && r.new_bill_id && <button className="link" onClick={() => openBill(r.new_bill_id!)}>Badle ka bill #{r.new_bill_id}</button>}</p>)}
    <button className="main" onClick={() => print(<Receipt b={b} shop={shop} />, shop.paper)}>Bill print karein</button>
    <button className="main share" onClick={send}>WhatsApp par bill bhejein</button>
    <p className="muted">WhatsApp chuniye, phir grahak. Bill photo mein jayega.</p>
    <div className="wa"><input id="wa-phone" type="tel" inputMode="numeric" aria-label="WhatsApp number" placeholder="WhatsApp number" value={ph} onChange={e => setPh(e.target.value)} />
      <a className="btn" href={wa ? `https://wa.me/${wa}?text=${encodeURIComponent(billText(shop, b))}` : undefined} target="_blank" rel="noopener" role="button" tabIndex={0} onClick={e => { if (!wa) { e.preventDefault(); say('10 ank ka sahi WhatsApp number likhiye.', true) } }}>Text mein</a></div>
    <div className="row">{malik && left && <button onClick={() => setRet(true)}>Wapsi ya size badlein</button>}{fresh && <button onClick={onClose}>Naya bill</button>}</div>
  </Modal>
}

function Return({ b, onClose, onDone }: { b: Bill; onClose(): void; onDone(newBill: number | null): void }) {
  const { stock, say, reload, find } = useApp()
  const once = useOnce(say)
  const [sel, setSel] = useState<Record<number, { n: number; to: number | null }>>({}), [pay, setPay] = useState<Pay>(b.pay), [mode, setMode] = useState<'swap' | 'money'>('swap'), [scan, setScan] = useState<number | null>(null)
  const all = stock.flatMap(p => p.variants.map(v => ({ p, v })))
  const lines = b.items.filter(i => sel[i.id]?.n).map(i => ({ i, n: sel[i.id].n, to: mode === 'swap' ? all.find(x => x.v.id === sel[i.id].to) ?? null : null }))
  const m = returnMaths(b, lines.map(l => ({ item_id: l.i.id, price: l.i.price, qty: l.n, to: l.to && { variant_id: l.to.v.id, price: l.to.v.price } })))
  const ready = lines.length > 0 && (mode === 'money' || lines.every(l => l.to))
  const go = async () => {
    const r = await once.run(uid => api.rpc<{ new_bill_id: number | null }>('make_return', { p_uid: uid, p_bill: b.id, p_items: lines.map(l => ({ item_id: l.i.id, qty: l.n, to_variant: l.to?.v.id ?? null })), p_pay: pay, p_payable: m.payable }))
    if (r) { say('Wapsi ho gayi, stock theek ho gaya.'); void reload(); onDone(r.new_bill_id) }
  }
  return <Modal title={`Bill #${b.id}: wapsi`} onClose={once.guard(onClose)}>
    <fieldset disabled={once.busy || once.stuck}>
      <div className="seg" role="group" aria-label="Kya karna hai"><button aria-pressed={mode === 'swap'} onClick={() => setMode('swap')}>Badalkar doosra dena</button><button aria-pressed={mode === 'money'} onClick={() => setMode('money')}>Paise lautana</button></div>
      <p className="muted">Kitne piece wapas aaye?</p>
      <ul className="lines">{b.items.filter(i => i.returned < i.qty).map(i => {
        const s = sel[i.id] ?? { n: 0, to: null }, put = (x: Partial<typeof s>) => setSel({ ...sel, [i.id]: { ...s, ...x } })
        const same = all.filter(x => x.p.id === i.product_id && x.v.id !== i.variant_id && x.v.qty > 0), to = all.find(x => x.v.id === s.to)
        return <li key={i.id} className="wrap"><div><b>{i.name}</b><small>{kind(i)}</small></div><Qty min={0} n={s.n} max={i.qty - i.returned} set={n => put({ n })} />
          {mode === 'swap' && s.n > 0 && <div className="full"><select aria-label={`${i.name} ke badle`} value={s.to ?? ''} onChange={e => put({ to: Number(e.target.value) || null })}><option value="">Badle mein kya dena hai?</option>
            {to && !same.includes(to) && <option value={to.v.id}>{to.p.name} ({kind(to.v)}), {rs(to.v.price)}</option>}{same.map(x => <option key={x.v.id} value={x.v.id}>{kind(x.v)}, {rs(x.v.price)}, {x.v.qty} piece</option>)}
            <optgroup label="Doosra kapda">{all.filter(x => x.p.id !== i.product_id && x.v.qty > 0).map(x => <option key={x.v.id} value={x.v.id}>{x.p.name} ({kind(x.v)}), {rs(x.v.price)}</option>)}</optgroup></select><button onClick={() => setScan(i.id)}>Scan</button></div>}</li>
      })}</ul>
      {ready && <><p className="verdict">{m.payable === 0 ? 'Kuch lena-dena nahi' : m.payable > 0 ? `Grahak se ${rs(m.payable)} lijiye` : `Grahak ko ${rs(-m.payable)} lautaiye`}</p>{m.payable !== 0 && <PayPick v={pay} set={setPay} />}</>}
    </fieldset>
    <button className="main" disabled={!ready || once.busy} onClick={go}>{once.stuck ? 'Dobara koshish karein' : once.busy ? 'Ho raha hai…' : 'Wapsi pakki karein'}</button>
    {scan !== null && <Scanner onClose={() => setScan(null)} onCode={c => { const f = find(c); if (!f) say('Ye barcode list mein nahi hai.', true); else setSel(s => ({ ...s, [scan]: { ...s[scan], to: f.v.id } })) }} />}
  </Modal>
}
