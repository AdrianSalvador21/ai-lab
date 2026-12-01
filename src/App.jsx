import { useEffect, useMemo, useRef, useState } from 'react';
import Header from './components/Header.jsx';
import ControlPanel from './components/ControlPanel.jsx';
import ResultsView from './components/ResultsView.jsx';
import CandidateView from './components/CandidateView.jsx';
import RunningView from './components/RunningView.jsx';
import HowItWorks from './components/HowItWorks.jsx';
import DataEditor from './components/DataEditor.jsx';
import SettingsDialog from './components/SettingsDialog.jsx';
import DedupLab from './components/DedupLab.jsx';
import Home from './components/Home.jsx';
import { DEMO_VACANCIES, DEMO_CANDIDATES } from './lib/demo-data.js';
import { runComparison } from './lib/runner.js';
import { aggregate } from './lib/aggregate.js';
import { exportJson, exportCsv } from './lib/export.js';
import { fetchOpenAIModels, MOTOR_DEFAULT_MODEL, openaiListPrice } from './lib/models.js';
import { DEFAULT_EXPERIENCE_MODE } from './lib/jev.js';
import { getUserKey, onKeysChange } from './lib/keys.js';

// Booleans injected by vite.config.js `define` (whether the server has each key); never the keys themselves.
const SERVER_KEYS = { openai: __OPENAI_CONFIGURED__, jev: __JEV_CONFIGURED__ };
const EXAMPLE_FROM_URL = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('ejemplo') === 'duplicados';

// A provider is usable when the server has its key (local .env.local) or the viewer entered one in Ajustes.
function useConfigured() {
  const [version, setVersion] = useState(0);
  useEffect(() => onKeysChange(() => setVersion((n) => n + 1)), []);
  return useMemo(
    () => ({ openai: SERVER_KEYS.openai || Boolean(getUserKey('openai')), jev: SERVER_KEYS.jev || Boolean(getUserKey('jev')), version }),
    [version],
  );
}

const DEFAULT_DATA = { vacancies: DEMO_VACANCIES, candidates: DEMO_CANDIDATES };
const DEFAULT_SETTINGS = {
  vacancyId: DEMO_VACANCIES[0].id,
  selectedCandidateIds: DEMO_CANDIDATES.map((c) => c.id),
  compareJev: true,
  openai: { model: MOTOR_DEFAULT_MODEL, temperature: 0.1, maxTokens: 500 }, // motor defaults when Variables has no OPENAI_* values
  jev: { model: 'jev-latest', experienceMode: DEFAULT_EXPERIENCE_MODE },
  runsPerCandidate: 5,
  // openaiIn/openaiOut null = OpenAI list price for the chosen model (models.js); a number overrides it.
  pricingPerMTok: { openaiIn: null, openaiOut: null, jevIn: 0.042, jevOut: 0 },
};

