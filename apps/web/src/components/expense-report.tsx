import { Fragment, useEffect, useRef, useState } from 'react'
import { useQueries, useQuery, type UseQueryResult } from '@tanstack/react-query'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronRight,
  Search,
  X,
} from 'lucide-react'

import { SaleDetailsButton } from '@/components/sale-details-button'
import { SalePanel } from '@/components/sale-panel'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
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
  fetchProducts,
  fetchSale,
  fetchSummary,
  type BreakdownGroup,
  type GroupBy,
  type Metrics,
  type Operation,
  type Product,
  type Sale,
  type SaleDetail,
} from '@/lib/api'
import {
  formatDate,
  formatMarketplace,
  formatMoney,
} from '@/lib/format'
import type { Period } from '@/lib/period'
import { cn } from '@/lib/utils'

export type ExpenseMetric =
  | 'commission'
  | 'advertising'
  | 'logistics'
  | 'expense_total'

const queryOptions = {
  networkMode: 'always' as const,
  retry: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
}

const EXPENSE_METRICS: ExpenseMetric[] = [
  'commission',
  'logistics',
  'advertising',
  'expense_total',
]

const metricLabels: Record<ExpenseMetric, string> = {
  commission: 'Комиссия',
  logistics: 'Логистика',
  advertising: 'Реклама',
  expense_total: 'Расходы',
}

const columnLabels: Record<ExpenseMetric, string> = {
  commission: 'Комиссия',
  logistics: 'Логистика',
  advertising: 'Реклама',
  expense_total: 'Все расходы',
}

const sortColumnLabels: Record<ExpenseMetric, string> = {
  commission: 'комиссии',
  logistics: 'логистике',
  advertising: 'рекламе',
  expense_total: 'расходам',
}

const sortLabels: Record<ExpenseMetric, string> = {
  commission: 'комиссия',
  logistics: 'логистика',
  advertising: 'реклама',
  expense_total: 'расходы',
}

const directionLabels = {
  asc: 'по возрастанию',
  desc: 'по убыванию',
} as const

const PAGE_SIZE = 25

interface SortState {
  key: ExpenseMetric
  direction: 'asc' | 'desc'
}

interface ActiveDrilldown {
  groupKey: string
  periodKey: string
}

function expenseValue(metrics: Metrics, metric: ExpenseMetric): number {
  return metric === 'expense_total'
    ? metrics.expense_total
    : metrics.expenses[metric]
}

function groupKey(group: BreakdownGroup): string {
  return `${typeof group.key}-${String(group.key)}`
}

function groupDomId(group: BreakdownGroup): string {
  return String(group.key).replace(/[^a-zA-Z0-9-]/g, '-')
}

function compareGroupKeys(
  left: BreakdownGroup,
  right: BreakdownGroup,
): number {
  if (typeof left.key === 'number' && typeof right.key === 'number') {
    return left.key - right.key
  }
  if (typeof left.key === 'string' && typeof right.key === 'string') {
    return left.key.localeCompare(right.key)
  }
  return String(left.key).localeCompare(String(right.key))
}

function sortGroups(
  groups: BreakdownGroup[],
  sort: SortState,
): BreakdownGroup[] {
  return groups
    .map((group, index) => ({ group, index }))
    .sort((left, right) => {
      const leftValue = expenseValue(left.group.metrics, sort.key)
      const rightValue = expenseValue(right.group.metrics, sort.key)
      if (leftValue !== rightValue) {
        const comparison = leftValue < rightValue ? -1 : 1
        return sort.direction === 'asc' ? comparison : -comparison
      }
      const keyComparison = compareGroupKeys(left.group, right.group)
      return keyComparison !== 0 ? keyComparison : left.index - right.index
    })
    .map(({ group }) => group)
}

