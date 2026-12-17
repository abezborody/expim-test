import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AppSidebar, type AppRoute } from '@/components/app-sidebar'
import { DemoReset } from '@/components/demo-reset'
import { InventoryPage } from '@/components/inventory-page'
import { JournalPage } from '@/components/journal-page'
import { OperationDialog } from '@/components/operation-dialog'
import { OverviewPage } from '@/components/overview-page'
import { ProductReportPage } from '@/components/product-report-page'
import { PeriodPicker } from '@/components/period-picker'
import { SiteHeader } from '@/components/site-header'
import { Button } from '@/components/ui/button'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import type { Operation } from '@/lib/api'
import { formatDate } from '@/lib/format'
import {
  parseJournalMetric,
  type JournalMetric,
} from '@/lib/journal-view'
import { DEFAULT_PERIOD, type Period } from '@/lib/period'

interface LocationState {
  route: AppRoute
  journalMetric: JournalMetric | null
}

function readLocation(hash = window.location.hash): LocationState {
  if (hash.startsWith('#journal')) {
    const query = hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : ''
    const metric = parseJournalMetric(new URLSearchParams(query).get('metric'))
    return { route: 'journal', journalMetric: metric }
  }
  if (hash === '#inventory') {
    return { route: 'inventory', journalMetric: null }
  }
  if (hash === '#report') {
    return { route: 'report', journalMetric: null }
  }
  return { route: 'overview', journalMetric: null }
}

export function App() {
  const queryClient = useQueryClient()
  const [location, setLocation] = useState<LocationState>(() => readLocation())
  const [period, setPeriod] = useState<Period>(DEFAULT_PERIOD)
  const [outsideNotice, setOutsideNotice] = useState<{
    kind: Operation['kind']
    date: string
  } | null>(null)
  const [resetVersion, setResetVersion] = useState(0)

  useEffect(() => {
    const onHashChange = () => setLocation(readLocation())
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  const navigate = (hash: string) => {
    if (window.location.hash !== hash) window.location.hash = hash
    setLocation(readLocation(hash))
  }

  const { route, journalMetric } = location
  useEffect(() => {
    document.documentElement.scrollTop = 0
  }, [route, journalMetric])

  const title = {
    overview: 'Финансовый обзор',
    inventory: 'Остатки',
    journal: journalMetric ? 'Журнал продаж' : 'Журнал',
    report: 'Отчёт по товарам',
  }[route]

  const handleOperationCreated = (operation: Operation) => {
    const outside =
      (period.from !== '' && operation.date < period.from) ||
      (period.to !== '' && operation.date > period.to)
    setOutsideNotice(
      outside ? { kind: operation.kind, date: operation.date } : null,
    )
  }

  const showInJournal = (date: string) => {
    setPeriod((current) => ({
      from: current.from && date < current.from ? date : current.from,
      to: current.to && date > current.to ? date : current.to,
    }))
    setOutsideNotice(null)
    navigate('#journal')
  }

  const handleDemoReset = () => {
    queryClient.removeQueries()
    setPeriod(DEFAULT_PERIOD)
    setOutsideNotice(null)
    setResetVersion((version) => version + 1)
  }

  return (
    <SidebarProvider>
      <OperationDialog period={period} onCreated={handleOperationCreated}>
        <AppSidebar route={route} />
      </OperationDialog>
      <SidebarInset>
        <SiteHeader title={title}>
          <PeriodPicker period={period} onChange={setPeriod} />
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
          <div key={resetVersion} className="flex flex-1 flex-col gap-4 md:gap-6">
            {route === 'inventory' ? (
              <InventoryPage period={period} />
            ) : route === 'report' ? (
              <ProductReportPage period={period} />
            ) : route === 'journal' ? (
              <JournalPage key={journalMetric ?? 'all'} period={period} metric={journalMetric} />
            ) : (
              <OverviewPage
                period={period}
                onOpenInventory={() => navigate('#inventory')}
              />
            )}
          </div>
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}
