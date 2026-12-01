// Plain-language conclusions built from the measured numbers with fixed rules — no AI, no cost.
// A comparison is only stated when the difference clears its threshold, so the text can't overstate.
import { CATEGORY_LABELS } from './scoring.js';

export const THRESHOLDS = {
  speedRatio: 1.2, // ≥20% faster
  consistencyPoints: 5, // ≥5 percentage points apart
  variationRatio: 2, // one moves its score at least twice as much
  costRatio: 1.2,
  pointsGap: 8, // "X le da N puntos más" when averages differ by ≥8
  nearCut: 3, // within 3 points of a category cut → "en el límite"
};

const CUTS = [
  { at: 90, low: 'BUENO', high: 'EXCELENTE' },
  { at: 80, low: 'PROMEDIO', high: 'BUENO' },
  { at: 60, low: 'BAJO_PROMEDIO', high: 'PROMEDIO' },
  { at: 40, low: 'DEFICIENTE', high: 'BAJO_PROMEDIO' },
];

const NAME = { openai: 'OpenAI', jev: 'Jev' };
const cat = (c) => (c ? CATEGORY_LABELS[c] ?? c : '—');
const times = (r) => (r >= 3 ? `${Math.round(r)} veces` : r >= 2 ? `${(Math.round(r * 10) / 10).toString()} veces` : null);

// ---------- Comparisons between the two providers ----------

function speedFact(a, b) {
  if (!a.latency || !b.latency) return null;
  const [fast, slow] = a.latency.mean <= b.latency.mean ? [a, b] : [b, a];
  const ratio = slow.latency.mean / fast.latency.mean;
  if (!(ratio >= THRESHOLDS.speedRatio)) return null;
  const amount = times(ratio) ?? `un ${Math.round((ratio - 1) * 100)}%`;
  return { key: 'speed', winner: fast.id, ratio, amount, phrase: `respondió ${amount} más rápido` };
}

function consistencyFact(a, b) {
  if (a.categoryStability == null || b.categoryStability == null) return null;
  const diff = Math.abs(a.categoryStability - b.categoryStability) * 100;
  if (diff < THRESHOLDS.consistencyPoints) return null;
  const better = a.categoryStability > b.categoryStability ? a : b;
  return { key: 'consistency', winner: better.id, phrase: 'fue más consistente' };
}

function variationFact(a, b) {
  if (a.meanSd == null || b.meanSd == null) return null;
  const [low, high] = a.meanSd <= b.meanSd ? [a, b] : [b, a];
  const ratio = low.meanSd === 0 ? (high.meanSd > 0 ? Infinity : 1) : high.meanSd / low.meanSd;
  if (ratio < THRESHOLDS.variationRatio) return null;
  return { key: 'variation', winner: low.id, loser: high.id, phrase: 'presentó puntajes más estables' };
}

function costFact(a, b) {
  if (a.cost == null || b.cost == null) return null;
  const [cheap, pricey] = a.cost <= b.cost ? [a, b] : [b, a];
  const ratio = cheap.cost === 0 ? Infinity : pricey.cost / cheap.cost;
  if (ratio < THRESHOLDS.costRatio) return null;
  const amount = Number.isFinite(ratio) ? times(ratio) ?? `un ${Math.round((1 - 1 / ratio) * 100)}%` : 'mucho';
  return { key: 'cost', winner: cheap.id, ratio, amount, phrase: amount === 'mucho' ? 'tuvo un costo considerablemente menor' : `tuvo un costo ${amount} menor` };
}

// Headline: the first two facts in priority order (speed, consistency, variation, cost) + agreement.
export function buildVerdict({ providers, providerIds, perCandidate, counts, attempts }) {
  const ready = providerIds.filter((id) => providers[id]?.okCount > 0);
  if (ready.length === 0) return null;

  if (ready.length === 1) {
    const p = providers[ready[0]];
    return {
      headline: `${NAME[p.id]} registró un tiempo de respuesta de ${secs(p.latency.mean)} por candidato y mantuvo la misma categoría en el ${pct(p.categoryStability)} de las ejecuciones.`,
      support: changesLine(ready, perCandidate, attempts),
    };
  }

  const [a, b] = ready.map((id) => providers[id]);
  const facts = [speedFact(a, b), consistencyFact(a, b), variationFact(a, b), costFact(a, b)].filter(Boolean).slice(0, 2);
  const agree = `Ambos modelos coinciden en ${counts.match} de ${counts.match + counts.mismatch} candidatos.`;

  let headline;
  if (facts.length === 0) {
    headline = `Sin diferencias significativas entre los modelos; coinciden en ${counts.match} de ${counts.match + counts.mismatch} candidatos.`;
  } else if (facts.length === 1 || facts[0].winner === facts[1].winner) {
    const winner = NAME[facts[0].winner];
    headline = `${winner} ${facts.map((f) => f.phrase).join(' y ')}. ${agree}`;
  } else {
    headline = `${NAME[facts[0].winner]} ${facts[0].phrase}; ${NAME[facts[1].winner]} ${facts[1].phrase}. ${agree}`;
  }
  return { headline, support: changesLine(ready, perCandidate, attempts) };
}

