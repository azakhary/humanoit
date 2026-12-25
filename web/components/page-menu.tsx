"use client"

import { useState, type MouseEvent, type ReactNode } from "react"
import {
  RiAddCircleLine,
  RiClipboardLine,
  RiCopyrightLine,
  RiExternalLinkLine,
  RiFileCopyLine,
  RiFileUploadLine,
  RiFolderOpenLine,
  RiLinksLine,
  RiRefreshLine,
  RiScissorsLine,
  RiSideBarLine,
  RiTextBlock,
} from "@remixicon/react"
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu"
import { Kbd, KbdGroup } from "@/components/ui/kbd"
import { useSidebar } from "@/components/ui/sidebar"

type Field = HTMLInputElement | HTMLTextAreaElement
type Target = {
  field?: { element: Field; text: string; from: number; to: number }
  link?: string
  text?: string
}

const typing =
  "textarea,input:not([type=checkbox],[type=radio],[type=file],[type=range])"

function read(target: Element): Target {
  const element = target.closest<Field>(typing)
  if (element) {
    const from = element.selectionStart ?? 0
    const to = element.selectionEnd ?? element.value.length
    return {
      field: { element, from, to, text: element.value.slice(from, to) },
    }
  }
  const selection = getSelection()
  return {
    link: target.closest<HTMLAnchorElement>("a[href]")?.href,
    text:
      selection &&
      !selection.isCollapsed &&
      selection.containsNode(target, true)
        ? selection.toString()
        : undefined,
  }
}

function Shortcut({ keys }: { keys: string }) {
  const apple = /Mac|iP(hone|ad|od)/.test(navigator.platform)
  return (
    <KbdGroup aria-hidden className="ml-auto pl-4">
      <Kbd>{apple ? "⌘" : "Ctrl"}</Kbd>
      <Kbd>{keys}</Kbd>
    </KbdGroup>
  )
}

export function PageMenu({
  waiting,
  onNew,
  onImport,
  onImportFolder,
  onRefresh,
  onProblem,
  children,
}: {
  waiting: boolean
  onNew: () => void
  onImport: () => void
  onImportFolder: () => void
  onRefresh: () => void
  onProblem: (message: string) => void
  children: ReactNode
}) {
  const { toggleSidebar } = useSidebar()
  const [{ field, link, text }, setTarget] = useState<Target>({})

  const copy = (value: string) =>
    navigator.clipboard.writeText(value).catch(() => {
      onProblem("Allow clipboard access in your browser to copy.")
    })
  // execCommand keeps the browser's own undo history and sends input events.
  const type = (command: "insertText" | "delete", value = "") => {
    if (!field?.element.isConnected) return
    field.element.focus()
    field.element.setSelectionRange(field.from, field.to)
    document.execCommand(command, false, value)
  }
  const paste = async () => {
    const value = await navigator.clipboard.readText().catch(() => null)
    if (value === null)
      onProblem("Allow clipboard access in your browser to paste.")
    else if (value) type("insertText", value)
  }

  return (
    <ContextMenu>
      <ContextMenuTrigger
        role="group"
        aria-label="Start page"
        className="flex min-h-svh w-full select-auto"
        onContextMenuCapture={(event: MouseEvent) =>
          setTarget(read(event.target as Element))
        }
      >
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent aria-label="Start page" className="w-52">
        {field ? (
          <>
            <ContextMenuItem
              disabled={!field.text}
              onSelect={async () => {
                await copy(field.text)
                type("delete")
              }}
            >
              <RiScissorsLine aria-hidden />
              Cut
              <Shortcut keys="X" />
            </ContextMenuItem>
            <ContextMenuItem
              disabled={!field.text}
              onSelect={() => copy(field.text)}
            >
              <RiFileCopyLine aria-hidden />
              Copy
              <Shortcut keys="C" />
            </ContextMenuItem>
            <ContextMenuItem onSelect={paste}>
              <RiClipboardLine aria-hidden />
              Paste
              <Shortcut keys="V" />
            </ContextMenuItem>
            <ContextMenuItem
              disabled={!field.element.value}
              onSelect={() => {
                field.element.focus()
                field.element.select()
              }}
            >
              <RiTextBlock aria-hidden />
              Select all
              <Shortcut keys="A" />
            </ContextMenuItem>
          </>
        ) : (
          <>
            {link && (
              <>
                <ContextMenuItem
                  onSelect={() =>
                    window.open(link, "_blank", "noopener,noreferrer")
                  }
                >
                  <RiExternalLinkLine aria-hidden />
                  Open in new tab
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => copy(link)}>
                  <RiLinksLine aria-hidden />
                  Copy link
                </ContextMenuItem>
                <ContextMenuSeparator />
              </>
            )}
            {text && (
              <>
                <ContextMenuItem onSelect={() => copy(text)}>
                  <RiFileCopyLine aria-hidden />
                  Copy
                  <Shortcut keys="C" />
                </ContextMenuItem>
                <ContextMenuSeparator />
              </>
            )}
            <ContextMenuItem disabled={waiting} onSelect={onNew}>
              <RiAddCircleLine aria-hidden />
              New character
            </ContextMenuItem>
            <ContextMenuItem disabled={waiting} onSelect={onImport}>
              <RiFileUploadLine aria-hidden />
              Import file
            </ContextMenuItem>
            <ContextMenuItem disabled={waiting} onSelect={onImportFolder}>
              <RiFolderOpenLine aria-hidden />
              Import folder
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem disabled={waiting} onSelect={onRefresh}>
              <RiRefreshLine aria-hidden />
              Refresh projects
            </ContextMenuItem>
            <ContextMenuItem onSelect={toggleSidebar}>
              <RiSideBarLine aria-hidden />
              Toggle sidebar
              <Shortcut keys="B" />
            </ContextMenuItem>
            <ContextMenuItem render={<a href="/licenses/index.html" />}>
              <RiCopyrightLine aria-hidden />
              Licenses and credits
            </ContextMenuItem>
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  )
}
