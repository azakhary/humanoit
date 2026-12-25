import path from "node:path"
import type { NextConfig } from "next"
import { engine } from "./lib/engine"

// The editor engine talks to Companion on these loopback ports only.
const companion =
  "http://127.0.0.1:5868 ws://127.0.0.1:5867 ws://127.0.0.1:15867 ws://127.0.0.1:25867"
const development =
  process.env.NODE_ENV === "development"
    ? " ws://localhost:* ws://127.0.0.1:*"
    : ""

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Next.js cuts forwarded requests at 10 MB. Projects can be 256 MB.
  experimental: { proxyClientMaxBodySize: "257mb", proxyTimeout: 300_000 },
  turbopack: { root: path.resolve(import.meta.dirname) },
  async headers() {
    return [
      {
        source: "/:path(|editor)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          {
            key: "Content-Security-Policy",
            value: `frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'; connect-src 'self' data: blob: ${companion}${development}`,
          },
        ],
      },
    ]
  },
  // Pages come from Next.js. Engine code, character files and the library
  // stay on the Humanoit server.
  async rewrites() {
    return {
      beforeFiles: [],
      afterFiles: [],
      fallback: [{ source: "/:path*", destination: `${engine}/:path*` }],
    }
  },
}

export default nextConfig
