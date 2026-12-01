import type { Session } from '@supabase/supabase-js'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { queryClient } from './data/queries'
import { clearBlobCache } from './db'
import { supabase } from './lib/supabase'

interface AuthState {
  /** undefined while the stored session is being read. */
  session: Session | null | undefined
  /** True after opening a password-reset link: the user must choose a new password. */
  recovering: boolean
  doneRecovering: () => void
}

const Ctx = createContext<AuthState>({ session: undefined, recovering: false, doneRecovering: () => {} })

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [recovering, setRecovering] = useState(false)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s)
      if (event === 'PASSWORD_RECOVERY') setRecovering(true)
      if (event === 'SIGNED_OUT') {
        queryClient.clear()
        clearBlobCache().catch(() => {})
      }
    })
    return () => data.subscription.unsubscribe()
  }, [])

  // Remove ?code=… left by the auth redirect, keeping the #/ route.
  useEffect(() => {
    if (session && window.location.search.includes('code=')) {
      window.history.replaceState(null, '', window.location.pathname + window.location.hash)
    }
  }, [session])

  return <Ctx.Provider value={{ session, recovering, doneRecovering: () => setRecovering(false) }}>{children}</Ctx.Provider>
}

// oxlint-disable-next-line react/only-export-components -- hook belongs with its provider
export const useAuth = () => useContext(Ctx)

// oxlint-disable-next-line react/only-export-components -- tiny helper next to the provider
export const signOut = () => supabase.auth.signOut()
