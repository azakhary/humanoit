"use client"

import { useEffect, useMemo, useState } from "react"
import {
  RiAddLine,
  RiCloseLine,
  RiFolderOpenLine,
  RiRefreshLine,
  RiSearchLine,
  RiUser3Line,
} from "@remixicon/react"
import { AppSidebar, type View } from "@/components/app-sidebar"
import {
  ProjectItems,
  ProjectMenu,
  type ProjectActions,
} from "@/components/project-menu"
import { PageMenu } from "@/components/page-menu"
import { RenameDialog } from "@/components/rename-dialog"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { ButtonGroup } from "@/components/ui/button-group"
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "@/components/ui/context-menu"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group"
import { Separator } from "@/components/ui/separator"
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar"
import { Skeleton } from "@/components/ui/skeleton"
import {
  openWorkspace,
  projectKey,
  type Choice,
  type Folder,
  type Project,
  type Workspace,
} from "@/lib/workspace"

const message = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong. Try again."
const cancelled = (error: unknown) =>
  error instanceof DOMException && error.name === "AbortError"
const saved = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
})

const titles: Record<View, string> = {
  home: "Home",
  projects: "Projects",
  templates: "Templates",
}

export function StartScreen({
  load = openWorkspace,
  sidebarOpen = true,
}: {
  load?: () => Promise<Workspace>
  sidebarOpen?: boolean
}) {
  const [workspace, setWorkspace] = useState<Workspace>()
  const [folder, setFolder] = useState<Folder>()
  const [projects, setProjects] = useState<Project[]>()
  const [imported, setImported] = useState(false)
  const [templates, setTemplates] = useState<Project[]>()
  const [query, setQuery] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState(0)
  const [view, setView] = useState<View>("home")
  const [renaming, setRenaming] = useState<Project>()
  const [deleted, setDeleted] = useState<{
    name: string
    undo: () => Promise<unknown>
  }>()
  const refresh = () => setVersion((n) => n + 1)

  useEffect(() => {
    let active = true
    load().then(
      (next) => active && setWorkspace(next),
      () =>
        active &&
        setError("Could not load your projects. Reload the page to try again.")
    )
    return () => {
      active = false
    }
  }, [load])

  useEffect(
    () => workspace?.subscribe(() => setVersion((n) => n + 1)),
    [workspace]
  )

  useEffect(() => {
    if (!workspace) return
    let active = true
    workspace.catalog("templates").then(
      (rows) => active && setTemplates(rows),
      () => active && setTemplates([])
    )
    return () => {
      active = false
    }
  }, [workspace])

  useEffect(() => {
    if (!workspace) return
    let active = true
    workspace.catalog("recent").then(
      (rows) => {
        if (!active) return
        setFolder(workspace.folder())
        setProjects(rows)
        setImported(false)
      },
      (reason) => {
        if (!active) return
        setFolder(workspace.folder())
        setProjects([])
        setError(message(reason))
      }
    )
    return () => {
      active = false
    }
  }, [workspace, version])

  async function run(action: (workspace: Workspace) => Promise<unknown>) {
    if (!workspace || busy) return
    setBusy(true)
    setError("")
    try {
      await action(workspace)
    } catch (reason) {
      if (!cancelled(reason)) setError(message(reason))
    } finally {
      setBusy(false)
    }
  }
  const change = (action: (workspace: Workspace) => Promise<unknown>) =>
    run(async (w) => {
      await action(w)
      refresh()
    })
  const open = (choice: Choice) => run((w) => w.open(choice))
  const importFile = () =>
    run(async (w) => {
      const external = await w.pickFile()
      if (external) await w.open({ external })
    })
  const importFolder = () =>
    run(async (w) => {
      const rows = await w.chooseFolder()
      if (!rows) return
      setProjects(rows)
      setImported(true)
      setView("projects")
      setQuery("")
    })

  const shown = useMemo(() => {
    const words = query.trim().toLowerCase()
    return projects?.filter((row) =>
      `${row.name} ${row.path}`.toLowerCase().includes(words)
    )
  }, [projects, query])
  const waiting = !workspace || busy

  const actions = (row: Project): ProjectActions => ({
    open: () => open(row),
    ...(row.file && {
      duplicate: () => change((w) => w.duplicate(row)),
    }),
    ...(row.file &&
      row.managed && {
        rename: () => setRenaming(row),
        remove: () =>
          change(async (w) => {
            const undo = await w.remove(row)
            setDeleted({ name: row.name, undo })
          }),
      }),
  })
  const templatesShown = view !== "projects"
  const projectsShown = view !== "templates"

  return (
    <SidebarProvider defaultOpen={sidebarOpen}>
      <PageMenu
        waiting={waiting}
        onNew={() => open({ fresh: true })}
        onImport={importFile}
        onImportFolder={importFolder}
        onRefresh={refresh}
        onProblem={setError}
      >
        <AppSidebar
          version={workspace?.version}
          view={view}
          onView={setView}
          waiting={waiting}
          folder={folder}
          recent={imported ? [] : (projects ?? []).slice(0, 5)}
          actions={actions}
          onNew={() => open({ fresh: true })}
          onImport={importFile}
          onChoose={() => run((w) => w.choose())}
          onAuthorize={() => run((w) => w.authorize())}
          onForget={() => run((w) => w.forget())}
        />
        <SidebarInset className="min-w-0">
          <header className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
            <SidebarTrigger className="-ml-1" />
            <Separator
              orientation="vertical"
              className="mx-1 h-4 data-vertical:self-auto"
            />
            <h1 className="text-sm font-medium">{titles[view]}</h1>
            <Button
              className="ml-auto md:hidden"
              disabled={waiting}
              onClick={() => open({ fresh: true })}
            >
              <RiAddLine aria-hidden />
              New
            </Button>
          </header>

          <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-8 p-4 sm:p-6">
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            {deleted && (
              <div
                role="status"
                className="flex items-center gap-3 border bg-card px-3 py-2 text-xs"
              >
                <p className="mr-auto min-w-0 truncate">
                  Deleted {deleted.name}.
                </p>
                <Button
                  variant="secondary"
                  disabled={waiting}
                  onClick={() =>
                    change(async () => {
                      await deleted.undo()
                      setDeleted(undefined)
                    })
                  }
                >
                  Undo
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Dismiss"
                  onClick={() => setDeleted(undefined)}
                >
                  <RiCloseLine aria-hidden />
                </Button>
              </div>
            )}

            {templatesShown && (
              <section aria-labelledby="templates">
                <h2 id="templates" className="mb-3 text-sm font-medium">
                  Start from a template
                </h2>
                <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                  {templates
                    ? templates.map((row) => (
                        <li key={projectKey(row)}>
                          <Button
                            variant="outline"
                            disabled={waiting}
                            aria-label={`Start from ${row.name}`}
                            onClick={() => open(row)}
                            className="h-full w-full flex-col items-stretch gap-0 overflow-hidden p-0 whitespace-normal hover:border-purple"
                          >
                            <Picture
                              row={row}
                              className="aspect-square w-full"
                            />
                            <span className="px-3 py-2.5 text-left">
                              <span className="block truncate text-sm">
                                {row.name}
                              </span>
                              <span className="block truncate font-normal text-muted-foreground">
                                {row.path}
                              </span>
                            </span>
                          </Button>
                        </li>
                      ))
                    : Array.from({ length: 5 }, (_, index) => (
                        <li key={index}>
                          <Skeleton className="aspect-square w-full" />
                          <Skeleton className="mt-2 h-10 w-full" />
                        </li>
                      ))}
                </ul>
              </section>
            )}

            {projectsShown && (
              <section
                aria-labelledby="projects"
                className="flex flex-1 flex-col"
              >
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <h2 id="projects" className="mr-auto text-sm font-medium">
                    {imported ? "Imported folder" : "Your projects"}
                    {projects && (
                      <span className="ml-2 text-muted-foreground tabular-nums">
                        {projects.length}
                      </span>
                    )}
                  </h2>
                  <InputGroup className="w-full sm:w-56">
                    <InputGroupAddon>
                      <RiSearchLine aria-hidden />
                    </InputGroupAddon>
                    <InputGroupInput
                      type="search"
                      aria-label="Search projects"
                      placeholder="Search projects"
                      value={query}
                      disabled={!projects?.length}
                      onChange={(event) => setQuery(event.target.value)}
                    />
                  </InputGroup>
                  <ButtonGroup aria-label="Project list">
                    {imported ? (
                      <Button
                        variant="outline"
                        disabled={waiting}
                        onClick={refresh}
                      >
                        Show your projects
                      </Button>
                    ) : (
                      <Button
                        variant="outline"
                        disabled={waiting}
                        onClick={importFolder}
                      >
                        Import folder
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="icon"
                      aria-label="Refresh projects"
                      disabled={waiting}
                      onClick={refresh}
                    >
                      <RiRefreshLine aria-hidden />
                    </Button>
                  </ButtonGroup>
                </div>

                {folder?.name && !folder.connected && !imported && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border border-b-0 bg-card px-3 py-2 text-xs">
                    <RiFolderOpenLine
                      aria-hidden
                      className="size-4 text-purple"
                    />
                    <p className="mr-auto min-w-0 truncate">
                      {folder.name} needs your permission before it can be read.
                    </p>
                    <Button
                      variant="secondary"
                      disabled={waiting}
                      onClick={() => run((w) => w.authorize())}
                    >
                      Allow access
                    </Button>
                  </div>
                )}

                {!shown ? (
                  <Skeleton className="h-40 w-full" />
                ) : shown.length ? (
                  <ul className="divide-y border">
                    {shown.map((row) => (
                      <li key={projectKey(row)}>
                        <ContextMenu>
                          <ContextMenuTrigger
                            render={
                              <div
                                role="group"
                                aria-label={row.name}
                                className="flex items-stretch"
                              />
                            }
                          >
                            <Button
                              variant="ghost"
                              disabled={waiting}
                              aria-label={`Open ${row.name}`}
                              onClick={() => open(row)}
                              className="h-auto min-w-0 flex-1 justify-start gap-3 px-3 py-2"
                            >
                              <Picture row={row} className="size-10 shrink-0" />
                              <span className="min-w-0 flex-1 text-left">
                                <span className="block truncate text-sm">
                                  {row.name}
                                </span>
                                <span className="block truncate font-normal text-muted-foreground">
                                  {row.path}
                                </span>
                              </span>
                              {row.updated && (
                                <time
                                  dateTime={new Date(row.updated).toISOString()}
                                  className="hidden font-normal text-muted-foreground tabular-nums sm:block"
                                >
                                  {saved.format(row.updated)}
                                </time>
                              )}
                            </Button>
                            <ProjectMenu
                              name={row.name}
                              actions={actions(row)}
                              render={
                                <Button
                                  variant="ghost"
                                  disabled={waiting}
                                  className="h-auto w-9"
                                />
                              }
                            />
                          </ContextMenuTrigger>
                          <ContextMenuContent
                            aria-label={`Actions for ${row.name}`}
                            className="w-40"
                          >
                            <ProjectItems actions={actions(row)} />
                          </ContextMenuContent>
                        </ContextMenu>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Empty className="border border-solid">
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <RiUser3Line aria-hidden />
                      </EmptyMedia>
                      <EmptyTitle>
                        {projects?.length
                          ? "No matching projects"
                          : "No projects yet"}
                      </EmptyTitle>
                      <EmptyDescription>
                        {projects?.length
                          ? "Try a different name."
                          : imported
                            ? "This folder has no .humanoit files."
                            : "Create a character and save it. It will show up here."}
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                )}
              </section>
            )}
          </div>
        </SidebarInset>
        <RenameDialog
          key={renaming ? projectKey(renaming) : ""}
          project={renaming}
          onClose={() => setRenaming(undefined)}
          rename={async (row, name) => {
            await workspace?.rename(row, name)
            refresh()
          }}
        />
      </PageMenu>
    </SidebarProvider>
  )
}

function Picture({ row, className }: { row: Project; className: string }) {
  const [failed, setFailed] = useState(false)
  const box = `block overflow-hidden bg-secondary ${className}`
  if (!row.thumb || failed)
    return (
      <span
        aria-hidden
        className={`${box} grid place-items-center text-sm text-purple`}
      >
        {row.name.slice(0, 2).toUpperCase()}
      </span>
    )
  return (
    <span className={box}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={row.thumb}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
        className="size-full object-cover"
      />
    </span>
  )
}
