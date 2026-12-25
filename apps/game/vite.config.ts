import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const SITE_DIST = new URL('../site/dist/', import.meta.url);
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};

/** En développement, la landing construite (apps/site/dist) est servie sur `/`, comme en production. */
const landing = (): Plugin => ({
  name: 'landing',
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      const { pathname } = new URL(req.url ?? '/', 'http://x');
      if (pathname !== '/' && !pathname.startsWith('/landing/')) return next();
      const file = pathname === '/' ? 'index.html' : pathname.slice(1);
      try {
        const body = await readFile(new URL(file, SITE_DIST));
        res.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream');
        res.end(body);
      } catch {
        res.statusCode = 404;
        res.end('Landing non construite : pnpm --filter @antiqua/site build');
      }
    });
  },
});

export default defineConfig({
  base: './',
  plugins: [landing()],
  // /api (comptes, présence, jeu en ligne) : serveur `pnpm dev:server` (port 3000, ou API_PORT).
  server: {
    port: 5173,
    proxy: {
      '/api': { target: `http://localhost:${process.env.API_PORT ?? 3000}`, ws: true },
    },
  },
  // Les deux pages sont analysées dès le démarrage : sinon Vite découvre Phaser au premier
  // passage sur jeu.html et recharge la page en cours de route.
  optimizeDeps: { entries: ['portail.html', 'jeu.html'] },
  build: {
    target: 'es2022',
    // Deux pages : la page de garde (portail.html) et le jeu (jeu.html).
    rollupOptions: {
      input: {
        garde: fileURLToPath(new URL('./portail.html', import.meta.url)),
        jeu: fileURLToPath(new URL('./jeu.html', import.meta.url)),
      },
    },
    chunkSizeWarningLimit: 2000,
  },
});
