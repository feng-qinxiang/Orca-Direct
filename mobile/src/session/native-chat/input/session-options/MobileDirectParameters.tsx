import { useState } from 'react'
import { Text, View, Pressable, Keyboard } from 'react-native'
import {
  directEffortLabel,
  type DirectChatSelection,
  type DirectPhoneChat
} from '../../../../../../src/shared/agent-accounts/direct-profiles'
import { RotateCcw } from 'lucide-react-native'
import { MobileSwitch } from '../../../../components/controls/MobileSwitch'
import { TextField } from '../../../../components/composer-input/TextField'
import { ListGroup, ListRow, SectionHeader } from '../../../../components/list/ListGroup'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import { spacing, type, radii, pressedStyle } from '../../../../theme/mobile-theme'
import { useMobileColors } from '../../../../theme/use-mobile-color-scheme'
import { themedStyleSheet, useThemedStyles } from '../../../../theme/themed-styles'
import { mobileNativeChatSessionOptionSay } from './native-chat-session-option-copy'
import { directContextLabel, key } from './mobile-direct-controls'

export type MobileDirectModel = DirectPhoneChat['profiles'][number]['models'][number] & {
  id: string
  name: string
}
export type MobileDirectSettings = Pick<DirectChatSelection, 'context' | 'effort' | 'fast'>

function Options({
  title,
  choices,
  current,
  onPick
}: {
  title: string
  choices: { value: string; label: string }[]
  current: string
  onPick: (value: string) => void
}) {
  return (
    <>
      <SectionHeader title={title} />
      <View accessibilityRole="radiogroup" accessibilityLabel={title}>
        <ListGroup>
          {choices.map(({ value, label }) => (
            <ListRow
              key={value}
              title={label}
              selected={value === current}
              onPress={() => {
                Keyboard.dismiss()
                onPick(value)
              }}
            />
          ))}
        </ListGroup>
      </View>
    </>
  )
}

export function MobileDirectParameters({
  item,
  selected,
  disabled,
  onApply
}: {
  item: MobileDirectModel
  selected: DirectChatSelection | null
  disabled: boolean
  onApply: (params: MobileDirectSettings) => void
}) {
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const say = mobileNativeChatSessionOptionSay(t)
  const original = key(item) === key(selected) ? selected : undefined
  const [effort, setEffort] = useState(original?.effort)
  const [context, setContext] = useState(original?.context?.toString() ?? '')
  const [fast, setFast] = useState(original?.fast)
  const max = item.canSetContext ? item.context : undefined
  const defaultChoice = { value: '', label: t('chat.direct.modelDefault', 'Model default') }
  const values = max
    ? [
        ...[128000, 200000, 256000, 300000, 400000, 500000, 800000, 1000000].filter(
          (value) => value < max
        ),
        max
      ]
    : []
  const [custom, setCustom] = useState(!!original?.context && !values.includes(original.context))
  const valid =
    (!custom && !context) ||
    (max && /^\d+$/.test(context) && Number(context) > 0 && Number(context) <= max)
  const speedLabel = t('chat.direct.fast', 'Fast')
  const contextTitle = t('chat.direct.window', 'Context window')
  return (
    <>
      <ListGroup>
        <ListRow
          title={item.alias || item.model}
          subtitle={[item.name, item.alias && item.model].filter(Boolean).join(' · ')}
        />
      </ListGroup>
      {max ? (
        <>
          <Options
            title={contextTitle}
            current={custom ? 'custom' : context}
            onPick={(next) => {
              setCustom(next === 'custom')
              if (next !== 'custom') {
                setContext(next)
              }
            }}
            choices={[
              defaultChoice,
              ...values.map((n) => ({
                value: String(n),
                label: directContextLabel(n)
              })),
              { value: 'custom', label: t('chat.direct.customChoice', 'Custom…') }
            ]}
          />
          {custom ? (
            <TextField
              label={contextTitle}
              placeholder={t('chat.direct.custom', 'Custom token count (1–{{max}})', { max })}
              keyboardType="number-pad"
              returnKeyType="done"
              value={context}
              onChangeText={setContext}
              style={{ marginTop: spacing.sm }}
            />
          ) : null}
          {!valid ? (
            <Text style={styles.error}>
              {t('chat.direct.invalid', 'Enter a whole number from 1 to {{max}}.', { max })}
            </Text>
          ) : null}
        </>
      ) : null}
      {item.efforts?.length ? (
        <Options
          title={say('effort')}
          current={effort ?? ''}
          onPick={(value) => setEffort(item.efforts?.find((e) => e === value))}
          choices={[
            defaultChoice,
            ...item.efforts.map((value) => ({ value, label: directEffortLabel(value) }))
          ]}
        />
      ) : null}
      {item.canSetFast ? (
        <ListGroup style={{ marginTop: spacing.lg }}>
          <ListRow
            title={speedLabel}
            subtitle={fast === undefined ? defaultChoice.label : undefined}
            accessory={
              <View style={styles.choices}>
                {fast !== undefined ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${speedLabel} · ${defaultChoice.label}`}
                    disabled={disabled}
                    onPress={() => setFast(undefined)}
                    style={({ pressed }) => [styles.option, pressed && pressedStyle]}
                  >
                    <RotateCcw size={16} color={colors.textSecondary} />
                  </Pressable>
                ) : null}
                <MobileSwitch
                  accessibilityLabel={speedLabel}
                  value={!!fast}
                  disabled={disabled}
                  onValueChange={setFast}
                />
              </View>
            }
          />
        </ListGroup>
      ) : null}
      <ListGroup style={{ marginTop: spacing.lg }}>
        <ListRow
          accent
          title={t('chat.direct.use', 'Apply to this chat')}
          disabled={disabled || !valid}
          onPress={() => onApply({ context: context ? Number(context) : undefined, effort, fast })}
        />
      </ListGroup>
    </>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  choices: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.xsm },
  option: {
    minHeight: 44,
    minWidth: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.control,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.sheetGroup
  },
  error: { ...type.footnote, marginTop: spacing.sm, color: colors.statusRed }
}))
