// Construit la landing dans dist/ : index.html à la racine, tout le reste dans landing/ (le
// déploiement pose dist/ à côté du jeu, dont le dossier assets/ existe déjà). Recopie la page, les styles et les scripts, glisse les
// textes français dans le HTML, embarque les polices et prépare les images :
// - captures du jeu (images/*.png) → assets/shots/*.webp ;
// - jaquette, logo, icônes, écussons et portraits : repris des images de la page de garde
//   du jeu (apps/game/public/assets/garde, produites par `pnpm assets:cover`) ;
// - sprites des unités : découpés des atlas du jeu (apps/game/public/assets/atlas).
// GAME_URL (variable d'environnement) remplace l'adresse du portail (portail.html) dans les liens.
import { cp, mkdir, readdir, readFile, rm, writeFile, copyFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src');
const out = join(root, 'dist');
const files = join(out, 'landing');
const assets = join(files, 'assets');
const gameAssets = join(root, '..', 'game', 'public', 'assets');
const garde = join(gameAssets, 'garde');
const PORTAL = 'portail.html';

await rm(out, { recursive: true, force: true });
await mkdir(join(assets, 'shots'), { recursive: true });
await mkdir(join(assets, 'peuples'), { recursive: true });
await mkdir(join(assets, 'units'), { recursive: true });

// Page, styles, scripts
for (const f of await readdir(src)) {
  await cp(join(src, f), join(f === 'index.html' ? out : files, f), { recursive: true });
}
// Adresses relatives à la page : dans le HTML et dans main.js (celles du CSS suivent le CSS).
{
  const js = join(files, 'main.js');
  await writeFile(js, (await readFile(js, 'utf8')).replaceAll('assets/', 'landing/assets/'));
}

// Textes français dans le HTML, pour une page lisible avant l'exécution des scripts
{
  const sandbox = {};
  new Function('window', await readFile(join(src, 'i18n.js'), 'utf8'))(sandbox);
  const fr = sandbox.TEXTS.fr;
  let html = await readFile(join(out, 'index.html'), 'utf8');
  html = html.replace(
    /(<(\w+)\b[^>]*\bdata-t="(\w+)"[^>]*>)([\s\S]*?)(<\/\2>)/g,
    (m, open, _tag, key, _inner, close) =>
      typeof fr[key] === 'string' ? open + fr[key] + close : m,
  );
  html = html.replace(/"(assets\/|style\.css|i18n\.js|main\.js)/g, '"landing/$1');
  const gameUrl = process.env.GAME_URL;
  if (gameUrl) html = html.replaceAll(PORTAL, gameUrl);
  await writeFile(join(out, 'index.html'), html);
}

// Polices auto-hébergées
const fonts = [
  ['@fontsource/cinzel/files/cinzel-latin-700-normal.woff2', 'cinzel-700.woff2'],
  ['@fontsource/cinzel/files/cinzel-latin-600-normal.woff2', 'cinzel-600.woff2'],
  [
    '@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2',
    'jakarta.woff2',
  ],
];
for (const [from, to] of fonts) await copyFile(join(root, 'node_modules', from), join(assets, to));

// Captures du jeu
for (const f of await readdir(join(root, 'images'))) {
  if (!f.endsWith('.png')) continue;
  await sharp(join(root, 'images', f))
    .resize({ width: 1600, withoutEnlargement: true })
    .webp({ quality: 82 })
    .toFile(join(assets, 'shots', f.replace(/\.png$/, '.webp')));
}

// Images de la page de garde du jeu
await copyFile(join(garde, 'jaquette.webp'), join(assets, 'jaquette.webp'));
await copyFile(join(garde, 'logo.webp'), join(assets, 'logo.webp'));
await copyFile(join(garde, 'icones', 'favicon-32.png'), join(assets, 'favicon-32.png'));
await copyFile(join(garde, 'icones', 'apple-touch-icon.png'), join(assets, 'apple-touch-icon.png'));
// Décor de savane des combats dessinés (fond de la section « Jouer »)
await copyFile(
  join(gameAssets, 'combat-hd', 'decor-savane.webp'),
  join(assets, 'decor-savane.webp'),
);
for (const f of await readdir(join(garde, 'peuples')))
  await copyFile(join(garde, 'peuples', f), join(assets, 'peuples', f));

// Sprites des unités, première image de l'animation de repos, pour chaque peuple
const UNITS = ['fantassin', 'lancier', 'archers', 'cavalerie', 'char', 'catapulte'];
const atlasDir = join(gameAssets, 'atlas');
for (const f of await readdir(atlasDir)) {
  const m = /^units-(\w+)\.json$/.exec(f);
  if (!m) continue;
  const atlas = JSON.parse(await readFile(join(atlasDir, f), 'utf8'));
  const sheet = join(atlasDir, atlas.meta.image);
  for (const unit of UNITS) {
    const frame = atlas.frames[`unit/${unit}/idle/0`]?.frame;
    if (!frame) continue;
    await sharp(sheet)
      .extract({ left: frame.x, top: frame.y, width: frame.w, height: frame.h })
      .png()
      .toFile(join(assets, 'units', `${m[1]}-${unit}.png`));
  }
}

console.log('Landing construite dans dist/');
