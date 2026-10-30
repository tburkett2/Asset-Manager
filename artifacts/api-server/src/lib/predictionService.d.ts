import type { Prediction } from "@workspace/prop-engine";
export function preparePrediction(playerId: number): Promise<(statKey: string, line: number) => Prediction>;
