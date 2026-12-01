// Vercel serverless function: the deployed counterpart of the Vite dev proxy.
// vercel.json rewrites /api/openai/* and /api/jev/* here with ?provider=…&path=….
// No provider key needs to be configured on Vercel: each viewer sends their own in X-Provider-Key (Ajustes).
import { resolveTarget, pickKey, missingKeyMessage } from './_proxy-core.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const provider = String(req.query.provider ?? '');
  const path = Array.isArray(req.query.path) ? req.query.path.join('/') : String(req.query.path ?? '');
  const target = resolveTarget(provider, path, req.method, process.env);
  if (target.error) return res.status(target.status).json({ error: { message: target.error } });

  const key = pickKey(provider, req.headers['x-provider-key'], process.env);
  if (!key) return res.status(401).json({ error: { message: missingKeyMessage(provider) } });

  try {
    const upstream = await fetch(target.url, {
      method: req.method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: req.method === 'POST' ? JSON.stringify(req.body ?? {}) : undefined,
    });
    const text = await upstream.text();
    res.status(upstream.status);
    res.setHeader('Content-Type', upstream.headers.get('content-type') ?? 'application/json');
    return res.send(text);
  } catch (error) {
    return res.status(502).json({ error: { message: `No fue posible contactar al proveedor: ${error?.message ?? 'error de red'}` } });
  }
}
