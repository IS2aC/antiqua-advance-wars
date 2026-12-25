/**
 * Accès à l'espace de jeu : tant que le joueur n'est pas connecté, la page de garde reste
 * floutée derrière le formulaire « Se connecter / Créer un compte ». Une fois connecté :
 * pseudo, nombre de joueurs en ligne et déconnexion en haut du panneau.
 */
import {
  ApiError,
  fetchMe,
  fetchMeans,
  login,
  logout,
  signup,
  signupWithGoogle,
  watchPresence,
  type Player,
} from '../compte/api';

/** `google` : compte Google confirmé, il reste à choisir un pseudo (pas d'onglet à lui). */
type Tab = 'connexion' | 'inscription' | 'google';

const TITLES: Record<Tab, string> = {
  connexion: 'Connexion',
  inscription: 'Créer un compte',
  google: 'Choisis ton pseudo',
};
const SUBMITS: Record<Tab, string> = {
  connexion: 'Se connecter',
  inscription: 'Créer mon compte',
  google: 'Commencer à jouer',
};

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector);

export function requireAccount(onReady: () => void): void {
  const dialog = $<HTMLDialogElement>('#compte');
  const form = $<HTMLFormElement>('#compte-form');
  const garde = $<HTMLElement>('.garde');
  if (!dialog || !form || !garde) return;
  const error = $<HTMLElement>('#compte-erreur');
  const submit = $<HTMLButtonElement>('#compte-envoi');
  const pseudoField = $<HTMLElement>('#champ-pseudo');
  const passwordHelp = $<HTMLElement>('#aide-mdp');
  const title = $<HTMLElement>('#compte-titre');
  const password = form.elements.namedItem('motDePasse') as HTMLInputElement;
  const pseudo = form.elements.namedItem('pseudo') as HTMLInputElement;
  const email = form.elements.namedItem('email') as HTMLInputElement;
  const emailField = $<HTMLElement>('#champ-email');
  const passwordField = $<HTMLElement>('#champ-mdp');
  const googleBlock = $<HTMLElement>('#compte-google');
  let googleOffered = false;
  let tab: Tab = 'connexion';
  let stopPresence: (() => void) | null = null;

  const setTab = (next: Tab) => {
    tab = next;
    const signingUp = next === 'inscription';
    const withGoogle = next === 'google';
    const askPseudo = signingUp || withGoogle;
    for (const id of ['connexion', 'inscription'] as const) {
      $(`#onglet-${id}`)?.setAttribute('aria-selected', String(id === next));
    }
    if (pseudoField) pseudoField.hidden = !askPseudo;
    if (emailField) emailField.hidden = withGoogle;
    if (passwordField) passwordField.hidden = withGoogle;
    email.disabled = withGoogle;
    password.disabled = withGoogle;
    if (googleBlock) googleBlock.hidden = withGoogle || !googleOffered;
    if (passwordHelp) passwordHelp.hidden = !signingUp;
    pseudo.required = askPseudo;
    password.autocomplete = signingUp ? 'new-password' : 'current-password';
    if (title) title.textContent = TITLES[next];
    const submitLabel = submit?.querySelector('.action__label');
    if (submitLabel) submitLabel.textContent = SUBMITS[next];
    if (error) error.textContent = '';
    (askPseudo ? pseudo : email).focus();
  };

  const lock = () => {
    garde.inert = true;
    garde.classList.add('garde--verrouillee');
    if (!dialog.open) dialog.showModal();
  };

  const unlock = (player: Player, online: number) => {
    garde.inert = false;
    garde.classList.remove('garde--verrouillee');
    dialog.close();
    const bar = $<HTMLElement>('#joueur');
    const name = $<HTMLElement>('#joueur-pseudo');
    if (name) name.textContent = player.pseudo;
    if (bar) bar.hidden = false;
    showOnline(online);
    stopPresence?.();
    stopPresence = watchPresence(showOnline);
    onReady();
  };

  const showOnline = (count: number) => {
    const node = $<HTMLElement>('#en-ligne-nombre');
    if (node) node.textContent = `${count} joueur${count > 1 ? 's' : ''} en ligne`;
  };

  $('#onglet-connexion')?.addEventListener('click', () => setTab('connexion'));
  $('#onglet-inscription')?.addEventListener('click', () => setTab('inscription'));
  // Le formulaire ne se ferme pas : pas d'accès au jeu sans compte.
  dialog.addEventListener('cancel', (event) => event.preventDefault());

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (error) error.textContent = '';
    if (!form.reportValidity()) return;
    if (submit) submit.disabled = true;
    try {
      const result = await (tab === 'google'
        ? signupWithGoogle(pseudo.value)
        : tab === 'inscription'
          ? signup(pseudo.value, email.value, password.value)
          : login(email.value, password.value));
      password.value = '';
      const me = await fetchMe();
      unlock(result.joueur, me?.enLigne ?? 1);
    } catch (failure) {
      // 410 : confirmation de Google expirée, il faut repasser par le bouton.
      if (failure instanceof ApiError && failure.status === 410) setTab('connexion');
      if (error) error.textContent = (failure as Error).message;
    } finally {
      if (submit) submit.disabled = false;
    }
  });

  $('#deconnexion')?.addEventListener('click', async () => {
    stopPresence?.();
    stopPresence = null;
    await logout().catch(() => undefined);
    const bar = $<HTMLElement>('#joueur');
    if (bar) bar.hidden = true;
    lock();
    setTab('connexion');
  });

  // Les boutons « Jouer » de la landing mènent à portail.html#inscription.
  // Au retour de Google : #google-pseudo (nouveau joueur) ou #google-echec.
  const { hash, pathname } = window.location;
  const firstTab: Tab =
    hash === '#google-pseudo' ? 'google' : hash === '#inscription' ? 'inscription' : 'connexion';
  if (hash.startsWith('#google')) window.history.replaceState(null, '', pathname);
  lock();
  void fetchMeans().then((means) => {
    googleOffered = means.google;
    if (googleBlock) googleBlock.hidden = tab === 'google' || !googleOffered;
  });
  fetchMe().then(
    (me) => {
      if (me) return unlock(me.joueur, me.enLigne);
      setTab(firstTab);
      if (hash === '#google-echec' && error)
        error.textContent = 'La connexion avec Google n’a pas abouti. Réessaie.';
    },
    (failure: Error) => {
      setTab(firstTab);
      if (error) error.textContent = failure.message;
    },
  );
}
