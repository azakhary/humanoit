import { connection } from "next/server"
import { Engine } from "@/components/engine"
import { readEngine } from "@/lib/engine"

export default async function EditorPage() {
  await connection()
  const engine = await readEngine()
  if (!engine)
    return (
      <main
        style={{
          margin: "18vh auto",
          maxWidth: 440,
          padding: 24,
          background: "#171022",
          color: "#ffe4f6",
          font: "14px/1.6 system-ui, sans-serif",
        }}
      >
        <title>Editor unavailable · Humanoit</title>
        <style>{"body{background:#0e0916}"}</style>
        <h1 style={{ margin: "0 0 8px", fontSize: 18 }}>
          The editor engine isn’t running
        </h1>
        <p style={{ margin: 0 }}>
          Run <code>npm start</code> in the Humanoit folder, then{" "}
          <a href="/editor" style={{ color: "#c694ff" }}>
            try again
          </a>
          . Your projects are safe.
        </p>
      </main>
    )
  return (
    <>
      {engine.styles.map((href) => (
        <link key={href} rel="stylesheet" href={href} precedence="engine" />
      ))}
      {engine.scripts.map((href) => (
        <link key={href} rel="modulepreload" href={href} />
      ))}
      <Engine body={engine.body} scripts={engine.scripts} />
    </>
  )
}
