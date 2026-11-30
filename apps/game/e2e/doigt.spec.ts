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
