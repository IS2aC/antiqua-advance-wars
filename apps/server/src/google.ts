import { createHash, randomBytes } from 'node:crypto';

/**
 * Connexion avec Google (OpenID Connect, « authorization code » avec PKCE). Tout l'échange se
 * fait de serveur à serveur : le secret et les jetons de Google n'arrivent jamais à la page.
 */
export interface GoogleConfig {
  readonly clientId: string;
  readonly clientSecret: string;
  /** Adresse publique du jeu, sans / final : Google y renvoie le joueur. */
  readonly publicUrl: string;
  /** Remplacé en test. */
  readonly fetch?: typeof fetch;
}

export interface GoogleIdentity {
  /** Identifiant Google, stable même si l'adresse email change. */
  readonly googleId: string;
  readonly email: string;
}

const AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
const TIMEOUT_MS = 10_000;

/** Lit GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET ; null s'ils manquent (bouton caché). */
export function googleFromEnv(
  env: NodeJS.ProcessEnv,
  defaultPublicUrl: string,
): GoogleConfig | null {
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  const publicUrl = (env.PUBLIC_URL?.trim() || defaultPublicUrl).replace(/\/+$/, '');
  return { clientId, clientSecret, publicUrl };
}

const redirectUri = (config: GoogleConfig) => `${config.publicUrl}/api/google/retour`;

/** Adresse de la page de Google, et les secrets à retrouver au retour (cookie HttpOnly). */
export function startGoogleLogin(config: GoogleConfig) {
  const state = randomBytes(32).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  const url = new URL(AUTHORIZE_URL);
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: redirectUri(config),
    response_type: 'code',
    scope: 'openid email',
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString();
  return { url: url.toString(), state, verifier };
}

/** Échange le code reçu contre l'identité du joueur ; lève une erreur si Google refuse. */
export async function readGoogleIdentity(
  config: GoogleConfig,
  code: string,
  verifier: string,
): Promise<GoogleIdentity> {
  const response = await (config.fetch ?? fetch)(TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: redirectUri(config),
      grant_type: 'authorization_code',
      code,
      code_verifier: verifier,
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = (await response.json()) as { id_token?: string; error?: string };
  if (!response.ok || !body.id_token) {
    throw new Error(`Google a refusé le code : ${response.status} ${body.error ?? ''}`);
  }
  // Jeton reçu directement de Google en HTTPS : la norme dispense de vérifier sa signature
  // (OpenID Connect Core, 3.1.3.7), pas son contenu.
  const payload = body.id_token.split('.')[1] ?? '';
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<
    string,
    unknown
  >;
  const { iss, aud, exp, sub, email, email_verified: verified } = claims;
  if (
    !ISSUERS.includes(String(iss)) ||
    aud !== config.clientId ||
    typeof exp !== 'number' ||
    exp * 1000 <= Date.now() ||
    typeof sub !== 'string' ||
    !sub ||
    typeof email !== 'string' ||
    verified !== true
  ) {
    throw new Error('Jeton Google invalide ou email non vérifié');
  }
  return { googleId: sub, email };
}
