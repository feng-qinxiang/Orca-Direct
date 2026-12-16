import { createContext, useContext, useState } from 'react'
import type { DirectAgent } from '../../../../../../src/shared/agent-accounts/direct-profiles'
import {
  directAgentIds,
  directAgents
} from '../../../../../../src/shared/agent-accounts/direct-profiles'
import { MobileSegmentedControl } from '../../../../components/controls/MobileSegmentedControl'
import { MobileAgentIcon } from '../../../../components/icons/MobileAgentIcon'
import { ListGroup, ListRow } from '../../../../components/list/ListGroup'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import { spacing } from '../../../../theme/mobile-theme'
import type { MobileNewTabAgentOption } from '../../../agent-launch/mobile-new-tab-agent-options'

export const MobileDirectAgentsContext = createContext<{
  agents: readonly MobileNewTabAgentOption[]
  launch: (agent: DirectAgent) => void
} | null>(null)

export function MobileDirectAgents({
  current,
  close,
  disabled
}: {
  current: DirectAgent
  close: () => void
  disabled: boolean
}) {
  const t = useMobileTranslation()
  const tools = useContext(MobileDirectAgentsContext)
  const [next, setNext] = useState<DirectAgent>()
  if (!tools) {
    return null
  }
  const agents = directAgentIds.filter(
    (id) => id === current || tools.agents.some((a) => a.agent === id && !a.cliOnly)
  )
  if (agents.length <= 1) {
    return null
  }
  return (
    <>
      <MobileSegmentedControl
        segments={agents.map((value) => ({
          value,
          label: directAgents[value].label,
          leading: <MobileAgentIcon agentId={value} size={16} />
        }))}
        selected={current}
        onSelect={(value) => setNext(value === current ? undefined : value)}
        largeTargets
        onSheet
        scrollWhenCrowded
        disabled={disabled}
        style={{ marginBottom: spacing.md }}
      />
      {next && agents.includes(next) && next !== current ? (
        <ListGroup style={{ marginBottom: spacing.md }}>
          <ListRow
            title={t('chat.direct.start', 'Start a new {{agent}} session', {
              agent: directAgents[next].label
            })}
            subtitle={t(
              'chat.direct.keep',
              'The current chat stays open. Its messages will not be copied.'
            )}
            onPress={() => {
              close()
              tools.launch(next)
            }}
            disabled={disabled}
            accent
          />
          <ListRow title={t('common.cancel', 'Cancel')} onPress={() => setNext(undefined)} />
        </ListGroup>
      ) : null}
    </>
  )
}
