import { Fragment, useEffect, useRef, useState } from 'react'
import { useQueries, useQuery, type UseQueryResult } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'

import { SalePanel } from '@/components/sale-panel'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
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
import {
  fetchBreakdown,
  fetchOperations,
  fetchSale,
  fetchSummary,
  type BreakdownGroup,
  type Operation,
  type Sale,
  type SaleDetail,
} from '@/lib/api'
import {
  formatDate,
  formatMarketplace,
  formatMoney,
  formatPercent,
} from '@/lib/format'
import type { Period } from '@/lib/period'
import {
  DEFAULT_PRODUCT_REPORT_SORT,
  PRODUCT_REPORT_COLUMNS,
  PRODUCT_REPORT_METRIC_LABELS,
  PRODUCT_REPORT_SORT_COLUMN_LABELS,
  PRODUCT_REPORT_SORT_LABELS,
  formatGroupMetric,
  formatSaleMetric,
  groupMetricValue,
  maxExpenseTotal,
  sortProductGroups,
  type ProductReportMetric,
  type ProductReportSort,
} from '@/lib/product-report'
import { cn } from '@/lib/utils'

const queryOptions = {
  networkMode: 'always' as const,
  retry: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
}

interface ActiveDrilldown {
  groupKey: string
  metric: ProductReportMetric
  periodKey: string
}

function periodKey(period: Period) {
  return `${period.from}|${period.to}`
}

function groupKey(group: BreakdownGroup) {
  return `${typeof group.key}-${String(group.key)}`
}

function groupId(group: BreakdownGroup) {
  return String(group.key).replace(/[^a-zA-Z0-9-]/g, '-')
}

const directionLabels = {
  asc: 'по возрастанию',
  desc: 'по убыванию',
} as const

function SortableHead({
  metric,
  sort,
  onSort,
}: {
  metric: ProductReportMetric
  sort: ProductReportSort
  onSort: (metric: ProductReportMetric) => void
}) {
  const active = sort.key === metric
  const ariaSort = active
    ? sort.direction === 'asc'
      ? 'ascending'
      : 'descending'
    : 'none'
  const Icon = !active
    ? ArrowUpDown
    : sort.direction === 'desc'
      ? ArrowDown
      : ArrowUp

  return (
    <TableHead className="text-right" aria-sort={ariaSort}>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="-mr-2 h-8 px-2 font-medium"
        aria-label={`Сортировать по ${PRODUCT_REPORT_SORT_COLUMN_LABELS[metric]}`}
        onClick={() => onSort(metric)}
      >
        {PRODUCT_REPORT_METRIC_LABELS[metric]}
        <Icon
          aria-hidden="true"
          className={cn('size-4', !active && 'text-muted-foreground')}
        />
      </Button>
    </TableHead>
  )
}

function LoadingDrilldown() {
  return (
    <div
      role="status"
      className="flex flex-col gap-2 py-2 text-sm text-muted-foreground"
    >
      Загрузка расшифровки…
      <Skeleton className="h-5 w-full max-w-64" />
      <Skeleton className="h-5 w-full max-w-80" />
    </div>
  )
}

function DrilldownError({ retrying, onRetry }: { retrying: boolean; onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 py-2">
      <p role="alert" className="text-sm text-destructive">
        Не удалось загрузить расшифровку
      </p>
      <Button
        type="button"
        variant="outline"
        size="xs"
        disabled={retrying}
        onClick={onRetry}
      >
        Повторить
      </Button>
    </div>
  )
}

function DrilldownSummary({
  group,
  metric,
}: {
  group: BreakdownGroup
  metric: ProductReportMetric
}) {
  const metrics = group.metrics
  if (metric === 'profit') {
    return (
      <p className="text-sm text-muted-foreground">
        Выручка {formatMoney(metrics.revenue)} − FIFO{' '}
        {formatMoney(metrics.cost)} − Комиссия{' '}
        {formatMoney(metrics.expenses.commission)} − Логистика{' '}
        {formatMoney(metrics.expenses.logistics)} − Реклама{' '}
        {formatMoney(metrics.expenses.advertising)} = Прибыль{' '}
        {formatMoney(metrics.profit)}
      </p>
    )
  }
  if (metric === 'margin_percent') {
    return (
      <p className="text-sm text-muted-foreground">
        Прибыль {formatMoney(metrics.profit)} / Выручка{' '}
        {formatMoney(metrics.revenue)} ={' '}
        {formatPercent(metrics.margin_percent)}
      </p>
    )
  }
  return null
}

