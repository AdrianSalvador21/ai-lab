// Duplicates lab: three ways to tell whether an uploaded CV belongs to someone already in the base.
//   java   → regex emails + email lookup + normalized name searched in the CV text. No AI.
//   jev    → same lookup, then Jev answers two `noul` questions per matching record (exact data / same person).
//   openai → the Backoffice upload's current extraction, replicated exactly, then SED-1565's rule on its output.
// Replicated from stratis-motor-ai-automation-be-java, branch feature/SED-1549-backoffice-cv-upload @ 1ab2d30:
//   ContactoDirectoCvParserStrategy (EMAIL pattern, parse(), extractBackofficeCv, normalize/text)
//   OpenAIConsumerService.executePromptForTalentProfileDto (request body, system message)
//   PdfTextExtractor.normalize (applied to PDF text by CvTextExtractor)
// The API keys are added by the Vite proxy (/api/openai, /api/jev), never here.
import { CONTACTO_DIRECTO_PROMPT, CATALOGS, BACKOFFICE_RULE, EXTRACTION_SYSTEM_MESSAGE } from './extraction-source.js';
import { ProviderError, readJson } from './openai.js';
import { providerFetch } from './keys.js';

// ---------- Java pieces, ported as-is ----------

// ContactoDirectoCvParserStrategy.EMAIL, unchanged (it accepts "|" and digits in the local part).
const EMAIL_SOURCE =
  "[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+";
const EMAIL_ALL = () => new RegExp(EMAIL_SOURCE, 'g');
const EMAIL_FULL = new RegExp(`^(?:${EMAIL_SOURCE})$`);

