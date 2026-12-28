import { afterEach, beforeEach, expect, test, vi } from 'vitest'

// Nakli browser aur nakli Supabase: asli supabase-js ke saath, bas server ki jagah ye jawab.
const uidA = '11111111-1111-4111-8111-111111111111', uidB = '22222222-2222-4222-8222-222222222222'
const b64 = (x: unknown) => Buffer.from(JSON.stringify(x)).toString('base64url')
const jwt = (sub: string) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, exp: Math.round(Date.now() / 1000) + 3600, role: 'authenticated' })}.c2ln`
const link = (sub: string, type = 'recovery') => `#access_token=${jwt(sub)}&expires_in=3600&expires_at=${Math.round(Date.now() / 1000) + 3600}&refresh_token=REFRESH-RAAZ&token_type=bearer&type=${type}`
const EXPIRED = '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'
let mem: Map<string, string>, url: URL, urls: string[], calls: { path: string; q: string; body: any }[], answer: (path: string, method: string, body: any, sub: string) => [number, unknown] | null, logs: string[]
const store = () => ({ get length() { return mem.size }, key: (i: number) => [...mem.keys()][i] ?? null, getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, String(v)), removeItem: (k: string) => void mem.delete(k) })
type Seen = [string | null, string | undefined]
/** Naya module = page khulna ya refresh. */
async function open(hash = '') {
  vi.resetModules()
  url = new URL('http://dukan.test/' + hash); urls = []
  const loc = { get href() { return url.href }, get hash() { return url.hash }, set hash(h: string) { if (h.replace('#', '') !== url.hash.replace('#', '')) { urls.push(url.href); url.hash = h } }, get pathname() { return url.pathname }, get origin() { return url.origin }, reload() {} }
  const history = { state: null, replaceState: (_s: unknown, _t: string, u: string) => { url = new URL(u, url) } }
  vi.stubGlobal('location', loc); vi.stubGlobal('history', history)
  vi.stubGlobal('window', { location: loc, history, localStorage, addEventListener() {}, removeEventListener() {} })
  vi.stubGlobal('document', { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} })
  const b = await import('../src/lib/backend'); await b.boot()
  const seen: Seen[] = []; b.api.onUser((id, l) => seen.push([id, l]))
  await vi.waitFor(() => { if (!seen.length) throw Error('abhi nahi') }); await new Promise(r => setTimeout(r, 20))
  return { api: b.api, seen, now: () => seen.at(-1)! }
}
const err = (p: Promise<unknown>) => p.then(() => { throw Error('fail hona tha') }, e => e as Error & { known: boolean })
beforeEach(() => {
  mem = new Map(); calls = []; answer = () => null; logs = []
  vi.stubGlobal('localStorage', store()); vi.stubEnv('VITE_SUPABASE_URL', 'http://localhost:1'); vi.stubEnv('VITE_SUPABASE_KEY', 'x')
  for (const k of ['error', 'warn', 'log'] as const) vi.spyOn(console, k).mockImplementation((...a) => { logs.push(a.map(x => x instanceof Error ? x.message : JSON.stringify(x)).join(' ')) })
  vi.stubGlobal('fetch', async (u: string | URL, o: { method?: string; body?: string; headers?: HeadersInit } = {}) => {
    const x = new URL(String(u)), body = o.body ? JSON.parse(o.body) : null, path = x.pathname.replace('/auth/v1', '')
    let sub = uidA; try { sub = JSON.parse(Buffer.from(new Headers(o.headers).get('authorization')!.split('.')[1], 'base64url').toString()).sub } catch { /* bina login */ }
    calls.push({ path, q: x.search, body })
    const user = { id: sub, aud: 'authenticated', email: 'a@x.in' }
    const r = answer(path, o.method ?? 'GET', body, sub) ?? (path === '/token' ? [200, { access_token: jwt(uidA), refresh_token: 'r', token_type: 'bearer', expires_in: 3600, user: { ...user, id: uidA } }] : path === '/logout' ? [204, null] : [200, path === '/user' ? user : {}])
    if (r[0] === 0) throw new TypeError('Failed to fetch')
    return new Response(r[1] === null ? null : JSON.stringify(r[1]), { status: r[0], headers: { 'content-type': 'application/json', 'x-supabase-api-version': '2024-01-01' } })
  })
})
afterEach(() => { // kisi bhi test mein raaz console ya apni key mein na aaye
  expect(logs.join('\n')).not.toMatch(/RAAZ|c2ln|naya-pass|access_token/)
  for (const [k, v] of mem) if (!k.startsWith('sb-')) expect(k + v).not.toMatch(/RAAZ|c2ln|naya-pass|token/)
})

