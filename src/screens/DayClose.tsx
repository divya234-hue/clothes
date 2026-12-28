import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/backend'
import { farak, ginti, NOTES, rakam, rs, when } from '../lib/bill'
import { useApp, useKept, useOnce } from '../lib/ctx'
import type { CashEntry, CloseResult, DayClose as Close, Pay } from '../lib/types'
import { Field, Modal, PayPick } from '../parts/ui'

const CATS = ['Chai-nashta', 'Kiraya', 'Bijli', 'Salary', 'Transport', 'Safai', 'Doosra']
const KINDS = { kharcha: 'Kharcha', nikala: 'Cash nikala', dala: 'Cash dala' }
const naam = (e: CashEntry) => e.kind === 'kharcha' ? e.category : KINDS[e.kind]
type EntryArgs = { p_uid: string; p_kind: CashEntry['kind']; p_category: string; p_note: string; p_amount: number; p_pay: Pay }
type CloseArgs = { p_uid: string; p_counted: number; p_opening: number | null; p_note: string }
type Load = () => Promise<void>

export function DayClose() {
  const { malik } = useApp()
  const [list, setList] = useState<CashEntry[] | null>(null), [closes, setCloses] = useState<Close[] | null>(null), [err, setErr] = useState('')
  const load = useCallback(async () => {
    try { const [e, c] = await Promise.all([api.rpc<CashEntry[]>('get_cash_entries'), malik ? api.rpc<Close[]>('get_closes') : null]); setList(e); setCloses(c); setErr('') }
    catch (e) { setErr((e as Error).message) }
  }, [malik])
  useEffect(() => { void load() }, [load])
  return <><h1>Din band</h1><p className="muted">Din bhar ka kharcha likhiye, raat ko galla ginkar din band kijiye.</p>
    {err && <div className="note bad"><p>{err}</p><button onClick={load}>List dobara laayein</button></div>}
    <div className="cols"><Entries list={list} load={load} /><Count first={malik && closes?.length === 0} ready={!malik || !!closes} load={load} />
      {malik && closes && closes.length > 0 && <section><h2>Pichhle din band</h2><ul className="lines closes">{closes.map(c => <li key={c.id} className={c.diff ? 'farak' : ''}><div><b>{when(c.closed_at)}</b><small>Hona chahiye {rs(c.expected)}, gina {rs(c.counted)}{c.staff_name && `, ${c.staff_name}`}</small>{c.note && <small>{c.note}</small>}</div><strong>{c.diff ? farak(c.diff) : 'Barabar'}</strong></li>)}</ul></section>}</div></>
}

