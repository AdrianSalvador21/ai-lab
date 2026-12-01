// Past duplicates-lab results, kept in this browser's localStorage (per viewer; nothing leaves the machine).
// Every access is wrapped: storage can be blocked or full, and the lab must keep working without it.
import { DEDUP_BASE, DEDUP_CASES } from './dedup-data.js';
import { SOURCE_COMMIT } from './extraction-source.js';
import EXAMPLE from './dedup-example.js';

// The bundled reference evaluation: always listed after the viewer's own, never stored nor deletable.
export const EXAMPLE_ENTRY = EXAMPLE;
export const isExample = (entry) => entry?.example === true;
// The browser where the reference run was made also has it as its own entry (originalId): it's shown once.
export const withExample = (list) => [...list.filter((e) => e.id !== EXAMPLE.id && e.id !== EXAMPLE.originalId), EXAMPLE_ENTRY];

const KEY = 'scoring-lab:dedup-history:v1';
export const HISTORY_MAX = 25;
export const ENTRY_VERSION = 1;

export function loadHistory() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((e) => e?.version === ENTRY_VERSION) : [];
  } catch {
    return [];
  }
}

// Newest first. When the quota is exceeded, the oldest entries are dropped until it fits.
function write(list) {
  let next = list.slice(0, HISTORY_MAX);
  while (next.length) {
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
      return { ok: true, list: next };
    } catch {
      next = next.slice(0, -1);
    }
  }
  try {
    localStorage.setItem(KEY, '[]');
  } catch {
    // storage unavailable
  }
  return { ok: false, list: [] };
}

export function saveEntry(entry) {
  if (isExample(entry)) return { ok: true, list: loadHistory(), saved: true };
  const result = write([entry, ...loadHistory().filter((e) => e.id !== entry.id)]);
  return { ...result, saved: result.list.some((e) => e.id === entry.id) };
}

export function deleteEntry(id) {
  return write(loadHistory().filter((e) => e.id !== id)).list;
}

// OpenAI's raw response repeats the extracted profile as text (~10 KB per CV); the parsed profile is kept instead.
const slim = (run) => (run.provider === 'openai' ? { ...run, raw: undefined } : run);

export function buildEntry({ plan, java, runs, stopped = false, keepRaw = false }) {
  const { saved, ...openai } = plan.openai ?? {};
  return {
    version: ENTRY_VERSION,
    id: plan.savedId ?? `run-${Date.now().toString(36)}`,
    savedAt: plan.savedAt ?? new Date().toISOString(),
    sourceCommit: SOURCE_COMMIT,
    stopped,
    settings: { attempts: plan.attempts, nameMode: plan.nameMode, jev: plan.jev, openai: plan.openai ? openai : null },
    base: plan.base,
    cases: plan.cases.map(({ id, title, trap, format, expected, text }) => ({ id, title, trap, format, expected, text })),
    java,
    runs: keepRaw ? runs : runs.map(slim),
  };
}

export function entryToState(entry) {
  return {
    plan: {
      base: entry.base,
      cases: entry.cases,
      attempts: entry.settings.attempts,
      nameMode: entry.settings.nameMode,
      jev: entry.settings.jev,
      openai: entry.settings.openai,
      calls: 0,
      savedId: entry.id,
      savedAt: entry.savedAt,
      example: isExample(entry),
      sourceCommit: entry.sourceCommit,
    },
    java: entry.java ?? {},
    runs: entry.runs ?? [],
  };
}

// Accepts an entry downloaded from the lab (version 1) or the first export format (2026-11-30: exportedAt + cases[].java).
export function importJson(data) {
  if (data?.version === ENTRY_VERSION && Array.isArray(data.cases) && Array.isArray(data.runs)) {
    // A re-imported export of the reference evaluation becomes an ordinary entry.
    const { example, ...rest } = data;
    return { ...rest, id: example || !data.id ? `import-${Date.now().toString(36)}` : data.id };
  }
  if (data?.exportedAt && Array.isArray(data.cases) && Array.isArray(data.runs)) {
    const cases = data.cases.map((c) => {
      const known = DEDUP_CASES.find((k) => k.id === c.id);
      if (!known) throw new Error(`El caso ${c.id} no existe en esta versión del lab`);
      return { ...known, expected: c.expected ?? known.expected };
    });
    const { model, ...openai } = data.settings?.openai ?? {};
    return {
      version: ENTRY_VERSION,
      id: `import-${Date.parse(data.exportedAt).toString(36)}`,
      savedAt: data.exportedAt,
      sourceCommit: null,
      stopped: false,
      settings: {
        attempts: data.settings?.attempts ?? 1,
        nameMode: data.settings?.nameMode ?? 'phrase',
        jev: data.settings?.jev ? { ...data.settings.jev, questionVersion: 1, splitPipes: false } : null,
        openai: data.settings?.openai ? { mode: 'query', ...openai } : null,
      },
      base: DEDUP_BASE,
      cases: cases.map(({ id, title, trap, format, expected, text }) => ({ id, title, trap, format, expected, text })),
      java: Object.fromEntries(data.cases.filter((c) => c.java).map((c) => [c.id, c.java])),
      runs: data.runs.map(slim),
    };
  }
  throw new Error('No es un JSON de resultados del lab de duplicados');
}

// The latest saved OpenAI extraction per case, for "reusar guardada". A saved run only counts when the CV text
// and the motor source it was extracted with are the same as now.
export function savedExtractions(history, cases) {
  const out = {};
  for (const c of cases) {
    for (const entry of history) {
      if (entry.sourceCommit && entry.sourceCommit !== SOURCE_COMMIT) continue;
      if (entry.settings?.openai?.mode === 'reuse') continue; // only first-hand extractions
      const savedCase = entry.cases?.find((x) => x.id === c.id);
      if (!savedCase || savedCase.text !== c.text) continue;
      const runs = (entry.runs ?? []).filter((r) => r.provider === 'openai' && r.caseId === c.id && r.ok);
      if (runs.length) {
        out[c.id] = runs.map((r) => ({ ...r, savedAt: entry.savedAt }));
        break;
      }
    }
  }
  return out;
}

export function downloadEntry(entry) {
  const stamp = new Date(entry.savedAt).toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
  const url = URL.createObjectURL(new Blob([JSON.stringify(entry, null, 2)], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `dedup-lab-${stamp}.json` });
  a.click();
  URL.revokeObjectURL(url);
}
