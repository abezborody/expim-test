import { Fragment, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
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
import { fetchInventory, fetchProducts, type InventoryItem, type Product } from '@/lib/api'
import { formatDate, formatMoney, formatQuantity } from '@/lib/format'
import type { Period } from '@/lib/period'

const queryOptions = {
  networkMode: 'always' as const,
  retry: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
}

function productLabel(product: Product | undefined, productId: number) {
  if (!product) return `Товар #${productId}`
  return product.name
}

function InventoryRow({
  item,
  product,
}: {
  item: InventoryItem
  product: Product | undefined
}) {
  const [open, setOpen] = useState(false)
  const contentId = `inventory-batches-${item.product_id}`
  const name = productLabel(product, item.product_id)

  return (
    <Fragment>
      <TableRow>
        <TableCell>
          <Button
            variant="ghost"
            size="sm"
            className="-ml-3 h-auto max-w-full flex-col items-start gap-0.5 whitespace-normal px-3 py-1.5 text-left"
            aria-label={`Партии товара ${name}`}
            aria-expanded={open}
            aria-controls={contentId}
            onClick={() => setOpen((value) => !value)}
          >
            <span className="flex items-center gap-1.5 font-medium">
              <ChevronRight
                aria-hidden="true"
                className={open ? 'size-4 rotate-90 transition-transform' : 'size-4 transition-transform'}
              />
              {name}
            </span>
            <span className="pl-5.5 text-xs text-muted-foreground">
              {product?.sku ?? `#${item.product_id}`}
            </span>
          </Button>
        </TableCell>
        <TableCell className="text-right tabular-nums">{formatQuantity(item.quantity)}</TableCell>
        <TableCell className="text-right tabular-nums">{formatMoney(item.value)}</TableCell>
        <TableCell className="text-right tabular-nums">
          {formatMoney(item.average_unit_cost)}
        </TableCell>
      </TableRow>
      {open && (
        <TableRow id={contentId} className="hover:bg-transparent">
          <TableCell colSpan={4} className="bg-muted/40">
            <div className="flex flex-col gap-2 py-1">
              <span className="text-xs font-medium text-muted-foreground">
                Партии товара {name}
              </span>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Дата</TableHead>
                    <TableHead className="text-right">Остаток</TableHead>
                    <TableHead className="text-right">Цена</TableHead>
                    <TableHead className="text-right">Стоимость</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {item.batches.map((batch) => (
                    <TableRow key={batch.batch_id}>
                      <TableCell>{formatDate(batch.date)}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatQuantity(batch.quantity)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatMoney(batch.unit_cost)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatMoney(batch.value)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </TableCell>
        </TableRow>
      )}
    </Fragment>
  )
}

function LoadingInventory() {
  return (
    <Card aria-busy="true">
      <CardHeader>
        <CardTitle>Склад</CardTitle>
        <CardDescription role="status">Загрузка остатков…</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-2/3" />
      </CardContent>
    </Card>
  )
}

export function InventoryPage({ period }: { period: Period }) {
  const products = useQuery({
    queryKey: ['products'],
    queryFn: fetchProducts,
    ...queryOptions,
  })
  const inventory = useQuery({
    queryKey: ['inventory', { date_to: period.to || null }],
    queryFn: ({ signal }) => fetchInventory(period.to || undefined, { signal }),
    ...queryOptions,
  })

  if (products.isPending || inventory.isPending) {
    return <LoadingInventory />
  }

  if (products.isError || inventory.isError) {
    const retrying = products.isFetching || inventory.isFetching
    return (
      <Card>
        <CardHeader>
          <CardTitle>Склад</CardTitle>
          <CardDescription>Не удалось загрузить остатки</CardDescription>
        </CardHeader>
        <CardContent>
          <p role="alert" className="mb-4 text-sm text-destructive">
            Проверьте подключение к API и попробуйте ещё раз.
          </p>
          <Button
            disabled={retrying}
            onClick={() => {
              if (products.isError) void products.refetch()
              if (inventory.isError) void inventory.refetch()
            }}
          >
            Повторить
          </Button>
        </CardContent>
      </Card>
    )
  }

  const items = inventory.data ?? []
  const productsById = new Map((products.data ?? []).map((product) => [product.id, product]))

  return (
    <Card>
      <CardHeader>
        <CardTitle>Общий склад Ozon и WB</CardTitle>
        <CardDescription>Товары с положительным остатком</CardDescription>
        <CardAction>
          <span className="text-sm text-muted-foreground">
            {period.to ? `на ${formatDate(period.to)}` : 'на последнюю операцию'}
          </span>
        </CardAction>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            На складе нет товаров
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Товар</TableHead>
                <TableHead className="text-right">Количество</TableHead>
                <TableHead className="text-right">Стоимость</TableHead>
                <TableHead className="text-right">Средняя цена</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <InventoryRow
                  key={item.product_id}
                  item={item}
                  product={productsById.get(item.product_id)}
                />
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}
