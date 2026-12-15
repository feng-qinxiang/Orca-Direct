/** Keep a known subtotal, including zero, while flagging any omitted costs. */
export function addUsageCost(
  target: { estimatedCostUsd: number | null; hasUnpricedModels?: boolean },
  cost: number | null,
  incomplete = false
): void {
  target.hasUnpricedModels ||= incomplete || cost === null
  if (cost !== null) {
    target.estimatedCostUsd = (target.estimatedCostUsd ?? 0) + cost
  }
}
