import { PROVIDER_NAMES, fmtSecs, fmtScore, fmtCategory, fmtCost, formatElapsed, fullName } from '../lib/format.js';

const ORDER = ['jev', 'openai'];
const LABEL = { jev: 'var(--jev-text)', openai: 'var(--oa-label)' };
const SEGMENT = { done: 'var(--text)', fail: 'var(--bad-text)', wait: 'var(--line-2)' };

export default function RunningView({ plan, runs, current, elapsedMs, agg, onStop }) {
  const ran = ORDER.filter((id) => plan.providers.some((p) => p.id === id));
  const totalCalls = plan.candidates.length * plan.attempts * ran.length;
  const STATS = [
    ['Respuestas válidas', (s) => String(s.okCount)],
    ['Fallidas', (s) => String(s.failCount)],
    ['Costo acumulado', (s) => fmtCost(s.cost)],
    ['Tiempo promedio', (s) => fmtSecs(s.latency?.mean)],
  ];

  return (
    <main className="page" aria-live="polite">
      <section className="hero">
        <div className="hero__main">
          <span className="crumbs">
            Evaluación de candidatos · En ejecución · {plan.vacancy.title}{plan.vacancy.seniority ? ` · ${plan.vacancy.seniority}` : ''} · {formatElapsed(elapsedMs)}
          </span>
          <h1 className="title-hero">{runs.length} de {totalCalls} consultas completadas</h1>
          <p className="lead">
            Cada candidato se evalúa {plan.attempts} {plan.attempts === 1 ? 'vez' : 'veces'} por modelo.{ran.length > 1 ? ' Ambos modelos se ejecutan en paralelo.' : ''}
          </p>
          <div className="actions">
            <button type="button" className="btn btn--danger" onClick={onStop}>Detener evaluación</button>
          </div>
        </div>
        <div className="hero__side">
          {ran.map((id) => (
            <ProviderMeter key={id} id={id} plan={plan} stats={agg.providers[id]} done={runs.filter((r) => r.provider === id).length} current={current[id]} />
          ))}
        </div>
      </section>

      <div className="kpis" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))' }}>
        {STATS.map(([label, read]) => (
          <div key={label} className="stat" style={{ gap: 12 }}>
            <span className="stat__label">{label}</span>
            <div className="row" style={{ gap: '8px 20px', flexWrap: 'wrap', alignItems: 'baseline' }}>
              {ran.map((id) => (
                <span key={id}>
                  <span style={{ fontSize: 12, fontWeight: 600, color: LABEL[id] }}>{PROVIDER_NAMES[id]} </span>
                  <span className="kpi__value" style={{ fontSize: 26, whiteSpace: 'nowrap' }}>{read(agg.providers[id])}</span>
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>

      <section className="card stack" style={{ gap: 4 }} aria-labelledby="prog-title">
        <h2 id="prog-title" className="card-title" style={{ marginBottom: 10 }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M9 8h6M9 12h6M9 16h3" /></svg>
          Avance por candidato
        </h2>
        {plan.candidates.map((candidate, i) => {
          const summary = agg.perCandidate.find((c) => c.candidate.id === candidate.id);
          const states = Object.fromEntries(ran.map((id) => [id, attemptStates(runs, current, id, candidate.id, plan.attempts)]));
          const all = Object.values(states).flat();
          const rowState = all.includes('now') ? 'now' : all.every((s) => s === 'done' || s === 'fail') ? (all.includes('fail') ? 'fail' : 'done') : 'wait';
          return (
            <div key={candidate.id} className="prog-row" style={{ '--cols': ran.length }}>
              <span className={`tl-dot tl-dot--${rowState}`} aria-hidden="true">{rowState === 'done' ? '✓' : rowState === 'fail' ? '!' : i + 1}</span>
              <span className="prog-cell">
                <span style={{ fontWeight: 600 }}>{fullName(candidate)}</span>
                <span className="muted" style={{ fontSize: 13 }}>{rowStatus(rowState, ran, current, candidate.id)}</span>
              </span>
              {ran.map((id) => {
                const s = summary.byProvider[id];
                return (
                  <span key={id} className="prog-cell">
                    <span style={{ fontSize: 12, fontWeight: 600, color: LABEL[id] }}>
                      {PROVIDER_NAMES[id]} · {s.okCount ? `${fmtScore(s.score?.mean)} ${fmtCategory(s.categoryMode?.value)}` : states[id].includes('now') ? 'en proceso…' : 'pendiente'}
                    </span>
                    <span className="attempts" role="img" aria-label={describeStates(states[id])} style={{ gridTemplateColumns: `repeat(${plan.attempts}, minmax(0, 1fr))` }}>
                      {states[id].map((st, k) => (
                        <span key={k} className={st === 'now' ? 'seg--now' : undefined} style={st === 'now' ? undefined : { background: SEGMENT[st] }} />
                      ))}
                    </span>
                  </span>
                );
              })}
            </div>
          );
        })}
        <div className="legend-row" style={{ paddingTop: 14 }}>
          <span><span className="swatch" aria-hidden="true" style={{ height: 8, width: 18, background: 'var(--text)' }} />Listo</span>
          <span><span className="swatch seg--now" aria-hidden="true" style={{ height: 8, width: 18 }} />En curso</span>
          <span><span className="swatch" aria-hidden="true" style={{ height: 8, width: 18, background: 'var(--bad-text)' }} />Falló (no cuenta)</span>
          <span><span className="swatch" aria-hidden="true" style={{ height: 8, width: 18, background: 'var(--line-2)' }} />Pendiente</span>
        </div>
      </section>
    </main>
  );
}

function ProviderMeter({ id, plan, stats, done, current }) {
  const total = plan.candidates.length * plan.attempts;
  const pct = Math.round((done / total) * 100);
  const currentName = current ? fullName(plan.candidates.find((c) => c.id === current.candidateId)) : null;
  return (
    <div className="meter" role="progressbar" aria-label={`Avance de ${PROVIDER_NAMES[id]}`} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
      <div className="meter__top">
        <span className="meter__label" style={{ fontWeight: 600, color: LABEL[id] }}>{PROVIDER_NAMES[id]}</span>
        <span className="meter__value">{done}/{total}</span>
      </div>
      <div className="meter__track">
        <div className={`meter__fill meter__fill--${id}`} style={{ width: `${pct}%`, transition: 'width 0.3s ease' }} />
        {pct > 0 && pct < 100 && <span className="meter__tick" style={{ left: `${pct}%` }} />}
      </div>
      <div className="meter__foot">
        <span><strong>{fmtSecs(stats.latency?.mean)}</strong> por candidato</span>
        <span style={{ textAlign: 'right' }}>{done === total ? 'Finalizado' : currentName ? `${currentName} · ejecución ${current.runIndex}` : 'En espera…'}</span>
      </div>
    </div>
  );
}

function attemptStates(runs, current, providerId, candidateId, attempts) {
  return Array.from({ length: attempts }, (_, i) => {
    const run = runs.find((r) => r.provider === providerId && r.candidateId === candidateId && r.runIndex === i + 1);
    if (run) return run.ok ? 'done' : 'fail';
    const now = current[providerId];
    if (now && now.candidateId === candidateId && now.runIndex === i + 1) return 'now';
    return 'wait';
  });
}

function rowStatus(state, ran, current, candidateId) {
  if (state === 'done') return ran.length > 1 ? 'Completado en ambos modelos' : 'Completado';
  if (state === 'fail') return 'Completado, con ejecuciones fallidas';
  if (state === 'now') {
    const who = ran.filter((id) => current[id]?.candidateId === candidateId);
    return `${who.map((id) => `${PROVIDER_NAMES[id]} en la ejecución ${current[id].runIndex}`).join(' · ')}`;
  }
  return 'En espera';
}

function describeStates(states) {
  const count = (k) => states.filter((s) => s === k).length;
  return `${count('done')} completadas, ${count('now')} en proceso, ${count('fail')} fallidas, ${count('wait')} pendientes`;
}
