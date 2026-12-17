import { useEffect, useState } from 'react'
import { AppSidebar, type AppRoute } from '@/components/app-sidebar'
import { InventoryPage } from '@/components/inventory-page'
import { JournalPage } from '@/components/journal-page'
import { OperationDialog } from '@/components/operation-dialog'
import { OverviewPage } from '@/components/overview-page'
import { PeriodPicker } from '@/components/period-picker'
import { SiteHeader } from '@/components/site-header'
import { Button } from '@/components/ui/button'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import type { Operation } from '@/lib/api'
import { formatDate } from '@/lib/format'
import { DEFAULT_PERIOD, type Period } from '@/lib/period'

function readRoute(): AppRoute {
  if (window.location.hash === '#journal') return 'journal'
  return window.location.hash === '#inventory' ? 'inventory' : 'overview'
}

export function App() {
  const [route, setRoute] = useState<AppRoute>(readRoute)
  const [period, setPeriod] = useState<Period>(DEFAULT_PERIOD)
  const [outsideNotice, setOutsideNotice] = useState<{
    kind: Operation['kind']
    date: string
  } | null>(null)

  useEffect(() => {
    const onHashChange = () => setRoute(readRoute())
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  const title = { overview: 'Финансовый обзор', inventory: 'Остатки', journal: 'Журнал' }[route]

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
    setRoute('journal')
    if (window.location.hash !== '#journal') {
      window.location.hash = '#journal'
    }
  }

  return (
    <SidebarProvider>
      <AppSidebar route={route} />
      <SidebarInset>
        <SiteHeader title={title}>
          <PeriodPicker period={period} onChange={setPeriod} />
          <OperationDialog period={period} onCreated={handleOperationCreated} />
        </SiteHeader>
        <div className="@container/main flex flex-1 flex-col gap-4 p-4 md:gap-6 md:p-6">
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
          {route === 'inventory' ? (
            <InventoryPage period={period} />
          ) : route === 'journal' ? (
            <JournalPage period={period} />
          ) : (
            <OverviewPage period={period} />
          )}
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}
