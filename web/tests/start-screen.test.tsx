import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { StartScreen } from "@/components/start-screen"
import type { Project, Workspace } from "@/lib/workspace"

const agent = createAgent()

function setup(overrides: Partial<Workspace> = {}, projects: Project[] = []) {
  let changed = () => {}
  const workspace: Workspace = {
    version: "v1.2",
    catalog: vi.fn(async (source) =>
      source === "templates"
        ? [
            {
              name: "Petite",
              preset: "asian",
              engine: "epic",
              path: "Full character",
            },
          ]
        : projects
    ),
    chooseFolder: vi.fn(async () => null),
    pickFile: vi.fn(async () => null),
    open: vi.fn(async () => {}),
    folder: () => ({ name: null, connected: false, sessionOnly: false }),
    choose: vi.fn(async () => {
      changed()
      return true
    }),
    authorize: vi.fn(async () => true),
    forget: vi.fn(async () => {}),
    duplicate: vi.fn(async () => {}),
    rename: vi.fn(async () => {}),
    remove: vi.fn(async () => async () => {}),
    subscribe(next) {
      changed = next
      return () => {}
    },
    ...overrides,
  }
  const load = async () => workspace
  render(<StartScreen load={load} />)
  return workspace
}
const rows: Project[] = [
  {
    name: "Mara",
    id: "1",
    path: "Saved in this browser",
    updated: 1766600000000,
  },
  {
    name: "Ilya",
    file: "ilya.humanoit",
    folderId: "f",
    path: "Projects/ilya.humanoit",
  },
]
const button = (name: string) => screen.findByRole("button", { name })
const ready = async (name: string) => {
  const element = (await button(name)) as HTMLButtonElement
  await waitFor(() => expect(element.disabled).toBe(false))
  return element
}

test("a new character, a template and a project each open the editor", async () => {
  const workspace = setup({}, rows)
  const user = userEvent.setup()
  await user.click(await ready("New character"))
  expect(workspace.open).toHaveBeenLastCalledWith({ fresh: true })
  await user.click(await ready("Start from Petite"))
  expect(workspace.open).toHaveBeenLastCalledWith(
    expect.objectContaining({ preset: "asian" })
  )
  await user.click(await ready("Open Ilya"))
  expect(workspace.open).toHaveBeenLastCalledWith(rows[1])
})

test("search filters projects and explains an empty result", async () => {
  setup({}, rows)
  const user = userEvent.setup()
  await button("Open Mara")
  await user.type(
    screen.getByRole("searchbox", { name: "Search projects" }),
    "ily"
  )
  expect(screen.queryByRole("button", { name: "Open Mara" })).toBeNull()
  await user.type(screen.getByRole("searchbox"), "zzz")
  expect(screen.getByText("No matching projects")).toBeTruthy()
})

test("a cancelled file picker does nothing and a failure is explained", async () => {
  const pickFile = vi
    .fn()
    .mockResolvedValueOnce(null)
    .mockRejectedValueOnce(new Error("This file is damaged."))
  const workspace = setup({ pickFile })
  const user = userEvent.setup()
  await user.click(await ready("Import file"))
  expect(workspace.open).not.toHaveBeenCalled()
  await user.click(await ready("Import file"))
  expect((await screen.findByRole("alert")).textContent).toBe(
    "This file is damaged."
  )
})

test("choosing a folder lists its projects again", async () => {
  const workspace = setup()
  const user = userEvent.setup()
  await user.click(await ready("Project storage: This browser"))
  await user.click(
    await screen.findByRole("menuitem", { name: "Choose folder…" })
  )
  await waitFor(() =>
    expect(
      vi.mocked(workspace.catalog).mock.calls.filter(([s]) => s === "recent")
    ).toHaveLength(2)
  )
})

const stored: Project = {
  name: "Nara",
  file: "nara.humanoit",
  folderId: "database",
  path: "This computer",
  managed: true,
}
const item = (name: string) => screen.findByRole("menuitem", { name })

test("a right click offers the same actions as the More button", async () => {
  const workspace = setup({}, [stored])
  const user = userEvent.setup()
  const row = await ready("Open Nara")
  await user.pointer({ keys: "[MouseRight]", target: row })
  const menu = await screen.findByRole("menu", { name: "Actions for Nara" })
  const names = within(menu)
    .getAllByRole("menuitem")
    .map((e) => e.textContent)
  expect(names).toEqual(["Open", "Rename…", "Duplicate", "Delete"])
  await user.click(within(menu).getByRole("menuitem", { name: "Duplicate" }))
  await waitFor(() => expect(workspace.duplicate).toHaveBeenCalledWith(stored))
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull())
  await user.click(await ready("More actions for Nara"))
  expect(
    (await screen.findAllByRole("menuitem")).map((e) => e.textContent)
  ).toEqual(names)
})

test("a browser save only offers Open", async () => {
  setup({}, [rows[0]])
  const user = userEvent.setup()
  await user.click(await ready("More actions for Mara"))
  expect(
    (await screen.findAllByRole("menuitem")).map((e) => e.textContent)
  ).toEqual(["Open"])
})