function DrilldownSaleRow({
  sale,
  detail,
  metric,
  groupName,
  onOpenSale,
}: {
  sale: Sale
  detail: SaleDetail
  metric: ProductReportMetric
  groupName: string
  onOpenSale: (saleId: number, trigger: HTMLElement) => void
}) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const openSale = () => {
    if (triggerRef.current) onOpenSale(sale.id, triggerRef.current)
  }

  const cells = (
    <>
      <span>{formatDate(sale.date)}</span>
      <span>{formatMarketplace(sale.marketplace)}</span>
      <span>
        <Button
          ref={triggerRef}
          variant="link"
          size="sm"
          className="h-auto p-0 font-medium"
          aria-label={`Открыть продажу ${groupName} от ${formatDate(sale.date)}`}
          data-sale-trigger={sale.id}
          onClick={(event) => {
            event.stopPropagation()
            openSale()
          }}
        >
          Продажа
        </Button>
      </span>
      {metric === 'profit' ? (
        <>
          <span className="text-right tabular-nums">
            {formatMoney(detail.metrics.revenue)}
          </span>
          <span className="text-right tabular-nums">
            {formatMoney(detail.metrics.cost)}
          </span>
          <span className="text-right tabular-nums">
            {formatMoney(detail.metrics.expense_total)}
          </span>
          <span className="text-right tabular-nums">
            {formatSaleMetric(detail, metric)}
          </span>
        </>
      ) : (
        <span className="text-right tabular-nums">
          {formatSaleMetric(detail, metric)}
        </span>
      )}
    </>
  )

  return (
    <li
      className={cn(
        'grid cursor-pointer items-center gap-3 border-b px-2 py-1.5 text-sm last:border-b-0 hover:bg-muted/60',
        metric === 'profit'
          ? 'grid-cols-[7rem_5rem_5rem_1fr_1fr_1fr_1fr]'
          : 'grid-cols-[7rem_5rem_5rem_1fr]',
      )}
      onClick={openSale}
    >
      {cells}
    </li>
  )
}

function MetricDrilldown({
  group,
  metric,
  operations,
  sales,
  saleQueries,
  onOpenSale,
}: {
  group: BreakdownGroup
  metric: ProductReportMetric
  operations: UseQueryResult<Operation[]>
  sales: Sale[]
  saleQueries: UseQueryResult<SaleDetail>[]
  onOpenSale: (saleId: number, trigger: HTMLElement) => void
}) {
  if (operations.isPending || operations.isFetching) {
    return <LoadingDrilldown />
  }

  if (operations.isError) {
    return (
      <DrilldownError
        retrying={operations.isFetching}
        onRetry={() => void operations.refetch()}
      />
    )
  }

  if (sales.length === 0) {
    return (
      <p className="py-2 text-sm text-muted-foreground">
        В группе нет продаж за выбранный период
      </p>
    )
  }

  const fetching = saleQueries.some(
    (query) => query.isPending || query.isFetching,
  )
  const hasError = saleQueries.some((query) => query.isError)

  if (fetching) return <LoadingDrilldown />
  if (hasError) {
    return (
      <DrilldownError
        retrying={false}
        onRetry={() => {
          for (const query of saleQueries) {
            if (query.isError) void query.refetch()
          }
        }}
      />
    )
  }

  const details = saleQueries.map((query) => query.data as SaleDetail)

  return (
    <div className="flex flex-col gap-1 py-1">
      <div
        className={cn(
          'grid gap-3 px-2 text-xs font-medium text-muted-foreground',
          metric === 'profit'
            ? 'grid-cols-[7rem_5rem_5rem_1fr_1fr_1fr_1fr]'
            : 'grid-cols-[7rem_5rem_5rem_1fr]',
        )}
      >
        <span>Дата</span>
        <span>Площадка</span>
        <span>Операция</span>
        {metric === 'profit' ? (
          <>
            <span className="text-right">Выручка</span>
            <span className="text-right">FIFO</span>
            <span className="text-right">Расходы</span>
            <span className="text-right">Прибыль</span>
          </>
        ) : (
          <span className="text-right">
            Вклад · {PRODUCT_REPORT_METRIC_LABELS[metric]}
          </span>
        )}
      </div>
      <ul aria-label={`Продажи товара ${group.name}`}>
        {sales.map((sale, index) => (
          <DrilldownSaleRow
            key={`sale-${sale.id}`}
            sale={sale}
            detail={details[index]}
            metric={metric}
            groupName={group.name}
            onOpenSale={onOpenSale}
          />
        ))}
      </ul>
    </div>
  )
}

