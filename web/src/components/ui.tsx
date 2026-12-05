import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { PencilLine } from 'lucide-react'
import { Link } from 'react-router-dom'

let introStartedInModule = false

export function JournalTitle({ children }: { children: ReactNode }) {
  const [animate, setAnimate] = useState(false)
  const checked = useRef(false)

  useEffect(() => {
    if (checked.current) return
    checked.current = true
    if (introStartedInModule) return
    introStartedInModule = true

    try {
      if (window.sessionStorage.getItem('mind-scroll-journal-intro') === 'shown') return
      window.sessionStorage.setItem('mind-scroll-journal-intro', 'shown')
    } catch {
      // The animation is decorative; it should still run when storage is unavailable.
    }
    window.requestAnimationFrame(() => setAnimate(true))
  }, [])

  return (
    <span className={`journal-title ${animate ? 'journal-title-intro' : ''}`}>
      {children}
      <PencilLine aria-hidden="true" className="journal-pencil" strokeWidth={1.7} />
      <span aria-hidden="true" className="journal-underline" />
    </span>
  )
}

export function Button({
  variant = 'primary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger' }) {
  const styles = {
    primary: 'journal-button-primary bg-[#705991] text-white hover:bg-[#5f4c7a]',
    secondary: 'journal-button-secondary border border-line bg-paper-2 text-ink hover:border-[#c5b5dc] hover:bg-sand',
    ghost: 'journal-button-ghost text-accent hover:bg-sand',
    danger: 'journal-button-danger border border-line bg-paper-2 text-clay hover:border-clay/50 hover:bg-sand',
  }[variant]
  return (
    <button
      className={`journal-button inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lavender disabled:cursor-not-allowed disabled:opacity-50 ${styles} ${className}`}
      {...props}
    />
  )
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`journal-card rounded-2xl border border-line bg-paper-2 p-5 shadow-[0_2px_12px_rgba(40,36,51,0.025)] ${className}`}>{children}</section>
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="font-medium text-ink">{label}</span>
      {hint ? <span className="mt-1 block text-muted">{hint}</span> : null}
      <div className="journal-field mt-2">{children}</div>
    </label>
  )
}

export const controlClass = 'journal-control w-full rounded-xl border border-line bg-paper px-3 py-2 text-ink transition-colors focus:border-[#a78bce]'

export function Banner({ tone = 'info', children }: { tone?: 'info' | 'warn'; children: ReactNode }) {
  const styles = tone === 'warn' ? 'border-[#ead9bd] bg-[#fbf7ef]' : 'border-[#e8dff7] bg-[#faf8fd]'
  return <div className={`journal-banner ${tone === 'warn' ? 'journal-banner-warn' : 'journal-banner-info'} rounded-xl border px-4 py-3 text-sm leading-6 text-ink ${styles}`}>{children}</div>
}

export function PageHeader({ eyebrow, title, text }: { eyebrow: string; title: string; text: string }) {
  return (
    <header className="journal-page-header mb-6 max-w-3xl">
      <p className="journal-eyebrow font-semibold uppercase">{eyebrow}</p>
      <h1 className="mt-2 text-3xl text-ink sm:text-[2.1rem]"><JournalTitle>{title}</JournalTitle></h1>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">{text}</p>
    </header>
  )
}

export function Logo({ to = '/' }: { to?: string }) {
  return (
    <Link to={to} className="flex items-center gap-2 text-ink">
      <span className="grid h-8 w-8 place-items-center rounded-xl border border-[#e8dff7] bg-sand font-serif text-lg text-accent">M</span>
      <span className="journal-logo-name font-serif text-lg">Mind Scroll</span>
    </Link>
  )
}
