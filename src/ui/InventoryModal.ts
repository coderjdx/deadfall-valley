import { CONSUMABLE_META } from '../data/catalog';
import type { ConsumableType, Survivor } from '../types/game';

export interface InventoryActions {
  onEquipMelee: (index: number) => void;
  onEquipRanged: (index: number) => void;
  onUseItem: (type: ConsumableType) => void;
  onDropRucksack: () => void;
  onNewRun?: () => void;
  onClose: () => void;
}

export class InventoryModal {
  private modal: HTMLElement;
  private body: HTMLElement;
  private newRunBtn!: HTMLButtonElement;
  private newRunConfirmArmed = false;
  private newRunConfirmTimer: number | null = null;
  private actions: InventoryActions;
  public isOpen = false;

  constructor(root: HTMLElement, actions: InventoryActions) {
    this.actions = actions;
    this.modal = document.createElement('div');
    this.modal.id = 'inventory-modal';
    this.modal.className = 'modal-backdrop hidden';
    this.modal.innerHTML = `
      <div class="inv-card panel">
        <div class="inv-header">
          <div>
            <div class="eyebrow">SURVIVOR BACKPACK & LOADOUT</div>
            <h2 id="inv-title">Marcus Vance</h2>
          </div>
          <div class="inv-header-actions">
            <button id="btn-inv-newrun" class="hud-btn" type="button">New Run</button>
            <button id="btn-inv-close" class="hud-btn" type="button">Close<span class="key-hint"> [Tab]</span></button>
          </div>
        </div>
        <div id="inv-body" class="inv-body"></div>
      </div>
    `;
    root.appendChild(this.modal);
    this.body = this.modal.querySelector('#inv-body')!;
    this.newRunBtn = this.modal.querySelector('#btn-inv-newrun')!;
    this.modal.querySelector('#btn-inv-close')!.addEventListener('click', () => this.actions.onClose());
    this.newRunBtn.addEventListener('click', () => {
      if (!this.newRunConfirmArmed) {
        this.newRunConfirmArmed = true;
        this.newRunBtn.textContent = 'Confirm Reset?';
        this.newRunBtn.classList.add('danger');
        if (this.newRunConfirmTimer !== null) {
          window.clearTimeout(this.newRunConfirmTimer);
        }
        this.newRunConfirmTimer = window.setTimeout(() => {
          this.resetNewRunConfirm();
        }, 3000);
        return;
      }
      this.resetNewRunConfirm();
      this.actions.onNewRun?.();
    });
  }

  private resetNewRunConfirm(): void {
    this.newRunConfirmArmed = false;
    if (this.newRunConfirmTimer !== null) {
      window.clearTimeout(this.newRunConfirmTimer);
      this.newRunConfirmTimer = null;
    }
    this.newRunBtn.textContent = 'New Run';
    this.newRunBtn.classList.remove('danger');
  }

  public setOpen(open: boolean, player?: Survivor): void {
    this.isOpen = open;
    this.modal.classList.toggle('hidden', !open);
    if (!open) {
      this.resetNewRunConfirm();
    } else if (player) {
      this.render(player);
    }
  }

  public render(player: Survivor): void {
    const title = this.modal.querySelector('#inv-title');
    if (title) {
      title.textContent = `${player.name} — ${player.traits.join(' • ')}`;
    }

    const consumablesHtml = (['bandage', 'snacks', 'plague_cure', 'firecracker', 'molotov'] as ConsumableType[])
      .map((k) => {
        const meta = CONSUMABLE_META[k];
        const count = player.consumables[k];
        const canUse = k === 'bandage' || k === 'snacks' || k === 'plague_cure';
        return `
          <div class="inv-row">
            <div>
              <strong>${meta.name} <span class="qty">x${count}</span></strong>
              <small>${meta.description}</small>
            </div>
            ${
              canUse
                ? `<button class="hud-btn" data-use="${k}" ${count <= 0 ? 'disabled' : ''}>Use</button>`
                : `<span class="tag">Throw<span class="key-hint"> [Q]</span></span>`
            }
          </div>
        `;
      })
      .join('');

    const meleeHtml = player.stashedMelee.length
      ? player.stashedMelee
          .map(
            (w, i) => `
          <div class="inv-row">
            <div>
              <strong>${w.name}</strong>
              <small>DMG ${w.damage} • Reach ${w.range} • ${w.style.toUpperCase()}</small>
            </div>
            <button class="hud-btn" data-melee="${i}">Equip</button>
          </div>
        `,
          )
          .join('')
      : '<div class="empty-note">No extra melee weapons in backpack.</div>';

    const rangedHtml = player.stashedRanged.length
      ? player.stashedRanged
          .map(
            (w, i) => `
          <div class="inv-row">
            <div>
              <strong>${w.name}</strong>
              <small>DMG ${w.damage}x${w.pellets} • Mag ${w.ammoInMag}/${w.magSize}</small>
            </div>
            <button class="hud-btn" data-ranged="${i}">Equip</button>
          </div>
        `,
          )
          .join('')
      : '<div class="empty-note">No extra firearms in backpack.</div>';

    this.body.innerHTML = `
      <div class="inv-section">
        <h3>Equipped Gear</h3>
        <div class="inv-row">
          <div>
            <strong>Melee: ${player.meleeWeapon.name}</strong>
            <small>DMG ${player.meleeWeapon.damage} • Durability ${player.meleeWeapon.durability}/${player.meleeWeapon.maxDurability}</small>
          </div>
          <span class="tag active">EQUIPPED</span>
        </div>
        <div class="inv-row">
          <div>
            <strong>Firearm: ${player.rangedWeapon.name}</strong>
            <small>Loaded ${player.rangedWeapon.ammoInMag}/${player.rangedWeapon.magSize} • Reserve ${player.ammoReserve} rounds</small>
          </div>
          <span class="tag active">EQUIPPED</span>
        </div>
        <div class="inv-row">
          <div>
            <strong>Rucksack: ${player.rucksack ? player.rucksack.label : 'None'}</strong>
            <small>${player.rucksack ? 'Slows sprint slightly; deposit at Home Base.' : 'Search stores & homes for bulk resource rucksacks.'}</small>
          </div>
          ${
            player.rucksack
              ? '<button id="btn-drop-ruck" class="hud-btn danger">Drop</button>'
              : '<span class="tag">EMPTY</span>'
          }
        </div>
      </div>

      <div class="inv-section">
        <h3>Supplies & Medicine</h3>
        ${consumablesHtml}
      </div>

      <div class="inv-section">
        <h3>Stashed Melee</h3>
        ${meleeHtml}
      </div>

      <div class="inv-section">
        <h3>Stashed Firearms</h3>
        ${rangedHtml}
      </div>
    `;

    this.body.querySelectorAll('button[data-use]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const type = (btn as HTMLElement).dataset.use as ConsumableType;
        this.actions.onUseItem(type);
        this.render(player);
      });
    });

    this.body.querySelectorAll('button[data-melee]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number((btn as HTMLElement).dataset.melee);
        this.actions.onEquipMelee(idx);
        this.render(player);
      });
    });

    this.body.querySelectorAll('button[data-ranged]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number((btn as HTMLElement).dataset.ranged);
        this.actions.onEquipRanged(idx);
        this.render(player);
      });
    });

    const dropBtn = this.body.querySelector('#btn-drop-ruck');
    if (dropBtn) {
      dropBtn.addEventListener('click', () => {
        this.actions.onDropRucksack();
        this.render(player);
      });
    }
  }
}
