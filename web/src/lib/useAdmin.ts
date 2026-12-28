import { useEffect, useState } from 'react'
import { isAdmin } from './auth'
export function useAdmin() {
  const [admin, set] = useState(isAdmin)
  useEffect(() => {
    const sync = () => set(isAdmin())
    window.addEventListener('ss-admin-change', sync)
    window.addEventListener('focus', sync)
    return () => { window.removeEventListener('ss-admin-change', sync); window.removeEventListener('focus', sync) }
  }, [])
  return admin
}
