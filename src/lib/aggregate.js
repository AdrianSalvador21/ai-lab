// Turns raw run records into what the screens show. Failed runs never enter the statistics.
// For each provider, the "score" and "category" compared are:
//   - Jev:    the weighted overall computed from its five rubric scores (40/25/20/10/5)
//   - OpenAI: depends on `basis`
//       'weighted' → its five rubrics recomputed with the same weights (like-for-like with Jev)
//       'motor'    → the overall_score / category it returns, which is what the motor stores today
import { RUBRICS, describe, mode, estimateCost } from './scoring.js';
import { buildVerdict, buildKpis, candidateNote, candidateExplanation } from './insights.js';

const PRICE_KEYS = { openai: ['openaiIn', 'openaiOut'], jev: ['jevIn', 'jevOut'] };

export function aggregate({ runs: rawRuns, candidates, providerIds: planIds, pricing, attempts = 0, basis = 'weighted' }) {
  const runs = basis === 'weighted' ? rawRuns.map(withWeightedScore) : rawRuns;
  // Same order as the screens (Jev, then OpenAI) so sentences and columns read alike.
  const providerIds = ['jev', 'openai'].filter((id) => planIds.includes(id));
  const perCandidate = candidates.map((candidate) => {
    const byProvider = {};
    for (const id of providerIds) {
      const mine = runs.filter((r) => r.provider === id && r.candidateId === candidate.id).sort((x, y) => x.runIndex - y.runIndex);
      byProvider[id] = summarizeCandidate(mine);
    }
    const item = { candidate, byProvider, status: candidateStatus(byProvider, providerIds) };
    return { ...item, note: candidateNote(item, providerIds), explanation: candidateExplanation(item, providerIds) };
  });

  const providers = {};
  for (const id of providerIds) {
    const mine = runs.filter((r) => r.provider === id);
    const ok = mine.filter((r) => r.ok);
    const inputTokens = sum(mine.map((r) => r.usage?.inputTokens ?? 0));
    const outputTokens = sum(mine.map((r) => r.usage?.outputTokens ?? 0));
    const [inKey, outKey] = PRICE_KEYS[id];
    const cands = perCandidate.map((c) => c.byProvider[id]).filter((s) => s.okCount > 0);
    const modalHits = sum(cands.map((s) => s.categoryMode?.count ?? 0));
    const categorised = sum(cands.map((s) => s.categoryMode?.n ?? 0));
    const sds = cands.map((s) => s.score?.sd).filter((v) => typeof v === 'number');
    providers[id] = {
      id,
      okCount: ok.length,
      failCount: mine.length - ok.length,
      total: mine.length,
      latency: describe(ok.map((r) => r.latencyMs)),
      inputTokens,
      outputTokens,
      cost: estimateCost(inputTokens, outputTokens, pricing[inKey], pricing[outKey]),
      categoryStability: categorised ? modalHits / categorised : null,
      meanSd: sds.length ? sds.reduce((a, b) => a + b, 0) / sds.length : null,
      errors: mine.filter((r) => !r.ok).map((r) => r.error),
    };
  }

  const both = providerIds.length === 2;
  const counts = {
    all: perCandidate.length,
    match: perCandidate.filter((c) => c.status === 'match').length,
    mismatch: perCandidate.filter((c) => c.status === 'mismatch').length,
  };

  return {
    basis,
    perCandidate,
    providers,
    counts,
    ranking: both ? ranking(perCandidate, providerIds) : null,
    verdict: buildVerdict({ providers, providerIds, perCandidate, counts, attempts }),
    kpis: buildKpis({ providers, providerIds }),
  };
}

function withWeightedScore(run) {
  if (run.provider !== 'openai' || !run.ok) return run;
  return { ...run, score: run.weightedOverall, category: run.categoryFromWeighted };
}

function summarizeCandidate(runs) {
  const ok = runs.filter((r) => r.ok);
  const rubric = {};
  for (const { key } of RUBRICS) rubric[key] = describe(ok.map((r) => r.rubric?.[key]));
  const confidence = {};
  if (ok.some((r) => r.jev)) {
    for (const key of [...RUBRICS.map((r) => r.key), 'overall_fit']) {
      const values = ok.map((r) => r.jev?.confidence?.[key]).filter((v) => typeof v === 'number');
      confidence[key] = values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
    }
  }
  const first = ok.find((r) => r.openai);
  return {
    runs,
    okCount: ok.length,
    failCount: runs.length - ok.length,
    score: describe(ok.map((r) => r.score)),
    weighted: describe(ok.map((r) => r.weightedOverall)),
    fit: describe(ok.map((r) => r.jev?.overallFit)),
    rubric,
    categoryMode: mode(ok.map((r) => r.category)),
    weightedCategoryMode: mode(ok.map((r) => r.categoryFromWeighted)),
    fitCategoryMode: mode(ok.map((r) => r.jev?.overallFitCategory)),
    confidence,
    firstAnalysis: first ? first.openai : null,
    errors: runs.filter((r) => !r.ok).map((r) => ({ runIndex: r.runIndex, error: r.error })),
  };
}

// match / mismatch need both providers; otherwise single / pending / failed.
function candidateStatus(byProvider, providerIds) {
  const summaries = providerIds.map((id) => byProvider[id]);
  if (summaries.every((s) => s.runs.length === 0)) return 'pending';
  if (summaries.some((s) => s.runs.length > 0 && s.okCount === 0)) return 'failed';
  if (summaries.some((s) => s.okCount === 0)) return 'pending';
  if (providerIds.length < 2) return 'single';
  const [a, b] = summaries.map((s) => s.categoryMode?.value);
  return a && a === b ? 'match' : 'mismatch';
}

function ranking(perCandidate, providerIds) {
  const orders = {};
  for (const id of providerIds) {
    orders[id] = perCandidate
      .filter((c) => c.byProvider[id].score)
      .sort((x, y) => y.byProvider[id].score.mean - x.byProvider[id].score.mean)
      .map((c) => c.candidate.id);
  }
  const [a, b] = providerIds.map((id) => orders[id]);
  const disagreements = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) disagreements.push(i + 1);
  return { orders, disagreements };
}

function sum(xs) {
  return xs.reduce((a, b) => a + b, 0);
}
