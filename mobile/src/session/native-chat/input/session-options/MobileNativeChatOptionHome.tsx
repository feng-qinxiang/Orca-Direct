import {
  MobileNativeChatContextSection,
  type MobileNativeChatContext
} from '../../composer/commands/MobileNativeChatContextUsage'
import { permissionChoiceLeading } from './mobile-native-chat-permission-mode-icons'
import { useMobileColors } from '../../../../theme/use-mobile-color-scheme'
import {
  SectionHeader,
  LIST_LEADING_INSET,
  ListGroup,
  ListRow
} from '../../../../components/list/ListGroup'
import type { Translate } from '../../../../i18n/mobile-i18n'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import {
  isReadOnlySessionOptionValue,
  sessionOptionDispatchUnconfirmed,
  type SessionOptionDescriptor,
  type SessionOptionValue
} from '../../../../../../src/shared/native-chat/input/native-chat-session-options'
import {
  nativeChatSessionOptionLabel,
  nativeChatModelPillLabel
} from '../../../../../../src/shared/native-chat/input/session-options/native-chat-session-option-labels'
import {
  descriptorRowElements,
  showsSessionOptionAsSwitch,
  SessionOptionSummaryRow,
  SessionOptionCaption,
  SessionOptionLockCaption
} from './MobileNativeChatSessionOptionRows'
import { mobileNativeChatSessionOptionSay } from './native-chat-session-option-copy'
import {
  mobileSessionOptionSummaryValue,
  mobileDeferredPermissionSummary
} from './mobile-native-chat-session-option-labels'

export function DirectConfirmation({
  confirmation,
  disabled
}: {
  confirmation: { child: boolean; title: string; apply: () => void; cancel: () => void }
  disabled: boolean
}) {
  const t = useMobileTranslation()
  return (
    <>
      <SessionOptionCaption>
        {confirmation.child
          ? t(
              'chat.direct.childWarning',
              'Subagent tasks and chat context may be sent to {{target}}.',
              { target: confirmation.title }
            )
          : t(
              'chat.direct.warning',
              'Chat history, tool context and subagent tasks may be sent to {{target}}. Changing the main provider resets the subagent to follow it.',
              { target: confirmation.title }
            )}
      </SessionOptionCaption>
      <ListGroup>
        <ListRow title={t('common.cancel', 'Cancel')} onPress={confirmation.cancel} />
        <ListRow
          title={t('chat.direct.apply', 'Switch provider')}
          onPress={confirmation.apply}
          disabled={disabled}
        />
      </ListGroup>
    </>
  )
}

/** A home row: a switch in place, or the current value with a chevron to its own list. */
function optionRow(
  descriptor: SessionOptionDescriptor,
  locked: (descriptor: SessionOptionDescriptor) => boolean,
  onSetOption: (descriptor: SessionOptionDescriptor, value: SessionOptionValue) => void,
  onNavigate: (page: string) => void,
  t: Translate
): React.JSX.Element[] {
  const say = mobileNativeChatSessionOptionSay(t)
  const direct = descriptor.id.startsWith('\u0000direct')
  const disabled = locked(descriptor) || !descriptor.settable
  if (showsSessionOptionAsSwitch(descriptor)) {
    return descriptorRowElements(
      {
        descriptor,
        disabled,
        onSetOption: (value) => onSetOption(descriptor, value),
        onInvokeAction: () => onNavigate(descriptor.id)
      },
      t
    )
  }
  return [
    <SessionOptionSummaryRow
      key={descriptor.id}
      label={nativeChatSessionOptionLabel(descriptor, say)}
      value={
        descriptor.category === 'model' || (direct && descriptor.category !== 'thought_level')
          ? nativeChatModelPillLabel(descriptor, say)
          : mobileSessionOptionSummaryValue(descriptor, t)
      }
      subtitle={
        direct
          ? descriptor.description
          : sessionOptionDispatchUnconfirmed(descriptor)
            ? t(
                'chat.sessionOptionPickers.dispatchUnconfirmed',
                'Sent to the agent — not confirmed'
              )
            : undefined
      }
      disabled={disabled}
      onPress={
        isReadOnlySessionOptionValue(descriptor) ? undefined : () => onNavigate(descriptor.id)
      }
    />
  ]
}

export function MobileNativeChatOptionsHome({
  homeRows,
  locked,
  applyOption,
  onNavigate,
  showWorkingNotice,
  permission,
  invokeAction,
  context,
  closePicker
}: {
  homeRows: SessionOptionDescriptor[]
  locked: (descriptor: SessionOptionDescriptor) => boolean
  applyOption: (descriptor: SessionOptionDescriptor, value: SessionOptionValue) => void
  onNavigate: (page: string) => void
  showWorkingNotice: boolean
  permission: SessionOptionDescriptor | undefined
  invokeAction: (descriptor: SessionOptionDescriptor) => void
  context?: MobileNativeChatContext
  closePicker: () => void
}) {
  const t = useMobileTranslation()
  const colors = useMobileColors()
  const permissionDeferred = permission
    ? mobileDeferredPermissionSummary(permission, t)?.full
    : null
  const compact = context?.onCompact
  return (
    <>
      {homeRows.length > 0 ? (
        <ListGroup>
          {homeRows.flatMap((descriptor) =>
            optionRow(descriptor, locked, applyOption, onNavigate, t)
          )}
        </ListGroup>
      ) : null}
      {showWorkingNotice ? <SessionOptionLockCaption /> : null}
      {permission ? (
        <>
          <SectionHeader title={t('chat.sessionOptionPickers.permissions', 'Permissions')} />
          <ListGroup separatorInset={LIST_LEADING_INSET}>
            {descriptorRowElements(
              {
                descriptor: permission,
                disabled: locked(permission),
                onSetOption: (value) => applyOption(permission, value),
                onInvokeAction: () => invokeAction(permission),
                choiceLeading: (value: string) => permissionChoiceLeading(colors, value)
              },
              t
            )}
          </ListGroup>
          {permissionDeferred ? (
            <SessionOptionCaption>{permissionDeferred}</SessionOptionCaption>
          ) : null}
        </>
      ) : null}
      <MobileNativeChatContextSection
        usage={context?.usage ?? null}
        {...(compact
          ? {
              onCompact: () => {
                closePicker()
                compact()
              }
            }
          : {})}
      />
    </>
  )
}
