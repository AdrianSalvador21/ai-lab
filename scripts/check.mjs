// `npm run check` — self-checks for the scoring rules and the prompt replica (no network).
import assert from 'node:assert/strict';
import {
  weightedOverall, categoryFromScore, normalizeLevel, argmaxLevel, describe, mode, estimateCost, RUBRICS, backofficeLevel,
} from '../src/lib/scoring.js';
import {
  buildCriteriaText, buildResumeText, buildOpenAIUserMessage, extractExperienceYears, SYSTEM_MESSAGE, javaDouble,
} from '../src/lib/prompts.js';
import { EVALUATION_TEMPLATE } from '../src/lib/motor-template.js';
import { DEMO_VACANCIES, DEMO_CANDIDATES } from '../src/lib/demo-data.js';
import { isMotorCompatible, openaiListPrice } from '../src/lib/models.js';
import { buildVerdict, buildKpis, candidateNote } from '../src/lib/insights.js';
import { buildReference, mentions, skillsError } from '../src/lib/reference.js';
import { scoreWithOpenAI, ProviderError } from '../src/lib/openai.js';
import { levelProbabilities, describeDoubt, buildJevQuestions, buildJevRequest } from '../src/lib/jev.js';
import { aggregate } from '../src/lib/aggregate.js';
import { readFileSync } from 'node:fs';
import { DEDUP_BASE, DEDUP_CASES } from '../src/lib/dedup-data.js';
import { CONTACTO_DIRECTO_PROMPT } from '../src/lib/extraction-source.js';
import {
  pdfNormalize, findEmails, lookupByEmail, checkWithJava, jevPool, buildJevDedupRequest, buildExtractionRequest,
  parseExtraction, ruleOnExtraction, openaiCost, jevCost, findEmailsSplitPipes, runDedup, JEV_QUESTION_VERSION,
} from '../src/lib/dedup.js';
import { buildEntry, entryToState, importJson, savedExtractions, loadHistory, withExample, EXAMPLE_ENTRY, isExample } from '../src/lib/dedup-history.js';
import { perCase, summarize } from '../src/lib/dedup-aggregate.js';
import { verdict, project } from '../src/lib/dedup-aggregate.js';
import { resolveTarget, pickKey } from '../api/_proxy-core.js';

const checks = [];
const check = (name, fn) => checks.push({ name, fn });
const asyncCheck = check; // the runner awaits every check

