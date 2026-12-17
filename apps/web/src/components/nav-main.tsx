import type { Icon } from '@tabler/icons-react'
import { Link } from '@tanstack/react-router'

import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar'
import type { PeriodSearch } from '@/lib/search'

export type NavMainPath = '/' | '/inventory' | '/journal' | '/report'

export interface NavMainItem {
  title: string
  to: NavMainPath
  search: PeriodSearch
  icon?: Icon
  isActive?: boolean
}

export function NavMain({ items }: { items: NavMainItem[] }) {
  return (
    <SidebarGroup>
      <SidebarGroupContent>
        <SidebarMenu>
          {items.map((item) => (
            <SidebarMenuItem key={item.title}>
              <SidebarMenuButton
                asChild
                tooltip={item.title}
                isActive={item.isActive}
              >
                <Link
                  to={item.to}
                  search={item.search}
                  resetScroll={false}
                  activeOptions={{ includeSearch: false }}
                  aria-current={item.isActive ? 'page' : undefined}
                >
                  {item.icon && <item.icon />}
                  <span>{item.title}</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}
