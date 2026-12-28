import { useEffect, useState } from 'react'
import { Outlet } from 'react-router-dom'
import { Sidebar } from '../components/Sidebar'
import { useAuth } from '../auth/AuthContext'

export function AppLayout() {
  const { user, logout } = useAuth()
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [])

  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : ''
    return () => {
      document.body.style.overflow = ''
    }
  }, [open])

  return (
    <div className="app-shell" data-auth-role={user?.role}>
      <Sidebar open={open} onClose={() => setOpen(false)} user={user} onLogout={() => void logout()} />
      <div className="app-shell__main">
        <div className="demo-banner" role="status">Versão demonstrativa: dados fictícios, armazenados somente neste navegador.</div>
        <main className="page-content">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
