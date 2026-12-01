import { useMemo, useState } from 'react';
import { PROVIDER_NAMES, fmtScore, fmtSecs, fmtPct, fmtSd, fmtCost, fmtCategory, fmtTokens, fullName } from '../lib/format.js';
import { backofficeLevel } from '../lib/scoring.js';

export const BASIS_TEXT = {
  weighted: 'El puntaje de OpenAI se recalcula con los mismos pesos que el de Jev (skills obligatorias 40%, experiencia 25%, inglés 20%, educación 10%, deseables 5%), para una comparación equivalente.',
  motor: 'Se usa el puntaje tal como OpenAI lo devuelve y el motor lo guarda hoy, sin aplicar pesos. El de Jev sí aplica los pesos.',
};

const ORDER = ['jev', 'openai'];
export const COLORS = { jev: 'var(--jev)', openai: 'var(--oa)' };
export const LABEL_COLORS = { jev: 'var(--jev-text)', openai: 'var(--oa-label)' };
const FORMAT = { secs: fmtSecs, pct: fmtPct, sd: fmtSd, cost: fmtCost };
export const BADGES = {
  match: { text: 'Coinciden', cls: 'mark--ok' },
  mismatch: { text: 'Difieren', cls: 'mark--warn' },
  single: { text: 'Evaluado', cls: 'mark--idle' },
  pending: { text: 'Pendiente', cls: 'mark--idle' },
  failed: { text: 'Sin ejecuciones válidas', cls: 'mark--bad' },
};

