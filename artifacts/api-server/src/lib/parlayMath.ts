export function selectedSideProbability(overProbability: number, underProbability: number, pick: string): number {
  const rawProbability = pick.toLowerCase() === "under" ? underProbability : overProbability;
  const probability = Number(rawProbability);
  return Number.isFinite(probability) ? Math.max(0, Math.min(100, probability)) : 50;
}

export function selectedSideHitRate(
  recentValues: number[],
  lineNumber: number,
  pick: string,
  fallbackOverHitRate: number,
): number {
  if (recentValues.length === 0) {
    const safeFallback = Number.isFinite(fallbackOverHitRate)
      ? Math.max(0, Math.min(1, fallbackOverHitRate))
      : 0.5;
    return pick.toLowerCase() === "under" ? 1 - safeFallback : safeFallback;
  }
  const hits = recentValues.filter(value => pick.toLowerCase() === "under"
    ? value < lineNumber
    : value > lineNumber).length;
  return hits / recentValues.length;
}

export function estimateCombinedSuccessProbability(probabilities: number[]): number {
  const combined = probabilities.reduce(
    (product, probability) => {
      const safeProbability = Number.isFinite(probability)
        ? Math.max(0, Math.min(100, probability))
        : 50;
      return product * (safeProbability / 100);
    },
    1,
  );
  return Math.round(combined * 1000) / 10;
}

export function isValidCustomParlayLine(lineNumber: number): boolean {
  return Number.isFinite(lineNumber) &&
    lineNumber >= 1 &&
    lineNumber <= 75 &&
    Number.isInteger(lineNumber * 2);
}
