import { Fragment, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, ChevronRight } from 'lucide-react'
import {
  Bar,
  BarChart,
  Cell,
  LabelList,
  ReferenceLine,
  XAxis,
  YAxis,
  type LabelProps,
} from 'recharts'

import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart'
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
  formatPercent,
  formatQuantity,
} from '@/lib/format'
import type { JournalMetric } from '@/lib/journal-view'
import type { Period } from '@/lib/period'

const queryOptions = {
  networkMode: 'always' as const,
  retry: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
}

const expenseLabels = {
  commission: 'Комиссия',
  logistics: 'Логистика',
  advertising: 'Реклама',
} as const

const expenseChartConfig = {
  commission: { label: expenseLabels.commission, color: 'var(--primary)' },
  logistics: { label: expenseLabels.logistics, color: 'var(--primary)' },
  advertising: { label: expenseLabels.advertising, color: 'var(--primary)' },
} satisfies ChartConfig

const profitChartConfig = {
  profit: { label: 'Прибыль', color: 'var(--primary)' },
} satisfies ChartConfig

type SortKey = 'profit' | 'expense_total' | 'margin_percent'
type SortDirection = 'asc' | 'desc'

interface SortState {
  key: SortKey
  direction: SortDirection
}

const DEFAULT_SORT: SortState = { key: 'profit', direction: 'desc' }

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

