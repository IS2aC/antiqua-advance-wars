import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp, SESSION_COOKIE } from '../src/app';
import { MemoryStore } from '../src/store';

const SITE = 'https://jeu.exemple.org';
let app: FastifyInstance | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

/** Serveur dont Google répond toujours le même joueur, sauf champs remplacés. */
async function start(claims: Record<string, unknown> = {}) {
  const payload = {
    iss: 'https://accounts.google.com',
    aud: 'client',
    exp: Date.now() / 1000 + 3600,
    sub: 'g-1',
    email: 'Amina@Exemple.org',
    email_verified: true,
    ...claims,
  };
  const idToken = `x.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.x`;
  app = await buildApp({
    store: new MemoryStore(),
    secureCookie: false,
    google: {
      clientId: 'client',
      clientSecret: 'secret',
      publicUrl: SITE,
      fetch: async () => Response.json({ id_token: idToken }),
    },
  });
  return app;
}

const cookiesOf = (response: { cookies: { name: string; value: string }[] }) =>
  Object.fromEntries(response.cookies.filter((c) => c.value).map((c) => [c.name, c.value]));

/** Aller chez Google et retour, dans le même navigateur. */
async function viaGoogle(server: FastifyInstance) {
  const go = await server.inject({ url: '/api/google' });
  const url = new URL(String(go.headers.location));
  expect(url.searchParams.get('redirect_uri')).toBe(`${SITE}/api/google/retour`);
  return server.inject({
    url: `/api/google/retour?code=c&state=${url.searchParams.get('state')}`,
    cookies: cookiesOf(go),
  });
}

const choosePseudo = (server: FastifyInstance, cookies: Record<string, string>, pseudo = 'Amina') =>
  server.inject({ method: 'POST', url: '/api/google/inscription', cookies, payload: { pseudo } });

describe('connexion avec Google', () => {
  it('nouveau joueur : choisit son pseudo, puis revient directement connecté', async () => {
    const server = await start();
    const back = await viaGoogle(server);
    expect(back.headers.location).toBe(`${SITE}/portail.html#google-pseudo`);
    expect(cookiesOf(back)[SESSION_COOKIE]).toBeUndefined();
    expect((await choosePseudo(server, cookiesOf(back), 'a')).statusCode).toBe(400);
    const created = await choosePseudo(server, cookiesOf(back));
    expect(created.statusCode).toBe(201);
    expect(created.json().joueur).toMatchObject({ pseudo: 'Amina', email: 'amina@exemple.org' });
    expect((await choosePseudo(server, cookiesOf(back), 'Autre')).statusCode).toBe(410);

    const again = await viaGoogle(server);
    expect(again.headers.location).toBe(`${SITE}/portail.html`);
    const me = await server.inject({ url: '/api/moi', cookies: cookiesOf(again) });
    expect(me.json().joueur.pseudo).toBe('Amina');
  });

  it('compte existant par mot de passe : rattaché, ancien accès fermé', async () => {
    const server = await start();
    const credentials = { email: 'amina@exemple.org', motDePasse: 'tabouret-dor' };
    const signup = await server.inject({
      method: 'POST',
      url: '/api/inscription',
      payload: { pseudo: 'Amina', ...credentials },
    });
    const back = await viaGoogle(server);
    const me = await server.inject({ url: '/api/moi', cookies: cookiesOf(back) });
    expect(me.json().joueur.id).toBe(signup.json().joueur.id);
    const old = await server.inject({ url: '/api/moi', cookies: cookiesOf(signup) });
    expect(old.statusCode).toBe(401);
    const login = await server.inject({
      method: 'POST',
      url: '/api/connexion',
      payload: credentials,
    });
    expect(login.statusCode).toBe(401);
    expect(login.json().erreur).toMatch(/Google/);
  });

  it('refuse un retour qui ne vient pas de ce navigateur', async () => {
    const server = await start();
    const go = await server.inject({ url: '/api/google' });
    for (const cookies of [{}, cookiesOf(go)]) {
      const back = await server.inject({ url: '/api/google/retour?code=c&state=faux', cookies });
      expect(back.headers.location).toBe(`${SITE}/portail.html#google-echec`);
    }
  });

  it.each([
    ['email non vérifié', { email_verified: false }],
    ['autre application', { aud: 'autre' }],
    ['jeton expiré', { exp: 1 }],
    ['autre émetteur', { iss: 'https://exemple.org' }],
  ])('refuse : %s', async (_name, claims) => {
    const back = await viaGoogle(await start(claims));
    expect(back.headers.location).toBe(`${SITE}/portail.html#google-echec`);
  });

  it('sans configuration, Google n’est pas proposé', async () => {
    app = await buildApp({ store: new MemoryStore(), secureCookie: false });
    expect((await app.inject({ url: '/api/moyens' })).json()).toEqual({ google: false });
    expect((await app.inject({ url: '/api/google' })).statusCode).toBe(404);
  });
});
