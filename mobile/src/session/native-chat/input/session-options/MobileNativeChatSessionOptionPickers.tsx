import { MobileDirectAgents } from './MobileDirectAgents'
import { MobileDirectModelList } from './MobileDirectModelList'
import { MobileDirectParameters, type MobileDirectModel } from './MobileDirectParameters'
import { key, CHILD } from './mobile-direct-controls'
import { MobileNativeChatOptionsHome, DirectConfirmation } from './MobileNativeChatOptionHome'
import { useMobileDirectModels, type DirectTarget } from './use-mobile-direct-models'
import { useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Keyboard, Platform, View } from 'react-native'
import { Clock } from 'lucide-react-native'
import { BottomDrawer } from '../../../../components/bottom-drawer/BottomDrawer'
import { ListGroup, LIST_LEADING_INSET } from '../../../../components/list/ListGroup'
import { SheetHeader } from '../../../../components/nav-bar/SheetHeader'
import { translate } from '../../../../i18n/mobile-i18n'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import { useMoreModelsShown } from './use-more-models-shown'
import {
  MobileNativeChatModelSearchList,
  modelListNeedsSearch
} from './MobileNativeChatModelSearchList'
import {
  sessionOptionDispatchUnconfirmed,
  type SessionOptionDescriptor,
  type SessionOptionValue
} from '../../../../../../src/shared/native-chat/input/native-chat-session-options'
import {
  nativeChatModelPillLabel,
  nativeChatOptionValuesLabel,
  nativeChatSessionOptionDisabledReason,
  nativeChatSessionOptionLabel
} from '../../../../../../src/shared/native-chat/input/session-options/native-chat-session-option-labels'
import { mobileNativeChatSessionOptionSay } from './native-chat-session-option-copy'
import {
  mobileDeferredPermissionSummary,
  mobileEffectivePermissionValue,
  mobileReportedPermissionAccessibleValue,
  mobileSessionOptionSummaryValue
} from './mobile-native-chat-session-option-labels'
import {
  descriptorRowElements,
  ModelPill,
  SessionOptionCaption,
  SessionOptionLockCaption
} from './MobileNativeChatSessionOptionRows'
import { sortNativeChatSessionOptions } from '../../../../../../src/shared/native-chat/input/session-options/native-chat-session-option-snapshot'
import { AGENT_CHAT_PERMISSION_MODE_OPTION_ID } from '../../../../../../src/shared/agent-launch/permissions/agent-chat-permission-mode-option-id'
import {
  permissionChoiceColor,
  permissionChoiceLeading,
  permissionModeIcon
} from './mobile-native-chat-permission-mode-icons'
import type { MobileNativeChatSessionOptionsController } from './use-mobile-native-chat-session-options'
import { sessionOptionPickerStylesSheet as stylesSheet } from './mobile-native-chat-session-option-picker-styles'
import type { MobileNativeChatContext } from '../../composer/commands/MobileNativeChatContextUsage'
import { useMobileColors } from '../../../../theme/use-mobile-color-scheme'
import { useThemedStyles } from '../../../../theme/themed-styles'

export type MobileNativeChatPickerPresentation = { page: string | null; refocus: boolean }

/** The sheet's first page: every option at a glance. Other pages are a descriptor's id. */
const SESSION_OPTIONS_HOME = '\u0000options'

export type MobileNativeChatSessionOptionPickersProps = {
  directTarget?: DirectTarget
  directBlocked?: boolean
  controller: MobileNativeChatSessionOptionsController
  // Mid-turn terminal model commands would interleave with agent output.
  isWorking: boolean
  // Block applies during composer send: the host’s body/Enter delay could submit the setting as prompt text.
  sendInFlight?: boolean
}

type PresentationProps = {
  /** The sheet's title: the agent's name. */
  title?: string
  context?: MobileNativeChatContext
  presentation: MobileNativeChatPickerPresentation | null
  onNavigate: (page: string | null) => void
  onDrawerOpen: (page: string) => void
  onDrawerAfterClose?: () => void
}

