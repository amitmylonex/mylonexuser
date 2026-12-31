import SignOutButton from './SignOutButton'
import { useState, type ReactNode } from 'react'
import Logo from '../branding/Logo'
import type { Role } from '../session/portal-api'
import { paths } from '../../routes'
import ProfileMenu from '../../features/profile/components/ProfileMenu'

const navigation = {
  BUYER: [['Fabrics', '/buyer/fabrics'], ['Inquiries', '/buyer/inquiries'] /* AI chat is hidden until launch: , ['AI Chat', '/buyer/chat'] */],
  SUPPLIER: [['Inquiries', '/supplier/inquiries'], ['Catalog', '/supplier/catalog'], ['Orders', '/supplier/orders'], ['Account', '/supplier/profile']],
}

export default function PortalLayout({ role, path, email, onLogout, children, buyer }: {
  role: Exclude<Role, 'ADMIN'>; path: string; email: string; onLogout: () => Promise<void>; children: ReactNode; buyer?: { id: string; fullName: string | null }
}) {
  const [open, setOpen] = useState(false)
  const links = [['Dashboard', paths.dashboards[role]], ...navigation[role]]
  return <div className="min-h-screen bg-[#f4f5f7]">
    <header className="sticky top-0 z-40 border-b border-[#e4e7ec] bg-white/95 backdrop-blur">
      <div className="mx-auto flex w-full max-w-[1200px] flex-wrap items-center justify-between px-4 py-3 sm:px-6">
        <Logo />
        <div className="flex items-center gap-2 md:hidden">
        <button type="button" className="grid h-10 w-10 place-items-center rounded-xl text-[#33405a] hover:bg-[#eef0ff]" aria-label="Open main menu"
          aria-expanded={open} aria-controls="portal-navigation" onClick={() => setOpen(!open)}>
          <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <path d={open ? 'M6 18 18 6M6 6l12 12' : 'M4 6h16M4 12h16M4 18h16'} />
          </svg>
        </button>
        {role === 'BUYER' && buyer && <ProfileMenu userId={buyer.id} name={buyer.fullName} email={email} onLogout={onLogout} />}
        </div>
        <div id="portal-navigation" className={`w-full flex-col gap-3 border-t border-[#e4e7ec] pt-3 md:ml-4 lg:ml-8 md:flex md:w-auto md:flex-1 md:flex-row md:items-center md:justify-between md:border-0 md:pt-0 ${open ? 'mt-3 flex md:mt-0' : 'hidden'}`}>
          <nav className="flex flex-col gap-2 md:flex-row md:gap-0 lg:gap-2" aria-label={role.toLowerCase() + ' portal'}>
            {links.map(([name, href]) => {
              const active = path === href || path.startsWith(href + '/')
              return <a key={href} className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors ${active ? 'bg-primary text-white shadow-sm' : 'text-[#4a5568] hover:bg-[#eef2ff] hover:text-primary'}`}
                aria-current={active ? 'page' : undefined} href={href}>{name}</a>
            })}
          </nav>
          <div className="flex flex-wrap gap-3">
          {role === 'BUYER' && <a className="btn-primary" href="/buyer/inquiries/new">New RFQ</a>}
          {/* Buyers sign out from the profile menu. */}
          {role === 'SUPPLIER' && <SignOutButton onConfirm={onLogout} />}
          {role === 'BUYER' && buyer && <div className="hidden md:block"><ProfileMenu userId={buyer.id} name={buyer.fullName} email={email} onLogout={onLogout} /></div>}
          </div>
        </div>
      </div>
    </header>
    <main className="mx-auto w-full max-w-[1200px] px-4 py-5 sm:px-6 sm:py-8 lg:py-10">
      {/* Buyers see their email in the profile menu. */}
      {role === 'SUPPLIER' && <p className="mb-6 break-words text-xs text-[#687385]">{email}</p>}
      {children}
    </main>
  </div>
}
