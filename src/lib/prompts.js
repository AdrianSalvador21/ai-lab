// Exact replica of the request the motor IA sends to OpenAI today.
// Source: stratis-motor-ai-automation-be-java @ b228f80
//   - OpenAIConsumerService.evaluateSingleCandidate  → system message + request body
//   - EvaluateCandidateService.buildCandidatePrompt   → template + {criteria_text} + {resume_text}
//   - EvaluateCandidateService.buildCriteriaFromVacancy / extractExperienceYearsFromVacancy
//   - EvaluateCandidateService.buildResumeText / mapCandidateFromTalentProfileAut
// If any of those change upstream, re-check this file against the new commit.
import { EVALUATION_TEMPLATE } from './motor-template.js';

export const SYSTEM_MESSAGE = 'Eres un experto evaluador de CVs. Responde SIEMPRE en español y en formato JSON válido.';

// buildCriteriaFromVacancy puts the criteria in a java.util.HashMap, so the text follows
// HashMap iteration order, not insertion order. Computed from String.hashCode() for a
// default-capacity (16) map: buckets 5, 5, 7, 8, 13 — same-bucket keys keep insertion order.
const CRITERIA_ORDER = ['preferred_skills', 'education_requirements', 'required_skills', 'experience_years', 'job_title'];

// TalentProfileAutDTO.currentSalary is a Double and the motor does String.valueOf(it):
// 38000 → "38000.0", 1234.5 → "1234.5", ≥ 10^7 → "1.2E7" (Java switches to scientific notation).
export function javaDouble(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  const abs = Math.abs(n);
  if (abs !== 0 && (abs >= 1e7 || abs < 1e-3)) {
    const [mantissa, exp] = n.toExponential().split('e');
    return `${mantissa.includes('.') ? mantissa : `${mantissa}.0`}E${Number(exp)}`;
  }
  return Number.isInteger(n) ? `${n}.0` : String(n);
}

// Java's List.toString(): "[a, b]".
const javaList = (items) => `[${items.join(', ')}]`;
// String.format("%s", null) prints "null" in Java, but the motor guards every field with `!= null ? x : ""`.
const str = (value) => (value === null || value === undefined ? '' : String(value));

export function extractExperienceYears(vacancy) {
  if (!vacancy) return 2;
  let years = 0;
  for (const skill of vacancy.skills ?? []) {
    const name = skill?.name?.toLowerCase();
    if (name && name.includes('años') && name.includes('experiencia')) {
      const match = name.match(/(\d+)/);
      if (match) years = Math.max(years, Number.parseInt(match[1], 10));
    }
  }
  if (years === 0 && vacancy.seniority) {
    const seniority = vacancy.seniority.toLowerCase();
    // Same order as the motor: "semi senior" also contains "senior", so it yields 5 there too.
    if (seniority.includes('senior')) years = 5;
    else if (seniority.includes('semi senior') || seniority.includes('semi-senior')) years = 3;
    else if (seniority.includes('junior')) years = 1;
  }
  return years > 0 ? years : 2;
}

export function buildCriteria(vacancy) {
  const skills = vacancy.skills ?? [];
  const named = (s) => s?.name && s.name.trim() !== '';
  return {
    job_title: vacancy.title ?? vacancy.profile?.name ?? 'Puesto', // title → profile.name → "Puesto"
    required_skills: javaList(skills.filter((s) => s.required && named(s)).map((s) => s.name)),
    preferred_skills: javaList(skills.filter((s) => !s.required && named(s)).map((s) => s.name)),
    experience_years: extractExperienceYears(vacancy),
    education_requirements: 'Any',
  };
}

export function buildCriteriaText(vacancy) {
  const criteria = buildCriteria(vacancy);
  return CRITERIA_ORDER.map((key) => `${key}: ${criteria[key]}`).join('\n');
}

export function buildResumeText(candidate) {
  const c = candidate;
  let text = `Nombre: ${str(c.firstName)} ${str(c.lastName)}\n`;
  if (c.position != null) text += `Posición: ${c.position}\n`;
  if (c.description != null) text += `Resumen: ${c.description}\n`;
  if (c.previousJobs?.length) {
    const jobs = c.previousJobs.map(
      (j) => `${str(j.position)} en ${str(j.employer)} | ${str(j.startDate)} - ${str(j.endDate)} | ${str(j.description)}`,
    );
    text += `Experiencia Laboral: ${jobs.join('; ')}\n`;
  }
  if (c.educations?.length) {
    const educations = c.educations.map(
      (e) => `${str(e.categoryName)} - ${str(e.name)} (${str(e.school)}) hasta ${str(e.endDate)}`,
    );
    text += `Educación: ${educations.join(', ')}\n`;
  }
  if (c.courses?.length) {
    text += `Cursos/Certificaciones: ${c.courses.map((k) => `${str(k.name)} - ${str(k.description)}`).join(', ')}\n`;
  }
  if (c.languages?.length) {
    text += `Idiomas: ${c.languages.map((l) => `${str(l.languageName)} (${str(l.langLevelName)})`).join(', ')}\n`;
  }
  if (c.skills?.length) {
    const names = c.skills.map((s) => str(s.name)).filter((n) => n.trim() !== '');
    text += `Habilidades: ${names.join(', ')}\n`;
  }
  const seniority = c.jobSeniority ?? c.seniorityInTheJob; // mapCandidateFromTalentProfileAut fallback
  if (seniority != null) text += `Seniority: ${seniority}\n`;
  if (c.currentSalary != null) text += `Salario actual: ${javaDouble(c.currentSalary)}\n`;
  return text;
}

// String.replace in Java replaces every occurrence literally; the {{ }} in the template stay as-is.
// Replacement functions keep JS from interpreting `$&`-style patterns in the CV text.
export function buildOpenAIUserMessage(vacancy, candidate) {
  const criteriaText = buildCriteriaText(vacancy);
  const resumeText = buildResumeText(candidate);
  return EVALUATION_TEMPLATE.replaceAll('{criteria_text}', () => criteriaText).replaceAll(
    '{resume_text}',
    () => resumeText,
  );
}

// Jev gets the same information the template wraps, as its `state`.
export function buildJevState(vacancy, candidate) {
  return `CRITERIOS: ${buildCriteriaText(vacancy)}\n\nCV: ${buildResumeText(candidate)}`;
}
