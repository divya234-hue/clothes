export type Profile = { id: string; name: string; email: string; role: 'malik' | 'staff'; active: boolean }
export type Shop = { name: string; address: string; phone: string; footer: string; low_stock: number; paper: 58 | 80 }
export type Variant = { id: number; size: string; colour: string; barcode: string; price: number; qty: number; cost: number | null }
export type Product = { id: number; name: string; category: string; variants: Variant[] }
export type Pay = 'CASH' | 'UPI'
export type BillRow = { id: number; created_at: string; customer: string; phone: string; total: number; pay: Pay; staff_name: string; pieces: number; returned: number }
export type BillItem = { id: number; variant_id: number; product_id: number; name: string; size: string; colour: string; qty: number; price: number; returned: number }
export type Bill = { id: number; created_at: string; customer: string; phone: string; subtotal: number; discount: number; total: number; credit: number; pay: Pay; staff_name: string
  returned_value: number; from_bill: number | null; items: BillItem[]; returns: { id: number; created_at: string; value: number; refund: number; new_bill_id: number | null; pay: Pay }[] }
export type Report = { bills: number; sales: number; returns: number; discount: number; cash: number; upi: number; pieces: number; profit: number; no_cost: number; kharcha: number; net_profit: number
  days: { d: string; net: number; profit: number }[]; top: { name: string; n: number; net: number }[] }
export type CashEntry = { id: number; kind: 'kharcha' | 'nikala' | 'dala'; category: string; note: string; amount: number; pay: Pay; staff_name: string; created_at: string; cancelled: boolean }
/** Staff ko sirf saved milta hai, baaki sirf malik ko. */
export type CloseResult = { saved: true; opening?: number; expected?: number; counted?: number; diff?: number }
export type DayClose = { id: number; opening: number; expected: number; counted: number; diff: number; note: string; staff_name: string; closed_at: string }
