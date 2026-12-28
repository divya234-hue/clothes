/**
 * Ginti ke box mein scanner machine aur insaan ka farak: machine ek ke baad ek key bahut tez bhejti hai.
 * Har key par bulaiye. code: poora barcode scan hua. draft: box mein scan se pehle jo likha tha, wahi wapas rakhiye. null: insaan likh raha hai.
 */
export function burst() {
  let buf = '', first = 0, last = 0, before: string | null = null
  return (key: string, at: number, draft: string | null): { draft: string | null; code?: string } | null => {
    if (at - last > 100) buf = ''
    if (key === 'Enter') {
      const code = buf; buf = ''
      // 4 ank tak ginti bhi ho sakti hai, isliye wahan machine jaisi raftaar chahiye.
      return code.length > 4 || (code.length === 4 && last - first < 100) ? { draft: before, code } : null
    }
    if (key.length !== 1) return null
    if (!buf) { before = draft; first = at }
    buf += key; last = at
    return buf.length > 4 ? { draft: before } : null
  }
}
