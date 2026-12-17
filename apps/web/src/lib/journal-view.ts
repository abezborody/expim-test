export type JournalMetric = 'profit' | 'revenue' | 'expense_total'

export const JOURNAL_METRIC_LABELS: Record<JournalMetric, string> = {
  profit: 'Прибыль',
  revenue: 'Выручка',
  expense_total: 'Расходы',
}

export function parseJournalMetric(value: string | null): JournalMetric | null {
  if (value === 'profit' || value === 'revenue' || value === 'expense_total') {
    return value
  }
  return null
}
