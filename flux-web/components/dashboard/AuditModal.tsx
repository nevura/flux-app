'use client'

import { useEffect, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { applyAdjustment, chargeScheduled } from '@/actions/config'
import { confirmTransaction } from '@/actions/transactions'
import { createClient } from '@/lib/supabase/client'
import { formatCurrency, formatDateShort, getPaymentMethod, getMexicoNow } from '@/lib/utils'
import { useBottomSheetSwipe } from '@/lib/hooks/useBottomSheetSwipe'
import { useBodyScrollLock } from '@/lib/hooks/useBodyScrollLock'
import type { AccountWithBalance } from '@/lib/types'

function evalMath(expr: string): number | null {
  const clean = expr.trim()
  if (!clean) return null
  if (!/^[0-9.+\-*/() ]+$/.test(clean)) return null
  try {
    const result = Function(`"use strict"; return (${clean})`)()
    return typeof result === 'number' && isFinite(result) ? result : null
  } catch {
    return null
  }
}

// Something Flux knows about that the bank may or may not show yet
interface PendingItem {
  id: string
  kind: 'unconfirmed' | 'scheduled' // unconfirmed is already in the balance, scheduled is not
  name: string
  date: string
  effects: Record<string, number> // account id → signed amount
}

const SCHEDULED_DAYS_AHEAD = 7

async function loadPending(accounts: AccountWithBalance[]): Promise<PendingItem[]> {
  const accountIds = accounts.map(a => a.id)
  const rateOf = (id: string) => accounts.find(a => a.id === id)?.display_exchange_rate ?? 1
  const supabase = createClient()
  const ids = accountIds.join(',')
  const touches = `account_id.in.(${ids}),destination_account_id.in.(${ids})`
  const limit = new Date(getMexicoNow().slice(0, 10) + 'T12:00:00Z')
  limit.setUTCDate(limit.getUTCDate() + SCHEDULED_DAYS_AHEAD)

  const [tx, sched] = await Promise.all([
    supabase.from('transactions')
      .select('id, concept, type, category_id, amount, adjustment, destination_amount, account_id, destination_account_id, transaction_date')
      .eq('is_validated', false).or(touches).order('transaction_date'),
    supabase.from('scheduled_transactions')
      .select('id, name, type, amount, account_id, destination_account_id, next_charge_date')
      .eq('status', 'ACTIVO').lte('next_charge_date', limit.toISOString().slice(0, 10))
      .or(touches).order('next_charge_date'),
  ])
  if (tx.error || sched.error) throw tx.error ?? sched.error

  const unconfirmed: PendingItem[] = (tx.data ?? [])
    // Past adjustments are unconfirmed too, but they already mirror the bank
    .filter(t => t.category_id !== 'CAT-AUDIT')
    .map(t => {
      const effects: Record<string, number> = { [t.account_id]: Number(t.adjustment) }
      if (t.type === 'TR-TRANSFER' && t.destination_account_id) {
        effects[t.destination_account_id] = Number(t.destination_amount ?? t.amount)
      }
      return { id: t.id, kind: 'unconfirmed' as const, name: t.concept, date: t.transaction_date, effects }
    })
    .filter(p => Object.values(p.effects).some(v => v !== 0))

  const scheduled: PendingItem[] = (sched.data ?? []).map(s => {
    const effects: Record<string, number> = {
      [s.account_id]: s.type === 'TR-INGRESO' ? Number(s.amount) : -Number(s.amount),
    }
    if (s.type === 'TR-TRANSFER' && s.destination_account_id) effects[s.destination_account_id] = Math.round(Number(s.amount) * rateOf(s.account_id) / rateOf(s.destination_account_id) * 100) / 100
    return { id: s.id, kind: 'scheduled' as const, name: s.name, date: s.next_charge_date, effects }
  })

  return [...unconfirmed, ...scheduled]
}

interface Props {
  accounts: AccountWithBalance[]
  onClose: () => void
}

export default function AuditModal({ accounts, onClose }: Props) {
  const [inputs, setInputs] = useState<Record<string, string>>({})
  const [isPending, startTransition] = useTransition()
  const [closing, setClosing] = useState(false)

  const [pending, setPending] = useState<PendingItem[] | null>(null)
  const [inBank, setInBank] = useState<Set<string>>(new Set())
  // Already saved in this session, so a retry after an error doesn't charge twice
  const [applied, setApplied] = useState<Set<string>>(new Set())

  useEffect(() => {
    loadPending(accounts)
      .then(setPending)
      .catch(() => toast.error('No se pudieron cargar los pendientes. Cierra e intenta de nuevo.'))
    // Load once per opening: accounts is a new array on every dashboard reload
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  function toggleInBank(id: string) {
    setInBank(prev => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }

  // What the bank should show if Flux is right: drop unconfirmed items the bank
  // doesn't have yet, add scheduled ones it already charged
  function expectedBalance(acc: AccountWithBalance): number {
    return (pending ?? []).reduce((sum, p) => {
      const effect = p.effects[acc.id] ?? 0
      if (p.kind === 'unconfirmed') return inBank.has(p.id) ? sum : sum - effect
      // Once registered it's part of acc.balance already
      return inBank.has(p.id) && !applied.has(p.id) ? sum + effect : sum
    }, acc.balance)
  }

  function handleClose() {
    if (closing) return
    setClosing(true)
    setTimeout(onClose, 260)
  }

  const { handleProps: swipeHandleProps, sheetStyle } = useBottomSheetSwipe(handleClose)
  useBodyScrollLock()

  function getComputed(accId: string, isTDC: boolean): number | null {
    const v = inputs[accId]
    if (!v) return null
    const raw = evalMath(v)
    if (raw === null) return null
    return isTDC ? -Math.abs(raw) : raw
  }

  function handleSubmit() {
    if (!pending) return
    startTransition(async () => {
      const toApply = accounts
        .map(acc => {
          const isTDC = acc.payment_method_id === 'MP-TDC'
          const computed = getComputed(acc.id, isTDC)
          if (computed === null) return null
          const delta = Math.round((computed - expectedBalance(acc)) * 100) / 100
          if (Math.abs(delta) < 0.01) return null
          return { acc, delta }
        })
        .filter(Boolean) as { acc: AccountWithBalance; delta: number }[]

      const toRegister = pending.filter(p => inBank.has(p.id) && !applied.has(p.id))

      if (toApply.length === 0 && toRegister.length === 0) {
        toast.info('Sin diferencias — ningún ajuste necesario')
        return
      }

      for (const p of toRegister) {
        const res = p.kind === 'scheduled' ? await chargeScheduled(p.id, false) : await confirmTransaction(p.id)
        if (res.error) { toast.error(`${p.name}: ${res.error}`); return }
        setApplied(prev => new Set(prev).add(p.id))
      }
      for (const { acc, delta } of toApply) {
        const res = await applyAdjustment(acc.id, acc.name, delta)
        if (res.error) { toast.error(`${acc.name}: ${res.error}`); return }
      }
      toast.success([
        toRegister.length && `${toRegister.length} movimiento(s) registrado(s)`,
        toApply.length && `${toApply.length} ajuste(s) aplicado(s)`,
      ].filter(Boolean).join(' · '))
      window.dispatchEvent(new CustomEvent('flux:refresh'))
      handleClose()
    })
  }

  return (
    <>
      <div
        className={`fixed inset-0 z-[60] ${closing ? 'animate-fade-out' : 'animate-fade-in'}`}
        style={{ background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(8px)' }}
        onClick={handleClose}
      />
      <div
        className={`fixed bottom-0 left-0 right-0 z-[60] ${closing ? 'animate-slide-down' : 'animate-slide-up'} flex flex-col mx-auto max-w-lg`}
        style={{
          maxHeight: '92dvh',
          background: 'var(--f-sheet-bg)',
          borderRadius: '28px 28px 0 0',
          border: '1px solid var(--f-line-strong)',
          borderBottom: 'none',
          boxShadow: 'var(--f-glow-shadow)',
          ...sheetStyle,
        }}
      >
        <div className="flex justify-center pt-3 pb-1 flex-shrink-0" {...swipeHandleProps}>
          <div className="w-10 h-1 rounded-full" style={{ background: 'var(--f-line-strong)' }} />
        </div>
        <div className="flex items-start justify-between px-5 py-3 flex-shrink-0" style={{ borderBottom: '1px solid var(--f-line)' }}>
          <div>
            <h2 className="text-[18px] font-black" style={{ color: 'var(--f-text)' }}>Auditoría de cuentas</h2>
            <p className="text-[13px] mt-0.5" style={{ color: 'var(--f-text-3)' }}>
              Ingresa el saldo real — soporta sumas: 500+200+800
            </p>
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0"
            style={{ background: 'var(--f-bg-input)' }}>
            <i className="fa-solid fa-xmark text-sm" style={{ color: 'var(--f-text)' }} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto no-scrollbar">
          <div className="px-5 py-4 space-y-3">
            {accounts.map(acc => {
              const isTDC = acc.payment_method_id === 'MP-TDC'
              const method = getPaymentMethod(acc.payment_method_id)
              const computed = getComputed(acc.id, isTDC)
              const delta = computed !== null ? computed - expectedBalance(acc) : null
              const items = (pending ?? []).filter(p => acc.id in p.effects)
              const hasChange = delta !== null && Math.abs(delta) >= 0.01

              return (
                <div
                  key={acc.id}
                  className="rounded-[16px] p-4"
                  style={{ background: 'var(--f-bg-input)', border: '1px solid var(--f-line-strong)' }}
                >
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <i className={`${method.icon} text-xs`} style={{ color: 'var(--f-text-3)' }} />
                      <p className="text-[15px] font-bold" style={{ color: 'var(--f-text)' }}>{acc.name}</p>
                      {isTDC && (
                        <span className="text-[11px] font-black px-1.5 py-0.5 rounded-full"
                          style={{ background: 'var(--f-expense-bg)', color: 'var(--f-expense)' }}>
                          Crédito
                        </span>
                      )}
                    </div>
                    <p className="text-[15px] font-black tabular-nums"
                      style={{ color: isTDC ? 'var(--f-expense)' : (acc.balance < 0 ? 'var(--f-expense)' : 'var(--f-text-2)') }}>
                      {isTDC ? `-${formatCurrency(Math.abs(acc.balance), acc.currency ?? 'MXN')}` : formatCurrency(acc.balance, acc.currency ?? 'MXN')}
                    </p>
                  </div>

                  {items.length > 0 && (
                    <div className="mb-3">
                      <p className="text-[13px] font-bold mb-1.5" style={{ color: 'var(--f-text-3)' }}>
                        ¿Ya aparece en tu banco?
                      </p>
                      <div className="space-y-1">
                        {items.map(p => {
                          const checked = inBank.has(p.id)
                          const effect = p.effects[acc.id]
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => toggleInBank(p.id)}
                              disabled={isPending || applied.has(p.id)}
                              aria-pressed={checked}
                              className="w-full flex items-center gap-2.5 text-left rounded-[10px] px-2.5 py-2 active:scale-[0.98] transition-transform"
                              style={{
                                background: checked ? 'var(--f-accent-bg)' : 'transparent',
                                border: `1px solid ${checked ? 'var(--f-accent-border)' : 'var(--f-line)'}`,
                              }}
                            >
                              <i className={checked ? 'fa-solid fa-square-check' : 'fa-regular fa-square'} style={{ color: checked ? 'var(--f-blue)' : 'var(--f-text-4)' }} />
                              <span className="flex-1 min-w-0">
                                <span className="block text-[14px] font-bold truncate" style={{ color: 'var(--f-text)' }}>{p.name}</span>
                                <span className="block text-[11px]" style={{ color: 'var(--f-text-3)' }}>
                                  {p.kind === 'scheduled' ? 'Programado' : 'Por confirmar'} · {formatDateShort(p.date.slice(0, 10) + 'T12:00:00')}
                                </span>
                              </span>
                              <span className="text-[14px] font-black tabular-nums flex-shrink-0" style={{ color: effect > 0 ? 'var(--f-income)' : 'var(--f-expense)' }}>
                                {effect > 0 ? '+' : ''}{formatCurrency(effect, acc.currency ?? 'MXN')}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                      <p className="text-[13px] font-bold mt-2" style={{ color: 'var(--f-text-3)' }}>
                        {isTDC ? 'Tu banco debería mostrar una deuda de' : 'Tu banco debería mostrar'}{' '}
                        <span className="tabular-nums" style={{ color: 'var(--f-text)' }}>
                          {formatCurrency(isTDC ? -expectedBalance(acc) : expectedBalance(acc), acc.currency ?? 'MXN')}
                        </span>
                      </p>
                    </div>
                  )}

                  <div className="relative">
                    {isTDC && (
                      <span
                        className="absolute left-3 top-1/2 -translate-y-1/2 text-[17px] font-black pointer-events-none select-none z-10"
                        style={{ color: 'var(--f-expense)' }}
                      >
                        −
                      </span>
                    )}
                    <input
                      value={inputs[acc.id] ?? ''}
                      onChange={e => setInputs(prev => ({ ...prev, [acc.id]: e.target.value }))}
                      placeholder={isTDC ? 'Deuda actual, ej: 5000+320' : 'Saldo real, ej: 1500+800'}
                      className="w-full rounded-[12px] py-2.5 pr-10 text-[16px] font-bold outline-none"
                      style={{
                        paddingLeft: isTDC ? '1.5rem' : '0.75rem',
                        background: isTDC ? 'var(--f-expense-bg)' : 'var(--f-bg-input)',
                        border: `1px solid ${hasChange
                          ? (delta! > 0 ? 'var(--f-income-border)' : 'var(--f-expense-border)')
                          : isTDC ? 'var(--f-expense-border)' : 'var(--f-line-strong)'}`,
                        color: 'var(--f-text)',
                      }}
                      inputMode="decimal"
                    />
                    {/* "+" button kept here intentionally — audit-only feature */}
                    <button
                      type="button"
                      onClick={() => setInputs(prev => ({ ...prev, [acc.id]: (prev[acc.id] ?? '') + '+' }))}
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-[8px] flex items-center justify-center text-[15px] font-black transition-all active:scale-90"
                      style={{ background: 'var(--f-bg-input)', color: 'var(--f-text-3)', border: '1px solid var(--f-line)' }}
                    >
                      +
                    </button>
                  </div>

                  {computed !== null && (
                    <div className="flex items-center justify-between mt-2.5">
                      <p className="text-[14px] font-bold" style={{ color: 'var(--f-text-3)' }}>
                        {isTDC ? 'Deuda real:' : 'Saldo real:'}{' '}
                        <span style={{ color: 'var(--f-text)' }}>{formatCurrency(Math.abs(computed), acc.currency ?? 'MXN')}</span>
                      </p>
                      {hasChange && (
                        <p className="text-[14px] font-black tabular-nums" style={{ color: delta! > 0 ? 'var(--f-income)' : 'var(--f-expense)' }}>
                          {delta! > 0 ? '+' : ''}{formatCurrency(delta!, acc.currency ?? 'MXN')}
                        </p>
                      )}
                      {!hasChange && (
                        <p className="text-[13px] font-bold" style={{ color: 'var(--f-income)' }}>
                          <i className="fa-solid fa-check mr-1" />Sin diferencia
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>

        <div
          className="px-5 py-4 flex-shrink-0"
          style={{
            borderTop: '1px solid var(--f-line)',
            paddingBottom: 'max(1.25rem, var(--safe-bottom))',
            background: 'var(--f-bg-elevated)',
          }}
        >
          <button
            onClick={handleSubmit}
            disabled={isPending || !pending}
            className="w-full py-4 rounded-[16px] text-white text-[17px] font-black transition-all active:scale-[0.98] disabled:opacity-50"
            style={{ background: 'var(--f-blue)', boxShadow: 'var(--f-shadow-accent)' }}
          >
            {isPending ? <i className="fa-solid fa-spinner fa-spin" /> : 'Aplicar ajustes'}
          </button>
        </div>
      </div>
    </>
  )
}