export function MobileNativeChatSessionOptionPickers({
  controller,
  directTarget,
  directBlocked,
  isWorking,
  sendInFlight = false,
  title,
  context,
  presentation,
  onNavigate,
  onDrawerOpen,
  onDrawerAfterClose
}: MobileNativeChatSessionOptionPickersProps & PresentationProps): React.JSX.Element | null {
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const say = mobileNativeChatSessionOptionSay(t)
  const open = presentation?.page != null
  const wasOpen = useRef(false)
  useEffect(() => {
    if (open && !wasOpen.current) {
      controller.optionSurface?.demandModelCatalog?.()
    }
    wasOpen.current = open
  }, [open, controller.optionSurface])
  const { pendingId } = controller
  const goHome = (): void => onNavigate(SESSION_OPTIONS_HOME)
  const direct = useMobileDirectModels(
    directTarget,
    open,
    Boolean(directBlocked || isWorking || sendInFlight || pendingId !== null),
    goHome
  )
  const snapshot = [
    ...direct.controls,
    ...controller.snapshot.filter(
      (d) =>
        d.id !== 'interactionMode' &&
        !(direct.selected && d.category === 'model') &&
        !(direct.hideEffort && d.id === 'effort') &&
        !(direct.hideSpeed && (d.id === 'serviceTier' || d.id === 'fastMode'))
    )
  ]

  const hasControls = snapshot.some((descriptor) => descriptor.settable)
  const canOpen = !sendInFlight && pendingId === null && hasControls
  useEffect(() => {
    if (open && !hasControls) {
      onNavigate(null)
    }
  }, [open, hasControls, onNavigate])
  const model =
    (direct.selected ? direct.controls[0] : snapshot.find((d) => d.category === 'model')) ??
    direct.controls[0]
  const moreModels = useMoreModelsShown(model)
  const permission = snapshot.find((d) => d.id === AGENT_CHAT_PERMISSION_MODE_OPTION_ID)
  const homeView = hasControls && presentation?.page === SESSION_OPTIONS_HOME
  const activeDescriptor = hasControls
    ? snapshot.find((descriptor) => descriptor.id === presentation?.page)
    : undefined
  const directView = direct.controls.some(
    (d) => d === activeDescriptor && d.category !== 'thought_level'
  )
  const confirmation = directView ? direct.confirmation : undefined
  const [detail, setDetail] = useState<{ model: MobileDirectModel; chat: typeof direct.chat }>()
  const edit = directView && detail && detail.chat === direct.chat ? detail.model : undefined
  if (detail && (!directView || detail.chat !== direct.chat)) {
    setDetail(undefined)
  }
  const permissionView = !!activeDescriptor && activeDescriptor === permission
  // Decided on arriving at a page and kept through the close, so a listing landing mid-visit never swaps the sheet's layout.
  const page = presentation?.page ?? null
  const [searchLayout, setSearchLayout] = useState<{ page: string | null; search: boolean }>({
    page: null,
    search: false
  })
  if (page !== null && page !== searchLayout.page && (homeView || activeDescriptor !== undefined)) {
    setSearchLayout({
      page,
      search: !!activeDescriptor && activeDescriptor === model && modelListNeedsSearch(model)
    })
  }
  const searchSheet = !confirmation && !edit && (directView || searchLayout.search)
  // Permission mode and structured picks apply to the next send, so only the rest lock mid-turn.
  const locksMidTurn = (descriptor: SessionOptionDescriptor | undefined): boolean =>
    descriptor !== undefined &&
    descriptor !== permission &&
    descriptor.transport !== 'agent-session'
  const options = sortNativeChatSessionOptions(snapshot).filter(
    (descriptor) =>
      !direct.controls.includes(descriptor) && descriptor !== model && descriptor !== permission
  )
  const nativeModel = model && !direct.controls.includes(model) ? [model] : []
  const homeRows = [...direct.controls, ...nativeModel, ...options]
  const showWorkingNotice =
    isWorking && (homeView ? homeRows.some(locksMidTurn) : locksMidTurn(activeDescriptor))

  useEffect(() => {
    if (Platform.OS === 'ios' && showWorkingNotice) {
      // Queued announcements cannot be canceled when the picker closes or changes pages.
      AccessibilityInfo.announceForAccessibilityWithOptions(
        translate(
          'chat.sessionOptionPickers.workingAnnouncement',
          'Agent is working. Model settings unlock when this turn finishes.'
        ),
        { queue: false }
      )
    }
  }, [showWorkingNotice])

  if (!model && !permission && options.length === 0) {
    return null
  }
  const busy = pendingId !== null || sendInFlight || direct.saving
  const locked = (descriptor: SessionOptionDescriptor): boolean =>
    busy ||
    (direct.controls.includes(descriptor) && direct.disabled) ||
    (isWorking && locksMidTurn(descriptor))
  const reason = nativeChatSessionOptionDisabledReason(activeDescriptor?.disabledReason, say)
  // An Own chat looks like the mode its agent reports, as an explicit pick of that mode would.
  const permissionValue = mobileEffectivePermissionValue(permission)
  const permissionColor = permissionChoiceColor(colors, permissionValue)
  const permissionIcon = !model && permissionValue ? permissionModeIcon(permissionValue) : undefined
  const primary = model
    ? [nativeChatModelPillLabel(model, say), direct.summary].filter(Boolean).join(' · ')
    : mobileSessionOptionSummaryValue((permission ?? options[0])!, t)
  const permissionDeferred = permission
    ? mobileDeferredPermissionSummary(permission, t)?.full
    : null
  const permissionReported = mobileReportedPermissionAccessibleValue(permission, t)
  // The model pill names permission only to warn; a reported Full access also says it comes from the settings.
  const modelPermission = permissionDeferred ?? (permissionColor ? permissionReported : undefined)
  const secondary = (model && nativeChatOptionValuesLabel(options, say)) || null
  const modelValue = [primary, secondary, model && modelPermission].filter(Boolean).join(' ')

  const closePicker = (): void => onNavigate(null)
  const applyOption = (descriptor: SessionOptionDescriptor, value: SessionOptionValue): void => {
    if (direct.controls.includes(descriptor)) {
      direct.select(descriptor, value)
      return
    }
    // A permission report can match a new explicit pick while the saved intent is Own.
    if (
      descriptor !== permission &&
      descriptor.valueSource !== 'unknown' &&
      descriptor.valueSource !== 'default' &&
      descriptor.kind.type === 'select' &&
      (descriptor.fallbackModel ?? descriptor.kind.currentValue) === value
    ) {
      return
    }
    // Permission's write may wait behind agent startup, so its own page returns home at once.
    if (descriptor === permission && permissionView) {
      goHome()
    }
    void controller.setOption(descriptor.id, value).then((applied) => {
      if (applied && descriptor !== permission) {
        goHome()
      }
    })
  }
  const invokeAction = (descriptor: SessionOptionDescriptor): void => {
    void controller.invokeAction(descriptor.id).then((invoked) => {
      if (invoked) {
        closePicker()
      }
    })
  }

  return (
    <View style={styles.pillSlot}>
      <ModelPill
        primary={primary}
        warning={permissionColor !== undefined}
        icon={permissionIcon}
        leading={controller.heldPick ? Clock : undefined}
        accessibleName={
          model
            ? permissionColor && !modelPermission
              ? t(
                  'chat.sessionOptionPickers.modelFullAccessLabel',
                  'Model, {{value}}, full access',
                  {
                    value: modelValue
                  }
                )
              : t('chat.sessionOptionPickers.modelLabel', 'Model, {{value}}', { value: modelValue })
            : t('chat.sessionOptionPickers.permissionsLabel', 'Permissions, {{value}}', {
                value: permissionDeferred ?? permissionReported ?? primary
              })
        }
        disabled={!canOpen}
        onPress={() => {
          if (!canOpen) {
            return
          }
          onDrawerOpen(SESSION_OPTIONS_HOME)
          Keyboard.dismiss()
        }}
      />
      <BottomDrawer
        visible={homeView || activeDescriptor !== undefined}
        // Each page opens at its top, not at the last page's scroll.
        scrollResetKey={presentation?.page ?? null}
        // A searchable list holds its own scroll and keeps a fixed height, so the keyboard and filtering never resize it.
        fillAvailable={searchSheet}
        contentScrollable={!searchSheet}
        onClose={closePicker}
        onAfterClose={() => {
          moreModels.reset()
          setSearchLayout({ page: null, search: false })
          onDrawerAfterClose?.()
        }}
      >
        {homeView || activeDescriptor ? (
          <View style={[styles.sheet, searchSheet && styles.sheetFill]}>
            <View style={styles.header}>
              <SheetHeader
                title={
                  activeDescriptor
                    ? nativeChatSessionOptionLabel(activeDescriptor, say)
                    : (title ?? t('chat.sessionOptionPickers.title', 'Chat options'))
                }
                subtitle={
                  pendingId !== null || direct.saving
                    ? t('chat.sessionOptionPickers.applying', 'Applying…')
                    : controller.appliesOnAttach
                      ? t('chat.sessionOptionPickers.onAttach', 'Applies when the chat attaches')
                      : undefined
                }
                {...(activeDescriptor
                  ? {
                      onBack: {
                        label: t('common.back', 'Back'),
                        onPress:
                          confirmation?.cancel ?? (edit ? () => setDetail(undefined) : goHome)
                      }
                    }
                  : {})}
                trailing={{
                  label:
                    edit && !confirmation ? t('common.cancel', 'Cancel') : t('common.done', 'Done'),
                  onPress: closePicker
                }}
              />
            </View>
            <View style={styles.pageTop} />
            {homeView && directTarget ? (
              <MobileDirectAgents
                current={directTarget.agent}
                close={closePicker}
                disabled={busy || isWorking || !!directBlocked}
              />
            ) : null}
            {direct.notice ? <SessionOptionCaption>{direct.notice}</SessionOptionCaption> : null}
            {confirmation ? (
              <DirectConfirmation confirmation={confirmation} disabled={direct.disabled} />
            ) : directView && direct.chat && activeDescriptor ? (
              edit ? (
                <MobileDirectParameters
                  item={edit}
                  selected={direct.chat.selected}
                  disabled={direct.disabled}
                  onApply={(params) => direct.select(activeDescriptor, key(edit), params)}
                />
              ) : (
                <MobileDirectModelList
                  chat={direct.chat}
                  child={activeDescriptor.id === CHILD}
                  disabled={direct.disabled}
                  onSelect={(value) => direct.select(activeDescriptor, value)}
                  onEdit={(model) => setDetail({ model, chat: direct.chat })}
                />
              )
            ) : activeDescriptor ? (
              <>
                {searchSheet && activeDescriptor === model ? (
                  <MobileNativeChatModelSearchList
                    model={activeDescriptor}
                    disabled={locked(activeDescriptor)}
                    moreChoices={moreModels}
                    onSetOption={(value) => applyOption(activeDescriptor, value)}
                  />
                ) : (
                  <ListGroup separatorInset={permissionView ? LIST_LEADING_INSET : undefined}>
                    {descriptorRowElements(
                      {
                        descriptor: activeDescriptor,
                        disabled: locked(activeDescriptor),
                        onSetOption: (value) => applyOption(activeDescriptor, value),
                        onInvokeAction: () => invokeAction(activeDescriptor),
                        ...(activeDescriptor === model ? { moreChoices: moreModels } : {}),
                        ...(permissionView
                          ? {
                              choiceLeading: (value: string) =>
                                permissionChoiceLeading(colors, value)
                            }
                          : {})
                      },
                      t
                    )}
                  </ListGroup>
                )}
                {showWorkingNotice ? <SessionOptionLockCaption /> : null}
                {sessionOptionDispatchUnconfirmed(activeDescriptor) ? (
                  <SessionOptionCaption>
                    {t(
                      'chat.sessionOptionPickers.dispatchUnconfirmed',
                      'Sent to the agent — not confirmed'
                    )}
                  </SessionOptionCaption>
                ) : null}
                {permissionView && permissionDeferred ? (
                  <SessionOptionCaption>{permissionDeferred}</SessionOptionCaption>
                ) : null}
                {reason ? <SessionOptionCaption>{reason}</SessionOptionCaption> : null}
              </>
            ) : (
              <MobileNativeChatOptionsHome
                {...{
                  homeRows,
                  locked,
                  applyOption,
                  onNavigate,
                  showWorkingNotice,
                  permission,
                  invokeAction,
                  context,
                  closePicker
                }}
              />
            )}
          </View>
        ) : null}
      </BottomDrawer>
    </View>
  )
}
