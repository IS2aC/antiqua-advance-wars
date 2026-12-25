import cookie from '@fastify/cookie';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { hashPassword, verifyPassword } from './password';
import {
  readGoogleIdentity,
  startGoogleLogin,
  type GoogleConfig,
  type GoogleIdentity,
} from './google';
import { OnlineHub } from './online';
import { Presence } from './presence';
import { newToken, toPublic, type Store, type User } from './store';
import { checkLogin, checkPseudo, checkSignup, normalizeEmail } from './validation';

/** Nom du cookie de session (HttpOnly : le JavaScript de la page n'y a jamais accès). */
export const SESSION_COOKIE = 'alk_session';
const SESSION_DAYS = 30;

/** Cookies courts de la connexion Google : aller-retour, puis choix du pseudo. */
const GOOGLE_FLOW_COOKIE = 'alk_google';
const GOOGLE_PENDING_COOKIE = 'alk_google_attente';
const GOOGLE_PATH = '/api/google';
const GOOGLE_FLOW_MS = 10 * 60 * 1000;

/** Essais de connexion par adresse IP, sur une fenêtre de 15 minutes. */
const LOGIN_LIMIT = 20;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

export interface AppOptions {
  readonly store: Store;
  /** Cookie `Secure` (HTTPS) : vrai en production. */
  readonly secureCookie: boolean;
  readonly logger?: boolean;
  /** Connexion avec Google ; absente, le bouton n'est pas proposé. */
  readonly google?: GoogleConfig | null;
}

/**
 * API des comptes, sous `/api` :
 * - POST /api/inscription { pseudo, email, motDePasse } → 201 { joueur }
 * - POST /api/connexion { email, motDePasse } → 200 { joueur }
 * - POST /api/deconnexion → 204
 * - GET /api/moi → 200 { joueur } ou 401
 * - GET /api/moyens → { google } : la connexion avec Google est-elle proposée ?
 * - GET /api/google → page de Google, qui renvoie sur /api/google/retour, puis portail.html
 * - POST /api/google/inscription { pseudo } → 201 { joueur } (première connexion Google)
 * - GET /api/presence (WebSocket, connecté) → { type: 'enLigne', nombre }
 * - GET /api/jeu (WebSocket, connecté) → jeu en ligne (online.ts)
 */
