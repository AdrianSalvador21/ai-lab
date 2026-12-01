# Scoring Lab — OpenAI (current prompt) vs. Jev

Local lab that scores the same synthetic candidates with the motor IA's current OpenAI prompt and with TypeSafe's Jev, several times each, to compare speed, consistency, agreement, and cost. Spec: workspace `specs/07-ai-scoring-lab-openai-vs-jev.md`.

## Setup

Requires Node 18+.

```bash
cd tools/ai-scoring-lab
npm install
cp .env.example .env.local   # fill OPENAI_API_KEY and/or TYPESAFE_API_KEY
npm run dev                  # http://localhost:5173
```

- **Keys** live only in `.env.local` (gitignored). The Vite dev server adds them to each request server-side (`/api/openai/*`, `/api/jev/*`); the browser never sees them. Restart `npm run dev` after editing `.env.local`.
- **One key is enough.** With only `OPENAI_API_KEY`, the lab measures OpenAI alone, and Jev shows "Sin key".
- **`npm run check`** runs offline self-checks for the scoring rules and the prompt replica.

## Using it

The lab opens on **Inicio**, which describes both exercises and the methods compared. The **Evaluación de candidatos** tab works in three screens:

1. **Configuración de la evaluación**: vacancy, candidates, OpenAI model, include Jev, and executions per candidate. Press **Ejecutar evaluación**.
2. **Resumen de resultados**: the conclusion, four main indicators (agreement between models, consistency, response time, cost), the score-comparison criterion, and a per-candidate table with a filter. Score variation, p95, tokens, ranking and every execution per candidate are under **Detalle técnico**.
3. **Análisis de candidato**: each model's result, the evaluation per criterion for a chosen execution (with the objective reference from the CV), the score per execution, and OpenAI's text.

**Ajustes avanzados** (inside the configuration) holds the temperature, the maximum response tokens, Jev's experience criterion, prices, the test-data editor, and "Restaurar datos originales". **Ajustes** (top right) shows the provider connections and also edits the Jev model and prices. **Metodología** shows the exact request each model receives.

## What is replicated, exactly

Source: `stratis-motor-ai-automation-be-java` @ `b228f80`.

| Motor | Lab |
| --- | --- |
| System message in `OpenAIConsumerService.evaluateSingleCandidate` | `src/lib/prompts.js` → `SYSTEM_MESSAGE` |
| `prompts/evaluation-template.txt` (git blob, LF) with literal `{{ }}` | `src/lib/motor-template.js` (generated, verbatim) |
| `buildCriteriaFromVacancy` — `HashMap` order, `List.toString()`, experience heuristic (incl. "semi senior" → 5) | `buildCriteriaText` |
| `buildResumeText` — labels, separators, null lines omitted | `buildResumeText` |
| Candidates-Java formats: dates as `yyyy-MM-dd`, `currentSalary` as a `Double` (`String.valueOf` → `38000.0`) | `demo-data.js`, `javaDouble` |
| Fallbacks: `job_title` = title → profile name → "Puesto"; candidate seniority = `jobSeniority` → `seniorityInTheJob` | `buildCriteria`, `buildResumeText` |
| `OpenAIConfig` defaults: `gpt-4.1-mini`, temperature `0.1`, `max_tokens` `500` | `App.jsx` → `DEFAULT_SETTINGS` |
| Body `{ model, temperature, max_tokens, messages }` to `/chat/completions` | `src/lib/openai.js` |

**Not known from code.** The Variables service can override `OPENAI_MODEL`, `OPENAI_TEMPERATURE` and `OPENAI_MAX_TOKENS`; their production values aren't in any repo. If they differ from the defaults, set them in Ajustes avanzados.

**Not sent, on purpose.** The motor sends `base-screening-prompt.txt` (weights and category ranges) and `diversity-inclusive-guidelines.txt` in a separate call that the scoring call never sees, because Chat Completions is stateless. The lab replicates that: OpenAI scores without them.

**Model list.** The model selector reads `GET /v1/models` from your account. It only lists models that accept the motor's exact parameters (`temperature` + `max_tokens`). Reasoning models (o1/o3/o4/gpt-5…) and non-chat models are hidden.

If any of the motor files above change after `b228f80`, re-check this table and regenerate `motor-template.js` from the new blob.

## How Jev is asked

Jev doesn't generate text, so it gets the same criteria + CV text as its `state`, and six `score` questions:
- five rubrics (5 levels each, from "No cumple" to "Cumple totalmente");
- one global category.

**What counts as experience** is a setting (Ajustes avanzados › Jev: criterio de experiencia), because the motor never defines it: `Años totales` (default, closest to what OpenAI receives) or `Años en el puesto` (only experience related to `job_title`). It only changes the wording of Jev's experience question; OpenAI's request stays identical to the motor.

Each answer's position is normalized to 0–100. The overall is computed here with the motor's weights: 40% required skills, 25% experience, 20% English, 10% education, 5% preferred skills.

## Objective reference

