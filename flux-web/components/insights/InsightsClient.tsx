'use client'

import { useState, useMemo, useRef, useCallback, useEffect, useLayoutEffect } from 'react'
import { useRouter } from 'next/navigation'
import { formatCurrency, getCategoryDisplay, getColor, effectiveExpenseAmount } from '@/lib/utils'
import { MONTHS_ES } from '@/lib/constants'
import type { Transaction, Category } from '@/lib/types'
import { useCountUp, useAnimatedWidth } from '@/lib/hooks'

function AnimatedCurrency({ value, currency = 'MXN' }: { value: number; currency?: string }) {
  const animated = useCountUp(value)
  return (
    <span className="inline-flex items-baseline gap-0.5 max-w-full overflow-hidden">
      <span className="tabular-nums min-w-0 overflow-hidden">{formatCurrency(animated, currency)}</span>
      <span className="text-[10px] font-bold opacity-40 flex-shrink-0">{currency}</span>
    </span>
  )
}

function AnimatedBar({ pct, color }: { pct: number; color: string }) {
  const w = useAnimatedWidth(pct)
  return (
    <div
      className="h-full rounded-full"
      style={{ width: `${w}%`, background: color, transition: 'width 1500ms cubic-bezier(0.22,1,0.36,1)' }}
    />
  )
}

function FitText({ children, className, style }: { children: React.ReactNode; className?: string; style?: React.CSSProperties }) {
  const containerRef = useRef<HTMLSpanElement>(null)
  const textRef = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const c = containerRef.current
    const t = textRef.current
    if (!c || !t) return
    t.style.transform = 'scale(1)'
    const scale = Math.min(1, c.clientWidth / t.scrollWidth)
    t.style.transform = scale < 1 ? `scale(${scale})` : 'none'
    t.style.transformOrigin = 'left center'
  })
  return (
    <span ref={containerRef} className={`block w-full overflow-hidden ${className ?? ''}`} style={style}>
      <span ref={textRef} className="inline-block whitespace-nowrap">{children}</span>
    </span>
  )
}

function GrowBar({ target, color }: { target: number; color: string }) {
  const [h, setH] = useState(0)
  useEffect(() => {
    const id = setTimeout(() => setH(target), 100)
    return () => clearTimeout(id)
  }, [target])
  return (
    <div
      className="flex-1 rounded-t-[4px]"
      style={{ height: h, background: color, transition: 'height 1250ms cubic-bezier(0.22,1,0.36,1)' }}
    />
  )
}

interface MonthlyRow { year: number; month: number; income: number; expenses: number }

interface Props {
  transactions: Transaction[]
  categories: Category[]
  monthlySummary: MonthlyRow[]
  year: number
  month: number
  baseCurrency: string
}

// ── SVG Donut ──────────────────────────────────────────────────────────────────

function r4(n: number) { return Math.round(n * 10000) / 10000 }
function polarXY(cx: number, cy: number, r: number, angle: number) {
  return { x: r4(cx + r * Math.cos(angle)), y: r4(cy + r * Math.sin(angle)) }
}

function donutPath(cx: number, cy: number, R: number, r: number, start: number, end: number) {
  const s1 = polarXY(cx, cy, R, start)
  const e1 = polarXY(cx, cy, R, end)
  const s2 = polarXY(cx, cy, r, end)
  const e2 = polarXY(cx, cy, r, start)
  const large = end - start > Math.PI ? 1 : 0
  return `M ${s1.x} ${s1.y} A ${R} ${R} 0 ${large} 1 ${e1.x} ${e1.y} L ${s2.x} ${s2.y} A ${r} ${r} 0 ${large} 0 ${e2.x} ${e2.y} Z`
}

