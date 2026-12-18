import { z } from 'zod'

import type { Marketplace } from './api'
import type {
  JournalFilters,
  JournalKindFilter,
  JournalMetric,
} from './journal-view'
import { DEFAULT_PERIOD, type Period } from './period'

export type OverviewGroupBy = 'product' | 'marketplace'
export type OverviewMetric =
  | 'expense_total'
  | 'revenue'
  | 'profit'
  | 'margin_percent'

export const DEFAULT_OVERVIEW_GROUP_BY: OverviewGroupBy = 'product'
export const DEFAULT_OVERVIEW_METRIC: OverviewMetric = 'expense_total'

export interface PeriodSearch {
  from?: string
  to?: string
}

export interface OverviewSearch extends PeriodSearch {
  groupBy?: OverviewGroupBy
  metric?: OverviewMetric
}

export interface JournalSearch extends PeriodSearch {
  metric?: JournalMetric
  kind?: Exclude<JournalKindFilter, 'all'>
  product?: number
  marketplace?: Marketplace
}

const isoDateSchema = z.iso
  .date()
  .refine((value) => !value.startsWith('0000-'))

const dateBoundSchema = z.union([z.literal(''), isoDateSchema])

const groupBySchema = z.enum(['product', 'marketplace'])
const overviewMetricSchema = z.enum([
  'expense_total',
  'revenue',
  'profit',
  'margin_percent',
])
const journalMetricSchema = z.enum(['profit', 'revenue', 'expense_total'])
const journalKindSchema = z.enum(['purchase', 'sale'])
const marketplaceSchema = z.enum(['ozon', 'wb'])
const productIdSchema = z
  .union([
    z.string().regex(/^[1-9]\d*$/).transform((value) => Number(value)),
    z.number(),
  ])
  .refine((value) => Number.isSafeInteger(value) && value >= 1)

function parsePeriod(raw: object): PeriodSearch {
  const values = raw as Record<string, unknown>
  const hasFrom = Object.prototype.hasOwnProperty.call(values, 'from')
  const hasTo = Object.prototype.hasOwnProperty.call(values, 'to')
  const rawFrom = hasFrom ? values.from : undefined
  const rawTo = hasTo ? values.to : undefined
  if (rawFrom === undefined && rawTo === undefined) return {}

  const fromResult =
    rawFrom === undefined ? null : dateBoundSchema.safeParse(rawFrom)
  const toResult = rawTo === undefined ? null : dateBoundSchema.safeParse(rawTo)
  if (
    (fromResult && !fromResult.success) ||
    (toResult && !toResult.success)
  ) {
    return {}
  }

  const from = fromResult?.success ? fromResult.data : ''
  const to = toResult?.success ? toResult.data : ''
  if (from !== '' && to !== '' && from > to) return {}

  return periodToSearch({ from, to })
}

export function periodToSearch(period: Period): PeriodSearch {
  if (
    period.from === DEFAULT_PERIOD.from &&
    period.to === DEFAULT_PERIOD.to
  ) {
    return {}
  }
  if (period.from === '' && period.to === '') {
    return { from: '', to: '' }
  }
  const result: PeriodSearch = {}
  if (period.from !== '') result.from = period.from
  if (period.to !== '') result.to = period.to
  return result
}

export function resolvePeriod(search: PeriodSearch): Period {
  const hasFrom = Object.prototype.hasOwnProperty.call(search, 'from')
  const hasTo = Object.prototype.hasOwnProperty.call(search, 'to')
  if (!hasFrom && !hasTo) return DEFAULT_PERIOD
  return {
    from: typeof search.from === 'string' ? search.from : '',
    to: typeof search.to === 'string' ? search.to : '',
  }
}

export function replacePeriodInSearch<T extends PeriodSearch>(
  search: T,
  period: Period,
): T {
  const rest = { ...search } as Record<string, unknown>
  delete rest.from
  delete rest.to
  return { ...rest, ...periodToSearch(period) } as T
}

export function normalizePeriodSearch(raw: object): PeriodSearch {
  return parsePeriod(raw)
}

