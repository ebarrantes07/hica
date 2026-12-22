import { useEffect } from 'react'
import { signOut, useAuth } from './auth'
import { CatalogScreen } from './components/Catalogs'
import { ClaimList } from './components/ClaimList'
import { ClaimView } from './components/ClaimView'
import { Login, SetPassword, SetupNeeded } from './components/Login'
import { MetricsScreen } from './components/Metrics'
import type { CatalogName } from './data/api'
import { anyPending } from './data/uploadQueue'
import { useHashRoute } from './hooks'
import { supabaseConfigured } from './lib/supabase'

function Shell() {
  const route = useHashRoute()
  const { session } = useAuth()
  const claim = route.match(/^\/reclamo\/([\w-]+)/)
  const catalog = route.match(/^\/catalogos(?:\/(patients|doctors|providers|insurers))?/)
  const metrics = /^\/metricas/.test(route)
  const section = catalog ? 'catalogos' : metrics ? 'metricas' : 'reclamos'

  const logout = () => {
    if (anyPending() && !confirm('Aún se están subiendo páginas. ¿Salir de todos modos?')) return
    signOut()
  }

  return (
    <div className="screen">
      <header className="topbar">
        <img src="/favicon.svg" alt="" className="logo" />
        <nav className="mainnav" aria-label="Secciones">
          <a href="#/" className={section === 'reclamos' ? 'on' : undefined} aria-current={section === 'reclamos' ? 'page' : undefined}>Reclamos</a>
          <a href="#/metricas" className={section === 'metricas' ? 'on' : undefined} aria-current={section === 'metricas' ? 'page' : undefined}>Métricas</a>
          <a href="#/catalogos" className={section === 'catalogos' ? 'on' : undefined} aria-current={section === 'catalogos' ? 'page' : undefined}>Catálogos</a>
        </nav>
        <button className="icon-btn account" onClick={logout} title={`Cerrar sesión (${session?.user.email})`} aria-label="Cerrar sesión">Salir</button>
      </header>
      {claim ? <ClaimView key={claim[1]} claimId={claim[1]} />
        : catalog ? <CatalogScreen tab={(catalog[1] as CatalogName) ?? 'patients'} />
          : metrics ? <MetricsScreen />
            : <ClaimList />}
    </div>
  )
}

export default function App() {
  const { session, recovering } = useAuth()

  useEffect(() => {
    // Ask the browser not to evict our IndexedDB cache under storage pressure.
    navigator.storage?.persist?.().catch(() => {})
  }, [])

  if (!supabaseConfigured) return <SetupNeeded />
  if (session === undefined) return <div className="screen auth"><div className="spinner dark" /></div>
  if (recovering && session) return <SetPassword />
  if (!session) return <Login />
  return <Shell />
}
