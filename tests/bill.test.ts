import { expect, test } from 'vitest'
import { billText, farak, ginti, parseDiscount, returnMaths, subtotal, waNumber } from '../src/lib/bill'
test('discount', () => {
  expect(parseDiscount('', 500)).toBe(0); expect(parseDiscount('50', 500)).toBe(50); expect(parseDiscount('10%', 499)).toBe(50)
  expect(parseDiscount('501', 500)).toBeNull(); expect(parseDiscount('-5', 500)).toBeNull(); expect(parseDiscount('101%', 500)).toBeNull()
})
test('subtotal has no float drift', () => expect(subtotal([{ qty: 3, price: 0.1 }, { qty: 1, price: 0.2 }])).toBe(0.5))
test('whatsapp number', () => {
  expect(waNumber('98765 43210')).toBe('919876543210'); expect(waNumber('+91 9876543210')).toBe('919876543210')
  expect(waNumber('09876543210')).toBe('919876543210'); expect(waNumber('12345')).toBeNull()
})
test('swap at the same price costs nothing', () => {
  const b = { subtotal: 1000, total: 900, returned_value: 0, items: [{ price: 1000, returned: 0 }] }
  expect(returnMaths(b, [{ item_id: 1, price: 1000, qty: 1, to: { variant_id: 2, price: 1000 } }]).payable).toBe(0)
  expect(returnMaths(b, [{ item_id: 1, price: 1000, qty: 1, to: { variant_id: 2, price: 1200 } }]).payable).toBe(200)
  expect(returnMaths(b, [{ item_id: 1, price: 1000, qty: 1 }]).payable).toBe(-900)
})
test('bill text', () => {
  const t = billText({ name: 'Test', phone: '', footer: 'Thanks' }, { id: 7, created_at: '2026-12-27T07:00:00Z', subtotal: 1000, discount: 100, total: 900, credit: 0, pay: 'UPI', items: [{ name: 'Shirt', size: 'M', colour: 'Blue', qty: 2, price: 500 }] })
  expect(t).toContain('Shirt (M, Blue): 2 x ₹500 = ₹1,000'); expect(t).toContain('*Total: ₹900*')
})
test('note count adds up in paise, bad input is null', () => {
  expect(ginti({ 500: '2', 200: '', 50: ' 3 ' }, '12.35')).toBe(1162.35); expect(ginti({}, '')).toBe(0)
  expect(ginti({ 500: '1.5' }, '')).toBeNull(); expect(ginti({ 500: '-1' }, '')).toBeNull(); expect(ginti({}, '1.234')).toBeNull()
})
test('cash difference in words', () => {
  expect(farak(-50)).toBe('₹50 kam hai'); expect(farak(50)).toBe('₹50 zyada hai'); expect(farak(0)).toBe('Hisaab barabar hai')
})
