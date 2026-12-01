import { useMemo, useState } from 'react';
import { METHODS, project } from '../lib/dedup-aggregate.js';
import { buildExtractionRequest, estimateExtraction, openaiCost, jevCost, EXTRACTION_MODEL } from '../lib/dedup.js';
import { fmtCost, fmtPct, fmtTokens } from '../lib/format.js';
import { buildEntry, downloadEntry } from '../lib/dedup-history.js';
import { FORMAT_LABEL, recordName, fmtDate, fmtMs, expectedText } from './DedupShared.jsx';

const META = {
  java: { name: 'Validación por texto', short: 'Texto', sub: 'Determinista, sin IA', card: '' },
  jev: { name: 'Jev', short: 'Jev', sub: 'Clasificación con IA', card: 'score-card--jev' },
  openai: { name: 'OpenAI', short: 'OpenAI', sub: `Extracción actual · ${EXTRACTION_MODEL} · en producción`, card: 'score-card--openai' },
};
const money = (v) => (v == null ? '—' : v === 0 ? '$0' : v < 0.0001 ? '< $0.0001' : fmtCost(v));
const decisionText = (d) => (d === undefined ? '—' : d == null ? 'Candidato nuevo' : `Duplicado de ${recordName(d)}`);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Detección de duplicados · Resultados: summary → precision by method → discrepancies → manual review → impact; technical detail on demand.
export default function DedupResults({ plan, rows, summary, runs, view, openCaseId, onOpen, onBack, onNewTest, onHistory, historyCount, saveNote }) {
  const methods = METHODS.filter((id) => id === 'java' || plan[id]);
  if (view === 'case') {
    const row = rows.find((r) => r.case.id === openCaseId);
    if (row) return <CaseDetail plan={plan} row={row} runs={runs} onBack={onBack} />;
  }
  const exportJson = () => downloadEntry(buildEntry({ plan, java: Object.fromEntries(rows.map((r) => [r.case.id, r.java])), runs, keepRaw: true }));
  const sentence = methods
    .map((id, i) => (i === 0 ? `${META[id].name.toLowerCase()} clasificó correctamente ${summary[id].ok}` : `${META[id].name}, ${summary[id].ok}`))
    .join('; ');

  return (
    <main className="results">
      <section className="stack" style={{ gap: 14 }}>
        <span className="crumbs">
          Detección de duplicados · {plan.example ? 'Evaluación de referencia' : 'Resultados'}{plan.savedAt ? ` · evaluación del ${fmtDate(plan.savedAt)}` : ''}
        </span>
        <h1 className="title-hero">Resumen de resultados</h1>
        <p className="lead">
          Sobre {plural(rows.length, 'CV', 'CVs')} de prueba, la {sentence}. Validar antes de la extracción evita el costo de OpenAI en los duplicados.
        </p>
        <span className="chips">
          <span className="chip-s chip-s--grey">{plural(plan.attempts, 'ejecución', 'ejecuciones')} por modelo</span>
          <span className="chip-s chip-s--grey">Validación por texto: {plan.nameMode === 'phrase' ? 'frase exacta' : 'todas las palabras'}</span>
          {plan.jev && <span className="chip-s chip-s--grey">Jev: preguntas v{plan.jev.questionVersion ?? 1}{plan.jev.splitPipes ? ' · regex corregido' : ''}</span>}
          {plan.openai?.mode === 'reuse' && <span className="chip-s chip-s--grey">OpenAI: resultado guardado reutilizado</span>}
        </span>
        <div className="actions">
          <button type="button" className="btn btn--primary" onClick={onNewTest}>Nueva evaluación</button>
          <button type="button" className="btn" onClick={onHistory}>Historial ({historyCount})</button>
          <button type="button" className="btn" onClick={exportJson}>Exportar JSON</button>
        </div>
      </section>

      {saveNote && <div className="alert" role="alert"><span>{saveNote}</span></div>}

      {plan.example && <ExampleNote />}

      <section className="stack" style={{ gap: 14 }} aria-labelledby="score-title">
        <h2 id="score-title" className="section__title">Precisión por método</h2>
        <div className="score-grid">
          {methods.map((id) => <MethodScore key={id} id={id} s={summary[id]} total={rows.length} reused={id === 'openai' && plan.openai?.mode === 'reuse'} />)}
        </div>
      </section>

      <Discrepancies rows={rows} methods={methods} onOpen={onOpen} />

      {plan.jev && <ManualReview rows={rows} threshold={plan.jev.reviewThreshold} onOpen={onOpen} />}

      <Impact summary={summary} plan={plan} />

      <details className="accordion">
        <summary><span>Detalle técnico</span></summary>
        <div className="accordion__body table-wrap">
          <table className="tbl">
            <thead><tr><th />{methods.map((id) => <th key={id}>{META[id].name}{id === 'java' ? ' (Java)' : id === 'jev' ? ` (${plan.jev.model}, v${plan.jev.questionVersion ?? 1})` : ` (${EXTRACTION_MODEL})`}</th>)}</tr></thead>
            <tbody>
              <tr><td className="soft">Consultas</td>{methods.map((id) => <td key={id}>{id === 'java' ? 0 : summary[id].calls}</td>)}</tr>
              <tr><td className="soft">Tiempo promedio</td>{methods.map((id) => <td key={id}>{fmtMs(summary[id].latency)}</td>)}</tr>
              <tr><td className="soft">Tokens de entrada</td>{methods.map((id) => <td key={id}>{id === 'java' ? '—' : fmtTokens(sumUsage(runs, id, 'inputTokens'))}{id === 'openai' ? ` (${fmtTokens(sumUsage(runs, id, 'cachedTokens'))} en caché)` : ''}</td>)}</tr>
              <tr><td className="soft">Tokens de salida</td>{methods.map((id) => <td key={id}>{id === 'java' ? '—' : fmtTokens(sumUsage(runs, id, 'outputTokens'))}{id === 'jev' ? ' (sin costo)' : ''}</td>)}</tr>
              <tr><td className="soft">Costo total</td>{methods.map((id) => <td key={id}>{id === 'java' ? '$0' : money(summary[id].cost)}</td>)}</tr>
              <tr><td className="soft">Falsos positivos · falsos negativos</td>{methods.map((id) => <td key={id}>{summary[id].fp + summary[id].wrong} · {summary[id].fn}</td>)}</tr>
              <tr><td className="soft">Respuesta distinta al repetir · consultas fallidas</td>{methods.map((id) => <td key={id}>{id === 'java' ? 'no aplica' : `${summary[id].unstable} · ${summary[id].failed}`}</td>)}</tr>
            </tbody>
          </table>
        </div>
      </details>
    </main>
  );
}

