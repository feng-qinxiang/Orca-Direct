// Menu rows and the bulk bar's icon buttons for ActivityInboxToolbar.
import React, { useMemo } from 'react'
import type { ActivityInboxEntry } from './activity-inbox-entries'
import {
  matchesActivityInboxStatusFilter,
  type ActivityInboxStatusFilter
} from './activity-inbox-filters'
import { Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'

export function PresetItem({
  label,
  count,
  disabled,
  onSelect
}: {
  label: string
  count?: number
  disabled?: boolean
  onSelect: () => void
}): React.JSX.Element {
  return (
    <DropdownMenuItem disabled={disabled ?? count === 0} onSelect={onSelect}>
      {label}
      {count === undefined ? null : (
        <span className="ml-auto text-xs tabular-nums text-muted-foreground">{count}</span>
      )}
    </DropdownMenuItem>
  )
}

export function StatusFilterItem({
  label,
  active,
  status,
  entries,
  onSelect
}: {
  label: string
  active: boolean
  status: ActivityInboxStatusFilter
  entries?: readonly ActivityInboxEntry[]
  onSelect: () => void
}): React.JSX.Element {
  // Radix mounts these rows only while the menu is open.
  const count = useMemo(
    () =>
      status === 'all'
        ? entries?.length
        : entries?.reduce(
            (sum, entry) => (matchesActivityInboxStatusFilter(entry, status) ? sum + 1 : sum),
            0
          ),
    [entries, status]
  )
  return (
    <DropdownMenuItem onSelect={onSelect} aria-label={label} aria-description={count?.toString()}>
      <span>{label}</span>
      {active ? <Check className="size-3.5 text-foreground" aria-hidden /> : null}
      <span className="ml-auto text-xs tabular-nums text-muted-foreground">{count}</span>
    </DropdownMenuItem>
  )
}

export function BulkIconButton({
  label,
  disabled,
  onClick,
  children
}: {
  label: string
  disabled: boolean
  onClick: () => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {/* Why a span: a disabled button fires no pointer events, so its tooltip would never show. */}
        <span className="inline-flex">
          <Button
            type="button"
            variant="outline"
            size="icon-xs"
            aria-label={label}
            disabled={disabled}
            onClick={onClick}
          >
            {children}
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}
