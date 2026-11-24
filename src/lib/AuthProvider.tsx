import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { isAuthRetryableFetchError, type Session } from '@supabase/supabase-js'
import { getActiveUserId } from './db'
import { supabase } from './supabase'

type AuthState = { session: Session | null; loading: boolean; restoreError: boolean }
const initialAuthState: AuthState = { session: null, loading: !!supabase, restoreError: false }
const AuthContext = createContext(initialAuthState)

export const useAuth = () => useContext(AuthContext)
export default function AuthProvider({ children }: { children: ReactNode }) {
  const [auth, setAuth] = useState(initialAuthState)
  useEffect(() => {
    if (!supabase) return
    let active = true
    let authChanged = false

    function applySession(session: Session | null) {
      const activeUserId = getActiveUserId()
      if (activeUserId && activeUserId !== session?.user.id) {
        setAuth({ session: null, loading: true, restoreError: false })
        // A new document opens the next account's database from scratch.
        window.location.replace('/')
        return
      }
      setAuth({ session, loading: false, restoreError: false })
    }

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      // getSession distinguishes refresh errors from a missing session.
      if (!active || event === 'INITIAL_SESSION') return
      authChanged = true
      applySession(session)
    })

    function showRestoreError() {
      if (active && !authChanged) setAuth({ session: null, loading: false, restoreError: true })
    }

    void supabase.auth.getSession().then(({ data, error }) => {
      if (!active || authChanged) return
      if (isAuthRetryableFetchError(error)) showRestoreError()
      else applySession(data.session)
    }).catch(showRestoreError)

    return () => { active = false; subscription.unsubscribe() }
  }, [])
  return <AuthContext value={auth}>{children}</AuthContext>
}
