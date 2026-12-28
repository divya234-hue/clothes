# Dukan app: design (approved 2026-12-27)

**Why:** a real readymade clothing shop needs to know what is in stock and bill from the same app, at zero monthly cost.

**Users:** owner (malik) and staff, on several phones and computers at once. Internet is always available.

## Goals
- Stock per design + size + colour, with a low-stock alert.
- Barcodes: use the garment's own, or generate and print one.
- Billing by phone camera or USB scanner; discount; Cash or UPI. Stock falls in the same transaction as the bill.
- Thermal print (58/80 mm) and a WhatsApp bill link.
- Returns and size exchange against the original bill; stock corrected automatically.
- Owner only: purchase price, profit, reports. Enforced in the database, not only hidden on screen.
- Excel backup button; daily keep-alive ping.

## Non-goals
GST bills, udhaar ledger, offline mode, selling by metre.

## Approaches
1. **Supabase + Cloudflare Pages (picked):** Postgres transactions make bill + stock atomic; costs sit in an owner-only table. Trade-off: no automatic backup, may pause when idle.
2. Firebase: no idle pause, but hiding cost and atomic billing are more work.
3. Vercel hosting: Hobby plan is non-commercial only.

## Rules
- All writes to stock, bills and returns go through database functions; clients cannot write those tables directly.
- Prices and discount are checked by the database. Stock can never go below zero.
- Bills are never deleted; a wrong bill is corrected through a return.
- New sign-ups have no access until the owner activates them. The first account becomes owner.

## Stack
React + TypeScript + Vite, Supabase, no UI framework. Hindi in Roman script on screen.