check('weights add up to 100%', () => {
  assert.equal(Math.round(RUBRICS.reduce((a, r) => a + r.weight, 0) * 100), 100);
});
check('all rubrics 50 → 50 / BAJO_PROMEDIO', () => {
  const rubric = Object.fromEntries(RUBRICS.map((r) => [r.key, 50]));
  assert.equal(weightedOverall(rubric), 50);
  assert.equal(categoryFromScore(50), 'BAJO_PROMEDIO');
});
check('weighted overall uses 40/25/20/10/5', () => {
  assert.equal(
    weightedOverall({ required_skills: 100, experience_level: 0, english_level_match: 0, education_requirements: 0, preferred_skills: 0 }),
    40,
  );
  assert.equal(
    weightedOverall({ required_skills: 80, experience_level: 70, english_level_match: 50, education_requirements: 60, preferred_skills: 40 }),
    67.5, // 32 + 17.5 + 10 + 6 + 2

  );
});
check('weighted overall is null when a rubric is missing', () => {
  assert.equal(weightedOverall({ required_skills: 80 }), null);
});
check('category boundaries match base-screening-prompt.txt', () => {
  assert.equal(categoryFromScore(90), 'EXCELENTE');
  assert.equal(categoryFromScore(89.9), 'BUENO');
  assert.equal(categoryFromScore(80), 'BUENO');
  assert.equal(categoryFromScore(79.9), 'PROMEDIO');
  assert.equal(categoryFromScore(60), 'PROMEDIO');
  assert.equal(categoryFromScore(40), 'BAJO_PROMEDIO');
  assert.equal(categoryFromScore(39.9), 'DEFICIENTE');
});
check('Jev score position → 0–100', () => {
  assert.equal(normalizeLevel(2, 5), 50);
  assert.equal(normalizeLevel(4, 5), 100);
  assert.equal(normalizeLevel(0.67, 3), 33.5);
  assert.equal(argmaxLevel({ 0: 0.1, 1: 0.6, 2: 0.3 }), 1);
});
check('statistics', () => {
  const d = describe([1, 2, 3, 4]);
  assert.equal(d.mean, 2.5);
  assert.equal(d.min, 1);
  assert.equal(d.max, 4);
  assert.equal(Math.round(d.sd * 1000) / 1000, 1.118);
  assert.equal(d.p95, 4);
  assert.deepEqual(mode(['A', 'B', 'A']), { value: 'A', count: 2, n: 3, share: 2 / 3 });
  assert.equal(estimateCost(1_000_000, 0, 0.042, 0), 0.042);
  assert.equal(estimateCost(10, 10, null, 1), null);
});
check('criteria follow the motor HashMap order and List.toString()', () => {
  assert.equal(
    buildCriteriaText(DEMO_VACANCIES[0]),
    [
      'preferred_skills: [Docker, AWS, Kafka]',
      'education_requirements: Any',
      'required_skills: [Java, Spring Boot, SQL, Microservicios]',
      'experience_years: 5',
      'job_title: Desarrollador Backend Java',
    ].join('\n'),
  );
});
check('experience-years heuristic as in the motor (semi senior → 5)', () => {
  assert.equal(extractExperienceYears({ seniority: 'Semi Senior', skills: [] }), 5);
  assert.equal(extractExperienceYears({ seniority: 'Junior', skills: [] }), 1);
  assert.equal(extractExperienceYears({ seniority: null, skills: [] }), 2);
  assert.equal(extractExperienceYears({ seniority: 'Junior', skills: [{ name: '3 años de experiencia en Java' }] }), 3);
});
check('resume text keeps motor labels, yyyy-MM-dd dates and Java Double salary', () => {
  const text = buildResumeText(DEMO_CANDIDATES[0]);
  assert.ok(text.startsWith('Nombre: Candidato Demo 1\nPosición: Backend Developer\nResumen: '));
  assert.ok(text.includes('Experiencia Laboral: Backend Developer Sr en Empresa Demo A | 2021-02-01 - 2026-08-01 | '));
  assert.ok(text.includes('Educación: Licenciatura - Ingeniería en Sistemas (Universidad Demo) hasta 2017-06-30\n'));
  assert.ok(text.endsWith('Seniority: Senior\nSalario actual: 62000.0\n'));
});
check('resume text omits a null salary line, like the motor', () => {
  assert.ok(!buildResumeText({ ...DEMO_CANDIDATES[0], currentSalary: null }).includes('Salario actual'));
});
check('salary uses Java String.valueOf(Double) formatting', () => {
  assert.equal(javaDouble(38000), '38000.0');
  assert.equal(javaDouble(1234.5), '1234.5');
  assert.equal(javaDouble(12000000), '1.2E7');
  assert.equal(javaDouble(10000000), '1.0E7');
  assert.equal(javaDouble(0), '0.0');
});
check('user message keeps the literal {{ }} and has no placeholders left', () => {
  const msg = buildOpenAIUserMessage(DEMO_VACANCIES[0], DEMO_CANDIDATES[0]);
  assert.ok(msg.includes('{{\n  "overall_score"'));
  assert.ok(!msg.includes('{criteria_text}') && !msg.includes('{resume_text}'));
  assert.ok(!EVALUATION_TEMPLATE.includes('\r'));
});
check('a `$` in CV text is inserted literally', () => {
  const msg = buildOpenAIUserMessage(DEMO_VACANCIES[0], { ...DEMO_CANDIDATES[0], description: 'Costo $& y $1' });
  assert.ok(msg.includes('Resumen: Costo $& y $1'));
});
check('model list keeps only motor-compatible chat models', () => {
  const ok = ['gpt-4.1-mini', 'gpt-4.1', 'gpt-4o', 'gpt-4o-mini', 'gpt-4.1-mini-2025-04-14', 'gpt-3.5-turbo', 'chatgpt-4o-latest'];
  const no = ['o3', 'o4-mini', 'gpt-5', 'gpt-5-mini', 'gpt-4o-audio-preview', 'gpt-4o-realtime-preview', 'gpt-4o-mini-tts', 'text-embedding-3-small', 'dall-e-3', 'whisper-1', 'gpt-4o-search-preview', 'gpt-3.5-turbo-instruct'];
  for (const id of ok) assert.ok(isMotorCompatible(id), `${id} should be listed`);
  for (const id of no) assert.ok(!isMotorCompatible(id), `${id} should be hidden`);
});
// ---- insights: verdict and notes follow the agreed thresholds ----
const prov = (id, latencyMs, stability, meanSd, cost = null) => ({
  id, okCount: 25, latency: { mean: latencyMs }, categoryStability: stability, meanSd, cost,
});
const summ = (mean, cat, count, n) => ({
  okCount: n, runs: Array(n).fill({}), score: { mean }, categoryMode: { value: cat, count, n, share: count / n },
});
const verdictOf = (a, b, match = 3, mismatch = 2) =>
  buildVerdict({ providers: { jev: a, openai: b }, providerIds: ['jev', 'openai'], perCandidate: [], counts: { match, mismatch }, attempts: 5 }).headline;

