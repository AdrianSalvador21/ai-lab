const TABS = [
  { id: 'home', label: 'Inicio' },
  { id: 'compare', label: 'Evaluación de candidatos' },
  { id: 'dedup', label: 'Detección de duplicados' },
  { id: 'how', label: 'Metodología' },
];

export default function Header({ tab, onTab, providers, onOpenSettings, onOpenHistory }) {
  const missing = [!providers.jev && 'Jev', !providers.openai && 'OpenAI'].filter(Boolean);
  return (
    <header className="header">
      <div className="header__inner">
        <div className="header__left">
          <button type="button" className="header__brand" onClick={() => onTab('home')} style={{ border: 0, background: 'none', color: 'inherit', cursor: 'pointer', padding: 0, minHeight: 44 }}>
            <img className="header__logo" src="/stratis-logo.svg" alt="Stratis" />
            <span className="header__sep" aria-hidden="true" />
            <span className="header__name">Laboratorio de Evaluación de IA</span>
          </button>
          <nav className="tabs" role="tablist" aria-label="Secciones">
            {TABS.map((t) => (
              <button key={t.id} type="button" role="tab" className="tab" aria-selected={tab === t.id} onClick={() => onTab(t.id)}>
                {t.label}
              </button>
            ))}
          </nav>
        </div>
        <div className="header__right">
          {missing.length > 0 && (
            <button
              type="button"
              className="header-warn"
              onClick={onOpenSettings}
              title={`Credencial pendiente: ${missing.join(' y ')}. Regístrala en Ajustes.`}
              aria-label={`Credencial pendiente: ${missing.join(' y ')}. Abrir Ajustes.`}
            >
              Credenciales
            </button>
          )}
          <button type="button" className="header-link" onClick={onOpenHistory}>Historial</button>
          <button type="button" className="header-icon" aria-label="Ajustes" onClick={onOpenSettings}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
              <circle cx="16" cy="7" r="2" />
              <circle cx="10" cy="17" r="2" />
            </svg>
          </button>
        </div>
      </div>
    </header>
  );
}
