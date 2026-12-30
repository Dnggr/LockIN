import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FirebaseSetup } from '../../src/auth/FirebaseSetup'
import { appConfig, builtInConfig, cloudConfig, CONFIG_KEY, keepBuiltInConfig, ownConfig, parseFirebaseConfig } from '../../src/firebase/config'

const CONFIG = { apiKey: 'AIzaX', authDomain: 'my-app.firebaseapp.com', projectId: 'my-app', appId: '1:2:web:3' }
const SNIPPET = `// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: "AIzaX",
  authDomain: "my-app.firebaseapp.com",
  projectId: "my-app",
  storageBucket: "my-app.appspot.com",
  messagingSenderId: "2",
  appId: "1:2:web:3",
  measurementId: "G-1"
};`

beforeEach(() => { cleanup(); localStorage.clear() })

describe('parseFirebaseConfig', () => {
  it('reads the console snippet, JSON, one line, and .env lines', () => {
    expect(parseFirebaseConfig(SNIPPET)).toEqual(CONFIG)
    expect(parseFirebaseConfig(JSON.stringify(CONFIG))).toEqual(CONFIG)
    expect(parseFirebaseConfig(`{apiKey:'AIzaX',authDomain:'my-app.firebaseapp.com',projectId:'my-app',appId:'1:2:web:3'}`)).toEqual(CONFIG)
    expect(parseFirebaseConfig(
      'VITE_FIREBASE_API_KEY=AIzaX\nVITE_FIREBASE_AUTH_DOMAIN=my-app.firebaseapp.com\nVITE_FIREBASE_PROJECT_ID=my-app\nVITE_FIREBASE_APP_ID=1:2:web:3',
    )).toEqual(CONFIG)
  })

  it('refuses text with a value missing', () => {
    expect(parseFirebaseConfig(SNIPPET.replace(/ {2}projectId.*\n/, ''))).toBeNull()
    expect(parseFirebaseConfig('hello')).toBeNull()
  })
})

describe('which project', () => {
  it('the one entered here wins over the built-in one; a damaged one is ignored', () => {
    expect(cloudConfig()).toEqual(builtInConfig())
    localStorage.setItem(CONFIG_KEY, JSON.stringify(CONFIG))
    expect(cloudConfig()).toEqual(CONFIG)
    localStorage.setItem(CONFIG_KEY, '{"apiKey":"x"}')
    expect(ownConfig()).toBeNull()
    localStorage.setItem(CONFIG_KEY, '{')
    expect(cloudConfig()).toEqual(builtInConfig())
  })
})

describe('an update to the public download, which has no project built in', () => {
  afterEach(() => vi.unstubAllEnvs())
  const publicBuild = () => { for (const k of ['API_KEY', 'AUTH_DOMAIN', 'PROJECT_ID', 'APP_ID']) vi.stubEnv(`VITE_FIREBASE_${k}`, '') }
  it('keeps the project the version before it had', () => {
    const before = builtInConfig()
    keepBuiltInConfig()
    publicBuild()
    expect(builtInConfig()).toBeNull()
    expect(before).not.toBeNull()
    expect(cloudConfig()).toEqual(before)
    // Starting it does not wipe what was kept.
    keepBuiltInConfig()
    expect(appConfig()).toEqual(before)
  })
  it('one entered here still wins, and a fresh public download has none', () => {
    publicBuild()
    expect(cloudConfig()).toBeNull()
    localStorage.setItem(CONFIG_KEY, JSON.stringify(CONFIG))
    expect(cloudConfig()).toEqual(CONFIG)
  })
})

describe('FirebaseSetup', () => {
  it('saves a pasted config and reloads', async () => {
    const reload = vi.fn()
    render(<FirebaseSetup onClose={() => {}} reload={reload} />)
    await userEvent.click(screen.getByLabelText('Firebase config'))
    await userEvent.paste(SNIPPET)
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }))
    expect(ownConfig()).toEqual(CONFIG)
    expect(reload).toHaveBeenCalled()
  })

  it('says what is missing and saves nothing', async () => {
    const reload = vi.fn()
    render(<FirebaseSetup onClose={() => {}} reload={reload} />)
    await userEvent.click(screen.getByLabelText('Firebase config'))
    await userEvent.paste('apiKey: "x"')
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }))
    expect(screen.getByRole('alert')).toHaveTextContent('all four values')
    expect(ownConfig()).toBeNull()
    expect(reload).not.toHaveBeenCalled()
  })

  it('goes back to the built-in project', async () => {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(CONFIG))
    render(<FirebaseSetup onClose={() => {}} reload={() => {}} />)
    expect(screen.getByText('my-app')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Use the built-in project' }))
    expect(ownConfig()).toBeNull()
  })
})
