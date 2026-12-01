// Pure summaries for the duplicates lab. A "decision" is a talentId (duplicate of that record) or null (new candidate).
import { openaiCost, jevCost } from './dedup.js';

export const METHODS = ['java', 'jev', 'openai'];

const mode = (values) => {
  const counts = new Map();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best = null;
  let n = -1;
  for (const [v, c] of counts) if (c > n) [best, n] = [v, c];
  return { value: best, share: values.length ? n / values.length : 0 };
};

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function verdict(decision, expected) {
  if (decision === undefined) return 'pending';
  if (decision === expected) return 'ok';
  if (decision != null && expected == null) return 'fp';
  if (decision == null && expected != null) return 'fn';
  return 'wrong'; // duplicate of a different record
}

// One row per case with each method's (modal) decision and the raw runs behind it.
export function perCase({ cases, java, runs }) {
  return cases.map((c) => {
    const row = { case: c, java: java[c.id] ?? null, methods: {} };
    row.methods.java = row.java ? { decision: row.java.duplicateId, stable: 1, runs: [], failed: 0 } : { decision: undefined };
    for (const provider of ['jev', 'openai']) {
      const all = runs.filter((r) => r.provider === provider && r.caseId === c.id);
      const ok = all.filter((r) => r.ok);
      const m = mode(ok.map((r) => r.duplicateId));
      const entry = { runs: all, failed: all.length - ok.length, decision: ok.length ? m.value : undefined, stable: m.share };
      if (provider === 'jev' && ok.length) {
        // Same-person probability for the record the CV really belongs to, or the highest one when it's a new person.
        const target = c.expected.person;
        const probs = ok.flatMap((r) => r.answers.filter((a) => (target == null ? true : a.talentId === target)).map((a) => a.person));
        entry.person = probs.length ? (target == null ? Math.max(...probs) : mean(probs)) : null;
        entry.review = mode(ok.map((r) => r.reviewId)).value;
        entry.called = ok.some((r) => r.called);
      }
      if (provider === 'openai' && ok.length) entry.extracted = ok[0].extracted;
      row.methods[provider] = entry;
    }
    for (const id of METHODS) row.methods[id].verdict = verdict(row.methods[id].decision, c.expected.rule);
    return row;
  });
}

export function summarize({ rows, runs, attempts }) {
  const out = {};
  for (const id of METHODS) {
    const decided = rows.filter((r) => r.methods[id].decision !== undefined);
    const count = (v) => decided.filter((r) => r.methods[id].verdict === v).length;
    const providerRuns = runs.filter((r) => r.provider === id);
    const okRuns = providerRuns.filter((r) => r.ok);
    let cost = null;
    let latency = null;
    let calls = 0;
    if (id === 'java') {
      cost = decided.length ? 0 : null;
      latency = mean(decided.map((r) => r.java.latencyMs));
    } else {
      const called = providerRuns.filter((r) => r.ok === false || r.called !== false);
      calls = called.length;
      cost = providerRuns.length ? providerRuns.reduce((s, r) => s + (id === 'openai' ? openaiCost(r.usage) : jevCost(r.usage)), 0) : null;
      latency = mean(called.filter((r) => typeof r.latencyMs === 'number').map((r) => r.latencyMs));
    }
    // CVs processed = cases × attempts (Jev's skipped attempts count as CVs that needed no call).
    const cvs = id === 'java' ? decided.length : decided.length * attempts;
    out[id] = {
      decided: decided.length,
      ok: count('ok'),
      fp: count('fp'),
      fn: count('fn'),
      wrong: count('wrong'),
      unstable: decided.filter((r) => r.methods[id].stable < 1).length,
      failed: providerRuns.length - okRuns.length,
      calls,
      latency,
      cost,
      costPerCv: cost != null && cvs ? cost / cvs : null,
      callCostAvg: id !== 'java' && calls ? cost / calls : null,
    };
  }
  return out;
}

/**
 * Cost and processing time per `total` CVs for each flow, given the share of duplicates.
 *   actual → every CV is extracted (SED-1565's rule runs after the extraction)
 *   java   → duplicates are caught before the extraction at no cost
 *   jev    → Jev is asked for the CVs whose email already exists (assumed = the duplicates), the rest are extracted
 * Assumes every duplicate is caught; the accuracy table shows how true that is.
 */
export function project({ total = 1000, dupRate, extraction, jev }) {
  if (!extraction) return null;
  const dups = total * dupRate;
  const rest = total - dups;
  const flow = (checkCost, checkMs, extracted) => ({
    cost: checkCost + extracted * extraction.cost,
    hours: (checkMs + extracted * extraction.latency) / 3_600_000,
    extracted,
  });
  return {
    actual: flow(0, 0, total),
    java: flow(0, 0, rest),
    jev: jev ? flow(dups * jev.cost, dups * jev.latency, rest) : null,
  };
}
