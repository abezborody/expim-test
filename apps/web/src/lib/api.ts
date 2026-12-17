export type Marketplace = 'ozon' | 'wb'

export interface Product {
  id: number
  sku: string
  name: string
  marketplaces: Marketplace[]
}

export interface BatchLine {
  batch_id: number
  date: string
  quantity: number
  unit_cost: number
  value: number
}

export interface InventoryItem {
  product_id: number
  quantity: number
  value: number
  average_unit_cost: number
  batches: BatchLine[]
}

export interface Expenses {
  commission: number
  logistics: number
  advertising: number
}

export interface Summary {
  sold_quantity: number
  revenue: number
  cost: number
  expenses: Expenses
  expense_total: number
  profit: number
  margin_percent: string | null
  expense_percent: string | null
  stock_quantity: number
  stock_value: number
}

export class ApiError extends Error {
  status: number
  body: unknown

  constructor(status: number, body: unknown) {
    super(`HTTP ${status}`)
    this.name = 'ApiError'
    this.status = status
    this.body = body
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value)
}

function isNonNegativeInteger(value: unknown): value is number {
  return isInteger(value) && value >= 0
}

function isPercent(value: unknown): value is string | null {
  return (
    value === null ||
    (typeof value === 'string' && /^-?[0-9]+[.][0-9]{2}$/.test(value))
  )
}

function isExpenses(value: unknown): value is Expenses {
  return (
    isRecord(value) &&
    isNonNegativeInteger(value.commission) &&
    isNonNegativeInteger(value.logistics) &&
    isNonNegativeInteger(value.advertising)
  )
}

function isSummary(value: unknown): value is Summary {
  return (
    isRecord(value) &&
    isNonNegativeInteger(value.sold_quantity) &&
    isNonNegativeInteger(value.revenue) &&
    isNonNegativeInteger(value.cost) &&
    isExpenses(value.expenses) &&
    isNonNegativeInteger(value.expense_total) &&
    isInteger(value.profit) &&
    isPercent(value.margin_percent) &&
    isPercent(value.expense_percent) &&
    isNonNegativeInteger(value.stock_quantity) &&
    isNonNegativeInteger(value.stock_value)
  )
}

function isMarketplace(value: unknown): value is Marketplace {
  return value === 'ozon' || value === 'wb'
}

function isProduct(value: unknown): value is Product {
  return (
    isRecord(value) &&
    isInteger(value.id) &&
    typeof value.sku === 'string' &&
    typeof value.name === 'string' &&
    Array.isArray(value.marketplaces) &&
    value.marketplaces.every(isMarketplace)
  )
}

function isBatchLine(value: unknown): value is BatchLine {
  return (
    isRecord(value) &&
    isInteger(value.batch_id) &&
    typeof value.date === 'string' &&
    isInteger(value.quantity) &&
    isInteger(value.unit_cost) &&
    isInteger(value.value)
  )
}

function isInventoryItem(value: unknown): value is InventoryItem {
  return (
    isRecord(value) &&
    isInteger(value.product_id) &&
    isInteger(value.quantity) &&
    isInteger(value.value) &&
    isInteger(value.average_unit_cost) &&
    Array.isArray(value.batches) &&
    value.batches.every(isBatchLine)
  )
}

async function getJson<T>(
  path: string,
  { signal }: { signal: AbortSignal },
  validate: (value: unknown) => value is T,
): Promise<T> {
  const response = await fetch(path, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
  })
  if (!response.ok) {
    let body: unknown = null
    try {
      body = await response.json()
    } catch {
      body = null
    }
    throw new ApiError(response.status, body)
  }

  const data: unknown = await response.json()
  if (!validate(data)) throw new Error('Некорректный ответ API')
  return data
}

function isProductList(value: unknown): value is Product[] {
  return Array.isArray(value) && value.every(isProduct)
}

function isInventoryList(value: unknown): value is InventoryItem[] {
  return Array.isArray(value) && value.every(isInventoryItem)
}

export function fetchProducts(options: { signal: AbortSignal }) {
  return getJson('/api/products', options, isProductList)
}

export function fetchInventory(
  dateTo: string | undefined,
  options: { signal: AbortSignal },
) {
  const query = new URLSearchParams()
  if (dateTo) query.set('date_to', dateTo)
  const search = query.toString()
  return getJson(`/api/inventory${search ? `?${search}` : ''}`, options, isInventoryList)
}

export function fetchSummary(
  period: { from: string; to: string },
  options: { signal: AbortSignal },
) {
  const query = new URLSearchParams()
  if (period.from) query.set('date_from', period.from)
  if (period.to) query.set('date_to', period.to)
  const search = query.toString()
  return getJson(
    `/api/analytics/summary${search ? `?${search}` : ''}`,
    options,
    isSummary,
  )
}