check('verdict: speed + consistency with the same winner', () => {
  assert.equal(verdictOf(prov('jev', 300, 0.96, 0.5), prov('openai', 2400, 0.88, 3.4)), 'Jev respondió 8 veces más rápido y fue más consistente. Ambos modelos coinciden en 3 de 5 candidatos.');
});
check('verdict: below thresholds → no clear difference', () => {
  assert.equal(verdictOf(prov('jev', 1000, 0.9, 2), prov('openai', 1100, 0.93, 3)), 'Sin diferencias significativas entre los modelos; coinciden en 3 de 5 candidatos.');
});
check('verdict: different winners are both named', () => {
  assert.equal(verdictOf(prov('jev', 300, 0.8, 2), prov('openai', 450, 0.95, 2)), 'Jev respondió un 50% más rápido; OpenAI fue más consistente. Ambos modelos coinciden en 3 de 5 candidatos.');
});
check('candidate note: ≥8 points gap', () => {
  const item = { status: 'mismatch', byProvider: { jev: summ(57.2, 'BAJO_PROMEDIO', 5, 5), openai: summ(67, 'PROMEDIO', 4, 5) } };
  assert.equal(candidateNote(item, ['jev', 'openai']), 'OpenAI asigna 10 puntos más que Jev.');
});
check('candidate note: small gap near a cut', () => {
  const item = { status: 'mismatch', byProvider: { jev: summ(79.2, 'PROMEDIO', 4, 5), openai: summ(81.3, 'BUENO', 3, 4) } };
  assert.equal(candidateNote(item, ['jev', 'openai']), 'Jev: predominantemente Promedio; OpenAI: predominantemente Bueno. El puntaje está en el límite entre categorías.');
});
check('candidate note: agreement', () => {
  const item = { status: 'match', byProvider: { jev: summ(87, 'BUENO', 5, 5), openai: summ(88, 'BUENO', 4, 5) } };
  assert.equal(candidateNote(item, ['jev', 'openai']), 'Ambos modelos lo clasifican como Bueno.');
});
check('KPI values stay attached to their provider whatever the order', () => {
  const kpis = buildKpis({ providers: { jev: prov('jev', 100, 1, 0.7), openai: prov('openai', 430, 1, 4.3) }, providerIds: ['openai', 'jev'] });
  const speed = kpis.find((k) => k.key === 'speed');
  assert.equal(speed.values.jev, 100);
  assert.equal(speed.values.openai, 430);
  assert.equal(speed.winner, 'jev');
  assert.equal(speed.bars.jev, 100);
});
check('objective reference: skills coverage from the CV text', () => {
  const ref = buildReference(DEMO_VACANCIES[1], DEMO_CANDIDATES[0]); // Analista de Datos × backend Java
  assert.equal(ref.required_skills.value, 33);
  assert.deepEqual(ref.required_skills.missing, ['Python', 'Power BI']);
  assert.equal(ref.preferred_skills.value, 0);
  assert.equal(ref.english_level_match.noReference, true);
  assert.equal(ref.education_requirements.noReference, true);
  assert.equal(ref.experience_level.value, null);
  assert.equal(buildReference(DEMO_VACANCIES[0], DEMO_CANDIDATES[1]).required_skills.value, 75);
});
check('objective reference: whole words, accents ignored', () => {
  assert.ok(!mentions('javascript y react', 'Java'));
  assert.ok(mentions('usa java ee', 'Java'));
  assert.ok(mentions('estadistica aplicada', 'Estadística'));
  assert.ok(mentions('apis en node.js', 'Node.js'));
});
check('skills error averages both skills rubrics', () => {
  const ref = buildReference(DEMO_VACANCIES[1], DEMO_CANDIDATES[0]);
  assert.equal(skillsError({ ok: true, rubric: { required_skills: 60, preferred_skills: 10 } }, ref), 18.5);
  assert.equal(skillsError({ ok: false }, ref), null);
});
check('OpenAI list prices per model (developers.openai.com)', () => {
  assert.deepEqual(openaiListPrice('gpt-4.1-mini'), { in: 0.4, out: 1.6 });
  assert.deepEqual(openaiListPrice('gpt-4.1-mini-2025-04-14'), { in: 0.4, out: 1.6 });
  assert.deepEqual(openaiListPrice('gpt-4o-mini'), { in: 0.15, out: 0.6 });
  assert.equal(openaiListPrice('gpt-4o-2024-05-13'), null); // priced differently from gpt-4o
  assert.equal(openaiListPrice('chatgpt-4o-latest'), null);
  // 1,000 input + 300 output tokens on gpt-4.1-mini = $0.00088
  assert.equal(Math.round(estimateCost(1000, 300, 0.4, 1.6) * 1e8) / 1e8, 0.00088);
});
check('motor fallbacks: job_title from profile, seniority from seniorityInTheJob', () => {
  const vacancy = { ...DEMO_VACANCIES[0], title: null, profile: { name: 'Perfil Demo' } };
  assert.ok(buildCriteriaText(vacancy).endsWith('job_title: Perfil Demo'));
  assert.ok(buildCriteriaText({ ...vacancy, profile: null }).endsWith('job_title: Puesto'));
  const text = buildResumeText({ ...DEMO_CANDIDATES[0], jobSeniority: null, seniorityInTheJob: 'Senior' });
  assert.ok(text.includes('Seniority: Senior\n'));
});
check('Backoffice affinity labels (AffinityCell.jsx) on the rounded score', () => {
  assert.equal(backofficeLevel(100), 'Máximo');
  assert.equal(backofficeLevel(99.6), 'Máximo');
  assert.equal(backofficeLevel(99.4), 'Alto');
  assert.equal(backofficeLevel(80), 'Alto');
  assert.equal(backofficeLevel(79.5), 'Alto');
  assert.equal(backofficeLevel(70), 'Medio');
  assert.equal(backofficeLevel(69), 'Bajo');
  assert.equal(backofficeLevel(null), null);
});
check('aggregate: OpenAI compared with weights or as the motor stores it', () => {
  const rubric = { required_skills: 100, experience_level: 100, english_level_match: 50, education_requirements: 100, preferred_skills: 100 };
  const run = (provider, extra) => ({ provider, candidateId: 'c', runIndex: 1, ok: true, usage: { inputTokens: 0, outputTokens: 0 }, latencyMs: 1, rubric, ...extra });
  const runs = [
    run('jev', { score: 90, category: 'EXCELENTE' }),
    run('openai', { score: 55, category: 'BAJO_PROMEDIO', weightedOverall: 90, categoryFromWeighted: 'EXCELENTE' }),
  ];
  const args = { runs, candidates: [{ id: 'c' }], providerIds: ['openai', 'jev'], pricing: {}, attempts: 1 };
  const weighted = aggregate({ ...args, basis: 'weighted' });
  assert.equal(weighted.perCandidate[0].byProvider.openai.score.mean, 90);
  assert.equal(weighted.perCandidate[0].status, 'match');
  const motor = aggregate({ ...args, basis: 'motor' });
  assert.equal(motor.perCandidate[0].byProvider.openai.score.mean, 55);
  assert.equal(motor.perCandidate[0].status, 'mismatch');
});

