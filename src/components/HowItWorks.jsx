import { useState } from 'react';
import { buildOpenAIRequest } from '../lib/openai.js';
import { buildJevRequest } from '../lib/jev.js';
import { fullName } from '../lib/format.js';

const STEPS = [
  { n: '01', color: 'var(--cta)', title: 'Misma información', body: 'Ambos modelos reciben los requisitos de la vacante y el CV del candidato con el mismo formato que utiliza el motor actual. Todos los candidatos son ficticios.' },
  { n: '02', color: 'var(--jev)', title: 'Ejecuciones repetidas', body: 'Cada candidato se evalúa varias veces con cada modelo. Un modelo confiable debe mantener una calificación estable entre ejecuciones.' },
  { n: '03', color: 'var(--accent)', title: 'Comparación', body: 'Se mide el tiempo de respuesta, la variación de la calificación entre ejecuciones, la coincidencia entre modelos y el costo.' },
];

const TERMS = [
  { term: 'Consistencia', def: 'Porcentaje de ejecuciones en que el modelo mantiene la misma categoría (Excelente, Bueno, Promedio…).' },
  { term: 'Variación del puntaje', def: 'Desviación del puntaje (0 a 100) entre ejecuciones. Un valor cercano a 0 indica mayor estabilidad.' },
  { term: 'Coinciden / Difieren', def: 'Indica si Jev y OpenAI asignan al candidato la misma categoría.' },
  { term: 'Pesos', def: 'Skills obligatorias 40%, experiencia 25%, inglés 20%, educación 10%, deseables 5%. Están definidos en el prompt base del motor, pero OpenAI no los recibe al calificar.' },
  { term: 'Backoffice', def: 'Nivel de afinidad visible para el equipo: Máximo 100, Alto 80–99, Medio 70–79, Bajo menor a 70. Utiliza el puntaje redondeado.' },
  { term: 'Descartada (< 5)', def: 'Si OpenAI devuelve un puntaje menor a 5, el motor la registra como evaluación fallida. El laboratorio aplica la misma regla.' },
];

