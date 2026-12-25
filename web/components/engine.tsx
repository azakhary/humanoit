"use client"

import { memo, useEffect } from "react"

// The engine owns everything inside this element, so React renders it once.
export const Engine = memo(
  function Engine({ body, scripts }: { body: string; scripts: string[] }) {
    useEffect(() => {
      if (document.querySelector("script[data-engine]")) return
      for (const src of scripts) {
        const script = document.createElement("script")
        script.type = "module"
        script.src = src
        script.dataset.engine = ""
        document.head.append(script)
      }
    }, [scripts])
    return (
      <div
        style={{ display: "contents" }}
        suppressHydrationWarning
        dangerouslySetInnerHTML={{ __html: body }}
      />
    )
  },
  () => true
)
