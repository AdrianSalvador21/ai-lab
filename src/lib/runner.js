// Runs vacancy × candidates × attempts for each provider.
// Calls are sequential within a provider (so latency isn't distorted) and the providers run in parallel.
import { scoreWithOpenAI } from './openai.js';
import { scoreWithJev } from './jev.js';

export const PROVIDER_META = {
  openai: { id: 'openai', name: 'OpenAI', score: scoreWithOpenAI },
  jev: { id: 'jev', name: 'Jev', score: scoreWithJev },
};

/**
 * @param plan    { vacancy, candidates, attempts, providers: [{ id, settings }] }
 * @param onEvent ({ type: 'start' | 'run', ... }) => void
 * @param signal  AbortSignal — aborts the in-flight call and stops pending ones
 */
export async function runComparison(plan, onEvent, signal) {
  await Promise.all(plan.providers.map((provider) => runProvider(plan, provider, onEvent, signal)));
}

async function runProvider(plan, provider, onEvent, signal) {
  const meta = PROVIDER_META[provider.id];
  for (const candidate of plan.candidates) {
    for (let runIndex = 1; runIndex <= plan.attempts; runIndex++) {
      if (signal.aborted) return;
      const base = {
        provider: provider.id,
        model: provider.settings.model,
        vacancyId: plan.vacancy.id,
        candidateId: candidate.id,
        runIndex,
        startedAt: new Date().toISOString(),
      };
      onEvent({ type: 'start', provider: provider.id, candidateId: candidate.id, runIndex });
      try {
        const result = await meta.score({ vacancy: plan.vacancy, candidate, settings: provider.settings, signal });
        onEvent({ type: 'run', run: { ...emptyRun(), ...base, ...result, ok: true, error: null } });
      } catch (error) {
        if (error?.name === 'AbortError' || signal.aborted) return; // cancelled: not recorded
        onEvent({
          type: 'run',
          run: {
            ...emptyRun(),
            ...base,
            ok: false,
            error: describeError(error),
            latencyMs: error?.details?.latencyMs ?? null,
            usage: error?.details?.usage ?? { inputTokens: 0, outputTokens: 0 },
            raw: error?.details?.raw ?? null,
          },
        });
      }
    }
  }
}

function emptyRun() {
  return {
    latencyMs: null,
    usage: { inputTokens: 0, outputTokens: 0 },
    rubric: null,
    weightedOverall: null,
    categoryFromWeighted: null,
    score: null,
    category: null,
    openai: null,
    jev: null,
    raw: null,
  };
}

function describeError(error) {
  if (error instanceof TypeError) return `No se pudo conectar: ${error.message}`;
  return error?.message ?? String(error);
}
