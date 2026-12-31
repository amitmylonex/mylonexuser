import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { useProfile } from '../hooks/useProfile'
import ProfileAvatar from './ProfileAvatar'
import SignOutButton from '../../../shared/components/SignOutButton'
import { replaceRoute } from '../../../routes'
import './profile-menu.css'

const items = [
  { label: 'My Profile', hint: 'Your details and company', path: '/buyer/profile', icon: 'M15.75 6a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0ZM4.5 20.1a7.5 7.5 0 0 1 15 0' },
  { label: 'Edit Profile', hint: 'Update photo, phone and address', path: '/buyer/profile/edit', icon: 'm16.9 4.5 2.6 2.6M4.5 19.5l.9-4.1L16.2 4.6a1.8 1.8 0 0 1 2.6 0l.6.6a1.8 1.8 0 0 1 0 2.6L8.6 18.6l-4.1.9Z' },
  { label: 'Change Password', hint: 'Keep your account safe', path: '/buyer/profile/password', icon: 'M16.5 10.5V7a4.5 4.5 0 0 0-9 0v3.5M6.75 20.5h10.5a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2H6.75a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2ZM12 14.5v2' },
]
const signOutIcon = 'M15.75 8.5V5.75a2 2 0 0 0-2-2h-6.5a2 2 0 0 0-2 2v12.5a2 2 0 0 0 2 2h6.5a2 2 0 0 0 2-2V15.5M10 12h10.5m0 0-3-3m3 3-3 3'

function MenuIcon({ path }: { path: string }) {
  return <span className="profile-menu-icon" aria-hidden="true">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={path} /></svg>
  </span>
}

export default function ProfileMenu({ userId, email, name, onLogout }: { userId: string; email: string; name?: string | null; onLogout: () => Promise<void> }) {
  const { data } = useProfile(userId)
  const menuId = useId()
  const [open, setOpen] = useState(false)
  const container = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const fullName = data?.fullName || name
  const company = data?.buyerProfile?.company
  const current = window.location.pathname.replace(/\/+$/, '')
  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => { if (!container.current?.contains(event.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])
  function focusItem(index: number) {
    const options = container.current?.querySelectorAll<HTMLElement>('[role="menuitem"]')
    if (options?.length) options[(index + options.length) % options.length].focus()
  }
  function keyboard(event: KeyboardEvent) {
    if ((event.target as HTMLElement).closest('dialog')) return
    const options = Array.from(container.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])
    const index = options.indexOf(document.activeElement as HTMLElement)
    if (event.key === 'Escape') { event.preventDefault(); setOpen(false); trigger.current?.focus() }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault(); focusItem(event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : index + (event.key === 'ArrowDown' ? 1 : -1))
    }
    if (event.key === 'Tab') setOpen(false)
  }
  function navigate(path: string) { setOpen(false); replaceRoute(path) }
  return <div ref={container} className="relative" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false) }}>
    <button ref={trigger} type="button" className="profile-menu-trigger" aria-label={`Profile menu for ${fullName || email}`}
      aria-haspopup="menu" aria-expanded={open} aria-controls={menuId} onClick={() => { setOpen(value => !value); requestAnimationFrame(() => focusItem(0)) }}
      onKeyDown={event => { if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true); requestAnimationFrame(() => focusItem(0)) } }}>
      <ProfileAvatar name={fullName} email={email} url={data?.avatarUrl} />
      <span className="profile-menu-name">{fullName?.trim().split(/\s+/)[0] || 'Account'}</span>
      <svg className="profile-menu-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
    </button>
    {open && <div id={menuId} role="menu" aria-label="Buyer account" onKeyDown={keyboard} className="profile-menu">
      <div className="profile-menu-head">
        <ProfileAvatar name={fullName} email={email} url={data?.avatarUrl} />
        <div className="min-w-0">
          <p className="profile-menu-title">{fullName || 'Buyer'}</p>
          {company && <p className="profile-menu-company">{company}</p>}
          <p className="profile-menu-email" title={email}>{email}</p>
        </div>
      </div>
      <div className="profile-menu-list" role="none">
        {items.map(({ label, hint, path, icon }) =>
          <button key={path} type="button" role="menuitem" aria-label={label} aria-current={current === path ? 'page' : undefined} className="profile-menu-item" onClick={() => navigate(path)}>
            <MenuIcon path={icon} />
            <span className="min-w-0"><span className="profile-menu-label">{label}</span><span className="profile-menu-hint">{hint}</span></span>
          </button>)}
      </div>
      <div role="none" className="profile-menu-foot" onKeyDown={event => { if (event.key === 'Escape') setOpen(false) }}>
        <SignOutButton className="profile-menu-item profile-menu-signout" menuItem icon={<MenuIcon path={signOutIcon} />} onConfirm={onLogout} />
      </div>
    </div>}
  </div>
}
