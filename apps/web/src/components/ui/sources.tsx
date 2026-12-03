"use client"

import { ArrowUpRightIcon, GlobeIcon } from "lucide-react"
import type { ComponentProps } from "react"

import { cn } from "@/lib/utils"
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace"

function getSourceTitle(href: string | undefined, title: string | undefined) {
  if (title) {
    return title
  }
  if (!href) {
    return ""
  }
  try {
    return new URL(href).hostname
  } catch {
    return href
  }
}

export type SourcesProps = ComponentProps<"div">

export function Sources({ className, children, ...props }: SourcesProps) {
  return (
    <Trace className={className} {...props}>
      <TraceCollapsible>{children}</TraceCollapsible>
    </Trace>
  )
}

export type SourcesTriggerProps = ComponentProps<
  typeof TraceCollapsibleTrigger
> & {
  count: number
}

export function SourcesTrigger({
  className,
  count,
  children,
  ...props
}: SourcesTriggerProps) {
  return (
    <TraceCollapsibleTrigger className={className} {...props}>
      <TraceLine>
        <TraceIcon>
          <GlobeIcon />
        </TraceIcon>
        <TraceTitle>{children ?? `Used ${count} sources`}</TraceTitle>
      </TraceLine>
    </TraceCollapsibleTrigger>
  )
}

export type SourcesContentProps = ComponentProps<
  typeof TraceCollapsibleContent
>

export function SourcesContent({
  className,
  children,
  ...props
}: SourcesContentProps) {
  return (
    <TraceCollapsibleContent className={className} {...props}>
      <Trace>{children}</Trace>
    </TraceCollapsibleContent>
  )
}

export type SourceProps = ComponentProps<"a">

export function Source({
  href,
  title,
  children,
  className,
  ...props
}: SourceProps) {
  return (
    <a
      className={cn("flex w-fit max-w-full min-w-0 items-center", className)}
      href={href}
      rel="noreferrer"
      target="_blank"
      {...props}
    >
      {children ?? (
        <TraceLine>
          <TraceIcon>
            <GlobeIcon />
          </TraceIcon>
          <TraceTitle>
            {getSourceTitle(href, title)}
            <span className="sr-only"> (opens in a new tab)</span>
          </TraceTitle>
          <TraceIcon>
            <ArrowUpRightIcon />
          </TraceIcon>
        </TraceLine>
      )}
    </a>
  )
}
