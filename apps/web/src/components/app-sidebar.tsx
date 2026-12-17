import { IconLayoutDashboard, IconListDetails, IconPackage } from '@tabler/icons-react'
import type * as React from 'react'

import { NavMain } from '@/components/nav-main'
import {
  Sidebar,
  SidebarContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar'

export type AppRoute = 'overview' | 'inventory' | 'journal'

const navMain = [
  {
    title: 'Обзор',
    url: '#overview',
    icon: IconLayoutDashboard,
  },
  {
    title: 'Журнал',
    url: '#journal',
    icon: IconListDetails,
  },
  {
    title: 'Остатки',
    url: '#inventory',
    icon: IconPackage,
  },
]

export function AppSidebar({
  route,
  ...props
}: React.ComponentProps<typeof Sidebar> & { route: AppRoute }) {
  const { isMobile, setOpenMobile } = useSidebar()

  const handleNavigate = () => {
    if (isMobile) setOpenMobile(false)
  }

  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild className="data-[slot=sidebar-menu-button]:p-1.5!">
              <a href="#overview" aria-label="EXPIM" onClick={handleNavigate}>
                <span className="flex size-7 items-center justify-center rounded-md bg-primary text-xs font-bold text-primary-foreground">
                  E
                </span>
                <span className="text-base font-semibold tracking-[0.18em] text-primary">
                  EXPIM
                </span>
              </a>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <NavMain
          items={navMain.map((item) => ({
            ...item,
            isActive: item.url === `#${route}`,
          }))}
        />
      </SidebarContent>
    </Sidebar>
  )
}
