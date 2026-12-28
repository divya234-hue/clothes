import JsBarcode from 'jsbarcode'
import { useLayoutEffect, useRef } from 'react'
import { kind, paise, payLine, rs, when } from '../lib/bill'
import type { Bill, Shop } from '../lib/types'

export function Receipt({ b, shop }: { b: Bill; shop: Shop }) {
  return <div className="rcpt">
    <h1>{shop.name}</h1>{shop.address && <p>{shop.address}</p>}{shop.phone && <p>Ph: {shop.phone}</p>}
    <hr /><div><span>Bill #{b.id}</span><span>{b.staff_name}</span></div><div><span>{when(b.created_at)}</span></div>
    {(b.customer || b.phone) && <div><span>{[b.customer, b.phone].filter(Boolean).join(', ')}</span></div>}<hr />
    {b.items.map(i => <section key={i.id}><b>{i.name}</b>{kind(i) && ` (${kind(i)})`}<div><span>{i.qty} x {rs(i.price)}</span><span>{rs(paise(i.price) * i.qty / 100)}</span></div></section>)}<hr />
    {b.discount > 0 && <><div><span>Jod</span><span>{rs(b.subtotal)}</span></div><div><span>Discount</span><span>-{rs(b.discount)}</span></div></>}
    <div className="tot"><span>Total</span><span>{rs(b.total)}</span></div>
    {b.credit > 0 ? <><div><span>Purana maal wapas</span><span>-{rs(b.credit)}</span></div><div><span>{payLine(b)}</span></div></> : <div><span>Payment</span><span>{b.pay === 'CASH' ? 'Cash' : 'UPI'}</span></div>}
    <hr /><p>{shop.footer}</p>
  </div>
}
export type Label = { name: string; kind: string; price: number; barcode: string; n: number }
function Bars({ code }: { code: string }) {
  const r = useRef<SVGSVGElement>(null)
  useLayoutEffect(() => {
    try { JsBarcode(r.current, code, { format: 'CODE128', width: 2, height: 50, margin: 0, displayValue: false }) } catch { return }
    const s = r.current!; s.setAttribute('viewBox', `0 0 ${parseFloat(s.getAttribute('width')!)} 50`); s.setAttribute('preserveAspectRatio', 'none'); s.removeAttribute('width'); s.removeAttribute('height')
  }, [code])
  return <svg ref={r} />
}
export const Labels = ({ shop, list, w, h }: { shop: string; list: Label[]; w: number; h: number }) => <>{list.flatMap(l => Array.from({ length: l.n }, (_, i) =>
  <div className="lab" key={l.barcode + i} style={{ width: w + 'mm', height: h - .2 + 'mm' }}><small>{shop}</small><b>{l.name}{l.kind && `, ${l.kind}`}</b><Bars code={l.barcode} /><div><span>{l.barcode}</span><strong>{rs(l.price)}</strong></div></div>))}</>
