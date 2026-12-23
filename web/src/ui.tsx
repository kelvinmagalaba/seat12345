import { useState, useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
export function Brand() {
  return (
    <div className="brand">
      <svg width="34" height="34" viewBox="0 0 40 40" fill="none">
        <path d="M20 2 37 11.5v17L20 38 3 28.5v-17Z" fill="currentColor" />
        <path
          d="m9 13 11 6.3L31 13M9 19l11 6.3L31 19M20 25.3v6.4M14.5 10l5.5 3.3 5.5-3.3"
          stroke="var(--logo,#fff7e7)"
          strokeWidth="2.35"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      VenueFlow <sup>3D</sup>
    </div>
  )
}
export function Toast() {
  const [text, set] = useState('')
  useEffect(() => {
    let timer: number
    function show(e: Event) {
      set((e as CustomEvent).detail)
      clearTimeout(timer)
      timer = window.setTimeout(() => set(''), 5500)
    }
    window.addEventListener('notice', show)
    return () => {
      window.removeEventListener('notice', show)
      clearTimeout(timer)
    }
  }, [])
  return text ? (
    <div role="status" className="toast" onClick={() => set('')}>
      {text}
      <X size={15} />
    </div>
  ) : null
}
export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const modal = useRef<HTMLElement>(null)
  useEffect(() => {
    const prior = document.activeElement as HTMLElement | null
    const old = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    modal.current?.focus({ preventScroll: true })
    return () => {
      document.body.style.overflow = old
      prior?.focus({ preventScroll: true })
    }
  }, [])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
      if (e.key === 'Tab' && modal.current) {
        const controls = Array.from(
          modal.current.querySelectorAll<HTMLElement>(
            'a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),summary',
          ),
        ).filter((el) => el.getClientRects().length)
        const start = controls[0],
          end = controls.at(-1)
        if (e.shiftKey && (document.activeElement === start || document.activeElement === modal.current)) {
          e.preventDefault()
          end?.focus()
        } else if (!e.shiftKey && document.activeElement === end) {
          e.preventDefault()
          start?.focus()
        }
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [close])
  return (
    <div
      className="overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <section
        ref={modal}
        tabIndex={-1}
        className="sheet stack"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="row between">
          <h2>{title}</h2>
          <button type="button" className="icon" aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </section>
    </div>
  )
}
export function Field({
  label,
  value,
  change,
  type = 'text',
  required = false,
  options,
  hint,
}: {
  label: string
  value: string | number
  change: (v: string) => void
  type?: string
  required?: boolean
  options?: string[]
  hint?: string
}) {
  return (
    <label>
      {label}
      {options ? (
        <select aria-label={label} value={value} onChange={(e) => change(e.target.value)}>
          {options.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      ) : type === 'textarea' ? (
        <textarea
          required={required}
          value={value}
          placeholder={hint}
          onChange={(e) => change(e.target.value)}
        />
      ) : (
        <input
          value={value}
          placeholder={hint}
          required={required}
          type={type}
          onChange={(e) => change(e.target.value)}
        />
      )}
    </label>
  )
}
export function Toggle({
  label,
  checked,
  change,
}: {
  label: string
  checked: boolean
  change: (v: boolean) => void
}) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => change(e.target.checked)} />
      {label}
    </label>
  )
}
export const currencies = ['TZS', 'KES', 'UGX', 'RWF', 'NGN', 'GHS', 'ZAR', 'USD']
