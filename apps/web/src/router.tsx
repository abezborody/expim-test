import { ExpenseReport } from '@/components/expense-report'
import {
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
  useNavigate,
  useSearch,
} from '@tanstack/react-router'

import { AppLayout } from '@/components/app-layout'
import { InventoryPage } from '@/components/inventory-page'
import { JournalPage } from '@/components/journal-page'
import { OverviewPage } from '@/components/overview-page'
import { ProductReportPage } from '@/components/product-report-page'
import { migrateLegacyHash } from '@/lib/legacy-hash'
import {
  DEFAULT_OVERVIEW_GROUP_BY,
  DEFAULT_OVERVIEW_METRIC,
  journalFiltersFromSearch,
  journalSearchWithFilters,
  normalizeJournalSearch,
  normalizeOverviewSearch,
  normalizePeriodSearch,
  normalizeReportSearch,
  normalizeSearchForPath,
  parseAppSearch,
  type JournalSearch,
  periodToSearch,
  resolvePeriod,
  stringifyAppSearch,
} from '@/lib/search'

const rootRoute = createRootRoute({
  component: AppLayout,
  beforeLoad: ({ location }) => {
    const normalized = normalizeSearchForPath(location.pathname, location.search)
    if (normalized === null) return
    const target = stringifyAppSearch(normalized)
    if (target !== location.searchStr) {
      throw redirect({
        href: `${location.pathname}${target}`,
        replace: true,
      })
    }
  },
})

function OverviewRoute() {
  const search = useSearch({ from: '/' })
  const navigate = useNavigate()
  const period = resolvePeriod(search)

  return (
    <OverviewPage
      period={period}
      groupBy={search.groupBy ?? DEFAULT_OVERVIEW_GROUP_BY}
      rankingMetric={search.metric ?? DEFAULT_OVERVIEW_METRIC}
      onGroupByChange={(groupBy) => {
        navigate({
          to: '/',
          search: (prev) => normalizeOverviewSearch({ ...prev, groupBy }),
          resetScroll: false,
        })
      }}
      onRankingMetricChange={(metric) => {
        navigate({
          to: '/',
          search: (prev) => normalizeOverviewSearch({ ...prev, metric }),
          resetScroll: false,
        })
      }}
      onOpenInventory={() => {
        navigate({
          to: '/inventory',
          search: periodToSearch(period),
        })
      }}
    />
  )
}

function InventoryRoute() {
  const search = useSearch({ from: '/inventory' })
  return <InventoryPage period={resolvePeriod(search)} />
}

function JournalRoute() {
  const search = useSearch({ from: '/journal' })
  const navigate = useNavigate()
  const period = resolvePeriod(search)
  const metric = search.metric ?? null
  const filters = journalFiltersFromSearch(search)

  return (
    <JournalPage
      key={metric ?? 'all'}
      period={period}
      metric={metric}
      filters={filters}
      onFiltersChange={(nextFilters) => {
        navigate({
          to: '/journal',
          search: (prev) =>
            journalSearchWithFilters(prev as JournalSearch, nextFilters),
          resetScroll: false,
        })
      }}
    />
  )
}

function ReportRoute() {
  const search = useSearch({ from: '/report' })
  const period = resolvePeriod(search)
  if (!search.expense) return <ProductReportPage period={period} />
  return (
    <ExpenseReport
      key={stringifyAppSearch(search)}
      period={period}
      groupBy={search.groupBy ?? 'product'}
      metric={search.expense}
      group={search.group}
    />
  )
}

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  validateSearch: normalizeOverviewSearch,
  component: OverviewRoute,
})

const inventoryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/inventory',
  validateSearch: normalizePeriodSearch,
  component: InventoryRoute,
})

const journalRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/journal',
  validateSearch: normalizeJournalSearch,
  component: JournalRoute,
})

const reportRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/report',
  validateSearch: normalizeReportSearch,
  component: ReportRoute,
})

const fallbackRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '$',
  beforeLoad: () => {
    throw redirect({ to: '/', replace: true })
  },
  component: () => null,
})

const routeTree = rootRoute.addChildren([
  indexRoute,
  inventoryRoute,
  journalRoute,
  reportRoute,
  fallbackRoute,
])

export function createAppRouter() {
  migrateLegacyHash()
  return createRouter({
    routeTree,
    parseSearch: parseAppSearch,
    stringifySearch: stringifyAppSearch,
    defaultPreload: false,
  })
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>
  }
}
