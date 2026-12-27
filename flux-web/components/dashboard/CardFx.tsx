import { useEffect, useState } from 'react'
import { getExchangeRateForDate } from '@/actions/exchangeRates'
import { MoneyBox, RateStep } from '@/components/transactions/FxFields'
import { createClient } from '@/lib/supabase/client'
import { getMexicoNow } from '@/lib/utils'
import type { AccountWithBalance, CreditPayment } from '@/lib/types'

const round = (n: number, decimals: number) => Math.round(n * 10 ** decimals) / 10 ** decimals

// Paying a card from an account in another currency: how much leaves that account.
// `cardAmount` is what the card receives, in its own currency.
export function useCardFx(card: AccountWithBalance | null, source: AccountWithBalance | undefined, cardAmount: string, payment?: CreditPayment) {
  const cardCur = card?.currency ?? 'MXN'
  const srcCur = source?.currency ?? 'MXN'
  const cross = !!card && !!source && cardCur !== srcCur
  const pair = `${card?.id}:${source?.id}`

  const [auto, setAuto] = useState<{ pair: string; rate: number } | null>(null) // 1 source = rate card
  const [manual, setManual] = useState<{ pair: string; rate?: number; amount?: string } | null>(null)
  const [draft, setDraft] = useState<string | null>(null)

  useEffect(() => {
    if (!cross) return
    let stale = false
    const today = getMexicoNow().slice(0, 10)
    Promise.all([getExchangeRateForDate(srcCur, 'MXN', today), getExchangeRateForDate(cardCur, 'MXN', today)])
      .then(([from, to]) => { if (!stale && from && to) setAuto({ pair, rate: from / to }) })
    return () => { stale = true }
  }, [cross, pair, srcCur, cardCur])

  // Editing a registered payment: start from what actually left the account
  useEffect(() => {
    if (!card || !payment?.transaction_id) return
    let stale = false
    createClient().from('transactions').select('amount, account_id').eq('id', payment.transaction_id).single()
      .then(({ data }) => {
        if (!stale && data) setManual({ pair: `${card.id}:${data.account_id}`, amount: String(data.amount) })
      })
    return () => { stale = true }
  }, [card?.id, payment?.transaction_id]) // eslint-disable-line react-hooks/exhaustive-deps

  const own = manual?.pair === pair ? manual : null
  const amount = parseFloat(cardAmount) || 0
  const baseRate = own?.rate ?? (auto?.pair === pair ? auto.rate : null)
  const sourceValue = own?.amount ?? (amount && baseRate ? String(round(amount / baseRate, 2)) : '')
  const sourceAmount = parseFloat(sourceValue) || 0
  const rate = own?.amount !== undefined && amount && sourceAmount ? amount / sourceAmount : baseRate

  // Quote it as "1 strong = N" so the number is readable
  const sourceIsStrong = (rate ?? 1) >= 1
  const shown = rate ? round(sourceIsStrong ? rate : 1 / rate, 4) : null

  return {
    cross,
    sourceAmount,
    reset: () => { setManual(null); setDraft(null) },
    fields: cross && (
      <div className="space-y-2">
        <RateStep
          base={sourceIsStrong ? srcCur : cardCur}
          quote={sourceIsStrong ? cardCur : srcCur}
          value={draft ?? (shown ? String(shown) : '')}
          onChange={value => {
            setDraft(value)
            const n = parseFloat(value)
            if (n > 0) setManual({ pair, rate: sourceIsStrong ? n : 1 / n })
          }}
          onBlur={() => setDraft(null)}
          note={own ? 'Según tus datos' : shown ? 'Tasa de hoy' : 'Sin tasa: escribe el monto'}
          onReset={own ? () => setManual(null) : undefined}
        />
        <MoneyBox
          label={`Sale de ${source!.name}`}
          currency={srcCur}
          color="var(--f-text)"
          value={sourceValue}
          onChange={value => setManual({ pair, amount: value.replace(/[^0-9.]/g, '') })}
        />
      </div>
    ),
  }
}
