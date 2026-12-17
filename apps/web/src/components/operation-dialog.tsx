import { useRef, useState, type ReactNode } from 'react'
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
  createSale,
  fetchProducts,
  parseShortage,
  type Expenses,
  type Marketplace,
  type Operation,
  type PurchaseInput,
  type SaleInput,
} from '@/lib/api'
import {
  formatDate,
  formatMarketplace,
  formatQuantity,
  parseRublesToKopecks,
} from '@/lib/format'
import type { Period } from '@/lib/period'
import { cn } from '@/lib/utils'

const queryOptions = {
  networkMode: 'always' as const,
  retry: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
}

type OperationKind = 'purchase' | 'sale'
type ExpenseField = 'commission' | 'logistics' | 'advertising'
type FieldName =
  | 'date'
  | 'product_id'
  | 'quantity'
  | 'price'
  | 'marketplace'
  | ExpenseField
type FieldErrors = Partial<Record<FieldName, string>>
type Submission =
  | { kind: 'purchase'; input: PurchaseInput }
  | { kind: 'sale'; input: SaleInput }

const expenseFields: Array<{ key: ExpenseField; label: string }> = [
  { key: 'commission', label: 'Комиссия' },
  { key: 'logistics', label: 'Логистика' },
  { key: 'advertising', label: 'Реклама' },
]

const serverFieldMap: Record<
  string,
  { field: FieldName; message: string }
> = {
  date: { field: 'date', message: 'Укажите корректную дату' },
  product_id: { field: 'product_id', message: 'Выберите товар из каталога' },
  quantity: {
    field: 'quantity',
    message: 'Количество должно быть положительным целым числом',
  },
  unit_cost: {
    field: 'price',
    message: 'Цена должна быть неотрицательным числом',
  },
  unit_price: {
    field: 'price',
    message: 'Цена должна быть неотрицательным числом',
  },
  marketplace: {
    field: 'marketplace',
    message: 'Выберите площадку товара',
  },
  commission: {
    field: 'commission',
    message: 'Расход должен быть неотрицательным числом',
  },
  logistics: {
    field: 'logistics',
    message: 'Расход должен быть неотрицательным числом',
  },
  advertising: {
    field: 'advertising',
    message: 'Расход должен быть неотрицательным числом',
  },
}