// scoreWithOpenAI reads fetch; a stub returns a fixed completion so the motor's < 5 rule can be checked.
async function openaiWith(content) {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }));
  try {
    return await scoreWithOpenAI({ vacancy: DEMO_VACANCIES[0], candidate: DEMO_CANDIDATES[0], settings: { model: 'gpt-4.1-mini', temperature: 0.1, maxTokens: 500 } });
  } finally {
    globalThis.fetch = original;
  }
}
asyncCheck('motor rule: overall_score below 5 counts as failed', async () => {
  await assert.rejects(openaiWith('{"overall_score": 4, "category": "DEFICIENTE", "criteria_match": {}}'), (e) => e instanceof ProviderError && /menor a 5/.test(e.message));
  await assert.rejects(openaiWith('{"category": "DEFICIENTE"}'), ProviderError); // missing → 0, like parseDouble
  const ok = await openaiWith('{"overall_score": 5, "category": "DEFICIENTE", "criteria_match": {}}');
  assert.equal(ok.score, 5);
  assert.deepEqual(ok.usage, { inputTokens: 10, outputTokens: 5 });
});
check('cost KPI note names the amount', () => {
  const kpis = buildKpis({ providers: { jev: prov('jev', 100, 1, 0.5, 0.0006), openai: prov('openai', 400, 1, 2, 0.02) }, providerIds: ['jev', 'openai'] });
  const note = kpis.find((k) => k.key === 'cost').note;
  assert.ok(!note.includes('undefined'), note);
  assert.equal(note, 'Jev tuvo un costo 33 veces menor.');
});
check('Jev probabilities: real payload shape and plain-language doubt', () => {
  const probs = levelProbabilities({ 0: 0.01, 1: 0.69, 2: 0.3, 3: 0, 4: 0 }, 5); // vac-2/cand-1, required skills
  assert.deepEqual(probs, [0.01, 0.69, 0.3, 0, 0]);
  assert.equal(describeDoubt(probs).text, 'Dudó entre Cumple poco (25) 69% · Cumple parcialmente (50) 30%');
  assert.equal(describeDoubt([0, 0, 0.05, 0.9, 0.05]).text, 'Segura: Cumple bien (75) con 90%');
  assert.equal(levelProbabilities(undefined, 5), null);
  assert.equal(describeDoubt(null), null);
});
check('Jev experience question follows the chosen definition (default: total years)', () => {
  const total = buildJevQuestions().experience_level.instructions;
  const role = buildJevQuestions('role').experience_level.instructions;
  assert.ok(!total.includes('job_title'), total);
  assert.ok(role.includes('relacionada con el puesto (job_title)'), role);
  assert.equal(buildJevQuestions('unknown').experience_level.instructions, total);
  assert.equal(buildJevRequest(DEMO_VACANCIES[0], DEMO_CANDIDATES[0], { model: 'jev-latest', experienceMode: 'role' }).questions.experience_level.instructions, role);
  assert.equal(buildJevQuestions('role').required_skills.instructions, buildJevQuestions().required_skills.instructions);
});
check('system message matches OpenAIConsumerService', () => {
  assert.equal(SYSTEM_MESSAGE, 'Eres un experto evaluador de CVs. Responde SIEMPRE en español y en formato JSON válido.');
});

