"use client"

import {
  AlertTriangleIcon,
  CheckIcon,
  CopyIcon,
} from "lucide-react"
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
  type MouseEvent,
  type KeyboardEvent,
} from "react"

import { Button } from "@/components/ui/button"
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace"

const STACK_FRAME_WITH_PARENS_REGEX = /^at\s+(.+?)\s+\((.+):(\d+):(\d+)\)$/
const STACK_FRAME_WITHOUT_FN_REGEX = /^at\s+(.+):(\d+):(\d+)$/
const ERROR_TYPE_REGEX = /^(\w+Error|Error):\s*(.*)$/
const AT_PREFIX_REGEX = /^at\s+/

type StackFrame = {
  raw: string
  functionName: string | null
  filePath: string | null
  lineNumber: number | null
  columnNumber: number | null
  isInternal: boolean
}

type ParsedStackTrace = {
  errorType: string | null
  errorMessage: string
  frames: StackFrame[]
  raw: string
}

type StackTraceContextValue = {
  trace: ParsedStackTrace
  raw: string
  isOpen: boolean
  setIsOpen: (open: boolean) => void
  onFilePathClick?: (filePath: string, line?: number, column?: number) => void
}

const StackTraceContext = createContext<StackTraceContextValue | null>(null)

function useStackTrace() {
  const context = useContext(StackTraceContext)
  if (!context) {
    throw new Error("StackTrace components must be used within StackTrace")
  }
  return context
}

function isInternalPath(filePath: string | null | undefined) {
  return (
    (filePath?.includes("node_modules") ?? false) ||
    (filePath?.startsWith("node:") ?? false) ||
    (filePath?.includes("internal/") ?? false)
  )
}

function parseStackFrame(line: string): StackFrame {
  const trimmed = line.trim()

  const withParensMatch = trimmed.match(STACK_FRAME_WITH_PARENS_REGEX)
  if (withParensMatch) {
    const [, functionName, filePath, lineNum, colNum] = withParensMatch
    return {
      columnNumber: colNum ? Number.parseInt(colNum, 10) : null,
      filePath: filePath ?? null,
      functionName: functionName ?? null,
      isInternal: isInternalPath(filePath),
      lineNumber: lineNum ? Number.parseInt(lineNum, 10) : null,
      raw: trimmed,
    }
  }

  const withoutFnMatch = trimmed.match(STACK_FRAME_WITHOUT_FN_REGEX)
  if (withoutFnMatch) {
    const [, filePath, lineNum, colNum] = withoutFnMatch
    return {
      columnNumber: colNum ? Number.parseInt(colNum, 10) : null,
      filePath: filePath ?? null,
      functionName: null,
      isInternal: isInternalPath(filePath),
      lineNumber: lineNum ? Number.parseInt(lineNum, 10) : null,
      raw: trimmed,
    }
  }

  return {
    columnNumber: null,
    filePath: null,
    functionName: null,
    isInternal:
      trimmed.includes("node_modules") || trimmed.includes("node:"),
    lineNumber: null,
    raw: trimmed,
  }
}

function parseStackTrace(trace: string): ParsedStackTrace {
  const lines = trace.split("\n").filter((line) => line.trim())

  if (lines.length === 0) {
    return {
      errorMessage: trace,
      errorType: null,
      frames: [],
      raw: trace,
    }
  }

  const firstLine = lines[0].trim()
  let errorType: string | null = null
  let errorMessage = firstLine

  const errorMatch = firstLine.match(ERROR_TYPE_REGEX)
  if (errorMatch) {
    const [, type, message] = errorMatch
    errorType = type
    errorMessage = message || ""
  }

  const frames = lines
    .slice(1)
    .filter((line) => line.trim().startsWith("at "))
    .map(parseStackFrame)

  return {
    errorMessage,
    errorType,
    frames,
    raw: trace,
  }
}

export type StackTraceProps = ComponentProps<"div"> & {
  trace: string
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  onFilePathClick?: (filePath: string, line?: number, column?: number) => void
}

