import {
  IconLayoutDashboard,
  IconListDetails,
  IconPackage,
  IconReportAnalytics,
} from '@tabler/icons-react'
import type { ComponentProps } from 'react'

import { NavMain } from '@/components/nav-main'
import { OperationTrigger } from '@/components/operation-dialog'
import {
  Sidebar,
  SidebarContent,
  SidebarHeader,
  useSidebar,
} from '@/components/ui/sidebar'
import { cn } from '@/lib/utils'

export type AppRoute = 'overview' | 'inventory' | 'journal' | 'report'

const navMain = [
  {
    title: 'Обзор',
    url: '#overview',
    icon: IconLayoutDashboard,
  },
  {
    title: 'Операции',
    url: '#journal',
    icon: IconListDetails,
  },
  {
    title: 'Остатки',
    url: '#inventory',
    icon: IconPackage,
  },
  {
    title: 'Отчёт по товарам',
    url: '#report',
    icon: IconReportAnalytics,
  },
]

const mobileNavItemClassName =
  'flex h-full w-full flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1.5 text-center text-xs leading-tight font-medium text-muted-foreground outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring'

export function AppSidebar({
  route,
  ...props
}: ComponentProps<typeof Sidebar> & { route: AppRoute }) {
  const { isMobile } = useSidebar()
  const items = navMain.map((item) => ({
    ...item,
    isActive: item.url === `#${route}`,
  }))

  if (isMobile) {
    return (
      <nav
        aria-label="Основная навигация"
        className="fixed inset-x-0 bottom-0 z-30 border-t bg-sidebar px-2 pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <ul className="mx-auto grid min-h-16 max-w-md grid-cols-5 gap-1 py-1.5">
          {items.map((item) => (
            <li key={item.url}>
              <a
                href={item.url}
                aria-current={item.isActive ? 'page' : undefined}
                className={cn(
                  mobileNavItemClassName,
                  'aria-[current=page]:bg-sidebar-accent aria-[current=page]:text-sidebar-accent-foreground',
                )}
              >
                <item.icon aria-hidden="true" className="size-5" />
                {item.title}
              </a>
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
