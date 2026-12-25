"use client"

import type { ComponentProps } from "react"
import {
  RiDeleteBinLine,
  RiEditLine,
  RiFileCopyLine,
  RiFolderOpenLine,
  RiMoreLine,
} from "@remixicon/react"
import {
  ContextMenuItem,
  ContextMenuSeparator,
} from "@/components/ui/context-menu"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

type Action = () => void
export type ProjectActions = {
  open: Action
  rename?: Action
  duplicate?: Action
  remove?: Action
}

// The same choices serve the right-click menu and the More button.
export function ProjectItems({ actions }: { actions: ProjectActions }) {
  const { open, rename, duplicate, remove } = actions
  return (
    <>
      <ContextMenuItem onSelect={open}>
        <RiFolderOpenLine aria-hidden />
        Open
      </ContextMenuItem>
      {rename && (
        <ContextMenuItem onSelect={rename}>
          <RiEditLine aria-hidden />
          Rename…
        </ContextMenuItem>
      )}
      {duplicate && (
        <ContextMenuItem onSelect={duplicate}>
          <RiFileCopyLine aria-hidden />
          Duplicate
        </ContextMenuItem>
      )}
      {remove && (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem variant="destructive" onSelect={remove}>
            <RiDeleteBinLine aria-hidden />
            Delete
          </ContextMenuItem>
        </>
      )}
    </>
  )
}

export function ProjectMenu({
  name,
  actions,
  render,
}: {
  name: string
  actions: ProjectActions
  render: ComponentProps<typeof DropdownMenuTrigger>["render"]
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`More actions for ${name}`}
        render={render}
      >
        <RiMoreLine aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        <ProjectItems actions={actions} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
