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

export interface Metrics {
  sold_quantity: number
  revenue: number
  cost: number
  expenses: Expenses
  expense_total: number
  profit: number
  margin_percent: string | null
}

export interface Summary extends Metrics {
  expense_percent: string | null
  stock_quantity: number
  stock_value: number
}

export type GroupBy = 'product' | 'marketplace'

export interface BreakdownGroup {
  key: number | Marketplace
  name: string
  metrics: Metrics
  sale_ids: number[]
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

export interface Purchase {
  id: number
  kind: 'purchase'
  date: string
  product_id: number
  quantity: number
  unit_cost: number
}

export interface PurchaseInput {
  date: string
  product_id: number
  quantity: number
  unit_cost: number
}

export interface Sale {
  id: number
  kind: 'sale'
  date: string
  product_id: number
  marketplace: Marketplace
  quantity: number
  unit_price: number
  expenses: Expenses
}

export interface SaleInput {
  date: string
  product_id: number
  marketplace: Marketplace
  quantity: number
  unit_price: number
  expenses: Expenses
}

export interface Shortage {
  detail: string
  product_id: number
  date: string
  available: number
  requested: number
}

export type Operation = Purchase | Sale

export interface SaleDetail extends Sale {
  metrics: Metrics
  allocations: BatchLine[]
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

function isMetrics(value: unknown): value is Metrics {
  return (
    isRecord(value) &&
    isNonNegativeInteger(value.sold_quantity) &&
    isNonNegativeInteger(value.revenue) &&
    isNonNegativeInteger(value.cost) &&
    isExpenses(value.expenses) &&
    isNonNegativeInteger(value.expense_total) &&
    isInteger(value.profit) &&
    isPercent(value.margin_percent)
  )
}

function isSummary(value: unknown): value is Summary {
  return (
    isRecord(value) &&
    isMetrics(value) &&
    isPercent(value.expense_percent) &&
    isNonNegativeInteger(value.stock_quantity) &&
    isNonNegativeInteger(value.stock_value)
  )
}

function isMarketplace(value: unknown): value is Marketplace {
  return value === 'ozon' || value === 'wb'
}

function isBreakdownGroup(value: unknown): value is BreakdownGroup {
  if (!isRecord(value)) return false
  const key = value.key
  const hasValidKey =
    isInteger(key) && key >= 1 ? true : isMarketplace(key)
  return (
    hasValidKey &&
    typeof value.name === 'string' &&
    isMetrics(value.metrics) &&
    Array.isArray(value.sale_ids) &&
    value.sale_ids.every((id) => isInteger(id) && id >= 1) &&
    new Set(value.sale_ids).size === value.sale_ids.length
  )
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

function isPurchase(value: unknown): value is Purchase {
  return (
    isRecord(value) &&
    value.kind === 'purchase' &&
    isInteger(value.id) &&
    typeof value.date === 'string' &&
    isInteger(value.product_id) &&
    isInteger(value.quantity) &&
    isInteger(value.unit_cost)
  )
}

function isSale(value: unknown): value is Sale {
  return (
    isRecord(value) &&
    value.kind === 'sale' &&
    isInteger(value.id) &&
    typeof value.date === 'string' &&
    isInteger(value.product_id) &&
    isMarketplace(value.marketplace) &&
    isInteger(value.quantity) &&
    isInteger(value.unit_price) &&
    isExpenses(value.expenses)
  )
}

function isOperation(value: unknown): value is Operation {
  return isPurchase(value) || isSale(value)
}

function isSaleDetail(value: unknown): value is SaleDetail {
  if (!isSale(value)) return false
  const detail = value as Sale & Record<string, unknown>
  return (
    isMetrics(detail.metrics) &&
    Array.isArray(detail.allocations) &&
    detail.allocations.length > 0 &&
    detail.allocations.every(isBatchLine)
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

async function postJson<T>(
  path: string,
  body: unknown,
  validate: (value: unknown) => value is T,
): Promise<T> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  })
  if (!response.ok) {
    let payload: unknown = null
    try {
      payload = await response.json()
    } catch {
      payload = null
    }
    throw new ApiError(response.status, payload)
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

function isOperationList(value: unknown): value is Operation[] {
  return Array.isArray(value) && value.every(isOperation)
}

function isBreakdownList(value: unknown): value is BreakdownGroup[] {
  return Array.isArray(value) && value.every(isBreakdownGroup)
}

function buildQuery(params: Record<string, string | undefined>): string {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value) query.set(key, value)
  }
  const encoded = query.toString()
  return encoded ? `?${encoded}` : ''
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

export function fetchBreakdown(
  period: { from: string; to: string },
  groupBy: GroupBy,
  options: { signal: AbortSignal },
) {
  const query = buildQuery({
    date_from: period.from,
    date_to: period.to,
    group_by: groupBy,
  })
  return getJson(`/api/analytics/breakdown${query}`, options, isBreakdownList)
}

export function fetchOperations(
  dateFrom: string,
  dateTo: string,
  options: { signal: AbortSignal },
) {
  const query = buildQuery({ date_from: dateFrom, date_to: dateTo })
  return getJson(`/api/operations${query}`, options, isOperationList)
}

export function fetchSale(id: number, options: { signal: AbortSignal }) {
  return getJson(`/api/sales/${id}`, options, isSaleDetail)
}

export function createPurchase(input: PurchaseInput) {
  return postJson('/api/purchases', input, isPurchase)
}

export function createSale(input: SaleInput) {
  return postJson('/api/sales', input, isSaleDetail)
}

export function parseShortage(body: unknown): Shortage | null {
  if (
    !isRecord(body) ||
    typeof body.detail !== 'string' ||
    !isInteger(body.product_id) ||
    typeof body.date !== 'string' ||
    !isNonNegativeInteger(body.available) ||
    !isInteger(body.requested) ||
    body.requested < 1
  ) {
    return null
  }
  return {
    detail: body.detail,
    product_id: body.product_id,
    date: body.date,
    available: body.available,
    requested: body.requested,
  }
}

export async function resetDemo(): Promise<void> {
  const response = await fetch('/api/demo/reset', {
    method: 'POST',
    signal: AbortSignal.timeout(5000),
  })
  if (response.status !== 204) {
    let body: unknown = null
    try {
      body = await response.json()
    } catch {
      body = null
    }
    throw new ApiError(response.status, body)
  }
}