// ---------- Duplicates lab ----------
const byId = Object.fromEntries(DEDUP_CASES.map((c) => [c.id, c]));

check('dedup: PDF texts are already what PdfTextExtractor.normalize() returns', () => {
  for (const c of DEDUP_CASES.filter((x) => x.format === 'pdf')) assert.equal(pdfNormalize(c.text), c.text, c.id);
  assert.equal(pdfNormalize(' a\t\tb\r\n\n\nc  d  '), 'a b \nc d');
});
check('dedup: the email regex is Java\'s, including its "|" quirk', () => {
  assert.deepEqual(findEmails(byId['cv-12'].text), ['6789|paola.gn@example.com']);
  assert.deepEqual(findEmails(byId['cv-08'].text), ['h.salinas@example.com', 'paola.gn@example.com']);
  assert.deepEqual(findEmails('escríbeme a jl.perez@example.com.'), ['jl.perez@example.com']);
  assert.deepEqual(findEmails(byId['cv-10'].text), []);
});
check('dedup: email lookup is case-insensitive like LOWER(email) = :email', () => {
  assert.deepEqual(lookupByEmail(DEDUP_BASE, ' Ivan.Ortega@example.com ').map((r) => r.talentId), [1008]);
  assert.deepEqual(lookupByEmail(DEDUP_BASE, 'contacto@laravega.example.com').map((r) => r.talentId), [1005, 1006]);
});
check('dedup: Java text search, phrase mode, gives the documented result per case', () => {
  const expected = { 'cv-01': 1001, 'cv-02': 1008, 'cv-03': 1003, 'cv-04': null, 'cv-05': null, 'cv-06': 1006, 'cv-07': null, 'cv-08': 1009, 'cv-09': null, 'cv-10': null, 'cv-11': null, 'cv-12': null };
  for (const c of DEDUP_CASES) assert.equal(checkWithJava({ text: c.text, base: DEDUP_BASE, nameMode: 'phrase' }).duplicateId, expected[c.id], c.id);
});
check('dedup: Java words mode also accepts "Pérez García, José Luis"', () => {
  assert.equal(checkWithJava({ text: byId['cv-04'].text, base: DEDUP_BASE, nameMode: 'words' }).duplicateId, 1002);
  assert.equal(checkWithJava({ text: byId['cv-07'].text, base: DEDUP_BASE, nameMode: 'words' }).duplicateId, null);
});
check('dedup: Jev is only asked about email matches unless the name search is on', () => {
  assert.deepEqual(jevPool({ text: byId['cv-11'].text, base: DEDUP_BASE }).length, 0);
  assert.deepEqual(jevPool({ text: byId['cv-10'].text, base: DEDUP_BASE }).length, 0);
  assert.deepEqual(jevPool({ text: byId['cv-10'].text, base: DEDUP_BASE, includeNameSearch: true }).map((p) => p.record.talentId), [1004]);
  const req = buildJevDedupRequest({ text: byId['cv-06'].text, pool: jevPool({ text: byId['cv-06'].text, base: DEDUP_BASE }), model: 'jev-latest' });
  assert.equal(req.state, byId['cv-06'].text);
  assert.deepEqual(Object.keys(req.questions), ['exacto_1005', 'persona_1005', 'exacto_1006', 'persona_1006']);
  assert.ok(Object.values(req.questions).every((q) => q.type === 'noul' && q.criteria.true && q.criteria.false));
});
check('dedup: extraction request replicates executePromptForTalentProfileDto', () => {
  const body = buildExtractionRequest(byId['cv-01'].text);
  assert.deepEqual(Object.keys(body).sort(), ['frequency_penalty', 'max_tokens', 'messages', 'model', 'presence_penalty', 'temperature', 'top_p']);
  assert.equal(body.model, 'gpt-4.1');
  assert.equal(body.temperature, 0);
  assert.equal(body.max_tokens, 16000);
  assert.equal(body.messages[0].content.startsWith('Eres un extractor de perfiles. Responde SOLO con JSON válido'), true);
  const prompt = body.messages[1].content;
  assert.ok(prompt.startsWith(CONTACTO_DIRECTO_PROMPT));
  assert.ok(prompt.includes('\n### Regla exclusiva de la carga de Backoffice\nEsta regla sustituye la regla anterior sobre externalId.'));
  assert.ok(prompt.includes(`\n\n### ARGUMENTS JSON START\nrawText: ${JSON.stringify(byId['cv-01'].text)}\nextractedLinks: []\nsectors: [{"key":1005200001,"value":"Tecnología"},`));
  assert.ok(prompt.includes('\nskillCategories: [{"key":1001100001,"value":"Competencias técnicas"},{"key":1001100002,"value":"Competencias personales"}]\n### ARGUMENTS JSON END\n'));
  assert.ok(prompt.endsWith('### ARGUMENTS JSON END\n'));
});
check('dedup: the backend team\'s sample extraction is read like Java and matches Eudora', () => {
  const sample = readFileSync(new URL('./fixtures/eudora-extraction.json', import.meta.url), 'utf8');
  for (const content of [sample, '```json\n' + sample + '\n```']) {
    const extracted = parseExtraction(content);
    assert.deepEqual([extracted.firstName, extracted.lastName, extracted.email], ['Eudora', 'Téllez Armenta', 'eudora.tellez@example.com']);
    assert.equal(ruleOnExtraction(extracted, DEDUP_BASE).duplicateId, 1001);
  }
});
check('dedup: missing name → "Candidato Desconocido"; invalid email → null; bad JSON fails', () => {
  const e = parseExtraction('{"firstName":"Alex","lastName":null,"email":"no es correo"}');
  assert.deepEqual([e.firstName, e.lastName, e.email], ['Candidato', 'Desconocido', null]);
  assert.equal(parseExtraction('{"firstName":" Sin especificar ","lastName":"X","email":null}').firstName, 'Candidato');
  assert.throws(() => parseExtraction('{"lastName":"X"}'));
  assert.throws(() => parseExtraction('{"firstName":"A","lastName":"B"} extra'));
  // Same email, different name → new candidate (SED-1565).
  assert.equal(ruleOnExtraction({ firstName: 'José', lastName: 'Pérez', email: 'jl.perez@example.com' }, DEDUP_BASE).duplicateId, null);
  assert.equal(ruleOnExtraction({ firstName: 'JOSE LUIS', lastName: 'perez garcia', email: 'JL.Perez@example.com' }, DEDUP_BASE).duplicateId, 1002);
});
check('dedup: cost uses gpt-4.1 cached input and Jev\'s free output', () => {
  assert.equal(Math.round(openaiCost({ inputTokens: 12000, cachedTokens: 10000, outputTokens: 1500 }) * 1e6), 2000 * 2 + 10000 * 0.5 + 1500 * 8);
  assert.equal(jevCost({ inputTokens: 1_000_000, outputTokens: 50 }), 0.042);
});
check('dedup: verdicts and the 1,000-CV projection', () => {
  assert.equal(verdict(1001, 1001), 'ok');
  assert.equal(verdict(1009, null), 'fp');
  assert.equal(verdict(null, 1002), 'fn');
  assert.equal(verdict(1005, 1006), 'wrong');
  const p = project({ total: 1000, dupRate: 0.2, extraction: { cost: 0.03, latency: 10000 }, jev: { cost: 0.0001, latency: 300 } });
  assert.equal(Math.round(p.actual.cost * 100), 3000);
  assert.equal(Math.round(p.java.cost * 100), 2400);
  assert.equal(Math.round(p.jev.cost * 1000), 24020);
});

