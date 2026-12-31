import { useId, useRef, useState } from 'react'
import { getCountryCallingCode, type CountryCode } from 'libphonenumber-js/max'
import { editPhone, phoneCountries, splitPhone, validContact } from './phone-number'
import './phone-input.css'

type Props = { label?: string; required?: boolean; value: string; country?: string; onChange: (value: string, country: CountryCode) => void }
export default function PhoneInput({ label = 'Contact phone', required = true, value, country: savedCountry, onChange }: Props) {
  const id = useId(), trigger = useRef<HTMLButtonElement>(null), search = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false), [query, setQuery] = useState(''), [active, setActive] = useState(0), [touched, setTouched] = useState(false)
  const { country, national } = splitPhone(value, savedCountry)
  const selected = phoneCountries.find(item => item.country === country)!
  const options = phoneCountries.filter(item => `${item.name} ${item.code}`.toLowerCase().includes(query.trim().toLowerCase()))
  const invalid = (touched || !!value) && (value ? !validContact(value, country) : required)
  function choose(next: CountryCode) {
    onChange(editPhone(national, next).value, next)
    setOpen(false); trigger.current?.focus()
  }
  function show() { setQuery(''); setActive(0); setOpen(true); requestAnimationFrame(() => search.current?.focus()) }
  function move(index: number) {
    const next = Math.max(0, Math.min(options.length - 1, index)); setActive(next)
    document.getElementById(`${id}-option-${next}`)?.scrollIntoView({ block: 'nearest' })
  }
  return <div className="phone-field" role="group" aria-labelledby={`${id}-label`} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) { setOpen(false); setTouched(true) } }}>
    <label id={`${id}-label`} htmlFor={`${id}-number`} className="phone-label">{label}{required && <> <span aria-hidden="true">*</span></>}</label>
    <div className="phone-control">
      <button ref={trigger} type="button" className="phone-country" aria-label={`${label} country: ${selected.name} ${selected.code}`}
        aria-haspopup="listbox" aria-expanded={open} aria-controls={`${id}-countries`} onClick={() => open ? setOpen(false) : show()}
        onKeyDown={event => { if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); show() } }}>
        <span>{selected.name}</span><b>{selected.code}</b><span aria-hidden="true">▾</span>
      </button>
      <input id={`${id}-number`} aria-label={label === 'Contact phone' ? 'Contact phone number' : label} type="tel" inputMode="tel" autoComplete="tel-national" maxLength={80}
        placeholder="Phone number" value={national} aria-required={required} aria-invalid={invalid} aria-describedby={invalid ? `${id}-error` : undefined}
        onBlur={() => setTouched(true)} onChange={event => { const next = editPhone(event.target.value, country); onChange(next.value, next.country) }} />
    </div>
    {open && <div className="phone-dropdown">
      <input ref={search} type="search" role="combobox" aria-label="Search phone countries or calling codes" placeholder="Search country or +code"
        aria-autocomplete="list" aria-expanded="true" aria-controls={`${id}-countries`} aria-activedescendant={options.length ? `${id}-option-${active}` : undefined}
        value={query} onChange={event => { setQuery(event.target.value); setActive(0) }}
        onKeyDown={event => {
          if (event.key === 'ArrowDown') { event.preventDefault(); move(active + 1) }
          if (event.key === 'ArrowUp') { event.preventDefault(); move(active - 1) }
          if (event.key === 'Home') { event.preventDefault(); move(0) }
          if (event.key === 'End') { event.preventDefault(); move(options.length - 1) }
          if (event.key === 'Enter' && options[active]) { event.preventDefault(); choose(options[active].country) }
          if (event.key === 'Escape') { event.preventDefault(); setOpen(false); trigger.current?.focus() }
        }} />
      <ul id={`${id}-countries`} role="listbox" aria-label="Phone countries" className="phone-options">
        {options.map((item, index) => <li key={item.country} id={`${id}-option-${index}`} role="option" aria-selected={item.country === country}
          className={index === active ? 'phone-active' : ''} onMouseDown={event => event.preventDefault()} onClick={() => choose(item.country)}>
          <span>{item.name}</span><span>{item.code}</span>
        </li>)}
      </ul>
      {!options.length && <p role="status">No matching countries</p>}
    </div>}
    {invalid && <span id={`${id}-error`} className="phone-error" role="status">Enter a valid number for {selected.name} (+{getCountryCallingCode(country)}).</span>}
  </div>
}
