import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/backend'
import { rs, today, when } from '../lib/bill'
import { useApp } from '../lib/ctx'
import type { BillRow, Profile, Report as R, Shop } from '../lib/types'
import { Field, Icon } from '../parts/ui'

export function OldBills() {
  const { openBill, say } = useApp()
  const [q, setQ] = useState(''), [list, setList] = useState<BillRow[] | null>(null), [more, setMore] = useState(false)
  const load = useCallback((before: number | null) => api.rpc<BillRow[]>('get_bills', { p_search: q, p_before: before }), [q])
  useEffect(() => { let ok = true; const t = setTimeout(() => load(null).then(r => { if (ok) { setList(r); setMore(r.length === 50) } }, e => say(e.message, true)), 250); return () => { ok = false; clearTimeout(t) } }, [load])
  return <><h1>Purane bill</h1><p className="muted">Wapsi ya size badalne ke liye bill kholiye.</p>
    <div className="scanbar"><input id="billq" type="search" aria-label="Bill dhundhein" placeholder="Bill number, naam ya phone" value={q} onChange={e => setQ(e.target.value)} /></div>
    {!list ? <p>Khul raha hai…</p> : !list.length ? <div className="empty"><Icon n="bill" /><p>{q ? 'Aisa koi bill nahi mila.' : 'Abhi koi bill nahi bana.'}</p></div> :
      <ul className="lines bills">{list.map(b => <li key={b.id}><button onClick={() => openBill(b.id)}><b>#{b.id}</b><span>{b.customer || b.phone || 'Grahak'}<small>{when(b.created_at)}, {b.pieces} piece, {b.pay === 'CASH' ? 'Cash' : 'UPI'}{b.returned > 0 && <em> {b.returned} wapas</em>}</small></span><strong>{rs(b.total)}</strong></button></li>)}</ul>}
    {more && list && <button onClick={() => load(list[list.length - 1].id).then(r => { setList([...list, ...r]); setMore(r.length === 50) }, e => say(e.message, true))}>Aur purane</button>}</>
}

const shift = (d: string, n: number) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }
export function Report() {
  const { say } = useApp(), t = today()
  const [[a, z], set] = useState([t, t]), [r, setR] = useState<R | null>(null)
  const valid = !!a && !!z && a <= z && shift(a, 366) >= z
  useEffect(() => { if (!valid) return; let ok = true; api.rpc<R>('get_report', { p_from: a, p_to: z }).then(x => ok && setR(x), e => say(e.message, true)); return () => { ok = false } }, [a, z, valid])
  const pre: [string, string, string][] = [['Aaj', t, t], ['Kal', shift(t, -1), shift(t, -1)], ['7 din', shift(t, -6), t], ['Is mahine', t.slice(0, 8) + '01', t]]
  const top = r ? Math.max(1, ...r.days.map(d => d.net)) : 1
  const day = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
  return <><h1>Hisaab</h1><div className="chips">{pre.map(([n, x, y]) => <button key={n} aria-pressed={a === x && z === y} onClick={() => set([x, y])}>{n}</button>)}<input id="from" type="date" aria-label="Kis din se" max={t} value={a} onChange={e => set([e.target.value, z])} /><input id="to" type="date" aria-label="Kis din tak" max={t} value={z} onChange={e => set([a, e.target.value])} /></div>
    {!valid ? <p className="note bad">Pehli tareekh doosri se pehle ki ho, aur ek saal tak ki.</p> : !r ? <p>Khul raha hai…</p> : <>
      <div className="figs"><div className="lead"><small>Bikri, wapsi ghatakar</small><b>{rs(r.sales - r.returns)}</b><span>{r.bills} bill, {r.pieces} piece</span></div><div><small>Munafa</small><b>{rs(r.profit)}</b><span>{r.no_cost > 0 ? `${r.no_cost} piece ka kharid daam nahi pata, wo isme nahi hain` : 'Bikri mein se kharid daam ghatakar'}</span></div><div><small>Kharcha</small><b>{rs(r.kharcha)}</b><span>Cash aur UPI dono</span></div><div><small>Kharcha ke baad munafa</small><b>{rs(r.net_profit)}</b></div><div><small>Cash mein aaya</small><b>{rs(r.cash)}</b></div><div><small>UPI mein aaya</small><b>{rs(r.upi)}</b></div></div>
      <p className="muted">Discount diya {rs(r.discount)}, wapsi {rs(r.returns)}</p>
      <div className="cols">{r.days.length > 1 && <section><h2>Din ke hisaab se</h2><ul className="bars">{r.days.map(d => <li key={d.d}><span>{day(d.d)}</span><i><u style={{ width: `${Math.max(0, d.net) / top * 100}%` }} /></i><b>{rs(d.net)}</b></li>)}</ul></section>}
        <section><h2>Sabse zyada bika</h2>{r.top.length ? <ul className="lines">{r.top.map(x => <li key={x.name}><div><b>{x.name}</b><small>{x.n} piece</small></div><strong>{rs(x.net)}</strong></li>)}</ul> : <p className="muted">Is dauraan kuch nahi bika.</p>}</section></div></>}</>
}

export function Settings() {
  const { shop, me, malik, reload, say } = useApp()
  const [s, setS] = useState<Shop>(shop), [staff, setStaff] = useState<Profile[]>([]), [busy, setBusy] = useState(false)
  const team = () => api.rpc<Profile[]>('get_staff').then(setStaff, e => say(e.message, true))
  useEffect(() => { if (malik) void team() }, [])
  const act = async (f: () => Promise<unknown>, ok: string) => { setBusy(true); try { await f(); say(ok) } catch (e) { say((e as Error).message, true) } finally { setBusy(false) } }
  const T = (k: 'name' | 'address' | 'phone' | 'footer', l: string, n: number) => <Field label={l}><input id={'s-' + k} maxLength={n} value={s[k]} onChange={e => setS({ ...s, [k]: e.target.value })} /></Field>
  const backup = () => act(async () => {
    const [d, { default: write }] = await Promise.all([api.rpc<Record<string, Record<string, unknown>[]>>('get_backup'), import('write-excel-file/browser')])
    const cell = (k: string, v: unknown) => v == null ? null : k === 'samay' ? { value: when(String(v)) } : typeof v === 'number' ? { value: v, type: Number } : { value: String(v), type: String }
    await write(Object.entries(d).map(([sheet, rows]) => { const ks = rows.length ? Object.keys(rows[0]) : ['khaali']
      return { sheet, stickyRowsCount: 1, columns: ks.map(k => ({ width: /naam|samay|wajah/.test(k) ? 24 : 13 })), data: [ks.map(k => ({ value: k.replaceAll('_', ' '), fontWeight: 'bold' as const })), ...rows.map(r => ks.map(k => cell(k, r[k])))] } })).toFile(`dukan-backup-${today()}.xlsx`)
  }, 'Backup file download ho gayi.')
  return <><h1>Settings</h1><div className="cols">{malik && <>
    <section><h2>Dukan aur bill</h2>{T('name', 'Dukan ka naam', 60)}{T('address', 'Pata', 160)}{T('phone', 'Phone', 30)}{T('footer', 'Bill ke neeche ki line', 160)}
      <div className="two"><Field label="Bill printer ka kagaz"><select id="s-paper" value={s.paper} onChange={e => setS({ ...s, paper: Number(e.target.value) as 58 | 80 })}><option value={58}>58 mm</option><option value={80}>80 mm</option></select></Field><Field label="Kitne bachne par alert"><input id="s-low" type="number" min={0} max={999} value={s.low_stock} onChange={e => setS({ ...s, low_stock: Math.max(0, parseInt(e.target.value) || 0) })} /></Field></div>
      <button className="main" disabled={busy || !s.name.trim()} onClick={() => act(async () => { await api.rpc('save_shop', { p: s }); await reload() }, 'Settings save ho gayi.')}>Save karein</button></section>
    <section><h2>Staff</h2><p className="muted">Staff app khol kar "Naya account" banaye, phir yahan chalu kijiye.</p>
      <ul className="lines">{staff.map(p => <li key={p.id} className="wrap"><div><b>{p.name || p.email}</b><small>{p.email}{p.id === me.id && ', aap'}</small></div>{p.id !== me.id && <><select aria-label={`${p.name} ka role`} value={p.role} onChange={e => act(async () => { await api.rpc('set_staff', { p_id: p.id, p_role: e.target.value, p_active: p.active }); await team() }, 'Role badal gaya.')}><option value="staff">Staff</option><option value="malik">Malik</option></select>
        <button className={p.active ? '' : 'main'} disabled={busy} onClick={() => act(async () => { await api.rpc('set_staff', { p_id: p.id, p_role: p.role, p_active: !p.active }); await team() }, p.active ? 'Access band ho gaya.' : 'Access chalu ho gaya.')}>{p.active ? 'Band karein' : 'Chalu karein'}</button></>}</li>)}</ul></section>
    <section><h2>Backup</h2><p>Free database apna backup nahi rakhta. Hafte mein ek baar ye file nikalkar Google Drive ya pendrive mein rakhiye.</p><button disabled={busy} onClick={backup}>Excel backup nikalein</button></section></>}
    <section><h2>{me.name || me.email}</h2><p className="muted">{malik ? 'Malik' : 'Staff'}, {me.email}</p><button onClick={() => api.signOut()}>Logout</button></section></div></>
}
