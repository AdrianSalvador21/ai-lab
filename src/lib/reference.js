// Objective reference computed from the CV text itself — no AI. Used to check which AI gets closer to the facts.
// Skills: a vacancy skill counts as present when its name appears in the CV text the AIs receive
// as a whole word (case- and accent-insensitive, so "Java" does not match "JavaScript").
// Synonyms ("Postgres" vs "PostgreSQL") are not detected.
import { buildCriteria, buildResumeText } from './prompts.js';

const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const mentions = (text, term) => new RegExp(`(^|[^a-z0-9])${escape(norm(term).trim())}([^a-z0-9]|$)`).test(text);

function coverage(vacancy, candidate, required) {
  const cv = norm(buildResumeText(candidate));
  const list = (vacancy.skills ?? []).filter((s) => Boolean(s.required) === required && s.name?.trim());
  if (list.length === 0) return null;
  const matched = list.filter((s) => mentions(cv, s.name)).map((s) => s.name);
  const missing = list.filter((s) => !matched.includes(s.name)).map((s) => s.name);
  return { matched, missing, total: list.length, value: Math.round((100 * matched.length) / list.length) };
}

// Sum of job durations from yyyy-MM-dd dates, in years (overlaps are not merged).
export function cvYears(candidate) {
  let months = 0;
  for (const job of candidate.previousJobs ?? []) {
    const start = Date.parse(job.startDate);
    const end = job.endDate ? Date.parse(job.endDate) : Date.now();
    if (Number.isFinite(start) && Number.isFinite(end) && end > start) months += (end - start) / (1000 * 60 * 60 * 24 * 30.44);
  }
  return Math.round((months / 12) * 10) / 10;
}

/**
 * Per rubric: `value` (0–100) when the CV allows an objective answer, otherwise `value: null` with the reason.
 * Only the two skills rubrics have a value; experience gets facts but no score (relevance is a judgement call).
 */
export function buildReference(vacancy, candidate) {
  const criteria = buildCriteria(vacancy);
  const required = coverage(vacancy, candidate, true);
  const preferred = coverage(vacancy, candidate, false);
  return {
    required_skills: required
      ? { ...required, text: `Tiene ${required.matched.length} de ${required.total}${required.missing.length ? ` · le faltan ${required.missing.join(', ')}` : ''}` }
      : { value: null, text: 'La vacante no lista skills obligatorias' },
    preferred_skills: preferred
      ? { ...preferred, text: `Tiene ${preferred.matched.length} de ${preferred.total}${preferred.missing.length ? ` · le faltan ${preferred.missing.join(', ')}` : ''}` }
      : { value: null, text: 'La vacante no lista skills deseables' },
    experience_level: {
      value: null,
      text: `La vacante pide ${criteria.experience_years} ${criteria.experience_years === 1 ? 'año' : 'años'}${vacancy.seniority ? ` (${vacancy.seniority})` : ''}; el CV suma unos ${cvYears(candidate)} años. Si esa experiencia es relevante para el puesto es criterio de cada IA.`,
    },
    english_level_match: { value: null, noReference: true, text: 'Sin referencia: el motor no le dice a la IA qué nivel de inglés pide la vacante.' },
    education_requirements: { value: null, noReference: true, text: 'Sin referencia: el motor siempre envía education_requirements = "Any".' },
  };
}

// Mean absolute difference between a run's skills rubrics and the reference (null when not comparable).
export function skillsError(run, reference) {
  if (!run?.ok || !run.rubric || !reference) return null;
  const diffs = ['required_skills', 'preferred_skills']
    .filter((k) => typeof reference[k]?.value === 'number' && typeof run.rubric[k] === 'number')
    .map((k) => Math.abs(run.rubric[k] - reference[k].value));
  return diffs.length ? diffs.reduce((a, b) => a + b, 0) / diffs.length : null;
}
