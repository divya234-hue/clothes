import { kind, paise, payLine, rs, when } from './bill'
import type { Bill, Shop } from './types'

/** WhatsApp ke liye asli bill jaisi photo. Kuch bahar nahi jata, phone par hi banti hai. */
export async function billImage(shop: Shop, b: Bill): Promise<File> {
  await Promise.all([400, 600, 800].map(w => document.fonts.load(`${w} 24px Mukta`, 'A₹')))
  const W = 540, L = 32, R = W - L, ink = '#24121a', mut = '#6d5862', rani = '#a80f4c'
  const c = document.createElement('canvas'), g = c.getContext('2d')!
  const draw = () => {
    let y = 0
    const T = (s: string, x: number, size: number, o: { w?: number; c?: string; a?: CanvasTextAlign; y?: number } = {}) => {
      g.font = `${o.w ?? 400} ${size}px Mukta, sans-serif`; g.fillStyle = o.c ?? ink; g.textAlign = o.a ?? 'left'; g.fillText(s, x, o.y ?? y)
    }
    const wrap = (s: string, size: number, w: number, max: number) => {
      g.font = `${w} ${size}px Mukta, sans-serif`
      const out = ['']
      for (const ch of s.split(/(?<=\s)/)) { if (out[0] && g.measureText(out[out.length - 1] + ch).width > max) out.push(ch); else out[out.length - 1] += ch }
      return out.map(l => { l = l.trim(); while (g.measureText(l).width > max) l = l.slice(0, -2) + '…'; return l })
    }
    const lines = (s: string, size: number, w: number, col: string) => { for (const l of wrap(s, size, w, R - L)) { y += size * 1.3; T(l, W / 2, size, { w, c: col, a: 'center' }) } }
    const rule = (dash = false) => { g.strokeStyle = dash ? '#cdb9c2' : ink; g.lineWidth = dash ? 2 : 3; g.setLineDash(dash ? [8, 7] : []); g.beginPath(); g.moveTo(L, y); g.lineTo(R, y); g.stroke() }
    const row = (a: string, v: string, size = 28, w = 400, col = ink) => { y += size * 1.55; T(a, L, size, { w, c: col }); T(v, R, size, { w, c: col, a: 'right' }) }
    // Dukan ka naam wali patti: oonchai pehle napte hain
    const top = 26 + wrap(shop.name, 50, 800, R - L).length * 65 + [shop.address, shop.phone].filter(Boolean).reduce((s, t) => s + wrap(t, 24, 400, R - L).length * 31.2, 0) + 34
    g.fillStyle = rani; g.fillRect(0, 0, W, top)
    y = 18; lines(shop.name, 50, 800, '#fff'); y += 8
    if (shop.address) lines(shop.address, 24, 400, '#fff')
    if (shop.phone) lines('Ph: ' + shop.phone, 24, 400, '#fff')
    y = top + 50; T(`Bill #${b.id}`, L, 36, { w: 800 }); T(when(b.created_at), R, 22, { c: mut, a: 'right' })
    if (b.customer) { for (const l of wrap(`Grahak: ${b.customer}`, 28, 400, R - L)) { y += 38; T(l, L, 28) } }
    y += 22; rule()
    for (const i of b.items) {
      y += 10; for (const l of wrap(i.name, 32, 600, R - L)) { y += 38; T(l, L, 32, { w: 600 }) }
      if (kind(i)) for (const l of wrap(kind(i), 26, 400, R - L)) { y += 34; T(l, L, 26, { c: mut }) }
      y += 40; T(`${i.qty} x ${rs(i.price)}`, L, 28); T(rs((paise(i.price) * i.qty) / 100), R, 32, { w: 600, a: 'right' })
      y += 20; rule(true)
    }
    y += 6
    if (b.discount > 0) { row('Jod', rs(b.subtotal)); row('Discount', '-' + rs(b.discount)) }
    y += 24; g.fillStyle = '#fbf3f6'; g.fillRect(L - 16, y, R - L + 32, 84); y += 57
    T('Total', L, 38, { w: 800 }); T(rs(b.total), R, 52, { w: 800, c: rani, a: 'right' }); y += 34
    if (b.credit > 0) { row('Purana maal wapas', '-' + rs(b.credit)); row(payLine(b), '') } else row('Payment', b.pay === 'CASH' ? 'Cash' : 'UPI')
    y += 34; if (shop.footer) { rule(true); y += 14; lines(shop.footer, 27, 600, ink) }
    return Math.ceil(y + 40)
  }
  const S = 2, z = 14
  c.width = W * S; c.height = 100; g.scale(S, S); const h = draw()
  c.height = (h + z) * S; g.setTransform(S, 0, 0, S, 0, 0)
  g.fillStyle = '#ece3e7'; g.fillRect(0, 0, W, h + z)
  // Phate hue bill jaisa neeche ka kinara
  g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, 0); g.lineTo(W, 0); g.lineTo(W, h)
  for (let x = W; x > 0; x -= 24) { g.lineTo(x - 12, h + z); g.lineTo(x - 24, h) }
  g.fill(); draw()
  const blob = await new Promise<Blob | null>(r => c.toBlob(r, 'image/png'))
  if (!blob) throw new Error('Bill ki photo nahi bani.')
  return new File([blob], `bill-${b.id}.png`, { type: 'image/png' })
}
