// TypeSafe Jev call (POST /v1/systemone, docs as of 2026-10-28): `state` + typed `questions`.
// Jev doesn't generate text, so the evaluation template's fields become six `score` questions.
// The API key is added by the Vite proxy (/api/jev), never here.
import { buildJevState } from './prompts.js';
import { RUBRICS, CATEGORIES, normalizeLevel, weightedOverall, categoryFromScore, argmaxLevel } from './scoring.js';
import { ProviderError, readJson } from './openai.js';
import { providerFetch } from './keys.js';

export const RUBRIC_LEVELS = ['No cumple', 'Cumple poco', 'Cumple parcialmente', 'Cumple bien', 'Cumple totalmente'];

const RUBRIC_INSTRUCTIONS = {
  required_skills: '¿Qué tanto cumple el CV con las skills requeridas (required_skills) de los CRITERIOS?',
  english_level_match: '¿Qué tanto cumple el CV con el nivel de inglés que necesita el puesto de los CRITERIOS?',
  education_requirements: '¿Qué tanto cumple el CV con los requisitos de educación (education_requirements) de los CRITERIOS?',
  preferred_skills: '¿Qué tanto cumple el CV con las skills deseables (preferred_skills) de los CRITERIOS?',
};

// The motor never says what "experience" means: OpenAI only gets experience_level and experience_years.
// The lab lets the person pick how Jev reads it, to show business the effect of each definition.
//   total → only the years, like the motor's criteria (default: the closest to what OpenAI receives)
//   role  → only experience relevant to the vacancy's job_title
export const EXPERIENCE_MODES = {
  total: {
    label: 'Años totales',
    hint: 'Cuenta toda la experiencia laboral del CV, sea o no del puesto. Es lo más parecido a lo que recibe OpenAI hoy.',
    instructions: '¿Qué tanto cumple el CV con los años de experiencia requeridos (experience_years) de los CRITERIOS?',
  },
  role: {
    label: 'Años en el puesto',
    hint: 'Solo cuenta la experiencia relacionada con el puesto (job_title). Es más estricta: OpenAI no recibe esta definición.',
    instructions: '¿Qué tanto cumple el CV con los años de experiencia requeridos (experience_years), contando solo la experiencia relacionada con el puesto (job_title) de los CRITERIOS?',
  },
};
export const DEFAULT_EXPERIENCE_MODE = 'total';

export function buildJevQuestions(experienceMode = DEFAULT_EXPERIENCE_MODE) {
  const instructions = {
    ...RUBRIC_INSTRUCTIONS,
    experience_level: (EXPERIENCE_MODES[experienceMode] ?? EXPERIENCE_MODES[DEFAULT_EXPERIENCE_MODE]).instructions,
  };
  const questions = {};
  for (const { key } of RUBRICS) {
    questions[key] = { type: 'score', instructions: instructions[key], criteria: RUBRIC_LEVELS };
  }
  questions.overall_fit = {
    type: 'score',
    instructions: 'Categoría global del candidato (CV) para la vacante descrita en los CRITERIOS.',
    criteria: CATEGORIES,
  };
  return questions;
}

export function buildJevRequest(vacancy, candidate, settings) {
  return { model: settings.model, state: buildJevState(vacancy, candidate), questions: buildJevQuestions(settings.experienceMode) };
}

export async function scoreWithJev({ vacancy, candidate, settings, signal }) {
  const body = buildJevRequest(vacancy, candidate, settings);
  const started = performance.now();
  const response = await providerFetch('jev', 'systemone', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  const raw = await readJson(response);
  const latencyMs = Math.round(performance.now() - started);

  if (!response.ok) {
    const message = raw?.error?.message ?? raw?.message ?? raw?.detail ?? response.statusText;
    throw new ProviderError(`HTTP ${response.status}: ${typeof message === 'string' ? message : JSON.stringify(message)}`, { latencyMs, raw });
  }

  const usage = { inputTokens: raw?.usage?.input_tokens ?? 0, outputTokens: raw?.usage?.output_tokens ?? 0 };
  const answers = raw?.answers ?? {};
  const rubric = {};
  const confidence = {};
  const probabilities = {};
  for (const { key } of RUBRICS) {
    const answer = answers[key];
    if (typeof answer?.score !== 'number') {
      throw new ProviderError(`Falta la respuesta "${key}" en la salida de Jev`, { latencyMs, raw, usage });
    }
    rubric[key] = normalizeLevel(answer.score, RUBRIC_LEVELS.length);
    confidence[key] = answer.confidence ?? null;
    probabilities[key] = levelProbabilities(answer.probabilities, RUBRIC_LEVELS.length);
  }

  const fit = answers.overall_fit;
  const overallFit = typeof fit?.score === 'number' ? normalizeLevel(fit.score, CATEGORIES.length) : null;
  const fitLevel = argmaxLevel(fit?.probabilities);
  confidence.overall_fit = fit?.confidence ?? null;
  const weighted = weightedOverall(rubric);

  return {
    latencyMs,
    usage,
    rubric,
    weightedOverall: weighted,
    categoryFromWeighted: categoryFromScore(weighted),
    // What the comparison shows for Jev: the weighted overall and its category.
    score: weighted,
    category: categoryFromScore(weighted),
    jev: {
      overallFit,
      overallFitCategory: fitLevel === null ? categoryFromScore(overallFit) : CATEGORIES[fitLevel] ?? null,
      confidence,
      probabilities,
    },
    raw,
  };
}

// Jev returns { "0": 0.01, "1": 0.69, … } keyed by level position; kept as an array (null when absent or malformed).
export function levelProbabilities(raw, levels) {
  if (!raw || typeof raw !== 'object') return null;
  const list = Array.from({ length: levels }, (_, i) => Number(raw[i] ?? raw[String(i)] ?? 0));
  return list.every(Number.isFinite) && list.some((v) => v > 0) ? list : null;
}

// Plain-language reading of one rubric's probabilities: sure when one level has ≥ 75%, otherwise the levels it hesitated between.
export function describeDoubt(probs) {
  if (!probs) return null;
  const levels = probs
    .map((p, i) => ({ label: RUBRIC_LEVELS[i], score: Math.round((i / (probs.length - 1)) * 100), p }))
    .sort((a, b) => b.p - a.p);
  const pct = (p) => `${Math.round(p * 100)}%`;
  const [top, second] = levels;
  if (top.p >= 0.75 || !second || second.p < 0.1) return { sure: true, text: `Segura: ${top.label} (${top.score}) con ${pct(top.p)}` };
  const shown = levels.filter((l) => l.p >= 0.1).slice(0, 3);
  return { sure: false, text: `Dudó entre ${shown.map((l) => `${l.label} (${l.score}) ${pct(l.p)}`).join(' · ')}` };
}
