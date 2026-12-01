import { buildCriteria } from '../lib/prompts.js';
import { fullName, fmtCost } from '../lib/format.js';
import { estimateCost } from '../lib/scoring.js';
import { EXPERIENCE_MODES, DEFAULT_EXPERIENCE_MODE } from '../lib/jev.js';

// Average tokens per call measured with the demo data (15 pairs, 2026-10-28); only used for the estimate before running.
const TOKENS_PER_CALL = { openai: { in: 510, out: 310 }, jev: { in: 1410, out: 0 } };
const PRICE_KEYS = { openai: ['openaiIn', 'openaiOut'], jev: ['jevIn', 'jevOut'] };

// Evaluación de candidatos · Configuración. The essentials stay visible; model parameters, prices and test data live in "Ajustes avanzados".
export default function ControlPanel({
  data, settings, onSettings, providers, plannedProviders, models, pricing, running, onRun, lastRun, onShowLast, onEditData, onReset, onOpenSettings,
}) {
  const vacancy = data.vacancies.find((v) => v.id === settings.vacancyId) ?? data.vacancies[0];
  const criteria = vacancy ? buildCriteria(vacancy) : null;
  const selectedCount = settings.selectedCandidateIds.length;
  const callsPerAI = selectedCount * settings.runsPerCandidate;
  const canRun = !running && plannedProviders.length > 0 && selectedCount > 0 && Boolean(vacancy);
  const estimate = estimateRun(plannedProviders, callsPerAI, pricing);
  const expMode = settings.jev.experienceMode ?? DEFAULT_EXPERIENCE_MODE;

  const setOpenAI = (patch) => onSettings({ openai: { ...settings.openai, ...patch } });
  const setJev = (patch) => onSettings({ jev: { ...settings.jev, ...patch } });
  const setAttempts = (n) => onSettings({ runsPerCandidate: Math.min(20, Math.max(1, n)) });
  const toggleCandidate = (id, on) =>
    onSettings({
      selectedCandidateIds: on
        ? data.candidates.filter((c) => c.id === id || settings.selectedCandidateIds.includes(c.id)).map((c) => c.id)
        : settings.selectedCandidateIds.filter((x) => x !== id),
    });

  return (
    <main className="page">
      <section className="stack" style={{ gap: 12, maxWidth: 860 }}>
        <span className="crumbs">Evaluación de candidatos · Configuración</span>
        <h1 className="title-hero">Configuración de la evaluación</h1>
        <p className="lead">
          Selecciona la vacante y los candidatos. Jev y OpenAI califican la afinidad de cada candidato con la vacante a partir de la misma información.
        </p>
      </section>

      <ol className="flow" aria-label="Flujo evaluado">
        <li><span className="flow__n">1</span>Ambos modelos reciben la misma vacante y el mismo CV, con el formato del motor actual.</li>
        <li><span className="flow__n">2</span>Cada candidato se evalúa en varias ejecuciones para medir la consistencia.</li>
        <li><span className="flow__n flow__n--accent">3</span>Se comparan las calificaciones, el tiempo de respuesta y el costo.</li>
      </ol>

      {lastRun && (
        <div className="bar-strip">
          <span className="soft">Última evaluación: {lastRun}</span>
          <button type="button" className="btn" onClick={onShowLast}>Ver resultados</button>
        </div>
      )}

      <section className="panel" aria-labelledby="vac-title">
        <h2 id="vac-title" className="panel__title">Vacante</h2>
        <div role="radiogroup" aria-labelledby="vac-title" className="tiles" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))' }}>
          {data.vacancies.map((v) => (
            <label key={v.id} className="tile tile--radio" style={{ alignItems: 'flex-start', padding: '16px 18px' }}>
              <input type="radio" name="vacancy" checked={v.id === vacancy?.id} disabled={running} onChange={() => onSettings({ vacancyId: v.id })} style={{ marginTop: 3 }} />
              <span className="stack" style={{ gap: 2 }}>
                <strong style={{ fontSize: 16 }}>{v.title}</strong>
                <span className="muted" style={{ fontSize: 14 }}>{v.seniority || 'Sin seniority'}</span>
              </span>
            </label>
          ))}
        </div>
        {criteria && (
          <div className="adv-grid" style={{ gap: 16, borderTop: '1px solid var(--line)', paddingTop: 18 }}>
            <div className="stack" style={{ gap: 8 }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--slate)' }}>Requisitos obligatorios</span>
              <SkillChips list={criteria.required_skills} />
            </div>
            <div className="stack" style={{ gap: 8 }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--slate)' }}>Requisitos deseables</span>
              <SkillChips list={criteria.preferred_skills} dashed />
            </div>
            <div className="stack" style={{ gap: 8 }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--slate)' }}>Experiencia requerida</span>
              <span style={{ fontSize: 15 }}>{criteria.experience_years} {criteria.experience_years === 1 ? 'año' : 'años'} · educación: {criteria.education_requirements}</span>
            </div>
          </div>
        )}
      </section>

      <section className="panel" aria-labelledby="cand-title">
        <div className="panel__head">
          <div className="stack" style={{ gap: 4 }}>
            <h2 id="cand-title" className="panel__title">Candidatos</h2>
            <p className="panel__lead">Perfiles ficticios con distintos niveles de afinidad para la vacante.</p>
          </div>
          <strong style={{ fontFamily: 'var(--display)', fontSize: 14 }}>{selectedCount} de {data.candidates.length} seleccionados</strong>
        </div>
        <div className="tiles">
          {data.candidates.map((c) => (
            <label key={c.id} className="tile" style={{ minHeight: 60 }}>
              <input type="checkbox" disabled={running} checked={settings.selectedCandidateIds.includes(c.id)} onChange={(e) => toggleCandidate(c.id, e.target.checked)} />
              <span className="stack">
                <strong style={{ fontSize: 15 }}>{fullName(c)}</strong>
                <span className="muted" style={{ fontSize: 14 }}>{c.position}{c.jobSeniority ? ` · ${c.jobSeniority}` : ''}</span>
              </span>
            </label>
          ))}
        </div>
      </section>

      <section className="panel" aria-labelledby="models-title">
        <h2 id="models-title" className="panel__title">Modelos y ejecuciones</h2>
        <div className="methods">
          <div className="method method--openai">
            <span className="method__head"><span className="method__name">OpenAI</span><span className="tag tag--oa">En producción</span></span>
            {providers.openai ? (
              <>
                <label className="field__label" htmlFor="openai-model">Modelo</label>
                <select id="openai-model" className="select" value={settings.openai.model} disabled={running || models.status === 'loading'} onChange={(e) => setOpenAI({ model: e.target.value })}>
                  {modelOptions(models, settings.openai.model).map((id) => (
                    <option key={id} value={id}>{id}{id === 'gpt-4.1-mini' ? ' · modelo del motor' : ''}</option>
                  ))}
                </select>
                <span className="field__hint">{modelsHint(models, pricing)}</span>
              </>
            ) : (
              <span className="muted" style={{ fontSize: 14 }}>Sin credencial de OpenAI. Regístrala en .env.local.</span>
            )}
          </div>
          <label className="method method--jev" style={{ cursor: providers.jev && providers.openai ? 'pointer' : 'default' }}>
            <span className="method__head">
              <span className="method__name">Jev</span>
              {providers.jev && (
                <input type="checkbox" aria-label="Incluir a Jev" checked={plannedProviders.includes('jev')} disabled={running || !providers.openai} onChange={(e) => onSettings({ compareJev: e.target.checked })} style={{ width: 20, height: 20, margin: 0, accentColor: 'var(--jev)' }} />
              )}
            </span>
            <span style={{ fontSize: 14, color: 'var(--soft)' }}>
              {providers.jev
                ? `Responde cinco criterios de evaluación y una categoría global, cada uno con su nivel de confianza · ${settings.jev.model}.`
                : 'Sin credencial de Jev. Regístrala en .env.local.'}
            </span>
          </label>
          <div className="method" style={{ borderTopColor: 'var(--line-2)', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <span style={{ fontSize: 14 }}>
              <strong style={{ fontSize: 16 }} id="att-label">Ejecuciones por candidato</strong><br />
              <span className="muted">Permite medir la consistencia de las calificaciones.</span>
            </span>
            <div className="stepper" role="group" aria-labelledby="att-label" style={{ flex: 'none', minWidth: 150 }}>
              <button type="button" aria-label="Menos ejecuciones" disabled={running || settings.runsPerCandidate <= 1} onClick={() => setAttempts(settings.runsPerCandidate - 1)}>−</button>
              <output aria-live="polite">{settings.runsPerCandidate}</output>
              <button type="button" aria-label="Más ejecuciones" disabled={running || settings.runsPerCandidate >= 20} onClick={() => setAttempts(settings.runsPerCandidate + 1)}>+</button>
            </div>
          </div>
        </div>
      </section>

      <details className="accordion">
        <summary>
          <span>Ajustes avanzados <span className="accordion__hint">· valores del motor preconfigurados</span></span>
        </summary>
        <div className="accordion__body adv-grid">
          <fieldset disabled={running} className="stack" style={{ gap: 10, border: 0, padding: 0, margin: 0 }}>
            <strong style={{ fontSize: 14 }}>Parámetros de OpenAI</strong>
            <label className="row-between" style={{ fontSize: 14 }}>
              Temperatura
              <input className="input" type="number" step="0.1" min="0" max="2" value={settings.openai.temperature} onChange={(e) => setOpenAI({ temperature: e.target.value })} style={{ width: 110, height: 40 }} />
            </label>
            <label className="row-between" style={{ fontSize: 14 }}>
              Máximo de tokens de respuesta
              <input className="input" type="number" step="50" min="50" value={settings.openai.maxTokens} onChange={(e) => setOpenAI({ maxTokens: e.target.value })} style={{ width: 110, height: 40 }} />
            </label>
            <span className="field__hint">Valores por defecto del motor (0.1 y 500) cuando el servicio de Variables no los define.</span>
          </fieldset>
          <fieldset disabled={running} className="stack" style={{ gap: 6, border: 0, padding: 0, margin: 0 }}>
            <strong style={{ fontSize: 14 }}>Jev: criterio de experiencia</strong>
            {Object.entries(EXPERIENCE_MODES).map(([id, mode]) => (
              <label key={id} className="radio-line">
                <input type="radio" name="exp-mode" checked={expMode === id} onChange={() => setJev({ experienceMode: id })} style={{ accentColor: 'var(--jev)' }} />
                {id === 'total' ? 'Años totales de experiencia (recomendado)' : 'Solo experiencia relacionada con el puesto'}
              </label>
            ))}
            <span className="field__hint">{EXPERIENCE_MODES[expMode].hint} Aplica solo a la pregunta de Jev.</span>
          </fieldset>
          <div className="stack" style={{ gap: 10 }}>
            <strong style={{ fontSize: 14 }}>Precios (USD por millón de tokens)</strong>
            <span style={{ fontSize: 14, color: 'var(--soft)' }}>
              OpenAI: {pricing.openaiIn != null ? `$${pricing.openaiIn} entrada / $${pricing.openaiOut} salida` : 'sin precio registrado'} · Jev: ${pricing.jevIn} entrada, salida sin costo.
            </span>
            <button type="button" className="btn" style={{ alignSelf: 'flex-start' }} onClick={onOpenSettings}>Editar precios</button>
          </div>
          <div className="stack" style={{ gap: 10 }}>
            <strong style={{ fontSize: 14 }}>Datos de prueba</strong>
            <span style={{ fontSize: 14, color: 'var(--soft)' }}>{data.vacancies.length} vacantes y {data.candidates.length} candidatos ficticios.</span>
            <span className="actions">
              <button type="button" className="btn" disabled={running} onClick={onEditData}>Editar vacantes y candidatos</button>
              <button type="button" className="btn" disabled={running} onClick={onReset}>Restaurar datos originales</button>
            </span>
          </div>
        </div>
      </details>

      <div className="cta-bar">
        <span className="stack" style={{ gap: 2 }}>
          <span className="cta-bar__title">
            {plannedProviders.length === 0
              ? 'Registra al menos una credencial en .env.local para ejecutar la evaluación.'
              : `${vacancy?.title ?? ''} · ${selectedCount} ${selectedCount === 1 ? 'candidato' : 'candidatos'} · ${settings.runsPerCandidate} ${settings.runsPerCandidate === 1 ? 'ejecución' : 'ejecuciones'}`}
          </span>
          {plannedProviders.length > 0 && (
            <span className="cta-bar__note">
              {callsPerAI * plannedProviders.length} consultas · costo estimado {estimate == null ? 'no disponible (falta un precio)' : `~${fmtCost(estimate)}`}
            </span>
          )}
        </span>
        <button type="button" className="btn--cta" disabled={!canRun} onClick={onRun}>
          Ejecutar evaluación
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
        </button>
      </div>
    </main>
  );
}

