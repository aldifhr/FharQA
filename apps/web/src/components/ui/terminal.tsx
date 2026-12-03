"use client"

import { CheckIcon, CopyIcon, TerminalIcon, Trash2Icon } from "lucide-react"
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type HTMLAttributes,
} from "react"

import { Button } from "@/components/ui/button"
import { CodeBlock, CodeBlockContent } from "@/components/ui/code-block"
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace"

type TerminalContextType = {
  output: string
  isStreaming: boolean
  autoScroll: boolean
  onClear?: () => void
}

const TerminalContext = createContext<TerminalContextType>({
  autoScroll: true,
  isStreaming: false,
  output: "",
})

export type TerminalProps = HTMLAttributes<HTMLDivElement> & {
  output: string
  isStreaming?: boolean
  autoScroll?: boolean
  onClear?: () => void
  defaultOpen?: boolean
}

export function Terminal({
  output,
  isStreaming = false,
  autoScroll = true,
  onClear,
  defaultOpen,
  className,
  children,
  ...props
}: TerminalProps) {
  const [open, setOpen] = useState(defaultOpen ?? isStreaming)
  const autoOpened = useRef(false)

  useEffect(() => {
    if (isStreaming && output && !autoOpened.current) {
      autoOpened.current = true
      setOpen(true)
    }
  }, [isStreaming, output])

  const contextValue = useMemo(
    () => ({ autoScroll, isStreaming, onClear, output }),
    [autoScroll, isStreaming, onClear, output],
  )

  return (
    <TerminalContext.Provider value={contextValue}>
      <Trace className={className} {...props}>
        <TraceCollapsible open={open} onOpenChange={setOpen}>
          {children ?? (
            <>
              <div className="flex max-w-full min-w-0 items-center gap-1">
                <TerminalHeader>
                  <TerminalTitle />
                </TerminalHeader>
                <TerminalActions>
                  <TerminalStatus />
                  <TerminalCopyButton />
                  <TerminalClearButton />
                </TerminalActions>
              </div>
              <TerminalContent />
            </>
          )}
        </TraceCollapsible>
      </Trace>
    </TerminalContext.Provider>
  )
}

export type TerminalHeaderProps = ComponentProps<typeof TraceCollapsibleTrigger>

export function TerminalHeader({
  className,
  children,
  ...props
}: TerminalHeaderProps) {
  const { isStreaming } = useContext(TerminalContext)

  return (
    <TraceCollapsibleTrigger className={className} {...props}>
      <TraceLine status={isStreaming ? "running" : undefined}>
        {children}
      </TraceLine>
    </TraceCollapsibleTrigger>
  )
}

export type TerminalTitleProps = HTMLAttributes<HTMLSpanElement>

export function TerminalTitle({
  className,
  children,
  ...props
}: TerminalTitleProps) {
  return (
    <>
      <TraceIcon>
        <TerminalIcon />
      </TraceIcon>
      <TraceTitle className={className} {...props}>
        {children ?? "Terminal"}
      </TraceTitle>
    </>
  )
}

export type TerminalStatusProps = HTMLAttributes<HTMLSpanElement>

export function TerminalStatus({
  className,
  children,
  ...props
}: TerminalStatusProps) {
  const { isStreaming } = useContext(TerminalContext)

  if (!isStreaming) {
    return null
  }

  return (
    <span
      className={
        className ?? "text-xs whitespace-nowrap text-muted-foreground"
      }
      {...props}
    >
      {children ?? "Running"}
    </span>
  )
}

export type TerminalActionsProps = HTMLAttributes<HTMLDivElement>

export function TerminalActions({
  className,
  children,
  ...props
}: TerminalActionsProps) {
  return (
    <div
      className={className ?? "flex shrink-0 items-center gap-0.5"}
      {...props}
    >
      {children}
    </div>
  )
}

export type TerminalCopyButtonProps = ComponentProps<typeof Button> & {
  onCopy?: () => void
  onError?: (error: Error) => void
  timeout?: number
}

export function TerminalCopyButton({
  onCopy,
  onError,
  timeout = 2000,
  children,
  className,
  ...props
}: TerminalCopyButtonProps) {
  const { output } = useContext(TerminalContext)
  const [copied, setCopied] = useState(false)
  const timeoutRef = useRef<number>(0)

  useEffect(() => () => window.clearTimeout(timeoutRef.current), [])

  const copy = useCallback(async () => {
    if (!navigator?.clipboard?.writeText) {
      onError?.(new Error("Clipboard API not available"))
      return
    }

    try {
      await navigator.clipboard.writeText(output)
      setCopied(true)
      onCopy?.()
      timeoutRef.current = window.setTimeout(() => setCopied(false), timeout)
    } catch (error) {
      onError?.(error as Error)
    }
  }, [output, onCopy, onError, timeout])

  const Icon = copied ? CheckIcon : CopyIcon

  return (
    <Button
      aria-label={copied ? "Copied" : "Copy"}
      className={className}
      onClick={copy}
      size="icon-xs"
      variant="ghost"
      {...props}
    >
      {children ?? <Icon />}
    </Button>
  )
}

export type TerminalClearButtonProps = ComponentProps<typeof Button>

export function TerminalClearButton({
  children,
  className,
  ...props
}: TerminalClearButtonProps) {
  const { onClear } = useContext(TerminalContext)

  if (!onClear) {
    return null
  }

  return (
    <Button
      aria-label="Clear"
      className={className}
      onClick={onClear}
      size="icon-xs"
      variant="ghost"
      {...props}
    >
      {children ?? <Trash2Icon />}
    </Button>
  )
}

export type TerminalContentProps = HTMLAttributes<HTMLDivElement>

export function TerminalContent({
  className,
  children,
  ...props
}: TerminalContentProps) {
  const { output, autoScroll } = useContext(TerminalContext)
  const contentRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!autoScroll) {
      return
    }

    const pre = contentRef.current?.querySelector<HTMLElement>(
      "[data-slot=code-block-content]",
    )
    if (pre) {
      pre.scrollTop = pre.scrollHeight
    }
  }, [output, autoScroll])

  return (
    <TraceCollapsibleContent>
      <div ref={contentRef} className={className} {...props}>
        {children ?? (
          <CodeBlock size="sm">
            <CodeBlockContent wrap className="max-h-64">
              {output}
            </CodeBlockContent>
          </CodeBlock>
        )}
      </div>
    </TraceCollapsibleContent>
  )
}