const emptyExpenses: Record<ExpenseField, string> = {
  commission: '',
  logistics: '',
  advertising: '',
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function fieldErrorsFromResponse(body: unknown): FieldErrors {
  const errors: FieldErrors = {}
  if (!isRecord(body) || !Array.isArray(body.detail)) return errors
  for (const issue of body.detail) {
    if (!isRecord(issue) || !Array.isArray(issue.loc)) continue
    const limitError =
      issue.type === 'less_than_equal' || issue.type === 'safe_integer_limit'
    for (const part of [...issue.loc].reverse()) {
      if (typeof part !== 'string') continue
      const mapping = serverFieldMap[part]
      if (mapping) {
        if (!errors[mapping.field]) {
          errors[mapping.field] = limitError
            ? 'Слишком большое значение'
            : mapping.message
        }
        break
      }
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

export function OperationTrigger({
  mobile = false,
  className,
}: {
  mobile?: boolean
  className?: string
}) {
  return (
    <DialogTrigger asChild>
      <Button
        type="button"
        size="sm"
        variant={mobile ? 'ghost' : 'default'}
        aria-label="Добавить операцию"
        className={cn(
          !mobile && 'w-full justify-start group-data-[collapsible=icon]:size-8 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0',
          className,
        )}
      >
        <PlusIcon aria-hidden="true" className={mobile ? 'size-5' : undefined} />
        {mobile ? 'Операция' : (
          <span className="group-data-[collapsible=icon]:sr-only">Добавить операцию</span>
        )}
      </Button>
    </DialogTrigger>
  )
}

export function OperationDialog({
  period,
  onCreated,
  children,
}: {
  period: Period
  onCreated: (operation: Operation) => void
  children: ReactNode
}) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<OperationKind>('purchase')
  const [date, setDate] = useState('')
  const [productId, setProductId] = useState('')
  const [marketplace, setMarketplace] = useState('')
  const [quantity, setQuantity] = useState('')
  const [price, setPrice] = useState('')
  const [expenseInputs, setExpenseInputs] =
    useState<Record<ExpenseField, string>>(emptyExpenses)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const submittingRef = useRef(false)

  const products = useQuery({
    queryKey: ['products'],
    queryFn: fetchProducts,
    enabled: open,
    ...queryOptions,
  })

  const selectedProduct = (products.data ?? []).find(
    (product) => String(product.id) === productId,
  )
  const marketplaces = selectedProduct?.marketplaces ?? []

  const mutation = useMutation({
    networkMode: 'always',
    mutationFn: (submission: Submission): Promise<Operation> =>
      submission.kind === 'purchase'
        ? createPurchase(submission.input)
        : createSale(submission.input),
    onSuccess: (operation) => {
      submittingRef.current = false
      invalidateOperationData(queryClient)
      onCreated(operation)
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
      } else if (error instanceof ApiError && error.status === 409) {
        const shortage = parseShortage(error.body)
        if (shortage) {
          const product = (products.data ?? []).find(
            (item) => item.id === shortage.product_id,
          )
          const name = product ? product.name : `Товар #${shortage.product_id}`
          setSubmitError(
            `Недостаточно товара ${name} на ${formatDate(shortage.date)}. Доступно ${formatQuantity(shortage.available)}, запрошено ${formatQuantity(shortage.requested)}`,
          )
        } else {
          setSubmitError(
            'Недостаточно товара для продажи. Проверьте остаток на складе.',
          )
        }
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
      setKind('purchase')
      setDate(period.to || period.from || '')
      setProductId('')
      setMarketplace('')
      setQuantity('')
      setPrice('')
      setExpenseInputs(emptyExpenses)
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
    if (!/^-?\d+$/.test(quantityText)) {
      errors.quantity = 'Введите целое количество'
    } else if (!Number.isSafeInteger(parsedQuantity)) {
      errors.quantity = 'Слишком большое значение'
    }

    const kopecks = parseRublesToKopecks(price)
    if (kopecks === null) {
      errors.price = 'Введите цену в рублях, например 12,05'
    }

    let saleExpenses: Expenses | null = null
    if (kind === 'sale') {
      if (!marketplace) {
        errors.marketplace = 'Выберите площадку товара'
      }
      const values = {} as Expenses
      for (const { key } of expenseFields) {
        const raw = expenseInputs[key].trim()
        if (raw === '') {
          values[key] = 0
          continue
        }
        const amount = parseRublesToKopecks(expenseInputs[key])
        if (amount === null) {
          errors[key] = 'Введите сумму в рублях, например 12,05'
        } else {
          values[key] = amount
        }
      }
      saleExpenses = values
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

    if (kind === 'purchase') {
      mutation.mutate({
        kind: 'purchase',
        input: {
          date,
          product_id: Number(productId),
          quantity: parsedQuantity,
          unit_cost: kopecks,
        },
      })
    } else {
      mutation.mutate({
        kind: 'sale',
        input: {
          date,
          product_id: Number(productId),
          marketplace: marketplace as Marketplace,
          quantity: parsedQuantity,
          unit_price: kopecks,
          expenses: saleExpenses as Expenses,
        },
      })
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      {children}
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
            <Select
              value={kind}
              disabled={mutation.isPending}
              onValueChange={(value) => {
                if (value !== 'purchase' && value !== 'sale') return
                setKind(value)
                setFieldErrors({})
                setSubmitError(null)
              }}
            >
              <SelectTrigger
                id="operation-kind"
                className="w-full"
                aria-label="Тип операции"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="purchase">Поступление</SelectItem>
                <SelectItem value="sale">Продажа</SelectItem>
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
                const product = (products.data ?? []).find(
                  (item) => String(item.id) === value,
                )
                if (
                  marketplace &&
                  !product?.marketplaces.includes(marketplace as Marketplace)
                ) {
                  setMarketplace('')
                }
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

          {kind === 'sale' && (
            <div className="grid gap-2">
              <Label htmlFor="operation-marketplace">Площадка</Label>
              <Select
                value={marketplace}
                disabled={
                  !selectedProduct || products.isPending || products.isError
                }
                onValueChange={(value) => {
                  setMarketplace(value)
                  clearFieldError('marketplace')
                }}
              >
                <SelectTrigger
                  id="operation-marketplace"
                  className="w-full"
                  aria-label="Площадка"
                  aria-invalid={fieldErrors.marketplace ? true : undefined}
                  aria-describedby={
                    fieldErrors.marketplace
                      ? 'operation-marketplace-error'
                      : undefined
                  }
                >
                  <SelectValue
                    placeholder={
                      selectedProduct
                        ? 'Выберите площадку'
                        : 'Сначала выберите товар'
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {marketplaces.map((item) => (
                    <SelectItem key={item} value={item}>
                      {formatMarketplace(item)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {fieldErrors.marketplace && (
                <p
                  id="operation-marketplace-error"
                  className="text-sm text-destructive"
                >
                  {fieldErrors.marketplace}
                </p>
              )}
            </div>
          )}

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
            <Label htmlFor="operation-unit-price">Цена за единицу</Label>
            <Input
              id="operation-unit-price"
              inputMode="decimal"
              placeholder="Например, 12,05"
              value={price}
              aria-invalid={fieldErrors.price ? true : undefined}
              aria-describedby={
                fieldErrors.price ? 'operation-unit-price-error' : undefined
              }
              onChange={(event) => {
                setPrice(event.target.value)
                clearFieldError('price')
              }}
            />
            {fieldErrors.price && (
              <p id="operation-unit-price-error" className="text-sm text-destructive">
                {fieldErrors.price}
              </p>
            )}
          </div>

          {kind === 'sale' && (
            <fieldset className="grid gap-3">
              <legend className="text-sm font-medium">
                Расходы за всю продажу
              </legend>
              <p className="text-xs text-muted-foreground">
                Суммы в рублях; пустые поля считаются нулевыми.
              </p>
              {expenseFields.map(({ key, label }) => (
                <div key={key} className="grid gap-2">
                  <Label htmlFor={`operation-${key}`}>{label}</Label>
                  <Input
                    id={`operation-${key}`}
                    inputMode="decimal"
                    placeholder="0"
                    value={expenseInputs[key]}
                    aria-invalid={fieldErrors[key] ? true : undefined}
                    aria-describedby={
                      fieldErrors[key] ? `operation-${key}-error` : undefined
                    }
                    onChange={(event) => {
                      setExpenseInputs((current) => ({
                        ...current,
                        [key]: event.target.value,
                      }))
                      clearFieldError(key)
                    }}
                  />
                  {fieldErrors[key] && (
                    <p
                      id={`operation-${key}-error`}
                      className="text-sm text-destructive"
                    >
                      {fieldErrors[key]}
                    </p>
                  )}
                </div>
              ))}
            </fieldset>
          )}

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
