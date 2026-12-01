// OpenAI models available to the configured key (GET /v1/models through the Vite proxy).
// Only models that accept the exact parameters the motor sends (temperature + max_tokens on
// /chat/completions) are offered, so the replica stays exact. Reasoning families (o1/o3/o4/gpt-5…)
// reject those parameters and are left out on purpose.

import { providerFetch } from './keys.js';

export const MOTOR_DEFAULT_MODEL = 'gpt-4.1-mini';

const CHAT_FAMILIES = /^(gpt-4|gpt-3\.5-turbo|chatgpt-4o)/;
const NOT_CHAT = /(audio|realtime|transcribe|tts|search|image|instruct|embedding|moderation|codex|computer-use)/;
const REASONING = /^(o\d|gpt-5)/;

export function isMotorCompatible(id) {
  return CHAT_FAMILIES.test(id) && !NOT_CHAT.test(id) && !REASONING.test(id);
}

export async function fetchOpenAIModels(signal) {
  const response = await providerFetch('openai', 'models', { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const body = await response.json();
  const ids = (body?.data ?? []).map((m) => m.id).filter(isMotorCompatible);
  // Aliases first (gpt-4.1-mini), then dated snapshots (gpt-4.1-mini-2025-04-14).
  return [...new Set(ids)].sort((a, b) => isSnapshot(a) - isSnapshot(b) || a.localeCompare(b));
}

function isSnapshot(id) {
  return /-\d{4}-\d{2}-\d{2}$/.test(id) || /-\d{4}$/.test(id) ? 1 : 0;
}

// OpenAI list prices, standard tier, USD per 1M tokens. Source: developers.openai.com/api/docs/pricing (checked 2026-10-29).
// Cached-input prices don't apply: OpenAI only caches prompts of 1,024+ tokens and the motor's prompt is shorter.
// Update this table when OpenAI changes prices; Configuración can override it per test.
export const OPENAI_PRICES_CHECKED = '2026-10-29';
const OPENAI_PRICES = {
  'gpt-4.1': { in: 2, out: 8 },
  'gpt-4.1-mini': { in: 0.4, out: 1.6 },
  'gpt-4.1-nano': { in: 0.1, out: 0.4 },
  'gpt-4o': { in: 2.5, out: 10 },
  'gpt-4o-mini': { in: 0.15, out: 0.6 },
  'gpt-4-turbo': { in: 10, out: 30 },
  'gpt-4': { in: 30, out: 60 },
  'gpt-3.5-turbo': { in: 0.5, out: 1.5 },
};

// Snapshots that share their alias's price. Others (e.g. gpt-4o-2024-05-13, older gpt-3.5-turbo) are priced
// differently, so they return null and the cost shows "—" until a price is entered in Configuración.
const SAME_PRICE_SNAPSHOTS = {
  'gpt-4.1-2025-04-14': 'gpt-4.1',
  'gpt-4.1-mini-2025-04-14': 'gpt-4.1-mini',
  'gpt-4.1-nano-2025-04-14': 'gpt-4.1-nano',
  'gpt-4o-2024-08-06': 'gpt-4o',
  'gpt-4o-2024-11-20': 'gpt-4o',
  'gpt-4o-mini-2024-07-18': 'gpt-4o-mini',
  'gpt-4-turbo-2024-04-09': 'gpt-4-turbo',
  'gpt-4-0613': 'gpt-4',
  'gpt-3.5-turbo-0125': 'gpt-3.5-turbo',
};

export function openaiListPrice(model) {
  return OPENAI_PRICES[SAME_PRICE_SNAPSHOTS[model] ?? model] ?? null;
}
