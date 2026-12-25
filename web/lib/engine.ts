export const engine = process.env.HUMANOIT_ENGINE ?? "http://127.0.0.1:5850"

export type EnginePage = { scripts: string[]; styles: string[]; body: string }

const urls = (html: string, tag: RegExp) =>
  [...html.matchAll(tag)].map((match) => match[1])

// Vite writes hashed file names into editor.html on every build.
export function parseEngine(html: string): EnginePage {
  const [head, rest = ""] = html.split(/<body[^>]*>/)
  return {
    scripts: urls(html, /<script[^>]*\ssrc="([^"]+)"/g),
    styles: urls(head, /<link rel="stylesheet"[^>]*\shref="([^"]+)"/g),
    body: rest
      .split("</body>")[0]
      .replace(/<script[\s\S]*?<\/script>/g, "")
      .trim(),
  }
}

export async function readEngine(): Promise<EnginePage | null> {
  try {
    const response = await fetch(`${engine}/editor.html`, { cache: "no-store" })
    if (!response.ok) return null
    const page = parseEngine(await response.text())
    return page.scripts.length ? page : null
  } catch {
    return null
  }
}
