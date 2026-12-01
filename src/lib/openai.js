// OpenAI call, shaped exactly like OpenAIConsumerService.evaluateSingleCandidate (motor @ b228f80):
// body = { model, temperature, max_tokens, messages: [system, user] } to /chat/completions.
// The API key is added by the Vite proxy (/api/openai), never here.
import { SYSTEM_MESSAGE, buildOpenAIUserMessage } from './prompts.js';
import { RUBRICS, weightedOverall, categoryFromScore, round1, MOTOR_MIN_SCORE } from './scoring.js';
import { providerFetch } from './keys.js';

export function buildOpenAIRequest(vacancy, candidate, settings) {
  return {
    model: settings.model,
    temperature: Number(settings.temperature),
    max_tokens: Number(settings.maxTokens),
    messages: [
      { role: 'system', content: SYSTEM_MESSAGE },
      { role: 'user', content: buildOpenAIUserMessage(vacancy, candidate) },
    ],
  };
}

export async function scoreWithOpenAI({ vacancy, candidate, settings, signal }) {
  const body = buildOpenAIRequest(vacancy, candidate, settings);
  const started = performance.now();
  const response = await providerFetch('openai', 'chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  const raw = await readJson(response);
  const latencyMs = Math.round(performance.now() - started);

  if (!response.ok) {
    throw new ProviderError(`HTTP ${response.status}: ${raw?.error?.message ?? response.statusText}`, { latencyMs, raw });
  }

  const usage = { inputTokens: raw?.usage?.prompt_tokens ?? 0, outputTokens: raw?.usage?.completion_tokens ?? 0 };
  const content = raw?.choices?.[0]?.message?.content;
  if (content == null) throw new ProviderError('La respuesta no trae contenido', { latencyMs, raw, usage });

  // The motor runs Jackson's readTree on the content as-is; anything that isn't plain JSON fails there too.
  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch {
    const truncated = raw?.choices?.[0]?.finish_reason === 'length';
    throw new ProviderError(truncated ? 'JSON inválido: la respuesta se cortó por max_tokens' : 'JSON inválido en la respuesta', {
      latencyMs,
      raw,
      usage,
    });
  }

  // Missing numbers default to 0, like parseDouble() in EvaluateCandidateService.
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const match = parsed.criteria_match ?? {};
  const rubric = Object.fromEntries(RUBRICS.map(({ key }) => [key, round1(num(match[key]))]));
  const weighted = weightedOverall(rubric);
  const returnedCategory = typeof parsed.category === 'string' ? parsed.category.trim().toUpperCase() : null;
  // Same rule as the motor: below 5 (including a missing overall_score, parsed as 0) the evaluation counts as failed.
  if (num(parsed.overall_score) < MOTOR_MIN_SCORE) {
    throw new ProviderError(`El motor la descarta: overall_score ${num(parsed.overall_score)} es menor a ${MOTOR_MIN_SCORE}`, { latencyMs, raw, usage });
  }

  return {
    latencyMs,
    usage,
    rubric,
    weightedOverall: weighted,
    categoryFromWeighted: categoryFromScore(weighted),
    score: num(parsed.overall_score),
    category: returnedCategory,
    openai: {
      overall_score: num(parsed.overall_score),
      category: returnedCategory,
      strengths: toList(parsed.detailed_analysis?.strengths),
      weaknesses: toList(parsed.detailed_analysis?.weaknesses),
      recommendations: typeof parsed.detailed_analysis?.recommendations === 'string' ? parsed.detailed_analysis.recommendations : '',
      key_highlights: toList(parsed.key_highlights),
      red_flags: toList(parsed.red_flags),
    },
    raw,
  };
}

export class ProviderError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.details = details;
  }
}

export async function readJson(response) {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return { nonJsonBody: text.slice(0, 500) };
  }
}

function toList(value) {
  return Array.isArray(value) ? value.map((v) => String(v)) : [];
}
