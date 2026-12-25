import { parseEngine } from "@/lib/engine"

test("the engine page gives up its scripts, styles and body", () => {
  const page = parseEngine(`<!doctype html><html><head>
    <script type="module" crossorigin src="/assets/a-1.js"></script>
    <script type="module" src="/assets/start-2.js"></script>
    <link rel="icon" href="./x.png"><link rel="stylesheet" crossorigin href="/assets/start.css">
    </head><body><main id="app" data-entry="editor"></main>
    <template id="editor-preload"><link rel="modulepreload" href="/assets/z.js"></template>
    <script>alert(1)</script></body></html>`)
  expect(page.scripts).toEqual(["/assets/a-1.js", "/assets/start-2.js"])
  expect(page.styles).toEqual(["/assets/start.css"])
  expect(page.body).toContain('id="editor-preload"')
  expect(page.body).not.toContain("alert(1)")
})

test("large project saves reach the backend whole", async () => {
  const { default: config } = await import("../next.config")
  expect(config.experimental?.proxyClientMaxBodySize).toBe("257mb")
})
