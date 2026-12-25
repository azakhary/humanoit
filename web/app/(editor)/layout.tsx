import type { Metadata, Viewport } from "next"

export const metadata: Metadata = {
  title: "Humanoit Editor",
  icons: { icon: "/humanoit-favicon.png" },
}
export const viewport: Viewport = {
  themeColor: "#0e0916",
  colorScheme: "dark",
  viewportFit: "cover",
}

export default function EditorLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning data-storage={process.env.HUMANOIT_STORAGE}>
      <body suppressHydrationWarning>{children}</body>
    </html>
  )
}
