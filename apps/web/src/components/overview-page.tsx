import { ExpenseCategories } from '@/components/expense-categories'
import { reportHref } from '@/lib/expense-links'
import { Fragment, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, ChevronRight, Info } from 'lucide-react'

import { SaleDetailsButton } from '@/components/sale-details-button'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { SalePanel } from '@/components/sale-panel'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import {
  fetchBreakdown,
  fetchOperations,
  fetchSummary,
  type BreakdownGroup,
  type GroupBy,
  type Operation,
  type Sale,
  type Summary,
} from '@/lib/api'
import {
  formatDate,
  formatMarketplace,
  formatMoney,
  formatSummaryMoney,
  formatPercent,
  formatQuantity,
} from '@/lib/format'
import { cn } from '@/lib/utils'
import type { Period } from '@/lib/period'

const queryOptions = {
  networkMode: 'always' as const,
  retry: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
}

type SortKey = 'profit' | 'expense_total' | 'margin_percent'
type SortDirection = 'asc' | 'desc'

interface SortState {
  key: SortKey
  direction: SortDirection
}

const DEFAULT_SORT: SortState = { key: 'profit', direction: 'desc' }

export type RankingMetric =
  | 'expense_total'
  | 'revenue'
  | 'profit'
  | 'margin_percent'

const rankingMetrics: { value: RankingMetric; label: string }[] = [
  { value: 'expense_total', label: 'Расходы' },
  { value: 'revenue', label: 'Выручка' },
  { value: 'profit', label: 'Прибыль' },
  { value: 'margin_percent', label: 'Маржа' },
]

const rankingMetricLabels: Record<RankingMetric, string> = {
  expense_total: 'Расходы',
  revenue: 'Выручка',
  profit: 'Прибыль',
  margin_percent: 'Маржа',
}

function groupMetricValue(
  group: BreakdownGroup,
  metric: RankingMetric,
): number | null {
  if (metric === 'margin_percent') {
    return group.metrics.margin_percent === null
      ? null
      : Number(group.metrics.margin_percent)
  }
  return group.metrics[metric]
}

function sortRankedGroups(
  groups: BreakdownGroup[],
  metric: RankingMetric,
): BreakdownGroup[] {
  return groups
    .map((group, index) => ({
      group,
      index,
      value: groupMetricValue(group, metric),
    }))
    .sort((left, right) => {
      if (left.value === null && right.value === null) {
        return left.index - right.index
      }
      if (left.value === null) return 1
      if (right.value === null) return -1
      if (left.value === right.value) return left.index - right.index
      return right.value - left.value
    })
    .map(({ group }) => group)
}

function formatGroupMetric(group: BreakdownGroup, metric: RankingMetric) {
  if (metric === 'margin_percent') {
    return formatPercent(group.metrics.margin_percent)
  }
  return formatMoney(group.metrics[metric])
}

function formatPeriodMetric(summary: Summary, metric: RankingMetric) {
  if (metric === 'margin_percent') {
    return formatPercent(summary.margin_percent)
  }
  return formatMoney(summary[metric])
}

function barGeometry(values: number[]) {
  const min = Math.min(0, ...values)
  const max = Math.max(0, ...values)
  const range = max - min
  return {
    range,
    zero: range === 0 ? 0 : ((0 - min) / range) * 100,
  }
}

const sortLabels: Record<SortKey, string> = {
  profit: 'прибыль',
  expense_total: 'расходы',
  margin_percent: 'маржа',
}

const sortColumnLabels: Record<SortKey, string> = {
  profit: 'прибыли',
  expense_total: 'расходам',
  margin_percent: 'марже',
}

const directionLabels: Record<SortDirection, string> = {
  asc: 'по возрастанию',
  desc: 'по убыванию',
}

function compareValues(left: number, right: number): number {
  return left < right ? -1 : left > right ? 1 : 0
}

