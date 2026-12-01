// Shared scoring rules for both providers. Weights and category ranges come from
// base-screening-prompt.txt in the motor (which today never reaches the scoring call).

export const RUBRICS = [
  { key: 'required_skills', label: 'Skills obligatorias', weight: 0.4 },
  { key: 'experience_level', label: 'Experiencia', weight: 0.25 },
  { key: 'english_level_match', label: 'Inglés', weight: 0.2 },
  { key: 'education_requirements', label: 'Educación', weight: 0.1 },
  { key: 'preferred_skills', label: 'Skills deseables', weight: 0.05 },
];

// Ascending, so a level index maps directly onto the list.
export const CATEGORIES = ['DEFICIENTE', 'BAJO_PROMEDIO', 'PROMEDIO', 'BUENO', 'EXCELENTE'];

export const CATEGORY_LABELS = {
  DEFICIENTE: 'Deficiente',
  BAJO_PROMEDIO: 'Bajo promedio',
  PROMEDIO: 'Promedio',
  BUENO: 'Bueno',
  EXCELENTE: 'Excelente',
};

export function categoryFromScore(score) {
  if (score === null || score === undefined || Number.isNaN(score)) return null;
  if (score >= 90) return 'EXCELENTE';
  if (score >= 80) return 'BUENO';
  if (score >= 60) return 'PROMEDIO';
  if (score >= 40) return 'BAJO_PROMEDIO';
  return 'DEFICIENTE';
}

// What the Backoffice shows for a stored affinity (AffinityCell.jsx). The motor stores Math.round(overall_score),
// so the label follows the rounded value. These cuts differ from the prompt's categories above.
export function backofficeLevel(score) {
  if (score === null || score === undefined || Number.isNaN(score)) return null;
  const level = Math.round(score);
  if (level === 100) return 'Máximo';
  if (level >= 80 && level <= 99) return 'Alto';
  if (level >= 70 && level <= 79) return 'Medio';
  return 'Bajo';
}

// The motor counts an evaluation as failed when overall_score < 5 (EvaluateCandidateService, isSuccess check).
export const MOTOR_MIN_SCORE = 5;

// A Jev Score answer is a position along `levels` ordered levels (0 … levels-1), possibly between two.
export function normalizeLevel(position, levels) {
  if (typeof position !== 'number' || levels < 2) return null;
  return round1((position / (levels - 1)) * 100);
}

export function weightedOverall(rubric) {
  if (!rubric) return null;
  let total = 0;
  for (const { key, weight } of RUBRICS) {
    const value = rubric[key];
    if (typeof value !== 'number' || Number.isNaN(value)) return null;
    total += value * weight;
  }
  return round1(total);
}

// Index of the most probable level in a { "0": p, "1": p, … } map.
export function argmaxLevel(probabilities) {
  let best = null;
  let bestP = -1;
  for (const [level, p] of Object.entries(probabilities ?? {})) {
    if (p > bestP) {
      best = Number(level);
      bestP = p;
    }
  }
  return best;
}

export function round1(value) {
  return Math.round(value * 10) / 10;
}

// Descriptive statistics over a list of numbers (population standard deviation).
export function describe(values) {
  const xs = values.filter((v) => typeof v === 'number' && !Number.isNaN(v));
  if (xs.length === 0) return null;
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const variance = xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length;
  const sorted = [...xs].sort((a, b) => a - b);
  return {
    n: xs.length,
    mean,
    min: sorted[0],
    max: sorted[sorted.length - 1],
    sd: Math.sqrt(variance),
    p95: percentile(sorted, 0.95),
  };
}

// Nearest-rank percentile over an already sorted list.
export function percentile(sorted, q) {
  if (sorted.length === 0) return null;
  const rank = Math.ceil(q * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1];
}

// Most frequent value and how often it appears (ties: first seen wins).
export function mode(values) {
  const xs = values.filter((v) => v !== null && v !== undefined);
  if (xs.length === 0) return null;
  const counts = new Map();
  for (const x of xs) counts.set(x, (counts.get(x) ?? 0) + 1);
  let value = null;
  let count = 0;
  for (const [k, c] of counts) {
    if (c > count) {
      value = k;
      count = c;
    }
  }
  return { value, count, n: xs.length, share: count / xs.length };
}

export function estimateCost(inputTokens, outputTokens, pricePerMTokIn, pricePerMTokOut) {
  if (pricePerMTokIn === null || pricePerMTokIn === undefined || pricePerMTokIn === '') return null;
  if (pricePerMTokOut === null || pricePerMTokOut === undefined || pricePerMTokOut === '') return null;
  return (inputTokens * Number(pricePerMTokIn) + outputTokens * Number(pricePerMTokOut)) / 1_000_000;
}
