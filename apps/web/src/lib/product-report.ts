import type { BreakdownGroup, Metrics, SaleDetail } from './api'
import { formatMoney, formatPercent, formatQuantity } from './format'

export type ProductReportMetric =
  | 'sold_quantity'
  | 'revenue'
  | 'cost'
  | 'expense_total'
  | 'commission'
  | 'logistics'
  | 'advertising'
  | 'profit'
  | 'margin_percent'

export type ProductReportSortDirection = 'asc' | 'desc'

export interface ProductReportSort {
  key: ProductReportMetric
  direction: ProductReportSortDirection
}

export const PRODUCT_REPORT_COLUMNS: ProductReportMetric[] = [
  'sold_quantity',
  'revenue',
  'cost',
  'expense_total',
  'commission',
  'logistics',
  'advertising',
  'profit',
  'margin_percent',
]

export const PRODUCT_REPORT_METRIC_LABELS: Record<ProductReportMetric, string> = {
  sold_quantity: 'Штуки',
  revenue: 'Выручка',
  cost: 'FIFO',
  expense_total: 'Расходы',
  commission: 'Комиссия',
  logistics: 'Логистика',
  advertising: 'Реклама',
  profit: 'Прибыль',
  margin_percent: 'Маржа',
}

export const PRODUCT_REPORT_SORT_COLUMN_LABELS: Record<
  ProductReportMetric,
  string
> = {
  sold_quantity: 'количеству',
  revenue: 'выручке',
  cost: 'FIFO',
  expense_total: 'расходам',
  commission: 'комиссии',
  logistics: 'логистике',
  advertising: 'рекламе',
  profit: 'прибыли',
  margin_percent: 'марже',
}

export const PRODUCT_REPORT_SORT_LABELS: Record<ProductReportMetric, string> = {
  sold_quantity: 'штуки',
  revenue: 'выручка',
  cost: 'FIFO',
  expense_total: 'расходы',
  commission: 'комиссия',
  logistics: 'логистика',
  advertising: 'реклама',
  profit: 'прибыль',
  margin_percent: 'маржа',
}

export const DEFAULT_PRODUCT_REPORT_SORT: ProductReportSort = {
  key: 'expense_total',
  direction: 'desc',
}

function metricNumber(
  metrics: Metrics,
  metric: ProductReportMetric,
): number | null {
  switch (metric) {
    case 'sold_quantity':
      return metrics.sold_quantity
    case 'revenue':
      return metrics.revenue
    case 'cost':
      return metrics.cost
    case 'expense_total':
      return metrics.expense_total
    case 'commission':
      return metrics.expenses.commission
    case 'logistics':
      return metrics.expenses.logistics
    case 'advertising':
      return metrics.expenses.advertising
    case 'profit':
      return metrics.profit
    case 'margin_percent':
      return metrics.margin_percent === null
        ? null
        : Number(metrics.margin_percent)
  }
}

export function groupMetricValue(
  group: BreakdownGroup,
  metric: ProductReportMetric,
): number | null {
  return metricNumber(group.metrics, metric)
}

export function formatGroupMetric(
  metrics: Metrics,
  metric: ProductReportMetric,
): string {
  switch (metric) {
    case 'sold_quantity':
      return formatQuantity(metrics.sold_quantity)
    case 'margin_percent':
      return formatPercent(metrics.margin_percent)
    case 'revenue':
      return formatMoney(metrics.revenue)
    case 'cost':
      return formatMoney(metrics.cost)
    case 'expense_total':
      return formatMoney(metrics.expense_total)
    case 'commission':
      return formatMoney(metrics.expenses.commission)
    case 'logistics':
      return formatMoney(metrics.expenses.logistics)
    case 'advertising':
      return formatMoney(metrics.expenses.advertising)
    case 'profit':
      return formatMoney(metrics.profit)
  }
}

export function formatSaleMetric(
  detail: SaleDetail,
  metric: ProductReportMetric,
): string {
  switch (metric) {
    case 'sold_quantity':
      return formatQuantity(detail.metrics.sold_quantity)
    case 'margin_percent':
      return formatPercent(detail.metrics.margin_percent)
    case 'revenue':
      return formatMoney(detail.metrics.revenue)
    case 'cost':
      return formatMoney(detail.metrics.cost)
    case 'expense_total':
      return formatMoney(detail.metrics.expense_total)
    case 'commission':
      return formatMoney(detail.metrics.expenses.commission)
    case 'logistics':
      return formatMoney(detail.metrics.expenses.logistics)
    case 'advertising':
      return formatMoney(detail.metrics.expenses.advertising)
    case 'profit':
      return formatMoney(detail.metrics.profit)
  }
}

export function sortProductGroups(
  groups: BreakdownGroup[],
  sort: ProductReportSort,
): BreakdownGroup[] {
  return groups
    .map((group, index) => ({ group, index }))
    .sort((left, right) => {
      const leftValue = groupMetricValue(left.group, sort.key)
      const rightValue = groupMetricValue(right.group, sort.key)
      if (leftValue === null && rightValue === null) {
        return left.index - right.index
      }
      if (leftValue === null) return 1
      if (rightValue === null) return -1
      if (leftValue === rightValue) return left.index - right.index
      const comparison = leftValue < rightValue ? -1 : 1
      return sort.direction === 'asc' ? comparison : -comparison
    })
    .map(({ group }) => group)
}

export function maxExpenseTotal(groups: BreakdownGroup[]): number | null {
  if (groups.length === 0) return null
  const maximum = Math.max(
    ...groups.map((group) => group.metrics.expense_total),
  )
  return maximum > 0 ? maximum : null
}