check("dedup: Jev v2 asks only the holder's name, any order; no exact question for Candidato Desconocido", () => {
  const pool = jevPool({ text: byId['cv-09'].text, base: DEDUP_BASE });
  const req = buildJevDedupRequest({ text: byId['cv-09'].text, pool, model: 'jev-latest' });
  assert.deepEqual(Object.keys(req.questions), ['persona_1007']);
  const q = buildJevDedupRequest({ text: byId['cv-04'].text, pool: jevPool({ text: byId['cv-04'].text, base: DEDUP_BASE }), model: 'jev-latest' }).questions.exacto_1002;
  assert.ok(q.instructions.includes('"José Luis Pérez García"') && q.instructions.includes('el orden') && !q.instructions.includes('@'));
  assert.equal(JEV_QUESTION_VERSION, 2);
});
check("dedup: the corrected regex is Jev-only; Java keeps the motor's", () => {
  assert.deepEqual(findEmailsSplitPipes(byId['cv-12'].text), ['paola.gn@example.com']);
  assert.deepEqual(jevPool({ text: byId['cv-12'].text, base: DEDUP_BASE }).map((p) => p.record.talentId), [1009]);
  assert.deepEqual(jevPool({ text: byId['cv-12'].text, base: DEDUP_BASE, splitPipes: false }).length, 0);
  assert.equal(checkWithJava({ text: byId['cv-12'].text, base: DEDUP_BASE, nameMode: 'phrase' }).duplicateId, null);
});
asyncCheck('dedup: "reusar guardada" replays saved OpenAI runs without calling anyone', async () => {
  const saved = { 'cv-01': [{ provider: 'openai', caseId: 'cv-01', runIndex: 1, ok: true, duplicateId: 1001, usage: {} }] };
  const events = [];
  await runDedup({ base: DEDUP_BASE, cases: [byId['cv-01']], attempts: 1, nameMode: 'phrase', jev: null, openai: { mode: 'reuse', saved } }, (e) => events.push(e), new AbortController().signal);
  assert.deepEqual(events.map((e) => e.type), ['java', 'run']);
  assert.equal(events[1].run.reused, true);
});
check('dedup: history entries round-trip, import the first export format, and feed "reusar guardada"', () => {
  const plan = { base: DEDUP_BASE, cases: [byId['cv-01']], attempts: 1, nameMode: 'phrase', jev: null, openai: { mode: 'query', maxTokens: 16000 } };
  const runs = [{ provider: 'openai', caseId: 'cv-01', runIndex: 1, ok: true, duplicateId: 1001, raw: { big: true }, extracted: {} }];
  const entry = buildEntry({ plan, java: {}, runs });
  assert.equal(entry.runs[0].raw, undefined);
  assert.equal(entryToState(entry).plan.cases[0].text, byId['cv-01'].text);
  assert.deepEqual(Object.keys(savedExtractions([entry], DEDUP_CASES)), ['cv-01']);
  const old = importJson({ exportedAt: '2026-11-30T18:27:19.663Z', settings: { attempts: 1, nameMode: 'phrase', jev: { threshold: 0.5 }, openai: { model: 'gpt-4.1', maxTokens: 16000 } }, cases: [{ id: 'cv-01', expected: { rule: 1001, person: 1001 }, java: { duplicateId: 1001 } }], runs });
  assert.equal(old.settings.jev.questionVersion, 1);
  assert.equal(old.settings.openai.mode, 'query');
  assert.equal(old.java['cv-01'].duplicateId, 1001);
  assert.throws(() => importJson({ hello: 1 }));
  assert.deepEqual(loadHistory(), []); // no localStorage in Node: degrades to empty
});

