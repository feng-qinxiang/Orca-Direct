import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronRight, Star, Box } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useMediaQuery } from '@/hooks/use-media-query'
import { Command, CommandInput, CommandList, CommandOption } from '@/components/ui/command'
import { AgentVariantIcon } from '@/components/agent/icons/AgentVariantIcon'
import { filterSearchableSelectGroups } from '@/components/settings/form-controls/settings-form-option-filter'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  getWindowedCommandNavigation,
  useCommandInputActiveDescendant
} from '@/lib/list-interaction/windowed-command-navigation'
import { useWindowedCommandVirtualizer } from '@/lib/list-interaction/use-windowed-command-virtualizer'
import { isImeOwnedKeyboardEvent } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import {
  directCapabilities,
  directCapabilityLabel,
  directModelLabel,
  directModelSettings
} from '../../../../../../../shared/agent-accounts/direct-profiles'
import type { ChatOverrides, DirectModelControl } from '../../../pane/dock/direct-chat-model'
import { DirectModelOptions, DirectOptionsPanel } from './DirectModelOptions'

export function DirectModelList({
  control,
  child,
  favorites,
  options,
  onPicked
}: {
  control: DirectModelControl
  child: boolean
  favorites: boolean
  options: ReactNode
  onPicked: () => void
}) {
  const t = useTranslate()
  const { selected, profiles } = control.chat
  const current = child ? selected?.subagent : selected
  const [query, setQuery] = useState('')
  const [highlight, setHighlight] = useState<string | null>(null)
  const narrow = useMediaQuery('(max-width: 39rem)')
  const [detail, setDetail] = useState<{ key: string; focus: boolean; anchor: HTMLElement } | null>(
    null
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const prefix = useId()
  const groups = useMemo(
    () =>
      profiles.map((profile) => ({
        heading: profile.name,
        options: profile.models.flatMap((model) => {
          const settings = directModelSettings(profile, model)
          if (favorites && !settings?.favorite) {
            return []
          }
          const features = directCapabilityLabel(
            directCapabilities(settings),
            t('accounts.direct.images', 'Image input'),
            t('accounts.direct.toolCalls', 'Tool calls')
          )
          return [
            {
              key: `${profile.id}:${model}`,
              label: directModelLabel(profile, model),
              profile,
              model,
              settings,
              keywords: [model, features]
            }
          ]
        })
      })),
    [profiles, favorites, t]
  )
  const rows = useMemo(
    () => filterSearchableSelectGroups(groups, query).flatMap((group) => group.options),
    [groups, query]
  )
  const keys = useMemo(() => rows.map((row) => row.key), [rows])
  const currentKey = current ? `${current.id}:${current.model}` : ''
  const activeIndex = Math.max(0, keys.indexOf(highlight ?? currentKey))
  const active = rows[activeIndex]
  const shown = detail && active?.key === detail.key ? detail : null
  function configure(row: typeof active, element: HTMLElement, focus: boolean) {
    const anchor = element.closest<HTMLElement>('[data-direct-row]')
    if (anchor && (focus || !narrow)) {
      setHighlight(row.key)
      setDetail({ key: row.key, focus, anchor })
    }
  }
  function back() {
    setDetail(null)
    requestAnimationFrame(() => input.current?.focus({ preventScroll: true }))
  }
  const inline = shown && narrow
  const first = (index: number) => rows[index].profile !== rows[index - 1]?.profile
  const { virtualItems, totalSize, scrollToIndex, scrollToOffset } = useWindowedCommandVirtualizer({
    itemKeys: keys,
    scrollElement: () => list.current,
    estimateSize: (index) => (first(index) ? 65 : 35),
    activeIndex,
    overscan: 4,
    initialRect: { width: 0, height: 336 }
  })
  useCommandInputActiveDescendant(input, active ? `${prefix}-${activeIndex}` : null)
  useLayoutEffect(() => {
    if (highlight === null && activeIndex > 0) {
      scrollToIndex(activeIndex, { align: 'center' })
    }
  }, [activeIndex, highlight, scrollToIndex])
  function choose(row: typeof active, override?: ChatOverrides) {
    if (control.disabled) {
      return
    }
    if (currentKey === row.key && !override) {
      onPicked()
      return
    }
    void control.select({ id: row.profile.id, model: row.model }, child, override).then((saved) => {
      if (saved && !override) {
        onPicked()
      }
    })
  }
  async function favorite(row: typeof active) {
    if (!control.favorite || saving) {
      return
    }
    setSaving(true)
    setError(false)
    try {
      await control.favorite({ id: row.profile.id, model: row.model }, !row.settings?.favorite)
    } catch {
      setError(true)
    }
    setSaving(false)
  }
  const parameters = shown && active && (
    <DirectModelOptions
      key={active.key}
      profile={active.profile}
      model={active.model}
      control={control}
      child={child}
      nativeOptions={options}
      onBack={inline ? back : undefined}
      choose={(override) => choose(active, override)}
    />
  )
  const mac = navigator.userAgent.includes('Mac')
  return (
    <div
      className="relative flex min-h-0 flex-1"
      onKeyDown={(event) => {
        if (
          shown &&
          !isImeOwnedKeyboardEvent(event) &&
          (event.key === 'Escape' ||
            (event.key === 'ArrowLeft' && !(event.target instanceof HTMLInputElement)))
        ) {
          event.preventDefault()
          event.stopPropagation()
          back()
        }
      }}
    >
      <Command
        surface="menu"
        shouldFilter={false}
        className={cn(
          'min-h-0 min-w-0 flex-1',
          inline && 'invisible absolute inset-0 pointer-events-none'
        )}
      >
        <CommandInput
          ref={input}
          variant="switcher"
          value={query}
          placeholder={
            favorites
              ? t('directPicker.searchFavorites', 'Search favorites')
              : t('accounts.direct.search', 'Search providers or models')
          }
          onValueChange={(value) => {
            setDetail(null)
            setQuery(value)
            setHighlight('')
            scrollToOffset(0)
          }}
          onKeyDown={(event) => {
            if (isImeOwnedKeyboardEvent(event) || event.defaultPrevented) {
              return
            }
            if (
              event.key === 'ArrowRight' &&
              active &&
              event.currentTarget.selectionStart === query.length
            ) {
              const row = document.getElementById(`${prefix}-${activeIndex}`)
              if (row) {
                event.preventDefault()
                configure(active, row, true)
              }
              return
            }
            const nav = getWindowedCommandNavigation(event, keys, keys[activeIndex])
            if (nav) {
              event.preventDefault()
              if (nav.targetId !== null) {
                setDetail(null)
                setHighlight(nav.targetId)
                scrollToIndex(keys.indexOf(nav.targetId), { align: 'auto' })
              }
            } else if (event.key === 'Enter' && active) {
              event.preventDefault()
              choose(active)
            } else if (
              (mac ? event.metaKey : event.ctrlKey) &&
              !event.altKey &&
              !event.shiftKey &&
              /^[1-9]$/.test(event.key)
            ) {
              const row = rows[Number(event.key) - 1]
              if (row) {
                event.preventDefault()
                event.stopPropagation()
                choose(row)
              }
            }
          }}
        />
        {error && (
          <p role="alert" className="px-3 py-1 text-xs text-destructive">
            {t('directPicker.saveError', 'Could not update favorites. Try again.')}
          </p>
        )}
        <CommandList
          onScroll={() => {
            if (shown && !inline) {
              setDetail(null)
            }
          }}
          ref={list}
          className="min-h-0 max-h-none flex-1"
        >
          {!rows.length ? (
            <div className="px-3 py-6 text-center text-sm text-muted-foreground">
              {favorites && !query
                ? t('directPicker.emptyFavorites', 'Star a model to add it here.')
                : t('agentPicker.noModels', 'No models match your search.')}
            </div>
          ) : (
            <div className="relative w-full" style={{ height: totalSize }}>
              {virtualItems.map(({ index, start, size }) => {
                const row = rows[index]
                const { profile, model, settings } = row
                const icon = /claude/i.test(model)
                  ? 'claude'
                  : /gpt|^o\d/i.test(model)
                    ? 'codex'
                    : /gemini/i.test(model)
                      ? 'gemini'
                      : /deepseek/i.test(model)
                        ? 'dsh'
                        : null
                const checked = row.key === currentKey
                const focused = index === activeIndex
                return (
                  <div
                    className="absolute left-0 top-0 flex w-full flex-col px-1.5"
                    style={{ height: size, transform: `translateY(${start}px)` }}
                    key={row.key}
                  >
                    {first(index) && (
                      <div
                        className={cn(
                          'flex h-[30px] items-center gap-2 px-2.5 text-xs text-muted-foreground',
                          index > 0 && 'border-t border-border'
                        )}
                      >
                        {profile.icon ? (
                          <span className="max-w-6 truncate">{profile.icon}</span>
                        ) : (
                          <Box className="size-3.5 shrink-0" />
                        )}
                        <span className="truncate" title={profile.name}>
                          {profile.name}
                        </span>
                      </div>
                    )}
                    <div
                      data-direct-row=""
                      className="group/row relative flex min-h-0 flex-1 items-center"
                      onPointerMove={() => {
                        if (!focused) {
                          setDetail(null)
                          setHighlight(row.key)
                        }
                      }}
                    >
                      <CommandOption
                        id={`${prefix}-${index}`}
                        value={row.key}
                        aria-posinset={index + 1}
                        aria-setsize={rows.length}
                        aria-label={`${profile.name} · ${row.label}`}
                        selected={focused}
                        data-current={checked}
                        disabled={control.disabled}
                        onSelect={() => choose(row)}
                        density="menu"
                        selection="palette"
                        className="h-full w-full"
                      >
                        <span className="flex w-4 shrink-0 items-center justify-center truncate text-muted-foreground">
                          {settings?.icon || (
                            <AgentVariantIcon agent={icon ?? control.agent} size={15} />
                          )}
                        </span>
                        <span className="min-w-0 flex-1 truncate font-medium" title={model}>
                          {row.label}
                        </span>
                        {checked && <Check className="size-3.5 shrink-0" />}
                        <span className="w-12 shrink-0" />
                      </CommandOption>
                      <div className="absolute right-1 flex">
                        {control.favorite && (
                          <Button
                            type="button"
                            variant="ghost-inset"
                            size="icon-xs"
                            tabIndex={focused ? 0 : -1}
                            disabled={saving}
                            aria-pressed={!!settings?.favorite}
                            aria-label={t('directPicker.star', 'Favorite {{name}}', {
                              name: row.label
                            })}
                            onClick={() => void favorite(row)}
                          >
                            <Star
                              className={cn(
                                'size-3.5 pointer-fine:opacity-0 pointer-fine:group-hover/row:opacity-100 pointer-fine:group-focus-within/row:opacity-100',
                                settings?.favorite && 'fill-current'
                              )}
                            />
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="ghost-inset"
                          size="icon-xs"
                          tabIndex={focused ? 0 : -1}
                          aria-expanded={shown?.key === row.key}
                          onPointerEnter={(event) => {
                            if (event.pointerType === 'mouse' && shown?.key !== row.key) {
                              configure(row, event.currentTarget, false)
                            }
                          }}
                          aria-label={t('directPicker.details', 'Configure {{name}}', {
                            name: row.label
                          })}
                          onClick={(event) => configure(row, event.currentTarget, true)}
                        >
                          <ChevronRight className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CommandList>
      </Command>
      {shown && (
        <DirectOptionsPanel
          inline={!!inline}
          label={active.label}
          shown={shown}
          back={back}
          onDismiss={() => setDetail(null)}
        >
          {parameters}
        </DirectOptionsPanel>
      )}
    </div>
  )
}
