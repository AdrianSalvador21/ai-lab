import { useEffect, useRef, useState } from 'react';

// Edit the demo vacancies/candidates as JSON. Changes live only in memory until "Restaurar demo".
export default function DataEditor({ open, data, onApply, onClose }) {
  const dialogRef = useRef(null);
  const [text, setText] = useState('');
  const [error, setError] = useState(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      setText(JSON.stringify(data, null, 2));
      setError(null);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, data]);

  const apply = () => {
    try {
      const parsed = JSON.parse(text);
      const problem = validate(parsed);
      if (problem) return setError(problem);
      onApply(parsed);
    } catch (e) {
      setError(`JSON inválido: ${e.message}`);
    }
  };

  return (
    <dialog ref={dialogRef} className="modal" style={{ width: 'min(960px, calc(100vw - 32px))' }} aria-labelledby="data-editor-title" onClose={onClose}>
      <div className="modal__head">
        <h2 id="data-editor-title" className="title-l">Editar vacantes y candidatos</h2>
        <button type="button" className="icon-btn" aria-label="Cerrar" onClick={onClose}>×</button>
      </div>
      <div className="modal__body" style={{ gap: 16 }}>
        <p className="muted" style={{ margin: 0 }}>
          Usa solo datos ficticios: todo lo que esté aquí se envía a OpenAI y a TypeSafe. Los cambios no se guardan al recargar.
        </p>
        <label className="sr-only" htmlFor="data-editor-json">JSON de vacantes y candidatos</label>
        <textarea
          id="data-editor-json"
          className="textarea"
          spellCheck={false}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
        />
        {error && <p role="alert" style={{ margin: 0, color: 'var(--bad-text)' }}>{error}</p>}
      </div>
      <div className="modal__foot">
        <button type="button" className="btn btn--ghost" onClick={onClose}>Cancelar</button>
        <button type="button" className="btn btn--primary" onClick={apply}>Aplicar</button>
      </div>
    </dialog>
  );
}

function validate(value) {
  if (!value || !Array.isArray(value.vacancies) || !Array.isArray(value.candidates)) {
    return 'Debe ser un objeto con los arreglos "vacancies" y "candidates".';
  }
  if (value.vacancies.length === 0 || value.candidates.length === 0) return 'Se necesita al menos una vacante y un candidato.';
  const ids = new Set();
  for (const v of value.vacancies) {
    if (!v.id || !v.title || !Array.isArray(v.skills)) return 'Cada vacante necesita id, title y skills (arreglo).';
    if (ids.has(v.id)) return `id repetido: ${v.id}`;
    ids.add(v.id);
  }
  for (const c of value.candidates) {
    if (!c.id) return 'Cada candidato necesita id.';
    if (ids.has(c.id)) return `id repetido: ${c.id}`;
    ids.add(c.id);
  }
  return null;
}
