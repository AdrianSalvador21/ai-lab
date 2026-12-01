import { useEffect, useRef, useState } from 'react';
import { getUserKey, setUserKey, isRemembered, maskKey } from '../lib/keys.js';
import { openaiListPrice, OPENAI_PRICES_CHECKED } from '../lib/models.js';
import { EXPERIENCE_MODES, DEFAULT_EXPERIENCE_MODE } from '../lib/jev.js';

const PRICE_FIELDS = [
  ['openaiIn', 'OpenAI · entrada'],
  ['openaiOut', 'OpenAI · salida'],
  ['jevIn', 'Jev · entrada'],
  ['jevOut', 'Jev · salida'],
];

// Advanced settings, kept out of the main screen so business users only see what matters.
export default function SettingsDialog({ open, settings, onSettings, running, onEditData, onReset, onClose, serverKeys = {} }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const set = (group, patch) => onSettings({ [group]: { ...settings[group], ...patch } });
  const list = openaiListPrice(settings.openai.model);
  const listFor = { openaiIn: list?.in, openaiOut: list?.out };

  return (
    <dialog ref={ref} className="modal" aria-labelledby="settings-title" onClose={onClose}>
      <div className="modal__head">
        <h2 id="settings-title" className="title-l">Ajustes</h2>
        <button type="button" className="icon-btn" aria-label="Cerrar" onClick={() => ref.current.close()}>×</button>
      </div>

      <div className="modal__body">
        <ProviderKeys serverKeys={serverKeys} disabled={running} />

        <fieldset disabled={running} style={{ border: 0, padding: 0, margin: 0, gap: 16 }} className="stack">
          <legend className="eyebrow" style={{ marginBottom: 12 }}>OpenAI · parámetros del motor (evaluación de candidatos)</legend>
          <div className="grid-2">
            <div className="field">
              <label className="field__label" htmlFor="temp">Temperatura</label>
              <input id="temp" className="input" type="number" step="0.1" min="0" max="2" value={settings.openai.temperature} onChange={(e) => set('openai', { temperature: e.target.value })} />
              <span className="field__hint">El motor usa 0.1 si Variables no define OPENAI_TEMPERATURE</span>
            </div>
            <div className="field">
              <label className="field__label" htmlFor="maxtok">Máximo de tokens de respuesta</label>
              <input id="maxtok" className="input" type="number" step="100" min="100" value={settings.openai.maxTokens} onChange={(e) => set('openai', { maxTokens: e.target.value })} />
              <span className="field__hint">El motor usa 500 si Variables no define OPENAI_MAX_TOKENS</span>
            </div>
          </div>
        </fieldset>

        <fieldset disabled={running} style={{ border: 0, padding: 0, margin: 0, gap: 16 }} className="stack">
          <legend className="eyebrow" style={{ marginBottom: 12 }}>Jev</legend>
          <div className="field">
            <label className="field__label" htmlFor="jevmodel">Modelo</label>
            <input id="jevmodel" className="input" value={settings.jev.model} onChange={(e) => set('jev', { model: e.target.value })} />
            <span className="field__hint">TypeSafe aún no publica un listado de modelos; el indicado en su documentación es jev-latest.</span>
          </div>
          <div className="field">
            <span className="field__label" id="exp-mode-label">Criterio de experiencia</span>
            <div className="segmented" role="group" aria-labelledby="exp-mode-label" style={{ alignSelf: 'flex-start' }}>
              {Object.entries(EXPERIENCE_MODES).map(([id, mode]) => (
                <button key={id} type="button" aria-pressed={(settings.jev.experienceMode ?? DEFAULT_EXPERIENCE_MODE) === id} onClick={() => set('jev', { experienceMode: id })}>
                  {mode.label}
                </button>
              ))}
            </div>
            <span className="field__hint">{EXPERIENCE_MODES[settings.jev.experienceMode ?? DEFAULT_EXPERIENCE_MODE].hint} El motor no lo define; aplica solo a la pregunta de Jev.</span>
          </div>
        </fieldset>

        <fieldset style={{ border: 0, padding: 0, margin: 0, gap: 16 }} className="stack">
          <legend className="eyebrow" style={{ marginBottom: 12 }}>Precios · USD por millón de tokens</legend>
          <div className="grid-2">
            {PRICE_FIELDS.map(([key, label]) => (
              <div key={key} className="field">
                <label className="field__label" htmlFor={`price-${key}`}>{label}</label>
                <input
                  id={`price-${key}`}
                  className="input"
                  type="number"
                  min="0"
                  step="0.001"
                  placeholder={listFor[key] != null ? `${listFor[key]} (lista)` : 'Sin precio'}
                  value={settings.pricingPerMTok[key] ?? ''}
                  onChange={(e) => set('pricingPerMTok', { [key]: e.target.value === '' ? null : e.target.value })}
                />
              </div>
            ))}
          </div>
          <span className="field__hint" style={{ marginTop: 8 }}>
            {list
              ? `Si el campo de OpenAI queda vacío se usa el precio de lista de ${settings.openai.model}: ${list.in} entrada / ${list.out} salida (developers.openai.com, revisado ${OPENAI_PRICES_CHECKED}). `
              : `No hay precio de lista para ${settings.openai.model}; regístralo para calcular su costo. `}
            El precio de Jev proviene de su documentación.
          </span>
        </fieldset>

        <div className="stack" style={{ gap: 12 }}>
          <span className="eyebrow">Datos de prueba</span>
          <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
            <button type="button" className="btn" onClick={onEditData} disabled={running}>Editar vacantes y candidatos</button>
            <button type="button" className="btn btn--ghost" onClick={onReset} disabled={running}>Restaurar datos originales</button>
          </div>
          <span className="field__hint">Utiliza exclusivamente datos ficticios: la información se envía a OpenAI y a TypeSafe.</span>
        </div>
      </div>

      <div className="modal__foot">
        <button type="button" className="btn btn--primary" onClick={() => ref.current.close()}>Cerrar</button>
      </div>
    </dialog>
  );
}