function Entries({ list, load }: { list: CashEntry[] | null; load: Load }) {
  // Key mein login ki id hai, taaki malik ki ruki entry staff ko na dikhe.
  const { me, malik, say } = useApp(), once = useKept<EntryArgs>('dukan-kharcha-ruka:' + me.id, say), w = once.wait
  const [kindOf, setKind] = useState<CashEntry['kind']>(w?.p_kind ?? 'kharcha'), [amt, setAmt] = useState(w ? String(w.p_amount) : ''), [cat, setCat] = useState(w?.p_category ?? ''), [note, setNote] = useState(w?.p_note ?? ''), [pay, setPay] = useState<Pay>(w?.p_pay ?? 'CASH'), [del, setDel] = useState<CashEntry | null>(null)
  const kharcha = kindOf === 'kharcha', n = rakam(amt), ok = !!n && (!kharcha || !!cat)
  const save = async () => {
    const id = await once.run<number>('add_cash_entry', uid => ({ p_uid: uid, p_kind: kindOf, p_category: kharcha ? cat : '', p_note: note, p_amount: n!, p_pay: kharcha ? pay : 'CASH' }))
    if (id === undefined) return
    say(`${kharcha ? cat : KINDS[kindOf]}: ${rs(n!)} save ho gaya.`); setAmt(''); setCat(''); setNote(''); setPay('CASH'); void load()
  }
  return <section><h2>{malik ? 'Kharcha aur cash' : 'Kharcha'}</h2>
    <fieldset disabled={once.busy || once.stuck}>
      {malik && <div className="seg" role="group" aria-label="Kya likhna hai">{(Object.keys(KINDS) as CashEntry['kind'][]).map(k => <button key={k} aria-pressed={kindOf === k} onClick={() => setKind(k)}>{KINDS[k]}</button>)}</div>}
      {!kharcha && <p className="muted">{kindOf === 'nikala' ? 'Galle se cash nikala, jaise ghar ya bank ke liye.' : 'Galle mein cash dala, jaise chhutta.'} Munafe par asar nahi hota.</p>}
      <Field label="Rakam"><input id="k-amt" inputMode="decimal" autoComplete="off" placeholder="₹" value={amt} aria-invalid={!!amt && !n} onChange={e => setAmt(e.target.value)} />{amt && !n && <small className="bad">Rupaye mein sahi rakam likhiye.</small>}</Field>
      {kharcha && <div className="chips" role="group" aria-label="Kis cheez ka kharcha">{CATS.map(c => <button key={c} aria-pressed={cat === c} onClick={() => setCat(c)}>{c}</button>)}</div>}
      <Field label="Note (zaroori nahi)"><input id="k-note" maxLength={120} value={note} onChange={e => setNote(e.target.value)} /></Field>
      {kharcha && <PayPick v={pay} set={setPay} />}
    </fieldset>
    <button className="main" disabled={once.busy || (!once.stuck && !ok)} onClick={save}>{once.busy ? 'Ho raha hai…' : once.stuck ? 'Dobara koshish karein' : !n ? 'Rakam likhiye' : !ok ? 'Kis cheez ka kharcha, chuniye' : `${KINDS[kindOf]} ${rs(n)} save karein`}</button>
    <h3>Pichhle din band ke baad se</h3>
    {!list ? <p className="muted">Khul raha hai…</p> : !list.length ? <p className="muted">Abhi koi entry nahi hai.</p> :
      <ul className="lines">{list.map(e => <li key={e.id} className={e.cancelled ? 'off' : ''}><div><b>{naam(e)}</b><small>{when(e.created_at)}, {e.pay === 'CASH' ? 'Cash' : 'UPI'}{e.staff_name && `, ${e.staff_name}`}{e.cancelled && <em> cancel ho gayi</em>}</small>{e.note && <small>{e.note}</small>}</div><strong>{rs(e.amount)}</strong>{malik && !e.cancelled && <button aria-label={`${naam(e)} ${rs(e.amount)} cancel karein`} onClick={() => setDel(e)}>Cancel</button>}</li>)}</ul>}
    {del && <Cancel e={del} load={load} onClose={() => setDel(null)} />}</section>
}

function Cancel({ e, load, onClose }: { e: CashEntry; load: Load; onClose(): void }) {
  const { say } = useApp(), once = useOnce(say)
  const go = async () => {
    const ok = await once.run(async () => { await api.rpc('cancel_cash_entry', { p_id: e.id }); return true })
    if (ok) { say('Entry cancel ho gayi.'); onClose() }
    void load()
  }
  return <Modal title="Entry cancel karein?" onClose={onClose}><p>{naam(e)}, {rs(e.amount)}. Hisaab mein nahi judegi, par list mein cancel likhi dikhegi.</p>
    <div className="row"><button disabled={once.busy} onClick={onClose}>Rehne dein</button><button className="main" disabled={once.busy} onClick={go}>{once.busy ? 'Ho raha hai…' : once.stuck ? 'Dobara koshish karein' : 'Cancel karein'}</button></div></Modal>
}