// PdfTextExtractor.normalize. CvTextExtractor applies it to PDF only; DOC/DOCX text is used as POI returns it.
export function pdfNormalize(text) {
  if (text == null) return '';
  return text
    .replace(/ /g, ' ')
    .replace(/[\t\r]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .replace(/ +/g, ' ')
    .trim();
}

// ContactoDirectoCvParserStrategy.text(value, maxLength).
function javaText(value, maxLength = Number.MAX_SAFE_INTEGER) {
  if (value == null) return null;
  const trimmed = String(value).trim();
  if (!trimmed || trimmed.toLowerCase() === 'null' || trimmed.toLowerCase() === 'sin especificar') return null;
  return trimmed.slice(0, maxLength);
}

// ConstantsDefaultValues.CANDIDATE_WITHOUT_IDENTITY_*.
export const UNKNOWN_NAME = { firstName: 'Candidato', lastName: 'Desconocido' };
const isUnknown = (r) => r.firstName === UNKNOWN_NAME.firstName && r.lastName === UNKNOWN_NAME.lastName;

// ---------- Shared rule pieces (SED-1565: same email AND same normalized full name) ----------

// What "normalized" means isn't written anywhere yet; the lab uses: lowercase, no accents, only letters/digits, single spaces.
export function normName(value) {
  return String(value ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}
export const fullName = (r) => `${r.firstName ?? ''} ${r.lastName ?? ''}`.trim();

// Every email the regex finds, in order, once each (the motor's parse() keeps only the first one).
export function findEmails(text) {
  const seen = new Set();
  const list = [];
  for (const [email] of String(text ?? '').matchAll(EMAIL_ALL())) {
    const key = email.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      list.push(email);
    }
  }
  return list;
}

// Like GET /candidate/matching/email (LOWER(tp.email) = trim().toLowerCase()), but returning every match instead of LIMIT 1.
export function lookupByEmail(base, email) {
  const key = String(email ?? '').trim().toLowerCase();
  return key ? base.filter((r) => String(r.email ?? '').toLowerCase() === key) : [];
}

// Is the record's full name written in the CV? 'phrase' = the words together and in order; 'words' = every word, anywhere.
export function nameInText(record, normalizedText, mode = 'phrase') {
  const name = normName(fullName(record));
  if (!name) return false;
  if (mode === 'words') {
    const words = new Set(normalizedText.split(' '));
    return name.split(' ').every((w) => words.has(w));
  }
  return ` ${normalizedText} `.includes(` ${name} `);
}

// ---------- Method 1: Java text search ----------

export function checkWithJava({ text, base, nameMode }) {
  const started = performance.now();
  const emails = findEmails(text);
  const normalizedText = normName(text);
  const matches = [];
  for (const email of emails) {
    for (const record of lookupByEmail(base, email)) {
      if (!matches.some((m) => m.record.talentId === record.talentId)) {
        matches.push({ record, email, nameFound: nameInText(record, normalizedText, nameMode) });
      }
    }
  }
  const hit = matches.find((m) => m.nameFound);
  return {
    latencyMs: performance.now() - started,
    emails,
    matches,
    duplicateId: hit ? hit.record.talentId : null,
  };
}

// Proposed fix for the regex (Jev only; the Java method keeps the motor's regex as-is):
// "|" is a separator in CV headers, never part of an address, so it's turned into a space before searching.
export const findEmailsSplitPipes = (text) => findEmails(String(text ?? '').replace(/\|/g, ' '));

// Records Jev is asked about: the email matches; optionally also records whose name (every word) is in the CV.
// The name search over the whole base doesn't exist today: with the real base it would mean checking every name against the text.
export function jevPool({ text, base, includeNameSearch, splitPipes = true }) {
  const normalizedText = normName(text);
  const emailsOf = splitPipes ? findEmailsSplitPipes : findEmails;
  const pool = [];
  const add = (record, via) => {
    const found = pool.find((p) => p.record.talentId === record.talentId);
    if (found) found.via.add(via);
    else pool.push({ record, via: new Set([via]) });
  };
  for (const email of emailsOf(text)) for (const record of lookupByEmail(base, email)) add(record, 'email');
  if (includeNameSearch) {
    for (const record of base) if (!isUnknown(record) && nameInText(record, normalizedText, 'words')) add(record, 'name');
  }
  return pool.map((p) => ({ record: p.record, via: [...p.via] }));
}

// ---------- Method 2: Jev ----------

// v2 (2026-11-30), after the first run: the email is no longer asked (Java's lookup already matched it exactly),
// and the name accepts other case, accents, punctuation and order. v1 asked for name + email "with any other
// difference counting as different", and Jev rejected "IVAN ORTEGA RIOS" (0.48) and "Pérez García, José Luis" (0.12).
export const JEV_QUESTION_VERSION = 2;

const quoted = (record) => `"${fullName(record)}"`;

export function buildJevDedupRequest({ text, pool, model }) {
  const questions = {};
  for (const { record } of pool) {
    // A record saved as "Candidato Desconocido" has no name to compare: only the same-person question applies.
    if (!isUnknown(record)) {
      questions[`exacto_${record.talentId}`] = {
        type: 'noul',
        instructions: `¿El titular de este CV se llama ${quoted(record)}? Cuenta como el mismo nombre aunque cambien mayúsculas, acentos, signos o el orden (por ejemplo, apellidos primero). No cuenta si falta o sobra un nombre o apellido, ni si ese nombre es de otra persona del CV, como una referencia.`,
        criteria: {
          true: `El nombre completo del titular es ${quoted(record)}, con todos sus nombres y apellidos.`,
          false: 'Al nombre del titular le falta o le sobra un nombre o apellido, es otro nombre, o ese nombre aparece en el CV pero no es del titular.',
        },
      };
    }
    const name = isUnknown(record) ? 'sin nombre registrado (la base guarda "Candidato Desconocido")' : quoted(record);
    questions[`persona_${record.talentId}`] = {
      type: 'noul',
      instructions: `¿El titular de este CV es la misma persona que el candidato ya registrado con nombre ${name} y correo "${record.email}", aunque el nombre o el correo estén escritos distinto en el CV?`,
      criteria: {
        true: 'Es la misma persona que ya está registrada.',
        false: 'Es otra persona.',
      },
    };
  }
  return { model, state: text, questions };
}

export async function checkWithJev({ text, base, settings, signal }) {
  const pool = jevPool({ text, base, includeNameSearch: settings.includeNameSearch, splitPipes: settings.splitPipes !== false });
  if (pool.length === 0) {
    // Nothing to compare: Jev is never called and the CV goes on to the normal extraction.
    return { called: false, latencyMs: 0, usage: { inputTokens: 0, outputTokens: 0 }, pool: [], answers: [], duplicateId: null, reviewId: null, request: null, raw: null };
  }
  const body = buildJevDedupRequest({ text, pool, model: settings.model });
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
  const answers = pool.map(({ record, via }) => {
    const asked = Boolean(body.questions[`exacto_${record.talentId}`]);
    const exact = asked ? raw?.answers?.[`exacto_${record.talentId}`]?.noul : null;
    const person = raw?.answers?.[`persona_${record.talentId}`]?.noul;
    if ((asked && typeof exact !== 'number') || typeof person !== 'number') {
      throw new ProviderError(`Falta la respuesta de Jev para el registro ${record.talentId}`, { latencyMs, raw, usage });
    }
    return { talentId: record.talentId, via, exact, person };
  });
  const best = (key, min) => {
    const top = answers.filter((a) => typeof a[key] === 'number' && a[key] >= min).sort((a, b) => b[key] - a[key])[0];
    return top ? top.talentId : null;
  };
  const duplicateId = best('exact', settings.threshold);
  const reviewId = duplicateId == null ? best('person', settings.reviewThreshold) : null;
  return { called: true, questionVersion: JEV_QUESTION_VERSION, latencyMs, usage, pool: pool.map((p) => ({ talentId: p.record.talentId, via: p.via })), answers, duplicateId, reviewId, request: body, raw };
}

// ---------- Method 3: OpenAI, the Backoffice extraction as it runs today ----------

// BACKOFFICE_RULE (appended by extractBackofficeCv) and EXTRACTION_SYSTEM_MESSAGE come from the Java source too.
export { EXTRACTION_SYSTEM_MESSAGE };

// Jackson's writeValueAsString for a String or List<NameValuePair> matches JSON.stringify (no spaces, UTF-8 kept).
// The Backoffice text never carries the ### INICIO_HIPERVINCULOS_EXTRAIDOS block, so extractedLinks is always [].
export function buildExtractionPrompt(text) {
  let prompt = CONTACTO_DIRECTO_PROMPT + BACKOFFICE_RULE;
  prompt += '\n\n### ARGUMENTS JSON START\n';
  prompt += `rawText: ${JSON.stringify(text)}\n`;
  prompt += 'extractedLinks: []\n';
  for (const name of ['sectors', 'languages', 'languageLevels', 'educationTypes', 'skillCategories']) {
    prompt += `${name}: ${JSON.stringify(CATALOGS[name])}\n`;
  }
  prompt += '### ARGUMENTS JSON END\n';
  return prompt;
}

// The model and parameters are fixed in executePromptForTalentProfileDto; only max_tokens reads OPENAI_MAX_TOKENS,
// and Math.max(…, 16000) makes it 16000 unless Variables sets something larger.
export const EXTRACTION_MODEL = 'gpt-4.1';
export function buildExtractionRequest(text, maxTokens = 16000) {
  return {
    model: EXTRACTION_MODEL,
    temperature: 0.0,
    max_tokens: maxTokens,
    top_p: 1.0,
    frequency_penalty: 0.0,
    presence_penalty: 0.0,
    messages: [
      { role: 'system', content: EXTRACTION_SYSTEM_MESSAGE },
      { role: 'user', content: buildExtractionPrompt(text) },
    ],
  };
}

// Same checks as extractWithIA: optional ``` fence, strict JSON, an object with firstName and lastName, then normalize().
export function parseExtraction(content) {
  let json = String(content ?? '').trim();
  if (json.startsWith('```json') && json.endsWith('```')) json = json.slice(7, -3).trim();
  else if (json.startsWith('```') && json.endsWith('```')) json = json.slice(3, -3).trim();
  const root = JSON.parse(json);
  if (!root || typeof root !== 'object' || Array.isArray(root) || !('firstName' in root) || !('lastName' in root)) {
    throw new Error('La extracción no trae un objeto con firstName y lastName');
  }
  let firstName = javaText(root.firstName, 150);
  let lastName = javaText(root.lastName, 150);
  if (firstName == null || lastName == null) ({ firstName, lastName } = UNKNOWN_NAME);
  const email = javaText(root.email);
  return {
    firstName,
    lastName,
    email: email != null && email.length <= 100 && EMAIL_FULL.test(email) ? email : null,
    profile: root,
  };
}

// SED-1565's rule applied to what the extraction returned: same email and same normalized full name.
export function ruleOnExtraction(extracted, base) {
  if (!extracted.email) return { matches: [], duplicateId: null };
  const name = normName(fullName(extracted));
  const matches = lookupByEmail(base, extracted.email).map((record) => ({ record, sameName: normName(fullName(record)) === name }));
  const hit = matches.find((m) => m.sameName);
  return { matches, duplicateId: hit ? hit.record.talentId : null };
}

export async function checkWithOpenAI({ text, base, settings, signal }) {
  const body = buildExtractionRequest(text, settings.maxTokens);
  const started = performance.now();
  const response = await providerFetch('openai', 'chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  const raw = await readJson(response);
  const latencyMs = Math.round(performance.now() - started);
  if (!response.ok) throw new ProviderError(`HTTP ${response.status}: ${raw?.error?.message ?? response.statusText}`, { latencyMs, raw });

  const usage = {
    inputTokens: raw?.usage?.prompt_tokens ?? 0,
    cachedTokens: raw?.usage?.prompt_tokens_details?.cached_tokens ?? 0,
    outputTokens: raw?.usage?.completion_tokens ?? 0,
  };
  const content = raw?.choices?.[0]?.message?.content;
  if (content == null) throw new ProviderError('La respuesta no trae contenido', { latencyMs, raw, usage });
  let extracted;
  try {
    extracted = parseExtraction(content);
  } catch (error) {
    // The motor marks the item FAILED here ("La extracción no devolvió un perfil válido.").
    const truncated = raw?.choices?.[0]?.finish_reason === 'length';
    throw new ProviderError(truncated ? 'La respuesta se cortó por max_tokens' : `Extracción inválida: ${error.message}`, { latencyMs, raw, usage });
  }
  const rule = ruleOnExtraction(extracted, base);
  return { latencyMs, usage, extracted, matches: rule.matches, duplicateId: rule.duplicateId, raw };
}

// ---------- Cost ----------

// USD per 1M tokens. gpt-4.1 list price (developers.openai.com, standard tier); cached input applies because the
// prompt's fixed 10k-token prefix is above OpenAI's 1,024-token caching minimum. Jev's price is TypeSafe's claim.
export const DEDUP_PRICES = { openai: { in: 2, cachedIn: 0.5, out: 8 }, jev: { in: 0.042, out: 0 } };

export function openaiCost(usage, price = DEDUP_PRICES.openai) {
  const fresh = Math.max(0, (usage?.inputTokens ?? 0) - (usage?.cachedTokens ?? 0));
  return (fresh * price.in + (usage?.cachedTokens ?? 0) * price.cachedIn + (usage?.outputTokens ?? 0) * price.out) / 1e6;
}
export function jevCost(usage, price = DEDUP_PRICES.jev) {
  return ((usage?.inputTokens ?? 0) * price.in + (usage?.outputTokens ?? 0) * price.out) / 1e6;
}

// Rough estimate before running: ~4 characters per token in Spanish; ~1,500 output tokens for a full profile (a real
// extraction shared by the backend team, scripts/fixtures/eudora-extraction.json, is ~5.6k characters).
export const estimateTokens = (chars) => Math.round(chars / 4);
export function estimateExtraction(text) {
  const inputTokens = estimateTokens(EXTRACTION_SYSTEM_MESSAGE.length + buildExtractionPrompt(text).length);
  return { inputTokens, outputTokens: 1500, cost: openaiCost({ inputTokens, outputTokens: 1500 }) };
}
export function estimateJev(text, poolSize) {
  if (!poolSize) return { inputTokens: 0, cost: 0 };
  const inputTokens = estimateTokens(text.length + poolSize * 600);
  return { inputTokens, cost: jevCost({ inputTokens }) };
}

// ---------- Runner ----------

/**
 * Java runs once per case (it's deterministic). Jev and OpenAI run `attempts` times per case,
 * sequential within a provider and in parallel with each other, like the scoring lab.
 * onEvent: { type: 'java' | 'start' | 'run', ... }
 */
export async function runDedup(plan, onEvent, signal) {
  for (const c of plan.cases) {
    onEvent({ type: 'java', caseId: c.id, result: checkWithJava({ text: c.text, base: plan.base, nameMode: plan.nameMode }) });
  }
  // OpenAI "reusar guardada": the saved extraction of each case is replayed, with no call and no spend.
  if (plan.openai?.mode === 'reuse') {
    for (const c of plan.cases) {
      for (const run of plan.openai.saved?.[c.id] ?? []) onEvent({ type: 'run', run: { ...run, caseId: c.id, reused: true } });
    }
  }
  const providers = [];
  if (plan.jev) providers.push(['jev', checkWithJev, plan.jev]);
  if (plan.openai && plan.openai.mode !== 'reuse') providers.push(['openai', checkWithOpenAI, plan.openai]);
  await Promise.all(
    providers.map(async ([provider, check, settings]) => {
      for (const c of plan.cases) {
        for (let runIndex = 1; runIndex <= plan.attempts; runIndex++) {
          if (signal.aborted) return;
          onEvent({ type: 'start', provider, caseId: c.id, runIndex });
          try {
            const result = await check({ text: c.text, base: plan.base, settings, signal });
            onEvent({ type: 'run', run: { provider, caseId: c.id, runIndex, ok: true, ...result } });
            // Jev isn't called when nothing matches; one attempt is enough to record that.
            if (provider === 'jev' && !result.called) break;
          } catch (error) {
            if (error?.name === 'AbortError' || signal.aborted) return;
            onEvent({
              type: 'run',
              run: { provider, caseId: c.id, runIndex, ok: false, error: error?.message ?? String(error), latencyMs: error?.details?.latencyMs ?? null, usage: error?.details?.usage ?? null, raw: error?.details?.raw ?? null },
            });
          }
        }
      }
    }),
  );
}
