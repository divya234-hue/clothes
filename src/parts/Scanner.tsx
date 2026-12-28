import { useEffect, useRef, useState } from 'react'
import { Modal } from './ui'
/** Phone camera se scan. keep: har scan ke baad khula rahe (bill banate waqt). */
export function Scanner({ onCode, onClose, keep }: { onCode(c: string): string | void; onClose(): void; keep?: boolean }) {
  const vid = useRef<HTMLVideoElement>(null), cb = useRef({ onCode, onClose }); cb.current = { onCode, onClose }
  const [err, setErr] = useState(''), [last, setLast] = useState('')
  useEffect(() => {
    let dead = false, stop = () => {}, prev = '', at = 0
    void (async () => {
      try {
        const [{ BrowserMultiFormatOneDReader }, { DecodeHintType, BarcodeFormat: F }] = await Promise.all([import('@zxing/browser'), import('@zxing/library')])
        if (dead) return
        const r = new BrowserMultiFormatOneDReader(new Map<number, unknown>([[DecodeHintType.POSSIBLE_FORMATS, [F.CODE_128, F.EAN_13, F.EAN_8, F.UPC_A, F.CODE_39]]]) as never, { delayBetweenScanAttempts: 80 })
        const c = await r.decodeFromConstraints({ video: { facingMode: 'environment', width: { ideal: 1280 } } }, vid.current!, res => {
          if (!res || dead) return
          const t = res.getText(), now = Date.now()
          // Kapda camera ke saamne ruka rahe to baar-baar na jude.
          if (t === prev && now - at < 1500) { at = now; return }
          prev = t; at = now; navigator.vibrate?.(60)
          setLast(cb.current.onCode(t) || t)
          if (!keep) { dead = true; cb.current.onClose() }
        })
        stop = () => c.stop(); if (dead) stop()
      } catch (e) { setErr((e as Error).name === 'NotAllowedError' ? 'Camera ki permission band hai. Browser ki site settings mein camera chalu kijiye.' : 'Camera nahi khula. Barcode number likhkar bhi jod sakte hain.') }
    })()
    return () => { dead = true; stop() }
  }, [keep])
  return <Modal title="Barcode scan" onClose={onClose}>
    {err ? <p className="note bad">{err}</p> : <div className="cam"><video ref={vid} muted playsInline /><i /></div>}
    <p className="scanlast" aria-live="polite">{last || 'Barcode ko beech ki line par rakhiye.'}</p>
    <button className="main" onClick={onClose}>Ho gaya</button>
  </Modal>
}
