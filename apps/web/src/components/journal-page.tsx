import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'

import { ArrowDown, ArrowUp, ArrowUpDown, ListFilter } from 'lucide-react'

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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  fetchOperations,
  fetchProducts,
  type Operation,
  type Product,
} from '@/lib/api'
import {
  formatDate,
  formatMarketplace,
  formatMoney,
  formatQuantity,
} from '@/lib/format'
import {
  DEFAULT_JOURNAL_FILTERS,
  JOURNAL_METRIC_LABELS,
  type JournalFilters,
  type JournalMetric,
} from '@/lib/journal-view'
import { periodToSearch } from '@/lib/search'
import { cn } from '@/lib/utils'
import type { Period } from '@/lib/period'

const queryOptions = {
  networkMode: 'always' as const,
  retry: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
}

function productLabel(product: Product | undefined, productId: number) {
  return product ? product.name : `Товар #${productId}`
}

const columns = [
  ['date', 'Дата', 'дате'],
  ['kind', 'Тип', 'типу'],
  ['product', 'Товар', 'товару'],
  ['quantity', 'Количество', 'количеству'],
  ['price', 'Цена', 'цене'],
  ['marketplace', 'Площадка', 'площадке'],
] as const

type Column = (typeof columns)[number][0]
type Sort = { column: Column; ascending: boolean }
const defaultSort: Sort = { column: 'date', ascending: true }
const collator = new Intl.Collator('ru', { numeric: true })

function sortValue(operation: Operation, column: Column, products: Map<number, Product>) {
  switch (column) {
    case 'price':
      return operation.kind === 'sale' ? operation.unit_price : operation.unit_cost
    case 'marketplace':
      return operation.kind === 'sale' ? formatMarketplace(operation.marketplace) : null
    case 'product':
      return productLabel(products.get(operation.product_id), operation.product_id)
    case 'kind':
      return operation.kind === 'sale' ? 'Продажа' : 'Поступление'
    default:
      return operation[column]
  }
}

