import type { RefObject } from 'react'
import { useQuery } from '@tanstack/react-query'

import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import {
  fetchProducts,
  fetchSale,
  type Expenses,
  type Product,
  type SaleDetail,
} from '@/lib/api'
import {
  formatDate,
  formatMarketplace,
  formatMoney,
  formatPercent,
} from '@/lib/format'

const queryOptions = {
  networkMode: 'always' as const,
  retry: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
}

const expenseRows: Array<{ key: keyof Expenses; label: string }> = [
  { key: 'commission', label: 'Комиссия' },
  { key: 'logistics', label: 'Логистика' },
  { key: 'advertising', label: 'Реклама' },
]

function productName(product: Product | undefined, productId: number) {
  return product ? product.name : `Товар #${productId}`
}

function SaleBreakdown({
  sale,
  product,
}: {
  sale: SaleDetail
  product: Product | undefined
}) {
  return (
    <div className="flex flex-col gap-4 overflow-y-auto px-4 pb-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium">
          {productName(product, sale.product_id)}
        </span>
        <span className="tabular-nums">
          {sale.quantity} × {formatMoney(sale.unit_price)}
        </span>
      </div>

      <dl className="flex flex-col gap-2 text-sm">
        <div className="flex items-baseline justify-between gap-4">
          <dt>Выручка</dt>
          <dd className="tabular-nums">{formatMoney(sale.metrics.revenue)}</dd>
        </div>

        <div className="flex flex-col gap-1">
          <div className="flex items-baseline justify-between gap-4">
            <dt>Себестоимость FIFO</dt>
            <dd className="tabular-nums">{formatMoney(-sale.metrics.cost)}</dd>
          </div>
          <ul className="flex flex-col gap-1 pl-3 text-xs text-muted-foreground">
            {sale.allocations.map((line) => (
              <li
                key={line.batch_id}
                className="flex items-baseline justify-between gap-3"
              >
                <span>{formatDate(line.date)}</span>
                <span className="tabular-nums">
                  {line.quantity} × {formatMoney(line.unit_cost)}
                </span>
                <span className="tabular-nums text-foreground">
                  {formatMoney(line.value)}
                </span>
              </li>
            ))}
          </ul>
        </div>

        {expenseRows.map(({ key, label }) => (
          <div
            key={key}
            className="flex items-baseline justify-between gap-4"
          >
            <dt>{label}</dt>
            <dd className="tabular-nums">
              {formatMoney(-sale.metrics.expenses[key])}
            </dd>
          </div>
        ))}

        <div className="flex items-baseline justify-between gap-4 border-t pt-2 font-medium">
          <dt>Прибыль</dt>
          <dd className="tabular-nums">{formatMoney(sale.metrics.profit)}</dd>
        </div>

        <div className="flex items-baseline justify-between gap-4">
          <dt>Маржа</dt>
          <dd className="tabular-nums">
            {formatPercent(sale.metrics.margin_percent)}
          </dd>
        </div>
      </dl>
    </div>
  )
}

export function SalePanel({
  saleId,
  open,
  onOpenChange,
  returnFocusRef,
}: {
  saleId: number | null
  open: boolean
  onOpenChange: (open: boolean) => void
  returnFocusRef?: RefObject<HTMLElement | null>
}) {
  const products = useQuery({
    queryKey: ['products'],
    queryFn: fetchProducts,
    enabled: open,
    ...queryOptions,
  })
  const sale = useQuery({
    queryKey: ['sale', saleId],
    queryFn: ({ signal }) => fetchSale(saleId ?? 0, { signal }),
    enabled: open && saleId !== null,
    staleTime: Number.POSITIVE_INFINITY,
    ...queryOptions,
  })

  const detail = sale.data
  const product = detail
    ? products.data?.find((item) => item.id === detail.product_id)
    : undefined

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-md"
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          returnFocusRef?.current?.focus()
        }}
      >
        <SheetHeader>
          <SheetTitle>
            {detail
              ? `Продажа · ${formatMarketplace(detail.marketplace)} · ${formatDate(detail.date)}`
              : 'Продажа'}
          </SheetTitle>
          <SheetDescription className="sr-only">
            Расчёт прибыли, партий FIFO и расходов продажи
          </SheetDescription>
        </SheetHeader>

        {sale.isPending || (sale.isSuccess && products.isPending) ? (
          <div
            role="status"
            className="flex flex-col gap-3 px-4 pb-4 text-sm text-muted-foreground"
          >
            Загрузка расчёта продажи…
            <Skeleton className="h-6 w-full" />
            <Skeleton className="h-6 w-full" />
            <Skeleton className="h-6 w-2/3" />
          </div>
        ) : sale.isError ? (
          <div className="flex flex-col gap-3 px-4 pb-4">
            <p className="text-sm text-muted-foreground">
              Не удалось загрузить расчёт продажи
            </p>
            <p role="alert" className="text-sm text-destructive">
              Проверьте подключение к API и попробуйте ещё раз.
            </p>
            <Button
              className="self-start"
              disabled={sale.isFetching}
              onClick={() => void sale.refetch()}
            >
              Повторить
            </Button>
          </div>
        ) : detail ? (
          <SaleBreakdown sale={detail} product={product} />
        ) : null}
      </SheetContent>
    </Sheet>
  )
}
