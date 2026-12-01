import { useEffect } from 'react'
import { useHashRoute } from './hooks'
import { ClaimList } from './components/ClaimList'
import { ClaimView } from './components/ClaimView'

export default function App() {
  const route = useHashRoute()

  useEffect(() => {
    // Ask the browser not to evict our IndexedDB data under storage pressure.
    navigator.storage?.persist?.().catch(() => {})
  }, [])

  const m = route.match(/^\/reclamo\/([\w-]+)/)
  return m ? <ClaimView key={m[1]} claimId={m[1]} /> : <ClaimList />
}
