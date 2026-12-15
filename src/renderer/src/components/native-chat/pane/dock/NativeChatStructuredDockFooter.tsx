import type { RefObject } from 'react'
import { BotServerOutageCard } from '@/components/bots/BotServerOutageCard'
import { structuredAgentSessionDraftScopeKey } from '@/components/native-chat/drafts/native-chat-draft-scope'
import { NativeChatComposer } from '../../composer/NativeChatComposer'
import type { NativeChatComposerHandle } from '../../composer/native-chat-composer-types'
import { NativeChatInstallSlot } from '../../host-access/NativeChatInstallSlot'
import type { NativeChatStructuredViewProps } from '../../native-chat-view-types'
import { NativeChatDockStandaloneJoinedCardSlot } from './native-chat-dock-joined-card'
import { NativeChatDirectProviderPicker } from './NativeChatDirectProviderPicker'
import { directAgentIds } from '../../../../../../shared/agent-accounts/direct-profiles'

type ComposerProps = Parameters<typeof NativeChatComposer>[0]

/** Bottom of a structured chat's dock: standalone joined card (when no joinable surface is shown),
 *  bot server outage recovery, agent install slot, and the chat composer. */
export function NativeChatStructuredDockFooter({
  pane,
  paneKey,
  composerRef,
  composerShown,
  botServerDown,
  hostOutage,
  install,
  setupFailedInCard,
  composerStopControls,
  hasQueuedMessages,
  steerHead,
  transport,
  notices,
  messages
}: {
  pane: Omit<NativeChatStructuredViewProps, 'mode'>
  paneKey: string
  composerRef: RefObject<NativeChatComposerHandle | null>
  composerShown: boolean
  botServerDown: boolean
  hostOutage: Parameters<typeof BotServerOutageCard>[0]['outage'] | null
  install: Parameters<typeof NativeChatInstallSlot>[0]['install'] & {
    unavailableHint?: string
  }
  setupFailedInCard: boolean
  composerStopControls: Partial<ComposerProps>
  hasQueuedMessages: boolean
  steerHead: ComposerProps['steerHead']
  transport: ComposerProps['structuredTransport']
  notices: ComposerProps['notices']
  messages: NonNullable<ComposerProps['recallSource']>['messages']
}): React.JSX.Element {
  const agent = directAgentIds.find((id) => id === pane.agent)
  const api = window.api?.directProfiles
  const composer = composerShown ? (
    <NativeChatComposer
      ref={composerRef}
      terminalTabId={pane.tabId}
      paneKey={paneKey}
      draftScopeKey={structuredAgentSessionDraftScopeKey(pane.sessionId)}
      targetPtyId={null}
      agent={pane.agent}
      {...composerStopControls}
      unavailableHint={install.unavailableHint}
      steerHead={steerHead}
      structuredTransport={transport}
      notices={notices}
      recallSource={{ messages, withoutImageMarkers: true }}
    />
  ) : null
  return (
    <>
      <NativeChatDockStandaloneJoinedCardSlot />
      {botServerDown && hostOutage ? (
        <BotServerOutageCard key={hostOutage.environmentId} outage={hostOutage} />
      ) : null}
      {composerShown && <NativeChatInstallSlot install={install} inCard={setupFailedInCard} />}
      {composer && agent && api && pane.target.kind === 'local' && !transport?.sessionPending ? (
        <NativeChatDirectProviderPicker
          key={`${pane.sessionId}:${agent}`}
          api={api}
          sessionId={pane.sessionId}
          agent={agent}
          working={Boolean(composerStopControls.isWorking)}
          queued={hasQueuedMessages}
          visible={pane.isVisible}
        >
          {composer}
        </NativeChatDirectProviderPicker>
      ) : (
        composer
      )}
    </>
  )
}