const KEY_PROVIDERS = [
  { id: 'openai', name: 'OpenAI', hint: 'Formato sk-…; se obtiene en platform.openai.com › API keys.' },
  { id: 'jev', name: 'Jev (TypeSafe)', hint: 'Se obtiene en la consola de TypeSafe.' },
];

// Each viewer can use their own credentials (needed on a deployment without server keys, such as Vercel).
function ProviderKeys({ serverKeys, disabled }) {
  const [drafts, setDrafts] = useState({ openai: '', jev: '' });
  const [remember, setRemember] = useState({ openai: isRemembered('openai'), jev: isRemembered('jev') });
  const [notes, setNotes] = useState({});
  const [, refresh] = useState(0);

  const save = (id) => {
    const ok = setUserKey(id, drafts[id], remember[id]);
    setDrafts((d) => ({ ...d, [id]: '' }));
    setNotes((n) => ({ ...n, [id]: ok ? 'Credencial guardada en este navegador.' : 'No fue posible guardarla: el almacenamiento del navegador está bloqueado.' }));
    refresh((x) => x + 1);
  };
  const remove = (id) => {
    setUserKey(id, '');
    setNotes((n) => ({ ...n, [id]: 'Credencial eliminada de este navegador.' }));
    refresh((x) => x + 1);
  };

  return (
    <fieldset disabled={disabled} className="stack" style={{ gap: 14, border: 0, padding: 0, margin: 0 }}>
      <legend className="eyebrow" style={{ marginBottom: 4 }}>Conexión con los proveedores</legend>
      <span className="field__hint" style={{ fontSize: 13 }}>
        Puedes usar tu propia credencial. Se guarda solo en este navegador (durante la sesión, o de forma permanente si eliges recordarla) y se envía
        únicamente al proxy de este laboratorio, que la reenvía al proveedor en cada consulta sin almacenarla. Tiene prioridad sobre la del servidor.
      </span>
      {KEY_PROVIDERS.map(({ id, name, hint }) => {
        const own = getUserKey(id);
        const status = own
          ? { color: 'var(--ok)', text: `Credencial propia activa (${maskKey(own)})${isRemembered(id) ? ' · recordada en este navegador' : ' · solo esta sesión'}` }
          : serverKeys[id]
            ? { color: 'var(--ok)', text: 'Credencial del servidor configurada (.env.local)' }
            : { color: 'var(--bad)', text: 'Sin credencial' };
        return (
          <div key={id} className="stack" style={{ gap: 8, padding: 16, border: '1px solid var(--line-2)', borderRadius: 10 }}>
            <span className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
              <span className="dot" aria-hidden="true" style={{ width: 10, height: 10, background: status.color }} />
              <strong>{name}</strong>
              <span className="muted" style={{ fontSize: 14 }}>{status.text}</span>
            </span>
            <form
              className="row"
              style={{ gap: 8, flexWrap: 'wrap' }}
              onSubmit={(e) => {
                e.preventDefault();
                if (drafts[id].trim()) save(id);
              }}
            >
              <label className="sr-only" htmlFor={`key-${id}`}>Credencial de {name}</label>
              <input
                id={`key-${id}`}
                className="input"
                type="password"
                autoComplete="off"
                spellCheck="false"
                placeholder={own ? 'Reemplazar credencial propia' : 'Capturar credencial propia'}
                value={drafts[id]}
                onChange={(e) => setDrafts((d) => ({ ...d, [id]: e.target.value }))}
                style={{ flex: '1 1 260px', height: 44 }}
              />
              <button type="submit" className="btn btn--primary" disabled={!drafts[id].trim()}>Guardar</button>
              {own && <button type="button" className="btn" onClick={() => remove(id)}>Eliminar</button>}
            </form>
            <label className="row" style={{ gap: 8, fontSize: 14 }}>
              <input type="checkbox" checked={remember[id]} onChange={(e) => setRemember((r) => ({ ...r, [id]: e.target.checked }))} />
              Recordar en este navegador
            </label>
            <span className="field__hint">{notes[id] ?? hint}</span>
          </div>
        );
      })}
    </fieldset>
  );
}
