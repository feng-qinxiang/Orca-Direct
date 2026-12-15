import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Check, Star } from 'lucide-react'
import { Command, CommandInput, CommandList, CommandOption } from '@/components/ui/command'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { filterSearchableSelectGroups } from '@/components/settings/form-controls/settings-form-option-filter'
import { useTranslate } from '@/i18n/use-translate'
import {
  getWindowedCommandNavigation,
  useCommandInputActiveDescendant
} from '@/lib/list-interaction/windowed-command-navigation'
import { useWindowedCommandVirtualizer } from '@/lib/list-interaction/use-windowed-command-virtualizer'
import { isImeOwnedKeyboardEvent } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import {
  directModelLabel,
  directCapabilityLabel,
  directCapabilities,
  directModelSettings,
  type DirectSelection
} from '../../../../../../../shared/agent-accounts/direct-profiles'
import type { DirectModelControl } from '../../../pane/dock/direct-chat-model'

function DirectModelList({
  control,
  child,
  onPicked
}: {
  control: DirectModelControl
  child: boolean
  onPicked: () => void
}) {
  const t = useTranslate()
  const { profiles, selected } = control.chat
  const current = child ? selected?.subagent : selected
  const fallback = child
    ? t('accounts.direct.inherit', 'Follow main model')
    : t('accounts.direct.default', 'System default')
  const [provider, setProvider] = useState('all')
  const [query, setQuery] = useState('')
  const [highlight, setHighlight] = useState<number | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const prefix = useId()
  type Row = {
    key: string
    label: string
    provider: string
    capabilities?: string
    favorite?: boolean
    keywords?: string[]
    pick: DirectSelection | null
  }
  const groups = useMemo<{ heading: string; options: Row[] }[]>(
    () => [
      { heading: '', options: [{ key: 'default', label: fallback, provider: '', pick: null }] },
      ...profiles.map((p) => ({
        heading: p.name,
        options: p.models.map((model) => {
          const settings = directModelSettings(p, model)
          const capabilities =
            settings &&
            directCapabilityLabel(
              directCapabilities(settings),
              t('accounts.direct.images', 'Image input'),
              t('accounts.direct.toolCalls', 'Tool calls')
            )
          return {
            key: `${p.id}:${model}`,
            label: directModelLabel(p, model),
            keywords: capabilities ? [model, capabilities] : [model],
            capabilities,
            favorite: settings?.favorite,
            provider: p.name,
            pick: { id: p.id, model }
          }
        })
      }))
    ],
    [profiles, fallback, t]
  )
  const rows = useMemo(() => {
    const filtered = filterSearchableSelectGroups(groups, query)
      .flatMap((group) => group.options)
      .filter((row) => provider === 'all' || row.pick?.id === provider)
    return filtered.some((row) => row.favorite)
      ? filtered.sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite))
      : filtered
  }, [groups, query, provider])
  const keys = useMemo(() => rows.map((row) => row.key), [rows])
  const currentKey = current ? `${current.id}:${current.model}` : 'default'
  const activeIndex =
    highlight !== null && rows[highlight] ? highlight : Math.max(0, keys.indexOf(currentKey))
  const { virtualItems, totalSize, scrollToIndex, scrollToOffset } = useWindowedCommandVirtualizer({
    itemKeys: keys,
    scrollElement: () => list.current,
    estimateSize: () => 48,
    activeIndex,
    overscan: 4,
    initialRect: { width: 0, height: 256 }
  })
  useCommandInputActiveDescendant(input, rows.length ? `${prefix}-${activeIndex}` : null)
  useLayoutEffect(() => {
    if (highlight === null && activeIndex > 0) {
      scrollToIndex(activeIndex, { align: 'center' })
    }
  }, [activeIndex, highlight, scrollToIndex])
  function choose(pick: DirectSelection | null) {
    if (control.disabled) {
      return
    }
    if (current?.id === pick?.id && current?.model === pick?.model) {
      onPicked()
      return
    }
    void control.select(pick, child).then((saved) => {
      if (saved) {
        onPicked()
      }
    })
  }
  return (
    <Command shouldFilter={false} className="h-auto min-h-0">
      {profiles.length > 1 && (
        <div className="flex px-2 pb-1">
          <Select
            value={provider}
            onValueChange={(value) => {
              setProvider(value)
              setHighlight(0)
              scrollToOffset(0)
              input.current?.focus()
            }}
          >
            <SelectTrigger
              size="xs"
              className="max-w-full"
              aria-label={t('accounts.direct.providerTab', 'Providers')}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">
                {t('accounts.direct.allProviders', 'All providers')}
              </SelectItem>
              {profiles.map((profile) => (
                <SelectItem key={profile.id} value={profile.id}>
                  {profile.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      <CommandInput
        ref={input}
        value={query}
        placeholder={t('accounts.direct.search', 'Search providers or models')}
        onValueChange={(value) => {
          setQuery(value)
          setHighlight(0)
          scrollToOffset(0)
        }}
        onKeyDown={(event) => {
          const nav = getWindowedCommandNavigation(event, keys, keys[activeIndex])
          if (nav) {
            event.preventDefault()
            if (nav.targetId !== null) {
              const next = keys.indexOf(nav.targetId)
              setHighlight(next)
              scrollToIndex(next, { align: 'auto' })
            }
          } else if (
            event.key === 'Enter' &&
            !isImeOwnedKeyboardEvent(event) &&
            rows[activeIndex]
          ) {
            event.preventDefault()
            choose(rows[activeIndex].pick)
          }
        }}
      />
      <CommandList ref={list} className="max-h-64">
        {!rows.length ? (
          <div className="py-6 text-center text-sm text-muted-foreground">
            {t('agentPicker.noModels', 'No models match your search.')}
          </div>
        ) : (
          <div className="relative w-full" style={{ height: totalSize }}>
            {virtualItems.map(({ index, start, size }) => {
              const row = rows[index]
              const checked = currentKey === row.key
              return (
                <CommandOption
                  key={row.key}
                  value={row.key}
                  id={`${prefix}-${index}`}
                  aria-posinset={index + 1}
                  aria-setsize={rows.length}
                  selected={activeIndex === index}
                  disabled={control.disabled}
                  onHighlight={() => setHighlight(index)}
                  onSelect={() => choose(row.pick)}
                  density="menu"
                  className="absolute left-0 top-0 w-full"
                  style={{ height: size, transform: `translateY(${start}px)` }}
                >
                  <Check className={checked ? 'size-3.5' : 'invisible size-3.5'} />
                  {row.favorite && (
                    <Star
                      className="size-3.5 fill-current"
                      aria-label={t('accounts.direct.favorite', 'Favorite')}
                    />
                  )}
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex items-center gap-2">
                      <span className="truncate font-medium" title={row.pick?.model ?? row.label}>
                        {row.label}
                      </span>
                      {row.pick && row.label !== row.pick.model && (
                        <span
                          className="min-w-0 flex-1 truncate text-xs text-muted-foreground"
                          title={row.pick.model}
                        >
                          {row.pick.model}
                        </span>
                      )}
                    </span>
                    {row.provider && (
                      <span className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span className="max-w-1/2 truncate" title={row.provider}>
                          {row.provider}
                        </span>
                        <span className="ml-auto truncate tabular-nums" title={row.capabilities}>
                          {row.capabilities}
                        </span>
                      </span>
                    )}
                  </span>
                </CommandOption>
              )
            })}
          </div>
        )}
      </CommandList>
    </Command>
  )
}

export function NativeChatDirectModelMenu({
  control,
  children,
  options,
  onPicked,
  onNative,
  nativeAvailable
}: {
  control: DirectModelControl
  children: ReactNode
  options: ReactNode
  onPicked: () => void
  onNative: () => void
  nativeAvailable: boolean
}) {
  const t = useTranslate()
  const { selected, profiles } = control.chat
  const showChild =
    control.agent === 'claude' &&
    selected &&
    profiles.some((p) => p.id === selected.id && p.models.includes(selected.model))
  const native = nativeAvailable && !selected
  const [tab, setTab] = useState(!selected && native ? 'native' : 'main')
  const active = (tab === 'child' && !showChild) || (tab === 'native' && !native) ? 'main' : tab
  const child = selected?.subagent
  const childProvider =
    child && profiles.find((p) => p.id === child.id && p.models.includes(child.model))
  return (
    <div className="min-h-0 max-h-(--radix-popover-content-available-height) scrollbar-sleek overflow-y-auto">
      <Tabs
        value={active}
        onValueChange={(next) => {
          setTab(next)
          if (next === 'native') {
            onNative()
          }
        }}
      >
        <TabsList
          aria-label={t('accounts.direct.chatProvider', 'Conversation provider and model')}
          size="sm"
          className="mx-2 my-1.5 w-auto shrink-0"
        >
          <TabsTrigger value="main" className="min-w-0">
            <span className="truncate">{t('accounts.direct.providerTab', 'Providers')}</span>
          </TabsTrigger>
          {showChild && (
            <TabsTrigger value="child" className="min-w-0">
              <span className="truncate">{t('accounts.direct.subagent', 'Subagent')}</span>
            </TabsTrigger>
          )}
          {native && (
            <TabsTrigger value="native" className="min-w-0">
              <span className="truncate">{t('accounts.direct.default', 'System default')}</span>
            </TabsTrigger>
          )}
        </TabsList>
        {active === 'native' ? (
          <TabsContent value="native" className="flex min-h-0 flex-col">
            {children}
          </TabsContent>
        ) : (
          <TabsContent value={active} className="flex min-h-0 flex-col">
            <div className="truncate px-3 pb-1 text-xs text-muted-foreground">
              {active === 'child'
                ? child
                  ? childProvider
                    ? `${childProvider.name} / ${child.model}`
                    : t('accounts.direct.unavailable', 'Unavailable · Choose again')
                  : t('accounts.direct.inherit', 'Follow main model')
                : control.detail || control.label}
            </div>
            {control.queued && (
              <p role="status" className="px-3 py-1 text-xs text-muted-foreground">
                {t(
                  'accounts.direct.queueHold',
                  'Send or remove queued messages before switching models.'
                )}
              </p>
            )}
            <DirectModelList
              key={active}
              control={control}
              child={active === 'child'}
              onPicked={onPicked}
            />
            {active === 'main' && options}
          </TabsContent>
        )}
      </Tabs>
    </div>
  )
}
