import { getExchangeRateForDate } from '@/actions/exchangeRates'

// What lands in the destination of an automatic transfer. null = same currency.
// `amount` is in the source account's currency.
export async function destinationAmount(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: any, amount: number, sourceId: string, destinationId: string, date: string,
): Promise<number | null> {
  const { data } = await db
    .from('accounts').select('id, currency, display_exchange_rate')
    .in('id', [sourceId, destinationId])
  const src = data?.find((a: { id: string }) => a.id === sourceId)
  const dst = data?.find((a: { id: string }) => a.id === destinationId)
  if (!src || !dst || src.currency === dst.currency) return null
  // Rates are stored against MXN, so go through it to cover any pair
  const [from, to] = await Promise.all([
    getExchangeRateForDate(src.currency, 'MXN', date),
    getExchangeRateForDate(dst.currency, 'MXN', date),
  ])
  const rate = (from ?? Number(src.display_exchange_rate ?? 1)) / (to ?? Number(dst.display_exchange_rate ?? 1))
  return Math.round(amount * rate * 100) / 100
}
