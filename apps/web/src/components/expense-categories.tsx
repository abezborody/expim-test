import { ArrowRight, ChevronRight } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from '@/components/ui/card'
import type { GroupBy, Summary } from '@/lib/api'
import { reportHref } from '@/lib/expense-links'
import type { Period } from '@/lib/period'

type CategoryMetric = 'commission' | 'logistics' | 'advertising'
type ExpenseMetric = CategoryMetric | 'expense_total'

const expenseCategories: { metric: CategoryMetric; label: string }[] = [
  { metric: 'commission', label: 'Комиссия' },
  { metric: 'logistics', label: 'Логистика' },
  { metric: 'advertising', label: 'Реклама' },
]

const wholeNumberFormat = new Intl.NumberFormat('ru-RU', {
  maximumFractionDigits: 0,
})

function formatBlockMoney(kopecks: number, fractionDigits: 0 | 2): string {
  const negative = kopecks < 0
  const absolute = BigInt(negative ? -kopecks : kopecks)
  const whole = absolute / 100n
  const fraction = absolute % 100n
  const wholeText = wholeNumberFormat
    .format(whole)
    .replace(/[\u00A0\u202F]/g, ' ')
  const amount =
    fractionDigits === 2
      ? `${wholeText},${fraction.toString().padStart(2, '0')}`
      : wholeText
  return `${negative ? '−' : ''}${amount} ₽`
}

function formatShare(amount: number, total: number): string {
  if (total <= 0 || amount <= 0) return '0,0%'
  const value = BigInt(amount)
  const base = BigInt(total)
  const scaled = value * 1000n
  if (scaled < base) return '<0,1%'
  const tenths = (scaled * 2n + base) / (base * 2n)
  const whole = tenths / 10n
  const fraction = tenths % 10n
  return `${whole.toString()},${fraction.toString()}%`
}

export function ExpenseCategories({
  summary,
  groupBy,
  period,
  onChangePeriod,
}: {
  summary: Summary
  groupBy: GroupBy
  period: Period
  onChangePeriod: () => void
}) {
  const rows = expenseCategories
    .map((category, order) => ({
      ...category,
      order,
      amount: summary.expenses[category.metric],
    }))
    .sort((a, b) => {
      if (a.amount !== b.amount) return b.amount > a.amount ? 1 : -1
      return a.order - b.order
    })

  const total = summary.expense_total
  const allZero =
    total === 0 && rows.every((row) => row.amount === 0)
  const hasAdjustments =
    !allZero && (total < 0 || rows.some((row) => row.amount < 0))
  const hasExpenses = total > 0 && !rows.some((row) => row.amount < 0)
  const noOperations = summary.sold_quantity === 0 && allZero
  const reportLabel =
    groupBy === 'product' ? 'Расходы по товарам' : 'Расходы по маркетплейсам'
  const fractionDigits: 0 | 2 =
    total % 100 !== 0 || rows.some((row) => row.amount % 100 !== 0) ? 2 : 0
  const money = (amount: number) => formatBlockMoney(amount, fractionDigits)

  const categoryHref = (metric: ExpenseMetric) =>
    reportHref(period, groupBy, metric)

  return (
    <Card
      role="region"
      aria-label="Расходы по категориям"
      className="gap-4 py-5 max-md:py-4"
    >
      <CardHeader className="gap-1 px-5 max-md:px-4">
        <h3 className="text-[17px] leading-6 font-semibold">
          Расходы по категориям
        </h3>
        <CardDescription className="text-[13px] leading-[18px]">
          За период · Доли от всех расходов
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 px-5 max-md:px-4">
        {noOperations ? (
          <div className="flex flex-col gap-3">
            <p className="text-[22px] leading-[30px] font-semibold tabular-nums">
              {money(total)}
            </p>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">
                За этот период расходов нет
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onChangePeriod}
              >
                Изменить период
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className="grid gap-1">
              <p className="text-[22px] leading-[30px] font-semibold tabular-nums">
                {money(total)}
              </p>
              {allZero ? (
                <p className="text-xs leading-[18px] text-muted-foreground">
                  За этот период расходов нет
                </p>
              ) : hasAdjustments ? (
                <p className="text-xs leading-[18px] text-muted-foreground">
                  Показаны суммы с учётом корректировок
                </p>
              ) : null}
            </div>
            <ul className="flex flex-col gap-3">
              {rows.map((row) => {
                const isLink = row.amount > 0
                const share = formatShare(row.amount, total)
                const barWidth = hasExpenses
                  ? `${(row.amount / total) * 100}%`
                  : undefined
                const content = (
                  <>
                    <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <span className="min-w-0 flex-1 basis-32 text-sm leading-5 font-medium wrap-anywhere group-hover:underline group-hover:underline-offset-4">
                        {row.label}
                      </span>
                      <span className="ml-auto flex shrink-0 items-baseline gap-2 tabular-nums">
                        <span className="text-sm leading-5 font-medium">
                          {money(row.amount)}
                        </span>
                        {hasExpenses && (
                          <span className="w-[58px] shrink-0 text-right text-sm leading-5 text-muted-foreground">
                            {share}
                          </span>
                        )}
                        {isLink && (
                          <ChevronRight
                            aria-hidden="true"
                            className="size-4 shrink-0 self-center text-muted-foreground transition-transform group-hover:translate-x-0.5"
                          />
                        )}
                      </span>
                    </span>
                    {hasExpenses && (
                      <span
                        aria-hidden="true"
                        className="block h-1.5 w-full overflow-hidden rounded-sm bg-secondary"
                      >
                        <span
                          className="block h-full rounded-sm bg-primary"
                          style={{ width: barWidth }}
                        />
                      </span>
                    )}
                    {isLink && (
                      <span className="sr-only">
                        {hasExpenses
                          ? 'от всех расходов, открыть отчёт'
                          : 'открыть отчёт'}
                      </span>
                    )}
                  </>
                )
                return (
                  <li key={row.metric} data-category={row.metric}>
                    {isLink ? (
                      <a
                        href={categoryHref(row.metric)}
                        className="group flex min-h-11 flex-col gap-2 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
                      >
                        {content}
                      </a>
                    ) : (
                      <div className="flex min-h-11 flex-col gap-2">
                        {content}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          </>
        )}
        {!noOperations && (
          <a
            href={reportHref(period, groupBy, 'expense_total')}
            className="flex min-h-11 items-center justify-between gap-2 rounded-md border-t pt-3 text-sm leading-5 font-medium text-primary outline-none hover:underline hover:underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
          >
            <span>{reportLabel}</span>
            <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
            <span className="sr-only"> — открыть отчёт по расходам</span>
          </a>
        )}
      </CardContent>
    </Card>
  )
}
