import { ListGroup, ListRow } from '../../../../components/list/ListGroup'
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
  SessionOptionCaption
} from './MobileNativeChatSessionOptionRows'
import { mobileNativeChatSessionOptionSay } from './native-chat-session-option-copy'
import { mobileSessionOptionSummaryValue } from './mobile-native-chat-session-option-labels'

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
export function optionRow(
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
        descriptor.category === 'model' || direct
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
