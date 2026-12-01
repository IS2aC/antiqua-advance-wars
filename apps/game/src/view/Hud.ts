import type Phaser from 'phaser';
import {
  CAPTURE_POINTS,
  FACTIONS,
  TERRAINS,
  UNITS,
  buildingAt,
  displayHp,
  terrainAt,
  unitAt,
  type GameState,
  type Position,
} from '@antiqua/engine';
import { LOGICAL_HEIGHT, LOGICAL_WIDTH, TILE_SIZE } from '../config';
import { GRID, panel, snap } from '../ui/panels';
import { pinToScreen, uiText } from './text';
import { DISABLED_TEXT_COLOR, TEAM_COLORS } from './palette';
import { MiniMap } from './MiniMap';
import { loadOptions, saveOptions } from '../persistence/options';

const MARGIN = 4;
const BAR_H = GRID * 3;
const BUTTON_W = GRID * 13;
const ICON_W = GRID * 3;
const INFO_W = GRID * 24;
const PIP = 5;
/** Place de la pastille et des marges autour du texte d'état. */
const STATUS_PAD = 32;

const formatGold = (amount: number) => amount.toLocaleString('fr-FR').replace(/\s/g, ' ');

/**
 * HUD : barre d'état (jour, camp, or), bouton « Fin de tour », et panneau d'informations
 * (terrain sous le curseur, unité éventuelle). Le panneau se place toujours du côté opposé
 * au curseur pour ne jamais masquer la case visée ; la barre passe en bas quand le curseur
 * monte sous elle.
 */
export class Hud {
  private readonly bar: Phaser.GameObjects.Container;
  private readonly status: Phaser.GameObjects.Text;
  private readonly statusPanel: Phaser.GameObjects.NineSlice;
  private readonly teamPip: Phaser.GameObjects.Rectangle;
  private readonly button: Phaser.GameObjects.NineSlice;
  private readonly buttonLabel: Phaser.GameObjects.Text;
  private readonly pauseButton: Phaser.GameObjects.NineSlice;
  private readonly pauseLabel: Phaser.GameObjects.Text;
  private readonly quitButton: Phaser.GameObjects.NineSlice;
  private readonly quitLabel: Phaser.GameObjects.Text;
  private readonly mapButton: Phaser.GameObjects.NineSlice;
  private readonly mapIcon: Phaser.GameObjects.Graphics;
  private readonly miniMap: MiniMap;
  private miniMapShown = loadOptions().miniMap;
  private visible = true;

  private readonly info: Phaser.GameObjects.Container;
  private readonly infoPanel: Phaser.GameObjects.NineSlice;
  private readonly terrainName: Phaser.GameObjects.Text;
  private readonly terrainDetail: Phaser.GameObjects.Text;
  private readonly defensePips: Phaser.GameObjects.Graphics;
  private readonly unitName: Phaser.GameObjects.Text;
  private readonly unitDetail: Phaser.GameObjects.Text;
  private readonly unitPip: Phaser.GameObjects.Rectangle;
  private infoOnLeft = true;