// "Con 5 ejecuciones por candidato, Jev cambió de categoría 1 vez en 25 ejecuciones; OpenAI, 3 veces en 24 ejecuciones válidas."
function changesLine(ids, perCandidate, attempts) {
  const parts = ids.map((id) => {
    let changes = 0;
    let valid = 0;
    let total = 0;
    for (const c of perCandidate) {
      const s = c.byProvider[id];
      total += s.runs.length;
      valid += s.okCount;
      if (s.categoryMode) changes += s.categoryMode.n - s.categoryMode.count;
    }
    return { id, changes, valid, total };
  });
  if (parts.every((p) => p.changes === 0)) {
    return `Con ${attempts} ${attempts === 1 ? 'ejecución' : 'ejecuciones'} por candidato, ${ids.length === 2 ? 'ningún modelo cambió' : 'el modelo no cambió'} de categoría.`;
  }
  const describe = (p, first) => {
    const n = `${p.changes} ${p.changes === 1 ? 'vez' : 'veces'}`;
    const of = `${p.valid} ${p.valid === 1 ? 'ejecución' : 'ejecuciones'}${p.valid < p.total ? (p.valid === 1 ? ' válida' : ' válidas') : ''}`;
    return first ? `${NAME[p.id]} cambió de categoría ${n} en ${of}` : `${NAME[p.id]}, ${n} en ${of}`;
  };
  return `Con ${attempts} ${attempts === 1 ? 'ejecución' : 'ejecuciones'} por candidato, ${parts.map((p, i) => describe(p, i === 0)).join('; ')}.`;
}

// ---------- Metric tiles ----------

// Each tile: value per provider, bar length (longer = better), winner, and a one-line note.
export function buildKpis({ providers, providerIds }) {
  const ids = providerIds.filter((id) => providers[id]);
  const both = ids.length === 2 && ids.every((id) => providers[id].okCount > 0);
  const [a, b] = both ? ids.map((id) => providers[id]) : [null, null];

  // Values and bar lengths are keyed by provider id, never by position, so display order can't swap them.
  const byId = (getter) => Object.fromEntries(ids.map((id) => [id, getter(providers[id])]));
  const lowerIsBetter = (getter) => {
    const vals = byId(getter);
    const valid = Object.values(vals).filter((v) => typeof v === 'number');
    const best = valid.length ? Math.min(...valid) : null;
    return Object.fromEntries(ids.map((id) => {
      const v = vals[id];
      if (typeof v !== 'number' || best === null) return [id, 0];
      if (v === best) return [id, 100];
      return [id, best === 0 ? 5 : Math.max(5, Math.round((best / v) * 100))];
    }));
  };

  const speed = speedFact(a ?? {}, b ?? {});
  const consistency = both ? consistencyFact(a, b) : null;
  const variation = both ? variationFact(a, b) : null;
  const cost = both ? costFact(a, b) : null;
  const missingPrice = ids.filter((id) => providers[id].cost == null).map((id) => NAME[id]);

  return [
    {
      key: 'speed', title: 'Tiempo de respuesta', help: 'Promedio por candidato',
      values: byId((p) => p.latency?.mean ?? null), format: 'secs',
      bars: lowerIsBetter((p) => p.latency?.mean), winner: speed?.winner ?? null,
      note: !both ? null : speed ? `${NAME[speed.winner]} respondió ${speed.amount} más rápido.` : 'Tiempos de respuesta similares.',
    },
    {
      key: 'consistency', title: 'Consistencia', help: 'Ejecuciones con la misma categoría',
      values: byId((p) => p.categoryStability), format: 'pct',
      bars: byId((p) => Math.round((p.categoryStability ?? 0) * 100)), winner: consistency?.winner ?? null,
      note: !both ? null : consistency ? `${NAME[consistency.winner]} mantiene la misma categoría con mayor frecuencia.` : 'Consistencia similar en ambos modelos.',
    },
    {
      key: 'variation', title: 'Variación del puntaje', help: 'Desviación promedio entre ejecuciones',
      values: byId((p) => p.meanSd), format: 'sd',
      bars: lowerIsBetter((p) => p.meanSd), winner: variation?.winner ?? null,
      note: !both ? null : variation
        ? `${NAME[variation.loser]} varía su puntaje ~${Math.max(1, Math.round(providers[variation.loser].meanSd))} puntos entre ejecuciones.`
        : 'Variación similar en ambos modelos.',
    },
    {
      key: 'cost', title: 'Costo de la evaluación', help: 'Tokens medidos × precio de lista (editable en Ajustes)',
      values: byId((p) => p.cost), format: 'cost',
      bars: lowerIsBetter((p) => p.cost), winner: cost?.winner ?? null,
      note: missingPrice.length
        ? `Registra el precio de ${missingPrice.join(' y ')} en Ajustes para comparar.`
        : !both ? null : cost ? `${NAME[cost.winner]} ${cost.phrase}.` : 'Costos similares.',
    },
  ];
}

