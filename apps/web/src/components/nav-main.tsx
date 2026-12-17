import type { Icon } from '@tabler/icons-react'
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar'

export interface NavMainItem {
  title: string
  url: string
  icon?: Icon
  isActive?: boolean
}

export function NavMain({ items }: { items: NavMainItem[] }) {
  const { isMobile, setOpenMobile } = useSidebar()

  const handleNavigate = () => {
    if (isMobile) setOpenMobile(false)
  }

  return (
    <SidebarGroup className={isMobile ? 'p-2' : undefined}>
      <SidebarGroupContent>
        <SidebarMenu className={isMobile ? 'flex-row gap-1' : undefined}>
          {items.map((item) => (
            <SidebarMenuItem
              key={item.title}
              className={isMobile ? 'min-w-0 flex-1' : undefined}
            >
              <SidebarMenuButton
                asChild
                tooltip={item.title}
                isActive={item.isActive}
                className={isMobile ? 'justify-center gap-1 px-1.5' : undefined}
              >
                <a
                  href={item.url}
                  aria-current={item.isActive ? 'page' : undefined}
                  onClick={handleNavigate}
                >
                  {item.icon && <item.icon />}
                  <span>{item.title}</span>
                </a>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}
