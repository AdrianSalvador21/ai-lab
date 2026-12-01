import { useEffect, useMemo, useRef, useState } from 'react';
import { DEDUP_BASE, DEDUP_CASES } from '../lib/dedup-data.js';
import { runDedup, jevPool, estimateExtraction, estimateJev, fullName, EXTRACTION_MODEL, JEV_QUESTION_VERSION } from '../lib/dedup.js';
import { loadHistory, saveEntry, buildEntry, entryToState, savedExtractions, withExample, EXAMPLE_ENTRY, HISTORY_MAX } from '../lib/dedup-history.js';
import { perCase, summarize } from '../lib/dedup-aggregate.js';
import { fmtCost, formatElapsed } from '../lib/format.js';
import DedupResults from './DedupResults.jsx';
import DedupHistory from './DedupHistory.jsx';
import { caseKind, KIND } from './DedupShared.jsx';

const DEFAULTS = {
  selectedCaseIds: DEDUP_CASES.map((c) => c.id),
  attempts: 1,
  nameMode: 'phrase',
  useJev: true,
  openaiMode: 'query', // query | reuse | off
  jev: { threshold: 0.5, reviewThreshold: 0.7, includeNameSearch: false, splitPipes: true },
  openai: { maxTokens: 16000 },
};

const money = (v) => (v === 0 ? '$0' : v < 0.0001 ? '< $0.0001' : fmtCost(v));

