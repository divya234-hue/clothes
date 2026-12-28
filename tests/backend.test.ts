import { beforeAll, expect, test, vi } from 'vitest'

let b: typeof import('../src/lib/backend')
const reply = (status: number, body: unknown) => vi.stubGlobal('fetch', async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }))
const fail = () => b.api.rpc('make_bill').then(() => { throw Error('fail hona tha') }, e => e)
beforeAll(async () => {
  vi.stubEnv('VITE_SUPABASE_URL', 'http://localhost:1'); vi.stubEnv('VITE_SUPABASE_KEY', 'x'); vi.spyOn(console, 'error').mockImplementation(() => {})
  b = await import('../src/lib/backend'); await b.boot()
})
test('database error code means rolled back: known, so the form opens again', async () => {
  for (const code of ['22P02', '23514', '57014', 'PGRST202']) { reply(400, { code, message: 'x' }); expect(await fail()).toMatchObject({ known: true }) }
  reply(400, { code: '23514', message: 'x' }); expect((await fail()).message).toMatch(/App mein gadbad/)
  reply(500, { code: '57014', message: 'x' }); expect((await fail()).message).toMatch(/jawab nahi/)
})
test('no code or a lost connection: nobody knows, so the form stays locked', async () => {
  for (const code of ['08006', 'PGRST003']) { reply(503, { code, message: 'x' }); expect(await fail()).toMatchObject({ known: false, message: expect.stringMatching(/jawab nahi/) }) }
  reply(502, '<html>bad gateway</html>'); expect(await fail()).toMatchObject({ known: false })
  vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch') }); expect(await fail()).toMatchObject({ known: false })
})
