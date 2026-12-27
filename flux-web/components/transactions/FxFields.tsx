import type { ReactNode } from 'react'
import type { AccountWithBalance } from '@/lib/types'

// One side of a money movement: the amount sits next to the account that sets its currency
export function MoneyBox({ label, currency, color, value, onChange, onBlur, accounts, accountId, onAccount, children }: {
  label: string
  currency: string
  color: string
  value: string
  onChange: (value: string) => void
  onBlur?: () => void
  accounts?: AccountWithBalance[]
  accountId?: string
  onAccount?: (id: string) => void
  children?: ReactNode
}) {
  return (
    <div className="rounded-[18px] px-4 py-3" style={{ background: 'var(--f-bg-input)', border: '1px solid var(--f-line)' }}>
      <p className="text-[11px] font-black tracking-[2px] uppercase" style={{ color: 'var(--f-text-3)' }}>{label}</p>
      <div className="flex items-center gap-2 mt-1">
        <input
          type="text"
          inputMode="decimal"
          aria-label={`${label} (${currency})`}
          value={value}
          onChange={e => onChange(e.target.value.replace(',', '.'))}
          onBlur={onBlur}
          placeholder="0.00"
          className="flex-1 min-w-0 bg-transparent border-none outline-none text-[32px] font-black tabular-nums"
          style={{ color: value ? color : 'var(--f-text-4)' }}
        />
        <span className="text-[13px] font-black flex-shrink-0" style={{ color: 'var(--f-text-3)' }}>{currency}</span>
      </div>
      {accounts && onAccount && (
        <select
          aria-label={`Cuenta: ${label}`}
          value={accountId}
          onChange={e => onAccount(e.target.value)}
          className="w-full mt-2 rounded-[12px] px-3 py-2.5 text-[15px] font-bold outline-none appearance-none"
          style={{ background: 'var(--f-bg-input)', border: '1px solid var(--f-line-strong)', color: 'var(--f-text)', colorScheme: 'dark' }}
        >
          <option value="">Seleccionar cuenta</option>
          {accounts.map(acc => (
            <option key={acc.id} value={acc.id}>{acc.name} · {acc.currency ?? 'MXN'}</option>
          ))}
        </select>
      )}
      {children}
    </div>
  )
}

// The exchange rate, written as a sentence so it doesn't read as another amount
export function RateStep({ base, quote, value, onChange, onBlur, note, onReset }: {
  base: string
  quote: string
  value: string
  onChange: (value: string) => void
  onBlur: () => void
  note: string
  onReset?: () => void
}) {
  return (
    <div className="ml-5 pl-4 py-1" style={{ borderLeft: '2px solid var(--f-line-strong)' }}>
      <label className="flex items-center gap-2 text-[14px] font-bold" style={{ color: 'var(--f-text-2)' }}>
        1 {base} =
        <input
          type="text"
          inputMode="decimal"
          aria-label={`Tipo de cambio: 1 ${base} en ${quote}`}
          value={value}
          onChange={e => onChange(e.target.value.replace(',', '.').replace(/[^0-9.]/g, ''))}
          onBlur={onBlur}
          className="w-[108px] h-10 rounded-[10px] bg-transparent text-center text-[15px] font-black tabular-nums outline-none"
          style={{ border: '1px dashed var(--f-line-strong)', color: 'var(--f-text)' }}
        />
        {quote}
      </label>
      <p className="text-[11px] font-semibold mt-1" style={{ color: 'var(--f-text-3)' }}>
        {note}
        {onReset && (
          <button type="button" onClick={onReset} className="ml-2 py-1 font-black" style={{ color: 'var(--f-blue)' }}>
            Usar tasa automática
          </button>
        )}
      </p>
    </div>
  )
}