// Detección de duplicados: validation by text (Java), Jev and the current OpenAI extraction on synthetic CVs.
export default function DedupLab({ configured, jevModel, historyRequest = 0, exampleRequest = 0 }) {
  const [settings, setSettings] = useState(DEFAULTS);
  const [plan, setPlan] = useState(null);
  const [java, setJava] = useState({});
  const [runs, setRuns] = useState([]);
  const [current, setCurrent] = useState({});
  const [running, setRunning] = useState(false);
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(0);
  const [view, setView] = useState('setup'); // setup | results | case | history
  const [history, setHistory] = useState(() => loadHistory());
  // The viewer's own evaluations plus the bundled reference evaluation.
  const allHistory = useMemo(() => withExample(history), [history]);
  const [saveNote, setSaveNote] = useState(null);
  const [openCaseId, setOpenCaseId] = useState(null);
  const abortRef = useRef(null);

  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [running]);
  useEffect(() => () => abortRef.current?.abort(), []);
  // "Historial" in the header opens this tab's history.
  useEffect(() => {
    if (historyRequest > 0 && !running) setView('history');
  }, [historyRequest]); // eslint-disable-line react-hooks/exhaustive-deps
  // "Ver evaluación de referencia" (Inicio, setup) and the shared link ?ejemplo=duplicados.
  useEffect(() => {
    if (exampleRequest > 0 && !running) openEntry(EXAMPLE_ENTRY);
  }, [exampleRequest]); // eslint-disable-line react-hooks/exhaustive-deps

  const useJev = configured.jev && settings.useJev;
  const selected = useMemo(() => DEDUP_CASES.filter((c) => settings.selectedCaseIds.includes(c.id)), [settings.selectedCaseIds]);
  const saved = useMemo(() => savedExtractions(allHistory, selected), [allHistory, selected]);
  const savedCount = Object.keys(saved).length;
  // "Reutilizar resultado guardado" needs no key: it never calls OpenAI.
  const openaiMode = settings.openaiMode === 'reuse' ? (savedCount ? 'reuse' : 'off') : settings.openaiMode === 'query' && !configured.openai ? 'off' : settings.openaiMode;
  const estimate = useMemo(() => {
    let jevCalls = 0;
    let jevCost = 0;
    let openaiCost = 0;
    for (const c of selected) {
      const pool = jevPool({ text: c.text, base: DEDUP_BASE, includeNameSearch: settings.jev.includeNameSearch, splitPipes: settings.jev.splitPipes });
      if (useJev && pool.length) {
        jevCalls += settings.attempts;
        jevCost += estimateJev(c.text, pool.length).cost * settings.attempts;
      }
      if (openaiMode === 'query') openaiCost += estimateExtraction(c.text).cost * settings.attempts;
    }
    return { jevCalls, jevCost, openaiCalls: openaiMode === 'query' ? selected.length * settings.attempts : 0, openaiCost };
  }, [selected, settings.attempts, settings.jev.includeNameSearch, settings.jev.splitPipes, useJev, openaiMode]);

  const set = (patch) => setSettings((s) => ({ ...s, ...patch }));
  const setJev = (patch) => setSettings((s) => ({ ...s, jev: { ...s.jev, ...patch } }));

  const start = () => {
    const nextPlan = {
      base: DEDUP_BASE,
      cases: selected,
      attempts: settings.attempts,
      nameMode: settings.nameMode,
      jev: useJev ? { model: jevModel, questionVersion: JEV_QUESTION_VERSION, ...settings.jev } : null,
      openai: openaiMode === 'query' ? { mode: 'query', ...settings.openai } : openaiMode === 'reuse' ? { mode: 'reuse', ...settings.openai, saved } : null,
      calls: estimate.jevCalls + estimate.openaiCalls,
    };
    const controller = new AbortController();
    abortRef.current = controller;
    setPlan(nextPlan);
    setJava({});
    setRuns([]);
    setCurrent({});
    setStartedAt(Date.now());
    setNow(Date.now());
    setRunning(true);
    setSaveNote(null);
    // Kept here too, so the finished run can be saved without waiting for React state.
    const doneJava = {};
    const doneRuns = [];
    runDedup(
      nextPlan,
      (event) => {
        if (event.type === 'java') {
          doneJava[event.caseId] = event.result;
          setJava((j) => ({ ...j, [event.caseId]: event.result }));
        }
        if (event.type === 'start') setCurrent((c) => ({ ...c, [event.provider]: event.caseId }));
        if (event.type === 'run') {
          doneRuns.push(event.run);
          setRuns((rs) => [...rs, event.run]);
        }
      },
      controller.signal,
    ).finally(() => {
      const entry = buildEntry({ plan: nextPlan, java: doneJava, runs: doneRuns, stopped: controller.signal.aborted });
      const result = saveEntry(entry);
      setHistory(result.list);
      setPlan({ ...nextPlan, savedId: entry.id, savedAt: entry.savedAt });
      setSaveNote(result.saved ? null : 'No fue posible guardar la evaluación en el navegador (almacenamiento bloqueado o lleno). Exporta el JSON para conservarla.');
      setRunning(false);
      setCurrent({});
      setView('results');
      window.scrollTo(0, 0);
    });
  };

  const rows = useMemo(() => (plan ? perCase({ cases: plan.cases, java, runs }) : []), [plan, java, runs]);
  const summary = useMemo(() => (plan ? summarize({ rows, runs, attempts: plan.attempts }) : null), [plan, rows, runs]);

  function openEntry(entry) {
    const state = entryToState(entry);
    setPlan(state.plan);
    setJava(state.java);
    setRuns(state.runs);
    setSaveNote(null);
    setView('results');
    window.scrollTo(0, 0);
  }

  if (running && plan) return <Running plan={plan} runs={runs} current={current} elapsedMs={now - startedAt} onStop={() => abortRef.current?.abort()} />;

  if (view === 'history') {
    return <DedupHistory history={history} onHistory={setHistory} onOpen={openEntry} onBack={() => setView(plan ? 'results' : 'setup')} onNew={() => setView('setup')} />;
  }

  if (plan && view !== 'setup') {
    return (
      <DedupResults
        saveNote={saveNote}
        historyCount={allHistory.length}
        onHistory={() => setView('history')}
        plan={plan}
        rows={rows}
        summary={summary}
        runs={runs}
        view={view}
        openCaseId={openCaseId}
        onOpen={(id) => {
          setOpenCaseId(id);
          setView('case');
          window.scrollTo(0, 0);
        }}
        onBack={() => {
          setView('results');
          window.scrollTo(0, 0);
        }}
        onNewTest={() => {
          setView('setup');
          window.scrollTo(0, 0);
        }}
      />
    );
  }

  const canRun = selected.length > 0;
  const toggleCase = (id, on) =>
    set({ selectedCaseIds: on ? DEDUP_CASES.filter((c) => c.id === id || settings.selectedCaseIds.includes(c.id)).map((c) => c.id) : settings.selectedCaseIds.filter((x) => x !== id) });
  const totalCost = estimate.jevCost + estimate.openaiCost;
  const secs = estimate.openaiCalls * 5 + (openaiMode === 'query' ? 0 : estimate.jevCalls * 0.2);
  const duration = secs < 5 ? 'menos de 5 s' : secs < 90 ? `≈${Math.max(10, Math.round(secs / 10) * 10)} s` : `≈${Math.round(secs / 60)} min`;
  const parts = ['validación por texto', useJev && 'Jev', openaiMode !== 'off' && 'OpenAI'].filter(Boolean);
  const methodsLabel = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} y ${parts[parts.length - 1]}` : parts[0];

  return (
    <main className="page">
      <section className="stack" style={{ gap: 12, maxWidth: 860 }}>
        <span className="crumbs">Detección de duplicados · Configuración</span>
        <h1 className="title-hero">Configuración de la evaluación</h1>
        <p className="lead">
          Define el conjunto de CVs y los métodos a comparar. El objetivo es identificar candidatos ya registrados <strong>antes</strong> de incurrir en el
          costo de extracción.
        </p>
      </section>

      <ol className="flow" aria-label="Flujo evaluado">
        <li><span className="flow__n">1</span>Recepción del CV en la carga del Backoffice.</li>
        <li><span className="flow__n">2</span><span>Validación contra la base: coincidencia de nombre completo <strong>y</strong> correo (regla SED-1565).</span></li>
        <li><span className="flow__n flow__n--accent">3</span>Si el candidato existe, se omite la extracción con OpenAI y se evita su costo.</li>
      </ol>

      <div className="bar-strip">
        <span className="soft">
          {plan && !plan.example ? `Última evaluación: ${plan.cases.length} CVs · ${plan.attempts} ${plan.attempts === 1 ? 'ejecución' : 'ejecuciones'}. ` : ''}
          Evaluación de referencia disponible: ejecución real de los {EXAMPLE_ENTRY.cases.length} CVs, consultable sin credenciales.
          {allHistory.length > 1 && ` ${allHistory.length - 1} ${allHistory.length === 2 ? 'evaluación propia guardada' : 'evaluaciones propias guardadas'} en este navegador (máximo ${HISTORY_MAX}).`}
        </span>
        <span className="actions">
          {plan && !plan.example && <button type="button" className="btn" onClick={() => setView('results')}>Ver la última</button>}
          <button type="button" className="btn btn--primary" onClick={() => openEntry(EXAMPLE_ENTRY)}>Ver evaluación de referencia</button>
          <button type="button" className="btn" onClick={() => setView('history')}>Historial</button>
        </span>
      </div>

      <section className="panel" aria-labelledby="cases-title">
        <div className="panel__head">
          <div className="stack" style={{ gap: 4 }}>
            <h2 id="cases-title" className="panel__title">Conjunto de prueba</h2>
            <p className="panel__lead">{DEDUP_CASES.length} CVs ficticios con variaciones controladas. Cada uno tiene un resultado esperado definido.</p>
          </div>
          <span className="row" style={{ gap: 4, fontSize: 14 }}>
            <strong style={{ fontFamily: 'var(--display)' }}>{selected.length} de {DEDUP_CASES.length}</strong>
            <button type="button" className="btn--link" style={{ padding: '0 10px' }} onClick={() => set({ selectedCaseIds: DEDUP_CASES.map((c) => c.id) })}>Seleccionar todos</button>
            <button type="button" className="btn--link" style={{ padding: '0 10px' }} onClick={() => set({ selectedCaseIds: [] })}>Limpiar</button>
          </span>
        </div>
        <div className="tiles">
          {DEDUP_CASES.map((c) => {
            const kind = KIND[caseKind(c)];
            return (
              <label key={c.id} className="tile" title={c.trap}>
                <input type="checkbox" checked={settings.selectedCaseIds.includes(c.id)} onChange={(e) => toggleCase(c.id, e.target.checked)} />
                <span style={{ flex: '1 1 auto', fontSize: 15, fontWeight: 600 }}>{c.title}</span>
                <span className={`tag ${kind.cls}`}>{kind.label}</span>
              </label>
            );
          })}
        </div>
        <p className="panel__lead" style={{ fontSize: 14 }}>
          <strong style={{ color: 'var(--warn)' }}>Revisión manual:</strong> corresponde a la misma persona, pero no cumple la regla de nombre y correo
          coincidentes. La regla lo clasifica como nuevo; se recomienda la validación de un reclutador.
        </p>
      </section>

      <section className="panel" aria-labelledby="methods-title">
        <h2 id="methods-title" className="panel__title">Métodos a comparar</h2>
        <div className="methods">
          <div className="method">
            <span className="method__head"><span className="method__name">Validación por texto</span><span className="tag tag--dup">Incluido siempre</span></span>
            <span style={{ fontSize: 14, color: 'var(--soft)' }}>Validación determinista de nombre y correo en el texto del CV.</span>
            <strong style={{ fontSize: 14 }}>Sin costo · respuesta inmediata</strong>
          </div>
          <label className="method method--jev" style={{ cursor: configured.jev ? 'pointer' : 'default' }}>
            <span className="method__head">
              <span className="method__name">Jev</span>
              {configured.jev && <input type="checkbox" aria-label="Incluir a Jev" checked={settings.useJev} onChange={(e) => set({ useJev: e.target.checked })} style={{ width: 20, height: 20, margin: 0, accentColor: 'var(--jev)' }} />}
            </span>
            <span style={{ fontSize: 14, color: 'var(--soft)' }}>
              {configured.jev ? `Se consulta únicamente cuando el correo del CV existe en la base · ${jevModel} · preguntas v${JEV_QUESTION_VERSION}.` : 'Sin credencial de Jev. Regístrala en .env.local.'}
            </span>
            {configured.jev && <strong style={{ fontSize: 14 }}>Costo estimado ~{money(estimate.jevCost)} · menos de 1 s</strong>}
          </label>
          <fieldset className="method method--openai">
            <legend className="method__name" style={{ float: 'left', width: '100%', padding: 0, marginBottom: 4 }}>
              OpenAI <span style={{ fontFamily: 'var(--font)', fontWeight: 400, fontSize: 14, color: 'var(--soft)' }}>· en producción · {EXTRACTION_MODEL}</span>
            </legend>
            {[
              ['query', 'Ejecutar consulta', configured.openai ? `~${money(estimate.openaiCalls ? estimate.openaiCost : estimateExtraction(DEDUP_CASES[0].text).cost * selected.length)} · ≈5 s por CV` : 'sin credencial', !configured.openai],
              ['reuse', 'Reutilizar resultado guardado', savedCount ? `sin costo · ${savedCount} de ${selected.length} CVs` : 'sin resultados guardados', !savedCount],
              ['off', 'Excluir', '', false],
            ].map(([id, label, hint, disabled]) => (
              <label key={id} className="radio-line" style={{ opacity: disabled ? 0.55 : 1, cursor: disabled ? 'not-allowed' : 'pointer' }}>
                <input type="radio" name="openai-mode" disabled={disabled} checked={openaiMode === id} onChange={() => set({ openaiMode: id })} style={{ accentColor: 'var(--accent)' }} />
                <span>{label} {hint && <span className="muted">{hint}</span>}</span>
              </label>
            ))}
          </fieldset>
        </div>
      </section>

      <details className="accordion">
        <summary><span>Ajustes avanzados <span className="accordion__hint">· valores recomendados preconfigurados</span></span></summary>
        <div className="accordion__body adv-grid">
          <div className="stack" style={{ gap: 6 }}>
            <strong style={{ fontSize: 14 }}>Validación por texto: criterio de coincidencia del nombre</strong>
            <label className="radio-line"><input type="radio" name="name-mode" checked={settings.nameMode === 'phrase'} onChange={() => set({ nameMode: 'phrase' })} style={{ accentColor: 'var(--navy)' }} />Frase exacta, en orden (recomendado)</label>
            <label className="radio-line"><input type="radio" name="name-mode" checked={settings.nameMode === 'words'} onChange={() => set({ nameMode: 'words' })} style={{ accentColor: 'var(--navy)' }} />Todas las palabras, en cualquier orden</label>
            <span className="field__hint">Sin distinguir mayúsculas, acentos ni signos.</span>
          </div>
          {configured.jev && (
            <div className="stack" style={{ gap: 8 }}>
              <label htmlFor="thr" style={{ fontSize: 14 }}>Umbral de confianza para <strong>clasificar como duplicado</strong>: <strong>{Math.round(settings.jev.threshold * 100)}%</strong></label>
              <input id="thr" type="range" min="0.05" max="0.95" step="0.05" value={settings.jev.threshold} onChange={(e) => setJev({ threshold: Number(e.target.value) })} style={{ accentColor: 'var(--jev)' }} />
              <label htmlFor="rev" style={{ fontSize: 14 }}>Umbral para <strong>sugerir revisión manual</strong>: <strong>{Math.round(settings.jev.reviewThreshold * 100)}%</strong></label>
              <input id="rev" type="range" min="0.05" max="0.95" step="0.05" value={settings.jev.reviewThreshold} onChange={(e) => setJev({ reviewThreshold: Number(e.target.value) })} style={{ accentColor: 'var(--jev)' }} />
            </div>
          )}
          {configured.jev && (
            <div className="stack" style={{ gap: 10 }}>
              <label className="row" style={{ gap: 10, alignItems: 'flex-start', fontSize: 14 }}>
                <input type="checkbox" checked={settings.jev.splitPipes} onChange={(e) => setJev({ splitPipes: e.target.checked })} style={{ marginTop: 4, accentColor: 'var(--jev)' }} />
                <span>Aplicar a Jev la lectura corregida de correos junto a "|" <span className="muted">(la validación por texto conserva el comportamiento actual)</span></span>
              </label>
              <label className="row" style={{ gap: 10, alignItems: 'flex-start', fontSize: 14 }}>
                <input type="checkbox" checked={settings.jev.includeNameSearch} onChange={(e) => setJev({ includeNameSearch: e.target.checked })} style={{ marginTop: 4, accentColor: 'var(--jev)' }} />
                <span>Consultar a Jev también los registros con nombre coincidente aunque el correo difiera <span className="muted">(funcionalidad no disponible hoy en producción)</span></span>
              </label>
            </div>
          )}
          <div className="row-between" style={{ gap: 12 }}>
            <span style={{ fontSize: 14 }}>
              <strong id="att-label">Ejecuciones por CV</strong><br />
              <span className="muted">Permite medir la consistencia de las respuestas. La validación por texto es determinista y se ejecuta una vez.</span>
            </span>
            <div className="stepper" role="group" aria-labelledby="att-label" style={{ flex: 'none', minWidth: 150 }}>
              <button type="button" aria-label="Menos ejecuciones" disabled={settings.attempts <= 1} onClick={() => set({ attempts: settings.attempts - 1 })}>−</button>
              <output aria-live="polite">{settings.attempts}</output>
              <button type="button" aria-label="Más ejecuciones" disabled={settings.attempts >= 5} onClick={() => set({ attempts: settings.attempts + 1 })}>+</button>
            </div>
          </div>
        </div>
      </details>

      <div className="cta-bar">
        <span className="stack" style={{ gap: 2 }}>
          <span className="cta-bar__title">{selected.length} {selected.length === 1 ? 'CV' : 'CVs'} · {methodsLabel}</span>
          <span className="cta-bar__note">
            {estimate.jevCalls + estimate.openaiCalls} consultas · costo estimado ~{money(totalCost)} · duración estimada {duration}
          </span>
        </span>
        <button type="button" className="btn--cta" disabled={!canRun} onClick={start}>
          Ejecutar evaluación
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
        </button>
      </div>

      <details className="accordion">
        <summary><span>Candidatos registrados en la base de prueba <span className="accordion__hint">· {DEDUP_BASE.length} registros ficticios</span></span></summary>
        <div className="accordion__body table-wrap">
          <table className="tbl">
            <thead><tr><th>ID</th><th>Nombre</th><th>Correo</th></tr></thead>
            <tbody>
              {DEDUP_BASE.map((r) => (
                <tr key={r.talentId}><td className="mono">{r.talentId}</td><td>{fullName(r)}</td><td className="mono" style={{ fontSize: 13 }}>{r.email}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </main>
  );
}

function Running({ plan, runs, current, elapsedMs, onStop }) {
  const providers = [plan.jev && 'jev', plan.openai?.mode === 'query' && 'openai'].filter(Boolean);
  const names = { jev: 'Jev', openai: `OpenAI · ${EXTRACTION_MODEL}` };
  const totals = {
    jev: plan.cases.filter((c) => jevPool({ text: c.text, base: plan.base, includeNameSearch: plan.jev?.includeNameSearch, splitPipes: plan.jev?.splitPipes }).length).length * plan.attempts,
    openai: plan.cases.length * plan.attempts,
  };
  const done = (id) => runs.filter((r) => r.provider === id && !r.reused && (r.ok === false || r.called !== false)).length;
  return (
    <main className="page" aria-live="polite">
      <section className="stack" style={{ gap: 12 }}>
        <span className="crumbs">Detección de duplicados · En ejecución · {formatElapsed(elapsedMs)}</span>
        <h1 className="title-hero">{providers.reduce((n, id) => n + done(id), 0)} de {plan.calls} consultas completadas</h1>
        <p className="lead">La validación por texto resolvió los {plan.cases.length} CVs de forma inmediata. Los modelos se ejecutan en paralelo, una consulta a la vez cada uno.</p>
        <div className="actions"><button type="button" className="btn btn--danger" onClick={onStop}>Detener evaluación</button></div>
      </section>
      <div className="score-grid">
        {providers.map((id) => {
          const caseNow = plan.cases.find((c) => c.id === current[id]);
          const pct = totals[id] ? Math.round((100 * done(id)) / totals[id]) : 100;
          return (
            <div key={id} className={`score-card score-card--${id}`}>
              <span style={{ fontWeight: 600, color: id === 'jev' ? 'var(--jev-text)' : 'var(--oa-label)' }}>{names[id]}</span>
              <span className="big-number" style={{ fontSize: 40 }}>{done(id)}/{totals[id]}</span>
              <div className="kpi__track"><div className="kpi__fill" style={{ width: `${pct}%`, background: id === 'jev' ? 'var(--jev)' : 'var(--accent)' }} /></div>
              <span className="muted" style={{ fontSize: 14 }}>{caseNow ? `En proceso: ${caseNow.title}` : done(id) >= totals[id] ? 'Finalizado' : 'En espera'}</span>
            </div>
          );
        })}
        {plan.openai?.mode === 'reuse' && (
          <div className="score-card score-card--openai">
            <span style={{ fontWeight: 600, color: 'var(--oa-label)' }}>OpenAI · resultado guardado</span>
            <span className="muted" style={{ fontSize: 14 }}>Se reutilizan las extracciones guardadas; no se consulta al proveedor.</span>
          </div>
        )}
      </div>
    </main>
  );
}
