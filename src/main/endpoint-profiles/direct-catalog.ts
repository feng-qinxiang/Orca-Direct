import { z } from 'zod'
import type { DirectModelInfo } from '../../shared/agent-accounts/direct-profiles'
import { model } from './direct-store'

function declared(value: unknown, choices: unknown, name: string) {
  if (typeof value === 'boolean') {
    return value
  }
  return Array.isArray(choices) && choices.includes(name) ? true : undefined
}

export function directCatalog(data: unknown, key: string): DirectModelInfo[] {
  const rows = z.array(z.record(z.string(), z.unknown())).parse(data)
  const contextLimit = z.number().int().positive().max(1_000_000_000)
  const found = new Map<string, DirectModelInfo>()
  for (const row of rows) {
    const id = model.safeParse(
      row.id ?? (typeof row.name === 'string' && row.name.replace(/^models\//, ''))
    )
    if (!id.success || id.data.includes(key) || found.has(id.data)) {
      continue
    }
    const architecture = row.architecture
    const inputs =
      architecture && typeof architecture === 'object' && 'input_modalities' in architecture
        ? architecture.input_modalities
        : row.input_modalities
    const context = contextLimit.safeParse(
      row.context_length ?? row.context_window ?? row.max_input_tokens ?? row.inputTokenLimit
    ).data
    const images = declared(row.supports_vision ?? row.supports_image_input, inputs, 'image')
    const tools = declared(
      row.supports_tool_calling ?? row.supports_tools,
      row.supported_parameters,
      'tools'
    )
    const reported =
      context || images !== undefined || tools !== undefined
        ? { context, images, tools }
        : undefined
    found.set(id.data, { model: id.data, reported })
    if (found.size > 2048) {
      throw new Error('Too many models')
    }
  }
  if (!found.size) {
    throw new Error('No models')
  }
  return [...found.keys()].sort().map((id) => found.get(id)!)
}
