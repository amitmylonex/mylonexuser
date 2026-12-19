import { createClient, type Session as SupabaseSession } from '@supabase/supabase-js'
import { ApiError, request } from '../api'
import { verifyBuyer } from '../../features/auth/buyer-api'
import { loadPortal, readAccount } from './portal-api'
import { clearProfile } from '../../features/profile/api/profileStore'

/*
 * Sign-in, refresh and sign-out use the MyloNex API (/api/v1/auth/*), backed by RDS.
 * Supabase is still used only for the email-confirmation and password-reset links,
 * until those move to the API as well.
 */

type StoredSession = { accessToken: string; refreshToken: string; expiresAt: number }
type ApiSession = { accessToken: string; refreshToken: string; expiresIn: number }
export type SessionEvent = 'SIGNED_IN' | 'SIGNED_OUT'

const STORAGE_KEY = 'mylonex-session'
const REFRESH_MARGIN_MS = 60_000
const events = new EventTarget()

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
const legacyAuth = url && key ? createClient(url, key, {
  auth: { storageKey: 'mylonex-buyer-session', detectSessionInUrl: false },
}).auth : null

function legacy() {
  if (!legacyAuth) throw new Error('Email links are not configured. Check the frontend environment settings.')
  return legacyAuth
}

function readStored(): StoredSession | null {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as StoredSession | null
    return value && typeof value.accessToken === 'string' && typeof value.refreshToken === 'string' &&
      typeof value.expiresAt === 'number' ? value : null
  } catch { return null }
}

function store(session: ApiSession): StoredSession {
  const value = { accessToken: session.accessToken, refreshToken: session.refreshToken,
    expiresAt: Date.now() + session.expiresIn * 1000 }
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(value)) } catch { /* private mode: keep in memory only */ }
  memory = value
  return value
}

let memory: StoredSession | null = null
const current = () => readStored() ?? memory

function emit(event: SessionEvent) {
  if (event === 'SIGNED_OUT') clearProfile()
  events.dispatchEvent(new CustomEvent<SessionEvent>('change', { detail: event }))
}

function clearStored() {
  memory = null
  try { localStorage.removeItem(STORAGE_KEY) } catch { /* ignore */ }
}

// Keep other tabs in step: signing out in one tab signs out all of them.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => {
    if (event.key !== STORAGE_KEY) return
    emit(event.newValue ? 'SIGNED_IN' : 'SIGNED_OUT')
  })
}

function expired(): never {
  window.dispatchEvent(new Event('portal-session-expired'))
  throw new Error('Sign in to continue.')
}

let refreshing: Promise<StoredSession | null> | null = null

async function refresh(stale: StoredSession): Promise<StoredSession | null> {
  try {
    return store(await request<ApiSession>('/auth/refresh', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: stale.refreshToken }),
    }))
  } catch (error) {
    if (!(error instanceof ApiError) || error.status >= 500) throw error
    // Another tab may have refreshed first; its new tokens are already saved.
    const latest = current()
    if (latest && latest.refreshToken !== stale.refreshToken) return latest
    clearStored()
    emit('SIGNED_OUT')
    return null
  }
}

export async function getAccessToken() {
  const session = current()
  if (!session) expired()
  if (session.expiresAt - REFRESH_MARGIN_MS > Date.now()) return session.accessToken
  refreshing ??= refresh(session).finally(() => { refreshing = null })
  const renewed = await refreshing
  if (!renewed) expired()
  return renewed.accessToken
}

export async function signOut() {
  const session = current()
  if (session) {
    try {
      await request<unknown>('/auth/logout', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: session.refreshToken }),
      })
    } catch (error) {
      // 204 has no body, which request() reports as an ApiError; only a network failure is retryable.
      if (!(error instanceof ApiError)) throw new Error('Could not sign out. Check your connection and try again.')
    }
  }
  clearStored()
  await dropLegacySession()
  emit('SIGNED_OUT')
}

// Sessions from before the switch lived in Supabase storage; clear them locally (no network).
async function dropLegacySession() {
  if (!legacyAuth) return
  try { if ((await legacyAuth.getSession()).data.session) await legacyAuth.signOut({ scope: 'local' }) } catch { /* ignore */ }
}

async function checkSession(token: string, buyerSignup = false) {
  try {
    return await (buyerSignup ? verifyBuyer(token) : loadPortal(token))
  } catch (error) {
    if (error instanceof ApiError && [401, 403, 409].includes(error.status)) {
      await signOut().catch(() => undefined)
    }
    throw error
  }
}

async function login(email: string, password: string) {
  try {
    const session = store(await request<ApiSession>('/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
    }))
    await dropLegacySession()
    emit('SIGNED_IN')
    return session
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 400) throw new Error('Email or password is incorrect.')
      if (error.status === 403 || error.status === 429) throw new Error(error.message)
    }
    if (error instanceof Error && !(error instanceof ApiError)) throw error
    throw new Error('Could not sign in. Please try again.')
  }
}

export async function signIn(email: string, password: string) {
  const session = await login(email, password)
  return checkSession(session.accessToken)
}

/** After a sign-up that needs no email confirmation, sign in with the new password. */
export async function signInAfterSignup(email: string, password: string) {
  const session = await login(email, password)
  return checkSession(session.accessToken, true)
}

export const acceptSession = (tokens: { access_token: string; refresh_token: string }) => legacy().setSession(tokens)
export const verifySignupOtp = (params: { token_hash: string; type: 'signup' | 'email' }) => legacy().verifyOtp(params)
export const verifyRecovery = (token_hash: string) => legacy().verifyOtp({ token_hash, type: 'recovery' })
export async function saveRecoveredPassword(password: string) {
  const { error } = await legacy().updateUser({ password })
  if (error) throw new Error('Could not save your password. The link may have expired, or the provider requires a stronger password.')
  await legacy().signOut({ scope: 'local' })
}

/**
 * Finishes an email confirmation link: the API creates the buyer record from the sign-up details,
 * then the temporary Supabase session is dropped and the user signs in with their password.
 */
export async function verifyAccountSession(session: SupabaseSession): Promise<null> {
  try { await checkSession(session.access_token) } finally { await dropLegacySession() }
  throw new Error('Your email is confirmed. Sign in with your email and password.')
}

export async function restoreAccount() {
  if (!current()) { await dropLegacySession(); return null }
  let token: string
  try { token = await getAccessToken() } catch { return null }
  return checkSession(token)
}

export function onSessionChange(handler: (event: SessionEvent) => void) {
  const listener = (event: Event) => handler((event as CustomEvent<SessionEvent>).detail)
  events.addEventListener('change', listener)
  return () => events.removeEventListener('change', listener)
}

export async function readCurrentAccount(signal: AbortSignal) {
  if (!current()) return null
  const token = await getAccessToken().catch(() => null)
  return token && !signal.aborted ? readAccount(token, signal) : null
}
