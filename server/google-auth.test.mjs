import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'
import { AuthRetryableFetchError } from '@supabase/supabase-js'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'
import { createServer } from 'vite'
const source = stripTypeScriptTypes(await readFile(new URL('../src/lib/google-auth.ts', import.meta.url), 'utf8'))
const { googleSignInOptions } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`)
test('Google OAuth redirects to app settings on the current origin', () => {
  for (const origin of ['http://localhost:5173', 'http://127.0.0.1:4100', 'https://vocab.example.com']) {
    const config = googleSignInOptions(origin)
    assert.equal(config.provider, 'google')
    assert.equal(config.options.redirectTo, origin + '/folders')
    assert.equal(config.options.queryParams.prompt, 'select_account')
    assert.equal(config.options.queryParams.include_granted_scopes, 'true')
  }
})
test('Google OAuth rejects non-web origins', () => {
  assert.throws(() => googleSignInOptions('file:///tmp/app'))
  assert.throws(() => googleSignInOptions('invalid'))
})

test('auth restores a browser session and distinguishes a failed refresh from logout', async (t) => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://vocab.example.com' })
  const globals = { window: dom.window, document: dom.window.document, localStorage: dom.window.localStorage, IS_REACT_ACT_ENVIRONMENT: true }
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : Reflect.deleteProperty(globalThis, key))
  }
  const server = await createServer({ server: { middlewareMode: true, ws: false, watch: null } })
  t.after(async () => { await server.close(); dom.window.close() })
  server.config.env.VITE_SUPABASE_URL = 'https://auth-test.supabase.co'
  server.config.env.VITE_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test'

  const storageKey = 'sb-auth-test-auth-token'
  localStorage.setItem(storageKey, JSON.stringify({
    access_token: 'test-access-token',
    refresh_token: 'test-refresh-token',
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: 'test-user' },
  }))
  const { supabase } = await server.ssrLoadModule('/src/lib/supabase.ts')
  t.after(() => supabase.auth.dispose())
  const { default: AuthProvider, useAuth } = await server.ssrLoadModule('/src/lib/AuthProvider.tsx')
  const { createRoot } = await import('react-dom/client')
  const container = document.getElementById('root')
  function SessionStatus() {
    const { loading, restoreError, session } = useAuth()
    return loading ? 'loading' : restoreError ? 'retry' : session?.user.id ?? 'signed out'
  }
  async function checkSession(expected) {
    const root = createRoot(container)
    try {
      await act(async () => root.render(React.createElement(AuthProvider, null, React.createElement(SessionStatus))))
      assert.equal(container.textContent, expected)
    } finally {
      await act(async () => root.unmount())
    }
  }

  await checkSession('test-user')
  await checkSession('test-user')
  localStorage.removeItem(storageKey)
  await checkSession('signed out')

  t.mock.method(supabase.auth, 'getSession', async () => ({
    data: { session: null }, error: new AuthRetryableFetchError('Temporary connection failure', 503),
  }))
  await checkSession('retry')
})