export default function App() {
  const CONFIGURED = useConfigured();
  // A shared link ?ejemplo=duplicados opens the bundled reference evaluation directly.
  const [tab, setTab] = useState(() => (EXAMPLE_FROM_URL ? 'dedup' : 'home'));
  const [historyRequest, setHistoryRequest] = useState(0);
  const [exampleRequest, setExampleRequest] = useState(EXAMPLE_FROM_URL ? 1 : 0);
  const [data, setData] = useState(DEFAULT_DATA);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [models, setModels] = useState({ status: CONFIGURED.openai ? 'loading' : 'off', list: [] });
  const [plan, setPlan] = useState(null);
  const [runs, setRuns] = useState([]);
  const [current, setCurrent] = useState({});
  const [running, setRunning] = useState(false);
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(0);
  const [view, setView] = useState('setup'); // setup | results | candidate
  const [basis, setBasis] = useState('weighted'); // how OpenAI's score is compared: 'weighted' | 'motor'
  const [openCandidateId, setOpenCandidateId] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const abortRef = useRef(null);

  // Real model list from the account behind OPENAI_API_KEY (filtered to motor-compatible models).
  useEffect(() => {
    if (!CONFIGURED.openai) {
      setModels({ status: 'off', list: [] });
      return undefined;
    }
    setModels((m) => ({ ...m, status: 'loading' }));
    const controller = new AbortController();
    fetchOpenAIModels(controller.signal)
      .then((list) => {
        setModels({ status: 'ready', list });
        if (list.length && !list.includes(MOTOR_DEFAULT_MODEL)) {
          setSettings((s) => (list.includes(s.openai.model) ? s : { ...s, openai: { ...s.openai, model: list[0] } }));
        }
      })
      .catch((error) => {
        if (error?.name !== 'AbortError') setModels({ status: 'error', list: [] });
      });
    return () => controller.abort();
  }, [CONFIGURED.openai, CONFIGURED.version]);

  const plannedProviders = useMemo(() => {
    const ids = [];
    if (CONFIGURED.openai) ids.push('openai');
    if (CONFIGURED.jev && (settings.compareJev || !CONFIGURED.openai)) ids.push('jev');
    return ids;
  }, [settings.compareJev, CONFIGURED.openai, CONFIGURED.jev]);

  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [running]);

  useEffect(() => () => abortRef.current?.abort(), []);

  // Prices for the model the test actually used (the plan's), falling back to the selected one before a run.
  const pricedModel = plan?.providers.find((p) => p.id === 'openai')?.settings.model ?? settings.openai.model;
  const pricing = useMemo(() => {
    const list = openaiListPrice(pricedModel);
    const own = settings.pricingPerMTok;
    return { ...own, openaiIn: own.openaiIn ?? list?.in ?? null, openaiOut: own.openaiOut ?? list?.out ?? null };
  }, [pricedModel, settings.pricingPerMTok]);

  const agg = useMemo(
    () =>
      aggregate({
        runs,
        candidates: plan ? plan.candidates : [],
        providerIds: plan ? plan.providers.map((p) => p.id) : [],
        pricing,
        attempts: plan?.attempts ?? 0,
        basis,
      }),
    [runs, plan, pricing, basis],
  );

  const updateSettings = (patch) => setSettings((s) => ({ ...s, ...patch }));

  const run = () => {
    const vacancy = data.vacancies.find((v) => v.id === settings.vacancyId) ?? data.vacancies[0];
    const candidates = data.candidates.filter((c) => settings.selectedCandidateIds.includes(c.id));
    const nextPlan = {
      vacancy,
      candidates,
      attempts: settings.runsPerCandidate,
      providers: plannedProviders.map((id) => ({ id, settings: settings[id] })),
    };
    const controller = new AbortController();
    abortRef.current = controller;
    setPlan(nextPlan);
    setRuns([]);
    setCurrent({});
    setStartedAt(Date.now());
    setNow(Date.now());
    setRunning(true);
    runComparison(
      nextPlan,
      (event) => {
        if (event.type === 'start') setCurrent((c) => ({ ...c, [event.provider]: { candidateId: event.candidateId, runIndex: event.runIndex } }));
        if (event.type === 'run') setRuns((rs) => [...rs, event.run]);
      },
      controller.signal,
    ).finally(() => {
      setRunning(false);
      setCurrent({});
      setOpenCandidateId(null);
      setView('results');
      window.scrollTo(0, 0);
    });
  };

  const stop = () => abortRef.current?.abort();

  const reset = () => {
    abortRef.current?.abort();
    setData(DEFAULT_DATA);
    setSettings((s) => ({ ...DEFAULT_SETTINGS, openai: { ...DEFAULT_SETTINGS.openai, model: s.openai.model } }));
    setPlan(null);
    setRuns([]);
    setCurrent({});
    setView('setup');
  };

  const applyData = (next) => {
    setData(next);
    setSettings((s) => ({
      ...s,
      vacancyId: next.vacancies.some((v) => v.id === s.vacancyId) ? s.vacancyId : next.vacancies[0].id,
      selectedCandidateIds: next.candidates.map((c) => c.id),
    }));
    setPlan(null);
    setRuns([]);
    setView('setup');
    setEditorOpen(false);
  };

  const openItem = agg.perCandidate.find((c) => c.candidate.id === openCandidateId) ?? null;
  const showResults = tab === 'compare' && !running && plan && runs.length > 0 && view !== 'setup';

  return (
    <>
      <Header
        tab={tab}
        onTab={(next) => {
          setTab(next);
          if (window.location.search) window.history.replaceState(null, '', window.location.pathname);
          window.scrollTo(0, 0);
        }}
        providers={CONFIGURED}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenHistory={() => {
          setTab('dedup');
          setHistoryRequest((n) => n + 1);
          window.scrollTo(0, 0);
        }}
      />

      {tab === 'home' && (
        <Home
          onNavigate={(next) => { setTab(next); window.scrollTo(0, 0); }}
          onOpenExample={() => { setTab('dedup'); setExampleRequest((n) => n + 1); window.scrollTo(0, 0); }}
        />
      )}

      {tab === 'compare' && running && plan && (
        <RunningView plan={plan} runs={runs} current={current} elapsedMs={now - startedAt} agg={agg} onStop={stop} />
      )}

      {showResults && view === 'candidate' && openItem && (
        <CandidateView item={openItem} plan={plan} basis={basis} onBack={() => setView('results')} />
      )}

      {showResults && (view === 'results' || !openItem) && (
        <ResultsView
          plan={plan}
          agg={agg}
          runs={runs}
          basis={basis}
          onBasis={setBasis}
          onOpen={(id) => {
            setOpenCandidateId(id);
            setView('candidate');
          }}
          onNewTest={() => {
            setView('setup');
            window.scrollTo(0, 0);
          }}
          onExportCsv={() => exportCsv({ runs })}
          onExportJson={() => exportJson({ vacancy: plan.vacancy, settings, runs })}
        />
      )}

      {tab === 'compare' && !running && !showResults && (!CONFIGURED.openai && !CONFIGURED.jev ? (
        <NoProviders onOpenSettings={() => setSettingsOpen(true)} />
      ) : (
        <ControlPanel
          data={data}
          settings={settings}
          onSettings={updateSettings}
          providers={CONFIGURED}
          plannedProviders={plannedProviders}
          models={models}
          pricing={pricing}
          running={running}
          onRun={run}
          lastRun={plan && runs.length > 0 ? `${plan.vacancy.title} · ${plan.candidates.length} candidatos · ${plan.attempts} intentos` : null}
          onShowLast={() => setView('results')}
          onEditData={() => setEditorOpen(true)}
          onReset={reset}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      ))}

      {tab === 'how' && <HowItWorks data={data} settings={settings} configured={CONFIGURED} />}

      {/* Kept mounted so a running comparison and its results survive switching tabs. */}
      <div hidden={tab !== 'dedup'}>
        <DedupLab configured={CONFIGURED} jevModel={settings.jev.model} historyRequest={historyRequest} exampleRequest={exampleRequest} />
      </div>

      <SettingsDialog
        open={settingsOpen}
        settings={settings}
        onSettings={updateSettings}
        running={running}
        onEditData={() => {
          setSettingsOpen(false);
          setEditorOpen(true);
        }}
        onReset={reset}
        onClose={() => setSettingsOpen(false)}
        providers={CONFIGURED}
        serverKeys={SERVER_KEYS}
      />
      <DataEditor open={editorOpen} data={data} onApply={applyData} onClose={() => setEditorOpen(false)} />
    </>
  );
}

function NoProviders({ onOpenSettings }) {
  return (
    <main className="page">
      <section className="hero">
        <div className="hero__main">
          <span className="eyebrow-line">Evaluación de candidatos</span>
          <h1 className="title-hero">Conexión pendiente con los proveedores</h1>
          <p className="lead">
            Para ejecutar evaluaciones, registra tu credencial de OpenAI o de Jev en Ajustes. En una instalación local también puedes
            registrarlas en <span className="mono">.env.local</span> (<span className="mono">OPENAI_API_KEY</span>,{' '}
            <span className="mono">TYPESAFE_API_KEY</span>) y reiniciar <span className="mono">npm run dev</span>.
          </p>
          <div className="actions"><button type="button" className="btn btn--primary" onClick={onOpenSettings}>Abrir Ajustes</button></div>
        </div>
      </section>
    </main>
  );
}
