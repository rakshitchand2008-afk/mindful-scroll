import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Link } from 'react-router-dom'

export function Button({
  variant = 'primary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger' }) {
  const styles = {
    primary: 'bg-navy text-paper-2 hover:bg-ink',
    secondary: 'border border-line bg-paper-2 text-ink hover:bg-sand',
    ghost: 'text-navy hover:bg-sand',
    danger: 'border border-line bg-paper-2 text-clay hover:bg-sand',
  }[variant]
  return (
    <button
      className={`inline-flex items-center justify-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${styles} ${className}`}
      {...props}
    />
  )
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-line bg-paper-2 p-5 shadow-[0_1px_0_rgba(36,48,68,0.04)] ${className}`}>{children}</section>
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="font-medium text-ink">{label}</span>
      {hint ? <span className="mt-1 block text-muted">{hint}</span> : null}
      <div className="mt-2">{children}</div>
    </label>
  )
}

export const controlClass = 'w-full rounded-xl border border-line bg-paper px-3 py-2 text-ink'

export function Banner({ tone = 'info', children }: { tone?: 'info' | 'warn'; children: ReactNode }) {
  const styles = tone === 'warn' ? 'border-clay/30 bg-[#f8f1ea]' : 'border-line bg-sand'
  return <div className={`rounded-2xl border px-4 py-3 text-sm leading-6 text-ink ${styles}`}>{children}</div>
}

export function PageHeader({ eyebrow, title, text }: { eyebrow: string; title: string; text: string }) {
  return (
    <header className="mb-6 max-w-3xl">
      <p className="text-xs font-semibold tracking-[0.16em] text-accent uppercase">{eyebrow}</p>
      <h1 className="mt-2 text-3xl text-navy sm:text-4xl">{title}</h1>
      <p className="mt-3 text-muted">{text}</p>
    </header>
  )
}

export function Logo({ to = '/' }: { to?: string }) {
  return (
    <Link to={to} className="flex items-center gap-2 text-navy">
      <span className="grid h-8 w-8 place-items-center rounded-lg border border-line bg-paper-2 font-serif text-lg">M</span>
      <span className="font-serif text-lg">Mind Scroll</span>
    </Link>
  )
}
