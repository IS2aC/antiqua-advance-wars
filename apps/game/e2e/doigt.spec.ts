import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { SAVE_KEY, state, waitForMode, waitForScene } from './helpers';

/** Téléphone en paysage, au doigt : le jeu choisit sa vue « tactile ». */
test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

interface PhaserLike {
  canvas: HTMLCanvasElement;
  scale: { width: number };
  scene: {
    getScene(key: string): {
      cameras: { main: { scrollX: number; scrollY: number } };
      children: { list: unknown[] };
    };
  };
}

/** Touche un point du jeu (pixels logiques), en coordonnées du monde ou de l'écran. */
async function tapLogical(page: Page, x: number, y: number, world: boolean): Promise<void> {
  const point = await page.evaluate(
    ({ x, y, world }) => {
      const game = (window as unknown as { __ANTIQUA_GAME__: PhaserLike }).__ANTIQUA_GAME__;
      const rect = game.canvas.getBoundingClientRect();
      const zoom = rect.width / game.scale.width;
      const camera = game.scene.getScene('Battle').cameras.main;
      const sx = world ? camera.scrollX : 0;
      const sy = world ? camera.scrollY : 0;
      return { x: rect.left + (x - sx) * zoom, y: rect.top + (y - sy) * zoom };
    },
    { x, y, world },
  );
  await page.touchscreen.tap(point.x, point.y);
}

/** Centre (pixels logiques d'écran) de la ligne `index` du menu ouvert (négatif : depuis la fin). */
async function menuRow(page: Page, index: number): Promise<{ x: number; y: number }> {
  return page.evaluate((index) => {
    interface Node {
      type?: string;
      visible?: boolean;
      list?: Node[];
      input?: { enabled: boolean } | null;
      getBounds?: () => { centerX: number; centerY: number };
    }
    const game = (window as unknown as { __ANTIQUA_GAME__: PhaserLike }).__ANTIQUA_GAME__;
    const containers = game.scene.getScene('Battle').children.list as Node[];
    // Le menu ouvert : le conteneur visible qui a le plus de lignes (le HUD a aussi des zones).
    const zones = containers
      .filter((c) => c.type === 'Container' && c.visible)
      .map((c) => (c.list ?? []).filter((z) => z.type === 'Zone' && z.input?.enabled))
      .sort((a, b) => b.length - a.length)[0];
    const zone = zones?.at(index);
    if (zone?.getBounds) {
      const b = zone.getBounds();
      return { x: b.centerX, y: b.centerY };
    }
    throw new Error('Aucun menu ouvert');
  }, index);
}

test('au doigt : la ligne touchée du menu de production est celle produite', async ({ page }) => {
  await page.goto('/jeu.html');
  await page.evaluate((key) => localStorage.removeItem(key), SAVE_KEY);
  await page.reload();

  await waitForScene(page, 'Title');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await waitForScene(page, 'Battle');
  await waitForMode(page, 'idle');

  // Caserne de Koush (4, 12). Avec 2 000 or, seuls le fantassin (1re ligne) et le convoi
  // (dernière ligne) sont abordables : on touche le convoi.
  await tapLogical(page, 4 * 32 + 16, 12 * 32 + 16, true);
  await waitForMode(page, 'menu');
  const row = await menuRow(page, -1);
  await tapLogical(page, row.x, row.y, false);
  await waitForMode(page, 'idle');

  const built = (await state(page)).units.find((unit) => unit.x === 4 && unit.y === 12);
  expect(built).toMatchObject({ owner: 'koush', type: 'convoi', hasActed: true });
});

/** Centre (pixels logiques d'écran) de la mini-carte, et du bouton qui l'affiche ou la cache. */
async function miniMapPoints(page: Page): Promise<{
  map: { left: number; top: number; right: number; bottom: number } | null;
  button: { x: number; y: number };
}> {
  return page.evaluate(() => {
    interface Node {
      type?: string;
      visible?: boolean;
      list?: Node[];
      input?: { enabled: boolean } | null;
      getBounds?: () => { left: number; top: number; right: number; bottom: number };
    }
    const game = (window as unknown as { __ANTIQUA_GAME__: PhaserLike }).__ANTIQUA_GAME__;
    const containers = game.scene.getScene('Battle').children.list as Node[];
    // La mini-carte : une seule zone, à côté de deux dessins (cases et cadre de vue).
    const mini = containers.find(
      (c) =>
        c.type === 'Container' &&
        (c.list ?? []).filter((n) => n.type === 'Graphics').length === 2 &&
        (c.list ?? []).some((n) => n.type === 'Zone'),
    );
    const zone = mini?.list?.find((n) => n.type === 'Zone');
    // Barre : bouton de la mini-carte, « Quitter », « Pause », « Fin de tour », dans cet ordre.
    const bar = containers.find(
      (c) =>
        c.type === 'Container' &&
        (c.list ?? []).filter((n) => n.type === 'NineSlice' && n.input).length === 4,
    );
    const button = bar?.list?.find((n) => n.type === 'NineSlice' && n.input)?.getBounds?.();
    if (!button) throw new Error('Bouton de la mini-carte introuvable');
    // Les rectangles de Phaser n'ont que des accesseurs : on les recopie en objet simple.
    const box = mini?.visible ? zone?.getBounds?.() : undefined;
    return {
      map: box ? { left: box.left, top: box.top, right: box.right, bottom: box.bottom } : null,
      button: { x: (button.left + button.right) / 2, y: (button.top + button.bottom) / 2 },
    };
  });
}

