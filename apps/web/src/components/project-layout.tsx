import type { ReactNode } from 'react'
import { NavLink, Outlet, useLocation, useParams } from 'react-router'
import { BooksIcon, FilmSlateIcon, GearSixIcon, ListChecksIcon, MonitorPlayIcon, SquaresFourIcon } from '@phosphor-icons/react'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from '@/components/ui/sidebar'
import { Separator } from '@/components/ui/separator'
import { useProject, useQueue } from '@/lib/api'

export function ProjectLayout() {
  const { slug = '' } = useParams()
  const { data, error } = useProject(slug)
  const queue = useQueue(slug)
  const { pathname } = useLocation()

  const nav = [
    { to: 'shots', label: 'Shot list', icon: FilmSlateIcon },
    { to: 'library', label: 'Library', icon: BooksIcon },
    { to: 'screening', label: 'Screening room', icon: MonitorPlayIcon },
    { to: 'queue', label: 'Queue', icon: ListChecksIcon, badge: queue.data?.length || undefined },
  ]

  return (
    <SidebarProvider>
      <Sidebar collapsible="icon">
        <SidebarHeader>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton size="lg" render={<NavLink to="/" />} tooltip="All projects">
                <img src="/favicon.svg" alt="" className="size-5 shrink-0" />
                <div className="grid min-w-0 leading-tight">
                  <span className="truncate font-semibold">{data?.project.name ?? slug}</span>
                  <span className="truncate text-[11px] text-muted-foreground">Folio</span>
                </div>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>Project</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {nav.map((n) => (
                  <SidebarMenuItem key={n.to}>
                    <SidebarMenuButton
                      render={<NavLink to={n.to} />}
                      isActive={pathname.startsWith(`/p/${slug}/${n.to}`)}
                      tooltip={n.label}
                    >
                      <n.icon />
                      <span>{n.label}</span>
                    </SidebarMenuButton>
                    {n.badge ? <SidebarMenuBadge>{n.badge}</SidebarMenuBadge> : null}
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
          {data && data.shots.length > 0 && (
            <SidebarGroup className="group-data-[collapsible=icon]:hidden">
              <SidebarGroupLabel>Shots</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {data.shots.map((s) => (
                    <SidebarMenuItem key={s.id}>
                      <SidebarMenuButton
                        size="sm"
                        render={<NavLink to={`shots/${encodeURIComponent(s.code)}`} />}
                        isActive={pathname === `/p/${slug}/shots/${encodeURIComponent(s.code)}`}
                      >
                        <span className="min-w-12 shrink-0 font-medium tabular-nums">{s.code}</span>
                        <span className="truncate text-muted-foreground">{s.title}</span>
                      </SidebarMenuButton>
                      {s.counts.openRevisions > 0 && <SidebarMenuBadge className="text-amber-600">{s.counts.openRevisions}</SidebarMenuBadge>}
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          )}
        </SidebarContent>
        <SidebarFooter>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton render={<NavLink to="settings" />} tooltip="Project context">
                <GearSixIcon />
                <span>Project context</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton render={<NavLink to="/" />} tooltip="All projects">
                <SquaresFourIcon />
                <span>All projects</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
      </Sidebar>
      <SidebarInset>
        {error ? <p className="p-8 text-sm text-destructive">{error.message}</p> : <Outlet />}
      </SidebarInset>
    </SidebarProvider>
  )
}

/** Sticky page header used by every project page. */
export function PageHeader({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="sticky top-0 z-10 flex min-h-12 items-center gap-2 border-b bg-background/90 px-3 py-2 backdrop-blur">
      <SidebarTrigger />
      <Separator orientation="vertical" className="mr-1 h-4" />
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-sm font-semibold">{title}</h1>
        {description && <p className="truncate text-xs text-muted-foreground">{description}</p>}
      </div>
      {actions}
    </header>
  )
}