function groupSales(
  group: BreakdownGroup,
  operations: Operation[],
): Sale[] {
  const saleIds = new Set(group.sale_ids)
  return operations
    .filter(
      (operation): operation is Sale =>
        operation.kind === 'sale' && saleIds.has(operation.id),
    )
    .sort(
      (left, right) =>
        left.date.localeCompare(right.date) || left.id - right.id,
    )
}

function LoadingReport() {
  return (
    <div className="flex flex-col gap-4 md:gap-6" aria-busy="true">
      <p role="status" className="sr-only">
        Загрузка отчёта по товарам…
      </p>
      <Card>
        <CardHeader>
          <Skeleton className="h-5 w-56" />
          <Skeleton className="h-4 w-72" />
        </CardHeader>
        <CardContent className="grid gap-3">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
        </CardContent>
      </Card>
    </div>
  )
}

export function ProductReportPage({ period }: { period: Period }) {
  const [sort, setSort] = useState<ProductReportSort>(
    DEFAULT_PRODUCT_REPORT_SORT,
  )
  const [active, setActive] = useState<ActiveDrilldown | null>(null)
  const [selectedSaleId, setSelectedSaleId] = useState<number | null>(null)
  const [panelOpen, setPanelOpen] = useState(false)
  const returnFocusRef = useRef<HTMLElement | null>(null)
  const currentPeriodKey = periodKey(period)

  const summary = useQuery({
    queryKey: ['summary', { date_from: period.from, date_to: period.to }],
    queryFn: ({ signal }) => fetchSummary(period, { signal }),
    ...queryOptions,
  })
  const breakdown = useQuery({
    queryKey: [
      'breakdown',
      { date_from: period.from, date_to: period.to, group_by: 'product' },
    ],
    queryFn: ({ signal }) => fetchBreakdown(period, 'product', { signal }),
    ...queryOptions,
  })

  const activeForPeriod =
    active?.periodKey === currentPeriodKey ? active : null
  const activeGroup =
    activeForPeriod && breakdown.data
      ? (breakdown.data.find(
          (group) => groupKey(group) === activeForPeriod.groupKey,
        ) ?? null)
      : null
  const operations = useQuery({
    queryKey: ['operations', { date_from: period.from, date_to: period.to }],
    queryFn: ({ signal }) =>
      fetchOperations(period.from, period.to, { signal }),
    enabled: activeForPeriod !== null && activeGroup !== null,
    staleTime: Number.POSITIVE_INFINITY,
    ...queryOptions,
  })
  const matchedSales =
    activeGroup && operations.isSuccess
      ? groupSales(activeGroup, operations.data)
      : []
  const saleQueries = useQueries({
    queries: matchedSales.map((sale) => ({
      queryKey: ['sale', sale.id],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        fetchSale(sale.id, { signal }),
      staleTime: Number.POSITIVE_INFINITY,
      ...queryOptions,
    })),
  })

  useEffect(() => {
    setActive(null)
    setSelectedSaleId(null)
    setPanelOpen(false)
  }, [period.from, period.to])

  const detailsReady =
    matchedSales.length > 0 &&
    saleQueries.every(
      (query) => query.isSuccess && !query.isPending && !query.isFetching,
    )

  useEffect(() => {
    if (panelOpen || selectedSaleId === null) return
    if (returnFocusRef.current?.isConnected) return
    const trigger = document.querySelector<HTMLElement>(
      `[data-sale-trigger="${selectedSaleId}"]`,
    )
    trigger?.focus()
  }, [detailsReady, panelOpen, selectedSaleId])

  const handleSort = (key: ProductReportMetric) => {
    setSort((current) =>
      current.key === key
        ? {
            key,
            direction: current.direction === 'desc' ? 'asc' : 'desc',
          }
        : { key, direction: 'desc' },
    )
  }

  const loading =
    summary.isPending ||
    breakdown.isPending ||
    summary.isFetching ||
    breakdown.isFetching

  if (loading) {
    return <LoadingReport />
  }

  if (summary.isError || breakdown.isError) {
    const retrying = summary.isFetching || breakdown.isFetching
    return (
      <Card>
        <CardHeader>
          <CardTitle>Отчёт по товарам</CardTitle>
          <CardDescription>Не удалось загрузить отчёт по товарам</CardDescription>
        </CardHeader>
        <CardContent>
          <p role="alert" className="mb-4 text-sm text-destructive">
            Проверьте период и подключение к API, затем попробуйте ещё раз.
          </p>
          <Button
            disabled={retrying}
            onClick={() => {
              if (summary.isError) void summary.refetch()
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
  const groups = breakdown.data
  const rows = sortProductGroups(groups, sort)
  const maximum = maxExpenseTotal(groups)
  const groupsByKey = new Map(groups.map((group) => [groupKey(group), group]))

  return (
    <div className="flex flex-col gap-4 md:gap-6">
      <Card>
        <CardHeader>
          <CardTitle>
            <h2 className="text-lg font-semibold">Рейтинг товаров по расходам</h2>
          </CardTitle>
          <CardDescription>
            Откройте показатель товара, чтобы увидеть вклад каждой продажи за
            период.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <span className="sr-only" aria-live="polite">
            {`Сортировка: ${PRODUCT_REPORT_SORT_LABELS[sort.key]}, ${directionLabels[sort.direction]}`}
          </span>
          {groups.length === 0 && (
            <p
              role="status"
              className="py-4 text-center text-sm text-muted-foreground"
            >
              За этот период продаж нет
            </p>
          )}
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Товар</TableHead>
                {PRODUCT_REPORT_COLUMNS.map((metric) => (
                  <SortableHead
                    key={metric}
                    metric={metric}
                    sort={sort}
                    onSort={handleSort}
                  />
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((group) => {
                const key = groupKey(group)
                const id = groupId(group)
                const isMaximum =
                  maximum !== null && group.metrics.expense_total === maximum
                return (
                  <Fragment key={key}>
                    <TableRow
                      data-max-expenses={isMaximum ? 'true' : undefined}
                      className={cn(isMaximum && 'bg-accent/30 hover:bg-accent/40')}
                    >
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{group.name}</span>
                          {isMaximum && (
                            <Badge variant="secondary">Максимум расходов</Badge>
                          )}
                        </div>
                      </TableCell>
                      {PRODUCT_REPORT_COLUMNS.map((metric) => {
                        const expanded =
                          activeForPeriod?.groupKey === key &&
                          activeForPeriod.metric === metric
                        const contentId = `product-report-detail-${id}-${metric}`
                        const value = groupMetricValue(group, metric)
                        const formatted = formatGroupMetric(group.metrics, metric)
                        return (
                          <TableCell key={metric} className="text-right tabular-nums">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="-mr-2 h-8 px-2 font-normal tabular-nums aria-expanded:bg-accent"
                              aria-label={`${PRODUCT_REPORT_METRIC_LABELS[metric]}: ${group.name}, ${formatted}`}
                              aria-expanded={expanded}
                              aria-controls={contentId}
                              data-metric={metric}
                              data-value={value ?? ''}
                              onClick={() =>
                                setActive((current) =>
                                  current?.groupKey === key &&
                                  current.metric === metric
                                    ? null
                                    : { groupKey: key, metric, periodKey: currentPeriodKey },
                                )
                              }
                            >
                              {formatted}
                            </Button>
                          </TableCell>
                        )
                      })}
                    </TableRow>
                    {activeForPeriod?.groupKey === key && (
                      <TableRow className="hover:bg-transparent">
                        <TableCell
                          id={`product-report-detail-${id}-${activeForPeriod.metric}`}
                          colSpan={PRODUCT_REPORT_COLUMNS.length + 1}
                          className="bg-muted/40 whitespace-normal"
                        >
                          <div className="flex flex-col gap-2">
                            <div className="flex flex-wrap items-baseline justify-between gap-2">
                              <h3 className="font-medium">
                                {group.name} ·{' '}
                                {PRODUCT_REPORT_METRIC_LABELS[activeForPeriod.metric]}
                              </h3>
                              <span className="font-medium tabular-nums">
                                {formatGroupMetric(
                                  group.metrics,
                                  activeForPeriod.metric,
                                )}
                              </span>
                            </div>
                            <DrilldownSummary
                              group={group}
                              metric={activeForPeriod.metric}
                            />
                            <MetricDrilldown
                              key={`${key}-${activeForPeriod.metric}-${currentPeriodKey}`}
                              group={groupsByKey.get(key) ?? group}
                              metric={activeForPeriod.metric}
                              operations={operations}
                              sales={matchedSales}
                              saleQueries={saleQueries}
                              onOpenSale={(saleId, trigger) => {
                                returnFocusRef.current = trigger
                                setSelectedSaleId(saleId)
                                setPanelOpen(true)
                              }}
                            />
                          </div>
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
                  {formatGroupMetric(data, 'sold_quantity')}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatMoney(data.revenue)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatMoney(data.cost)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatMoney(data.expense_total)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatMoney(data.expenses.commission)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatMoney(data.expenses.logistics)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatMoney(data.expenses.advertising)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatMoney(data.profit)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatPercent(data.margin_percent)}
                </TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </CardContent>
      </Card>
      <SalePanel
        saleId={selectedSaleId}
        open={panelOpen}
        onOpenChange={setPanelOpen}
        returnFocusRef={returnFocusRef}
      />
    </div>
  )
}
