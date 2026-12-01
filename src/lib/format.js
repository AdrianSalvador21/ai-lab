import { CATEGORY_LABELS } from './scoring.js';

export const PROVIDER_NAMES = { openai: 'OpenAI', jev: 'Jev' };

export const fmtScore = (v) => (typeof v === 'number' ? (Math.round(v * 10) / 10).toFixed(Number.isInteger(Math.round(v * 10) / 10) ? 0 : 1) : '—');
export const fmtSd = (v) => (typeof v === 'number' ? `±${(Math.round(v * 10) / 10).toFixed(1)}` : '—');
export const fmtSecs = (ms) => (typeof ms === 'number' ? `${(ms / 1000).toFixed(ms < 1000 ? 2 : 1)} s` : '—');
export const fmtPct = (v) => (typeof v === 'number' ? `${Math.round(v * 100)}%` : '—');
export const fmtTokens = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n ?? 0));
export const fmtCost = (v) => (typeof v === 'number' ? `$${v < 0.01 ? v.toFixed(4) : v.toFixed(2)}` : '—');
export const fmtCategory = (c) => (c ? CATEGORY_LABELS[c] ?? c : '—');
export const fmtRange = (d) => (d ? `${fmtScore(d.min)}–${fmtScore(d.max)}` : '—');

export function fullName(candidate) {
  return `${candidate.firstName ?? ''} ${candidate.lastName ?? ''}`.trim() || candidate.id;
}

export function initials(candidate) {
  const last = candidate.lastName ?? '';
  const digits = last.match(/\d+/);
  if (digits) return `D${digits[0]}`;
  return `${(candidate.firstName ?? '?')[0] ?? ''}${last[0] ?? ''}`.toUpperCase();
}

export const STATUS = {
  match: { label: 'Coinciden', color: 'var(--ok)' },
  mismatch: { label: 'Discrepan', color: 'var(--warn)' },
  single: { label: 'Calificado', color: 'var(--oa-label)' },
  pending: { label: 'Pendiente', color: 'var(--idle)' },
  failed: { label: 'Falló', color: 'var(--bad)' },
};

export function formatElapsed(ms) {
  const s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