function JournalFilter({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string
  value: string
  options: [string, string][]
  onChange: (value: string) => void
  disabled?: boolean
}) {
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger aria-label={label} size="sm" className="w-full min-w-0 sm:w-44">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map(([id, name]) => (
          <SelectItem key={id} value={id}>{name}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function JournalHeader({
  sort,
  onSort,
}: {
  sort: Sort
  onSort: (sort: Sort) => void
}) {
  return (
    <TableHeader>
      <TableRow>
        {columns.map(([column, label, field]) => {
          const active = sort.column === column
          const numeric = column === 'quantity' || column === 'price'
          const Icon = !active ? ArrowUpDown : sort.ascending ? ArrowUp : ArrowDown
          return (
            <TableHead
              key={column}
              className={cn(numeric && 'text-right')}
              aria-sort={!active ? 'none' : sort.ascending ? 'ascending' : 'descending'}
            >
              <Button
                variant="ghost"
                size="sm"
                className="-mx-2 px-2"
                aria-label={`Сортировать по ${field}`}
                onClick={() => onSort({
                  column,
                  ascending: active ? !sort.ascending : !numeric,
                })}
              >
                {label}
                <Icon aria-hidden="true" className={cn('size-4', !active && 'text-muted-foreground')} />
              </Button>
            </TableHead>
          )
        })}
      </TableRow>
    </TableHeader>
  )
}

function OperationRow({
  operation,
  product,
  onOpenSale,
}: {
  operation: Operation
  product: Product | undefined
  onOpenSale: (saleId: number, trigger: HTMLElement) => void
}) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const name = productLabel(product, operation.product_id)

  if (operation.kind === 'purchase') {
    return (
      <TableRow>
        <TableCell>{formatDate(operation.date)}</TableCell>
        <TableCell>Поступление</TableCell>
        <TableCell>{name}</TableCell>
        <TableCell className="text-right tabular-nums">
          {formatQuantity(operation.quantity)}
        </TableCell>
        <TableCell className="text-right tabular-nums">
          {formatMoney(operation.unit_cost)}
        </TableCell>
        <TableCell className="text-muted-foreground">—</TableCell>
      </TableRow>
    )
  }

  const openSale = () => {
    if (triggerRef.current) onOpenSale(operation.id, triggerRef.current)
  }

  return (
    <TableRow
      className="cursor-pointer"
      onClick={openSale}
    >
      <TableCell>{formatDate(operation.date)}</TableCell>
      <TableCell>
        <SaleDetailsButton
          ref={triggerRef}
          sale={operation}
          subject={name}
          showOperationType
          onOpen={openSale}
        />
      </TableCell>
      <TableCell>{name}</TableCell>
      <TableCell className="text-right tabular-nums">
        {formatQuantity(operation.quantity)}
      </TableCell>
      <TableCell className="text-right tabular-nums">
        {formatMoney(operation.unit_price)}
      </TableCell>
      <TableCell>{formatMarketplace(operation.marketplace)}</TableCell>
    </TableRow>
  )
}

function LoadingJournal({ salesOnly }: { salesOnly: boolean }) {
  return (
    <Card aria-busy="true">
      <CardHeader>
        <CardTitle>{salesOnly ? 'Продажи за период' : 'Операции за период'}</CardTitle>
        <CardDescription role="status">
          {salesOnly ? 'Загрузка продаж…' : 'Загрузка журнала…'}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-2/3" />
      </CardContent>
    </Card>
  )
}

export function JournalPage({
  period,
  metric,
  filters,
  onFiltersChange,
}: {
  period: Period
  metric: JournalMetric | null
  filters: JournalFilters
  onFiltersChange: (filters: JournalFilters) => void
}) {
  const [sort, setSort] = useState(defaultSort)
  const [selectedSaleId, setSelectedSaleId] = useState<number | null>(null)
  const [panelOpen, setPanelOpen] = useState(false)
  const returnFocusRef = useRef<HTMLElement | null>(null)
  const salesOnly = metric !== null
  const metricLabel = metric ? JOURNAL_METRIC_LABELS[metric] : null

  const products = useQuery({
    queryKey: ['products'],
    queryFn: fetchProducts,
    ...queryOptions,
  })
  const operations = useQuery({
    queryKey: [
      'operations',
      { date_from: period.from, date_to: period.to },
    ],
    queryFn: ({ signal }) =>
      fetchOperations(period.from, period.to, { signal }),
    ...queryOptions,
  })

  if (products.isPending || operations.isPending) {
    return <LoadingJournal salesOnly={salesOnly} />
  }

  if (products.isError || operations.isError) {
    const retrying = products.isFetching || operations.isFetching
    return (
      <Card>
        <CardHeader>
          <CardTitle>
            {salesOnly ? 'Продажи за период' : 'Операции за период'}
          </CardTitle>
          <CardDescription>
            {salesOnly ? 'Не удалось загрузить продажи' : 'Не удалось загрузить журнал'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p role="alert" className="mb-4 text-sm text-destructive">
            Проверьте подключение к API и попробуйте ещё раз.
          </p>
          <Button
            disabled={retrying}
            onClick={() => {
              if (products.isError) void products.refetch()
              if (operations.isError) void operations.refetch()
            }}
          >
            Повторить
          </Button>
        </CardContent>
      </Card>
    )
  }

  const allItems = operations.data
  const periodItems = salesOnly
    ? allItems.filter((operation) => operation.kind === 'sale')
    : allItems
  const productsById = new Map(products.data.map((product) => [product.id, product]))
  const effectiveFilters: JournalFilters = {
    ...filters,
    product:
      filters.product === 'all' || productsById.has(filters.product)
        ? filters.product
        : 'all',
    marketplace: filters.kind === 'purchase' ? 'all' : filters.marketplace,
  }
  const isDefaultView =
    Object.values(filters).every((value) => value === 'all') &&
    sort.column === defaultSort.column && sort.ascending === defaultSort.ascending
  const items = periodItems.filter((operation) =>
    (effectiveFilters.kind === 'all' || effectiveFilters.kind === operation.kind) &&
    (effectiveFilters.product === 'all' ||
      effectiveFilters.product === operation.product_id) &&
    (effectiveFilters.marketplace === 'all' ||
      (operation.kind === 'sale' &&
        effectiveFilters.marketplace === operation.marketplace)),
  )
  items.sort((left, right) => {
    const a = sortValue(left, sort.column, productsById)
    const b = sortValue(right, sort.column, productsById)
    if (a === null || b === null) return Number(a === null) - Number(b === null)
    const order = typeof a === 'number' && typeof b === 'number'
      ? a - b
      : collator.compare(String(a), String(b))
    return sort.ascending ? order : -order
  })

  return (
    <>
      <Card>
        <CardHeader>
          <h2
            data-slot="card-title"
            className="leading-none font-semibold"
          >
            {metric ? `Продажи · ${metricLabel}` : 'Операции за период'}
          </h2>
        </CardHeader>
        <CardContent className="grid gap-4">
          {metric && (
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg bg-muted px-3 py-2 text-sm">
              <div className="grid gap-1">
                <p className="flex items-center gap-2 font-medium">
                  <ListFilter aria-hidden="true" className="size-4 shrink-0" />
                  Только продажи · {periodItems.length} из {allItems.length} операций
                </p>
                {items.length > 0 && (
                  <p className="text-muted-foreground">
                    Откройте продажу, чтобы увидеть показатель «{metricLabel}» и его расчёт.
                  </p>
                )}
              </div>
              <Button asChild variant="outline" size="sm">
                <Link
                  to="/journal"
                  search={periodToSearch(period)}
                  resetScroll={false}
                >
                  Все операции
                </Link>
              </Button>
            </div>
          )}
          {periodItems.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {!salesOnly && (
                <JournalFilter
                  label="Тип операции"
                  value={effectiveFilters.kind}
                  options={[
                    ['all', 'Все операции'],
                    ['purchase', 'Поступления'],
                    ['sale', 'Продажи'],
                  ]}
                  onChange={(kind) => {
                    if (kind !== 'all' && kind !== 'purchase' && kind !== 'sale') return
                    onFiltersChange({
                      ...filters,
                      kind,
                      marketplace: kind === 'purchase' ? 'all' : filters.marketplace,
                    })
                  }}
                />
              )}
              <JournalFilter
                label="Товар"
                value={
                  effectiveFilters.product === 'all'
                    ? 'all'
                    : String(effectiveFilters.product)
                }
                options={[
                  ['all', 'Все товары'],
                  ...products.data.map((product): [string, string] => [String(product.id), product.name]),
                ]}
                onChange={(product) => {
                  const parsed =
                    product === 'all'
                      ? 'all'
                      : /^[1-9]\d*$/.test(product)
                        ? Number(product)
                        : 'all'
                  onFiltersChange({ ...filters, product: parsed })
                }}
              />
              <JournalFilter
                label="Площадка"
                value={effectiveFilters.marketplace}
                disabled={effectiveFilters.kind === 'purchase'}
                options={[['all', 'Все площадки'], ['ozon', 'Ozon'], ['wb', 'WB']]}
                onChange={(marketplace) => {
                  if (marketplace !== 'all' && marketplace !== 'ozon' && marketplace !== 'wb') return
                  onFiltersChange({ ...filters, marketplace })
                }}
              />
              <Button
                variant="ghost"
                size="sm"
                disabled={isDefaultView}
                onClick={() => {
                  onFiltersChange(DEFAULT_JOURNAL_FILTERS)
                  setSort(defaultSort)
                }}
              >
                Сбросить
              </Button>
            </div>
          )}
          {items.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {periodItems.length > 0
                ? 'Нет операций по выбранным фильтрам'
                : salesOnly
                  ? 'За этот период продаж нет'
                  : 'За этот период операций нет'}
            </p>
          ) : (
            <Table>
              <JournalHeader sort={sort} onSort={setSort} />
              <TableBody>
                {items.map((operation) => (
                  <OperationRow
                    key={`${operation.kind}-${operation.id}`}
                    operation={operation}
                    product={productsById.get(operation.product_id)}
                    onOpenSale={(saleId, trigger) => {
                      returnFocusRef.current = trigger
                      setSelectedSaleId(saleId)
                      setPanelOpen(true)
                    }}
                  />
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      <SalePanel
        saleId={selectedSaleId}
        open={panelOpen}
        onOpenChange={setPanelOpen}
        returnFocusRef={returnFocusRef}
      />
    </>
  )
}