function SummaryCard({
  title,
  value,
  details,
  onClick,
}: {
  title: string
  value: string
  details: string[]
  onClick?: () => void
}) {
  const content = (
    <>
      <div className="px-4 md:px-5">
        <div className="text-sm font-medium text-muted-foreground">{title}</div>
      </div>
      <div className="px-4 md:px-5">
        <div className="text-2xl font-semibold tabular-nums">{value}</div>
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          {details.map((detail) => (
            <span key={detail}>{detail}</span>
          ))}
        </div>
      </div>
    </>
  )

  if (!onClick) {
    return (
      <Card className="gap-3 py-4 md:py-5">
        <CardHeader className="px-4 md:px-5">
          <CardTitle className="text-sm font-medium text-muted-foreground">
            {title}
          </CardTitle>
        </CardHeader>
        <CardContent className="px-4 md:px-5">
          <div className="text-2xl font-semibold tabular-nums">{value}</div>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
            {details.map((detail) => (
              <span key={detail}>{detail}</span>
            ))}
          </div>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="gap-0 overflow-hidden p-0 transition-colors hover:bg-accent/40">
      <button
        type="button"
        onClick={onClick}
        className="flex h-full w-full flex-col gap-3 px-4 py-4 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 md:px-5 md:py-5"
      >
        {content}
      </button>
    </Card>
  )
}

function ExpenseChart({ summary }: { summary: Summary }) {
  const data = (
    [
      ['commission', summary.expenses.commission],
      ['logistics', summary.expenses.logistics],
      ['advertising', summary.expenses.advertising],
    ] as const
  )
    .map(([key, value], index) => ({
      key,
      name: expenseLabels[key],
      value,
      order: index,
    }))
    .sort((left, right) => right.value - left.value || left.order - right.order)

  return (
    <Card>
      <CardHeader>
        <CardTitle>Расходы по категориям</CardTitle>
        <CardDescription>За весь период</CardDescription>
      </CardHeader>
      <CardContent>
        <ChartContainer
          config={expenseChartConfig}
          className="aspect-auto h-[220px] w-full"
        >
          <BarChart
            data={data}
            layout="vertical"
            margin={{ top: 4, right: 88, bottom: 4, left: 0 }}
            accessibilityLayer
          >
            <XAxis
              type="number"
              hide
              domain={[0, (dataMax: number) => Math.max(dataMax, 1)]}
            />
            <YAxis
              type="category"
              dataKey="name"
              width={92}
              tickLine={false}
              axisLine={false}
            />
            <ChartTooltip
              content={
                <ChartTooltipContent
                  formatter={(value) => formatMoney(Number(value))}
                />
              }
            />
            <Bar dataKey="value" radius={4} maxBarSize={28} isAnimationActive={false}>
              {data.map((item) => (
                <Cell
                  key={item.key}
                  fill={
                    expenseChartConfig[item.key as keyof typeof expenseChartConfig]
                      .color
                  }
                />
              ))}
              <LabelList
                dataKey="value"
                position="right"
                className="fill-foreground"
                formatter={(value) => formatMoney(Number(value))}
              />
            </Bar>
          </BarChart>
        </ChartContainer>
      </CardContent>
    </Card>
  )
}

function ProfitBarLabel(props: LabelProps) {
  const value = Number(props.value)
  if (!Number.isFinite(value)) return null
  const x = Number(props.x ?? 0)
  const y = Number(props.y ?? 0)
  const width = Number(props.width ?? 0)
  const height = Number(props.height ?? 0)
  const isPositive = value >= 0
  const labelX = isPositive ? x + Math.abs(width) + 8 : x - Math.abs(width) - 8
  return (
    <text
      x={labelX}
      y={y + height / 2}
      textAnchor={isPositive ? 'start' : 'end'}
      dominantBaseline="middle"
      className="fill-foreground"
      fontSize={12}
    >
      {formatMoney(value)}
    </text>
  )
}

function ProfitChart({
  groups,
  groupBy,
}: {
  groups: BreakdownGroup[]
  groupBy: GroupBy
}) {
  const chartGroups = sortGroups(groups, { key: 'profit', direction: 'desc' })
  const data = chartGroups.map((group) => ({
    key: String(group.key),
    name: group.name,
    profit: group.metrics.profit,
  }))
  const values = data.map((item) => item.profit)
  const min = Math.min(0, ...values)
  const max = Math.max(0, ...values)
  const span = max - min
  const padding = span > 0 ? span * 0.35 : 1
  const domain: [number, number] = [
    min < 0 ? min - padding : 0,
    max > 0 ? max + padding : padding,
  ]
  const description = groupBy === 'product' ? 'По товарам' : 'По площадкам'

  return (
    <Card role="region" aria-label="Диаграмма прибыли">
      <CardHeader>
        <CardTitle>Прибыль</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        {data.length === 0 ? (
          <p className="flex h-[220px] items-center justify-center text-sm text-muted-foreground">
            Нет данных за период
          </p>
        ) : (
          <ChartContainer
            config={profitChartConfig}
            className="aspect-auto h-[220px] w-full"
          >
            <BarChart
              data={data}
              layout="vertical"
              margin={{ top: 4, right: 4, bottom: 4, left: 0 }}
              accessibilityLayer
            >
              <XAxis type="number" hide domain={domain} />
              <YAxis
                type="category"
                dataKey="name"
                width={92}
                tickLine={false}
                axisLine={false}
              />
              <ReferenceLine x={0} stroke="var(--border)" />
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    formatter={(value) => formatMoney(Number(value))}
                  />
                }
              />
              <Bar
                dataKey="profit"
                radius={4}
                maxBarSize={28}
                minPointSize={1}
                isAnimationActive={false}
              >
                {data.map((item) => (
                  <Cell
                    key={item.key}
                    fill={
                      item.profit < 0 ? 'var(--destructive)' : 'var(--primary)'
                    }
                  />
                ))}
                <LabelList dataKey="profit" content={ProfitBarLabel} />
              </Bar>
            </BarChart>
          </ChartContainer>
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
        <Button
          ref={triggerRef}
          variant="link"
          size="sm"
          className="h-auto p-0 font-medium"
          aria-label={`Открыть продажу ${groupName} от ${formatDate(sale.date)}`}
          onClick={(event) => {
            event.stopPropagation()
            openSale()
          }}
        >
          Продажа
        </Button>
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
                      {formatMoney(group.metrics.expense_total)}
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
                              <span>Тип</span>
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
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Card key={index} className="gap-3 py-4 md:py-5">
            <CardHeader className="px-4 md:px-5">
              <Skeleton className="h-4 w-24" />
            </CardHeader>
            <CardContent className="grid gap-2 px-4 md:px-5">
              <Skeleton className="h-8 w-28" />
              <Skeleton className="h-3 w-20" />
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader>
          <Skeleton className="h-5 w-48" />
        </CardHeader>
        <CardContent>
          <Skeleton className="h-48 w-full" />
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
      <div className="grid gap-4 md:grid-cols-2 md:gap-6">
        {Array.from({ length: 2 }, (_, index) => (
          <Card key={index}>
            <CardHeader>
              <Skeleton className="h-5 w-40" />
            </CardHeader>
            <CardContent>
              <Skeleton className="h-[220px] w-full" />
            </CardContent>
          </Card>
        ))}
      </div>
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
  onOpenMetric,
  onOpenInventory,
}: {
  period: Period
  onOpenMetric: (metric: JournalMetric) => void
  onOpenInventory: () => void
}) {
  const [groupBy, setGroupBy] = useState<GroupBy>('product')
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
  const stockTitle = period.to
    ? `В товаре на ${formatDate(period.to)}`
    : 'В товаре'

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
        className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4"
      >
        <SummaryCard
          title="Прибыль"
          value={formatMoney(data.profit)}
          details={[
            `Маржа ${formatPercent(data.margin_percent)}`,
            `Себестоимость ${formatMoney(data.cost)}`,
          ]}
          onClick={() => onOpenMetric('profit')}
        />
        <SummaryCard
          title="Выручка"
          value={formatMoney(data.revenue)}
          details={[`Продано ${formatQuantity(data.sold_quantity)}`]}
          onClick={() => onOpenMetric('revenue')}
        />
        <SummaryCard
          title="Расходы"
          value={formatMoney(data.expense_total)}
          details={[`${formatPercent(data.expense_percent)} выручки`]}
          onClick={() => onOpenMetric('expense_total')}
        />
        <SummaryCard
          title={stockTitle}
          value={formatMoney(data.stock_value)}
          details={[formatQuantity(data.stock_quantity)]}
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

      <ToggleGroup
        type="single"
        value={groupBy}
        onValueChange={(value) => {
          if (value === 'product' || value === 'marketplace') setGroupBy(value)
        }}
        variant="outline"
        aria-label="Группировка"
      >
        <ToggleGroupItem value="product">По товарам</ToggleGroupItem>
        <ToggleGroupItem value="marketplace">По площадкам</ToggleGroupItem>
      </ToggleGroup>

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
        <>
          <div className="grid gap-4 md:grid-cols-2 md:gap-6">
            <ProfitChart groups={breakdown.data} groupBy={groupBy} />
            <ExpenseChart summary={data} />
          </div>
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
        </>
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
