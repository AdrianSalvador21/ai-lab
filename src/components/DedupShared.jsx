import { DEDUP_BASE } from '../lib/dedup-data.js';
import { fullName } from '../lib/dedup.js';

export const FORMAT_LABEL = { pdf: 'PDF', docx: 'Word' };

// Expected outcome of a case: duplicate by the rule, new, or the same person outside the rule (manual review).
export const KIND = {
  dup: { label: 'Duplicado', cls: 'tag--dup' },
  new: { label: 'Nuevo', cls: 'tag--new' },
  gray: { label: 'Revisión manual', cls: 'tag--gray' },
};
export function caseKind(c) {
  if (c.expected.rule != null) return 'dup';
  return c.expected.person != null ? 'gray' : 'new';
}

export function recordName(talentId) {
  const r = DEDUP_BASE.find((x) => x.talentId === talentId);
  if (!r) return `#${talentId}`;
  // A record saved without a name is told apart by its id.
  return r.firstName === 'Candidato' && r.lastName === 'Desconocido' ? `registro #${talentId} (sin nombre)` : fullName(r);
}

export function expectedText(expected) {
  return expected.rule == null ? 'candidato nuevo' : `duplicado de ${recordName(expected.rule)}`;
}

export function Expected({ value, label }) {
  return (
    <span>
      <span className="muted">{label}: </span>
      <strong style={{ fontWeight: 600 }}>{value == null ? 'nuevo' : `duplicado de ${recordName(value)}`}</strong>
    </span>
  );
}

export function fmtDate(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });
}

export const fmtMs = (ms) => (typeof ms !== 'number' ? '—' : ms < 1 ? '< 1 ms' : ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);
