"use client"

import {
  RiAddCircleFill,
  RiCopyrightLine,
  RiDatabase2Line,
  RiFileUploadLine,
  RiFolderLine,
  RiFolderOpenLine,
  RiHome5Line,
  RiLayoutGridLine,
  RiLockUnlockLine,
  RiMore2Line,
  RiUser3Line,
} from "@remixicon/react"
import {
  ProjectItems,
  ProjectMenu,
  type ProjectActions,
} from "@/components/project-menu"
import { Button } from "@/components/ui/button"
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "@/components/ui/context-menu"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar"
import { projectKey, type Folder, type Project } from "@/lib/workspace"

export type View = "home" | "projects" | "templates"
const views = [
  { view: "home", label: "Home", icon: RiHome5Line },
  { view: "projects", label: "Projects", icon: RiFolderLine },
  { view: "templates", label: "Templates", icon: RiLayoutGridLine },
] as const

type Props = {
  version?: string
  view: View
  onView: (view: View) => void
  waiting: boolean
  folder?: Folder
  recent: Project[]
  actions: (row: Project) => ProjectActions
  onNew: () => void
  onImport: () => void
  onChoose: () => void
  onAuthorize: () => void
  onForget: () => void
}

export function AppSidebar(props: Props) {
  const { version, view, onView, waiting, recent, actions, onNew, onImport } =
    props
  const { setOpenMobile } = useSidebar()
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <div className="flex h-8 items-center gap-2 overflow-hidden px-1 group-data-[collapsible=icon]:px-0.5">
          {/* The engine serves this image, so next/image cannot optimize it. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/humanoit.png"
            alt=""
            width={28}
            height={28}
            className="shrink-0"
          />
          <p className="truncate text-sm font-semibold group-data-[collapsible=icon]:hidden">
            Humanoit{" "}
            <span className="font-normal text-muted-foreground">{version}</span>
          </p>
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent className="flex flex-col gap-2">
            <SidebarMenu>
              <SidebarMenuItem className="flex items-center gap-2">
                <SidebarMenuButton
                  tooltip="New character"
                  disabled={waiting}
                  onClick={onNew}
                  className="min-w-8 bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground active:bg-primary/90 active:text-primary-foreground"
                >
                  <RiAddCircleFill aria-hidden />
                  <span>New character</span>
                </SidebarMenuButton>
                <Button
                  size="icon-lg"
                  variant="outline"
                  aria-label="Import file"
                  disabled={waiting}
                  onClick={onImport}
                  className="group-data-[collapsible=icon]:hidden"
                >
                  <RiFileUploadLine aria-hidden />
                </Button>
              </SidebarMenuItem>
            </SidebarMenu>
            <SidebarMenu>
              {views.map(({ view: id, label, icon: Icon }) => (
                <SidebarMenuItem key={id}>
                  <SidebarMenuButton
                    tooltip={label}
                    isActive={view === id}
                    aria-current={view === id ? "page" : undefined}
                    onClick={() => {
                      onView(id)
                      setOpenMobile(false)
                    }}
                  >
                    <Icon aria-hidden />
                    <span>{label}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {!!recent.length && (
          <SidebarGroup className="group-data-[collapsible=icon]:hidden">
            <SidebarGroupLabel>Recent</SidebarGroupLabel>
            <SidebarMenu>
              {recent.map((row) => (
                <SidebarMenuItem key={projectKey(row)}>
                  <ContextMenu>
                    <ContextMenuTrigger
                      render={
                        <div
                          role="group"
                          aria-label={`Recent project ${row.name}`}
                        />
                      }
                    >
                      <SidebarMenuButton
                        disabled={waiting}
                        aria-label={`Continue ${row.name}`}
                        onClick={actions(row).open}
                        className="pr-8"
                      >
                        <RiUser3Line aria-hidden />
                        <span>{row.name}</span>
                      </SidebarMenuButton>
                      <ProjectMenu
                        name={`recent ${row.name}`}
                        actions={actions(row)}
                        render={
                          <SidebarMenuAction showOnHover disabled={waiting} />
                        }
                      />
                    </ContextMenuTrigger>
                    <ContextMenuContent
                      aria-label={`Actions for recent ${row.name}`}
                      className="w-40"
                    >
                      <ProjectItems actions={actions(row)} />
                    </ContextMenuContent>
                  </ContextMenu>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroup>
        )}

        <SidebarGroup className="mt-auto">
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  tooltip="Licenses and credits"
                  render={<a href="/licenses/index.html" />}
                >
                  <RiCopyrightLine aria-hidden />
                  <span>Licenses and credits</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <Storage {...props} />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}

function Storage({ folder, waiting, onChoose, onAuthorize, onForget }: Props) {
  const { isMobile } = useSidebar()
  const { name, connected, database, sessionOnly } = folder ?? {}
  const Icon = database ? RiDatabase2Line : RiFolderLine
  const title = database ? "This computer" : (name ?? "This browser")
  const detail = database
    ? "Saved in the database"
    : !name
      ? "Choose a folder to save projects"
      : !connected
        ? "Access needed"
        : sessionOnly
          ? "Folder, this tab only"
          : "Projects folder"
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={`Project storage: ${title}`}
            render={
              <SidebarMenuButton
                size="lg"
                disabled={waiting || !folder}
                className="aria-expanded:bg-muted"
              />
            }
          >
            <span className="grid size-8 shrink-0 place-items-center bg-secondary text-purple">
              <Icon aria-hidden />
            </span>
            <span className="grid min-w-0 flex-1 text-left leading-tight">
              <span className="truncate font-medium">{title}</span>
              <span className="truncate text-muted-foreground">{detail}</span>
            </span>
            <RiMore2Line aria-hidden className="ml-auto" />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side={isMobile ? "top" : "right"}
            align="end"
            className="w-52"
          >
            {name && !connected && (
              <DropdownMenuItem onSelect={onAuthorize}>
                <RiLockUnlockLine aria-hidden />
                Allow access
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={onChoose}>
              <RiFolderOpenLine aria-hidden />
              {database
                ? "Use a folder instead…"
                : name
                  ? "Change folder…"
                  : "Choose folder…"}
            </DropdownMenuItem>
            {name && !database && (
              <DropdownMenuItem onSelect={onForget}>
                <RiDatabase2Line aria-hidden />
                Stop using this folder
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
