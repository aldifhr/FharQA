"use client"

import {
  createContext,
  useContext,
  useMemo,
  type ComponentProps,
  type ReactNode,
} from "react"

import { Button } from "@/components/ui/button"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemTitle,
} from "@/components/ui/item"

type ToolState =
  | "input-streaming"
  | "input-available"
  | "approval-requested"
  | "approval-responded"
  | "output-available"
  | "output-error"
  | "output-denied"

type ToolUIPartApproval =
  | {
      id: string
      approved?: never
      reason?: never
    }
  | {
      id: string
      approved: boolean
      reason?: string
    }
  | {
      id: string
      approved: true
      reason?: string
    }
  | {
      id: string
      approved: false
      reason?: string
    }
  | undefined

type ConfirmationContextValue = {
  approval: ToolUIPartApproval
  state: ToolState
}

const ConfirmationContext = createContext<ConfirmationContextValue | null>(
  null,
)

export function useConfirmation() {
  const context = useContext(ConfirmationContext)
  if (!context) {
    throw new Error("Confirmation components must be used within Confirmation")
  }
  return context
}

export type ConfirmationProps = ComponentProps<typeof Item> & {
  approval?: ToolUIPartApproval
  state: ToolState
}

export function Confirmation({
  approval,
  state,
  ...props
}: ConfirmationProps) {
  const contextValue = useMemo(() => ({ approval, state }), [approval, state])

  if (!approval || state === "input-streaming" || state === "input-available") {
    return null
  }

  return (
    <ConfirmationContext.Provider value={contextValue}>
      <Item variant="outline" size="sm" {...props} />
    </ConfirmationContext.Provider>
  )
}

export type ConfirmationTitleProps = ComponentProps<typeof ItemTitle>

export function ConfirmationTitle(props: ConfirmationTitleProps) {
  return (
    <ItemContent>
      <ItemTitle {...props} />
    </ItemContent>
  )
}

export type ConfirmationRequestProps = {
  children?: ReactNode
}

export function ConfirmationRequest({ children }: ConfirmationRequestProps) {
  const { state } = useConfirmation()

  if (state !== "approval-requested") {
    return null
  }

  return children
}

export type ConfirmationAcceptedProps = {
  children?: ReactNode
}

export function ConfirmationAccepted({ children }: ConfirmationAcceptedProps) {
  const { approval, state } = useConfirmation()

  if (
    !approval?.approved ||
    (state !== "approval-responded" &&
      state !== "output-denied" &&
      state !== "output-available")
  ) {
    return null
  }

  return children
}

export type ConfirmationRejectedProps = {
  children?: ReactNode
}

export function ConfirmationRejected({ children }: ConfirmationRejectedProps) {
  const { approval, state } = useConfirmation()

  if (
    approval?.approved !== false ||
    (state !== "approval-responded" &&
      state !== "output-denied" &&
      state !== "output-available")
  ) {
    return null
  }

  return children
}

export type ConfirmationActionsProps = ComponentProps<typeof ItemActions>

export function ConfirmationActions({
  className,
  ...props
}: ConfirmationActionsProps) {
  const { state } = useConfirmation()

  if (state !== "approval-requested") {
    return null
  }

  return (
    <ItemActions className={className} {...props} />
  )
}

export type ConfirmationActionProps = ComponentProps<typeof Button>

export function ConfirmationAction({
  size = "sm",
  type = "button",
  ...props
}: ConfirmationActionProps) {
  return <Button size={size} type={type} {...props} />
}