The candidate detail shows, without AI, how many of the vacancy's required and preferred skills appear as whole words in the same CV text both AIs receive (`src/lib/reference.js`), and how far each AI's skills rubrics are from it. Synonyms aren't detected. Experience gets facts only (years asked vs. years in the CV), since relevance is a judgement call.

## Limits of the comparison

- **Scores and categories only.** Jev gives no strengths, weaknesses, or red flags.
- **What OpenAI's score reflects.** Its returned overall is what the motor stores today (`affinity = Math.round(overall_score)`) and doesn't follow the weights, which are never sent. Results default to OpenAI's rubrics recomputed with 40/25/20/10/5, the same way Jev's overall is computed; a toggle switches to the stored score.
- **Motor rules replicated.** An OpenAI overall below 5 (or missing) counts as a failed evaluation, as in the motor. Each score also shows the Backoffice affinity label (Máximo 100 · Alto 80–99 · Medio 70–79 · Bajo <70), whose cuts differ from the prompt's categories.
- **Two rubrics have no reference.** English and education are scored without anything to compare against: the motor never states the vacancy's English level, and `education_requirements` is always `Any`.
- **Vendor claims vs. measurements.** Jev's speed and cost figures are TypeSafe's claims; the lab reports only what it measures. OpenAI cost uses the list price of the chosen model (`src/lib/models.js`, from developers.openai.com, checked 2026-10-29); models without a known price show "—" until you enter one in Ajustes.
- **Early access.** Jev's API format comes from its public docs (2026-10-28) and may change.
- **Synthetic data only.** Everything in the demo data is sent to OpenAI and TypeSafe.

## Detección de duplicados (tab)

Compares three ways to tell, **before** the extraction, whether an uploaded CV belongs to someone already in the base. The rule is the one planned for SED-1565: same email **and** same normalized full name means duplicate; same email with another name is a new candidate.

