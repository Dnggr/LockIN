import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { shell } from 'electron'

const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token'
const TIMEOUT_MS = 5 * 60 * 1000
const EXCHANGE_TIMEOUT_MS = 30_000
const DONE_PAGE = 'You can close this tab and go back to LockIN.'

function base64url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** PKCE (RFC 7636): 48 random bytes give exactly 64 base64url chars. */
export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = base64url(randomBytes(48))
  const challenge = base64url(createHash('sha256').update(verifier).digest())
  return { verifier, challenge }
}

export function buildAuthUrl(p: {
  clientId: string
  redirectUri: string
  challenge: string
  state: string
}): string {
  const params = new URLSearchParams({
    client_id: p.clientId,
    redirect_uri: p.redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    code_challenge: p.challenge,
    code_challenge_method: 'S256',
    state: p.state,
    prompt: 'select_account',
  })
  return `${AUTH_ENDPOINT}?${params.toString()}`
}

export function parseCallback(url: string, expectedState: string): { code: string } | { error: string } {
  const params = new URL(url, 'http://127.0.0.1').searchParams
  if (params.get('state') !== expectedState) return { error: 'state_mismatch' }
  const error = params.get('error')
  if (error) return { error }
  const code = params.get('code')
  return code ? { code } : { error: 'missing_code' }
}

async function exchangeCode(p: {
  clientId: string
  clientSecret: string
  code: string
  verifier: string
  redirectUri: string
}): Promise<{ idToken: string }> {
  let res: Response
  try {
    res = await fetch(TOKEN_ENDPOINT, {
      method: 'POST',
      signal: AbortSignal.timeout(EXCHANGE_TIMEOUT_MS),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: p.clientId,
        client_secret: p.clientSecret,
        code: p.code,
        code_verifier: p.verifier,
        redirect_uri: p.redirectUri,
        grant_type: 'authorization_code',
      }).toString(),
    })
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')
    throw new Error(
      timedOut
        ? 'Google sign-in timed out while contacting Google. Check your connection and try again.'
        : `Google sign-in could not reach Google: ${errorMessage(err)}`,
    )
  }
  const json = (await res.json().catch(() => ({}))) as {
    id_token?: string
    error?: string
    error_description?: string
  }
  if (!res.ok || !json.id_token) {
    const reason = json.error
      ? `${json.error}${json.error_description ? ` (${json.error_description})` : ''}`
      : `HTTP ${res.status}`
    throw new Error(`Google sign-in failed: ${reason}`)
  }
  return { idToken: json.id_token }
}

/**
 * Desktop Google login with a loopback redirect: a one-shot server on 127.0.0.1:<random port>
 * receives the code, which is exchanged with PKCE. The server is closed on every path.
 */
export function googleSignIn(clientId: string, clientSecret: string): Promise<{ idToken: string }> {
  // A second click while the browser flow is open joins the first one.
  if (inFlight) return inFlight
  const p = runSignIn(clientId, clientSecret)
  inFlight = p
  const clear = (): void => {
    if (inFlight === p) inFlight = null
  }
  p.then(clear, clear)
  return p
}

let inFlight: Promise<{ idToken: string }> | null = null

function runSignIn(clientId: string, clientSecret: string): Promise<{ idToken: string }> {
  const { verifier, challenge } = createPkcePair()
  const state = base64url(randomBytes(16))

  return new Promise((resolve, reject) => {
    let settled = false
    let redirectUri = ''
    const server = createServer((req, res) => {
      const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1')
      // Browsers also ask for /favicon.ico; only the root path is the redirect.
      if (reqUrl.pathname !== '/' || settled) {
        res.writeHead(404).end()
        return
      }
      // Anything without our state (stray local requests) is ignored; the flow keeps waiting.
      if (reqUrl.searchParams.get('state') !== state) {
        res.writeHead(404).end()
        return
      }
      const result = parseCallback(reqUrl.href, state)
      if ('error' in result) {
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(`<!doctype html><p>Sign-in did not finish (${escapeHtml(result.error)}). Go back to LockIN and try again.</p>`)
        finish(new Error(`Google sign-in failed: ${result.error}`))
        return
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(`<!doctype html><p>${DONE_PAGE}</p>`)
      settled = true
      clearTimeout(timer)
      server.close()
      exchangeCode({ clientId, clientSecret, code: result.code, verifier, redirectUri }).then(resolve, reject)
    })

    const timer = setTimeout(
      () => finish(new Error('Google sign-in timed out after 5 minutes. Try again.')),
      TIMEOUT_MS,
    )

    function finish(err: Error): void {
      if (settled) return
      settled = true
      clearTimeout(timer)
      server.close()
      reject(err)
    }

    server.on('error', (err) => finish(err))
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo
      redirectUri = `http://127.0.0.1:${port}`
      shell
        .openExternal(buildAuthUrl({ clientId, redirectUri, challenge, state }))
        .catch((err: unknown) =>
          finish(new Error(`Could not open the browser for Google sign-in: ${errorMessage(err)}`)),
        )
    })
  })
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
}