function matchesSearch(
  group: BreakdownGroup,
  productsById: Map<number, Product>,
  query: string,
): boolean {
  if (!query) return true
  const normalized = query.toLocaleLowerCase('ru-RU')
  const values = [group.name, String(group.key)]
  if (typeof group.key === 'number') {
    const product = productsById.get(group.key)
    if (product) {
      values.push(product.sku, product.name)
    }
  }
  return values.some((value) =>
    value.toLocaleLowerCase('ru-RU').includes(normalized),
  )
}

function computeTotals(
  groups: BreakdownGroup[],
): Record<ExpenseMetric, number> {
  return {
    commission: groups.reduce(
      (total, group) => total + group.metrics.expenses.commission,
      0,
    ),
    logistics: groups.reduce(
      (total, group) => total + group.metrics.expenses.logistics,
      0,
    ),
    advertising: groups.reduce(
      (total, group) => total + group.metrics.expenses.advertising,
      0,
    ),
    expense_total: groups.reduce(
      (total, group) => total + group.metrics.expense_total,
      0,
    ),
  }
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

function PeriodRange({ period }: { period: Period }) {
  if (!period.from && !period.to) return <span>Весь период</span>
  if (period.from && period.to) {
    return (
      <span>
        <span>{formatDate(period.from)}</span>
        <span aria-hidden="true"> – </span>
        <span>{formatDate(period.to)}</span>
      </span>
    )
  }
  if (period.from) return <span>с {formatDate(period.from)}</span>
  return <span>по {formatDate(period.to)}</span>
}

function SortableHead({
  metric,
  sort,
  onSort,
}: {
  metric: ExpenseMetric
  sort: SortState
  onSort: (metric: ExpenseMetric) => void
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
    <TableHead
      className={cn('text-right', active && 'bg-primary/5')}
      aria-sort={ariaSort}
    >
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="-mr-2 h-8 px-2 font-medium"
        aria-label={`Сортировать по ${sortColumnLabels[metric]}`}
        onClick={() => onSort(metric)}
      >
        {columnLabels[metric]}
        <Icon
          aria-hidden="true"
          className={cn('size-4', !active && 'text-muted-foreground')}
        />
      </Button>
    </TableHead>
  )
}

function LoadingReport() {
  return (
    <div className="flex flex-col gap-4 md:gap-6" aria-busy="true">
      <p role="status" className="sr-only">
        Загрузка отчёта по расходам…
      </p>
      <Card role="region" aria-label="Отчёт по расходам">
        <CardHeader className="gap-2">
          <Skeleton className="h-6 w-56" />
          <Skeleton className="h-4 w-72" />
        </CardHeader>
        <CardContent className="grid gap-3">
          <Skeleton className="h-9 w-full max-w-sm" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </CardContent>
      </Card>
    </div>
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

function DrilldownError({
  retrying,
  onRetry,
}: {
  retrying: boolean
  onRetry: () => void
}) {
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

function DrilldownSaleRow({
  sale,
  detail,
  metric,
  groupName,
  onOpenSale,
}: {
  sale: Sale
  detail: SaleDetail
  metric: ExpenseMetric
  groupName: string
  onOpenSale: (saleId: number, trigger: HTMLElement) => void
}) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const openSale = () => {
    if (triggerRef.current) onOpenSale(sale.id, triggerRef.current)
  }

  return (
    <li
      className="grid cursor-pointer grid-cols-[7rem_5rem_1fr_auto] items-center gap-3 border-b px-2 py-1.5 text-sm last:border-b-0 hover:bg-muted/60"
      onClick={openSale}
    >
      <span>{formatDate(sale.date)}</span>
      <span>{formatMarketplace(sale.marketplace)}</span>
      <span className="text-right tabular-nums">
        {formatMoney(expenseValue(detail.metrics, metric))}
      </span>
      <span>
        <SaleDetailsButton
          ref={triggerRef}
          sale={sale}
          subject={groupName}
          onOpen={openSale}
        />
      </span>
    </li>
  )
}

function GroupDrilldown({
  group,
  metric,
  operations,
  sales,
  saleQueries,
  onOpenSale,
}: {
  group: BreakdownGroup
  metric: ExpenseMetric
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
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-medium">{group.name} · продажи</h3>
        <span className="text-sm tabular-nums">
          {metricLabels[metric]} {formatMoney(expenseValue(group.metrics, metric))}
        </span>
      </div>
      <div className="overflow-x-auto">
        <div className="min-w-[28rem]">
          <div className="grid grid-cols-[7rem_5rem_1fr_auto] gap-3 px-2 text-xs font-medium text-muted-foreground">
            <span>Дата</span>
            <span>Площадка</span>
            <span className="text-right">{metricLabels[metric]}</span>
            <span className="sr-only">Действия</span>
          </div>
          <ul aria-label={`Продажи группы ${group.name}`}>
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
      </div>
    </div>
  )
}

export function ExpenseReport({
  period,
  groupBy,
  metric,
  group,
}: {
  period: Period
  groupBy: GroupBy
  metric: ExpenseMetric
  group?: string
}) {
  const [sort, setSort] = useState<SortState>({
    key: metric,
    direction: 'desc',
  })
  const [searchInput, setSearchInput] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [page, setPage] = useState(1)
  const [active, setActive] = useState<ActiveDrilldown | null>(null)
  const [selectedSaleId, setSelectedSaleId] = useState<number | null>(null)
  const [panelOpen, setPanelOpen] = useState(false)
  const returnFocusRef = useRef<HTMLElement | null>(null)
  const currentPeriodKey = `${period.from}|${period.to}`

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
  const products = useQuery({
    queryKey: ['products'],
    queryFn: fetchProducts,
    enabled: groupBy === 'product' && searchInput.trim() !== '',
    ...queryOptions,
  })

  useEffect(() => {
    setSort({ key: metric, direction: 'desc' })
    setPage(1)
  }, [metric])

  useEffect(() => {
    setSearchInput('')
    setSearchQuery('')
  }, [groupBy, group])

  useEffect(() => {
    setActive(null)
    setSelectedSaleId(null)
    setPanelOpen(false)
    setPage(1)
  }, [period.from, period.to, groupBy, group])

  useEffect(() => {
    const trimmed = searchInput.trim()
    if (!trimmed) {
      setSearchQuery('')
      return
    }
    const timer = window.setTimeout(() => setSearchQuery(trimmed), 250)
    return () => window.clearTimeout(timer)
  }, [searchInput])

  useEffect(() => {
    setPage(1)
  }, [searchQuery])

  const groups = breakdown.data ?? []
  const focusGroup = group
    ? (groups.find((item) => String(item.key) === group) ?? null)
    : null
  const baseGroups = group ? (focusGroup ? [focusGroup] : []) : groups
  const productsById = new Map(
    (products.data ?? []).map((product) => [product.id, product]),
  )
  const filteredGroups = baseGroups.filter((item) =>
    matchesSearch(item, productsById, searchQuery),
  )
  const sortedGroups = sortGroups(filteredGroups, sort)
  const totalPages = Math.max(1, Math.ceil(sortedGroups.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pageRows = sortedGroups.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  )

  useEffect(() => {
    if (page > totalPages) setPage(totalPages)
  }, [page, totalPages])

  const activeForPeriod =
    active?.periodKey === currentPeriodKey ? active : null
  const activeGroup =
    activeForPeriod && activeForPeriod.groupKey
      ? (groups.find(
          (item) => groupKey(item) === activeForPeriod.groupKey,
        ) ?? null)
      : null

  const operations = useQuery({
    queryKey: ['operations', { date_from: period.from, date_to: period.to }],
    queryFn: ({ signal }) =>
      fetchOperations(period.from, period.to, { signal }),
    enabled:
      activeForPeriod !== null &&
      activeGroup !== null &&
      activeGroup.sale_ids.length > 0,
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
      <Card role="region" aria-label="Отчёт по расходам">
        <CardHeader>
          <CardTitle>
            <h2 className="text-lg font-semibold">Отчёт по расходам</h2>
          </CardTitle>
          <CardDescription>Не удалось загрузить расходы</CardDescription>
        </CardHeader>
        <CardContent>
          <p role="alert" className="mb-4 text-sm text-destructive">
            Проверьте период и подключение к API, затем попробуйте ещё раз.
          </p>
          <Button
            type="button"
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
  const columns: ExpenseMetric[] = [
    metric,
    ...EXPENSE_METRICS.filter((item) => item !== metric),
  ]
  const baseMetricTotal = group
    ? baseGroups.reduce(
        (total, item) => total + expenseValue(item.metrics, metric),
        0,
      )
    : expenseValue(data, metric)
  const filteredMetricTotal = filteredGroups.reduce(
    (total, item) => total + expenseValue(item.metrics, metric),
    0,
  )
  const totals =
    !group && searchQuery === ''
      ? {
          commission: data.expenses.commission,
          logistics: data.expenses.logistics,
          advertising: data.expenses.advertising,
          expense_total: data.expense_total,
        }
      : computeTotals(filteredGroups)

  const handleSort = (key: ExpenseMetric) => {
    setSort((current) =>
      current.key === key
        ? {
            key,
            direction: current.direction === 'desc' ? 'asc' : 'desc',
          }
        : { key, direction: 'desc' },
    )
    setPage(1)
  }

  const clearSearch = () => {
    setSearchInput('')
    setSearchQuery('')
    setPage(1)
  }

  return (
    <div className="flex flex-col gap-4 md:gap-6">
      <Card role="region" aria-label="Отчёт по расходам">
        <CardHeader className="gap-2">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="grid min-w-0 gap-1">
              <CardTitle>
                <h2 className="wrap-anywhere text-lg font-semibold">
                  {metricLabels[metric]} · {formatMoney(baseMetricTotal)}
                </h2>
              </CardTitle>
              <CardDescription className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>За период</span>
                <PeriodRange period={period} />
                {(focusGroup || group) && (
                  <span>
                    Группа:{' '}
                    <span className="font-medium text-foreground">
                      {focusGroup ? focusGroup.name : group}
                    </span>
                  </span>
                )}
              </CardDescription>
            </div>
          </div>
          <p className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
            <span>Себестоимость FIFO учитывается отдельно</span>
            <span>·</span>
            <span className="tabular-nums">{formatMoney(data.cost)}</span>
          </p>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
            <div className="grid w-full max-w-sm gap-1.5">
              <Label htmlFor="expense-report-search">
                Поиск по названию или SKU
              </Label>
              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  id="expense-report-search"
                  type="search"
                  value={searchInput}
                  placeholder="Название или SKU"
                  className="pr-9 pl-9"
                  onChange={(event) => {
                    setSearchInput(event.target.value)
                    setPage(1)
                  }}
                />
                {searchInput && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="absolute top-1/2 right-1 -translate-y-1/2"
                    aria-label="Очистить поиск"
                    onClick={clearSearch}
                  >
                    <X aria-hidden="true" />
                  </Button>
                )}
              </div>
            </div>
            <div className="flex min-w-0 flex-col gap-1 md:items-end">
              <span className="sr-only" aria-live="polite">
                {`Сортировка: ${sortLabels[sort.key]}, ${directionLabels[sort.direction]}`}
              </span>
              {searchQuery !== '' && (
                <p
                  role="status"
                  className="wrap-anywhere text-sm text-muted-foreground tabular-nums"
                >
                  {`Найдено ${filteredGroups.length} из ${baseGroups.length} · ${metricLabels[metric]} ${formatMoney(filteredMetricTotal)} из ${formatMoney(baseMetricTotal)}`}
                </p>
              )}
            </div>
          </div>

          {!group && groups.length === 0 && (
            <p
              role="status"
              className="py-4 text-center text-sm text-muted-foreground"
            >
              0 ₽ · За этот период расходов нет
            </p>
          )}
          {group && !focusGroup && (
            <p
              role="status"
              className="py-4 text-center text-sm text-muted-foreground"
            >
              Группа не найдена
            </p>
          )}
          {baseGroups.length > 0 &&
            filteredGroups.length === 0 &&
            searchQuery !== '' && (
              <div
                role="status"
                className="flex flex-col items-center gap-2 py-4 text-center text-sm text-muted-foreground"
              >
                <p>Ничего не найдено</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={clearSearch}
                >
                  Сбросить поиск
                </Button>
              </div>
            )}

          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>
                  {groupBy === 'product' ? 'Товар' : 'Маркетплейс'}
                </TableHead>
                {columns.map((column) => (
                  <SortableHead
                    key={column}
                    metric={column}
                    sort={sort}
                    onSort={handleSort}
                  />
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {pageRows.map((item) => {
                const key = groupKey(item)
                const id = groupDomId(item)
                const expanded = activeForPeriod?.groupKey === key
                const contentId = `expense-report-detail-${id}`
                const product =
                  groupBy === 'product' && typeof item.key === 'number'
                    ? productsById.get(item.key)
                    : undefined
                return (
                  <Fragment key={key}>
                    <TableRow data-group-key={String(item.key)}>
                      <TableCell className="whitespace-normal">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="-ml-2 h-9 max-w-full justify-start px-2 text-left font-medium"
                          aria-expanded={expanded}
                          aria-controls={contentId}
                          onClick={() =>
                            setActive((current) =>
                              current !== null &&
                              current.groupKey === key &&
                              current.periodKey === currentPeriodKey
                                ? null
                                : {
                                    groupKey: key,
                                    periodKey: currentPeriodKey,
                                  },
                            )
                          }
                        >
                          <ChevronRight
                            aria-hidden="true"
                            className={cn(
                              'size-4 transition-transform',
                              expanded && 'rotate-90',
                            )}
                          />
                          <span className="wrap-anywhere">{item.name}</span>
                        </Button>
                        {product && (
                          <span className="block pl-6 text-xs text-muted-foreground">
                            {product.sku}
                          </span>
                        )}
                      </TableCell>
                      {columns.map((column) => (
                        <TableCell
                          key={column}
                          className={cn(
                            'text-right tabular-nums',
                            column === metric && 'bg-primary/5 font-medium',
                          )}
                          data-metric={column}
                          data-selected-column={
                            column === metric ? 'true' : undefined
                          }
                        >
                          {formatMoney(expenseValue(item.metrics, column))}
                        </TableCell>
                      ))}
                    </TableRow>
                    {expanded && (
                      <TableRow className="hover:bg-transparent">
                        <TableCell
                          id={contentId}
                          colSpan={columns.length + 1}
                          className="bg-muted/40 whitespace-normal"
                        >
                          <GroupDrilldown
                            key={`${key}-${currentPeriodKey}-${metric}`}
                            group={item}
                            metric={metric}
                            operations={operations}
                            sales={matchedSales}
                            saleQueries={saleQueries}
                            onOpenSale={(saleId, trigger) => {
                              returnFocusRef.current = trigger
                              setSelectedSaleId(saleId)
                              setPanelOpen(true)
                            }}
                          />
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
                {columns.map((column) => (
                  <TableCell
                    key={column}
                    className="text-right font-medium tabular-nums"
                    data-total-metric={column}
                  >
                    {formatMoney(totals[column])}
                  </TableCell>
                ))}
              </TableRow>
            </TableFooter>
          </Table>

          {totalPages > 1 && (
            <nav
              aria-label="Страницы отчёта"
              className="flex flex-wrap items-center justify-between gap-2"
            >
              <span className="text-sm text-muted-foreground">
                Страница {safePage} из {totalPages}
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={safePage <= 1}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                >
                  Предыдущая
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={safePage >= totalPages}
                  onClick={() =>
                    setPage((current) => Math.min(totalPages, current + 1))
                  }
                >
                  Следующая
                </Button>
              </div>
            </nav>
          )}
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
