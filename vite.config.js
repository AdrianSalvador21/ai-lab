import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { resolveTarget, pickKey, missingKeyMessage, DEFAULT_BASE } from './api/_proxy-core.js';

const root = fileURLToPath(new URL('.', import.meta.url));

// Local counterpart of api/proxy.js (Vercel): forwards /api/<provider>/<path> to the provider and adds the key
// server-side. The key is the viewer's own (X-Provider-Key, from Ajustes) when sent, else the one in .env.local.
// Neither reaches client code; only the routes the lab uses are forwarded.
function providerProxy(provider, env) {
  return {
    target: env[provider === 'openai' ? 'OPENAI_BASE_URL' : 'TYPESAFE_BASE_URL'] || DEFAULT_BASE[provider],
    changeOrigin: true,
    rewrite: (path) => path.replace(new RegExp(`^/api/${provider}`), ''),
    bypass: (req, res) => {
      const path = req.url.replace(new RegExp(`^/api/${provider}/?`), '').split('?')[0];
      const target = resolveTarget(provider, path, req.method, env);
      const key = pickKey(provider, req.headers['x-provider-key'], env);
      const error = target.error ? [target.status, target.error] : !key ? [401, missingKeyMessage(provider)] : null;
      if (!error) return undefined;
      res.statusCode = error[0];
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: { message: error[1] } }));
      // A string after the response has ended makes Vite stop here (returning false would turn it into a 404).
      return req.url;
    },
    configure: (proxy) => {
      proxy.on('proxyReq', (proxyReq, req) => {
        const key = pickKey(provider, req.headers['x-provider-key'], env);
        proxyReq.removeHeader('x-provider-key');
        proxyReq.removeHeader('authorization');
        if (key) proxyReq.setHeader('Authorization', `Bearer ${key}`);
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  // Empty prefix: load every key, but only inside this config (server side).
  const env = loadEnv(mode, root, '');

  return {
    plugins: [react()],
    define: {
      // Only booleans reach the page: whether the server already has each key (local .env.local).
      // A deployment without keys builds with false, and viewers add their own in Ajustes.
      __OPENAI_CONFIGURED__: JSON.stringify(Boolean(env.OPENAI_API_KEY?.trim())),
      __JEV_CONFIGURED__: JSON.stringify(Boolean(env.TYPESAFE_API_KEY?.trim())),
    },
    server: {
      host: 'localhost',
      proxy: {
        '/api/openai': providerProxy('openai', env),
        '/api/jev': providerProxy('jev', env),
      },
    },
  };
});
