import { expect, test } from 'vitest'
import { burst } from '../src/lib/burst'

/** Har key ke beech `gap` ms; wahi lautata hai jo aakhri key par mila. */
const keys = (b: ReturnType<typeof burst>, text: string, gap: number, from: number, draft: string | null) => {
  let r: ReturnType<ReturnType<typeof burst>> = null
  ;[...text, 'Enter'].forEach((k, i) => { r = b(k, from + i * gap, draft) })
  return r
}
test('a scanner is caught and the box gets back what was written before it', () => {
  expect(keys(burst(), '8901234567890', 10, 0, '20')).toEqual({ code: '8901234567890', draft: '20' })
  expect(keys(burst(), 'KURTI-77', 60, 0, null)).toEqual({ code: 'KURTI-77', draft: null })
  expect(keys(burst(), '4567', 8, 0, null)).toEqual({ code: '4567', draft: null })
})
test('the fifth fast key already clears the box, even if the scanner sends no Enter', () => {
  const b = burst(); let r = null as ReturnType<typeof b>
  for (let i = 0; i < 5; i++) { if (i === 4) expect(r).toBeNull(); r = b('8', i * 10, i ? '8'.repeat(i) : '3') }
  expect(r).toEqual({ draft: '3' })
})
test('a person typing is never taken for a scanner', () => {
  expect(keys(burst(), '20', 40, 0, null)).toBeNull()
  expect(keys(burst(), '1500', 90, 0, null)).toBeNull()
  expect(keys(burst(), '12345', 160, 0, null)).toBeNull()
  const b = burst(); b('2', 0, null); b('0', 150, '2'); expect(keys(b, '890123456', 10, 900, '20')).toEqual({ code: '890123456', draft: '20' })
})
