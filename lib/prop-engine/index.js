export const MODEL_VERSION = "weighted-context-mc-v1";
const finite = (v) => typeof v === "number" && Number.isFinite(v);
const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
const mean = (a) => a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;
const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? (s[Math.floor((s.length - 1) / 2)] + s[Math.floor(s.length / 2)]) / 2 : null;
};
export function seededRandom(seed = 12345) {
  let state = seed >>> 0;
  return () => {
    state += 0x6D2B79F5;
    let t = state;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
export function statKeyForType(type) {
  return ({
    threes: "threePointersMade", three_pointers: "threePointersMade",
    passing_yards: "passingYards", rushing_yards: "rushingYards",
    receiving_yards: "receivingYards", passing_touchdowns: "passingTouchdowns",
    rushing_touchdowns: "rushingTouchdowns", receiving_touchdowns: "receivingTouchdowns",
    home_runs: "homeRuns", strikeouts: "strikeoutsAsPitcher",
    strikeouts_pitcher: "strikeoutsAsPitcher", strikeouts_hitter: "strikeoutsAsHitter",
    innings_pitched: "inningsPitched",
  })[type] ?? type;
}
export function validLogs(logs, statKey, beforeDate) {
  return (Array.isArray(logs) ? logs : [])
    .filter((l) => l && finite(l[statKey]) && (!beforeDate || (l.gameDate && l.gameDate < beforeDate)))
    .sort((a, b) => String(b.gameDate ?? "").localeCompare(String(a.gameDate ?? "")));
}
export function weightedProjection(logs, statKey, context = {}) {
  const rows = validLogs(logs, statKey, context.gameDate).slice(0, 30);
  if (!rows.length) return { status: "insufficient_data", sampleSize: 0, mean: null, stdDev: null, warnings: ["No valid prior stats"] };
  const values = rows.map((l) => l[statKey]);
  const center = median(values);
  const mad = median(values.map((v) => Math.abs(v - center)));
  const typicalMinutes = median(rows.map((r) => r.minutesPlayed).filter((v) => finite(v) && v > 0));
  const weights = rows.map((r, i) => {
    // Low minutes are a downweighting signal, not proof of a blowout.
    const reducedMinutes = typicalMinutes > 0 && finite(r.minutesPlayed) && r.minutesPlayed < typicalMinutes * 0.6;
    const outlier = mad > 0 && Math.abs(r[statKey] - center) > 3 * 1.4826 * mad;
    return 2 ** (-i / 5) * (reducedMinutes ? 0.35 : 1) * (outlier ? 0.5 : 1);
  });
  const total = weights.reduce((s, w) => s + w, 0);
  const baseline = values.reduce((s, v, i) => s + v * weights[i], 0) / total;
  const variance = values.reduce((s, v, i) => s + weights[i] * (v - baseline) ** 2, 0) / total;
  const warnings = [];
  const ratio = (value, name) => {
    if (!finite(value) || value <= 0) { warnings.push(`${name} unavailable; neutral factor`); return 1; }
    return clamp(value, 0.8, 1.2);
  };
  const pace = ratio(context.paceFactor, "Pace");
  const defense = ratio(context.defenseFactor, "Positional defense");
  let rest = 1;
  if (finite(context.daysRest)) {
    // Conservative basketball heuristics; not calibrated claims.
    if (["NBA", "WNBA"].includes(context.sport)) rest = context.daysRest < 1 ? 0.95 : context.daysRest >= 2 ? 1.02 : 1;
  } else warnings.push("Rest unavailable; neutral factor");
  const split = rows.filter((r) => r.homeAway === context.homeAway);
  const venue = baseline > 0 && context.homeAway && split.length >= 3
    ? clamp(1 + (mean(split.map((r) => r[statKey])) / baseline - 1) * split.length / (split.length + 10), 0.9, 1.1)
    : 1;
  const factor = pace * defense * rest * venue;
  const effectiveSampleSize = total ** 2 / weights.reduce((s, w) => s + w * w, 0);
  return {
    status: rows.length < 5 ? "limited_data" : "ok",
    sampleSize: rows.length, effectiveSampleSize, baseline,
    mean: baseline * factor, stdDev: Math.sqrt(variance) * factor,
    factors: { pace, defense, rest, venue }, warnings,
  };
}
export function runPropSimulations({ mean: mu, stdDev, line, iterations = 10000, seed = 12345, discrete = true, nonNegative = true } = {}) {
  if (![mu, stdDev, line].every(finite) || stdDev < 0) return null;
  const count = finite(iterations) ? clamp(Math.floor(iterations), 1, 100000) : 10000;
  const random = seededRandom(seed);
  let over = 0, under = 0, push = 0, sum = 0;
  for (let i = 0; i < count; i++) {
    const z = Math.sqrt(-2 * Math.log(Math.max(Number.EPSILON, random()))) * Math.cos(2 * Math.PI * random());
    let value = mu + stdDev * z;
    if (nonNegative) value = Math.max(0, value);
    if (discrete) value = Math.round(value);
    sum += value;
    if (value > line) over++;
    else if (value < line) under++;
    else push++;
  }
  return {
    iterations: count, expectedValue: sum / count,
    overProbability: over / count * 100, underProbability: under / count * 100,
    pushProbability: push / count * 100,
    // Existing two-way UI expects complementary probabilities: condition on no push.
    conditionalOverProbability: over + under ? over / (over + under) * 100 : 50,
    conditionalUnderProbability: over + under ? under / (over + under) * 100 : 50,
  };
}
export function predictProp(logs, statKey, line, context = {}) {
  const projection = weightedProjection(logs, statKey, context);
  const simulation = runPropSimulations({
    mean: projection.mean, stdDev: projection.stdDev, line,
    discrete: statKey !== "inningsPitched",
    nonNegative: !["passingYards", "rushingYards", "receivingYards", "plusMinus"].includes(statKey),
  });
  const edge = simulation ? Math.max(simulation.conditionalOverProbability, simulation.conditionalUnderProbability) : 50;
  return { ...projection, simulation, modelVersion: MODEL_VERSION,
    confidence: projection.sampleSize >= 15 && projection.effectiveSampleSize >= 8 && edge >= 70 ? "HIGH"
      : projection.sampleSize >= 8 && edge >= 60 ? "MEDIUM" : "LOW" };
}

/** Uses only pre-game observations. Position rates are per minute, shrunk toward league mean. */
export function buildContext({ player, game, logs = [], leagueLogs = [] }, statKey) {
  if (!game) return { sport: player?.sport };
  const prior = logs.filter((l) => l.gameDate < game.date).sort((a, b) => b.gameDate.localeCompare(a.gameDate));
  const homeAway = player.team === game.homeTeam ? "home" : player.team === game.awayTeam ? "away" : undefined;
  const opponent = homeAway === "home" ? game.awayTeam : homeAway === "away" ? game.homeTeam : undefined;
  const context = { sport: player.sport, gameDate: game.date, homeAway,
    daysRest: prior.length ? Math.max(0, Math.floor((Date.parse(game.date) - Date.parse(prior[0].gameDate)) / 86400000) - 1) : undefined };
  if (!["NBA", "WNBA"].includes(player.sport)) return context;
  const history = leagueLogs.filter((l) => l.gameDate < game.date && l.minutesPlayed > 0);
  const position = history.filter((l) => l.position === player.position && finite(l[statKey]));
  const allowed = position.filter((l) => l.opponent === opponent);
  const rate = (rs) => rs.reduce((s, l) => s + l[statKey], 0) / rs.reduce((s, l) => s + l.minutesPlayed, 0);
  if (position.length >= 20 && allowed.length >= 5 && rate(position) > 0) {
    context.defenseFactor = 1 + (rate(allowed) / rate(position) - 1) * allowed.length / (allowed.length + 15);
  }
  const groups = new Map();
  for (const l of history) {
    if (![l.fieldGoalAttempts, l.offensiveRebounds, l.turnovers, l.freeThrowAttempts].every(finite)) continue;
    const key = `${l.gameId}:${l.opponent}`;
    const group = groups.get(key) ?? { minutes: 0, possessions: 0, count: 0, opponent: l.opponent };
    group.minutes += l.minutesPlayed;
    group.possessions += l.fieldGoalAttempts - l.offensiveRebounds + l.turnovers + 0.44 * l.freeThrowAttempts;
    group.count++;
    groups.set(key, group);
  }
  const duration = player.sport === "WNBA" ? 40 : 48;
  const samples = [...groups.values()].filter((g) => g.count >= 5 && g.minutes >= duration * 5 * 0.95 && g.possessions > 0)
    .map((g) => ({ ...g, pace: g.possessions / (g.minutes / 5) * duration }));
  const teamPace = (team) => samples.filter((g) => g.opponent === team).map((g) => g.pace);
  const own = teamPace(player.team), opp = teamPace(opponent);
  if (samples.length >= 10 && own.length >= 3 && opp.length >= 3) {
    context.paceFactor = ((mean(own) + mean(opp)) / 2) / mean(samples.map((g) => g.pace));
    // Rates allowed already reflect pace: avoid counting it twice.
    if (context.defenseFactor) context.defenseFactor /= mean(opp) / mean(samples.map((g) => g.pace));
  }
  return context;
}
