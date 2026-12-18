import type { GroupBy } from './api'
import type { Period } from './period'
import { periodToSearch, stringifyAppSearch, type ReportSearch } from './search'

export function reportHref(
  period: Period,
  groupBy: GroupBy,
  expense: NonNullable<ReportSearch['expense']>,
  group?: string | number,
) {
  return '/report' + stringifyAppSearch({
    ...periodToSearch(period),
    expense,
    groupBy: groupBy === 'marketplace' ? groupBy : undefined,
    group,
  })
}
