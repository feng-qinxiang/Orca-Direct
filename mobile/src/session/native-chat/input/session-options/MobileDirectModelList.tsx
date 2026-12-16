import { useMemo, useState } from 'react'
import { FlatList, Keyboard, Pressable, Text, View } from 'react-native'
import { Box, ChevronRight, Star } from 'lucide-react-native'
import {
  directCapabilityLabel,
  type DirectPhoneChat
} from '../../../../../../src/shared/agent-accounts/direct-profiles'
import {
  nativeChatModelSearchMatcher,
  nativeChatModelSearchText
} from '../../../../../../src/shared/native-chat/input/session-options/native-chat-model-search'
import { MobileAgentIcon } from '../../../../components/icons/MobileAgentIcon'
import { MobileSearchField } from '../../../../components/controls/MobileSearchField'
import { MobileNoMatchState } from '../../../../components/feedback/MobileStateView'
import { ListRow } from '../../../../components/list/ListGroup'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import { spacing, radii, type, pressedStyle } from '../../../../theme/mobile-theme'
import { useMobileColors } from '../../../../theme/use-mobile-color-scheme'
import { useThemedStyles, themedStyleSheet } from '../../../../theme/themed-styles'
import { key, DEFAULT } from './mobile-direct-controls'
import type { MobileDirectModel } from './MobileDirectParameters'

function modelAgent(model: string) {
  if (/claude/i.test(model)) {
    return 'claude'
  }
  if (/gpt|^o\d/i.test(model)) {
    return 'codex'
  }
  if (/gemini/i.test(model)) {
    return 'gemini'
  }
  return /deepseek/i.test(model) ? 'deepseek' : undefined
}

export function MobileDirectModelList({
  chat,
  child,
  disabled,
  onSelect,
  onEdit
}: {
  chat: DirectPhoneChat
  child: boolean
  disabled: boolean
  onSelect: (value: string) => void
  onEdit: (model: MobileDirectModel) => void
}) {
  const t = useMobileTranslation()
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const [query, setQuery] = useState('')
  const [stars, setStars] = useState(false)
  const selected = key(child ? chat.selected?.subagent : chat.selected)
  const images = t('chat.direct.images', 'Image input')
  const tools = t('chat.direct.tools', 'Tool calls')
  const groups = useMemo(
    () =>
      chat.profiles.map(({ id, name, models }) => ({
        id,
        name,
        rows: models
          .map((m) => {
            const description = [m.alias && m.model, directCapabilityLabel(m, images, tools)]
              .filter(Boolean)
              .join(' · ')
            const title = m.alias || m.model
            return {
              item: { ...m, id, name },
              title,
              description,
              text: nativeChatModelSearchText([title, name, description])
            }
          })
          .sort((a, b) => Number(!!b.item.favorite) - Number(!!a.item.favorite))
      })),
    [chat.profiles, images, tools]
  )
  const matches = nativeChatModelSearchMatcher(query)
  const rows: ({ id: string; name: string } | (typeof groups)[number]['rows'][number])[] = []
  for (const group of groups) {
    const models = group.rows.filter(
      (row) => (!stars || row.item.favorite) && (!matches || matches(row.text))
    )
    if (models.length) {
      rows.push({ id: group.id, name: group.name }, ...models)
    }
  }
  const pick = (value: string) => {
    Keyboard.dismiss()
    onSelect(value)
  }
  const reset = !matches && !stars
  const only = rows.length === 2 ? rows[1] : null
  return (
    <>
      <View style={styles.search}>
        <View style={styles.row}>
          <MobileSearchField
            value={query}
            onChangeText={setQuery}
            placeholder={t('chat.sessionOptionPickers.searchModels', 'Search models')}
            returnKeyType="done"
            onSubmitEditing={() => {
              if (!disabled && matches && only && 'item' in only) {
                pick(key(only.item))
              }
            }}
          />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: stars }}
          accessibilityLabel={t('chat.direct.starred', 'Favorites')}
          onPress={() => setStars(!stars)}
          style={({ pressed }) => [styles.icon, pressed && pressedStyle]}
        >
          <Star
            size={20}
            color={stars ? colors.accentBlue : colors.textSecondary}
            fill={stars ? colors.accentBlue : 'none'}
          />
        </Pressable>
      </View>
      {rows.length === 0 && !reset ? (
        <MobileNoMatchState
          message={
            stars
              ? t('chat.direct.emptyStars', 'No matching favorites')
              : t('chat.sessionOptionPickers.noModelsMatch', 'No models match “{{query}}”', {
                  query: query.trim()
                })
          }
          onClear={() => {
            setQuery('')
            setStars(false)
          }}
        />
      ) : (
        <FlatList
          data={rows}
          style={styles.list}
          initialNumToRender={14}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          ListHeaderComponent={
            reset ? (
              <ListRow
                title={
                  child
                    ? t('chat.direct.follow', 'Follow main model')
                    : t('chat.direct.system', 'System default')
                }
                selected={selected === DEFAULT}
                disabled={disabled}
                onPress={() => pick(DEFAULT)}
              />
            ) : undefined
          }
          keyExtractor={(row) => ('item' in row ? key(row.item) : row.id)}
          renderItem={({ item: row }) => {
            if (!('item' in row)) {
              return (
                <Text accessibilityRole="header" style={styles.group}>
                  {row.name}
                </Text>
              )
            }
            const { item, title, description } = row
            const checked = selected === key(item)
            const agent = modelAgent(item.model) ?? modelAgent(title)
            return (
              <View style={[styles.model, checked && styles.current]}>
                <View style={styles.row}>
                  <ListRow
                    title={`${item.favorite ? '★ ' : ''}${title}`}
                    compactText
                    emphasis="content"
                    leading={
                      agent ? (
                        <MobileAgentIcon agentId={agent} size={17} />
                      ) : (
                        <Box size={16} color={colors.textSecondary} />
                      )
                    }
                    accessibilityLabel={[item.name, title, description].filter(Boolean).join(', ')}
                    subtitle={matches && description ? description : undefined}
                    selected={checked}
                    disabled={disabled}
                    onPress={() => pick(key(item))}
                  />
                </View>
                {!child &&
                (item.canSetFast ||
                  (item.canSetContext && !!item.context) ||
                  !!item.efforts?.length) ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('chat.direct.edit', 'Configure {{model}}', {
                      model: `${title} · ${item.name}`
                    })}
                    disabled={disabled}
                    onPress={() => {
                      Keyboard.dismiss()
                      onEdit(item)
                    }}
                    style={({ pressed }) => [styles.icon, pressed && pressedStyle]}
                  >
                    <ChevronRight size={17} color={colors.textSecondary} />
                  </Pressable>
                ) : null}
              </View>
            )
          }}
        />
      )}
    </>
  )
}
const stylesSheet = themedStyleSheet((colors) => ({
  list: {
    flexShrink: 1,
    flexGrow: 0,
    borderRadius: radii.surface,
    backgroundColor: colors.sheetGroup
  },
  group: {
    ...type.meta,
    color: colors.textSecondary,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle
  },
  current: { backgroundColor: colors.translucentFill },
  model: { flexDirection: 'row', alignItems: 'center' },
  row: { flex: 1, minWidth: 0 },
  search: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.sm, gap: spacing.xs },
  icon: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }
}))
