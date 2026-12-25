export type Project = {
  name: string
  path: string
  thumb?: string | null
  updated?: number
  id?: string
  file?: string
  folderId?: string
  preset?: string
  engine?: string
  community?: string
  external?: File
  managed?: boolean
}
export type Folder = {
  name: string | null
  connected: boolean
  sessionOnly: boolean
  database?: boolean
}
export type Choice = Project | { fresh: true } | { external: File }
export type Workspace = {
  version: string
  catalog(source: "recent" | "templates"): Promise<Project[]>
  chooseFolder(): Promise<Project[] | null>
  pickFile(): Promise<File | null>
  open(choice: Choice): Promise<void>
  folder(): Folder
  choose(): Promise<boolean>
  authorize(): Promise<boolean>
  forget(): Promise<void>
  duplicate(row: Project): Promise<unknown>
  rename(row: Project, name: string): Promise<unknown>
  remove(row: Project): Promise<() => Promise<unknown>>
  subscribe(changed: () => void): () => void
}

// Built by Vite from src/platform/web/home.js and served beside the engine.
const source = "/home-data.js"

export async function openWorkspace(): Promise<Workspace> {
  const home = await import(/* turbopackIgnore: true */ source)
  return home.openHome()
}

export const projectKey = (row: Project) =>
  [
    row.id,
    row.folderId,
    row.file,
    row.community,
    row.engine,
    row.preset,
    row.path,
  ]
    .filter(Boolean)
    .join(":")
