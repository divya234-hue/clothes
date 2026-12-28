// Paise ka saara hisaab yahan paise (integer) mein hota hai, taaki rounding na bigde.
export const paise = (r: number) => Math.round(Number(r) * 100)

export type Line = { qty: number; price: number }
export const subtotal = (l: Line[]) => l.reduce((s, x) => s + paise(x.price) * x.qty, 0) / 100

/** Discount likha: "50" matlab rupaye, "10%" matlab percent. Galat ho to null. */
export function parseDiscount(text: string, sub: number): number | null {
  const t = text.trim()
  if (!t) return 0
  const m = /^(\d+(?:\.\d{0,2})?)\s*(%?)$/.exec(t)
  if (!m) return null
  // % poore rupaye mein round hota hai; 100% par round hokar kul daam se upar na jaye.
  const n = Number(m[1]), d = !m[2] ? n : n <= 100 ? Math.min(Math.round((paise(sub) * n) / 10000), sub) : Infinity
  return d <= sub ? d : null
}
/** Discount ke dabbe se grahak ka daam. pct: % wala button chuna hai. bad: laal likhai, tab bill nahi banta. */
export function billMaths(sub: number, text: string, pct: boolean): { off: number; total: number; bad: string } {
  const t = text.trim(), off = parseDiscount(pct && t && !t.endsWith('%') ? t + '%' : t, sub)
  return { off: off ?? 0, total: (paise(sub) - paise(off ?? 0)) / 100, bad: off !== null ? '' : /^\d+(\.\d{0,2})?\s*%?$/.test(t) ? 'Discount daam se zyada hai' : 'Discount sirf number mein likhiye' }
}

export type RetLine = { item_id: number; price: number; qty: number; to?: { variant_id: number; price: number } | null }
/** Database ke make_return jaisa hi hisaab. payable > 0: grahak dega, < 0: dukan degi. */
export function returnMaths(b: { subtotal: number; total: number; returned_value: number; items: { price: number; returned: number }[] }, lines: RetLine[]) {
  let cum = b.items.reduce((s, i) => s + paise(i.price) * i.returned, 0)
  let prev = paise(b.returned_value)
  let refund = 0, credit = 0, list = 0, fresh = 0
  for (const l of lines) {
    cum += paise(l.price) * l.qty
    const v = Math.round((cum * paise(b.total)) / paise(b.subtotal)) - prev
    prev += v
    if (l.to) { credit += v; list += paise(l.price) * l.qty; fresh += paise(l.to.price) * l.qty } else refund += v
  }
  const pay = fresh - Math.min(list - credit, fresh) - credit - refund
  return { value: (refund + credit) / 100, payable: (pay || 0) / 100 }
}

/** Note ki ginti ka total. Khaali matlab 0, galat likha ho to null. */
export const NOTES = [500, 200, 100, 50, 20, 10]
export const rakam = (t: string): number | null => /^\d{1,8}(\.\d{1,2})?$/.test(t.trim()) ? Number(t) : null
export function ginti(notes: Record<number, string>, other: string): number | null {
  let sum = other.trim() ? rakam(other) : 0
  if (sum === null) return null
  sum = paise(sum)
  for (const [n, t] of Object.entries(notes)) { if (!/^\d{0,5}$/.test(t.trim())) return null; sum += Number(n) * 100 * Number(t) }
  return sum / 100
}

const nf = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 })
export const rs = (n: number) => (n < 0 ? '-₹' : '₹') + nf.format(Math.abs(Number(n)))
export const farak = (d: number) => d === 0 ? 'Hisaab barabar hai' : `${rs(Math.abs(d))} ${d < 0 ? 'kam' : 'zyada'} hai`
export const when = (s: string) => new Date(s).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
export const kind = (x: { size: string; colour: string }) => [x.size, x.colour].filter(Boolean).join(', ')

/** 10 ank ka Indian number, wa.me ke liye 91 ke saath. Galat number par null. */
export function waNumber(p: string): string | null {
  const d = p.replace(/\D/g, '').replace(/^0+/, '')
  if (/^[6-9]\d{9}$/.test(d)) return '91' + d
  return /^91[6-9]\d{9}$/.test(d) ? d : null
}

type B = { id: number; created_at: string; subtotal: number; discount: number; total: number; credit: number; pay: string; items: (Line & { name: string; size: string; colour: string })[] }
export function billText(shop: { name: string; phone: string; footer: string }, b: B) {
  return [`*${shop.name}*`, `Bill #${b.id}, ${when(b.created_at)}`, '',
    ...b.items.map(i => `${i.name}${kind(i) ? ` (${kind(i)})` : ''}: ${i.qty} x ${rs(i.price)} = ${rs((paise(i.price) * i.qty) / 100)}`), '',
    ...(b.discount ? [`Discount: -${rs(b.discount)}`] : []), `*Total: ${rs(b.total)}*`,
    ...(b.credit ? [`Purane maal ka: -${rs(b.credit)}`, payLine(b)] : [`Payment: ${b.pay === 'CASH' ? 'Cash' : 'UPI'}`]), '',
    shop.footer, shop.phone && `Phone: ${shop.phone}`].filter((x, i, a) => x || a[i - 1]).join('\n').trim()
}
export const payLine = (b: { total: number; credit: number }) => {
  const d = (paise(b.total) - paise(b.credit)) / 100
  return d === 0 ? 'Kuch dena nahi' : d > 0 ? `Grahak ne diya: ${rs(d)}` : `Dukan ne lautaya: ${rs(-d)}`
}
