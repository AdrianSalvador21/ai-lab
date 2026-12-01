// Shared by the Vite dev proxy (vite.config.js) and the Vercel function (api/proxy.js).
// Files starting with "_" under api/ are not deployed as functions on Vercel.
//
// Only the calls the lab makes are forwarded, to the providers' fixed hosts:
//   openai → GET models, POST chat/completions
//   jev    → POST systemone
// The credential is the viewer's own (X-Provider-Key header) when sent, else the server's environment variable.
// Neither is logged nor stored.

export const DEFAULT_BASE = {
  openai: 'https://api.openai.com/v1',
  jev: 'https://api.typesafe.ai/v1',
};
const BASE_ENV = { openai: 'OPENAI_BASE_URL', jev: 'TYPESAFE_BASE_URL' };
const KEY_ENV = { openai: 'OPENAI_API_KEY', jev: 'TYPESAFE_API_KEY' };
const ALLOWED = {
  openai: { models: ['GET'], 'chat/completions': ['POST'] },
  jev: { systemone: ['POST'] },
};
export const PROVIDER_LABEL = { openai: 'OpenAI', jev: 'Jev (TypeSafe)' };

export function resolveTarget(provider, path, method, env = {}) {
  const routes = ALLOWED[provider];
  if (!routes) return { status: 404, error: 'Proveedor no soportado.' };
  const clean = String(path ?? '').replace(/^\/+|\/+$/g, '');
  const methods = routes[clean];
  if (!methods) return { status: 404, error: `Ruta no permitida para ${PROVIDER_LABEL[provider]}.` };
  if (!methods.includes(String(method).toUpperCase())) return { status: 405, error: 'Método no permitido.' };
  const base = (env[BASE_ENV[provider]] || DEFAULT_BASE[provider]).replace(/\/+$/, '');
  return { url: `${base}/${clean}` };
}

// A user key wins over the server's; anything that doesn't look like a single-line token is ignored.
export function pickKey(provider, userKey, env = {}) {
  const user = typeof userKey === 'string' ? userKey.trim() : '';
  if (user && user.length <= 512 && /^[\x21-\x7E]+$/.test(user)) return user;
  const server = env[KEY_ENV[provider]]?.trim();
  return server || null;
}

export function missingKeyMessage(provider) {
  return `Falta la credencial de ${PROVIDER_LABEL[provider]}. Regístrala en Ajustes › Conexión con los proveedores.`;
}