function Count({ first, ready, load }: { first: boolean; ready: boolean; load: Load }) {
  const { me, say } = useApp(), once = useKept<CloseArgs>('dukan-dinband-ruka:' + me.id, say), w = once.wait
  const [notes, setNotes] = useState<Record<number, string>>({}), [other, setOther] = useState(''), [open, setOpen] = useState(w?.p_opening != null ? String(w.p_opening) : ''), [note, setNote] = useState(w?.p_note ?? ''), [ask, setAsk] = useState(false), [res, setRes] = useState<CloseResult | null>(null)
  const total = w ? w.p_counted : ginti(notes, other), likha = [other, ...Object.values(notes)].some(x => x.trim()), opening = first ? rakam(open) : null
  const ok = ready && likha && total !== null && (!first || opening !== null)
  const go = async () => {
    const r = await once.run<CloseResult>('close_day', uid => ({ p_uid: uid, p_counted: total!, p_opening: opening, p_note: note }))
    if (!r) return
    say('Ginti save ho gayi.'); setAsk(false); setRes(r); setNotes({}); setOther(''); setOpen(''); setNote(''); void load()
  }
  return <section><h2>Galle ki ginti</h2>
    <fieldset disabled={once.busy || once.stuck}>
      {first && <Field label="Aaj subah galle mein kitna cash tha" hint="Sirf pehli baar. Agli baar pichhli ginti se shuru hoga."><input id="g-open" inputMode="decimal" autoComplete="off" placeholder="₹" value={open} aria-invalid={!!open && opening === null} onChange={e => setOpen(e.target.value)} /></Field>}
      <ul className="notes">{NOTES.map(n => { const t = notes[n] ?? '', s = ginti({ [n]: t }, ''); return <li key={n}><b>₹{n} x</b><input id={'g-' + n} inputMode="numeric" autoComplete="off" aria-label={`₹${n} ke kitne note`} placeholder="0" value={t} aria-invalid={s === null} onChange={e => setNotes({ ...notes, [n]: e.target.value })} /><strong className={s === null ? 'bad' : ''}>{s === null ? 'Galat ginti' : rs(s)}</strong></li> })}</ul>
      <Field label="Sikke aur baaki cash (₹ mein total)"><input id="g-other" inputMode="decimal" autoComplete="off" placeholder="0" value={other} aria-invalid={ginti({}, other) === null} onChange={e => setOther(e.target.value)} /></Field>
      <Field label="Note (zaroori nahi)"><input id="g-note" maxLength={160} value={note} onChange={e => setNote(e.target.value)} /></Field>
    </fieldset>
    {once.stuck && <p className="note bad">Is ginti ka jawab nahi aaya. Dobara dabaiye, do baar save nahi hogi.</p>}
    <p className="verdict" role="status">{total === null ? 'Ginti theek se likhiye' : `Total ${rs(total)}`}</p>
    <button className="main" disabled={once.busy || (!once.stuck && !ok)} onClick={() => setAsk(true)}>{once.stuck ? 'Dobara koshish karein' : first && opening === null && likha ? 'Subah ka cash likhiye' : 'Din band karein'}</button>
    {ask && <Modal title="Din band karein?" onClose={() => setAsk(false)}><p>Galle mein {rs(total ?? 0)} gine hain. Band hone ke baad ye ginti badal nahi sakti.</p>
      <div className="row"><button disabled={once.busy} onClick={() => setAsk(false)}>Dobara ginein</button><button className="main" disabled={once.busy} onClick={go}>{once.busy ? 'Ho raha hai…' : once.stuck ? 'Dobara koshish karein' : 'Haan, band karein'}</button></div></Modal>}
    {res && <Modal title={res.diff === undefined ? 'Ginti save ho gayi.' : 'Din band ho gaya'} onClose={() => setRes(null)}>
      {res.diff !== undefined && <><p className={'verdict' + (res.diff ? ' bad' : '')}>{farak(res.diff)}</p><dl className="sum"><dt>Hona chahiye tha</dt><dd>{rs(res.expected!)}</dd><dt>Gina gaya</dt><dd>{rs(res.counted!)}</dd></dl></>}
      <button className="main" onClick={() => setRes(null)}>Theek hai</button></Modal>}</section>
}