function DonutChart({ slices, currency, exiting }: { slices: Array<{ label: string; value: number; color: string; pct: number }>; currency: string; exiting?: boolean }) {
  const [hovered, setHovered] = useState<number | null>(null)
  const total = slices.reduce((s, d) => s + d.value, 0)
  if (total === 0) return null

  const cx = 100, cy = 100, R = 85, r = 62
  const GAP = 0.015
  let angle = -Math.PI / 2

  const paths = slices.map((s, i) => {
    const sweep = (s.value / total) * (2 * Math.PI) - GAP
    const start = angle + GAP / 2
    const end = start + sweep
    angle += (s.value / total) * (2 * Math.PI)
    return { ...s, path: donutPath(cx, cy, R, r, start, end), i }
  })

  const active = hovered !== null ? slices[hovered] : null

  return (
    <div className="flex flex-col items-center">
      <div className="relative w-[240px] h-[240px]">
        <svg
          viewBox="0 0 200 200"
          className={`w-full h-full donut-anim ${exiting ? 'donut-draw-out' : 'donut-draw-in'}`}
        >
          <g>
            {paths.map(p => (
              <path
                key={p.i}
                d={p.path}
                fill={p.color}
                opacity={hovered === null || hovered === p.i ? 1 : 0.35}
                className="cursor-pointer transition-opacity duration-150"
                onMouseEnter={() => setHovered(p.i)}
                onMouseLeave={() => setHovered(null)}
                onTouchStart={() => setHovered(p.i)}
                onTouchEnd={() => setHovered(null)}
              />
            ))}
          </g>
        </svg>
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="flex flex-col items-center gap-0.5" style={{ width: '120px' }}>
            {active ? (
              <>
                <p className="text-[12px] font-black text-center leading-tight w-full" style={{ color: active.color }}>{active.label}</p>
                <p className="text-[17px] font-black tabular-nums text-center w-full" style={{ color: 'var(--f-text)' }}>{formatCurrency(active.value, currency)}</p>
                <p className="text-[11px] font-black text-center" style={{ color: 'var(--f-text-3)' }}>{currency} · {active.pct.toFixed(1)}%</p>
              </>
            ) : (
              <>
                <p className="text-[11px] font-black tracking-[2px] uppercase text-center" style={{ color: 'var(--f-text-3)' }}>Total</p>
                <p className="text-[17px] font-black tabular-nums text-center w-full" style={{ color: 'var(--f-text)' }}>{formatCurrency(total, currency)}</p>
                <p className="text-[10px] font-bold opacity-40 text-center" style={{ color: 'var(--f-text)' }}>{currency}</p>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

// ── Main ───────────────────────────────────────────────────────────────────────

export default function InsightsClient({ transactions, categories, monthlySummary, year, month, baseCurrency }: Props) {
  const router = useRouter()
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerYear, setPickerYear] = useState(year)
  const [activeScreen, setActiveScreen] = useState(0)
  const [slideDir, setSlideDir] = useState<'right' | 'left' | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const catMap = useMemo(() => Object.fromEntries(categories.map(c => [c.id, c])), [categories])

  const now = new Date()
  const [displayMonth, setDisplayMonth] = useState(month)
  const [displayYear, setDisplayYear] = useState(year)

  useEffect(() => { setDisplayMonth(month); setDisplayYear(year) }, [month, year])

  const isCurrentMonth = displayYear === now.getFullYear() && displayMonth === (now.getMonth() + 1)
  const isDataStale = year !== displayYear || month !== displayMonth

  function navigate(dir: -1 | 1) {
    let m = displayMonth + dir, y = displayYear
    if (m < 1) { m = 12; y-- }
    if (m > 12) { m = 1; y++ }
    setSlideDir(dir === 1 ? 'right' : 'left')
    setDisplayMonth(m)
    setDisplayYear(y)
    router.push(`/insights?year=${y}&month=${m}`)
  }

  function navigatePicker(y: number, m: number) {
    const isFuture = y > displayYear || (y === displayYear && m > displayMonth)
    setSlideDir(isFuture ? 'right' : 'left')
    setDisplayMonth(m)
    setDisplayYear(y)
    router.push(`/insights?year=${y}&month=${m}`)
  }

  const handleScroll = useCallback(() => {
    if (!scrollRef.current) return
    const { scrollLeft, clientWidth } = scrollRef.current
    setActiveScreen(Math.round(scrollLeft / clientWidth))
  }, [])

  function scrollToScreen(screen: number) {
    if (!scrollRef.current) return
    scrollRef.current.scrollTo({ left: screen * scrollRef.current.clientWidth, behavior: 'smooth' })
  }

  useEffect(() => {
    const el = scrollRef.current
    if (!el || activeScreen === 0) return
    requestAnimationFrame(() => {
      el.scrollTo({ left: activeScreen * el.clientWidth, behavior: 'instant' })
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year, month])

  const { income, expenses } = useMemo(() => {
    let inc = 0, exp = 0
    for (const t of transactions) {
      if (t.type === 'TR-INGRESO') inc += Number(t.amount) * (t.exchange_rate ?? 1)
      else if (t.type === 'TR-GASTO') exp += effectiveExpenseAmount(t)
    }
    return { income: inc, expenses: exp }
  }, [transactions])

  const byCategory = useMemo(() => {
    const map: Record<string, number> = {}
    for (const t of transactions) {
      if (t.type === 'TR-GASTO' && t.category_id) {
        const eff = effectiveExpenseAmount(t)
        if (eff > 0) map[t.category_id] = (map[t.category_id] ?? 0) + eff
      }
    }
    return Object.entries(map)
      .sort((a, b) => b[1] - a[1])
      .map(([id, value]) => ({
        id, value,
        color: getColor(catMap[id]?.color_id ?? '').hex,
        pct: expenses > 0 ? (value / expenses) * 100 : 0,
        label: catMap[id]?.name ?? 'Otra',
      }))
  }, [transactions, expenses, catMap])

  // Categories tapped in the breakdown are left out of the donut, total and percentages
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const toggleHidden = (id: string) => setHidden(prev => {
    const next = new Set(prev)
    if (!next.delete(id)) next.add(id)
    return next
  })
  const hiddenInMonth = byCategory.filter(c => hidden.has(c.id))
  const visibleExpenses = expenses - hiddenInMonth.reduce((s, c) => s + c.value, 0)
  const pctOfVisible = (value: number) => (visibleExpenses > 0 ? (value / visibleExpenses) * 100 : 0)
  // All visible categories, so the donut total matches the breakdown
  const chartSlices = byCategory.filter(c => !hidden.has(c.id)).map(c => ({ ...c, pct: pctOfVisible(c.value) }))

  const last6 = useMemo(() => {
    const idx = monthlySummary.findIndex(r => r.year === year && r.month === month)
    const end = idx === -1 ? monthlySummary.length : idx + 1
    return monthlySummary.slice(Math.max(0, end - 6), end)
  }, [monthlySummary, year, month])
  const maxBar = Math.max(...last6.map(r => Math.max(r.income, r.expenses)), 1)

  return (
    <div className="min-h-screen" style={{ background: 'var(--f-bg)' }}>

      {/* Header */}
      <header
        className="sticky top-0 z-40 px-5 relative"
        style={{
          paddingTop: 'calc(1.25rem + var(--safe-top))',
          paddingBottom: '1rem',
          background: 'var(--f-bg-glass)',
          backdropFilter: 'blur(20px)',
          WebkitBackdropFilter: 'blur(20px)',
        }}
      >
        <div className="flex items-center justify-between">
          <button
            onClick={() => navigate(-1)}
            className="w-9 h-9 rounded-2xl flex items-center justify-center active:scale-90 transition-transform"
            style={{ background: 'var(--f-bg-input)' }}
          >
            <i className="fa-solid fa-chevron-left text-xs" style={{ color: 'var(--f-text)' }} />
          </button>
          <div className="text-center">
            <button
              onClick={() => { setPickerYear(displayYear); setPickerOpen(true) }}
              className="flex items-center gap-1.5 text-[19px] font-black capitalize"
              style={{ color: 'var(--f-text)' }}
            >
              {MONTHS_ES[displayMonth - 1]} {displayYear}
              <i className="fa-solid fa-chevron-down text-[12px]" style={{ color: 'var(--f-text-3)' }} />
            </button>
            {!isCurrentMonth && (
              <button onClick={() => router.push('/insights')} className="text-[15px] font-black tracking-[1.2px] block" style={{ color: 'var(--f-blue)' }}>
                Mes actual
              </button>
            )}
          </div>
          <button
            onClick={() => navigate(1)}
            disabled={isCurrentMonth}
            className="w-9 h-9 rounded-2xl flex items-center justify-center active:scale-90 transition-transform disabled:opacity-30"
            style={{ background: 'var(--f-bg-input)' }}
          >
            <i className="fa-solid fa-chevron-right text-xs" style={{ color: 'var(--f-text)' }} />
          </button>
        </div>

        {/* Month/Year Picker dropdown */}
        {pickerOpen && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setPickerOpen(false)} />
            <div
              className="absolute left-4 right-4 top-full mt-2 rounded-[20px] p-4 z-50"
              style={{ background: 'var(--f-sheet-bg)', border: '1px solid var(--f-line-strong)', boxShadow: 'var(--f-glow-shadow)' }}
            >
              <div className="flex items-center justify-between mb-3">
                <button
                  onClick={e => { e.stopPropagation(); setPickerYear(y => y - 1) }}
                  className="w-8 h-8 rounded-full flex items-center justify-center active:scale-90"
                  style={{ background: 'var(--f-bg-input)' }}
                >
                  <i className="fa-solid fa-chevron-left text-xs" style={{ color: 'var(--f-text)' }} />
                </button>
                <p className="text-[17px] font-black" style={{ color: 'var(--f-text)' }}>{pickerYear}</p>
                <button
                  onClick={e => { e.stopPropagation(); setPickerYear(y => y + 1) }}
                  disabled={pickerYear >= now.getFullYear()}
                  className="w-8 h-8 rounded-full flex items-center justify-center active:scale-90 disabled:opacity-30"
                  style={{ background: 'var(--f-bg-input)' }}
                >
                  <i className="fa-solid fa-chevron-right text-xs" style={{ color: 'var(--f-text)' }} />
                </button>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {MONTHS_ES.map((m, i) => {
                  const isSelected = pickerYear === displayYear && (i + 1) === displayMonth
                  const isFuture = pickerYear === now.getFullYear() && (i + 1) > now.getMonth() + 1
                  return (
                    <button
                      key={m}
                      disabled={isFuture}
                      onClick={e => {
                        e.stopPropagation()
                        navigatePicker(pickerYear, i + 1)
                        setPickerOpen(false)
                      }}
                      className="py-2 rounded-[10px] text-[13px] font-black capitalize transition-all"
                      style={{
                        background: isSelected ? 'var(--f-accent-bg)' : 'var(--f-bg-input)',
                        color: isSelected ? 'var(--f-blue)' : isFuture ? 'var(--f-text-4)' : 'var(--f-text-2)',
                        border: isSelected ? '1px solid var(--f-accent-border)' : '1px solid transparent',
                      }}
                    >
                      {m.slice(0, 3)}
                    </button>
                  )
                })}
              </div>
            </div>
          </>
        )}

        {/* Screen tabs */}
        <div className="flex gap-2 mt-3">
          {(['Categorías', 'Tendencia'] as const).map((label, i) => (
            <button
              key={label}
              onClick={() => scrollToScreen(i)}
              className="flex-1 py-2 rounded-[10px] text-[13px] font-black uppercase tracking-wide transition-all"
              style={{
                background: activeScreen === i ? 'var(--f-accent-bg)' : 'var(--f-bg-input)',
                color: activeScreen === i ? 'var(--f-blue)' : 'var(--f-text-3)',
                border: activeScreen === i ? '1px solid var(--f-accent-border)' : '1px solid transparent',
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      {/* Swipeable screens */}
      <div
        ref={scrollRef}
        className="flex overflow-x-auto"
        style={{
          scrollSnapType: 'x mandatory', scrollbarWidth: 'none', WebkitOverflowScrolling: 'touch',
          opacity: isDataStale ? 0.4 : 1,
          transition: 'opacity 0.2s ease',
          pointerEvents: isDataStale ? 'none' as const : undefined,
        }}
        onScroll={handleScroll}
      >

        {/* ── Screen 1: Gastos por categoría ── */}
        <div className="flex-shrink-0 w-full" style={{ scrollSnapAlign: 'start', overflow: 'hidden' }}>
        <div key={`cat-${year}-${month}`} className={`px-4 py-4 space-y-4 ${slideDir === 'right' ? 'animate-slide-from-right' : slideDir === 'left' ? 'animate-slide-from-left' : 'animate-fade-up'}`}>

          {/* Donut chart */}
          {byCategory.length > 0 ? (
            <div className="py-2 animate-scale-in">
              <p className="text-[12px] font-black tracking-[3px] uppercase mb-4 text-center" style={{ color: 'var(--f-text-3)' }}>
                Gastos por categoría
              </p>
              <DonutChart slices={chartSlices} currency={baseCurrency} exiting={isDataStale} />
            </div>
          ) : (
            <div className="rounded-[20px] p-10 text-center" style={{ background: 'var(--f-card-bg)', border: '1px solid var(--f-card-border)' }}>
              <i className="fa-solid fa-chart-pie text-4xl mb-3 block" style={{ color: 'var(--f-text-4)' }} />
              <p className="text-[15px] font-bold" style={{ color: 'var(--f-text-3)' }}>Sin gastos este mes</p>
            </div>
          )}

          {/* Category breakdown */}
          {byCategory.length > 0 && (
            <div className="rounded-[20px] p-5 animate-fade-up" style={{ background: 'var(--f-card-bg)', border: '1px solid var(--f-card-border)', animationDelay: '0.06s' }}>
              <div className="flex items-center justify-between mb-4">
                <p className="text-[12px] font-black tracking-[3px] uppercase" style={{ color: 'var(--f-text-3)' }}>
                  Desglose
                </p>
                {hiddenInMonth.length > 0 ? (
                  <button onClick={() => setHidden(new Set())} className="text-[13px] font-black" style={{ color: 'var(--f-blue)' }}>
                    Mostrar todas
                  </button>
                ) : (
                  <p className="text-[12px] font-medium" style={{ color: 'var(--f-text-4)' }}>Toca para ocultar</p>
                )}
              </div>
              <div className="space-y-4">
                {byCategory.map((item, i) => {
                  const d = getCategoryDisplay(catMap[item.id])
                  const isHidden = hidden.has(item.id)
                  const pct = isHidden ? 0 : pctOfVisible(item.value)
                  return (
                    <div key={item.id} className="animate-spring-in" style={{ animationDelay: `${i * 0.055}s` }}>
                      <button
                        type="button"
                        onClick={() => toggleHidden(item.id)}
                        aria-pressed={isHidden}
                        className="w-full text-left flex items-center gap-3 mb-2 transition-all active:scale-[0.98]"
                        style={{ opacity: isHidden ? 0.35 : 1 }}
                      >
                        <div className={`w-10 h-10 rounded-[12px] flex items-center justify-center flex-shrink-0 ${d.bg}`}>
                          <i className={`${isHidden ? 'fa-solid fa-eye-slash' : d.icon} ${d.color} text-sm`} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex justify-between items-baseline">
                            <span className="text-[17px] font-bold truncate" style={{ color: 'var(--f-text)' }}>{d.name}</span>
                            <span className="text-[17px] font-black tabular-nums ml-3 flex-shrink-0" style={{ color: 'var(--f-text)', textDecoration: isHidden ? 'line-through' : 'none' }}>
                              {formatCurrency(item.value, baseCurrency)} <span className="text-[10px] font-bold opacity-40">{baseCurrency}</span>
                            </span>
                          </div>
                          <div className="flex items-center gap-2 mt-1.5">
                            <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--f-bg-input)' }}>
                              <AnimatedBar pct={pct} color="var(--f-blue)" />
                            </div>
                            <span className="text-[13px] font-black tabular-nums flex-shrink-0" style={{ color: 'var(--f-blue)', minWidth: '2.5rem', textAlign: 'right' }}>
                              {pct.toFixed(0)}%
                            </span>
                          </div>
                        </div>
                      </button>
                      {i < byCategory.length - 1 && (
                        <div className="border-b" style={{ borderColor: 'var(--f-line-faint)', marginLeft: '52px' }} />
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )}
          <div className="h-24" />
        </div>{/* /inner animated wrapper */}
        </div>{/* /screen 1 */}

        {/* ── Screen 2: Tendencia ── */}
        <div className="flex-shrink-0 w-full" style={{ scrollSnapAlign: 'start', overflow: 'hidden' }}>
        <div key={`trend-${year}-${month}`} className={`px-4 py-4 space-y-4 ${slideDir === 'right' ? 'animate-slide-from-right' : slideDir === 'left' ? 'animate-slide-from-left' : 'animate-fade-up'}`}>

          {/* Income / Expense summary */}
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-[20px] p-4 animate-fade-up" style={{ background: 'var(--f-income-bg)', border: '1px solid var(--f-income-border)' }}>
              <p className="text-[11px] font-black tracking-[2px] uppercase mb-1" style={{ color: 'var(--f-income)', opacity: 0.7 }}>Ingresos</p>
              <FitText className="text-[22px] font-black tabular-nums leading-none" style={{ color: 'var(--f-income)' }}>
                +<AnimatedCurrency value={income} currency={baseCurrency} />
              </FitText>
            </div>
            <div className="rounded-[20px] p-4 animate-fade-up" style={{ background: 'var(--f-expense-bg)', border: '1px solid var(--f-expense-border)', animationDelay: '0.05s' }}>
              <p className="text-[11px] font-black tracking-[2px] uppercase mb-1" style={{ color: 'var(--f-expense)', opacity: 0.7 }}>Gastos</p>
              <FitText className="text-[22px] font-black tabular-nums leading-none" style={{ color: 'var(--f-expense)' }}>
                -<AnimatedCurrency value={expenses} currency={baseCurrency} />
              </FitText>
            </div>
          </div>

          {/* KPI strip */}
          {expenses > 0 && (() => {
            const now2 = new Date()
            const daysInMonth = new Date(now2.getFullYear(), now2.getMonth() + 1, 0).getDate()
            const daysPassed = isCurrentMonth ? now2.getDate() : daysInMonth
            const burnRate = daysPassed > 0 ? expenses / daysPassed : 0
            const netFlow = income - expenses
            const avgExpenses = monthlySummary.length > 0
              ? monthlySummary.reduce((s, r) => s + r.expenses, 0) / monthlySummary.length
              : expenses
            const saveRate = income > 0 ? Math.max(0, ((income - expenses) / income) * 100) : 0
            const codeTag = <span className="text-[11px] font-bold opacity-40 ml-0.5">{baseCurrency}</span>
            const kpis: { label: string; value: React.ReactNode; sub: string; color: string }[] = [
              { label: 'Tasa de Gasto',  value: <>{formatCurrency(burnRate, baseCurrency)}{codeTag}</>,                                              sub: 'por día',      color: 'var(--f-credit)'   },
              { label: 'Flujo Neto',     value: <>{netFlow >= 0 ? '+' : ''}{formatCurrency(netFlow, baseCurrency)}{codeTag}</>,                      sub: 'este mes',     color: netFlow >= 0 ? 'var(--f-income)' : 'var(--f-expense)' },
              { label: 'Prom. Mensual',  value: <>{formatCurrency(avgExpenses, baseCurrency)}{codeTag}</>,                                            sub: 'de gasto',     color: 'var(--f-transfer)' },
              { label: 'Tasa de Ahorro', value: `${saveRate.toFixed(0)}%`,                                                                            sub: 'de ingresos',  color: '#BF5AF2' },
            ]
            return (
              <div className="grid grid-cols-2 gap-2">
                {kpis.map((k, i) => (
                  <div key={k.label} className="rounded-[16px] px-4 py-2 animate-fade-up" style={{ background: 'var(--f-card-bg)', border: '1px solid var(--f-card-border)', animationDelay: `${0.06 + i * 0.04}s` }}>
                    <p className="text-[12px] font-black tracking-[2px] uppercase mt-0.5 mb-2" style={{ color: 'var(--f-text-3)' }}>{k.label}</p>
                    <FitText className="text-[21px] font-black tabular-nums leading-none" style={{ color: k.color }}>{k.value}</FitText>
                    <p className="text-[14px] font-black tracking-[0.5px] mt-0.5 mb-0" style={{ color: 'var(--f-text)' }}>{k.sub}</p>
                  </div>
                ))}
              </div>
            )
          })()}

          {/* 6-month trend bars */}
          {last6.length > 1 && (
            <div className="rounded-[20px] p-5 animate-fade-up" style={{ background: 'var(--f-card-bg)', border: '1px solid var(--f-card-border)', animationDelay: '0.08s' }}>
              <p className="text-[13px] font-black tracking-[3px] uppercase mb-5" style={{ color: 'var(--f-text-3)' }}>
                Tendencia
              </p>
              <div className="flex items-end justify-between gap-1.5" style={{ height: 100 }}>
                {last6.map((row, i) => {
                  const incH = Math.round((row.income / maxBar) * 92)
                  const expH = Math.round((row.expenses / maxBar) * 92)
                  const isCurrent = row.year === year && row.month === month
                  return (
                    <button
                      key={`${row.year}-${row.month}`}
                      type="button"
                      disabled={isCurrent}
                      onClick={() => navigatePicker(row.year, row.month)}
                      aria-label={`Ver ${MONTHS_ES[row.month - 1]} ${row.year}`}
                      className="flex-1 flex flex-col items-center gap-1 transition-transform enabled:cursor-pointer enabled:active:scale-95"
                    >
                      <div className="w-full flex items-end gap-0.5" style={{ height: 92 }}>
                        <GrowBar target={incH} color={isCurrent ? 'var(--f-income)' : 'rgba(48,209,88,0.35)'} />
                        <GrowBar target={expH} color={isCurrent ? 'var(--f-expense)' : 'rgba(255,69,58,0.35)'} />
                      </div>
                      <div className="text-center leading-none mt-1">
                        <p className="text-[10px] font-black uppercase" style={{ color: isCurrent ? 'var(--f-text)' : 'var(--f-text-4)' }}>
                          {MONTHS_ES[row.month - 1].slice(0, 3)}
                        </p>
                        <p className="text-[9px] font-semibold mt-[2px]" style={{ color: isCurrent ? 'var(--f-text-3)' : 'var(--f-text-4)' }}>
                          {row.year.toString().slice(2)}
                        </p>
                      </div>
                    </button>
                  )
                })}
              </div>
              <div className="flex gap-4 mt-3">
                <div className="flex items-center gap-1.5">
                  <div className="w-2 h-2 rounded-full" style={{ background: 'var(--f-income)' }} />
                  <span className="text-[12px] font-bold" style={{ color: 'var(--f-text-3)' }}>Ingresos</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <div className="w-2 h-2 rounded-full" style={{ background: 'var(--f-expense)' }} />
                  <span className="text-[12px] font-bold" style={{ color: 'var(--f-text-3)' }}>Gastos</span>
                </div>
              </div>
            </div>
          )}

          <div className="h-24" />
        </div>{/* /inner animated wrapper */}
        </div>{/* /screen 2 */}
      </div>{/* /scroll container */}
    </div>
  )
}