| Method | What it does | AI calls |
| --- | --- | --- |
| **Java · búsqueda de texto** | Java's email regex finds every email in the CV text, the base is searched by each one (`LOWER(email)`), and each match's normalized name (no case, accents or punctuation) is searched in the normalized text, either together and in order, or as separate words. | none |
| **Jev** | Same email lookup. For each match, one request asks two `noul` questions: *exact data* (name and email of the holder, decides the duplicate above a threshold) and *same person* (a probability, even if written differently; above a second threshold it's flagged "posible duplicado"). There is no call when no email matches. Optionally, it also asks about records whose name appears in the CV; that name search over the whole base doesn't exist today. | 1 per CV with an email match |
| **OpenAI · extracción actual** | The Backoffice upload's extraction, replicated exactly, then the rule on the extracted `firstName`/`lastName`/`email`. | 1 per CV |

**Replicated exactly, from `stratis-motor-ai-automation-be-java`, branch `feature/SED-1549-backoffice-cv-upload` @ `1ab2d30`.** The Backoffice upload isn't on `master` yet.

| Motor | Lab |
| --- | --- |
| `CvTextExtractor`: PDF → PDFBox + `PdfTextExtractor.normalize()`; DOC/DOCX → POI, not normalized | `dedup-data.js` texts; `pdfNormalize` (`npm run check` asserts every PDF text is already normalized) |
| `ContactoDirectoCvParserStrategy.EMAIL` (accepts `\|` in the local part) | `findEmails` |
| `talent-profile-extraction-from-contacto-directo-prompt.txt` + Backoffice rule text block + `### ARGUMENTS JSON` (rawText, `extractedLinks: []`, the 5 `CatalogsUtil` catalogs as Jackson JSON) | `buildExtractionPrompt`; prompt, rule, catalogs and system message are generated into `src/lib/extraction-source.js` |
| `executePromptForTalentProfileDto`: `gpt-4.1`, temperature 0, `max_tokens` 16000, top_p 1, penalties 0, system message | `buildExtractionRequest` |
| Response handling: optional ``` fence, strict JSON, `firstName`/`lastName` required, `text()` trimming, "Candidato Desconocido", email validated with the same regex | `parseExtraction` (checked against a real extraction from the backend team, `scripts/fixtures/eudora-extraction.json`) |

Regenerate the copied sources after the motor changes: `node scripts/sync-dedup-sources.mjs [git-ref]`. It only reads with `git show`.

**Data.** There are 10 registered candidates and 12 synthetic CVs, each with a trap: case and accents, a name split over two lines, surnames first, an incomplete name, a shared email, a reference's email, "Candidato Desconocido" in the base, no email, a new candidate, and an email glued to `|`. Each CV has two expected answers: the rule's, and the real one (is it really someone registered?).

**Not replicated.** These are left out:
- PDFBox's reading order for multi-column layouts.
- The real database query time (equal for the three, and not included).
- SED-1565's exact name normalization, which isn't written anywhere yet; the lab's normalization is stated above.

**Cost.** gpt-4.1 at list price ($2 input, $0.50 cached input, $8 output per million tokens). The extraction prompt's fixed ~10k-token prefix qualifies for OpenAI's automatic caching, and the cached tokens OpenAI reports are priced as cached. Jev is $0.042 per million input tokens (TypeSafe's figure). The "Impacto estimado" section projects each flow's cost from the measured averages and a duplicate share you choose.

### Duplicados: changes after the first run (2026-11-30)

- **Jev questions v2.** The first run scored Jev 9/12: it rejected "IVAN ORTEGA RIOS" at 0.48 and "Pérez García, José Luis" at 0.12, because v1 asked about name + email and said "any other difference counts as different". v2 doesn't ask about the email (Java's lookup already matched it exactly). It asks whether the holder's name is the registered one, accepting other case, accents, punctuation and order, and rejecting a missing or extra name or a reference's name. A record saved as "Candidato Desconocido" only gets the same-person question. The same-person question is unchanged. Each run records its `questionVersion`.
- **Corrected regex, Jev only.** Jev's email lookup turns `|` into a space before running Java's regex, so `6789|paola.gn@example.com` is read as `paola.gn@example.com`. This is a toggle in "Cómo comparar". The Java method keeps the motor's regex on purpose, to show what text matching alone misses.
- **OpenAI: Ejecutar consulta / Reutilizar resultado guardado / Excluir.** "Reutilizar resultado guardado" replays the latest saved extraction of each CV, with no call and no spend. It only uses one whose CV text and motor commit match the current ones. The extraction runs at temperature 0, so it's normally stable.
- **Historial** (also in the header). Every finished run (stopped ones included, marked) is saved in this browser's `localStorage`, keeping the latest 25. OpenAI's raw response is left out to save space; the parsed profile is kept. From there each run can be viewed, downloaded, deleted, or imported back. Import accepts the lab's JSON and the first export format.

### Design (2026-11-30)

The interface follows the approved "v2 · Simple" design (canvas *Scoring Lab Duplicados ejecutivo*): the Stratis palette and type from the Backoffice (`colors.scss`: navy `#0C1137` / `#3F5073`, orange `#F86F35`; Poppins and Open Sans), context before configuration, only the essentials visible with the rest under "Ajustes avanzados" and "Detalle técnico", and formal business copy. In the duplicates tab the methods are named "Validación por texto" (Java), "Jev" and "OpenAI", and results read in order: summary, precision by method (false positives and negatives with their operational consequence), cases with discrepancies, cases recommended for manual review, and estimated impact.

## Deploying to Vercel (no secrets uploaded)

The lab can be deployed as a static Vite build plus one serverless function, **without uploading any provider key**:

- `api/proxy.js` is the deployed counterpart of the Vite dev proxy. `vercel.json` rewrites `/api/openai/*` and `/api/jev/*` to it. It only forwards the calls the lab makes (`GET models`, `POST chat/completions`, `POST systemone`) to the providers' fixed hosts; any other route gets a 404 or 405. The shared rules live in `api/_proxy-core.js` and are covered by `npm run check`.
- **Credentials.** Each viewer enters their own OpenAI and/or Jev key in **Ajustes › Conexión con los proveedores**.
  - It stays in their browser: `sessionStorage` by default, `localStorage` only with "Recordar en este navegador".
  - It travels in an `X-Provider-Key` header to the proxy, which forwards it as `Authorization: Bearer …` and never logs or stores it.
  - A viewer's key takes priority over a server key.
- **Locally nothing changes.** The Vite proxy still uses `.env.local` when no viewer key is sent.
- `.vercelignore` excludes `.env*`, `node_modules` and `dist`, so local keys are never uploaded. Leave `OPENAI_API_KEY` / `TYPESAFE_API_KEY` unset in the Vercel project, unless you deliberately want to pay for every visitor.
- **Deploy.** From `tools/ai-scoring-lab/`, run `vercel` (preview) or `vercel --prod`. Framework: Vite, build `vite build`, output `dist`; `vercel.json` already sets them. The function allows up to 60 s per call, which covers the gpt-4.1 extraction (about 5 s).
- **Browser history is per device.** Evaluation history and viewer keys are not shared between devices or visitors.

## Reference evaluation (no credentials needed)

`src/lib/dedup-example.js` bundles a real duplicates run of the 12 CVs. It ran on 2026-12-01 00:57 UTC with Java text validation, Jev questions v2 with the corrected regex, and the live OpenAI gpt-4.1 extraction. Results: 9/12, 12/12 and 12/12.

- **Where it shows.** It appears for every visitor:
  - in **Historial**, marked "Evaluación de referencia", where it can't be deleted but can be exported;
  - in **Inicio** ("Ver resultados") and in the duplicates configuration ("Ver evaluación de referencia");
  - at the shareable link **`?ejemplo=duplicados`**, which also has a "Copiar enlace" button.
- **What works.** Results, case analyses and the impact calculator all work as for a viewer's own run.
- **OpenAI without a key.** Its OpenAI extractions feed "Reutilizar resultado guardado", so anyone with only a Jev key can still compare against OpenAI.
- **Trimmed.** OpenAI raw responses were removed from the bundled copy; the parsed profile stays.
- **Replacing it.** Export a new run from the lab, then regenerate the file with the same shape. Keep `example: true` and set `originalId` to the run's own id, so the browser that made it doesn't list it twice. Then run `npm run check`.
