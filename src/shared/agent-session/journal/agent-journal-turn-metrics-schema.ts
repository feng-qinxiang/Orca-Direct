import * as z from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

export const turnMetricsFields = {
  outputTokens: lazyZodSchema(() => z.number().int().positive().optional()),
  metrics: lazyZodSchema(() => {
    const count = z.number().int().nonnegative().optional()
    return z
      .object({
        model: z.string().max(512).optional(),
        provider: z.string().max(256).optional(),
        effort: z.string().max(64).optional(),
        firstTextAt: count,
        apiMs: count,
        inputTokens: count,
        cachedTokens: count,
        cacheWriteTokens: count,
        estimatedUsd: z.number().finite().nonnegative().optional()
      })
      .optional()
  })
}
