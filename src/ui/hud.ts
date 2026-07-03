/** In-game HUD: vitals, ammo, keys, crosshair, message line, level tag. */

const CSS = `
#hud { position: fixed; inset: 0; pointer-events: none; z-index: 5; font-family: 'Courier New', monospace; user-select: none; }
#hud .xhair { position: absolute; left: 50%; top: 50%; transform: translate(-50%,-50%); color: #d8d2c8; font-size: 18px; text-shadow: 0 0 4px #000; opacity: .85; }
#hud .bar { position: absolute; left: 0; right: 0; bottom: 0; display: flex; justify-content: space-between; align-items: flex-end; padding: 10px 18px; background: linear-gradient(transparent, rgba(0,0,0,.55)); }
#hud .stat { display: flex; flex-direction: column; align-items: center; min-width: 90px; }
#hud .stat .num { font-size: 34px; font-weight: 700; color: #d8d2c8; text-shadow: 0 0 8px #000, 0 0 3px #000; line-height: 1; }
#hud .stat .lbl { font-size: 11px; letter-spacing: .25em; color: #8f887c; margin-top: 3px; }
#hud .stat .num.low { color: #e0442a; }
#hud .keys { display: flex; gap: 8px; margin-bottom: 6px; }
#hud .key { width: 14px; height: 22px; border-radius: 3px; opacity: .25; box-shadow: 0 0 6px #000; }
#hud .key.have { opacity: 1; box-shadow: 0 0 9px currentColor; }
#hud .key.red { background: #e03a2a; color: #e03a2a; }
#hud .key.blue { background: #2a6ae0; color: #2a6ae0; }
#hud .msg { position: absolute; top: 12%; left: 50%; transform: translateX(-50%); font-size: 20px; letter-spacing: .2em;
  color: #e8d9a0; text-shadow: 0 0 8px #000; opacity: 0; transition: opacity .25s; white-space: nowrap; }
#hud .tag { position: absolute; top: 10px; right: 14px; font-size: 12px; letter-spacing: .15em; color: #6a655c; text-shadow: 0 0 4px #000; }
#hud .weapon { font-size: 13px; letter-spacing: .2em; color: #8f887c; margin-top: 2px; }
`;

export class Hud {
  private root: HTMLDivElement;
  private health: HTMLElement;
  private armor: HTMLElement;
  private ammo: HTMLElement;
  private weapon: HTMLElement;
  private keyRed: HTMLElement;
  private keyBlue: HTMLElement;
  private msg: HTMLElement;
  private tag: HTMLElement;
  private msgTimer = 0;

  constructor() {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    this.root = document.createElement('div');
    this.root.id = 'hud';
    this.root.innerHTML = `
      <div class="xhair">+</div>
      <div class="msg"></div>
      <div class="tag"></div>
      <div class="bar">
        <div class="stat"><div class="num" data-h>100</div><div class="lbl">HEALTH</div></div>
        <div class="stat"><div class="num" data-a>0</div><div class="lbl">ARMOR</div></div>
        <div class="stat">
          <div class="keys">
            <div class="key red" data-kr></div>
            <div class="key blue" data-kb></div>
          </div>
          <div class="lbl">KEYS</div>
        </div>
        <div class="stat"><div class="num" data-m>&infin;</div><div class="lbl">AMMO</div><div class="weapon" data-w>PISTOL</div></div>
      </div>`;
    document.body.appendChild(this.root);
    this.health = this.root.querySelector('[data-h]')!;
    this.armor = this.root.querySelector('[data-a]')!;
    this.ammo = this.root.querySelector('[data-m]')!;
    this.weapon = this.root.querySelector('[data-w]')!;
    this.keyRed = this.root.querySelector('[data-kr]')!;
    this.keyBlue = this.root.querySelector('[data-kb]')!;
    this.msg = this.root.querySelector('.msg')!;
    this.tag = this.root.querySelector('.tag')!;
  }

  setVisible(v: boolean): void {
    this.root.style.display = v ? 'block' : 'none';
  }

  setTag(text: string): void {
    this.tag.textContent = text;
  }

  set(health: number, armor: number, weapon: string, ammo: number | null, keys: Set<string>): void {
    const h = Math.max(0, Math.ceil(health));
    this.health.textContent = String(h);
    this.health.classList.toggle('low', h <= 30);
    this.armor.textContent = String(Math.max(0, armor));
    this.ammo.innerHTML = ammo === null ? '&infin;' : String(ammo);
    this.ammo.classList.toggle('low', ammo !== null && ammo <= 5);
    this.weapon.textContent = weapon.toUpperCase();
    this.keyRed.classList.toggle('have', keys.has('red'));
    this.keyBlue.classList.toggle('have', keys.has('blue'));
  }

  message(text: string): void {
    this.msg.textContent = text;
    this.msg.style.opacity = '1';
    this.msgTimer = 2.4;
  }

  update(dt: number): void {
    if (this.msgTimer > 0) {
      this.msgTimer -= dt;
      if (this.msgTimer <= 0) this.msg.style.opacity = '0';
    }
  }
}
