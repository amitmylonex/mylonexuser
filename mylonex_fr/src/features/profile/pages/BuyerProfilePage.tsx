import { lazy, Suspense } from 'react'
import { useProfile } from '../hooks/useProfile'
import ProfileAvatar from '../components/ProfileAvatar'
import AvatarUploader from '../components/AvatarUploader'
import PasswordSecurityCard from '../components/PasswordSecurityCard'
import WhatsAppNotifications from '../components/WhatsAppNotifications'
import { readablePhone } from '../components/readable-phone'
import FabricLoader from '../../../shared/components/FabricLoader'
import { replaceRoute } from '../../../routes'
import './buyer-profile.css'

// Brings the phone number and city lists with it, so it loads only for editing.
const ProfileForm = lazy(() => import('../components/ProfileForm'))

const tabs = [
  { label: 'My profile', href: '/buyer/profile', icon: 'M15.75 6a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0ZM4.5 20.1a7.5 7.5 0 0 1 15 0' },
  { label: 'Edit profile', href: '/buyer/profile/edit', icon: 'm16.9 4.5 2.6 2.6M4.5 19.5l.9-4.1L16.2 4.6a1.8 1.8 0 0 1 2.6 0l.6.6a1.8 1.8 0 0 1 0 2.6L8.6 18.6l-4.1.9Z' },
  { label: 'Change password', href: '/buyer/profile/password', icon: 'M16.5 10.5V7a4.5 4.5 0 0 0-9 0v3.5M6.75 20.5h10.5a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2H6.75a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2ZM12 14.5v2' },
]
const day = (value: string) => new Date(value).toLocaleDateString('en-IN', { dateStyle: 'medium' })
const edit = () => replaceRoute('/buyer/profile/edit')

export default function BuyerProfilePage({ userId, path }: { userId: string; path: string }) {
  const { data, loading, error, refresh } = useProfile(userId)
  const editing = path === '/buyer/profile/edit', password = path === '/buyer/profile/password'
  if (!data) return <section className="card p-6">{loading ? <FabricLoader label="Loading your profile…" /> : <><p role="alert">{error || 'Your profile could not be loaded.'}</p><button type="button" className="btn-outline mt-4" onClick={refresh}>Try again</button></>}</section>
  const p = data.buyerProfile
  const groups: [string, [string, string | null | undefined][]][] = [
    ['Personal', [['Full name', data.fullName], ['Mobile', p?.phone && readablePhone(p.phone)], ['Registered email', data.email], ['Designation', p?.designation]]],
    ['Company', [['Company', p?.company], ['GSTIN', p?.gstNumber]]],
    ['Address', [['Address', p?.address], ['City', p?.city], ['State', p?.state], ['Pincode', p?.pincode]]],
  ]
  return <div className="profile-page">
    <h1 className="sr-only">{password ? 'Account security' : editing ? 'Edit profile' : 'My profile'}</h1>
    <section className="profile-hero" aria-label="Account summary">
      <div className="profile-hero-band" aria-hidden="true" />
      <div className="profile-hero-body">
        <ProfileAvatar name={data.fullName} email={data.email} url={data.avatarUrl} large />
        <div className="profile-hero-text">
          <h2>{data.fullName || 'Your buyer account'}</h2>
          {(p?.designation || p?.company) && <p className="profile-hero-work">{[p?.designation, p?.company].filter(Boolean).join(' · ')}</p>}
          <p className="profile-hero-email">{data.email}</p>
        </div>
        <p className="profile-hero-meta"><span className="profile-badge">Buyer</span>Member since {day(data.createdAt)}</p>
      </div>
      <nav className="profile-tabs" aria-label="Profile sections">
        {tabs.map(({ label, href, icon }) =>
          <button key={href} type="button" onClick={() => replaceRoute(href)} aria-current={path === href ? 'page' : undefined}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icon} /></svg>
            {label}
          </button>)}
      </nav>
    </section>
    {password ? <div className="profile-narrow"><PasswordSecurityCard /></div> : <div className="profile-columns">
      <div className="profile-main">
        {editing ? <><AvatarUploader profile={data} /><Suspense fallback={<section className="card p-6"><FabricLoader label="Opening the form…" /></section>}><ProfileForm key={data.id} profile={data} /></Suspense></> : <section className="card profile-details" aria-labelledby="profile-details-title">
          <div className="profile-details-head">
            <div><h2 id="profile-details-title">Profile details</h2><p>Last updated {day(p?.updatedAt || data.updatedAt)}</p></div>
            <button type="button" className="btn-outline" onClick={edit}>Edit</button>
          </div>
          {groups.map(([title, rows]) => <div key={title} className="profile-group">
            <h3>{title}</h3>
            <dl>{rows.map(([label, value]) => <div key={label} className={label === 'Registered email' || label === 'Address' ? 'profile-wide' : undefined}>
              <dt>{label}</dt>
              <dd>{value || <button type="button" className="profile-add" aria-label={`Add ${label}`} onClick={edit}>+ Add</button>}</dd>
            </div>)}</dl>
          </div>)}
        </section>}
      </div>
      <WhatsAppNotifications key={data.id} profile={data} />
    </div>}
  </div>
}
