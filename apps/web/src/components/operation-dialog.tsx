import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { PlusIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  ApiError,
  createPurchase,
  fetchProducts,
  type Purchase,
  type PurchaseInput,
} from '@/lib/api'
import { parseRublesToKopecks } from '@/lib/format'
import type { Period } from '@/lib/period'

const queryOptions = {
  networkMode: 'always' as const,
  retry: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
}

type FieldName = 'date' | 'product_id' | 'quantity' | 'unit_cost'
type FieldErrors = Partial<Record<FieldName, string>>

const fieldLabels: Record<FieldName, string> = {
  date: 'Укажите корректную дату',
  product_id: 'Выберите товар из каталога',
  quantity: 'Количество должно быть положительным целым числом',
  unit_cost: 'Цена должна быть неотрицательным числом',
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function fieldErrorsFromResponse(body: unknown): FieldErrors {
  const errors: FieldErrors = {}
  if (!isRecord(body) || !Array.isArray(body.detail)) return errors
  for (const issue of body.detail) {
    if (!isRecord(issue) || !Array.isArray(issue.loc)) continue
    const field = [...issue.loc]
      .reverse()
      .find(
        (part): part is FieldName =>
          typeof part === 'string' && part in fieldLabels,
      )
    if (field && !errors[field]) {
      errors[field] = fieldLabels[field]
    }
  }
  return errors
}

function invalidateOperationData(queryClient: ReturnType<typeof useQueryClient>) {
  void Promise.all([
    queryClient.invalidateQueries({ queryKey: ['summary'] }),
    queryClient.invalidateQueries({ queryKey: ['breakdown'] }),
    queryClient.invalidateQueries({ queryKey: ['inventory'] }),
    queryClient.invalidateQueries({ queryKey: ['operations'] }),
    queryClient.invalidateQueries({ queryKey: ['sale'] }),
  ])
}

export function OperationDialog({
  period,
  onCreated,
}: {
  period: Period
  onCreated: (purchase: Purchase) => void
}) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [date, setDate] = useState('')
  const [productId, setProductId] = useState('')
  const [quantity, setQuantity] = useState('')
  const [unitCost, setUnitCost] = useState('')
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const submittingRef = useRef(false)

  const products = useQuery({
    queryKey: ['products'],
    queryFn: fetchProducts,
    enabled: open,
    ...queryOptions,
  })

  const mutation = useMutation({
    mutationFn: (input: PurchaseInput) => createPurchase(input),
    onSuccess: (purchase) => {
      submittingRef.current = false
      invalidateOperationData(queryClient)
      onCreated(purchase)
      setOpen(false)
    },
    onError: (error) => {
      submittingRef.current = false
      if (error instanceof ApiError && error.status === 422) {
        const errors = fieldErrorsFromResponse(error.body)
        setFieldErrors(errors)
        setSubmitError(
          Object.keys(errors).length > 0
            ? 'Проверьте отмеченные поля.'
            : 'Проверьте введённые данные.',
        )
      } else if (error instanceof ApiError && error.status === 404) {
        setSubmitError('Товар не найден. Обновите каталог и попробуйте ещё раз.')
      } else {
        setSubmitError(
          'Не удалось сохранить операцию. Проверьте подключение к API и попробуйте ещё раз.',
        )
      }
    },
  })

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && submittingRef.current) return
    if (nextOpen) {
      setDate(period.to || period.from || '')
      setProductId('')
      setQuantity('')
      setUnitCost('')
      setFieldErrors({})
      setSubmitError(null)
      submittingRef.current = false
      mutation.reset()
    }
    setOpen(nextOpen)
  }

  const clearFieldError = (field: FieldName) => {
    setFieldErrors((current) => {
      if (!current[field]) return current
      const next = { ...current }
      delete next[field]
      return next
    })
  }

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submittingRef.current) return

    const errors: FieldErrors = {}
    if (!date) errors.date = 'Укажите дату'
    if (!productId) errors.product_id = 'Выберите товар из каталога'

    const quantityText = quantity.trim()
    const parsedQuantity = /^-?\d+$/.test(quantityText)
      ? Number(quantityText)
      : Number.NaN
    if (!Number.isSafeInteger(parsedQuantity)) {
      errors.quantity = 'Введите целое количество'
    }

    const kopecks = parseRublesToKopecks(unitCost)
    if (kopecks === null) {
      errors.unit_cost = 'Введите цену в рублях, например 12,05'
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors)
      setSubmitError('Проверьте заполнение полей.')
      return
    }
    if (kopecks === null) return

    submittingRef.current = true
    setFieldErrors({})
    setSubmitError(null)
    mutation.mutate({
      date,
      product_id: Number(productId),
      quantity: parsedQuantity,
      unit_cost: kopecks,
    })
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button size="sm">
          <PlusIcon aria-hidden="true" />
          Операция
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Операция</DialogTitle>
          <DialogDescription>
            Укажите дату, товар, количество и цену за единицу.
          </DialogDescription>
        </DialogHeader>

        <form className="grid gap-4" onSubmit={handleSubmit} noValidate>
          <div className="grid gap-2">
            <Label htmlFor="operation-kind">Тип операции</Label>
            <Select value="purchase">
              <SelectTrigger
                id="operation-kind"
                className="w-full"
                aria-label="Тип операции"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="purchase">Поступление</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="operation-date">Дата</Label>
            <Input
              id="operation-date"
              type="date"
              value={date}
              aria-invalid={fieldErrors.date ? true : undefined}
              aria-describedby={fieldErrors.date ? 'operation-date-error' : undefined}
              onChange={(event) => {
                setDate(event.target.value)
                clearFieldError('date')
              }}
            />
            {fieldErrors.date && (
              <p id="operation-date-error" className="text-sm text-destructive">
                {fieldErrors.date}
              </p>
            )}
          </div>

          <div className="grid gap-2">
            <Label htmlFor="operation-product">Товар</Label>
            <Select
              value={productId}
              disabled={products.isPending || products.isError}
              onValueChange={(value) => {
                setProductId(value)
                clearFieldError('product_id')
              }}
            >
              <SelectTrigger
                id="operation-product"
                className="w-full"
                aria-label="Товар"
                aria-invalid={fieldErrors.product_id ? true : undefined}
                aria-describedby={
                  fieldErrors.product_id ? 'operation-product-error' : undefined
                }
              >
                <SelectValue
                  placeholder={
                    products.isPending ? 'Загрузка товаров…' : 'Выберите товар'
                  }
                />
              </SelectTrigger>
              <SelectContent>
                {(products.data ?? []).map((product) => (
                  <SelectItem key={product.id} value={String(product.id)}>
                    {product.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {products.isPending && (
              <p role="status" className="text-sm text-muted-foreground">
                Загрузка товаров…
              </p>
            )}
            {products.isError && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p role="alert" className="text-sm text-destructive">
                  Не удалось загрузить товары
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={products.isFetching}
                  onClick={() => void products.refetch()}
                >
                  Повторить
                </Button>
              </div>
            )}
            {fieldErrors.product_id && (
              <p id="operation-product-error" className="text-sm text-destructive">
                {fieldErrors.product_id}
              </p>
            )}
          </div>

          <div className="grid gap-2">
            <Label htmlFor="operation-quantity">Количество</Label>
            <Input
              id="operation-quantity"
              inputMode="numeric"
              value={quantity}
              aria-invalid={fieldErrors.quantity ? true : undefined}
              aria-describedby={
                fieldErrors.quantity ? 'operation-quantity-error' : undefined
              }
              onChange={(event) => {
                setQuantity(event.target.value)
                clearFieldError('quantity')
              }}
            />
            {fieldErrors.quantity && (
              <p id="operation-quantity-error" className="text-sm text-destructive">
                {fieldErrors.quantity}
              </p>
            )}
          </div>

          <div className="grid gap-2">
            <Label htmlFor="operation-unit-cost">Цена за единицу</Label>
            <Input
              id="operation-unit-cost"
              inputMode="decimal"
              placeholder="Например, 12,05"
              value={unitCost}
              aria-invalid={fieldErrors.unit_cost ? true : undefined}
              aria-describedby={
                fieldErrors.unit_cost ? 'operation-unit-cost-error' : undefined
              }
              onChange={(event) => {
                setUnitCost(event.target.value)
                clearFieldError('unit_cost')
              }}
            />
            {fieldErrors.unit_cost && (
              <p id="operation-unit-cost-error" className="text-sm text-destructive">
                {fieldErrors.unit_cost}
              </p>
            )}
          </div>

          {submitError && (
            <p role="alert" className="text-sm text-destructive">
              {submitError}
            </p>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={mutation.isPending}
              onClick={() => handleOpenChange(false)}
            >
              Отмена
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              Сохранить
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
