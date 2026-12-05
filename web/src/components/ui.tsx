import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Link } from 'react-router-dom'

export function Button({
  variant = 'primary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger' }) {
  const styles = {
    primary: 'bg-[#705991] text-white hover:bg-[#5f4c7a]',
    secondary: 'border border-line bg-paper-2 text-ink hover:border-[#c5b5dc] hover:bg-sand',
    ghost: 'text-accent hover:bg-sand',
    danger: 'border border-line bg-paper-2 text-clay hover:border-clay/50 hover:bg-sand',
  }[variant]
  return (
    <button
      className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lavender disabled:cursor-not-allowed disabled:opacity-50 ${styles} ${className}`}
      {...props}
    />
  )
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-line bg-paper-2 p-5 shadow-[0_2px_12px_rgba(40,36,51,0.025)] ${className}`}>{children}</section>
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

export const controlClass = 'w-full rounded-xl border border-line bg-paper px-3 py-2 text-ink transition-colors focus:border-[#a78bce]'

export function Banner({ tone = 'info', children }: { tone?: 'info' | 'warn'; children: ReactNode }) {
  const styles = tone === 'warn' ? 'border-[#ead9bd] bg-[#fbf7ef]' : 'border-[#e8dff7] bg-[#faf8fd]'
  return <div className={`rounded-xl border px-4 py-3 text-sm leading-6 text-ink ${styles}`}>{children}</div>
}

export function PageHeader({ eyebrow, title, text }: { eyebrow: string; title: string; text: string }) {
  return (
    <header className="mb-6 max-w-3xl">
      <p className="text-[11px] font-semibold tracking-[0.16em] text-accent uppercase">{eyebrow}</p>
      <h1 className="mt-2 text-3xl text-ink sm:text-[2.1rem]">{title}</h1>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">{text}</p>
    </header>
  )
}

export function Logo({ to = '/' }: { to?: string }) {
  return (
    <Link to={to} className="flex items-center gap-2 text-ink">
      <span className="grid h-8 w-8 place-items-center rounded-xl border border-[#e8dff7] bg-sand font-serif text-lg text-accent">M</span>
      <span className="font-serif text-lg">Mind Scroll</span>
    </Link>
  )
}