function SkillChips({ list, dashed }) {
  // "[Java, Spring Boot]" → chips
  const items = list.slice(1, -1).split(',').map((s) => s.trim()).filter(Boolean);
  if (!items.length) return <span className="muted">—</span>;
  return (
    <div className="chips">
      {items.map((s) => <span key={s} className={`chip-s${dashed ? ' chip-s--dashed' : ''}`}>{s}</span>)}
    </div>
  );
}

function estimateRun(providerIds, calls, pricing) {
  let total = 0;
  for (const id of providerIds) {
    const [inKey, outKey] = PRICE_KEYS[id];
    const cost = estimateCost(TOKENS_PER_CALL[id].in * calls, TOKENS_PER_CALL[id].out * calls, pricing?.[inKey], pricing?.[outKey]);
    if (cost == null) return null;
    total += cost;
  }
  return providerIds.length ? total : null;
}

function modelOptions(models, current) {
  const list = models.list.length ? models.list : [current];
  return list.includes(current) ? list : [current, ...list];
}

function modelsHint(models, pricing) {
  if (models.status === 'loading') return 'Cargando los modelos disponibles en la cuenta…';
  if (models.status === 'error') return 'No fue posible cargar la lista de modelos; se utiliza el modelo del motor.';
  const price = pricing?.openaiIn != null && pricing?.openaiOut != null ? ` · $${pricing.openaiIn} entrada / $${pricing.openaiOut} salida por millón` : '';
  return `${models.list.length} modelos compatibles con el prompt del motor${price}`;
}
