import type { Metadata, Viewport } from "next"
import "./globals.css"

export const metadata: Metadata = {
  title: "Humanoit",
  description: "Create and edit 3D characters on your own computer.",
  icons: { icon: "/humanoit-favicon.png" },
}
export const viewport: Viewport = { themeColor: "#0e0916" }

export default function SiteLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className="dark antialiased" data-storage={process.env.HUMANOIT_STORAGE}>
      <body>{children}</body>
    </html>
  )
}
