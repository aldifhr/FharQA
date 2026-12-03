import type { ReactNode } from "react"

import { cn } from "../lib/utils"
import { Streamdown, defaultComponents } from "streamdown"

import { Reasoning, ReasoningContent, ReasoningTrigger } from "./ui/reasoning"
import { StackTrace } from "./ui/stack-trace"
import {
  Terminal,
  TerminalActions,
  TerminalContent,
  TerminalCopyButton,
  TerminalHeader,
  TerminalTitle,
} from "./ui/terminal"

const TERMINAL_LANGS = new Set([
  "terminal",
  "console",
  "shell",
  "shell-session",
  "sh-session",
])
const REASONING_LANGS = new Set(["reasoning", "thinking"])
const STACK_LANGS = new Set(["stack", "stacktrace", "stack-trace"])

type MarkdownCodeProps = {
  children?: ReactNode
  className?: string
  node?: unknown
  "data-block"?: string
}

function MarkdownCode({
  children,
  className,
  node: _node,
  ...props
}: MarkdownCodeProps) {
  const language =
    /language-([\w-]+)/.exec(className ?? "")?.[1]?.toLowerCase() ?? ""
  const code = String(children ?? "").replace(/\n$/, "")
  const isBlock = "data-block" in props

  if (isBlock && REASONING_LANGS.has(language)) {
    return (
      <Reasoning>
        <ReasoningTrigger />
        <ReasoningContent>{code}</ReasoningContent>
      </Reasoning>
    )
  }

  if (isBlock && TERMINAL_LANGS.has(language)) {
    const [first = "", ...rest] = code.split("\n")
    const command = first.replace(/^\$\s*/, "").trim()
    const output = rest.join("\n").replace(/^\n+/, "")

    return (
      <Terminal output={output} defaultOpen>
        <div className="flex max-w-full min-w-0 items-center gap-1">
          <TerminalHeader>
            <TerminalTitle>Ran {command}</TerminalTitle>
          </TerminalHeader>
          <TerminalActions>
            <TerminalCopyButton />
          </TerminalActions>
        </div>
        <TerminalContent />
      </Terminal>
    )
  }

  if (isBlock && STACK_LANGS.has(language)) {
    return <StackTrace trace={code} />
  }

  const DefaultCode = defaultComponents.code
  return (
    <DefaultCode
      className={className}
      data-block={isBlock ? "" : undefined}
    >
      {children}
    </DefaultCode>
  )
}

export function MessageBody({
  text,
  className,
}: {
  text: string
  className?: string
}) {
  return (
    <div
      className={cn(
        "rounded-xl border border-line bg-soft px-3 py-[9px] text-[13px] leading-[1.55] break-words text-ink [&_[data-slot=code-block-content]]:max-h-[260px]",
        className,
      )}
    >
      <Streamdown components={{ code: MarkdownCode }} mode="static">
        {text}
      </Streamdown>
    </div>
  )
}
