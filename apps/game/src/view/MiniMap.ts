import Phaser from 'phaser';
import { terrainAt, type GameState } from '@antiqua/engine';
import { TILE_SIZE } from '../config';
import { GRID, panel } from '../ui/panels';
import { pinToScreen } from './text';
import { NEUTRAL_COLOR, TEAM_RAMPS, TERRAIN_COLORS } from './palette';

/** Côté le plus long de la carte en réduction, en pixels logiques. */
const MAX_SIZE = GRID * 12;
const PADDING = 4;

/**
 * Mini-carte : toute la carte en réduction (terrain, bâtiments à la couleur de leur camp,
 * unités en points), avec le cadre de ce que montre l'écran. La toucher ou la cliquer centre
 * la vue sur ce point ; on peut aussi y glisser le doigt. Le HUD la place et l'affiche.
 */
export class MiniMap {
  private readonly container: Phaser.GameObjects.Container;
  private readonly background: Phaser.GameObjects.NineSlice;
  private readonly tiles: Phaser.GameObjects.Graphics;
  private readonly frame: Phaser.GameObjects.Graphics;
  private readonly zone: Phaser.GameObjects.Zone;
  /** Pixels de mini-carte par case. */
  private scale = 4;
  private mapWidth = 0;
  private mapHeight = 0;
  private lastScroll = { x: Number.NaN, y: Number.NaN };
  private dragging = false;

  constructor(
    private readonly scene: Phaser.Scene,
    /** Centre la vue sur ce point du monde. */
    private readonly onJump: (worldX: number, worldY: number) => void,
  ) {
    this.background = panel(scene, 0, 0, 32, 32);
    this.tiles = scene.add.graphics();
    this.frame = scene.add.graphics();
    this.zone = scene.add.zone(PADDING, PADDING, 1, 1).setOrigin(0).setInteractive();
    this.container = scene.add.container(0, 0, [
      this.background,
      this.tiles,
      this.frame,
      this.zone,
    ]);
    pinToScreen(this.container).setDepth(40);

    this.zone.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (!pointer.leftButtonDown()) return;
      this.dragging = true;
      this.jump(pointer);
    });
    scene.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      if (this.dragging && pointer.isDown) this.jump(pointer);
    });
    scene.input.on('pointerup', () => (this.dragging = false));
    scene.events.on(Phaser.Scenes.Events.POST_UPDATE, () => this.drawFrame());
  }

  get width(): number {
    return this.mapWidth * this.scale + PADDING * 2;
  }

  get height(): number {
    return this.mapHeight * this.scale + PADDING * 2;
  }

  /** Vrai si la carte dépasse l'écran : sans cela, la mini-carte n'apporte rien. */
  get useful(): boolean {
    const camera = this.scene.cameras.main;
    return this.mapWidth * TILE_SIZE > camera.width || this.mapHeight * TILE_SIZE > camera.height;
  }

  setPosition(x: number, y: number): void {
    this.container.setPosition(Math.round(x), Math.round(y));
  }

  setVisible(visible: boolean): void {
    this.container.setVisible(visible);
    if (!visible) this.dragging = false;
  }

  sync(state: GameState): void {
    const { width, height } = state.map;
    if (width !== this.mapWidth || height !== this.mapHeight) {
      this.mapWidth = width;
      this.mapHeight = height;
      this.scale = Phaser.Math.Clamp(Math.floor(MAX_SIZE / Math.max(width, height)), 2, 4);
      this.background.setSize(this.width, this.height);
      this.zone.setSize(width * this.scale, height * this.scale);
    }

    const s = this.scale;
    const g = this.tiles.clear();
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const terrain = terrainAt(state.map, x, y);
        if (!terrain) continue;
        g.fillStyle(TERRAIN_COLORS[terrain], 1);
        g.fillRect(PADDING + x * s, PADDING + y * s, s, s);
      }
    }
    // Bâtiments : la case entière, sombre, à la couleur du camp (gris clair si neutres).
    for (const building of state.buildings) {
      g.fillStyle(building.owner ? TEAM_RAMPS[building.owner][1] : NEUTRAL_COLOR, 1);
      g.fillRect(PADDING + building.x * s, PADDING + building.y * s, s, s);
    }
    // Unités : un point clair au centre de la case.
    const dot = Math.max(2, s - 2);
    const inset = (s - dot) / 2;
    for (const unit of state.units) {
      g.fillStyle(TEAM_RAMPS[unit.owner][3], 1);
      g.fillRect(PADDING + unit.x * s + inset, PADDING + unit.y * s + inset, dot, dot);
    }
    this.lastScroll = { x: Number.NaN, y: Number.NaN };
    this.drawFrame();
  }

  /** Cadre de la vue : redessiné seulement quand la caméra a bougé. */
  private drawFrame(): void {
    if (!this.container.visible) return;
    const camera = this.scene.cameras.main;
    if (camera.scrollX === this.lastScroll.x && camera.scrollY === this.lastScroll.y) return;
    this.lastScroll = { x: camera.scrollX, y: camera.scrollY };
    const k = this.scale / TILE_SIZE;
    const w = Math.min(camera.width, this.mapWidth * TILE_SIZE) * k;
    const h = Math.min(camera.height, this.mapHeight * TILE_SIZE) * k;
    this.frame
      .clear()
      .lineStyle(1, 0xfff4c8, 1)
      .strokeRect(
        Math.round(PADDING + camera.scrollX * k) + 0.5,
        Math.round(PADDING + camera.scrollY * k) + 0.5,
        Math.round(w) - 1,
        Math.round(h) - 1,
      );
  }

  private jump(pointer: Phaser.Input.Pointer): void {
    // Coordonnées écran du pointeur, ramenées à la carte (le conteneur est fixé à l'écran).
    const localX = pointer.x - this.container.x - PADDING;
    const localY = pointer.y - this.container.y - PADDING;
    const k = TILE_SIZE / this.scale;
    this.onJump(
      Phaser.Math.Clamp(localX, 0, this.mapWidth * this.scale) * k,
      Phaser.Math.Clamp(localY, 0, this.mapHeight * this.scale) * k,
    );
  }
}
