import { useMemo, useRef, useState } from 'react';
import { perCase, summarize } from '../lib/dedup-aggregate.js';
import { deleteEntry, downloadEntry, importJson, saveEntry, withExample, isExample, HISTORY_MAX } from '../lib/dedup-history.js';
import { fmtCost } from '../lib/format.js';
import { fmtDate } from './DedupShared.jsx';

const COLORS = { java: 'var(--ok)', jev: 'var(--jev-text)', openai: 'var(--oa-label)' };

// "Resultados anteriores": every finished comparison is saved in this browser; imported JSON files join the list.
export default function DedupHistory({ history, onHistory, onOpen, onBack, onNew }) {
  const [confirmId, setConfirmId] = useState(null);
  const [note, setNote] = useState(null);
  const fileRef = useRef(null);

  const rows = useMemo(
    () =>
      withExample(history).map((entry) => {
        const cases = perCase({ cases: entry.cases, java: entry.java ?? {}, runs: entry.runs ?? [] });
        return { entry, summary: summarize({ rows: cases, runs: entry.runs ?? [], attempts: entry.settings.attempts }) };
      }),
    [history],
  );

  const importFile = async (file) => {
    setNote(null);
    try {
      const entry = importJson(JSON.parse(await file.text()));
      const result = saveEntry(entry);
      onHistory(result.list);
      setNote(result.saved ? { ok: true, text: `Evaluación importada: ${file.name}` } : { ok: false, text: 'No fue posible guardarla en el navegador (almacenamiento lleno o bloqueado).' });
    } catch (error) {
      setNote({ ok: false, text: `No fue posible importar ${file.name}: ${error.message}` });
    }
  };

  return (
    <main className="page">
      <button type="button" className="btn--link" onClick={onBack} style={{ alignSelf: 'flex-start', fontWeight: 600 }}>← Volver</button>
      <section className="hero">
        <div className="hero__main">
          <span className="crumbs">Detección de duplicados · Historial</span>
          <h1 className="title-hero">Historial de evaluaciones</h1>
          <p className="lead">
            Cada evaluación finalizada se guarda en este navegador (las últimas {HISTORY_MAX}) y solo es visible para ti. Para compartir una,
            exporta su JSON; para consultar una de otro equipo, impórtala.
          </p>
          <div className="actions">
            <button type="button" className="btn btn--primary" onClick={onNew}>Nueva evaluación</button>
            <button type="button" className="btn" onClick={() => fileRef.current?.click()}>Importar JSON</button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) importFile(file);
              }}
            />
          </div>
          {note && <span style={{ fontSize: 14, color: note.ok ? 'var(--ok)' : 'var(--bad-text)' }}>{note.text}</span>}
        </div>
      </section>

      {rows.length === 0 ? (
        <div className="empty">
          <strong>Aún no hay evaluaciones guardadas</strong>
          <span className="soft">Ejecuta una evaluación o importa un JSON exportado desde el laboratorio.</span>
        </div>
      ) : (
        <section className="card">
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Configuración</th>
                  <th style={{ color: COLORS.java }}>Validación por texto</th>
                  <th style={{ color: COLORS.jev }}>Jev</th>
                  <th style={{ color: COLORS.openai }}>OpenAI</th>
                  <th>Costo</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map(({ entry, summary }) => {
                  const s = entry.settings;
                  const cost = (summary.jev.cost ?? 0) + (s.openai?.mode === 'reuse' ? 0 : summary.openai.cost ?? 0);
                  return (
                    <tr key={entry.id}>
                      <td>
                        <div>{fmtDate(entry.savedAt)}</div>
                        {entry.stopped && <div style={{ fontSize: 12, color: 'var(--warn)' }}>Detenida antes de finalizar</div>}
                        {entry.id.startsWith('import-') && <div className="muted" style={{ fontSize: 12 }}>Importada</div>}
                        {isExample(entry) && <span className="tag tag--jev" style={{ display: 'inline-block', marginTop: 4 }}>Evaluación de referencia</span>}
                      </td>
                      <td style={{ fontSize: 13, whiteSpace: 'normal', minWidth: 220 }}>
                        <div>{entry.cases.length} CVs · {s.attempts} {s.attempts === 1 ? 'ejecución' : 'ejecuciones'} · validación por texto: {s.nameMode === 'phrase' ? 'frase exacta' : 'todas las palabras'}</div>
                        {s.jev && <div className="muted">Jev preguntas v{s.jev.questionVersion ?? 1}{s.jev.splitPipes ? ' · regex corregido' : ''} · umbral {Math.round(s.jev.threshold * 100)}%</div>}
                      </td>
                      <td className="num">{score(summary.java)}</td>
                      <td className="num">{s.jev ? score(summary.jev) : '—'}</td>
                      <td className="num">
                        {s.openai ? score(summary.openai) : '—'}
                        {s.openai?.mode === 'reuse' && <div className="muted" style={{ fontSize: 12, fontFamily: 'var(--font)' }}>reutilizada</div>}
                      </td>
                      <td className="num">{fmtCost(cost)}</td>
                      <td>
                        <span className="actions" style={{ flexWrap: 'nowrap' }}>
                          <button type="button" className="btn" onClick={() => onOpen(entry)}>Ver</button>
                          <button type="button" className="btn btn--ghost" aria-label="Exportar JSON" onClick={() => downloadEntry(entry)}>↓</button>
                          {isExample(entry) ? null : confirmId === entry.id ? (
                            <button type="button" className="btn btn--danger" onClick={() => { onHistory(deleteEntry(entry.id)); setConfirmId(null); }}>Confirmar</button>
                          ) : (
                            <button type="button" className="btn btn--ghost" onClick={() => setConfirmId(entry.id)}>Eliminar</button>
                          )}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <span className="field__hint">Clasificaciones correctas según la regla de SED-1565. El costo corresponde al consumo de cada evaluación; las extracciones reutilizadas no se consideran.</span>
        </section>
      )}
    </main>
  );
}

function score(s) {
  return s.decided ? `${s.ok}/${s.decided}` : '—';
}