// ---------- Per-candidate text ----------

function nearCut(mean) {
  if (typeof mean !== 'number') return null;
  return CUTS.find((c) => Math.abs(mean - c.at) <= THRESHOLDS.nearCut) ?? null;
}

export function candidateNote(item, providerIds) {
  const ids = providerIds.filter((id) => item.byProvider[id]?.okCount > 0);
  if (item.status === 'pending') return 'Pendiente de evaluación.';
  if (item.status === 'failed') return 'Sin ejecuciones válidas en uno de los modelos.';
  if (ids.length === 1 || item.status === 'single') {
    const s = item.byProvider[ids[0]];
    return `${NAME[ids[0]]} lo clasifica como ${cat(s.categoryMode.value)} en ${s.categoryMode.count} de ${s.categoryMode.n} ejecuciones.`;
  }
  const [x, y] = ids.map((id) => ({ id, s: item.byProvider[id] }));
  if (item.status === 'match') return `Ambos modelos lo clasifican como ${cat(x.s.categoryMode.value)}.`;

  const gap = Math.abs(x.s.score.mean - y.s.score.mean);
  if (gap >= THRESHOLDS.pointsGap) {
    const [hi, lo] = x.s.score.mean > y.s.score.mean ? [x, y] : [y, x];
    return `${NAME[hi.id]} asigna ${Math.round(gap)} puntos más que ${NAME[lo.id]}.`;
  }
  const how = (p) => (p.s.categoryMode.share < 1 ? `predominantemente ${cat(p.s.categoryMode.value)}` : cat(p.s.categoryMode.value));
  const edge = ids.some((id) => nearCut(item.byProvider[id].score.mean)) ? ' El puntaje está en el límite entre categorías.' : '';
  return `${NAME[x.id]}: ${how(x)}; ${NAME[y.id]}: ${how(y)}.${edge}`;
}

// Longer explanation for the detail view.
export function candidateExplanation(item, providerIds) {
  const ids = providerIds.filter((id) => item.byProvider[id]?.okCount > 0);
  if (ids.length === 0) return 'Aún no hay ejecuciones válidas para este candidato.';
  const lines = ids.map((id) => {
    const s = item.byProvider[id];
    const valid = s.okCount < s.runs.length ? ' válidas' : '';
    return `${NAME[id]} lo clasifica como ${cat(s.categoryMode.value)} en ${s.categoryMode.count} de ${s.categoryMode.n} ejecuciones${valid}.`;
  });
  if (ids.length === 2 && item.status === 'mismatch') {
    const cuts = ids.map((id) => nearCut(item.byProvider[id].score.mean));
    const gap = Math.abs(item.byProvider[ids[0]].score.mean - item.byProvider[ids[1]].score.mean);
    if (cuts[0] && cuts[1] && cuts[0].at === cuts[1].at) {
      lines.push(`Ambos puntajes están cerca del límite de ${cuts[0].at} puntos entre ${cat(cuts[0].low)} y ${cat(cuts[0].high)}; una diferencia menor cambia la categoría.`);
    } else if (gap >= THRESHOLDS.pointsGap) {
      const [hi, lo] = item.byProvider[ids[0]].score.mean > item.byProvider[ids[1]].score.mean ? ids : [ids[1], ids[0]];
      lines.push(`${NAME[hi]} asigna en promedio ${Math.round(gap)} puntos más que ${NAME[lo]}.`);
    }
  }
  return lines.join(' ');
}

export const CATEGORY_CUTS = CUTS;

function secs(ms) {
  return `${(ms / 1000).toFixed(ms < 1000 ? 2 : 1)} s`;
}
function pct(v) {
  return v == null ? '—' : `${Math.round(v * 100)}%`;
}