export default function HowItWorks({ data, settings, configured }) {
  const [vacancyId, setVacancyId] = useState(settings.vacancyId);
  const [candidateId, setCandidateId] = useState(settings.selectedCandidateIds[0] ?? data.candidates[0]?.id);
  const [provider, setProvider] = useState('openai');
  const vacancy = data.vacancies.find((v) => v.id === vacancyId) ?? data.vacancies[0];
  const candidate = data.candidates.find((c) => c.id === candidateId) ?? data.candidates[0];

  const openaiBody = vacancy && candidate ? buildOpenAIRequest(vacancy, candidate, settings.openai) : null;
  const jevBody = vacancy && candidate ? buildJevRequest(vacancy, candidate, settings.jev) : null;

  return (
    <main className="page">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxWidth: 900 }}>
        <span className="eyebrow-line">Metodología · evaluación de candidatos</span>
        <h1 className="title-xl">Comparación equivalente entre modelos</h1>
      </div>

      <div className="steps">
        {STEPS.map((s) => (
          <section key={s.n} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <span className="step__n" style={{ color: s.color }}>{s.n}</span>
            <h2 className="title-l">{s.title}</h2>
            <p style={{ margin: 0, fontSize: 18, color: 'var(--soft)' }}>{s.body}</p>
          </section>
        ))}
      </div>

      <section className="card glossary" style={{ background: 'var(--panel)' }}>
        {TERMS.map((t) => (
          <div key={t.term} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 19, fontWeight: 800 }}>{t.term}</span>
            <span style={{ fontSize: 16, color: 'var(--soft)' }}>{t.def}</span>
          </div>
        ))}
      </section>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, alignItems: 'flex-start' }}>
        <section className="card" aria-label="Información que recibe cada modelo" style={{ flex: '3 1 560px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <h2 className="title-l">Información que recibe cada modelo</h2>
          <div className="grid-2">
            <div className="field">
              <label className="field__label" htmlFor="how-vacancy">Vacante</label>
              <select id="how-vacancy" className="select" value={vacancy?.id} onChange={(e) => setVacancyId(e.target.value)}>
                {data.vacancies.map((v) => <option key={v.id} value={v.id}>{v.title}</option>)}
              </select>
            </div>
            <div className="field">
              <label className="field__label" htmlFor="how-candidate">Candidato</label>
              <select id="how-candidate" className="select" value={candidate?.id} onChange={(e) => setCandidateId(e.target.value)}>
                {data.candidates.map((c) => <option key={c.id} value={c.id}>{fullName(c)}</option>)}
              </select>
            </div>
          </div>
          <div className="segmented" role="group" aria-label="Proveedor" style={{ alignSelf: 'flex-start' }}>
            <button type="button" aria-pressed={provider === 'openai'} onClick={() => setProvider('openai')}>OpenAI · igual que el motor actual</button>
            <button type="button" aria-pressed={provider === 'jev'} onClick={() => setProvider('jev')}>Jev · información y 6 preguntas</button>
          </div>
          {provider === 'openai' && openaiBody && (
            <>
              <span className="muted" style={{ fontSize: 15 }}>
                POST /chat/completions · model {openaiBody.model} · temperature {openaiBody.temperature} · max_tokens {openaiBody.max_tokens}
              </span>
              <span className="muted" style={{ fontSize: 14, fontWeight: 600 }}>system</span>
              <pre className="code" style={{ maxHeight: 120 }}>{openaiBody.messages[0].content}</pre>
              <span className="muted" style={{ fontSize: 14, fontWeight: 600 }}>user</span>
              <pre className="code">{openaiBody.messages[1].content}</pre>
              <p className="muted" style={{ margin: 0, fontSize: 16 }}>
                Las llaves dobles se envían sin modificar, igual que en producción. Las reglas de pesos y categorías del prompt base no se incluyen en
                esta llamada: OpenAI califica sin ellas. Por ello, en resultados se puede comparar con su puntaje recalculado con los pesos (comparación equivalente con Jev) o con el puntaje que registra el motor.
              </p>
            </>
          )}
          {provider === 'jev' && jevBody && (
            <>
              <span className="muted" style={{ fontSize: 15 }}>POST /systemone · model {jevBody.model}</span>
              <pre className="code">{JSON.stringify(jevBody, null, 2)}</pre>
              <p className="muted" style={{ margin: 0, fontSize: 16 }}>
                El <span className="mono">state</span> contiene el mismo texto de criterios y CV que recibe OpenAI. Jev no genera texto: responde cada
                pregunta con un nivel y su probabilidad; el puntaje final se calcula en el laboratorio con los pesos.
              </p>
            </>
          )}
        </section>

        <div style={{ flex: '2 1 400px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 20 }}>
          <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <span className="eyebrow">Conexión con los proveedores</span>
            <ProviderLine name="OpenAI" on={configured.openai} />
            <ProviderLine name="Jev" on={configured.jev} />
            <p className="muted" style={{ margin: 0, fontSize: 15 }}>
              Las credenciales se registran en <span className="mono">tools/ai-scoring-lab/.env.local</span> (<span className="mono">OPENAI_API_KEY</span>,{' '}
              <span className="mono">TYPESAFE_API_KEY</span>). El servidor local las agrega a cada consulta y nunca llegan al navegador. Después de
              modificarlas, reinicia <span className="mono">npm run dev</span>.
            </p>
          </section>

          <section className="alert">
            <span className="eyebrow" style={{ color: 'var(--bad-text)' }}>Si un proveedor no responde</span>
            <h3 style={{ margin: 0, fontSize: 20 }}>Error de conexión o HTTP</h3>
            <p style={{ margin: 0, color: 'var(--soft)' }}>
              Un 401 indica una credencial inválida; un 429, límite de uso o saldo insuficiente. El error se muestra sobre los resultados y en el
              detalle técnico de cada candidato.
            </p>
          </section>

          <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span className="eyebrow" style={{ color: 'var(--bad-text)' }}>Ejecución fallida</span>
            <h3 style={{ margin: 0, fontSize: 20 }}>Respuesta no interpretable</h3>
            <p style={{ margin: 0, color: 'var(--soft)' }}>
              Por ejemplo, cuando OpenAI interrumpe su respuesta al alcanzar max_tokens. Esa ejecución no se considera en los promedios y se muestra
              con su error en el detalle técnico.
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}

function ProviderLine({ name, on }) {
  return (
    <span style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 18, fontWeight: 600 }}>
      <span className="dot" aria-hidden="true" style={{ width: 10, height: 10, background: on ? 'var(--ok)' : 'var(--idle)' }} />
      {name} — {on ? 'credencial configurada' : 'sin credencial'}
    </span>
  );
}
