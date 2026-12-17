import { useState } from 'react'
import { AppSidebar } from '@/components/app-sidebar'
import { InventoryPage } from '@/components/inventory-page'
import { PeriodPicker } from '@/components/period-picker'
import { SiteHeader } from '@/components/site-header'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import { DEFAULT_PERIOD, type Period } from '@/lib/period'

export function App() {
  const [period, setPeriod] = useState<Period>(DEFAULT_PERIOD)

  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset>
        <SiteHeader title="Остатки">
          <PeriodPicker period={period} onChange={setPeriod} />
        </SiteHeader>
        <div className="@container/main flex flex-1 flex-col gap-4 p-4 md:gap-6 md:p-6">
          <InventoryPage period={period} />
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}
