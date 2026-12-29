import { useEffect, useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react'
import { Link } from 'react-router'
import { ChevronLeft, ChevronRight } from './icons'

/** Screen title. `back` adds a back link above it for sub-screens. */
export function PageHeader({ title, back, action }: { title: string; back?: { to: string; label: string }; action?: ReactNode }) {
  return (
    <header className="px-5 pt-5">
      {back && (
        <Link
          to={back.to}
          className="-ml-2 mb-1 inline-flex min-h-11 items-center gap-1 pr-3 text-[15px] font-semibold text-accent"
        >
          <ChevronLeft size={20} />
          {back.label}
        </Link>
      )}
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-[28px] font-extrabold leading-tight tracking-[-0.03em]">{title}</h1>
        {action}
      </div>
    </header>
  )
}

/** A titled group of rows, iPhone Settings style. */
export function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="mt-5">
      {title && <h2 className="mb-2 text-[13px] font-bold text-secondary">{title}</h2>}
      <div className="rounded-2xl bg-raised px-4 [&>*:last-child]:border-b-0">{children}</div>
    </section>
  )
}

const rowClass = 'flex min-h-14 items-center justify-between gap-3 border-b border-divider py-2.5'

/** A row that opens a sub-screen. */
export function RowLink({ to, title, detail, disabled }: { to: string; title: string; detail?: ReactNode; disabled?: boolean }) {
  const body = (
    <>
      <div className="min-w-0">
        <div className="truncate font-semibold">{title}</div>
        {detail && <div className="truncate text-[13px] text-muted">{detail}</div>}
      </div>
      <ChevronRight size={16} className="shrink-0 text-muted" />
    </>
  )
  if (disabled) {
    return (
      <div className={`${rowClass} opacity-45`} aria-disabled="true">
        {body}
      </div>
    )
  }
  return (
    <Link to={to} className={rowClass}>
      {body}
    </Link>
  )
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'

const variants: Record<Variant, string> = {
  primary: 'bg-accent text-white',
  secondary: 'bg-chip text-text',
  ghost: 'text-accent',
  danger: 'bg-chip text-warn',
}

export function Button({
  variant = 'primary',
  className = '',
  type = 'button',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type={type}
      className={`min-h-11 rounded-[14px] px-4 py-3 text-[15px] font-bold transition-[opacity,transform] active:scale-[0.98] disabled:opacity-40 disabled:active:scale-100 ${variants[variant]} ${className}`}
      {...rest}
    />
  )
}

/** A small selectable pill (units, g/ml toggle). */
export function Chip({ on, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { on?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      className={`min-h-9 shrink-0 rounded-[10px] px-3 py-1.5 text-[13px] font-semibold transition-colors ${
        on ? 'bg-accent text-white' : 'bg-chip text-text'
      } ${className}`}
      {...rest}
    />
  )
}

export function TextField({
  label,
  hint,
  invalid,
  suffix,
  className = '',
  dot,
  ...input
}: InputHTMLAttributes<HTMLInputElement> & {
  label: string
  hint?: ReactNode
  invalid?: boolean
  suffix?: string
  /** Macro colour dot before the label. */
  dot?: string
}) {
  const id = useId()
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 flex items-center gap-1.5 text-[13px] font-semibold text-secondary">
        {dot && <i className="inline-block size-2 rounded-full" style={{ background: dot }} />}
        {label}
      </label>
      <div
        className={`flex min-h-11 items-center rounded-xl border bg-chip px-3 ${
          invalid ? 'border-warn' : 'border-transparent focus-within:border-accent'
        }`}
      >
        <input
          id={id}
          aria-invalid={invalid || undefined}
          className="w-full min-w-0 bg-transparent py-2 outline-none placeholder:text-muted"
          {...input}
        />
        {suffix && <span className="ml-2 shrink-0 text-[13px] text-muted">{suffix}</span>}
      </div>
      {hint && <div className="mt-1 text-[12px] text-muted">{hint}</div>}
    </div>
  )
}

/** Bottom sheet with a dimmed backdrop. Closes on backdrop tap and Escape. */
export function Sheet({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-40 flex flex-col justify-end">
      <div className="absolute inset-0 bg-[rgba(8,9,11,.6)]" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="sheet-in relative mx-auto max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-[26px] border-t border-border bg-sheet px-[18px] pt-2.5"
        style={{ paddingBottom: 'calc(20px + env(safe-area-inset-bottom))' }}
      >
        <div className="mx-auto mb-3.5 h-1 w-[38px] rounded-full bg-line" />
        {children}
      </div>
    </div>
  )
}

/** Small muted section label, sentence case. */
export function SectionLabel({ children }: { children: ReactNode }) {
  return <h2 className="mt-5 text-[13px] font-bold text-secondary">{children}</h2>
}
