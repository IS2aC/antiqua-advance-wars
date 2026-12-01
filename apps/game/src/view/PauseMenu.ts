import type Phaser from 'phaser';
import { LOGICAL_HEIGHT, LOGICAL_WIDTH } from '../config';
import { GRID } from '../ui/panels';
import { nextCombatSetting, type CombatSetting } from '../persistence/options';
import { ActionMenu } from './ActionMenu';
import { pinToScreen, uiText } from './text';

/**
 * - reprendre : retour à la partie ;
 * - quitter : la partie est sauvegardée telle quelle, puis retour au menu principal
 *   (« Continuer » la reprendra exactement là) ;
 * - abandonner : la sauvegarde est effacée, puis retour au menu principal.
 */
export type PauseChoice = 'reprendre' | 'quitter' | 'abandonner';

/** Choix intermédiaire : bascule des scènes de combat (le menu reste ouvert). */
type MenuValue = PauseChoice | 'scenes';

const MENU_TOP = GRID * 21;
const SCENE_LABELS: Readonly<Record<CombatSetting, string>> = {
  oui: 'oui',
  non: 'non',
};
/** Plus clair que le texte désactivé : il doit se lire sur le voile sombre. */
const HINT_COLOR = '#d8c8a0';

/** Menu pause : voile sombre sur la carte, titre, puis les choix (Échap = reprendre). */
export class PauseMenu {
  private readonly menu: ActionMenu;
  private readonly overlay: Phaser.GameObjects.Container;
  private readonly hint: Phaser.GameObjects.Text;
  private readonly title: Phaser.GameObjects.Text;

  constructor(scene: Phaser.Scene) {
    this.menu = new ActionMenu(scene, true, 66);
    const shade = scene.add
      .rectangle(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT, 0x000000, 0.6)
      .setOrigin(0)
      .setInteractive(); // bloque les clics sur la carte pendant la pause
    this.title = uiText(scene, LOGICAL_WIDTH / 2, GRID * 13, 'Pause', 'large', {
      outline: true,
    }).setOrigin(0.5);
    this.hint = uiText(scene, LOGICAL_WIDTH / 2, GRID * 17, '', 'small', {
      color: HINT_COLOR,
      outline: true,
    }).setOrigin(0.5);
    this.overlay = scene.add.container(0, 0, [shade, this.title, this.hint]);
    pinToScreen(this.overlay).setDepth(65).setVisible(false);
  }

  get isOpen(): boolean {
    return this.overlay.visible;
  }

  move(delta: number): void {
    this.menu.move(delta);
  }

  confirm(): void {
    this.menu.confirm();
  }

  cancel(): void {
    this.menu.cancel();
  }

  /**
   * Ouvre la pause et renvoie le choix du joueur (abandon confirmé à part).
   * `combatScenes` / `onChangeScenes` : réglage des scènes de combat (oui, non, dessinées),
   * modifiable sur place.
   */
  async open(
    combatScenes: CombatSetting,
    onChangeScenes: (setting: CombatSetting) => void,
  ): Promise<PauseChoice> {
    let scenes = combatScenes;
    this.title.setText('Pause');
    this.overlay.setVisible(true);
    try {
      for (;;) {
        this.hint.setText('Quitter garde la partie : « Continuer » la reprendra ici.');
        const choice = await this.menu.open<MenuValue>(
          [
            { value: 'reprendre', label: 'Reprendre' },
            { value: 'scenes', label: 'Scènes de combat', detail: SCENE_LABELS[scenes] },
            { value: 'quitter', label: 'Sauvegarder et quitter' },
            { value: 'abandonner', label: 'Abandonner la partie' },
          ],
          { top: MENU_TOP },
        );
        if (choice === 'scenes') {
          scenes = nextCombatSetting(scenes);
          onChangeScenes(scenes);
          continue;
        }
        if (choice !== 'abandonner') return choice ?? 'reprendre';

        this.hint.setText('La partie sera perdue : impossible de la reprendre.');
        const sure = await this.menu.open(
          [
            { value: 'non', label: 'Non, revenir' },
            { value: 'oui', label: 'Oui, abandonner' },
          ],
          { top: MENU_TOP },
        );
        if (sure === 'oui') return 'abandonner';
      }
    } finally {
      this.overlay.setVisible(false);
    }
  }

  /**
   * Bouton « Quitter » du HUD : confirmation, puis vrai si le joueur quitte. `hint` dit ce
   * que devient la partie (sauvegardée ici, ou gardée par le serveur en ligne).
   */
  async confirmQuit(hint: string): Promise<boolean> {
    this.title.setText('Quitter ?');
    this.hint.setText(hint);
    this.overlay.setVisible(true);
    try {
      const choice = await this.menu.open(
        [
          { value: 'rester', label: 'Non, rester' },
          { value: 'quitter', label: 'Oui, quitter' },
        ],
        { top: MENU_TOP },
      );
      return choice === 'quitter';
    } finally {
      this.overlay.setVisible(false);
    }
  }
}
