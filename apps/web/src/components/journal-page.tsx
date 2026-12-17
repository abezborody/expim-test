import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { ListFilter } from 'lucide-react'

import { SalePanel } from '@/components/sale-panel'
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
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  fetchOperations,
  fetchProducts,
  type Operation,
  type Product,
  type Sale,
} from '@/lib/api'
import {
  formatDate,
  formatMarketplace,
  formatMoney,
  formatQuantity,
} from '@/lib/format'
import {
  JOURNAL_METRIC_LABELS,
  type JournalMetric,
} from '@/lib/journal-view'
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
        <Button
          ref={triggerRef}
          variant="link"
          size="sm"
          className="h-auto p-0 font-medium"
          aria-label={`Открыть продажу ${name} от ${formatDate(operation.date)}`}
          onClick={(event) => {
            event.stopPropagation()
            openSale()
          }}
        >
          Продажа
        </Button>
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
}: {
  period: Period
  metric: JournalMetric | null
}) {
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

  const allItems = operations.data ?? []
  const items = metric
    ? allItems.filter((operation): operation is Sale => operation.kind === 'sale')
    : allItems
  const productsById = new Map(
    (products.data ?? []).map((product) => [product.id, product]),
  )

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
          {!metric && <CardDescription>Поступления и продажи по датам</CardDescription>}
        </CardHeader>
        <CardContent className="grid gap-4">
          {metric && (
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg bg-muted px-3 py-2 text-sm">
              <div className="grid gap-1">
                <p className="flex items-center gap-2 font-medium">
                  <ListFilter aria-hidden="true" className="size-4 shrink-0" />
                  Только продажи · {items.length} из {allItems.length} операций
                </p>
                {items.length > 0 && (
                  <p className="text-muted-foreground">
                    Откройте продажу, чтобы увидеть показатель «{metricLabel}» и его расчёт.
                  </p>
                )}
              </div>
              <Button asChild variant="outline" size="sm">
                <a href="#journal">Все операции</a>
              </Button>
            </div>
          )}
          {items.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {salesOnly
                ? 'За этот период продаж нет'
                : 'За этот период операций нет'}
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Дата</TableHead>
                  <TableHead>Тип</TableHead>
                  <TableHead>Товар</TableHead>
                  <TableHead className="text-right">Количество</TableHead>
                  <TableHead className="text-right">Цена</TableHead>
                  <TableHead>Площадка</TableHead>
                </TableRow>
              </TableHeader>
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