// Evaluación de candidatos · Resultados: summary, main indicators, per-candidate table; technical detail on demand.
export default function ResultsView({ plan, agg, runs, basis, onBasis, onOpen, onNewTest, onExportCsv, onExportJson }) {
  const [filter, setFilter] = useState('all');
  const ids = ORDER.filter((id) => plan.providers.some((p) => p.id === id));
  const both = ids.length === 2;
  const failed = runs.filter((r) => !r.ok).length;
  const kpi = (key) => agg.kpis.find((k) => k.key === key);

  const rows = useMemo(() => {
    const list = filter === 'all' ? agg.perCandidate : agg.perCandidate.filter((c) => c.status === filter);
    const best = (c) => Math.max(...ids.map((id) => c.byProvider[id]?.score?.mean ?? -1));
    return [...list].sort((a, b) => best(b) - best(a));
  }, [agg, filter, ids]);

  const unreachable = ids.filter((id) => agg.providers[id].total > 0 && agg.providers[id].okCount === 0);
  const decided = agg.counts.match + agg.counts.mismatch;
  const cards = [
    both && {
      key: 'agreement', title: 'Coincidencia entre modelos', help: 'Candidatos con la misma categoría en ambos modelos',
      single: `${agg.counts.match} de ${decided}`, note: agg.counts.mismatch ? `${agg.counts.mismatch} ${agg.counts.mismatch === 1 ? 'candidato difiere' : 'candidatos difieren'} en su categoría.` : 'Ambos modelos coinciden en todos los candidatos.',
    },
    kpi('consistency'),
    kpi('speed'),
    kpi('cost'),
  ].filter(Boolean);

  return (
    <main className="results">
      <section className="stack" style={{ gap: 14 }}>
        <span className="crumbs">Evaluación de candidatos · Resultados</span>
        <h1 className="title-hero">Resumen de resultados</h1>
        <p className="lead">
          {plan.vacancy.title}{plan.vacancy.seniority ? ` · ${plan.vacancy.seniority}` : ''} · {plan.candidates.length} {plan.candidates.length === 1 ? 'candidato' : 'candidatos'} ·{' '}
          {plan.attempts} {plan.attempts === 1 ? 'ejecución' : 'ejecuciones'} por modelo · {runs.length} consultas
          {failed ? ` · ${failed} ${failed === 1 ? 'fallida' : 'fallidas'}` : ''}.
        </p>
        {agg.verdict && (
          <div className="note-blue" style={{ fontSize: 16 }}>
            <span className="stack" style={{ gap: 4 }}>
              <strong style={{ fontFamily: 'var(--display)', fontWeight: 600 }}>{agg.verdict.headline}</strong>
              {agg.verdict.support && <span>{agg.verdict.support}</span>}
            </span>
          </div>
        )}
        <div className="actions">
          <button type="button" className="btn btn--primary" onClick={onNewTest}>Nueva evaluación</button>
          <button type="button" className="btn" onClick={onExportCsv}>Exportar Excel</button>
          <button type="button" className="btn" onClick={onExportJson}>Exportar JSON</button>
        </div>
      </section>

      {unreachable.map((id) => (
        <div key={id} className="alert" role="alert">
          <span className="alert__title">No fue posible evaluar con {PROVIDER_NAMES[id]}</span>
          <span>{agg.providers[id].errors[0]}</span>
          <span className="muted" style={{ fontSize: 14 }}>Verifica la credencial en .env.local y reinicia el servidor.</span>
        </div>
      ))}

      <section className="stack" style={{ gap: 14 }} aria-labelledby="kpi-title">
        <h2 id="kpi-title" className="section__title">Indicadores principales</h2>
        <div className="kpis" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 250px), 1fr))' }}>
          {cards.map((k) => (
            <article key={k.key} className="kpi">
              <div className="kpi__head">
                <span className="stack" style={{ gap: 2 }}>
                  <h3 className="kpi__title">{k.title}</h3>
                  <span className="muted" style={{ fontSize: 13 }}>{k.help}</span>
                </span>
                {k.winner && <span className={`kpi__win${k.winner === 'openai' ? ' kpi__win--openai' : ''}`}>{PROVIDER_NAMES[k.winner]}</span>}
              </div>
              {k.single ? (
                <span className="kpi__value" style={{ fontSize: 34 }}>{k.single}</span>
              ) : (
                <div className="stack" style={{ gap: 12 }}>
                  {ids.map((id) => (
                    <div key={id} className="kpi__row">
                      <div className="kpi__line">
                        <span style={{ fontSize: 13, fontWeight: 600, color: LABEL_COLORS[id] }}>{PROVIDER_NAMES[id]}</span>
                        <span className="kpi__value">{FORMAT[k.format](k.values[id])}</span>
                      </div>
                      <div className="kpi__track" aria-hidden="true"><div className="kpi__fill" style={{ width: `${k.bars[id] ?? 0}%`, background: COLORS[id] }} /></div>
                    </div>
                  ))}
                </div>
              )}
              {k.note && <span className="kpi__note">{k.note}</span>}
            </article>
          ))}
        </div>
      </section>

      {ids.includes('openai') && (
        <section className="basis" aria-labelledby="basis-title">
          <span className="stack" style={{ gap: 4, maxWidth: 640 }}>
            <strong id="basis-title" style={{ fontFamily: 'var(--display)', fontWeight: 600 }}>Criterio de comparación del puntaje de OpenAI</strong>
            <span className="soft" style={{ fontSize: 14 }}>{BASIS_TEXT[basis]}</span>
          </span>
          <div className="segmented" role="group" aria-labelledby="basis-title">
            <button type="button" aria-pressed={basis === 'weighted'} onClick={() => onBasis('weighted')}>Mismos pesos (recomendado)</button>
            <button type="button" aria-pressed={basis === 'motor'} onClick={() => onBasis('motor')}>Puntaje registrado por el motor</button>
          </div>
        </section>
      )}

      <section className="panel" aria-labelledby="cands">
        <div className="panel__head" style={{ alignItems: 'center' }}>
          <h2 id="cands" className="panel__title">Resultados por candidato</h2>
          {both && (
            <div className="segmented" role="group" aria-label="Filtrar candidatos">
              {[['all', 'Todos', agg.counts.all], ['match', 'Coinciden', agg.counts.match], ['mismatch', 'Difieren', agg.counts.mismatch]].map(([id, label, n]) => (
                <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>
                  {label}<span className="count">{n}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="table-wrap">
          <table className="tbl" style={{ fontSize: 15 }}>
            <thead>
              <tr>
                <th>Candidato</th>
                {ids.map((id) => <th key={id} style={{ color: LABEL_COLORS[id] }}>{PROVIDER_NAMES[id]} · puntaje y categoría</th>)}
                {both && <th>Coincidencia</th>}
                <th><span className="sr-only">Análisis</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.candidate.id}>
                  <td style={{ whiteSpace: 'normal', minWidth: 220 }}>
                    <strong>{fullName(c.candidate)}</strong>
                    <div className="muted" style={{ fontSize: 13 }}>{c.candidate.position}{c.candidate.jobSeniority ? ` · ${c.candidate.jobSeniority}` : ''}</div>
                    <div className="soft" style={{ fontSize: 13, marginTop: 4 }}>{c.note}</div>
                  </td>
                  {ids.map((id) => {
                    const s = c.byProvider[id];
                    return (
                      <td key={id}>
                        <span style={{ fontFamily: 'var(--display)', fontWeight: 500, fontSize: 20 }}>{fmtScore(s.score?.mean)}</span>{' '}
                        <span className="muted" style={{ fontSize: 13 }}>{s.okCount ? fmtCategory(s.categoryMode?.value) : '—'}</span>
                        <div className="muted" style={{ fontSize: 12 }}>{consistencyLine(s)}</div>
                      </td>
                    );
                  })}
                  {both && <td><span className={`mark ${BADGES[c.status].cls}`}>{BADGES[c.status].text}</span></td>}
                  <td style={{ textAlign: 'right' }}>
                    <button type="button" className="btn" onClick={() => onOpen(c.candidate.id)} aria-label={`Ver análisis de ${fullName(c.candidate)}`}>Ver análisis</button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr><td colSpan={ids.length + 3} className="muted">Ningún candidato en este filtro.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <span className="field__hint">Categoría en el Backoffice: Máximo 100 · Alto 80–99 · Medio 70–79 · Bajo menos de 70.</span>
        {agg.ranking && (
          <span className="soft" style={{ fontSize: 14 }}>
            {agg.ranking.disagreements.length
              ? `Los modelos ordenan distinto a los candidatos en ${agg.ranking.disagreements.length === 1 ? 'la posición' : 'las posiciones'} ${agg.ranking.disagreements.join(', ')}.`
              : 'Ambos modelos ordenan a los candidatos de la misma forma, de mayor a menor afinidad.'}
          </span>
        )}
      </section>

      <details className="accordion">
        <summary><span>Detalle técnico</span></summary>
        <div className="accordion__body stack" style={{ gap: 24 }}>
          <div className="table-wrap">
            <table className="tbl">
              <thead><tr><th /> {ids.map((id) => <th key={id}>{PROVIDER_NAMES[id]} ({plan.providers.find((p) => p.id === id)?.settings.model})</th>)}</tr></thead>
              <tbody>
                <tr><td className="soft">Variación promedio del puntaje entre ejecuciones</td>{ids.map((id) => <td key={id}>{fmtSd(agg.providers[id].meanSd)}</td>)}</tr>
                <tr><td className="soft">Tiempo de respuesta (promedio · p95)</td>{ids.map((id) => <td key={id}>{fmtSecs(agg.providers[id].latency?.mean)} · {fmtSecs(agg.providers[id].latency?.p95)}</td>)}</tr>
                <tr><td className="soft">Tokens (entrada · salida)</td>{ids.map((id) => <td key={id}>{fmtTokens(agg.providers[id].inputTokens)} · {fmtTokens(agg.providers[id].outputTokens)}</td>)}</tr>
                <tr><td className="soft">Ejecuciones válidas · fallidas</td>{ids.map((id) => <td key={id}>{agg.providers[id].okCount} · {agg.providers[id].failCount}</td>)}</tr>
                {agg.ranking && (
                  <tr><td className="soft">Orden de candidatos (mayor a menor afinidad)</td>{ids.map((id) => <td key={id} style={{ whiteSpace: 'normal' }}>{agg.ranking.orders[id].map((cid) => fullName(plan.candidates.find((c) => c.id === cid))).join(' › ')}</td>)}</tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="stack" style={{ gap: 12 }}>
            <strong style={{ fontSize: 15 }}>Ejecuciones por candidato</strong>
            <span className="field__hint">En ámbar, las ejecuciones que cambian de categoría respecto a la habitual; con borde punteado, las fallidas (no cuentan).</span>
            {agg.perCandidate.map((c) => (
              <div key={c.candidate.id} className="stack" style={{ gap: 8, paddingTop: 12, borderTop: '1px solid var(--line)' }}>
                <strong style={{ fontSize: 14 }}>{fullName(c.candidate)}</strong>
                {ids.map((id) => (
                  <div key={id} className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
                    <span style={{ width: 64, flex: 'none', fontSize: 13, fontWeight: 600, color: LABEL_COLORS[id], paddingTop: 12 }}>{PROVIDER_NAMES[id]}</span>
                    <div style={{ flex: 1, minWidth: 0 }}><AttemptBoxes s={c.byProvider[id]} attempts={plan.attempts} /></div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </details>
    </main>
  );
}

export function AttemptBoxes({ s, attempts }) {
  const modal = s.categoryMode?.value;
  return (
    <div className="attempt-grid">
      {Array.from({ length: attempts }, (_, i) => {
        const run = s.runs.find((r) => r.runIndex === i + 1);
        if (!run) {
          return (
            <span key={i} className="attempt" style={{ opacity: 0.5 }}>
              <span className="attempt__n">#{i + 1}</span>
              <span className="attempt__score">—</span>
              <span className="attempt__cat">Sin ejecutar</span>
            </span>
          );
        }
        const changed = run.ok && run.category !== modal;
        const cls = !run.ok ? 'attempt attempt--failed' : changed ? 'attempt attempt--changed' : 'attempt';
        return (
          <span key={i} className={cls} title={run.ok ? undefined : run.error}>
            <span className="attempt__n">#{i + 1}</span>
            <span className="attempt__score">{run.ok ? fmtScore(run.score) : '—'}</span>
            <span className="attempt__cat">{run.ok ? fmtCategory(run.category) : 'Fallida'}</span>
          </span>
        );
      })}
    </div>
  );
}

function consistencyLine(s) {
  if (!s.categoryMode) return s.runs.length ? 'Sin ejecuciones válidas' : 'Pendiente';
  const failed = s.failCount ? ` · ${s.failCount} ${s.failCount === 1 ? 'fallida' : 'fallidas'}` : '';
  const level = s.okCount ? ` · Backoffice ${backofficeLevel(s.score?.mean)}` : '';
  return `Misma categoría en ${s.categoryMode.count} de ${s.categoryMode.n}${failed}${level}`;
}
