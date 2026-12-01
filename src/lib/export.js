// Export every run. API keys never exist in the browser, so nothing here can leak them.
import { RUBRICS } from './scoring.js';

export function exportJson({ vacancy, settings, runs }) {
  const payload = {
    exportedAt: new Date().toISOString(),
    source: 'tools/ai-scoring-lab (workspace SPEC 07) — OpenAI prompt replica of stratis-motor-ai-automation-be-java @ b228f80',
    vacancy,
    settings: { openai: settings.openai, jev: settings.jev, runsPerCandidate: settings.runsPerCandidate, pricingPerMTok: settings.pricingPerMTok },
    runs,
  };
  download(`${baseName()}.json`, JSON.stringify(payload, null, 2), 'application/json');
}

export function exportCsv({ runs }) {
  const header = [
    'provider', 'model', 'vacancy_id', 'candidate_id', 'attempt', 'started_at', 'ok', 'error', 'latency_ms',
    'input_tokens', 'output_tokens', ...RUBRICS.map((r) => r.key), 'weighted_overall', 'category_from_weighted',
    'compared_score', 'compared_category', 'openai_returned_overall', 'openai_returned_category', 'jev_overall_fit', 'jev_overall_fit_category',
  ];
  const rows = runs.map((r) => [
    r.provider, r.model, r.vacancyId, r.candidateId, r.runIndex, r.startedAt, r.ok, r.error ?? '', r.latencyMs ?? '',
    r.usage?.inputTokens ?? 0, r.usage?.outputTokens ?? 0, ...RUBRICS.map((k) => r.rubric?.[k.key] ?? ''),
    r.weightedOverall ?? '', r.categoryFromWeighted ?? '', r.score ?? '', r.category ?? '',
    r.openai?.overall_score ?? '', r.openai?.category ?? '', r.jev?.overallFit ?? '', r.jev?.overallFitCategory ?? '',
  ]);
  const csv = [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
  download(`${baseName()}.csv`, `﻿${csv}`, 'text/csv;charset=utf-8');
}

function csvCell(value) {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function baseName() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `ai-scoring-lab-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}

function download(filename, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