check('proxy: only the routes the lab uses reach the providers', () => {
  assert.equal(resolveTarget('openai', 'chat/completions', 'POST').url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(resolveTarget('openai', '/models/', 'get').url, 'https://api.openai.com/v1/models');
  assert.equal(resolveTarget('jev', 'systemone', 'POST').url, 'https://api.typesafe.ai/v1/systemone');
  assert.equal(resolveTarget('openai', 'files', 'GET').status, 404);
  assert.equal(resolveTarget('openai', 'chat/completions', 'GET').status, 405);
  assert.equal(resolveTarget('evil', 'x', 'GET').status, 404);
  assert.equal(resolveTarget('openai', 'models', 'GET', { OPENAI_BASE_URL: 'https://proxy.example.com/v1/' }).url, 'https://proxy.example.com/v1/models');
});
check('proxy: the viewer key wins over the server key; malformed keys are ignored', () => {
  assert.equal(pickKey('openai', 'sk-user', { OPENAI_API_KEY: 'sk-server' }), 'sk-user');
  assert.equal(pickKey('openai', '', { OPENAI_API_KEY: 'sk-server' }), 'sk-server');
  assert.equal(pickKey('jev', 'bad key x', { TYPESAFE_API_KEY: 'tk' }), 'tk');
  assert.equal(pickKey('jev', undefined, {}), null);
});

check('reference evaluation: complete, current, and usable without keys', () => {
  assert.ok(isExample(EXAMPLE_ENTRY));
  assert.equal(EXAMPLE_ENTRY.cases.length, 12);
  for (const c of EXAMPLE_ENTRY.cases) assert.equal(c.text, byId[c.id].text, c.id); // same CV texts as the lab
  const state = entryToState(EXAMPLE_ENTRY);
  assert.equal(state.plan.example, true);
  const rows = perCase({ cases: state.plan.cases, java: state.java, runs: state.runs });
  const s = summarize({ rows, runs: state.runs, attempts: state.plan.attempts });
  assert.deepEqual([s.java.ok, s.jev.ok, s.openai.ok], [9, 12, 12]);
  assert.equal(EXAMPLE_ENTRY.runs.filter((r) => r.provider === 'openai' && r.raw).length, 0);
  assert.ok(!/sk-[A-Za-z0-9_-]{16,}/.test(JSON.stringify(EXAMPLE_ENTRY)), 'no keys in the bundled example');
  assert.equal(Object.keys(savedExtractions(withExample([]), DEDUP_CASES)).length, 12); // "Reutilizar resultado guardado" without an OpenAI key
  assert.equal(withExample([EXAMPLE_ENTRY]).length, 1);
  assert.equal(withExample([{ ...EXAMPLE_ENTRY, id: EXAMPLE_ENTRY.originalId, example: undefined }]).length, 1); // the original run isn't listed twice
  assert.equal(isExample(importJson(JSON.parse(JSON.stringify(EXAMPLE_ENTRY)))), false); // a re-import is an ordinary entry
});

let failed = 0;
for (const { name, fn } of checks) {
  try {
    await fn();
    console.log(`✓ ${name}`);
  } catch (error) {
    failed++;
    console.error(`✗ ${name}\n  ${error.message}`);
  }
}
console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
