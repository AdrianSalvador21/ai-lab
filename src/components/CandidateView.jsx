import { useEffect, useMemo, useState } from 'react';
import { RUBRICS, backofficeLevel } from '../lib/scoring.js';
import { buildReference, skillsError, cvYears } from '../lib/reference.js';
import { buildCriteria } from '../lib/prompts.js';
import { describeDoubt, EXPERIENCE_MODES, DEFAULT_EXPERIENCE_MODE } from '../lib/jev.js';
import { PROVIDER_NAMES, fmtScore, fmtSecs, fmtCategory, fullName } from '../lib/format.js';
import { COLORS, LABEL_COLORS, BASIS_TEXT, BADGES } from './ResultsView.jsx';

const ORDER = ['jev', 'openai'];
const CUTS = [90, 80, 60, 40];

export default function CandidateView({ item, plan, basis, onBack }) {
  const ids = ORDER.filter((id) => plan.providers.some((p) => p.id === id));
  const attempts = Array.from({ length: plan.attempts }, (_, i) => i + 1);
  const [picked, setPicked] = useState(1);
  const runOf = (id, n) => item.byProvider[id].runs.find((r) => r.runIndex === n) ?? null;
  const badge = BADGES[item.status];
  const reference = useMemo(() => buildReference(plan.vacancy, item.candidate), [plan.vacancy, item.candidate]);
  const experienceMode = EXPERIENCE_MODES[plan.providers.find((p) => p.id === 'jev')?.settings.experienceMode ?? DEFAULT_EXPERIENCE_MODE];

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [item.candidate.id]);

  return (
    <main className="results">
      <button type="button" className="btn--link" onClick={onBack} style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6" /></svg>
        Volver al resumen
      </button>

      <section className="stack" style={{ gap: 12 }}>
        <span className="crumbs">
          Evaluación de candidatos · Análisis de candidato
          {badge && <span className={`mark ${badge.cls}`} style={{ textTransform: 'none', letterSpacing: 0 }}>{badge.text}</span>}
        </span>
        <h1 className="title-hero">Análisis de candidato: {fullName(item.candidate)}</h1>
        <p className="lead">
          {item.candidate.position}{item.candidate.jobSeniority ? ` · ${item.candidate.jobSeniority}` : ''}, evaluado para {plan.vacancy.title}{plan.vacancy.seniority ? ` · ${plan.vacancy.seniority}` : ''}.
        </p>
        {item.explanation && <div className="note-blue"><span>{item.explanation}</span></div>}
      </section>

      <section className="stack" style={{ gap: 14 }} aria-labelledby="res-title">
        <h2 id="res-title" className="section__title">Resultado por modelo</h2>
        <div className="score-grid">
          {ids.map((id) => (
            <div key={id} className={`score-card score-card--${id}`}>
              <ScoreMeter id={id} summary={item.byProvider[id]} basis={basis} />
            </div>
          ))}
        </div>
      </section>

      <section className="section" aria-labelledby="pick-title" style={{ paddingTop: 8 }}>
        <div className="section__head">
          <div className="stack" style={{ gap: 6 }}>
            <h2 id="pick-title" className="section__title">Evaluación por criterio · ejecución {picked}</h2>
            <span className="soft">La marca oscura indica la referencia objetiva del CV. Inglés y educación no tienen referencia: el motor no envía esos requisitos.</span>
          </div>
          <div className="segmented segmented--on-bg" role="group" aria-label="Elegir ejecución">
            {attempts.map((n) => {
              const failed = ids.some((id) => runOf(id, n) && !runOf(id, n).ok);
              return (
                <button key={n} type="button" aria-pressed={picked === n} onClick={() => setPicked(n)} style={{ minWidth: 52, color: failed && picked !== n ? 'var(--bad-text)' : undefined }}>
                  #{n}
                </button>
              );
            })}
          </div>
        </div>

        <div className="panel-grid">
          {ids.map((id) => {
            const run = runOf(id, picked);
            return (
              <article key={id} className={`score-card score-card--${id}`} style={{ gap: 18 }}>
                <div className="row-between" style={{ alignItems: 'baseline', flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 700, fontSize: 18, color: LABEL_COLORS[id] }}>{PROVIDER_NAMES[id]}</span>
                  <span className="row" style={{ gap: 8, alignItems: 'baseline' }}>
                    <span className="kpi__value" style={{ fontSize: 36, color: run && !run.ok ? 'var(--bad-text)' : undefined }}>{cellScore(run)}</span>
                    <span className="soft">{cellCat(run)}{run?.ok ? ` · Backoffice ${backofficeLevel(run.score)}` : ''}</span>
                  </span>
                </div>
                {!run && <span className="muted">Esta ejecución no se realizó.</span>}
                {run && !run.ok && (
                  <div style={{ padding: 18, border: '1px dashed var(--bad-text)', borderRadius: 16, color: 'var(--bad-text)' }}>
                    Ejecución fallida: {run.error}{run.latencyMs ? ` (${fmtSecs(run.latencyMs)})` : ''}. No se considera en los promedios.
                  </div>
                )}
                {run?.ok && (
                  <>
                    {RUBRICS.map((r) => {
                      const ref = reference[r.key];
                      const doubt = id === 'jev' ? describeDoubt(run.jev?.probabilities?.[r.key]) : null;
                      return (
                        <div key={r.key} className="rubric-row">
                          <span style={{ fontSize: 14 }}>{r.label} <span className="muted">{Math.round(r.weight * 100)}%</span></span>
                          <div className="rubric-track" aria-hidden="true">
                            <div className="kpi__track"><div className="kpi__fill" style={{ width: `${run.rubric?.[r.key] ?? 0}%`, background: COLORS[id] }} /></div>
                            {typeof ref?.value === 'number' && <span className="ref-mark" style={{ left: `${ref.value}%` }} />}
                          </div>
                          <span className="num" style={{ fontSize: 16, textAlign: 'right' }}>{fmtScore(run.rubric?.[r.key])}</span>
                          <span className="rubric-note">
                            {id === 'jev' && r.key === 'experience_level' ? `Criterio de Jev: ${experienceMode.label.toLowerCase()} · ` : ''}
                            {rubricNote(r.key, ref)}
                          </span>
                          {doubt && (
                            <span className="rubric-note" style={{ marginTop: -10, color: doubt.sure ? 'var(--muted)' : 'var(--jev-ink)', fontWeight: doubt.sure ? 400 : 600 }}>
                              {doubt.text}
                            </span>
                          )}
                        </div>
                      );
                    })}
                    {id === 'jev' && (
                      <span className="soft" style={{ fontSize: 14, paddingTop: 16, borderTop: '1px solid var(--line)' }}>
                        Jev no genera comentarios: selecciona un nivel por criterio con un nivel de confianza ({avgConfidence(run)} en promedio en esta ejecución).
                        {run.jev?.probabilities ? ' Cuando hay incertidumbre, el puntaje queda entre los niveles considerados.' : ' Esta ejecución no incluye las probabilidades por nivel.'}
                      </span>
                    )}
                    {id === 'openai' && run.openai && (
                      <div className="stack" style={{ gap: 10, paddingTop: 16, borderTop: '1px solid var(--line)', fontSize: 14 }}>
                        <TextLine label="Fortalezas" color="var(--ok)" items={run.openai.strengths} />
                        <TextLine label="Debilidades" color="var(--warn)" items={run.openai.weaknesses} />
                        <TextLine label="Señales de alerta" color="var(--bad-text)" items={run.openai.red_flags} />
                      </div>
                    )}
                  </>
                )}
              </article>
            );
          })}
        </div>
      </section>

      <section className="stack" style={{ gap: 14 }} aria-labelledby="runs-title">
        <h2 id="runs-title" className="section__title">Ejecuciones y referencia objetiva</h2>
      <div className="grid-cards">
        <section className="card stack" style={{ gap: 20 }} aria-labelledby="chart-title">
          <div className="row-between">
            <h2 id="chart-title" className="card-title">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>
              Puntaje por ejecución
            </h2>
            <span className="chip-s chip-s--grey">0 a 100</span>
          </div>
          <div className="chart-box" role="img" aria-label={chartLabel(ids, attempts, runOf)}>
            {CUTS.map((c) => (
              <span key={c}>
                <span className={`chart__cut${c === 60 ? ' chart__cut--key' : ''}`} style={{ bottom: `${c * 0.88}%` }} />
                <span className="chart__cutlabel" style={{ bottom: `${c * 0.88}%` }}>{c}</span>
              </span>
            ))}
            <div className="chart__bars" style={{ gridTemplateColumns: `repeat(${attempts.length}, minmax(0, 1fr))` }}>
              {attempts.map((n) => (
                <div key={n} className="chart__group">
                  {ids.map((id) => {
                    const run = runOf(id, n);
                    const failed = run && !run.ok;
                    const value = run?.ok ? run.score : null;
                    return (
                      <div key={id} className="chart__col">
                        <span className="chart__label" style={{ color: failed ? 'var(--bad-text)' : LABEL_COLORS[id] }}>
                          {failed ? 'Fallida' : value == null ? '—' : fmtScore(value)}
                        </span>
                        <div
                          className="chart__bar"
                          style={
                            failed
                              ? { height: '88%', border: '1px dashed var(--bad-text)', background: 'transparent' }
                              : { height: `${(value ?? 0) * 0.88}%`, background: COLORS[id] }
                          }
                        />
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
          <div className="chart__x" style={{ gridTemplateColumns: `repeat(${attempts.length}, minmax(0, 1fr))` }}>
            {attempts.map((n) => <span key={n}>{attempts.length > 4 ? `#${n}` : `Ejecución ${n}`}</span>)}
          </div>
          {ids.includes('openai') && <span className="field__hint">{BASIS_TEXT[basis]} La línea oscura marca el corte de la categoría Promedio (60).</span>}
        </section>

        <section className="card stack" style={{ gap: 16 }} aria-labelledby="tl-title">
          <h2 id="tl-title" className="card-title">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M9 8h6M9 12h6M9 16h3" /></svg>
            Detalle por ejecución
          </h2>
          <ol className="timeline">
            {attempts.map((n, i) => {
              const runs = ids.map((id) => runOf(id, n));
              const anyFailed = runs.some((r) => r && !r.ok);
              const done = runs.every((r) => r);
              return (
                <li key={n}>
                  <div className="timeline__rail">
                    <span className={`tl-dot tl-dot--${anyFailed ? 'fail' : done ? 'done' : 'wait'}`} aria-hidden="true">{anyFailed ? '!' : done ? '✓' : n}</span>
                    {i < attempts.length - 1 && <span className="timeline__line" />}
                  </div>
                  <div className="timeline__body">
                    <strong>Ejecución {n}</strong>
                    {ids.map((id) => (
                      <span key={id}>
                        <span style={{ color: LABEL_COLORS[id], fontWeight: 600 }}>{PROVIDER_NAMES[id]} {cellScore(runOf(id, n))}</span>
                        {' · '}{attemptDetail(id, runOf(id, n), item.byProvider[id], basis)}
                      </span>
                    ))}
                  </div>
                </li>
              );
            })}
          </ol>
          <span className="field__hint">En ámbar, la categoría que cambia respecto a la habitual.</span>
        </section>

        <ReferenceCard reference={reference} vacancy={plan.vacancy} candidate={item.candidate} ids={ids} item={item} />
      </div>
      </section>

    </main>
  );
}

function ScoreMeter({ id, summary, basis }) {
  const mean = summary.score?.mean;
  const has = typeof mean === 'number';
  const cut = has ? CUTS.reduce((best, c) => (Math.abs(c - mean) < Math.abs(best - mean) ? c : best), 60) : 60;
  const oaOther = id === 'openai' && summary.okCount
    ? basis === 'weighted'
      ? `registrado por el motor: ${fmtScore(avg(summary.runs.filter((r) => r.ok).map((r) => r.openai?.overall_score)))}`
      : `con pesos ${fmtScore(summary.weighted?.mean)}`
    : null;
  return (
    <div className="meter">
      <div className="meter__top">
        <span className="meter__label" style={{ fontWeight: 600, color: LABEL_COLORS[id] }}>
          {PROVIDER_NAMES[id]}{id === 'openai' ? (basis === 'weighted' ? ' · con pesos' : ' · puntaje del motor') : ''} · promedio
        </span>
        <span className="meter__value" style={{ fontSize: 40 }}>{fmtScore(mean)}</span>
      </div>
      <div className="meter__track" aria-hidden="true">
        <div className={`meter__fill meter__fill--${id}`} style={{ width: `${has ? mean : 0}%` }} />
        <span className="meter__tick" style={{ left: `${cut}%`, width: 3, marginLeft: -1, top: -6, bottom: -6 }} />
      </div>
      <div className="meter__foot">
        <span><strong>{summary.okCount ? fmtCategory(summary.categoryMode?.value) : '—'}</strong></span>
        <span style={{ textAlign: 'right' }}>
          {has ? `Backoffice: ${backofficeLevel(mean)}` : ''}<br />{oaOther ?? `corte en ${cut}`}
        </span>
      </div>
    </div>
  );
}

// Objective check computed from the CV, without AI: which of the vacancy's skills the CV mentions.
function ReferenceCard({ reference, vacancy, candidate, ids, item }) {
  const criteria = buildCriteria(vacancy);
  const errors = ids
    .map((id) => {
      const values = item.byProvider[id].runs.map((r) => skillsError(r, reference)).filter((v) => typeof v === 'number');
      return { id, value: values.length ? values.reduce((a, b) => a + b, 0) / values.length : null };
    })
    .filter((e) => e.value != null);
  const closer = errors.length === 2 && Math.abs(errors[0].value - errors[1].value) >= 3
    ? errors.reduce((a, b) => (a.value <= b.value ? a : b)).id
    : null;

  return (
    <section className="card stack" style={{ gap: 16 }} aria-labelledby="ref-title">
      <h2 id="ref-title" className="card-title">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M8 12l3 3 5-6" /></svg>
        Referencia objetiva (sin IA)
      </h2>
      <span className="soft" style={{ fontSize: 14 }}>Se busca cada skill de la vacante en el mismo texto del CV que reciben ambos modelos.</span>
      <SkillGroup title="Skills obligatorias" data={reference.required_skills} />
      <div style={{ paddingTop: 12, borderTop: '1px solid var(--line)' }}>
        <SkillGroup title="Skills deseables" data={reference.preferred_skills} />
      </div>
      <div className="chips">
        <span className="chip-s chip-s--grey">Experiencia: requiere {criteria.experience_years} {criteria.experience_years === 1 ? 'año' : 'años'} · CV {cvYears(candidate)}</span>
        <span className="chip-s chip-s--grey">Inglés: sin referencia</span>
        <span className="chip-s chip-s--grey">Educación: sin referencia</span>
      </div>
      {errors.length > 0 && (
        <div className="note-blue">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></svg>
          <span>
            En skills, la desviación promedio respecto a la referencia es de {errors.map((e) => `${fmtScore(e.value)} puntos para ${PROVIDER_NAMES[e.id]}`).join(' y ')}.
            {closer ? ` ${PROVIDER_NAMES[closer]} se aproxima más a la referencia.` : errors.length === 2 ? ' Ambos modelos se aproximan por igual.' : ''}
          </span>
        </div>
      )}
    </section>
  );
}

function SkillGroup({ title, data }) {
  const rows = typeof data.value === 'number'
    ? [...data.matched.map((name) => ({ name, has: true })), ...data.missing.map((name) => ({ name, has: false }))]
    : [];
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div className="row-between" style={{ alignItems: 'baseline' }}>
        <span style={{ fontWeight: 600 }}>{title}</span>
        <span className="kpi__value" style={{ fontSize: 26 }}>{typeof data.value === 'number' ? data.value : '—'}</span>
      </div>
      {rows.length === 0 && <span className="muted" style={{ fontSize: 14 }}>{data.text}</span>}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {rows.map((s) => (
          <li key={s.name} className="skill-row">
            <span className={`skill-box${s.has ? ' skill-box--on' : ''}`} aria-hidden="true">
              {s.has && <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round"><path d="M5 12l5 5 9-10" /></svg>}
            </span>
            <span style={{ color: s.has ? 'var(--text)' : 'var(--muted)' }}>
              {s.name}{s.has ? '' : ' · no se encuentra en el CV'}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function rubricNote(key, ref) {
  if (typeof ref?.value === 'number') return `Referencia del CV: ${ref.value}`;
  if (ref?.noReference) return 'Sin referencia';
  if (key === 'experience_level') return 'Sin referencia numérica: depende de qué experiencia sea relevante';
  return ref?.text ?? '';
}

function attemptDetail(id, run, summary, basis) {
  if (!run) return 'sin ejecutar';
  if (!run.ok) return run.error;
  const changed = run.category !== summary.categoryMode?.value;
  const cat = <span style={{ color: changed ? 'var(--warn)' : undefined, fontWeight: changed ? 600 : undefined }}>{fmtCategory(run.category)}</span>;
  const extra = id === 'openai'
    ? basis === 'weighted'
      ? ` · registrado por el motor: ${fmtScore(run.openai?.overall_score)}`
      : ` · con pesos ${fmtScore(run.weightedOverall)}`
    : '';
  return <>{cat} · {fmtSecs(run.latencyMs)}{extra}</>;
}

function TextLine({ label, color, items }) {
  return (
    <span>
      <strong style={{ color }}>{label}:</strong> {items.length ? items.join(' · ') : '—'}
    </span>
  );
}

function cellScore(run) {
  if (!run) return '—';
  return run.ok ? fmtScore(run.score) : 'Fallida';
}

function cellCat(run) {
  if (!run) return 'Sin ejecutar';
  return run.ok ? fmtCategory(run.category) : '—';
}

function avg(values) {
  const nums = values.filter((v) => typeof v === 'number');
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
}

function avgConfidence(run) {
  const values = Object.values(run.jev?.confidence ?? {}).filter((v) => typeof v === 'number');
  return values.length ? (values.reduce((a, b) => a + b, 0) / values.length).toFixed(2) : '—';
}

function chartLabel(ids, attempts, runOf) {
  return ids
    .map((id) => `${PROVIDER_NAMES[id]}: ${attempts.map((n) => {
      const run = runOf(id, n);
      return !run ? 'sin ejecutar' : run.ok ? fmtScore(run.score) : 'fallida';
    }).join(', ')}`)
    .join('. ');
}
