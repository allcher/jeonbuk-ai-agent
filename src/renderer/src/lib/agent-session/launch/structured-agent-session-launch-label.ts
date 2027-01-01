import type { AgentType } from '../../../../../shared/agent-status/contracts/agent-status-types'
import { teacherAgentName } from '@/jeonbuk-ui/teacher-words'
import { getAgentCatalog } from '@/lib/agent-catalog/agent-catalog'

export function structuredAgentLabel(agent: AgentType): string {
  const label = getAgentCatalog().find((entry) => entry.id === agent)?.label ?? agent
  return teacherAgentName(agent, label)
}
