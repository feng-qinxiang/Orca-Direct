import * as z from 'zod'
import { directEfforts } from './direct-profiles'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const model = lazyZodSchema(() =>
  z
    .string()
    .trim()
    .max(256)
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9_./:@+[\]-]*$/)
)
export const bindingSchema = lazyZodSchema(() => z.strictObject({ id: z.uuid(), model }))
export const chatBinding = lazyZodSchema(() =>
  bindingSchema.extend({
    effort: z.enum(directEfforts).optional(),
    context: z.number().int().positive().max(1_000_000_000).optional(),
    fast: z.boolean().optional(),
    subagent: bindingSchema.optional()
  })
)
export const directChangeSchema = lazyZodSchema(() =>
  z.strictObject({ expected: chatBinding.nullable(), choice: chatBinding.nullable() })
)
