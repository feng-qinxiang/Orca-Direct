import { RealComposer } from '@/components/native-chat/tools/tasks/dock/worker-dock-stack-fixture'
import { ConfirmationDialogContext } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { NativeChatDirectProviderPicker } from '@/components/native-chat/pane/dock/NativeChatDirectProviderPicker'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import { DirectProfilesSection } from './DirectProfilesSection'
import type { DirectState } from '../../../../../shared/agent-accounts/direct-profiles'

const state: DirectState = {
  profiles: [
    {
      id: 'north',
      name: 'North',
      baseUrl: 'https://north.example/v1',
      auth: 'bearer',
      agents: ['claude', 'codex', 'opencode'],
      models: ['writer', 'coder']
    },
    {
      id: 'south',
      name: 'South',
      baseUrl: 'https://south.example/v1',
      auth: 'bearer',
      agents: ['codex', 'claude'],
      chatCompletions: true,
      models: ['fast', 'large']
    }
  ],
  bindings: { claude: { id: 'north', model: 'writer' }, codex: { id: 'south', model: 'fast' } }
}
const list = async () => state
export const providers = defineFixture({
  width: 640,
  render: () => (
    <DirectProfilesSection
      api={{
        list,
        setEnabled: list,
        reorder: list,
        save: list,
        select: list,
        selectTask: list,
        polish: async () => null,
        remove: list,
        models: async () => [],
        probe: async () => ({ status: 'ok', ms: 210 })
      }}
    />
  )
})

const cancel = async () => false
export const conversation = defineFixture({
  width: 430,
  render: () => (
    <ConfirmationDialogContext.Provider value={cancel}>
      <NativeChatDirectProviderPicker
        api={{
          chat: async () => ({
            profiles: state.profiles,
            selected: { id: 'north', model: 'writer', subagent: state.bindings.codex }
          })
        }}
        sessionId="example-chat"
        agent="claude"
        working={false}
        visible
      >
        <RealComposer />
      </NativeChatDirectProviderPicker>
    </ConfirmationDialogContext.Provider>
  )
})
