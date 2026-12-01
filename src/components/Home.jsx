// Inicio: context before configuration — what each exercise measures and which methods take part.
export default function Home({ onNavigate, onOpenExample }) {
  return (
    <main className="page" style={{ paddingTop: 56, gap: 40 }}>
      <section className="stack" style={{ gap: 14, maxWidth: 860 }}>
        <span className="eyebrow-line">Laboratorio de Evaluación de IA</span>
        <h1 className="title-hero" style={{ fontSize: 44 }}>Evaluación comparativa de modelos de IA para procesos de reclutamiento</h1>
        <p className="lead">
          Entorno controlado para medir la precisión, la consistencia, el tiempo de respuesta y el costo de cada modelo con CVs ficticios, antes de
          cualquier integración con la operación.
        </p>
      </section>

      <div className="home-grid">
        <button type="button" className="home-card" onClick={() => onNavigate('compare')}>
          <span className="home-card__icon" style={{ background: 'var(--jev-tint)', color: 'var(--jev)' }}>
            <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>
          </span>
          <span className="stack" style={{ gap: 6 }}>
            <span style={{ fontFamily: 'var(--display)', fontWeight: 600, fontSize: 26 }}>Evaluación de candidatos</span>
            <span style={{ fontSize: 18, color: 'var(--soft)' }}>Compara la calificación de afinidad entre candidato y vacante que genera cada modelo.</span>
          </span>
          <span style={{ fontSize: 15, color: 'var(--soft)' }}>
            Cada modelo evalúa al mismo grupo de candidatos en varias ejecuciones. Se mide la coincidencia entre modelos, la consistencia de sus
            resultados, el tiempo de respuesta y el costo.
          </span>
          <span className="chips">
            <span className="tag tag--jev">Jev</span>
            <span className="tag tag--oa">OpenAI · en producción</span>
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontFamily: 'var(--display)', fontWeight: 600, fontSize: 15 }}>
            Iniciar evaluación <Arrow />
          </span>
        </button>

        <button type="button" className="home-card" onClick={() => onNavigate('dedup')}>
          <span className="home-card__icon" style={{ background: 'var(--oa-tint)', color: 'var(--oa-label)' }}>
            <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2" /></svg>
          </span>
          <span className="stack" style={{ gap: 6 }}>
            <span style={{ fontFamily: 'var(--display)', fontWeight: 600, fontSize: 26 }}>Detección de duplicados</span>
            <span style={{ fontSize: 18, color: 'var(--soft)' }}>Identifica si un CV cargado corresponde a un candidato ya registrado.</span>
          </span>
          <span style={{ fontSize: 15, color: 'var(--soft)' }}>
            Se evalúan CVs con variaciones controladas (orden de apellidos, correos compartidos, referencias, entre otras) para determinar qué método
            identifica los duplicados antes de su procesamiento.
          </span>
          <span className="chips">
            <span className="tag tag--dup">Validación por texto · sin IA</span>
            <span className="tag tag--jev">Jev</span>
            <span className="tag tag--oa">OpenAI · en producción</span>
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontFamily: 'var(--display)', fontWeight: 600, fontSize: 15 }}>
            Iniciar evaluación <Arrow />
          </span>
        </button>
      </div>

      <div className="bar-strip">
        <span className="stack" style={{ gap: 2 }}>
          <strong style={{ fontFamily: 'var(--display)', fontWeight: 600 }}>Evaluación de referencia · Detección de duplicados</strong>
          <span className="soft" style={{ fontSize: 15 }}>Ejecución real de los 12 CVs de prueba con los tres métodos, consultable sin credenciales.</span>
        </span>
        <button type="button" className="btn btn--primary" onClick={onOpenExample}>Ver resultados</button>
      </div>

      <section className="stack" style={{ gap: 16 }} aria-labelledby="methods-title">
        <h2 id="methods-title" className="section__title" style={{ fontSize: 20 }}>Métodos evaluados</h2>
        <div className="methods">
          <Method color="var(--slate)" name="Validación por texto">
            Validación determinista, sin IA: localiza el nombre y el correo en el texto del CV. Sin costo y con respuesta inmediata.
          </Method>
          <Method color="var(--jev)" name="Jev">
            Modelo de clasificación que responde preguntas cerradas con un nivel de confianza. Baja latencia y costo marginal.
          </Method>
          <Method color="var(--accent)" name="OpenAI">
            Modelo actualmente en producción. Extrae el perfil completo del CV; es la opción de mayor costo y tiempo de respuesta.
          </Method>
        </div>
      </section>

      <p className="muted" style={{ margin: 0, fontSize: 14 }}>
        Se utilizan exclusivamente datos ficticios. Las credenciales de los proveedores permanecen en el servidor.
      </p>
    </main>
  );
}

function Method({ color, name, children }) {
  return (
    <div className="row" style={{ gap: 14, alignItems: 'flex-start', background: 'var(--panel)', border: '1px solid var(--line-2)', borderRadius: 12, padding: 20 }}>
      <span className="legend-swatch" aria-hidden="true" style={{ background: color }} />
      <span className="stack" style={{ gap: 4 }}>
        <strong style={{ fontFamily: 'var(--display)', fontWeight: 600 }}>{name}</strong>
        <span style={{ fontSize: 15, color: 'var(--soft)' }}>{children}</span>
      </span>
    </div>
  );
}

function Arrow() {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
  );
}