export function StackTrace({
  trace,
  className,
  open,
  defaultOpen = false,
  onOpenChange,
  onFilePathClick,
  children,
  ...props
}: StackTraceProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen)
  const isControlled = open !== undefined
  const isOpen = isControlled ? open : uncontrolledOpen

  const setIsOpen = useCallback(
    (next: boolean) => {
      if (!isControlled) {
        setUncontrolledOpen(next)
      }
      onOpenChange?.(next)
    },
    [isControlled, onOpenChange],
  )

  const parsedTrace = useMemo(() => parseStackTrace(trace), [trace])

  const contextValue = useMemo(
    () => ({
      isOpen,
      onFilePathClick,
      raw: trace,
      setIsOpen,
      trace: parsedTrace,
    }),
    [parsedTrace, trace, isOpen, setIsOpen, onFilePathClick],
  )

  return (
    <StackTraceContext.Provider value={contextValue}>
      <Trace className={className} {...props}>
        <TraceCollapsible open={isOpen} onOpenChange={setIsOpen}>
          {children ?? (
            <>
              <div className="flex max-w-full min-w-0 items-center gap-1">
                <StackTraceHeader>
                  <StackTraceError />
                </StackTraceHeader>
                <StackTraceActions>
                  <StackTraceCopyButton />
                </StackTraceActions>
                <StackTraceExpandButton />
              </div>
              <StackTraceContent>
                <StackTraceFrames />
              </StackTraceContent>
            </>
          )}
        </TraceCollapsible>
      </Trace>
    </StackTraceContext.Provider>
  )
}

export type StackTraceHeaderProps = ComponentProps<
  typeof TraceCollapsibleTrigger
>

export function StackTraceHeader({
  className,
  children,
  ...props
}: StackTraceHeaderProps) {
  return (
    <TraceCollapsibleTrigger className={className} {...props}>
      <TraceLine status="error">
        <TraceIcon>
          <AlertTriangleIcon />
        </TraceIcon>
        {children}
      </TraceLine>
    </TraceCollapsibleTrigger>
  )
}

export type StackTraceErrorProps = HTMLAttributes<HTMLSpanElement>

export function StackTraceError({
  className,
  children,
  ...props
}: StackTraceErrorProps) {
  return (
    <TraceTitle className={className} {...props}>
      {children ?? (
        <>
          <span>Failed: </span>
          <StackTraceErrorType />
          <span> </span>
          <StackTraceErrorMessage />
        </>
      )}
    </TraceTitle>
  )
}

export type StackTraceErrorTypeProps = HTMLAttributes<HTMLSpanElement>

export function StackTraceErrorType({
  className,
  children,
  ...props
}: StackTraceErrorTypeProps) {
  const { trace } = useStackTrace()

  return (
    <span
      className={className ?? "shrink-0 font-semibold text-destructive"}
      {...props}
    >
      {children ?? trace.errorType}
    </span>
  )
}

export type StackTraceErrorMessageProps = HTMLAttributes<HTMLSpanElement>

export function StackTraceErrorMessage({
  className,
  children,
  ...props
}: StackTraceErrorMessageProps) {
  const { trace } = useStackTrace()

  return (
    <span className={className ?? "truncate"} {...props}>
      {children ?? trace.errorMessage}
    </span>
  )
}

export type StackTraceActionsProps = HTMLAttributes<HTMLDivElement>

function stopActionsClick(event: MouseEvent) {
  event.stopPropagation()
}

function stopActionsKey(event: KeyboardEvent) {
  if (event.key === "Enter" || event.key === " ") {
    event.stopPropagation()
  }
}

export function StackTraceActions({
  className,
  children,
  ...props
}: StackTraceActionsProps) {
  return (
    <div
      className={className ?? "flex shrink-0 items-center gap-0.5"}
      onClick={stopActionsClick}
      onKeyDown={stopActionsKey}
      role="group"
      {...props}
    >
      {children}
    </div>
  )
}

export type StackTraceCopyButtonProps = ComponentProps<typeof Button> & {
  onCopy?: () => void
  onError?: (error: Error) => void
  timeout?: number
}

