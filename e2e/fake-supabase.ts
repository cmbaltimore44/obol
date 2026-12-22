/** Stand-in for Supabase in browser tests: real migration, minimal auth. Never used by the app itself. */
import { createServer } from 'node:http'
import { asUser, startPg } from '../tests/pg.ts'

const pg = await startPg()
const users = new Map<string, string>()
const TOKEN_LIFE = 3600
/** Emails whose refresh tokens no longer work. Per user, so tests can run in parallel. */
const revoked = new Set<string>()

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')
async function session(email: string) {
  if (!users.has(email)) {
    users.set(email, crypto.randomUUID())
    await pg.query('insert into auth.users values ($1)', [users.get(email)])
  }
  const id = users.get(email)!
  const exp = Math.floor(Date.now() / 1000) + TOKEN_LIFE
  return {
    access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: id, exp })}.${b64('sig')}`,
    refresh_token: email, token_type: 'bearer', expires_in: TOKEN_LIFE, expires_at: exp,
    user: { id, email, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
  }
}

createServer(async (req, res) => {
  const send = (status: number, body: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' })
    res.end(JSON.stringify(body))
  }
  if (req.method === 'OPTIONS') return send(200, {})
  let raw = ''
  for await (const c of req) raw += c
  const body = raw ? JSON.parse(raw) : {}
  const url = new URL(req.url!, 'http://x')
  try {
    if (url.pathname === '/health') return send(200, {})
    if (url.pathname === '/revoke') {
      revoked.add(body.email)
      return send(200, {})
    }
    if (url.pathname === '/rows') {
      const r = await pg.query(`select e.* from public.expenses e where user_id = $1 order by created_at`, [users.get(url.searchParams.get('email')!)])
      return send(200, r.rows)
    }
    if (url.pathname === '/auth/v1/token') {
      if (url.searchParams.get('grant_type') === 'refresh_token')
        return revoked.has(body.refresh_token) ? send(400, { code: 'refresh_token_not_found', message: 'Invalid Refresh Token' }) : send(200, await session(body.refresh_token))
      return body.password === 'correct-horse' ? send(200, await session(body.email)) : send(400, { code: 'invalid_credentials', message: 'Invalid login credentials' })
    }
    if (url.pathname.startsWith('/auth/v1/')) return send(200, {})
    const fn = url.pathname.replace('/rest/v1/rpc/', '')
    const { sub, exp } = JSON.parse(Buffer.from(req.headers.authorization!.split('.')[1], 'base64url').toString())
    if (exp * 1000 < Date.now()) return send(401, { code: 'PGRST303', message: 'JWT expired' })
    if (fn === 'ensure_defaults') return send(200, await asUser(pg, sub, 'select public.ensure_defaults()'))
    if (fn === 'push_changes') return send(200, (await asUser<{ r: unknown }>(pg, sub, 'select public.push_changes($1::jsonb) r', [JSON.stringify(body.changes)]))[0].r)
    if (fn === 'pull_changes') return send(200, (await asUser<{ r: unknown }>(pg, sub, 'select public.pull_changes($1,$2,$3,$4) r', [body.tbl, body.since, body.after_id, body.max_rows]))[0].r)
    send(404, { message: 'not found' })
  } catch (e) {
    send(400, { message: (e as Error).message })
  }
}).listen(54399)