// Shareable link to this view: the reference evaluation opens directly at ?ejemplo=duplicados.
export const EXAMPLE_LINK_PARAM = 'ejemplo=duplicados';

function ExampleNote() {
  const [copied, setCopied] = useState(null);
  const link = `${window.location.origin}${window.location.pathname}?${EXAMPLE_LINK_PARAM}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied('Enlace copiado.');
    } catch {
      setCopied(`Copia este enlace: ${link}`);
    }
  };
  return (
    <div className="note-blue" style={{ alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12 }}>
      <span className="stack" style={{ gap: 4, flex: '1 1 520px' }}>
        <strong style={{ fontFamily: 'var(--display)', fontWeight: 600 }}>Evaluación de referencia incluida en el laboratorio</strong>
        <span>
          Ejecución real de los 12 CVs de prueba con los tres métodos. Todos los resultados y análisis de caso se pueden consultar sin credenciales;
          para ejecutar una evaluación propia, registra tus credenciales en Ajustes. Las extracciones de OpenAI de esta evaluación también están
          disponibles en "Reutilizar resultado guardado".
        </span>
        {copied && <span style={{ fontWeight: 600 }}>{copied}</span>}
      </span>
      <button type="button" className="btn" onClick={copy}>Copiar enlace</button>
    </div>
  );
}

function sumUsage(runs, provider, key) {
  return runs.filter((r) => r.provider === provider).reduce((n, r) => n + (r.usage?.[key] ?? 0), 0);
}

function MethodScore({ id, s, total, reused }) {
  const fp = s.fp + s.wrong;
  return (
    <div className={`score-card ${META[id].card}`}>
      <span className="stack" style={{ gap: 2 }}>
        <strong style={{ fontFamily: 'var(--display)', fontWeight: 600, fontSize: 19 }}>{META[id].name}</strong>
        <span className="muted" style={{ fontSize: 14 }}>{META[id].sub}</span>
      </span>
      <span className="row" style={{ gap: 10, alignItems: 'baseline' }}>
        <span className="big-number">{s.ok}</span>
        <span style={{ fontSize: 17, color: 'var(--soft)' }}>de {s.decided || total} correctos</span>
      </span>
      <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8, fontSize: 15 }}>
        <li className="row" style={{ gap: 10 }}><span className={`dotnum ${fp ? 'dotnum--bad' : 'dotnum--ok'}`}>{fp}</span>{fp === 0 ? 'Sin falsos positivos' : `${plural(fp, 'falso positivo', 'falsos positivos')}: candidato nuevo marcado como duplicado`}</li>
        <li className="row" style={{ gap: 10 }}><span className={`dotnum ${s.fn ? 'dotnum--bad' : 'dotnum--ok'}`}>{s.fn}</span>{s.fn === 0 ? 'Sin falsos negativos' : `${plural(s.fn, 'falso negativo', 'falsos negativos')}: duplicado no identificado`}</li>
      </ul>
      {(s.unstable > 0 || s.failed > 0) && (
        <span style={{ fontSize: 14, color: 'var(--bad-text)' }}>
          {[s.unstable > 0 && `${plural(s.unstable, 'CV', 'CVs')} con respuesta distinta al repetir`, s.failed > 0 && plural(s.failed, 'consulta fallida', 'consultas fallidas')].filter(Boolean).join(' · ')}
        </span>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, borderTop: '1px solid var(--line)', paddingTop: 14 }}>
        <span className="stack"><span className="muted" style={{ fontSize: 13 }}>Costo por CV</span><strong style={{ fontFamily: 'var(--display)', fontWeight: 500, fontSize: 18 }}>{id === 'java' ? '$0' : money(s.costPerCv)}</strong></span>
        <span className="stack"><span className="muted" style={{ fontSize: 13 }}>Tiempo de respuesta</span><strong style={{ fontFamily: 'var(--display)', fontWeight: 500, fontSize: 18 }}>{fmtMs(s.latency)}</strong></span>
      </div>
      {reused && <span className="muted" style={{ fontSize: 13 }}>Resultados reutilizados de una evaluación anterior: el costo y el tiempo corresponden a esa ejecución; en esta no hubo consumo.</span>}
    </div>
  );
}

function Mark({ verdict, name }) {
  const ok = verdict === 'ok';
  const idle = verdict === 'pending';
  return <span className={`mark ${idle ? 'mark--idle' : ok ? 'mark--ok' : 'mark--bad'}`}>{idle ? '—' : ok ? '✓' : '✗'} {name}</span>;
}

function Discrepancies({ rows, methods, onOpen }) {
  const [showAll, setShowAll] = useState(false);
  const wrong = rows.filter((r) => methods.some((id) => !['ok', 'pending'].includes(r.methods[id].verdict)));
  const rest = rows.length - wrong.length;
  return (
    <section className="panel" aria-labelledby="err-title" style={{ gap: 6 }}>
      <h2 id="err-title" className="panel__title">Casos con discrepancia</h2>
      <p className="panel__lead" style={{ marginBottom: 10 }}>
        {wrong.length === 0
          ? `Los ${rows.length} CVs fueron clasificados correctamente por todos los métodos.`
          : `${wrong.length} de los ${rows.length} CVs presentaron al menos un error.${rest ? ` Los ${rest} restantes fueron clasificados correctamente por todos los métodos.` : ''}`}
      </p>
      {wrong.map((r) => (
        <button key={r.case.id} type="button" className="list-row" onClick={() => onOpen(r.case.id)}>
          <span className="stack" style={{ gap: 4, minWidth: 0 }}>
            <strong style={{ fontFamily: 'var(--display)', fontWeight: 600, fontSize: 16 }}>{r.case.title}</strong>
            <span style={{ fontSize: 15, color: 'var(--soft)' }}>{r.case.trap}</span>
          </span>
          <span className="chips" style={{ justifyContent: 'flex-end' }}>
            {methods.map((id) => <Mark key={id} verdict={r.methods[id].verdict} name={META[id].short} />)}
          </span>
        </button>
      ))}
      <div style={{ borderTop: '1px solid var(--line)', paddingTop: 14 }}>
        <button type="button" className="btn" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>
          {showAll ? 'Ocultar detalle' : `Ver detalle de los ${rows.length} CVs`}
        </button>
      </div>
      {showAll && (
        <div className="table-wrap" style={{ marginTop: 10 }}>
          <table className="tbl">
            <thead>
              <tr><th>CV</th><th>Resultado esperado</th>{methods.map((id) => <th key={id}>{META[id].name}</th>)}<th><span className="sr-only">Análisis</span></th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.case.id}>
                  <td style={{ fontWeight: 600 }}>{r.case.title}<div className="muted" style={{ fontSize: 12, fontWeight: 400 }}>{FORMAT_LABEL[r.case.format]}</div></td>
                  <td className="soft" style={{ whiteSpace: 'normal' }}>{expectedText(r.case.expected)}{r.case.expected.rule == null && r.case.expected.person != null ? ' · revisión manual' : ''}</td>
                  {methods.map((id) => {
                    const v = r.methods[id].verdict;
                    return <td key={id} style={{ fontWeight: 600, color: v === 'ok' ? 'var(--ok)' : v === 'pending' ? 'var(--muted)' : 'var(--bad-text)' }}>{v === 'ok' ? '✓ Correcto' : v === 'pending' ? 'Sin dato' : '✗ Incorrecto'}</td>;
                  })}
                  <td><button type="button" className="btn" onClick={() => onOpen(r.case.id)}>Ver análisis</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function ManualReview({ rows, threshold, onOpen }) {
  const items = rows
    .filter((r) => r.methods.jev?.review != null)
    .map((r) => {
      const id = r.methods.jev.review;
      const probs = r.methods.jev.runs.filter((x) => x.ok).flatMap((x) => x.answers.filter((a) => a.talentId === id).map((a) => a.person));
      const pct = probs.length ? probs.reduce((a, b) => a + b, 0) / probs.length : null;
      return { row: r, id, pct };
    })
    .sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0));
  return (
    <section className="panel" aria-labelledby="rev-title">
      <div className="stack" style={{ gap: 4 }}>
        <h2 id="rev-title" className="panel__title">Casos recomendados para revisión manual</h2>
        <p className="panel__lead">
          Además de clasificar, Jev estima la probabilidad de que el CV corresponda a un candidato registrado.{' '}
          {items.length
            ? `${items.length === 1 ? 'Este caso superó' : `Estos ${items.length} casos superaron`} el umbral de ${fmtPct(threshold)} sin clasificarse como duplicado: se trata de la misma persona con datos escritos de forma distinta y requieren la confirmación de un reclutador.`
            : `Ningún caso superó el umbral de ${fmtPct(threshold)}.`}
        </p>
      </div>
      {items.length > 0 && (
        <div className="review-grid">
          {items.map(({ row, id, pct }) => (
            <button key={row.case.id} type="button" className="review-card" onClick={() => onOpen(row.case.id)} style={{ textAlign: 'left', cursor: 'pointer', font: 'inherit', color: 'inherit' }}>
              <span style={{ fontFamily: 'var(--display)', fontWeight: 600, fontSize: 30, color: 'var(--warn)', lineHeight: 1 }}>{fmtPct(pct)}</span>
              <strong style={{ fontSize: 15 }}>{row.case.title}</strong>
              <span style={{ fontSize: 14, color: 'var(--soft)' }}>Coincidencia probable: {recordName(id)}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function Impact({ summary, plan }) {
  const [dupRate, setDupRate] = useState(0.2);
  const ex = summary.openai;
  const measured = ex?.callCostAvg != null && ex.latency != null;
  const extraction = measured
    ? { cost: ex.callCostAvg, latency: ex.latency }
    : { cost: plan.cases.reduce((sum, c) => sum + estimateExtraction(c.text).cost, 0) / plan.cases.length, latency: 5000 };
  const jev = summary.jev?.callCostAvg != null ? { cost: summary.jev.callCostAvg, latency: summary.jev.latency ?? 0 } : null;
  const p = project({ total: 1000, dupRate, extraction, jev: plan.jev ? jev : null });
  const savedSecs = (p.actual.hours - p.java.hours) * 3600;
  return (
    <section className="impact" aria-labelledby="impact-title">
      <h2 id="impact-title" style={{ margin: 0, fontFamily: 'var(--display)', fontWeight: 600, fontSize: 22 }}>Impacto estimado</h2>
      <label className="stack" style={{ gap: 8, maxWidth: 520, fontSize: 15, color: '#C9D0E0' }}>
        <span>Proporción de CVs duplicados en la carga: <strong style={{ color: '#fff', fontSize: 17 }}>{Math.round(dupRate * 100)}%</strong></span>
        <input type="range" min="0" max="0.6" step="0.05" value={dupRate} onChange={(e) => setDupRate(Number(e.target.value))} style={{ accentColor: 'var(--accent)' }} />
      </label>
      <div className="impact__grid">
        <div className="stack" style={{ gap: 4 }}><span className="impact__label">Extracciones evitadas</span><span className="impact__value">{Math.round(1000 * dupRate)}</span><span className="impact__note">por cada 1,000 CVs</span></div>
        <div className="stack" style={{ gap: 4 }}><span className="impact__label">Ahorro en costo</span><span className="impact__value" style={{ color: '#F9A27E' }}>{fmtCost(p.actual.cost - p.java.cost)}</span><span className="impact__note">por cada 1,000 CVs{p.jev ? ` · con Jev: ${fmtCost(p.actual.cost - p.jev.cost)}` : ''}</span></div>
        <div className="stack" style={{ gap: 4 }}><span className="impact__label">Tiempo de procesamiento evitado</span><span className="impact__value">{savedSecs < 60 ? `${Math.round(savedSecs)} s` : `${Math.round(savedSecs / 60)} min`}</span><span className="impact__note">por cada 1,000 CVs</span></div>
      </div>
      <span className="impact__note">
        Base de cálculo{plan.savedAt ? ` (evaluación del ${fmtDate(plan.savedAt)})` : ''}: extracción con OpenAI {fmtCost(extraction.cost)}
        {measured ? ` y ${fmtMs(extraction.latency)}` : ' (estimado sin caché; OpenAI no participó en esta evaluación)'} por CV; validación por texto sin costo{jev ? `; Jev ${money(jev.cost)} por consulta` : ''}.
        Supone la detección de la totalidad de los duplicados; la precisión de cada método se muestra arriba.
      </span>
    </section>
  );
}

// ---------- Análisis de caso ----------

function highlight(text, terms) {
  const list = [...new Set(terms.filter(Boolean))].sort((a, b) => b.length - a.length);
  if (!list.length) return text;
  const re = new RegExp(`(${list.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'g');
  return text.split(re).map((part, i) => (list.includes(part) ? <mark key={i}>{part}</mark> : part));
}

function CaseDetail({ plan, row, runs, onBack }) {
  const c = row.case;
  const jevRuns = runs.filter((r) => r.provider === 'jev' && r.caseId === c.id);
  const oaRuns = runs.filter((r) => r.provider === 'openai' && r.caseId === c.id);
  const request = buildExtractionRequest(c.text, plan.openai?.maxTokens ?? 16000);
  const java = row.java;
  const emails = java?.emails ?? [];
  const marked = useMemo(() => highlight(c.text, emails), [c.text, emails.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <main className="results">
      <button type="button" className="btn--link" onClick={onBack} style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6" /></svg>
        Volver al resumen
      </button>

      <section className="stack" style={{ gap: 12 }}>
        <span className="crumbs">Detección de duplicados · Análisis de caso · {c.id} · {FORMAT_LABEL[c.format]}</span>
        <h1 className="title-hero">Análisis de caso: {c.title.charAt(0).toLowerCase() + c.title.slice(1)}</h1>
        <p className="lead">{c.trap}</p>
        <span className="chips">
          <span className="mark mark--ok" style={{ fontSize: 15, padding: '8px 14px' }}>Resultado esperado: {expectedText(c.expected)}</span>
          {c.expected.rule == null && c.expected.person != null && (
            <span className="mark mark--warn" style={{ fontSize: 15, padding: '8px 14px' }}>Misma persona que {recordName(c.expected.person)}: revisión manual</span>
          )}
        </span>
      </section>

      <div className="row" style={{ flexWrap: 'wrap', gap: 24, alignItems: 'flex-start' }}>
        <section className="stack" style={{ flex: '1 1 520px', minWidth: 0, gap: 14 }} aria-labelledby="ans-title">
          <h2 id="ans-title" className="section__title">Resultado por método</h2>

          <div className="answer">
            <span className="row-between"><strong style={{ fontFamily: 'var(--display)', fontWeight: 600, fontSize: 17 }}>Validación por texto</strong><Verdict v={row.methods.java.verdict} /></span>
            {java ? (
              <>
                <span>Clasificación: <strong>{decisionText(java.duplicateId)}</strong>.</span>
                <span className="soft" style={{ fontSize: 15 }}>
                  Justificación: {emails.length ? `correos encontrados por el regex de Java: ${emails.join(', ')}. ` : 'el regex de Java no encontró correos. '}
                  {java.matches.length
                    ? `${java.matches.map((m) => `Registro ${m.record.talentId} (${recordName(m.record.talentId)}): el nombre ${m.nameFound ? 'sí' : 'no'} aparece en el texto`).join('; ')}.`
                    : 'Ningún correo coincide con la base.'}
                </span>
                <span className="muted" style={{ fontSize: 13 }}>{fmtMs(java.latencyMs)} · criterio: {plan.nameMode === 'phrase' ? 'frase exacta' : 'todas las palabras'}</span>
              </>
            ) : <span className="muted">Sin dato.</span>}
          </div>

          {plan.jev && (
            <div className="answer answer--jev">
              <span className="row-between"><strong style={{ fontFamily: 'var(--display)', fontWeight: 600, fontSize: 17 }}>Jev</strong><Verdict v={row.methods.jev.verdict} /></span>
              {jevRuns.length === 0 && <span className="muted">Sin ejecuciones.</span>}
              {jevRuns.map((r) => (
                <div key={r.runIndex} className="stack" style={{ gap: 8, paddingTop: r.runIndex > 1 ? 10 : 0, borderTop: r.runIndex > 1 ? '1px solid var(--line)' : 0 }}>
                  {!r.ok && <span style={{ color: 'var(--bad-text)' }}>Ejecución {r.runIndex} fallida: {r.error}</span>}
                  {r.ok && !r.called && <span className="soft">Sin consulta: ningún correo del CV existe en la base. El CV continúa a la extracción.</span>}
                  {r.ok && r.called && (
                    <>
                      <span>
                        Clasificación: <strong>{decisionText(r.duplicateId)}</strong>.
                        {r.reviewId != null && <span style={{ color: 'var(--warn)' }}> Revisión manual sugerida: {recordName(r.reviewId)}.</span>}
                      </span>
                      {r.answers.map((a) => (
                        <div key={a.talentId} className="row" style={{ flexWrap: 'wrap', gap: 16 }}>
                          <span style={{ fontSize: 14, flex: '1 1 100%' }}>
                            Registro {a.talentId} · {recordName(a.talentId)} <span className="muted">({a.via.map((v) => (v === 'email' ? 'mismo correo' : 'nombre en el CV')).join(' + ')})</span>
                          </span>
                          <Prob label={(r.questionVersion ?? 1) >= 2 ? 'Nombre del titular' : 'Datos exactos'} value={a.exact} />
                          <Prob label="Misma persona" value={a.person} />
                        </div>
                      ))}
                      <span className="muted" style={{ fontSize: 13 }}>Ejecución {r.runIndex} · {fmtMs(r.latencyMs)} · {fmtTokens(r.usage?.inputTokens)} tokens · {money(jevCost(r.usage))} · preguntas v{r.questionVersion ?? 1}</span>
                      {r.request && (
                        <details>
                          <summary className="btn--link" style={{ cursor: 'pointer', minHeight: 32 }}>Ver la solicitud enviada a Jev</summary>
                          <pre className="code" style={{ maxHeight: 360 }}>{JSON.stringify(r.request, null, 2)}</pre>
                        </details>
                      )}
                    </>
                  )}
                </div>
              ))}
            </div>
          )}

          {plan.openai && (
            <div className="answer answer--openai">
              <span className="row-between"><strong style={{ fontFamily: 'var(--display)', fontWeight: 600, fontSize: 17 }}>OpenAI</strong><Verdict v={row.methods.openai.verdict} /></span>
              {oaRuns.length === 0 && <span className="muted">Sin ejecuciones.</span>}
              {oaRuns.map((r) => (
                <div key={r.runIndex} className="stack" style={{ gap: 6 }}>
                  {!r.ok && <span style={{ color: 'var(--bad-text)' }}>Ejecución {r.runIndex} fallida: {r.error}</span>}
                  {r.ok && (
                    <>
                      <span>Clasificación: <strong>{decisionText(r.duplicateId)}</strong>. Extrajo a <strong>{r.extracted.firstName} {r.extracted.lastName}</strong> ({r.extracted.email ?? 'sin correo'}).</span>
                      <span className="soft" style={{ fontSize: 15 }}>
                        {r.matches.length
                          ? `${r.matches.map((m) => `Registro ${m.record.talentId} (${recordName(m.record.talentId)}): ${m.sameName ? 'mismo nombre' : 'nombre distinto'}`).join('; ')}.`
                          : 'El correo extraído no existe en la base.'}
                      </span>
                      <span className="muted" style={{ fontSize: 13 }}>
                        Ejecución {r.runIndex}{r.reused ? ` · resultado guardado el ${fmtDate(r.savedAt)}` : ''} · {fmtMs(r.latencyMs)} · {fmtTokens(r.usage?.inputTokens)} de entrada ({fmtTokens(r.usage?.cachedTokens)} en caché) · {fmtTokens(r.usage?.outputTokens)} de salida · {money(openaiCost(r.usage))}
                      </span>
                      <details>
                        <summary className="btn--link" style={{ cursor: 'pointer', minHeight: 32 }}>Ver el perfil extraído</summary>
                        <pre className="code" style={{ maxHeight: 360 }}>{JSON.stringify(r.extracted.profile, null, 2)}</pre>
                      </details>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="panel" style={{ flex: '1 1 420px', minWidth: 0, gap: 10 }} aria-labelledby="cv-title">
          <h2 id="cv-title" className="panel__title" style={{ fontSize: 18 }}>Texto del CV <span className="accordion__hint">· como lo entrega Java</span></h2>
          <span className="field__hint">
            {c.format === 'pdf' ? 'PDFBox + PdfTextExtractor.normalize()' : 'POI XWPFWordExtractor, sin normalizar'} · {c.text.length.toLocaleString('es-MX')} caracteres. Es el mismo texto para los tres métodos.
          </span>
          <pre className="cv-sheet">{marked}</pre>
          {emails.length > 0 && <span className="field__hint">Resaltado: correos que encontró el regex de Java.</span>}
        </section>
      </div>

      {plan.openai && (
        <details className="accordion">
          <summary><span>Detalle técnico <span className="accordion__hint">· solicitud a OpenAI ({request.messages[1].content.length.toLocaleString('es-MX')} caracteres)</span></span></summary>
          <div className="accordion__body stack" style={{ gap: 10 }}>
            <pre className="code" style={{ maxHeight: 140 }}>{JSON.stringify({ ...request, messages: '…' }, null, 2)}</pre>
            <pre className="code" style={{ maxHeight: 120 }}>{request.messages[0].content}</pre>
            <pre className="code" style={{ maxHeight: 480 }}>{request.messages[1].content}</pre>
          </div>
        </details>
      )}
    </main>
  );
}

function Verdict({ v }) {
  if (v === 'ok') return <span className="mark mark--ok">✓ Correcto</span>;
  if (v === 'pending' || v == null) return <span className="mark mark--idle">Sin dato</span>;
  return <span className="mark mark--bad">✗ {v === 'fp' || v === 'wrong' ? 'Falso positivo' : 'Falso negativo'}</span>;
}

function Prob({ label, value }) {
  return (
    <span className="stack" style={{ gap: 4, flex: '1 1 180px', minWidth: 160 }}>
      <span className="muted" style={{ fontSize: 13 }}>{label}</span>
      <span className="kpi__track"><span className="kpi__fill" style={{ display: 'block', width: `${Math.round((value ?? 0) * 100)}%`, background: 'var(--jev)' }} /></span>
      <strong style={{ fontSize: 13 }}>{value == null ? 'No aplica' : fmtPct(value)}</strong>
    </span>
  );
}