const expenseSchema = z.enum(['expense_total', 'commission', 'advertising', 'logistics'])

export interface ReportSearch extends PeriodSearch {
  expense?: z.infer<typeof expenseSchema>
  groupBy?: OverviewGroupBy
  group?: string
}

export function normalizeReportSearch(raw: object): ReportSearch {
  const values = raw as Record<string, unknown>
  const result: ReportSearch = parsePeriod(values)
  const expense = expenseSchema.safeParse(values.expense)
  if (!expense.success) return result
  result.expense = expense.data
  const marketplace = values.groupBy === 'marketplace'
  if (marketplace) result.groupBy = 'marketplace'
  const group = (marketplace ? marketplaceSchema : productIdSchema).safeParse(values.group)
  if (group.success) result.group = String(group.data)
  return result
}

export function normalizeOverviewSearch(raw: object): OverviewSearch {
  const values = raw as Record<string, unknown>
  const result: OverviewSearch = { ...parsePeriod(values) }
  const groupBy = groupBySchema.safeParse(values.groupBy)
  if (groupBy.success && groupBy.data !== DEFAULT_OVERVIEW_GROUP_BY) {
    result.groupBy = groupBy.data
  }
  const metric = overviewMetricSchema.safeParse(values.metric)
  if (metric.success && metric.data !== DEFAULT_OVERVIEW_METRIC) {
    result.metric = metric.data
  }
  return result
}

export function normalizeJournalSearch(raw: object): JournalSearch {
  const values = raw as Record<string, unknown>
  const result: JournalSearch = { ...parsePeriod(values) }
  const metric = journalMetricSchema.safeParse(values.metric)
  if (metric.success) result.metric = metric.data
  const kind = journalKindSchema.safeParse(values.kind)
  if (kind.success) result.kind = kind.data
  const product = productIdSchema.safeParse(values.product)
  if (product.success) result.product = product.data
  const marketplace = marketplaceSchema.safeParse(values.marketplace)
  if (marketplace.success && (!kind.success || kind.data !== 'purchase')) {
    result.marketplace = marketplace.data
  }
  return result
}

export function journalFiltersFromSearch(
  search: JournalSearch,
): JournalFilters {
  return {
    kind: search.kind ?? 'all',
    product: search.product ?? 'all',
    marketplace: search.marketplace ?? 'all',
  }
}

export function journalSearchWithFilters(
  search: JournalSearch,
  filters: JournalFilters,
): JournalSearch {
  const next: Record<string, unknown> = {
    ...replacePeriodInSearch(search, resolvePeriod(search)),
  }
  delete next.kind
  delete next.product
  delete next.marketplace
  if (filters.kind !== 'all') next.kind = filters.kind
  if (filters.product !== 'all') next.product = filters.product
  if (filters.marketplace !== 'all' && filters.kind !== 'purchase') {
    next.marketplace = filters.marketplace
  }
  return normalizeJournalSearch(next)
}

export function normalizeSearchForPath(
  pathname: string,
  raw: object,
): OverviewSearch | JournalSearch | PeriodSearch | null {
  switch (pathname) {
    case '/':
      return normalizeOverviewSearch(raw)
    case '/inventory':
      return normalizePeriodSearch(raw)
    case '/journal':
      return normalizeJournalSearch(raw)
    case '/report':
      return normalizeReportSearch(raw)
    default:
      return null
  }
}

export function parseAppSearch(searchStr: string): Record<string, string> {
  const value = searchStr.startsWith('?') ? searchStr.slice(1) : searchStr
  const params = new URLSearchParams(value)
  const result: Record<string, string> = {}
  for (const [key, item] of params) {
    if (!(key in result)) result[key] = item
  }
  return result
}

export function stringifyAppSearch(search: object): string {
  const values = search as Record<string, unknown>
  const params = new URLSearchParams()
  for (const key of Object.keys(values).sort()) {
    const value = values[key]
    if (value === undefined) continue
    params.set(key, String(value))
  }
  const encoded = params.toString()
  return encoded ? `?${encoded}` : ''
}