async function cameraScroll(page: Page): Promise<{ x: number; y: number }> {
  return page.evaluate(() => {
    const game = (window as unknown as { __ANTIQUA_GAME__: PhaserLike }).__ANTIQUA_GAME__;
    const camera = game.scene.getScene('Battle').cameras.main;
    return { x: camera.scrollX, y: camera.scrollY };
  });
}

test('au doigt : la mini-carte déplace la vue, et son bouton la cache', async ({ page }) => {
  await page.goto('/jeu.html?mode=ia&carte=carrefour');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await waitForScene(page, 'Battle');
  await waitForMode(page, 'idle', 20_000);

  // La vue part du QG de Koush, en haut à gauche ; on touche le coin opposé de la mini-carte.
  const before = await cameraScroll(page);
  const { map, button } = await miniMapPoints(page);
  if (!map) throw new Error('Mini-carte cachée');
  await tapLogical(page, map.right - 2, map.bottom - 2, false);
  const after = await cameraScroll(page);
  // La carte tient en largeur sur cet écran : seule la vue verticale peut défiler.
  expect(after.x).toBeGreaterThanOrEqual(before.x);
  expect(after.y).toBeGreaterThan(before.y);
  // Toucher la mini-carte ne déplace pas le curseur de case : on reste en attente.
  expect(
    await page.evaluate(() => (window as { __ANTIQUA__?: { mode(): string } }).__ANTIQUA__?.mode()),
  ).toBe('idle');

  // Le bouton la cache, et le choix est gardé.
  await tapLogical(page, button.x, button.y, false);
  expect((await miniMapPoints(page)).map).toBeNull();
  await page.reload();
  await waitForScene(page, 'Battle');
  await waitForMode(page, 'idle', 20_000);
  expect((await miniMapPoints(page)).map).toBeNull();
});

/** Centre (pixels logiques d'écran) d'un bouton de la barre : 0 mini-carte, 1 « Quitter »… */
async function barButton(page: Page, index: number): Promise<{ x: number; y: number }> {
  return page.evaluate((index) => {
    interface Node {
      type?: string;
      list?: Node[];
      input?: unknown;
      getBounds?: () => { centerX: number; centerY: number };
    }
    const game = (window as unknown as { __ANTIQUA_GAME__: PhaserLike }).__ANTIQUA_GAME__;
    const containers = game.scene.getScene('Battle').children.list as Node[];
    const buttons = containers
      .map((c) => (c.list ?? []).filter((n) => n.type === 'NineSlice' && n.input))
      .find((list) => list.length === 4);
    const bounds = buttons?.[index]?.getBounds?.();
    if (!bounds) throw new Error('Bouton de la barre introuvable');
    return { x: bounds.centerX, y: bounds.centerY };
  }, index);
}

test('au doigt : « Quitter » demande confirmation, puis sauvegarde et revient au menu', async ({
  page,
}) => {
  await page.goto('/jeu.html?mode=ia');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await waitForScene(page, 'Battle');
  await waitForMode(page, 'idle', 20_000);

  // « Non, rester » : retour à la partie, rien de sauvegardé.
  const quit = await barButton(page, 1);
  await tapLogical(page, quit.x, quit.y, false);
  await waitForMode(page, 'paused');
  let row = await menuRow(page, 0);
  await tapLogical(page, row.x, row.y, false);
  await waitForMode(page, 'idle');
  expect(await page.evaluate((key) => localStorage.getItem(key), SAVE_KEY)).toBeNull();

  // « Oui, quitter » : la partie est sauvegardée, retour à la page de garde.
  await tapLogical(page, quit.x, quit.y, false);
  await waitForMode(page, 'paused');
  row = await menuRow(page, 1);
  await tapLogical(page, row.x, row.y, false);
  await page.waitForURL((url) => !url.pathname.endsWith('jeu.html'));
  expect(await page.evaluate((key) => localStorage.getItem(key), SAVE_KEY)).not.toBeNull();
});
