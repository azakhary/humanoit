import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { StartScreen } from "@/components/start-screen"

// Older links such as /?preset=asian open the editor directly.
export default async function Page({ searchParams }: PageProps<"/">) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(await searchParams))
    for (const item of [value].flat()) if (item != null) query.append(key, item)
  if (query.size) redirect(`/editor?${query}`)
  const sidebar = (await cookies()).get("sidebar_state")?.value
  return <StartScreen sidebarOpen={sidebar !== "false"} />
}
