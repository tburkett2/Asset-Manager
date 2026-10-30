// Reviewed, event-scoped identities, never fuzzy aliases or cross-provider IDs.
const text = (v) => typeof v === "string" && v.trim().length > 0;
const id = (v) => Number.isInteger(v) && v > 0;
const timestamp = (v) => typeof v === "string" && Number.isFinite(Date.parse(v));
const sameTime = (a, b) => Number.isFinite(Date.parse(a)) && Date.parse(a) === Date.parse(b);

export function validateMappings(manifest) {
  if (!manifest || manifest.version !== 1 || !Array.isArray(manifest.players) || !Array.isArray(manifest.events)) {
    throw new Error("Quote mappings require version: 1 and players/events arrays");
  }
  const ids = new Set();
  for (const kind of ["players", "events"]) {
    for (const m of manifest[kind]) {
      if (!m || !["id", "source", "sport", "eventId", "evidence", "verifiedBy"].every((k) => text(m[k])) ||
        !timestamp(m.verifiedAt) || !id(m.localId) || ids.has(m.id)) {
        throw new Error("Each quote mapping needs a unique id, provider/sport/event identity, localId, evidence, verifiedBy and verifiedAt");
      }
      ids.add(m.id);
      if (kind === "players" && (!text(m.playerName) || !text(m.localName))) {
        throw new Error(`Player mapping ${m.id} needs archived playerName and expected localName`);
      }
      if (kind === "events" && (!["homeTeam", "awayTeam", "localHomeTeam", "localAwayTeam"].every((k) => text(m[k])) ||
        !timestamp(m.commenceTime) || !/^\d{4}-\d{2}-\d{2}$/.test(m.localDate) ||
        !Number.isFinite(Date.parse(m.localDate)) ||
        !(m.localStartTime === null || timestamp(m.localStartTime)))) {
        throw new Error(`Event mapping ${m.id} needs archived teams/start and expected local teams/date/start (null allowed)`);
      }
    }
  }
  return manifest;
}

function exact(ids) {
  const candidates = [...new Set(ids ?? [])];
  return { id: candidates.length === 1 ? candidates[0] : null,
    reason: candidates.length === 1 ? "exact" : candidates.length ? "ambiguous_exact" : "unmatched",
    candidates };
}

function resolve(row, kind, mappings, targets) {
  const baseline = exact(kind === "players" ? row.player_ids : row.game_ids);
  const matches = mappings.filter((m) => m.source === row.source && m.sport === row.sport &&
    m.eventId === row.event_id && (kind !== "players" || m.playerName === row.player_name));
  if (!matches.length) return { ...baseline, before: baseline };
  const mappingIds = matches.map((m) => m.id);
  const fail = (reason) => ({ id: null, reason, mappingIds, before: baseline, candidates: baseline.candidates });
  // Even identical duplicate mappings require human resolution, not array-order precedence.
  if (matches.length !== 1) return fail("ambiguous_mapping");
  const m = matches[0];
  const target = targets.find((t) => t.id === m.localId && t.sport === m.sport);
  if (!target) return fail("missing_mapping_target");
  if (kind === "players") {
    if (target.name !== m.localName) return fail("stale_mapping_target");
  } else {
    if (row.home_team !== m.homeTeam || row.away_team !== m.awayTeam ||
      !sameTime(row.commence_time, m.commenceTime)) return fail("archived_identity_conflict");
    const date = target.date instanceof Date ? target.date.toISOString().slice(0, 10) : target.date;
    if (target.home_team !== m.localHomeTeam || target.away_team !== m.localAwayTeam || date !== m.localDate ||
      !(m.localStartTime === null ? target.start_time == null : sameTime(target.start_time, m.localStartTime))) {
      return fail("stale_mapping_target");
    }
  }
  // Mappings can resolve ambiguity only to a candidate, never silently contradict exact evidence.
  if (baseline.candidates.length && !baseline.candidates.includes(m.localId)) return fail("exact_mapping_conflict");
  return { id: m.localId, reason: "verified_mapping", mappingIds, before: baseline,
    candidates: baseline.candidates, localName: kind === "players" ? target.name : undefined };
}

export function reconcileArchivedRow(row, mappings, targets) {
  return {
    player: resolve(row, "players", mappings.players, targets.players),
    event: resolve(row, "events", mappings.events, targets.events),
  };
}

export function summarizeReconciliation(lines) {
  const report = { total: lines.length, before: 0, after: 0, gained: 0, lost: 0, reasons: {} };
  for (const line of lines) {
    const r = line.reconciliation;
    if (!r) throw new Error("Coverage requires reconciled archive rows");
    const before = r.player.before.id != null && r.event.before.id != null;
    const after = line.playerId != null && line.gameId != null;
    report.before += Number(before);
    report.after += Number(after);
    report.gained += Number(!before && after);
    report.lost += Number(before && !after);
    for (const kind of ["player", "event"]) {
      const key = `${kind}:${r[kind].reason}`;
      report.reasons[key] = (report.reasons[key] ?? 0) + 1;
    }
  }
  return report;
}
