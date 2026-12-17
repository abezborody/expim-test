import {
  IconLayoutDashboard,
  IconListDetails,
  IconPackage,
  IconReportAnalytics,
} from '@tabler/icons-react'
import { Link } from '@tanstack/react-router'
import type { ComponentProps } from 'react'

import { NavMain, type NavMainPath } from '@/components/nav-main'
import { OperationTrigger } from '@/components/operation-dialog'
import {
  Sidebar,
  SidebarContent,
  SidebarHeader,
  useSidebar,
} from '@/components/ui/sidebar'
import type { PeriodSearch } from '@/lib/search'
import { cn } from '@/lib/utils'

export type AppRoute = 'overview' | 'inventory' | 'journal' | 'report'

const routePaths: Record<AppRoute, NavMainPath> = {
  overview: '/',
  inventory: '/inventory',
  journal: '/journal',
  report: '/report',
}

const navMain: Array<{
  title: string
  to: NavMainPath
  icon: typeof IconLayoutDashboard
}> = [
  {
    title: 'Обзор',
    to: '/',
    icon: IconLayoutDashboard,
  },
  {
    title: 'Операции',
    to: '/journal',
    icon: IconListDetails,
  },
  {
    title: 'Остатки',
    to: '/inventory',
    icon: IconPackage,
  },
  {
    title: 'Отчёт по товарам',
    to: '/report',
    icon: IconReportAnalytics,
  },
]

const mobileNavItemClassName =
  'flex h-full w-full flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1.5 text-center text-xs leading-tight font-medium text-muted-foreground outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring'

export function AppSidebar({
  route,
  search,
  ...props
}: ComponentProps<typeof Sidebar> & { route: AppRoute; search: PeriodSearch }) {
  const { isMobile } = useSidebar()
  const items = navMain.map((item) => ({
    ...item,
    search,
    isActive: item.to === routePaths[route],
  }))

  if (isMobile) {
    return (
      <nav
        aria-label="Основная навигация"
        className="fixed inset-x-0 bottom-0 z-30 border-t bg-sidebar px-2 pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <ul className="mx-auto grid min-h-16 max-w-md grid-cols-5 gap-1 py-1.5">
          {items.map((item) => (
            <li key={item.to}>
              <Link
                to={item.to}
                search={item.search}
                resetScroll={false}
                activeOptions={{ includeSearch: false }}
                aria-current={item.isActive ? 'page' : undefined}
                className={cn(
                  mobileNavItemClassName,
                  'aria-[current=page]:bg-sidebar-accent aria-[current=page]:text-sidebar-accent-foreground',
                )}
              >
                <item.icon aria-hidden="true" className="size-5" />
                {item.title}
              </Link>
            </li>
          ))}
          <li>
            <OperationTrigger mobile className={mobileNavItemClassName} />
          </li>
        </ul>
      </nav>
    )
  }

  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarHeader>
        <div className="flex h-8 items-center gap-2 pl-0.5">
          <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary text-xs font-bold text-primary-foreground">
            E
          </span>
          <span className="text-base font-semibold tracking-[0.18em] text-primary group-data-[collapsible=icon]:sr-only">
            EXPIM
          </span>
        </div>
      </SidebarHeader>
      <SidebarContent className='pt-4'>
        <div className="px-2">
          <OperationTrigger />
        </div>
        <NavMain items={items} />
      </SidebarContent>
    </Sidebar>
  )
}