test('asking for a link: right address, and never says whether the account exists', async () => {
  const a = await open(); await a.api.resetLink(' a@x.in ')
  expect(calls.at(-1)).toMatchObject({ path: '/recover', body: { email: 'a@x.in' } }); expect(new URLSearchParams(calls.at(-1)!.q).get('redirect_to')).toBe('http://dukan.test/')
  // Supabase ye sirf un email par kehta hai jinka account hai, isliye ye bhi "bhej diya" hi dikhe.
  answer = p => p === '/recover' ? [429, { code: 'over_email_send_rate_limit', message: 'For security purposes, you can only request this after 21 seconds.' }] : null
  await expect(a.api.resetLink('a@x.in')).resolves.toBeUndefined()
})
test('asking for a link: too many, service down and no internet each say so', async () => {
  const a = await open(), say = async (s: number, x: unknown) => { answer = () => [s, x]; return (await err(a.api.resetLink('a@x.in'))).message }
  expect(await say(429, { code: 'over_email_send_rate_limit', message: 'email rate limit exceeded' })).toMatch(/Bahut zyada koshish/)
  expect(await say(429, { code: 'over_request_rate_limit', message: 'x' })).toMatch(/Bahut zyada koshish/)
  for (const [s, code] of [[500, 'unexpected_failure'], [503, 'x'], [400, 'email_address_not_authorized'], [422, 'email_provider_disabled']] as const) expect(await say(s, { code, message: 'Error sending recovery email' })).toMatch(/Email bhejne wali service/)
  expect(await say(0, null)).toMatch(/Internet/)
  expect(await say(400, { code: 'kuch_aur', message: 'secret text' })).not.toMatch(/secret text/)
})
test('a good link opens only the new password screen, and the token is gone from URL and history', async () => {
  const a = await open(link(uidB))
  expect(a.seen.every(x => x[0] === uidB && x[1] === 'naya')).toBe(true)
  expect(url.href).toMatch(/^http:\/\/dukan\.test\/#?$/); expect(urls.join()).not.toMatch(/token/)
})
test('refresh keeps the new password screen; then save signs out everywhere', async () => {
  await open(link(uidB)); const a = await open('#stock')
  expect(a.now()).toEqual([uidB, 'naya']); expect(url.hash).toBe('#stock')
  await a.api.newPassword('naya-pass1'); await new Promise(r => setTimeout(r, 20))
  expect(calls.find(c => c.path === '/user' && c.body)!.body).toMatchObject({ password: 'naya-pass1' })
  expect(calls.at(-1)).toMatchObject({ path: '/logout', q: '?scope=global' }); expect(a.now()).toEqual([null, undefined])
  await a.api.signIn('a@x.in', 'naya-pass1'); await new Promise(r => setTimeout(r, 20)); expect(a.now()).toEqual([uidA, undefined])
  expect((await open()).now()).toEqual([uidA, undefined])
})
test('link opened on a phone where someone else is logged in belongs to the link account', async () => {
  const a = await open(); await a.api.signIn('a@x.in', 'x'); await new Promise(r => setTimeout(r, 20)); expect(a.now()).toEqual([uidA, undefined])
  const b = await open(link(uidB)); expect(b.now()).toEqual([uidB, 'naya']); let who = ''
  answer = (p, m, _b, sub) => { if (p === '/user' && m === 'PUT') who = sub; return null }
  await b.api.newPassword('naya-pass1'); expect(who).toBe(uidB)
})
test('an old link says so, cleans the URL, and does not touch the login already on the phone', async () => {
  const a = await open(EXPIRED); expect(a.seen[0]).toEqual([null, 'purana']); expect(url.href).not.toMatch(/error/)
  await a.api.signIn('a@x.in', 'x'); const b = await open(EXPIRED); expect(b.seen[0]).toEqual([uidA, 'purana']); expect((await open()).now()).toEqual([uidA, undefined])
})
test('link that cannot be checked is not a login, and does not lock the other user', async () => {
  const a = await open(); await a.api.signIn('a@x.in', 'x')
  answer = p => p === '/user' ? [0, null] : null; const b = await open(link(uidB)); expect(b.seen[0]).toEqual([uidA, 'kharab'])
  answer = p => p === '/user' ? [403, { code: 'bad_jwt', message: 'x' }] : null; expect((await open(link(uidB))).seen[0]).toEqual([uidA, 'purana'])
  answer = () => null; expect((await open()).now()).toEqual([uidA, undefined])
})
test('a normal email-confirm link logs in as before', async () => { expect((await open(link(uidB, 'signup'))).now()).toEqual([uidB, undefined]) })
test('new password errors are in plain words and keep the screen', async () => {
  const a = await open(link(uidB)), put = (s: number, x: unknown) => { answer = (p, m) => p === '/user' && m === 'PUT' ? [s, x] : null }
  put(422, { code: 'same_password', message: 'New password should be different' }); expect((await err(a.api.newPassword('naya-pass1'))).message).toMatch(/purana wala/)
  put(422, { code: 'weak_password', message: 'x' }); expect((await err(a.api.newPassword('naya-pass1'))).message).toMatch(/kamzor|6 akshar/)
  expect(a.now()).toEqual([uidB, 'naya'])
  // Badal gaya par jawab nahi aaya: dobara wahi password bhejne par "same" matlab kaam ho chuka hai.
  put(0, null); expect((await err(a.api.newPassword('naya-pass2'))).message).toMatch(/Internet/)
  put(422, { code: 'same_password', message: 'x' }); await a.api.newPassword('naya-pass2'); await new Promise(r => setTimeout(r, 20)); expect(a.now()).toEqual([null, undefined])
})
test('session gone while typing: back to asking for a link, never into the app', async () => {
  const a = await open(link(uidB)); answer = (p, m) => p === '/user' && m === 'PUT' ? [403, { code: 'session_not_found', message: 'x' }] : null
  await err(a.api.newPassword('naya-pass1')); await new Promise(r => setTimeout(r, 20)); expect(a.seen.slice(-2)).toContainEqual([null, 'purana'])
})
test('password saved but logout unreachable: this phone is still logged out', async () => {
  const a = await open(link(uidB)); answer = p => p === '/logout' ? [0, null] : null
  await a.api.newPassword('naya-pass1'); await new Promise(r => setTimeout(r, 20)); expect(a.now()).toEqual([null, undefined]); expect((await open()).now()).toEqual([null, undefined])
})