export function StackTraceCopyButton({
  onCopy,
  onError,
  timeout = 2000,
  className,
  children,
  ...props
}: StackTraceCopyButtonProps) {
  const [copied, setCopied] = useState(false)
  const timeoutRef = useRef<number>(0)
  const { raw } = useStackTrace()

  const copyToClipboard = useCallback(async () => {
    if (typeof window === "undefined" || !navigator?.clipboard?.writeText) {
      onError?.(new Error("Clipboard API not available"))
      return
    }

    try {
      await navigator.clipboard.writeText(raw)
      setCopied(true)
      onCopy?.()
      timeoutRef.current = window.setTimeout(() => setCopied(false), timeout)
    } catch (error) {
      onError?.(error as Error)
    }
  }, [raw, onCopy, onError, timeout])

  useEffect(() => () => window.clearTimeout(timeoutRef.current), [])

  const Icon = copied ? CheckIcon : CopyIcon

  return (
    <Button
      aria-label={copied ? "Copied" : "Copy"}
      className={className}
      onClick={copyToClipboard}
      size="icon-xs"
      variant="ghost"
      {...props}
    >
      {children ?? <Icon />}
    </Button>
  )
}

export type StackTraceExpandButtonProps = HTMLAttributes<HTMLDivElement>

export function StackTraceExpandButton(_props: StackTraceExpandButtonProps) {
  return null
}

export type StackTraceContentProps = ComponentProps<
  typeof TraceCollapsibleContent
> & {
  maxHeight?: number
}

export function StackTraceContent({
  className,
  maxHeight = 400,
  children,
  ...props
}: StackTraceContentProps) {
  return (
    <TraceCollapsibleContent className={className} {...props}>
      <div className="overflow-auto" style={{ maxHeight }}>
        {children}
      </div>
    </TraceCollapsibleContent>
  )
}

export type StackTraceFramesProps = ComponentProps<"div"> & {
  showInternalFrames?: boolean
}

function FilePathButton({
  frame,
  onFilePathClick,
}: {
  frame: StackFrame
  onFilePathClick?: (filePath: string, line?: number, column?: number) => void
}) {
  const handleClick = useCallback(() => {
    if (frame.filePath) {
      onFilePathClick?.(
        frame.filePath,
        frame.lineNumber ?? undefined,
        frame.columnNumber ?? undefined,
      )
    }
  }, [frame, onFilePathClick])

  return (
    <button
      className={
        onFilePathClick
          ? "cursor-pointer underline decoration-dotted hover:text-primary"
          : "underline decoration-dotted"
      }
      disabled={!onFilePathClick}
      onClick={handleClick}
      type="button"
    >
      {frame.filePath}
      {frame.lineNumber !== null && `:${frame.lineNumber}`}
      {frame.columnNumber !== null && `:${frame.columnNumber}`}
    </button>
  )
}

export function StackTraceFrames({
  className,
  showInternalFrames = true,
  ...props
}: StackTraceFramesProps) {
  const { trace, onFilePathClick } = useStackTrace()

  const framesToShow = showInternalFrames
    ? trace.frames
    : trace.frames.filter((frame) => !frame.isInternal)

  return (
    <div
      className={
        className ??
        "flex flex-col gap-1.5 rounded-md bg-muted p-3 font-mono text-xs"
      }
      {...props}
    >
      <p className="text-destructive">
        {trace.errorType ? `${trace.errorType}: ` : ""}
        {trace.errorMessage}
      </p>
      <ol className="flex flex-col gap-0.5">
        {framesToShow.map((frame) => (
          <li
            className={
              frame.isInternal
                ? "text-muted-foreground/50"
                : "text-foreground/90"
            }
            key={frame.raw}
          >
            <span className="text-muted-foreground">at </span>
            {frame.functionName && (
              <span className={frame.isInternal ? "" : "text-foreground"}>
                {frame.functionName}{" "}
              </span>
            )}
            {frame.filePath && (
              <>
                <span className="text-muted-foreground">(</span>
                <FilePathButton
                  frame={frame}
                  onFilePathClick={onFilePathClick}
                />
                <span className="text-muted-foreground">)</span>
              </>
            )}
            {!(frame.filePath || frame.functionName) && (
              <span>{frame.raw.replace(AT_PREFIX_REGEX, "")}</span>
            )}
          </li>
        ))}
        {framesToShow.length === 0 && (
          <li className="text-xs text-muted-foreground">No stack frames</li>
        )}
      </ol>
    </div>
  )
}
