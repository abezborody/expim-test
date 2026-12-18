import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Outlet, useLocation, useNavigate } from '@tanstack/react-router'

import { AppSidebar, type AppRoute } from '@/components/app-sidebar'
import { DemoReset } from '@/components/demo-reset'
import { OperationDialog } from '@/components/operation-dialog'
import { PeriodPicker } from '@/components/period-picker'
import { SiteHeader } from '@/components/site-header'
import { Button } from '@/components/ui/button'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import type { Operation } from '@/lib/api'
import { formatDate } from '@/lib/format'
import type { Period } from '@/lib/period'
import {
  normalizeJournalSearch,
  normalizeOverviewSearch,
  normalizePeriodSearch,
  normalizeReportSearch,
  normalizeSearchForPath,
  periodToSearch,
  replacePeriodInSearch,
  resolvePeriod,
  type JournalSearch,
  type PeriodSearch,
} from '@/lib/search'

function routeFromPathname(pathname: string): AppRoute {
  if (pathname === '/inventory') return 'inventory'
  if (pathname === '/journal') return 'journal'
  if (pathname === '/report') return 'report'
  return 'overview'
}

export function AppLayout() {
  const queryClient = useQueryClient()
  const location = useLocation()
  const navigate = useNavigate()
  const [outsideNotice, setOutsideNotice] = useState<{
    kind: Operation['kind']
    date: string
  } | null>(null)
  const [resetVersion, setResetVersion] = useState(0)
  const [resetRoute, setResetRoute] = useState<AppRoute | null>(null)
  const resetStartedRef = useRef(false)

  const route = routeFromPathname(location.pathname)
  const canonicalSearch =
    normalizeSearchForPath(location.pathname, location.search) ?? {}
  const period = resolvePeriod(canonicalSearch as PeriodSearch)
  const periodSearch = periodToSearch(period)
  const journalMetric =
    route === 'journal'
      ? ((canonicalSearch as JournalSearch).metric ?? null)
      : null
  const title = {
    overview: 'Финансовый обзор',
    inventory: 'Остатки',
    journal: journalMetric ? 'Журнал продаж' : 'Журнал',
    report: 'expense' in canonicalSearch ? 'Отчёт по расходам' : 'Отчёт по товарам',
  }[route]

  useEffect(() => {
    document.documentElement.scrollTop = 0
  }, [location.pathname, journalMetric])

  const handlePeriodChange = (nextPeriod: Period) => {
    if (route === 'overview') {
      navigate({
        to: '/',
        search: (prev) =>
          normalizeOverviewSearch(replacePeriodInSearch(prev, nextPeriod)),
        resetScroll: false,
      })
    } else if (route === 'journal') {
      navigate({
        to: '/journal',
        search: (prev) =>
          normalizeJournalSearch(replacePeriodInSearch(prev, nextPeriod)),
        resetScroll: false,
      })
    } else if (route === 'inventory') {
      navigate({
        to: '/inventory',
        search: normalizePeriodSearch(periodToSearch(nextPeriod)),
        resetScroll: false,
      })
    } else {
      navigate({
        to: '/report',
        search: prev => normalizeReportSearch(replacePeriodInSearch(prev, nextPeriod)),
        resetScroll: false,
      })
    }
  }

  const handleOperationCreated = (operation: Operation) => {
    const outside =
      (period.from !== '' && operation.date < period.from) ||
      (period.to !== '' && operation.date > period.to)
    setOutsideNotice(
      outside ? { kind: operation.kind, date: operation.date } : null,
    )
  }

  const showInJournal = (date: string) => {
    const nextPeriod: Period = {
      from: period.from && date < period.from ? date : period.from,
      to: period.to && date > period.to ? date : period.to,
    }
    setOutsideNotice(null)
    navigate({
      to: '/journal',
      search: periodToSearch(nextPeriod),
    })
  }

  const handleDemoReset = () => {
    setOutsideNotice(null)
    resetStartedRef.current = false
    setResetRoute(route)
  }

  useEffect(() => {
    if (!resetRoute || resetStartedRef.current) return
    resetStartedRef.current = true
    const run = async () => {
      queryClient.removeQueries()
      const target =
        resetRoute === 'inventory'
          ? '/inventory'
          : resetRoute === 'journal'
            ? '/journal'
            : resetRoute === 'report'
              ? '/report'
              : '/'
      if (location.pathname !== target || location.searchStr !== '') {
        await navigate({
          to: target,
          search: {},
          replace: true,
          resetScroll: false,
        })
      }
      setResetVersion((version) => version + 1)
      resetStartedRef.current = false
      setResetRoute(null)
    }
    void run()
  }, [location.pathname, location.searchStr, navigate, queryClient, resetRoute])

  return (
    <SidebarProvider>
      <OperationDialog period={period} onCreated={handleOperationCreated}>
        <AppSidebar route={route} search={periodSearch} />
      </OperationDialog>
      <SidebarInset>
        <SiteHeader title={title}>
          <PeriodPicker period={period} onChange={handlePeriodChange} />
          <DemoReset onReset={handleDemoReset} />
        </SiteHeader>
        <div className="@container/main flex flex-1 flex-col gap-4 p-4 pb-[calc(5rem+env(safe-area-inset-bottom))] md:gap-6 md:p-6">
          {outsideNotice && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4 text-sm"
            >
              <p>
                {outsideNotice.kind === 'sale' ? 'Продажа' : 'Поступление'} от{' '}
                {formatDate(outsideNotice.date)} вне выбранного периода.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => showInJournal(outsideNotice.date)}
              >
                Показать в журнале
              </Button>
            </div>
          )}
          {resetRoute ? (
            <div aria-busy="true" className="flex flex-1 flex-col gap-4 md:gap-6" />
          ) : (
            <div key={resetVersion} className="flex flex-1 flex-col gap-4 md:gap-6">
              <Outlet />
            </div>
          )}
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}