function sortGroups(groups: BreakdownGroup[], sort: SortState): BreakdownGroup[] {
  return groups
    .map((group, index) => ({ group, index }))
    .sort((left, right) => {
      let result: number
      if (sort.key === 'margin_percent') {
        const leftMargin = left.group.metrics.margin_percent
        const rightMargin = right.group.metrics.margin_percent
        if (leftMargin === null && rightMargin === null) return left.index - right.index
        if (leftMargin === null) return 1
        if (rightMargin === null) return -1
        result = compareValues(Number(leftMargin), Number(rightMargin))
      } else {
        result = compareValues(
          left.group.metrics[sort.key],
          right.group.metrics[sort.key],
        )
      }
      if (result === 0) return left.index - right.index
      return sort.direction === 'desc' ? -result : result
    })
    .map(({ group }) => group)
}

const summaryGrid = 'grid grid-cols-2 gap-3 @min-[900px]/main:grid-cols-5 md:gap-4'

function SummaryCard({
  title,
  value,
  onClick,
}: {
  title: string
  value: number | string
  onClick?: () => void
}) {
  const [dismissed, setDismissed] = useState(false)
  const label = typeof value === 'number' ? formatSummaryMoney(value) : value
  const exact = typeof value === 'number' ? formatMoney(value) : value
  const compact = label !== exact
  const content = (
    <>
      <div className={cn('text-sm font-medium text-muted-foreground', compact && 'pr-5')}>{title}</div>
      <div className={cn(
        'font-semibold tabular-nums wrap-anywhere',
        label.length > 12 ? 'text-[clamp(0.875rem,12cqi,1.5rem)]' :
          label.length > 9 ? 'text-[clamp(1rem,14cqi,1.5rem)]' : 'text-2xl',
      )}>{label}</div>
    </>
  )
  const layout = '@container flex h-full w-full flex-col gap-3 px-4 py-4 md:px-5 md:py-5'
  return (
    <Card
      role={onClick ? undefined : 'group'}
      aria-label={onClick ? undefined : title}
      className="group/summary relative min-w-0 gap-0 p-0"
      onMouseEnter={() => setDismissed(false)}
    >
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          className={cn(layout, 'rounded-xl text-left transition-colors outline-none hover:bg-accent/40 focus-visible:ring-[3px] focus-visible:ring-ring/50')}
        >
          {content}
        </button>
      ) : <div className={layout}>{content}</div>}
      {compact && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Точная сумма, ${title} — ${exact}`}
          className="absolute top-2 right-1 text-muted-foreground md:top-3 md:right-2"
          onClick={(event) => {
            event.currentTarget.focus()
            setDismissed(false)
          }}
          onFocus={() => setDismissed(false)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setDismissed(true)
          }}
        >
          <Info />
        </Button>
      )}
      {compact && !dismissed && (
        <span role="tooltip" className="pointer-events-none absolute top-full inset-x-0 z-10 hidden rounded-md bg-foreground px-1 py-2 text-center text-sm text-background shadow-md group-hover/summary:block group-focus-within/summary:block">
          {exact}
        </span>
      )}
    </Card>
  )
}

const previewSize = 5

function ExpandGroups({ count, expanded, onChange }: {
  count: number
  expanded: boolean
  onChange: (expanded: boolean) => void
}) {
  if (count <= previewSize) return null
  return (
    <Button variant="outline" size="sm" aria-expanded={expanded} onClick={() => onChange(!expanded)}>
      {expanded ? 'Свернуть' : `Показать все (${count})`}
    </Button>
  )
}

function segmentColor(index: number) {
  return index === 0 ? 'var(--primary)' : `oklch(68% 0.14 ${(180 + (index - 1) * 137.5) % 360})`
}

function distribution(values: number[], total: number) {
  let end = 0
  const stops = values.map((value, index) => {
    const start = end
    end += (value / total) * 100
    return `${segmentColor(index)} ${start}% ${end}%`
  })
  return `conic-gradient(${stops.join(', ')})`
}

function MarginRings({ rows, expanded, groupLink }: {
  rows: BreakdownGroup[]
  expanded: boolean
  groupLink: (group: BreakdownGroup) => string
}) {
  const scale = rows.reduce((max, group) => {
    const margin = groupMetricValue(group, 'margin_percent')
    return Math.max(max, Math.abs(margin ?? 0))
  }, 100)

  return (
    <div className="grid gap-5">
      <ol className="flex flex-wrap justify-center gap-y-6">
        {(expanded ? rows : rows.slice(0, previewSize)).map((group) => {
          const margin = groupMetricValue(group, 'margin_percent')
          const loss = margin !== null && margin < 0
          const color = loss ? 'var(--destructive)' : 'var(--primary)'
          const arc = (Math.abs(margin ?? 0) / scale) * 100
          return (
            <li key={groupKey(group)} className="grid w-1/2 min-w-32 justify-items-center gap-3">
              <div
                className={cn(
                  'grid aspect-square w-[90%] max-w-44 place-items-center rounded-full',
                  margin === null && 'border-2 border-dashed border-muted-foreground/40',
                )}
                style={margin === null ? undefined : {
                  backgroundImage: `conic-gradient(${color} ${arc}%, var(--muted) 0)`,
                }}
              >
                <span className={cn(
                  'grid aspect-square w-[78%] place-items-center rounded-full bg-card text-center text-base font-semibold tabular-nums wrap-anywhere md:text-lg',
                  loss && 'text-destructive',
                )}>
                  {formatPercent(group.metrics.margin_percent)}
                </span>
              </div>
              <a href={groupLink(group)} className="text-center text-sm font-medium wrap-anywhere underline-offset-4 hover:underline focus-visible:ring-2">{group.name}</a>
            </li>
          )
        })}
      </ol>
      {scale > 100 && (
        <p className="text-center text-xs text-muted-foreground">
          Полный круг соответствует {scale.toLocaleString('ru-RU')}% по модулю
        </p>
      )}
    </div>
  )
}

function RankingCard({
  period,
  groups,
  groupBy,
  metric,
  onMetricChange,
  summary,
}: {
  period: Period
  groups: BreakdownGroup[]
  groupBy: GroupBy
  metric: RankingMetric
  onMetricChange: (metric: RankingMetric) => void
  summary: Summary
}) {
  const [expanded, setExpanded] = useState(false)
  const rows = sortRankedGroups(groups, metric)
  const groupLink = (group: BreakdownGroup) => reportHref(period, groupBy, 'expense_total', group.key)
  const visible = expanded ? rows : rows.slice(0, previewSize)
  const values = rows
    .map((group) => groupMetricValue(group, metric))
    .filter((value): value is number => value !== null)
  const { range, zero } = barGeometry(values)
  const total = metric === 'margin_percent' ? 0 : summary[metric]
  const showRing = total > 0 && values.length > 0 && values.every(value => value >= 0)
  const segments = showRing ? values.slice(0, previewSize) : []
  const remaining = showRing ? total - segments.reduce((sum, value) => sum + value, 0) : 0
  if (showRing && rows.length > previewSize) segments.push(remaining)
  const expenseMax = groups.reduce(
    (max, group) => Math.max(max, group.metrics.expense_total),
    0,
  )
  const expenseLeaders =
    expenseMax > 0
      ? groups.filter((group) => group.metrics.expense_total === expenseMax)
      : []
  const leaderNames = expenseLeaders.slice(0, previewSize).map(group => group.name).join(', ')
  const extraLeaders = expenseLeaders.length - previewSize
  const leader =
    expenseLeaders.length > 0
      ? `${leaderNames}${extraLeaders > 0 ? ` и ещё ${extraLeaders}` : ''} — ${formatMoney(expenseMax)}`
      : '—'
  const groupLabel = groupBy === 'product' ? 'Товары' : 'Маркетплейсы'

  return (
    <Card role="region" aria-label="Аналитика за период">
      <CardHeader className="gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="grid gap-1">
            <h3 className="font-semibold">{rankingMetricLabels[metric]}</h3>
            <CardDescription>{groupLabel}</CardDescription>
          </div>
          <ToggleGroup
            type="single"
            value={metric}
            onValueChange={(value) => {
              if (rankingMetrics.some((item) => item.value === value)) {
                onMetricChange(value as RankingMetric)
              }
            }}
            variant="outline"
            aria-label="Показатель аналитики"
            className="max-w-full flex-wrap"
          >
            {rankingMetrics.map((item) => (
              <ToggleGroupItem key={item.value} value={item.value} className="max-md:px-1.5 max-md:text-xs">
                {item.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <p className="rounded-lg bg-muted px-3 py-2 text-sm wrap-anywhere text-muted-foreground">
          Лидер по расходам:{' '}
          <span className="font-medium text-foreground">{leader}</span>
        </p>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col justify-center gap-4">
        {rows.length === 0 ? (
          <p className="flex min-h-[120px] items-center justify-center text-sm text-muted-foreground">
            Нет данных за период
          </p>
        ) : metric === 'margin_percent' ? (
          <MarginRings groupLink={groupLink} rows={rows} expanded={expanded} />
        ) : showRing ? (
          <div className="flex flex-col items-center justify-center gap-6">
            <div
              className="grid size-[174px] place-items-center md:size-64 rounded-full"
              style={{ backgroundImage: distribution(segments, total) }}
            >
              <div className="grid size-32 content-center md:size-44 gap-1 rounded-full bg-card px-2 text-center">
                <span className="text-xs text-muted-foreground">Итого за период</span>
                <span className="wrap-anywhere text-lg font-semibold tabular-nums">
                  {formatPeriodMetric(summary, metric)}
                </span>
              </div>
            </div>
            <ol className="w-full min-w-0 divide-y">
              {visible.map((group, index) => (
                <li key={groupKey(group)} className="flex items-center gap-2 py-3 text-sm">
                  <span aria-hidden="true" className="size-3 shrink-0 rounded-full" style={{ backgroundColor: segmentColor(Math.min(index, previewSize)) }} />
                  <a href={groupLink(group)} className="flex-1 wrap-anywhere underline-offset-4 hover:underline focus-visible:ring-2">{group.name}</a>
                  <span className="wrap-anywhere text-right font-semibold tabular-nums">
                    {formatGroupMetric(group, metric)}
                  </span>
                </li>
              ))}
              {rows.length > previewSize && !expanded && (
                <li className="flex items-center gap-2 py-3 text-sm">
                  <span aria-hidden="true" className="size-3 shrink-0 rounded-full" style={{ backgroundColor: segmentColor(previewSize) }} />
                  <span className="flex-1">Другие ({rows.length - previewSize})</span>
                  <span className="text-right font-semibold tabular-nums">{formatMoney(remaining)}</span>
                </li>
              )}
            </ol>
          </div>
        ) : (
          <ol className="flex flex-col gap-4">
            {visible.map((group) => {
              const value = groupMetricValue(group, metric)
              const label = formatGroupMetric(group, metric)
              const barLeft =
                value === null || range === 0
                  ? zero
                  : value >= 0
                    ? zero
                    : zero - (Math.abs(value) / range) * 100
              const barWidth =
                value === null || range === 0
                  ? 0
                  : (Math.abs(value) / range) * 100
              return (
                <li key={groupKey(group)} className="grid gap-1.5">
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <a href={groupLink(group)} className="min-w-0 wrap-anywhere font-medium underline-offset-4 hover:underline focus-visible:ring-2">{group.name}</a>
                    <span className="shrink-0 tabular-nums">{label}</span>
                  </div>
                  <div
                    className="relative h-3 overflow-hidden rounded-sm bg-muted"
                    aria-hidden="true"
                  >
                    <span
                      data-zero-axis="true"
                      className="absolute inset-y-0 w-px bg-foreground/30"
                      style={{ left: `${zero}%` }}
                    />
                    {value !== null && value !== 0 && range > 0 && (
                      <span
                        data-bar-sign={value < 0 ? 'negative' : 'positive'}
                        className={cn(
                          'absolute inset-y-0 rounded-sm',
                          value < 0 ? 'bg-destructive' : 'bg-primary',
                        )}
                        style={{
                          left: `${barLeft}%`,
                          width: `${barWidth}%`,
                        }}
                      />
                    )}
                  </div>
                </li>
              )
            })}
          </ol>
        )}
        <ExpandGroups count={rows.length} expanded={expanded} onChange={setExpanded} />
        {!showRing && (
          <div className="flex items-baseline justify-between gap-3 border-t pt-3 text-sm font-medium">
            <span>Итого за период</span>
            <span className="tabular-nums">{formatPeriodMetric(summary, metric)}</span>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function SortableHead({
  label,
  sortKey,
  sort,
  onSort,
}: {
  label: string
  sortKey: SortKey
  sort: SortState
  onSort: (key: SortKey) => void
}) {
  const active = sort.key === sortKey
  const ariaSort = active
    ? sort.direction === 'asc'
      ? 'ascending'
      : 'descending'
    : 'none'

  return (
    <TableHead className="text-right" aria-sort={ariaSort}>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="-mr-2 h-8 px-2 font-medium"
        aria-label={`Сортировать по ${sortColumnLabels[sortKey]}`}
        onClick={() => onSort(sortKey)}
      >
        {label}
        {active &&
          (sort.direction === 'desc' ? (
            <ArrowDown aria-hidden="true" className="size-4" />
          ) : (
            <ArrowUp aria-hidden="true" className="size-4" />
          ))}
      </Button>
    </TableHead>
  )
}

function groupKey(group: BreakdownGroup) {
  return `${typeof group.key}-${String(group.key)}`
}

function groupSales(
  group: BreakdownGroup,
  operations: Operation[] | undefined,
): Sale[] {
  const saleIds = new Set(group.sale_ids)
  return (operations ?? []).filter(
    (operation): operation is Sale =>
      operation.kind === 'sale' && saleIds.has(operation.id),
  )
}

function GroupSaleRow({
  sale,
  groupName,
  onOpenSale,
}: {
  sale: Sale
  groupName: string
  onOpenSale: (saleId: number, trigger: HTMLElement) => void
}) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const openSale = () => {
    if (triggerRef.current) onOpenSale(sale.id, triggerRef.current)
  }

  return (
    <div
      className="grid cursor-pointer grid-cols-[7rem_6rem_1fr_1fr_1fr] items-center gap-2 border-b px-2 py-1.5 text-sm last:border-b-0 hover:bg-muted/60"
      onClick={openSale}
    >
      <span>{formatDate(sale.date)}</span>
      <span>
        <SaleDetailsButton
          ref={triggerRef}
          sale={sale}
          subject={groupName}
          onOpen={openSale}
        />
      </span>
      <span className="text-right tabular-nums">
        {formatQuantity(sale.quantity)}
      </span>
      <span className="text-right tabular-nums">
        {formatMoney(sale.unit_price)}
      </span>
      <span>{formatMarketplace(sale.marketplace)}</span>
    </div>
  )
}

function BreakdownTable({
  groups,
  summary,
  groupBy,
  sort,
  onSort,
  period,
  onOpenSale,
}: {
  groups: BreakdownGroup[]
  summary: Summary
  groupBy: GroupBy
  sort: SortState
  onSort: (key: SortKey) => void
  period: Period
  onOpenSale: (saleId: number, trigger: HTMLElement) => void
}) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const rows = sortGroups(groups, sort)
  const hasExpanded = expanded.size > 0
  const operations = useQuery({
    queryKey: [
      'operations',
      { date_from: period.from, date_to: period.to },
    ],
    queryFn: ({ signal }) =>
      fetchOperations(period.from, period.to, { signal }),
    enabled: hasExpanded,
    ...queryOptions,
  })

  const toggleGroup = (key: string) => {
    setExpanded((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  return (
    <Card>
      <CardHeader>
        <h2 className="text-lg font-semibold">
          {groupBy === 'product' ? 'Отчет по товарам' : 'Отчет по площадкам'}
        </h2>
        <CardDescription>Раскройте строку, чтобы посмотреть продажи.</CardDescription>
      </CardHeader>
      <CardContent>
        <span className="sr-only" aria-live="polite">
          {`Сортировка: ${sortLabels[sort.key]}, ${directionLabels[sort.direction]}`}
        </span>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{groupBy === 'product' ? 'Товар' : 'Площадка'}</TableHead>
              <TableHead className="text-right">Выручка</TableHead>
              <TableHead className="text-right">Себестоимость</TableHead>
              <SortableHead
                label="Расходы"
                sortKey="expense_total"
                sort={sort}
                onSort={onSort}
              />
              <SortableHead
                label="Прибыль"
                sortKey="profit"
                sort={sort}
                onSort={onSort}
              />
              <SortableHead
                label="Маржа"
                sortKey="margin_percent"
                sort={sort}
                onSort={onSort}
              />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((group) => {
              const key = groupKey(group)
              const open = expanded.has(key)
              const contentId = `breakdown-sales-${key}`
              const sales = open ? groupSales(group, operations.data) : []
              return (
                <Fragment key={key}>
                  <TableRow>
                    <TableCell>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="-ml-3 h-auto max-w-full items-center gap-1.5 whitespace-normal px-3 py-1.5 text-left"
                        aria-label={`Продажи группы ${group.name}`}
                        aria-expanded={open}
                        aria-controls={contentId}
                        onClick={() => toggleGroup(key)}
                      >
                        <ChevronRight
                          aria-hidden="true"
                          className={
                            open
                              ? 'size-4 rotate-90 transition-transform'
                              : 'size-4 transition-transform'
                          }
                        />
                        <span className="font-medium">{group.name}</span>
                      </Button>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatMoney(group.metrics.revenue)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatMoney(group.metrics.cost)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      <a className="underline decoration-dotted underline-offset-4" href={reportHref(period, groupBy, 'expense_total', group.key)}>
                        {formatMoney(group.metrics.expense_total)}
                      </a>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatMoney(group.metrics.profit)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatPercent(group.metrics.margin_percent)}
                    </TableCell>
                  </TableRow>
                  {open && (
                    <TableRow id={contentId} className="hover:bg-transparent">
                      <TableCell colSpan={6} className="bg-muted/40">
                        {operations.isPending ? (
                          <p
                            role="status"
                            className="py-2 text-sm text-muted-foreground"
                          >
                            Загрузка продаж…
                          </p>
                        ) : operations.isError ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 py-2">
                            <p role="alert" className="text-sm text-destructive">
                              Не удалось загрузить продажи
                            </p>
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              disabled={operations.isFetching}
                              onClick={() => void operations.refetch()}
                            >
                              Повторить
                            </Button>
                          </div>
                        ) : sales.length === 0 ? (
                          <p className="py-2 text-sm text-muted-foreground">
                            В группе нет продаж
                          </p>
                        ) : (
                          <div className="flex flex-col gap-1 py-1">
                            <div className="grid grid-cols-[7rem_6rem_1fr_1fr_1fr] gap-2 px-2 text-xs font-medium text-muted-foreground">
                              <span>Дата</span>
                              <span />
                              <span className="text-right">Количество</span>
                              <span className="text-right">Цена</span>
                              <span>Площадка</span>
                            </div>
                            {sales.map((sale) => (
                              <GroupSaleRow
                                key={`sale-${sale.id}`}
                                sale={sale}
                                groupName={group.name}
                                onOpenSale={onOpenSale}
                              />
                            ))}
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              )
            })}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell className="font-medium">Итого</TableCell>
              <TableCell className="text-right tabular-nums">
                {formatMoney(summary.revenue)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {formatMoney(summary.cost)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {formatMoney(summary.expense_total)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {formatMoney(summary.profit)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {formatPercent(summary.margin_percent)}
              </TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </CardContent>
    </Card>
  )
}

function LoadingOverview() {
  return (
    <div className="flex flex-col gap-4 md:gap-6" aria-busy="true">
      <p role="status" className="sr-only">
        Загрузка обзора…
      </p>
      <div className={summaryGrid}>
        {Array.from({ length: 5 }, (_, index) => (
          <Card key={index} className="gap-3 py-4 md:py-5">
            <CardHeader className="px-4 md:px-5">
              <Skeleton className="h-4 w-24" />
            </CardHeader>
            <CardContent className="grid gap-2 px-4 md:px-5">
              <Skeleton className="h-8 w-full max-w-28" />
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader>
          <Skeleton className="h-5 w-48" />
        </CardHeader>
        <CardContent>
          <p className="font-semibold">Расходы по категориям</p>
          <Skeleton className="my-4 h-8 w-32" />
          {[0, 1, 2].map(index => <Skeleton key={index} className="mt-3 h-11 w-full" />)}
        </CardContent>
      </Card>
    </div>
  )
}

function LoadingBreakdown() {
  return (
    <div className="flex flex-col gap-4 md:gap-6" aria-busy="true">
      <p role="status" className="sr-only">
        Загрузка разбивки…
      </p>
      <Card>
        <CardHeader>
          <Skeleton className="h-5 w-48" />
        </CardHeader>
        <CardContent className="grid gap-3">
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
        </CardContent>
      </Card>
    </div>
  )
}

export function OverviewPage({
  period,
  groupBy,
  rankingMetric,
  onGroupByChange,
  onRankingMetricChange,
  onOpenInventory,
}: {
  period: Period
  groupBy: GroupBy
  rankingMetric: RankingMetric
  onGroupByChange: (groupBy: GroupBy) => void
  onRankingMetricChange: (metric: RankingMetric) => void
  onOpenInventory: () => void
}) {
  const [sort, setSort] = useState<SortState>(DEFAULT_SORT)
  const [selectedSaleId, setSelectedSaleId] = useState<number | null>(null)
  const [panelOpen, setPanelOpen] = useState(false)
  const returnFocusRef = useRef<HTMLElement | null>(null)

  const summary = useQuery({
    queryKey: ['summary', { date_from: period.from, date_to: period.to }],
    queryFn: ({ signal }) => fetchSummary(period, { signal }),
    ...queryOptions,
  })
  const breakdown = useQuery({
    queryKey: [
      'breakdown',
      { date_from: period.from, date_to: period.to, group_by: groupBy },
    ],
    queryFn: ({ signal }) => fetchBreakdown(period, groupBy, { signal }),
    ...queryOptions,
  })

  if (summary.isPending) {
    return <LoadingOverview />
  }

  if (summary.isError) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Финансовый обзор</CardTitle>
          <CardDescription>Не удалось загрузить обзор</CardDescription>
        </CardHeader>
        <CardContent>
          <p role="alert" className="mb-4 text-sm text-destructive">
            Проверьте период и подключение к API, затем попробуйте ещё раз.
          </p>
          <Button
            disabled={summary.isFetching}
            onClick={() => {
              void summary.refetch()
              if (breakdown.isError) void breakdown.refetch()
            }}
          >
            Повторить
          </Button>
        </CardContent>
      </Card>
    )
  }

  const data = summary.data
  const groupTotal = breakdown.data?.reduce((sum, group) => sum + group.metrics.expense_total, 0)
  const categoryTotal = Object.values(data.expenses).reduce((sum, amount) => sum + amount, 0)
  const difference = data.expense_total - (
    categoryTotal !== data.expense_total ? categoryTotal : groupTotal ?? data.expense_total
  )

  const handleSort = (key: SortKey) => {
    setSort((current) =>
      current.key === key
        ? {
            key,
            direction: current.direction === 'desc' ? 'asc' : 'desc',
          }
        : { key, direction: 'desc' },
    )
  }

  return (
    <div className="flex flex-col gap-4 md:gap-6">
      <section
        aria-label="Показатели за период"
        className={summaryGrid}
      >
        <h2 className="col-span-full text-lg font-semibold">Показатели за период</h2>
        <SummaryCard title="Выручка" value={data.revenue} />
        <SummaryCard title="Расходы" value={data.expense_total} />
        <SummaryCard title="Прибыль" value={data.profit} />
        <SummaryCard title="Маржинальность" value={formatPercent(data.margin_percent)} />
        <SummaryCard
          title="В товарах"
          value={data.stock_value}
          onClick={onOpenInventory}
        />
      </section>

      {data.sold_quantity === 0 && (
        <Card>
          <CardContent>
            <p role="status" className="text-sm text-muted-foreground">
              За этот период продаж нет
            </p>
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Аналитика за период</h2>
        <ToggleGroup
          type="single"
          value={groupBy}
          onValueChange={(value) => {
            if (value === 'product' || value === 'marketplace') {
              onGroupByChange(value)
            }
          }}
          variant="outline"
          aria-label="Группировка"
        >
          <ToggleGroupItem value="product">Товары</ToggleGroupItem>
          <ToggleGroupItem value="marketplace">Маркетплейсы</ToggleGroupItem>
        </ToggleGroup>
      </div>

      <div className="grid items-start gap-4 @min-[974px]/main:grid-cols-2 md:gap-6">
        {breakdown.isError ? (
          <Card>
            <CardHeader>
              <CardTitle>Финансовый обзор</CardTitle>
              <CardDescription>Не удалось загрузить обзор</CardDescription>
            </CardHeader>
            <CardContent>
              <p role="alert" className="mb-4 text-sm text-destructive">
                Проверьте период и подключение к API, затем попробуйте ещё раз.
              </p>
              <Button
                disabled={breakdown.isFetching}
                onClick={() => void breakdown.refetch()}
              >
                Повторить
              </Button>
            </CardContent>
          </Card>
        ) : breakdown.isPending ? (
          <LoadingBreakdown />
        ) : (
          <RankingCard
            period={period}
            key={`ranking-${groupBy}-${period.from}-${period.to}`}
            groups={breakdown.data}
            groupBy={groupBy}
            metric={rankingMetric}
            onMetricChange={onRankingMetricChange}
            summary={data}
          />
        )}
        <ExpenseCategories
          period={period}
          onChangePeriod={() => document.querySelector<HTMLInputElement>('[aria-label="Начало периода"]')?.click()}
          summary={data}
          groupBy={groupBy}
        />
      </div>
      {difference !== 0 && !summary.isFetching && !breakdown.isFetching && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
          Итог расходов не подтверждён. Расхождение — {formatMoney(Math.abs(difference))}.
          <Button variant="outline" onClick={() => {
            void summary.refetch()
            void breakdown.refetch()
          }}>Обновить данные</Button>
        </div>
      )}
      {breakdown.isSuccess && (
        <BreakdownTable
          groups={breakdown.data}
          summary={data}
          groupBy={groupBy}
          sort={sort}
          onSort={handleSort}
          period={period}
          onOpenSale={(saleId, trigger) => {
            returnFocusRef.current = trigger
            setSelectedSaleId(saleId)
            setPanelOpen(true)
          }}
        />
      )}
      <SalePanel
        saleId={selectedSaleId}
        open={panelOpen}
        onOpenChange={setPanelOpen}
        returnFocusRef={returnFocusRef}
      />
    </div>
  )
}