export async function buildApp({
  store,
  secureCookie,
  logger = false,
  google = null,
}: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger, trustProxy: true, bodyLimit: 16 * 1024 });
  await app.register(cookie);
  await app.register(websocket);
  const presence = new Presence();
  const online = new OnlineHub(store);
  await online.restore();
  const attempts = new Map<string, { count: number; since: number }>();

  const openSession = async (reply: FastifyReply, user: User) => {
    const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 3600 * 1000);
    const token = await store.createSession(user.id, expiresAt);
    reply.setCookie(SESSION_COOKIE, token, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: secureCookie,
      expires: expiresAt,
    });
  };

  const currentUser = async (request: FastifyRequest): Promise<User | null> => {
    const token = request.cookies[SESSION_COOKIE];
    return token ? store.findUserBySession(token) : null;
  };

  const tooManyAttempts = (ip: string): boolean => {
    const now = Date.now();
    const entry = attempts.get(ip);
    if (!entry || now - entry.since > LOGIN_WINDOW_MS) {
      attempts.set(ip, { count: 1, since: now });
      return false;
    }
    entry.count += 1;
    return entry.count > LOGIN_LIMIT;
  };

  app.post('/api/inscription', async (request, reply) => {
    const checked = checkSignup(request.body);
    if (!checked.ok) return reply.code(400).send({ erreur: checked.error });
    const { pseudo, email, password } = checked.value;
    const created = await store.createUser(pseudo, email, await hashPassword(password));
    if (!created.ok) {
      const erreur =
        created.conflict === 'email'
          ? 'Un compte existe déjà avec cet email.'
          : 'Ce pseudo est déjà pris.';
      return reply.code(409).send({ erreur });
    }
    await openSession(reply, created.user);
    return reply.code(201).send({ joueur: toPublic(created.user) });
  });

  app.post('/api/connexion', async (request, reply) => {
    if (tooManyAttempts(request.ip)) {
      return reply.code(429).send({ erreur: 'Trop d’essais. Réessaie dans quelques minutes.' });
    }
    const checked = checkLogin(request.body);
    const user = checked.ok ? await store.findUserByEmail(checked.value.email) : null;
    if (user && !user.passwordHash) {
      return reply
        .code(401)
        .send({ erreur: 'Ce compte se connecte avec « Continuer avec Google ».' });
    }
    if (
      !checked.ok ||
      !user ||
      !(await verifyPassword(checked.value.password, user.passwordHash))
    ) {
      return reply.code(401).send({ erreur: 'Email ou mot de passe incorrect.' });
    }
    attempts.delete(request.ip);
    await openSession(reply, user);
    return reply.send({ joueur: toPublic(user) });
  });

  app.post('/api/deconnexion', async (request, reply) => {
    const token = request.cookies[SESSION_COOKIE];
    if (token) await store.deleteSession(token);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return reply.code(204).send();
  });

  app.get('/api/moi', async (request, reply) => {
    const user = await currentUser(request);
    if (!user) return reply.code(401).send({ erreur: 'Non connecté.' });
    return reply.send({ joueur: toPublic(user), enLigne: presence.count });
  });

  app.get('/api/moyens', async () => ({ google: google !== null }));

  if (google) {
    const shortCookie = {
      path: GOOGLE_PATH,
      httpOnly: true,
      sameSite: 'lax',
      secure: secureCookie,
      maxAge: GOOGLE_FLOW_MS / 1000,
    } as const;
    // Identités confirmées par Google, en attente d'un pseudo.
    const pending = new Map<string, { identity: GoogleIdentity; expiresAt: number }>();
    const portal = (hash = '') => `${google.publicUrl}/portail.html${hash}`;

    app.get(GOOGLE_PATH, async (_request, reply) => {
      const { url, state, verifier } = startGoogleLogin(google);
      reply.setCookie(GOOGLE_FLOW_COOKIE, `${state}.${verifier}`, shortCookie);
      return reply.redirect(url);
    });

    app.get(`${GOOGLE_PATH}/retour`, async (request, reply) => {
      const { code, state } = request.query as Record<string, unknown>;
      const [expected, verifier] = (request.cookies[GOOGLE_FLOW_COOKIE] ?? '').split('.');
      reply.clearCookie(GOOGLE_FLOW_COOKIE, { path: GOOGLE_PATH });
      // `state` : la réponse vient bien d'une demande de ce navigateur.
      if (!expected || !verifier || state !== expected) {
        return reply.redirect(portal('#google-echec'));
      }
      // Sans code : le joueur a annulé chez Google.
      if (typeof code !== 'string' || !code) return reply.redirect(portal());
      let identity: GoogleIdentity;
      try {
        const read = await readGoogleIdentity(google, code, verifier);
        identity = { ...read, email: normalizeEmail(read.email) };
      } catch (error) {
        request.log.error(error, 'Connexion Google');
        return reply.redirect(portal('#google-echec'));
      }
      let user = await store.findUserByGoogleId(identity.googleId);
      if (!user) {
        const sameEmail = await store.findUserByEmail(identity.email);
        // Adresse déjà rattachée à un autre compte Google : on ne remplace pas.
        if (sameEmail?.googleId) return reply.redirect(portal('#google-echec'));
        if (sameEmail) await store.linkGoogle(sameEmail.id, identity.googleId);
        user = sameEmail;
      }
      if (user) {
        await openSession(reply, user);
        return reply.redirect(portal());
      }
      const now = Date.now();
      for (const [key, entry] of pending) if (entry.expiresAt <= now) pending.delete(key);
      const token = newToken();
      pending.set(token, { identity, expiresAt: now + GOOGLE_FLOW_MS });
      reply.setCookie(GOOGLE_PENDING_COOKIE, token, shortCookie);
      return reply.redirect(portal('#google-pseudo'));
    });

    app.post(`${GOOGLE_PATH}/inscription`, async (request, reply) => {
      const token = request.cookies[GOOGLE_PENDING_COOKIE] ?? '';
      const entry = pending.get(token);
      if (!entry || entry.expiresAt <= Date.now()) {
        return reply.code(410).send({ erreur: 'Délai dépassé : recommence avec Google.' });
      }
      const pseudo = checkPseudo(request.body);
      if (!pseudo.ok) return reply.code(400).send({ erreur: pseudo.error });
      const { email, googleId } = entry.identity;
      const created = await store.createUser(pseudo.value, email, '', googleId);
      if (!created.ok) {
        const erreur =
          created.conflict === 'email'
            ? 'Un compte existe déjà avec cet email.'
            : 'Ce pseudo est déjà pris.';
        return reply.code(409).send({ erreur });
      }
      pending.delete(token);
      reply.clearCookie(GOOGLE_PENDING_COOKIE, { path: GOOGLE_PATH });
      await openSession(reply, created.user);
      return reply.code(201).send({ joueur: toPublic(created.user) });
    });
  }

  app.get('/api/sante', async () => ({ ok: true }));

  app.register(async (scope) => {
    scope.get('/api/presence', { websocket: true }, async (socket, request) => {
      const user = await currentUser(request);
      if (!user) {
        socket.close(4401, 'Non connecté');
        return;
      }
      presence.join(socket, user.id);
      socket.on('close', () => presence.leave(socket));
    });

    // Jeu en ligne : salons et parties (online.ts, messages de @antiqua/protocol).
    scope.get('/api/jeu', { websocket: true }, async (socket, request) => {
      // Les écouteurs s'attachent tout de suite : les messages reçus pendant la lecture de
      // la session attendent dans la file, puis sont traités dans l'ordre.
      const queued: string[] = [];
      let ready = false;
      let chain = Promise.resolve();
      const handle = (raw: string) => {
        chain = chain.then(() => online.handle(socket, raw));
      };
      socket.on('message', (data) =>
        ready ? handle(data.toString()) : queued.push(data.toString()),
      );
      socket.on('close', () => online.disconnect(socket));
      const user = await currentUser(request);
      if (!user) {
        socket.close(4401, 'Non connecté');
        return;
      }
      online.connect(socket, { id: user.id, pseudo: user.pseudo });
      ready = true;
      for (const raw of queued.splice(0)) handle(raw);
    });
  });

  app.addHook('onClose', async () => {
    online.close();
    await store.close();
  });

  return app;
}