  /**
   * `onButton` : clic sur le bouton en haut à droite (« Fin de tour », ou « Accélérer ») ;
   * `onPause` : bouton « Pause », juste à sa gauche ; `onQuit` : bouton « Quitter » ;
   * `onLook` : centrer la vue sur un point du monde (toucher la mini-carte).
   */
  constructor(
    scene: Phaser.Scene,
    onButton: () => void,
    onPause: () => void,
    onQuit: () => void,
    onLook: (worldX: number, worldY: number) => void,
  ) {
    // ——— Barre d'état ———
    this.statusPanel = panel(scene, MARGIN, 0, 200, BAR_H);
    this.teamPip = scene.add.rectangle(MARGIN + 8, BAR_H / 2, 6, 6, 0xffffff).setOrigin(0, 0.5);
    this.status = uiText(scene, MARGIN + 20, 4, '');

    // Boutons, de droite à gauche : « Fin de tour », « Pause », « Quitter », mini-carte.
    // Pause et Quitter sont écrits en toutes lettres : au téléphone, une icône seule se
    // remarque mal.
    let right = LOGICAL_WIDTH - MARGIN;
    const addButton = (width: number, onClick: () => void) => {
      const x = right - width;
      right = x - MARGIN;
      const button = panel(scene, x, 0, width, BAR_H, 'button');
      button.setInteractive({ useHandCursor: true });
      button.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
        if (pointer.leftButtonDown()) onClick();
      });
      button.on('pointerover', () => button.setTint(0xffe0a0));
      button.on('pointerout', () => button.clearTint());
      return button;
    };
    const addLabel = (button: Phaser.GameObjects.NineSlice, text: string) =>
      uiText(scene, button.x + button.width / 2, 4, text).setOrigin(0.5, 0);
    const widthFor = (text: string) => {
      const probe = uiText(scene, 0, 0, text);
      const width = probe.width;
      probe.destroy();
      return snap(width + GRID * 2);
    };

    this.button = addButton(BUTTON_W, onButton);
    this.buttonLabel = addLabel(this.button, 'Fin de tour');
    this.pauseButton = addButton(widthFor('Pause'), onPause);
    this.pauseLabel = addLabel(this.pauseButton, 'Pause');
    this.quitButton = addButton(widthFor('Quitter'), onQuit);
    this.quitLabel = addLabel(this.quitButton, 'Quitter');

    // Bouton de la mini-carte : une petite carte quadrillée.
    this.mapButton = addButton(ICON_W, () => this.toggleMiniMap());
    const mapX = this.mapButton.x;
    this.mapIcon = scene.add.graphics();
    this.mapIcon.lineStyle(1, 0xfff4c8, 1).strokeRect(mapX + 6.5, 6.5, 11, 11);
    this.mapIcon
      .fillStyle(0xfff4c8, 1)
      .fillRect(mapX + 9, 9, 3, 3)
      .fillRect(mapX + 13, 13, 2, 2);

    this.bar = scene.add.container(0, MARGIN, [
      this.statusPanel,
      this.teamPip,
      this.status,
      this.mapButton,
      this.mapIcon,
      this.quitButton,
      this.quitLabel,
      this.pauseButton,
      this.pauseLabel,
      this.button,
      this.buttonLabel,
    ]);
    pinToScreen(this.bar).setDepth(40);

    // ——— Panneau terrain / unité ———
    this.infoPanel = panel(scene, 0, 0, INFO_W, GRID * 5);
    this.terrainName = uiText(scene, GRID, GRID - 2, '');
    this.defensePips = scene.add.graphics();
    this.terrainDetail = uiText(scene, GRID, GRID * 3 - 4, '', 'small', {
      color: DISABLED_TEXT_COLOR,
    });
    this.unitPip = scene.add.rectangle(GRID, GRID * 5 + 7, 6, 6, 0xffffff).setOrigin(0);
    this.unitName = uiText(scene, GRID + 10, GRID * 5 + 2, '');
    this.unitDetail = uiText(scene, GRID, GRID * 7 + 2, '', 'small');
    this.info = scene.add.container(0, 0, [
      this.infoPanel,
      this.terrainName,
      this.defensePips,
      this.terrainDetail,
      this.unitPip,
      this.unitName,
      this.unitDetail,
    ]);
    pinToScreen(this.info).setDepth(40);

    this.miniMap = new MiniMap(scene, onLook);
  }

  sync(state: GameState): void {
    // La mini-carte d'abord : son bouton compte dans la place laissée au texte d'état.
    this.miniMap.sync(state);
    this.refreshMiniMap();
    const player = state.players.find((candidate) => candidate.id === state.currentPlayer);
    const name = FACTIONS[state.currentPlayer].name;
    // Défense de forteresse : jours à tenir encore.
    const siege = state.siege
      ? ` · tenir ${Math.max(0, state.siege.untilDay - state.day + 1)} j`
      : '';
    const gold = `${formatGold(player?.funds ?? 0)} or`;
    // Écran étroit (téléphone) : sans le nom du peuple (la pastille a sa couleur), puis
    // sans « Jour », pour ne pas passer sous les boutons.
    const room = this.leftmostButton().x - MARGIN * 2 - STATUS_PAD;
    const variants = [
      `Jour ${state.day} · ${name} · ${gold}${siege}`,
      `Jour ${state.day} · ${gold}${siege}`,
      `J${state.day} · ${gold}${siege}`,
    ];
    for (const text of variants) {
      this.status.setText(text);
      if (this.status.width <= room) break;
    }
    this.statusPanel.setSize(Math.ceil((this.status.width + STATUS_PAD) / GRID) * GRID, BAR_H);
    this.teamPip.setFillStyle(TEAM_COLORS[state.currentPlayer]);
    this.placeInfo();
  }

  /** Met à jour le panneau d'informations pour la case visée. */
  inspect(state: GameState, tile: Position): void {
    const terrain = terrainAt(state.map, tile.x, tile.y);
    if (!terrain) return;
    const stats = TERRAINS[terrain];
    const building = buildingAt(state, tile.x, tile.y);
    this.terrainName.setText(stats.name);

    // Étoiles de défense : 4 pastilles, allumées selon le terrain.
    const g = this.defensePips.clear();
    const pipsX = INFO_W - GRID - 4 * (PIP + 2);
    for (let i = 0; i < 4; i++) {
      g.fillStyle(i < stats.defense ? 0xffd166 : 0x4a3626, 1);
      g.fillRect(pipsX + i * (PIP + 2), GRID + 2, PIP, PIP);
    }

    const details: string[] = [];
    if (building) {
      details.push(building.owner ? FACTIONS[building.owner].name : 'Neutre');
      if (building.capturePoints < CAPTURE_POINTS) {
        details.push(`capture ${building.capturePoints}/${CAPTURE_POINTS}`);
      }
      details.push(`+${formatGold(stats.income)} or`);
    } else {
      details.push(`défense ${stats.defense}`);
    }
    this.terrainDetail.setText(details.join(' · '));

    const unit = unitAt(state, tile.x, tile.y);
    const hasUnit = unit !== undefined;
    this.unitName.setVisible(hasUnit);
    this.unitDetail.setVisible(hasUnit);
    this.unitPip.setVisible(hasUnit);
    if (unit) {
      const unitStats = UNITS[unit.type];
      const range =
        unitStats.minRange === unitStats.maxRange
          ? `${unitStats.maxRange}`
          : `${unitStats.minRange}–${unitStats.maxRange}`;
      this.unitPip.setFillStyle(TEAM_COLORS[unit.owner]);
      this.unitName.setText(`${unitStats.name}${unit.hasActed ? ' (a agi)' : ''}`);
      this.unitDetail.setText(
        `PV ${displayHp(unit.hp)}/10 · dépl. ${unitStats.move} · portée ${range}`,
      );
    }
    this.infoPanel.setSize(INFO_W, hasUnit ? GRID * 10 : GRID * 5);
    this.placeInfo();
  }

  /** Place la barre et le panneau du côté opposé au curseur (coordonnées écran de la case). */
  avoid(screenX: number, screenY: number): void {
    const barAtTop = this.bar.y < LOGICAL_HEIGHT / 2;
    if (barAtTop && screenY < BAR_H + MARGIN) this.bar.setY(LOGICAL_HEIGHT - BAR_H - MARGIN);
    else if (!barAtTop && screenY > LOGICAL_HEIGHT - BAR_H * 2 - MARGIN) this.bar.setY(MARGIN);
    this.infoOnLeft = screenX + TILE_SIZE / 2 > LOGICAL_WIDTH / 2;
    this.placeInfo();
  }

  /** Libellé du bouton : « Fin de tour » pendant le tour du joueur, « Accélérer » pendant l'IA. */
  setButtonLabel(text: string): void {
    this.buttonLabel.setText(text);
  }

  /** Pause et Quitter indisponibles pendant le tour de l'IA : les boutons sont estompés. */
  setPauseEnabled(enabled: boolean): void {
    const alpha = enabled ? 1 : 0.4;
    for (const object of [this.pauseButton, this.pauseLabel, this.quitButton, this.quitLabel]) {
      object.setAlpha(alpha);
    }
  }

  /** Bouton le plus à gauche de la barre (la mini-carte n'a de bouton que si elle sert). */
  private leftmostButton(): Phaser.GameObjects.NineSlice {
    return this.mapButton.visible ? this.mapButton : this.quitButton;
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.bar.setVisible(visible);
    this.info.setVisible(visible);
    this.refreshMiniMap();
  }

  private toggleMiniMap(): void {
    this.miniMapShown = !this.miniMapShown;
    saveOptions({ ...loadOptions(), miniMap: this.miniMapShown });
    this.refreshMiniMap();
  }

  /** Bouton et mini-carte seulement si la carte dépasse l'écran. */
  private refreshMiniMap(): void {
    const useful = this.miniMap.useful;
    this.mapButton.setVisible(useful);
    this.mapIcon.setVisible(useful).setAlpha(this.miniMapShown ? 1 : 0.5);
    this.miniMap.setVisible(this.visible && useful && this.miniMapShown);
  }

  /**
   * Panneau d'informations en bas (en haut si la barre est en bas), du côté opposé au
   * curseur ; la mini-carte du même côté, à l'autre bout, contre la barre.
   */
  private placeInfo(): void {
    const height = this.infoPanel.height;
    const barAtBottom = this.bar.y > LOGICAL_HEIGHT / 2;
    const y = barAtBottom ? BAR_H + MARGIN * 2 : LOGICAL_HEIGHT - height - MARGIN;
    const x = this.infoOnLeft ? MARGIN : LOGICAL_WIDTH - INFO_W - MARGIN;
    this.info.setPosition(x, y);

    const mapX = this.infoOnLeft ? MARGIN : LOGICAL_WIDTH - this.miniMap.width - MARGIN;
    const mapY = barAtBottom
      ? LOGICAL_HEIGHT - BAR_H - MARGIN * 2 - this.miniMap.height
      : BAR_H + MARGIN * 2;
    this.miniMap.setPosition(mapX, mapY);
  }
}
