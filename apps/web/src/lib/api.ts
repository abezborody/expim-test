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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value)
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
  if (!response.ok) throw new Error(`HTTP ${response.status}`)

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

export function fetchInventory(dateTo: string, options: { signal: AbortSignal }) {
  const query = new URLSearchParams({ date_to: dateTo })
  return getJson(`/api/inventory?${query}`, options, isInventoryList)
}
