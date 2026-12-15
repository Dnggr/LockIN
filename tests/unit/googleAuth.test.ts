// @vitest-environment node
import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'

const openExternal = vi.fn<(url: string) => Promise<void>>()
vi.mock('electron', () => ({ shell: { openExternal: (url: string) => openExternal(url) } }))

const { buildAuthUrl, createPkcePair, googleSignIn, parseCallback } = await import('../../electron/googleAuth')

function base64url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

describe('createPkcePair', () => {
  it('makes a 64-char base64url verifier and its S256 challenge', () => {
    const { verifier, challenge } = createPkcePair()
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{64}$/)
    expect(challenge).toBe(base64url(createHash('sha256').update(verifier).digest()))
  })

  it('makes a new verifier every time', () => {
    expect(createPkcePair().verifier).not.toBe(createPkcePair().verifier)
  })
})

describe('buildAuthUrl', () => {
  it('asks Google for a PKCE code with the loopback redirect and state', () => {
    const url = buildAuthUrl({
      clientId: 'cid.apps.googleusercontent.com',
      redirectUri: 'http://127.0.0.1:5000',
      challenge: 'chal',
      state: 's1',
    })
    expect(url.startsWith('https://accounts.google.com/o/oauth2/v2/auth?')).toBe(true)
    expect(url).toContain('response_type=code')
    expect(url).toContain('code_challenge_method=S256')
    expect(url).toContain('code_challenge=chal')
    expect(url).toMatch(/scope=openid(%20|\+)email(%20|\+)profile/)
    expect(url).toContain('client_id=cid.apps.googleusercontent.com')
    expect(url).toContain(`redirect_uri=${encodeURIComponent('http://127.0.0.1:5000')}`)
    expect(url).toContain('state=s1')
  })
})

describe('parseCallback', () => {
  it('returns the code when the state matches', () => {
    expect(parseCallback('http://127.0.0.1:5000/?code=abc&state=s1', 's1')).toEqual({ code: 'abc' })
  })

  it('rejects a wrong state', () => {
    expect(parseCallback('http://127.0.0.1:5000/?code=abc&state=evil', 's1')).toEqual({
      error: 'state_mismatch',
    })
  })

  it('passes on the error Google sends', () => {
    expect(parseCallback('http://127.0.0.1:5000/?error=access_denied&state=s1', 's1')).toEqual({
      error: 'access_denied',
    })
  })

  it('reports a missing code', () => {
    expect(parseCallback('http://127.0.0.1:5000/?state=s1', 's1')).toEqual({ error: 'missing_code' })
  })
})

describe('googleSignIn (loopback flow)', () => {
  afterEach(() => {
    openExternal.mockReset()
    vi.unstubAllGlobals()
  })

  /** Opens the "browser": waits for openExternal, then hits the redirect like Google would. */
  async function browserRedirect(query: (authUrl: URL) => string): Promise<{ authUrl: URL; page: string }> {
    await vi.waitFor(() => expect(openExternal).toHaveBeenCalled())
    const authUrl = new URL(openExternal.mock.calls[0][0])
    const redirectUri = authUrl.searchParams.get('redirect_uri')!
    const res = await realFetch(`${redirectUri}/?${query(authUrl)}`)
    return { authUrl, page: await res.text() }
  }

  const realFetch = globalThis.fetch

  it('exchanges the code with the PKCE verifier and returns the id token', async () => {
    openExternal.mockResolvedValue(undefined)
    const tokenCalls: { url: string; body: URLSearchParams }[] = []
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      if (!url.startsWith('https://oauth2.googleapis.com/token')) return realFetch(input, init)
      tokenCalls.push({ url, body: new URLSearchParams(String(init?.body)) })
      return new Response(JSON.stringify({ id_token: 'the-id-token' }), { status: 200 })
    })

    const result = googleSignIn('cid', 'csecret')
    const { authUrl, page } = await browserRedirect(
      (u) => `code=the-code&state=${u.searchParams.get('state')}`,
    )

    await expect(result).resolves.toEqual({ idToken: 'the-id-token' })
    expect(page).toContain('You can close this tab and go back to LockIN.')
    expect(authUrl.searchParams.get('redirect_uri')).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
    expect(tokenCalls).toHaveLength(1)
    const body = tokenCalls[0].body
    expect(body.get('grant_type')).toBe('authorization_code')
    expect(body.get('code')).toBe('the-code')
    expect(body.get('client_id')).toBe('cid')
    expect(body.get('client_secret')).toBe('csecret')
    expect(body.get('redirect_uri')).toBe(authUrl.searchParams.get('redirect_uri'))
    const verifier = body.get('code_verifier')!
    expect(base64url(createHash('sha256').update(verifier).digest())).toBe(
      authUrl.searchParams.get('code_challenge'),
    )
  })

  it('rejects with a readable message when the user denies access', async () => {
    openExternal.mockResolvedValue(undefined)
    const result = googleSignIn('cid', 'csecret')
    const settled = result.catch((e: Error) => e)
    await browserRedirect((u) => `error=access_denied&state=${u.searchParams.get('state')}`)
    const err = await settled
    expect(err).toBeInstanceOf(Error)
    expect((err as Error).message).toMatch(/access_denied/)
  })

  it('rejects with the token error from Google', async () => {
    openExternal.mockResolvedValue(undefined)
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      if (!String(input).startsWith('https://oauth2.googleapis.com/token')) return realFetch(input, init)
      return new Response(JSON.stringify({ error: 'invalid_grant', error_description: 'Bad Request' }), {
        status: 400,
      })
    })
    const settled = googleSignIn('cid', 'csecret').catch((e: Error) => e)
    await browserRedirect((u) => `code=c&state=${u.searchParams.get('state')}`)
    expect(((await settled) as Error).message).toMatch(/invalid_grant/)
  })

  it('rejects and closes the server when the browser cannot be opened', async () => {
    openExternal.mockRejectedValue(new Error('no browser'))
    await expect(googleSignIn('cid', 'csecret')).rejects.toThrow(/no browser/)
  })
})
