"use client"

import { useState, type FormEvent } from "react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import type { Project } from "@/lib/workspace"

export function RenameDialog({
  project,
  rename,
  onClose,
}: {
  project?: Project
  rename: (project: Project, name: string) => Promise<void>
  onClose: () => void
}) {
  const [name, setName] = useState(project?.name ?? "")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const value = name.trim()

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!project || !value || busy) return
    if (value === project.name) return onClose()
    setBusy(true)
    setError("")
    try {
      await rename(project, value)
      onClose()
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not rename the project."
      )
      setBusy(false)
    }
  }

  return (
    <Dialog open={!!project} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Rename project</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <Field data-invalid={error ? true : undefined}>
            <FieldLabel htmlFor="project-name">Name</FieldLabel>
            <Input
              id="project-name"
              value={name}
              maxLength={80}
              autoComplete="off"
              aria-invalid={!!error}
              onChange={(event) => setName(event.target.value)}
            />
            <FieldError>{error}</FieldError>
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!value || busy}>
              Rename
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
