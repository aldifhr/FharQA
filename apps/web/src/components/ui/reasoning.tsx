"use client"

import { CircleCheckIcon, LoaderCircleIcon } from "lucide-react"
import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react"

import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace"

const Streamdown = lazy(() =>
  import("streamdown").then((module) => ({ default: module.Streamdown })),
)

type ReasoningContextValue = {
  isStreaming: boolean
  isOpen: boolean
  setIsOpen: (open: boolean) => void
  duration: number | undefined
}

const ReasoningContext = createContext<ReasoningContextValue | null>(null)

export function useReasoning() {
  const context = useContext(ReasoningContext)
  if (!context) {
    throw new Error("Reasoning components must be used within Reasoning")
  }
  return context
}

export type ReasoningProps = ComponentProps<"div"> & {
  isStreaming?: boolean
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  duration?: number
}

const AUTO_CLOSE_DELAY = 1000
const MS_IN_S = 1000

export function Reasoning({
  className,
  isStreaming = false,
  open,
  defaultOpen,
  onOpenChange,
  duration: durationProp,
  children,
  ...props
}: ReasoningProps) {
  const isExplicitlyClosed = defaultOpen === false
  const isControlled = open !== undefined

  const [uncontrolledOpen, setUncontrolledOpen] = useState(
    defaultOpen ?? isStreaming,
  )
  const isOpen = isControlled ? open : uncontrolledOpen

  const [uncontrolledDuration, setUncontrolledDuration] = useState<
    number | undefined
  >()
  const duration = durationProp ?? uncontrolledDuration

  const userToggledRef = useRef(false)
  const hasEverStreamedRef = useRef(isStreaming)
  const [hasAutoClosed, setHasAutoClosed] = useState(false)
  const startTimeRef = useRef<number | null>(null)

  const setIsOpen = useCallback(
    (next: boolean) => {
      if (!isControlled) {
        setUncontrolledOpen(next)
      }
      onOpenChange?.(next)
    },
    [isControlled, onOpenChange],
  )

  useEffect(() => {
    if (isStreaming) {
      hasEverStreamedRef.current = true
      if (startTimeRef.current === null) {
        startTimeRef.current = Date.now()
      }
    } else if (startTimeRef.current !== null) {
      setUncontrolledDuration(
        Math.ceil((Date.now() - startTimeRef.current) / MS_IN_S),
      )
      startTimeRef.current = null
    }
  }, [isStreaming])

  useEffect(() => {
    if (
      isStreaming &&
      !isOpen &&
      !isExplicitlyClosed &&
      !userToggledRef.current
    ) {
      setIsOpen(true)
    }
  }, [isStreaming, isOpen, isExplicitlyClosed, setIsOpen])

  useEffect(() => {
    if (
      hasEverStreamedRef.current &&
      !isStreaming &&
      isOpen &&
      !hasAutoClosed &&
      !userToggledRef.current
    ) {
      const timer = setTimeout(() => {
        setIsOpen(false)
        setHasAutoClosed(true)
      }, AUTO_CLOSE_DELAY)

      return () => clearTimeout(timer)
    }
  }, [isStreaming, isOpen, setIsOpen, hasAutoClosed])

  const handleOpenChange = useCallback(
    (next: boolean) => {
      userToggledRef.current = true
      setIsOpen(next)
    },
    [setIsOpen],
  )

  const contextValue = useMemo(
    () => ({ duration, isOpen, isStreaming, setIsOpen }),
    [duration, isOpen, isStreaming, setIsOpen],
  )

  return (
    <ReasoningContext.Provider value={contextValue}>
      <Trace className={className} {...props}>
        <TraceCollapsible open={isOpen} onOpenChange={handleOpenChange}>
          {children}
        </TraceCollapsible>
      </Trace>
    </ReasoningContext.Provider>
  )
}

export type ReasoningTriggerProps = ComponentProps<
  typeof TraceCollapsibleTrigger
> & {
  getThinkingMessage?: (isStreaming: boolean, duration?: number) => ReactNode
}

function defaultGetThinkingMessage(
  isStreaming: boolean,
  duration?: number,
) {
  if (isStreaming) {
    return "Thinking"
  }
  if (duration === undefined) {
    return "Thought"
  }
  return `Thought for ${duration}s`
}

export function ReasoningTrigger({
  className,
  children,
  getThinkingMessage = defaultGetThinkingMessage,
  ...props
}: ReasoningTriggerProps) {
  const { isStreaming, duration } = useReasoning()

  return (
    <TraceCollapsibleTrigger className={className} {...props}>
      <TraceLine status={isStreaming ? "running" : undefined}>
        <TraceIcon>
          {isStreaming ? (
            <LoaderCircleIcon className="animate-spin" />
          ) : (
            <CircleCheckIcon />
          )}
        </TraceIcon>
        {children ?? (
          <TraceTitle>
            {getThinkingMessage(isStreaming, duration)}
          </TraceTitle>
        )}
      </TraceLine>
    </TraceCollapsibleTrigger>
  )
}

export type ReasoningContentProps = ComponentProps<
  typeof TraceCollapsibleContent
> & {
  children: string
}

export function ReasoningContent({
  className,
  children,
  ...props
}: ReasoningContentProps) {
  return (
    <TraceCollapsibleContent className={className} {...props}>
      <Suspense fallback={<div className="whitespace-pre-wrap">{children}</div>}>
        <Streamdown>{children}</Streamdown>
      </Suspense>
    </TraceCollapsibleContent>
  )
}