test("renaming keeps the dialog open when it fails", async () => {
  const rename = vi
    .fn()
    .mockRejectedValueOnce(new Error("That name is taken."))
    .mockResolvedValueOnce({})
  setup({ rename }, [stored])
  const user = userEvent.setup()
  await user.click(await ready("More actions for Nara"))
  await user.click(await item("Rename…"))
  const field = await screen.findByRole("textbox", { name: "Name" })
  await user.clear(field)
  await user.type(field, "Nova{Enter}")
  expect(rename).toHaveBeenLastCalledWith(stored, "Nova")
  expect(await screen.findByText("That name is taken.")).toBeTruthy()
  await user.click(await button("Rename"))
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
})

test("a deleted project can be brought back", async () => {
  const undo = vi.fn(async () => {})
  setup({ remove: vi.fn(async () => undo) }, [stored])
  const user = userEvent.setup()
  await user.click(await ready("More actions for Nara"))
  await user.click(await item("Delete"))
  expect((await screen.findByText("Deleted Nara.")).textContent).toBeTruthy()
  await user.click(await ready("Undo"))
  await waitFor(() => expect(undo).toHaveBeenCalled())
  await waitFor(() => expect(screen.queryByText("Deleted Nara.")).toBeNull())
})

test("the sidebar switches views and lists recent projects", async () => {
  const workspace = setup({}, rows)
  const user = userEvent.setup()
  await user.click(await ready("Continue Mara"))
  expect(workspace.open).toHaveBeenLastCalledWith(rows[0])
  await user.click(await button("Templates"))
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
    "Templates"
  )
  expect(screen.queryByRole("button", { name: "Open Mara" })).toBeNull()
  await user.click(await button("Projects"))
  expect(screen.queryByRole("button", { name: "Start from Petite" })).toBeNull()
})

test("an unavailable workspace shows a message", async () => {
  render(<StartScreen load={async () => Promise.reject(new Error("x"))} />)
  const alert = await screen.findByRole("alert")
  expect(within(alert).getByText(/Could not load your projects/)).toBeTruthy()
})

test("an agent finds every control by name and can open a project", async () => {
  const workspace = setup({}, rows)
  await ready("Open Mara")
  const entries = agent
    .snapshot()
    .filter(
      (e) => !e.offPage && e.component !== "more" && e.component !== "closed"
    )
  for (const entry of entries)
    expect(entry.label, `${entry.component} has no name`).toBeTruthy()
  const labels = entries.map((entry) => entry.label)
  for (const label of [
    "New character",
    "Import file",
    "Import folder",
    "Start from Petite",
    "Open Mara",
    "Search projects",
  ])
    expect(labels).toContain(label)
  const result = await agent.act({
    steps: [{ ref: "Open Mara", action: "press" }],
  })
  expect(result.ok, result.error?.message).toBe(true)
  await waitFor(() => expect(workspace.open).toHaveBeenCalledWith(rows[0]))
})

const menu = (name: string) => screen.findByRole("menu", { name })
const choices = (element: HTMLElement) =>
  within(element)
    .getAllByRole("menuitem")
    .map((item) => item.textContent)

test("a right click on the page opens our menu, and a project keeps its own", async () => {
  const workspace = setup({}, rows)
  const user = userEvent.setup()
  await ready("Open Mara")
  await user.pointer({
    keys: "[MouseRight]",
    target: screen.getByRole("heading", { name: "Start from a template" }),
  })
  const page = await menu("Start page")
  expect(choices(page)).toEqual([
    "New character",
    "Import file",
    "Import folder",
    "Refresh projects",
    "Toggle sidebarCtrlB",
    "Licenses and credits",
  ])
  expect(
    [...page.querySelectorAll("[data-slot=kbd]")].map((key) => key.textContent)
  ).toEqual(["Ctrl", "B"])
  await user.click(
    within(page).getByRole("menuitem", { name: "New character" })
  )
  expect(workspace.open).toHaveBeenLastCalledWith({ fresh: true })

  await user.pointer({
    keys: "[MouseRight]",
    target: await ready("Open Mara"),
  })
  await menu("Actions for Mara")
  await waitFor(() =>
    expect(screen.queryByRole("menu", { name: "Start page" })).toBeNull()
  )
})

test("a right click in a text field offers the editing actions", async () => {
  setup({}, rows)
  const user = userEvent.setup()
  const search = (await screen.findByRole("searchbox", {
    name: "Search projects",
  })) as HTMLInputElement
  await waitFor(() => expect(search.disabled).toBe(false))
  await user.type(search, "Mara")
  search.setSelectionRange(0, 2)
  fireEvent.contextMenu(search)
  const page = await menu("Start page")
  expect(choices(page)).toEqual([
    "CutCtrlX",
    "CopyCtrlC",
    "PasteCtrlV",
    "Select allCtrlA",
  ])
  await user.click(within(page).getByRole("menuitem", { name: /^Copy/ }))
  expect(await navigator.clipboard.readText()).toBe("Ma")
})
