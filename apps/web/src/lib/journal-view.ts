import type { Marketplace } from './api'

export type JournalMetric = 'profit' | 'revenue' | 'expense_total'

export const JOURNAL_METRIC_LABELS: Record<JournalMetric, string> = {
  profit: 'Прибыль',
  revenue: 'Выручка',
  expense_total: 'Расходы',
}

export type JournalKindFilter = 'all' | 'purchase' | 'sale'
export type JournalProductFilter = 'all' | number
export type JournalMarketplaceFilter = 'all' | Marketplace

export interface JournalFilters {
  kind: JournalKindFilter
  product: JournalProductFilter
  marketplace: JournalMarketplaceFilter
}

export const DEFAULT_JOURNAL_FILTERS: JournalFilters = {
  kind: 'all',
  product: 'all',
  marketplace: 'all',
}

export function parseJournalMetric(value: string | null): JournalMetric | null {
  if (value === 'profit' || value === 'revenue' || value === 'expense_total') {
    return value
  }
  return null
}
