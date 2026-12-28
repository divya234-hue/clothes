import { useEffect, useRef, useState, type ReactNode } from 'react'
import { burst } from '../lib/burst'
const P: Record<string, string> = {
  bill: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6', stock: 'M9 4 4 7l2 4 2-1v10h8V10l2 1 2-4-5-3c-1 2-2 2.500-3 2.500S10 6 9 4z', old: 'M12 7v5l3 2M4 12a8 8 0 1 0 2.500-5.800M4 4v4h4',
  maal: 'M4 11v9h16v-9M12 3v12M8 11l4 4 4-4', band: 'M3 13h18v7H3zM10 16.500h4M6 13V4h12v9M9 8.500h6', hisaab: 'M5 20V11M12 20V4M19 20v-6', set: 'M4 7h9m4 0h3M4 17h3m4 0h9M15 5v4M9 15v4', scan: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M8 9v6M11 9v6M14 9v6M16.500 9v6', x: 'M6 6l12 12M18 6 6 18',
}
export const Icon = ({ n }: { n: string }) => <svg className="ic" viewBox="0 0 24 24" aria-hidden="true"><path d={P[n]} /></svg>

export function Modal({ title, onClose, children, wide }: { title: string; onClose(): void; children: ReactNode; wide?: boolean }) {
  const r = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = r.current!; if (!d.open) d.showModal(); return () => d.close() }, [])
  return <dialog ref={r} className={wide ? 'wide' : ''} aria-label={title} onCancel={e => { if (e.target === r.current) { e.preventDefault(); onClose() } }}>
    <header><h2>{title}</h2><button className="icon" aria-label="Band karein" onClick={onClose}><Icon n="x" /></button></header>
    <div className="mbody">{children}</div>
  </dialog>
}
export const Field = ({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) => <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
export function PayPick({ v, set }: { v: string; set(p: 'CASH' | 'UPI'): void }) {
  return <div className="seg" role="group" aria-label="Payment">{(['CASH', 'UPI'] as const).map(p => <button type="button" key={p} aria-pressed={v === p} onClick={() => set(p)}>{p === 'CASH' ? 'Cash' : 'UPI'}</button>)}</div>
}
/** Ginti likhne ka box. Enter ya bahar tap par save; khaali ya galat likha to kuch nahi badalta. Scanner chale to likha hua save, phir scan alag se onScan ko. */
export function Ginti({ n, label, hint, save, onScan }: { n?: number; label: string; hint?: string; save(n: number): void; onScan(code: string): void }) {
  const [t, setT] = useState<string | null>(null), now = useRef(t), [key] = useState(burst)
  const put = (x: string | null) => { now.current = x; setT(x) }
  return <input className="ginti" inputMode="numeric" autoComplete="off" enterKeyHint="done" aria-label={label} placeholder={hint} value={t ?? n ?? ''}
    onFocus={e => e.target.select()} onChange={e => { if (e.target.value.length <= 4) put(e.target.value) }}
    onBlur={() => { const x = now.current?.trim() ?? ''; put(null); if (/^\d{1,4}$/.test(x)) save(Number(x)) }}
    onKeyDown={e => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
      const r = key(e.key, e.timeStamp, now.current)
      if (r) { e.preventDefault(); put(r.draft) }
      if (e.key === 'Escape') put(null)
      if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.currentTarget.blur() }
      if (r?.code) onScan(r.code)
    }} />
}
/** write: + aur - ke beech ki ginti par seedha likh bhi sakein. */
export function Qty({ n, set, max, min = 1, write }: { n: number; set(n: number): void; max: number; min?: number; write?: { label: string; save(n: number): void; onScan(code: string): void } }) {
  return <div className="qty"><button type="button" aria-label="Ek kam" disabled={n <= min} onClick={() => set(n - 1)}>−</button>{write ? <Ginti n={n} {...write} /> : <b>{n}</b>}<button type="button" aria-label="Ek zyada" disabled={n >= max} onClick={() => set(n + 1)}>+</button></div>
}
