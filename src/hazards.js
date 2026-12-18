// Les 3 dangers & chaos : Boussole Folle, Chant des Sirènes (bouclier corne),
// Mutinerie de l'équipage (moral) + coque -> Kraken.
import { clamp } from './config.js';

export const MUTINY_BANNERS = [
  ["MUTINERIE !", "L'équipage prend la barre ! « On fait demi-tour, mousse ! »"],
  ["MUTINERIE !", "Le cuisinier a pris le gouvernail. La soupe sera prête… jamais."],
  ["MUTINERIE !", "Les mouettes ont voté. Le capitaine est destitué pendant 5 s."],
  ["MUTINERIE !", "« Capitaine, vos ordres sont… discutés. » — Le perroquet, 5 s durant."]
];

export class Hazards {
  constructor() { this.reset(); }

  reset() {
    this.morale = 100;
    this.hull = 100;
    this.madness = 0;          // accumulation près des rochers
    this.invertUntil = 0;      // boussole folle : gauche/droite inversés
    this.mutinyUntil = 0;      // équipage aux commandes
    this.sirenShieldUntil = 0; // corne de brume active
    this.compassCooldownUntil = 0;
  }

  nowMutiny(now) { return now < this.mutinyUntil; }
  nowInverted(now) { return now < this.invertUntil && !this.nowMutiny(now); }
  sirenShielded(now) { return now < this.sirenShieldUntil; }

  useHorn(now) { this.sirenShieldUntil = now + 4; }

  ringBonus() { this.morale = clamp(this.morale + 4, 0, 100); }

  // Bouteille à la mer ramassée : vrai coup de moral (+10 %)
  bottleBonus() { this.morale = clamp(this.morale + 10, 0, 100); }

  // Frappe du Kraken : dégâts coque + moral (peut déclencher mutinerie ou naufrage)
  krakenStrike(now) { return this.damage(15, 20, now); }

  // Victoire au mini-jeu Invaders : l'équipage est euphorique
  restoreMorale() { this.morale = 100; }

  // Applique un delta de moral ; déclenche la mutinerie à 0 %.
  // Retourne true si la mutinerie vient de se déclencher.
  applyMorale(delta, now) {
    this.morale = clamp(this.morale + delta, 0, 100);
    if (this.morale <= 0 && !this.nowMutiny(now)) {
      this.mutinyUntil = now + 5;
      this.morale = 50; // remonte après la prise de pouvoir (le temps de la honte)
      return true;
    }
    return false;
  }

  // Collision : dégâts coque + moral. Retourne 'kraken' | 'mutiny' | null
  damage(hullLoss, moraleLoss, now) {
    this.hull = clamp(this.hull - hullLoss, 0, 100);
    let mutiny = false;
    this.morale = clamp(this.morale - moraleLoss, 0, 100);
    if (this.morale <= 0 && !this.nowMutiny(now)) {
      this.mutinyUntil = now + 5;
      this.morale = 50;
      mutiny = true;
    }
    if (this.hull <= 0) return 'kraken';
    return mutiny ? 'mutiny' : null;
  }

  // Boussole Folle : rester près des rochers rend la boussole folle.
  // Retourne true au moment où elle s'affole (inversion 5 s).
  updateMadness(dt, nearRock, now) {
    if (nearRock && now >= this.compassCooldownUntil && !this.nowMutiny(now)) {
      this.madness += dt;
      if (this.madness >= 2.2) {
        this.invertUntil = now + 5;
        this.compassCooldownUntil = now + 9;
        this.madness = 0;
        return true;
      }
    } else {
      this.madness = Math.max(0, this.madness - dt * 1.5);
    }
    return false;
  }

  isCrazy(now) {
    return now < this.invertUntil || this.madness > 0.9;
  }
}
