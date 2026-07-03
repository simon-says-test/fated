/** Full-screen menu overlays: title (seed entry), intermission, death, victory, pause. */

import { randomSeedString } from '../core/rng';

const CSS = `
#menu { position: fixed; inset: 0; z-index: 20; display: flex; align-items: center; justify-content: center;
  background: radial-gradient(ellipse at center, rgba(20,8,6,.88), rgba(0,0,0,.96)); font-family: 'Courier New', monospace; color: #c8c2b8; }
#menu .panel { display: flex; flex-direction: column; align-items: center; gap: 18px; padding: 40px; text-align: center; }
#menu h1 { font-size: 64px; letter-spacing: .35em; color: #d94a2a; margin: 0; text-shadow: 0 0 24px rgba(217,74,42,.5); font-weight: 700; }
#menu h2 { font-size: 28px; letter-spacing: .3em; margin: 0; color: #d8d2c8; }
#menu .sub { font-size: 13px; letter-spacing: .2em; color: #8f887c; }
#menu .stats { font-size: 15px; letter-spacing: .12em; line-height: 1.9; color: #b0a998; }
#menu button { pointer-events: auto; background: #2a1410; color: #e8d0c0; border: 1px solid #7a3a28; padding: 12px 34px;
  font: 700 16px 'Courier New', monospace; letter-spacing: .25em; cursor: pointer; transition: all .15s; }
#menu button:hover { background: #d94a2a; color: #fff; box-shadow: 0 0 18px rgba(217,74,42,.6); }
#menu button.ghost { border-color: #4a453c; color: #8f887c; }
#menu button.ghost:hover { background: #35302a; color: #d8d2c8; box-shadow: none; }
#menu input { background: #14100e; border: 1px solid #4a453c; color: #d8d2c8; padding: 10px 14px; width: 200px;
  font: 16px 'Courier New', monospace; letter-spacing: .2em; text-align: center; outline: none; }
#menu input:focus { border-color: #d94a2a; }
#menu .row { display: flex; gap: 12px; align-items: center; }
`;

export interface LevelStats {
  kills: number;
  totalEnemies: number;
  secrets: number;
  totalSecrets: number;
  timeSec: number;
}

export interface MenuCallbacks {
  onStart: (seed: string) => void;
  onContinue: () => void;
  onRestart: (seed: string) => void;
  onCoop: () => void;
  onCoopStart: (seed: string) => void;
  onLeaveLobby: () => void;
}

const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export class Menus {
  private root: HTMLDivElement;

  constructor(private cb: MenuCallbacks) {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    this.root = document.createElement('div');
    this.root.id = 'menu';
    this.root.style.display = 'none';
    document.body.appendChild(this.root);
  }

  hide(): void {
    this.root.style.display = 'none';
  }

  private show(html: string): void {
    this.root.innerHTML = `<div class="panel">${html}</div>`;
    this.root.style.display = 'flex';
  }

  showTitle(seed?: string): void {
    const s = seed || randomSeedString();
    this.show(`
      <h1>FATED</h1>
      <div class="sub">A SEEDED DESCENT &mdash; EVERY RUN IS WRITTEN IN ADVANCE</div>
      <div class="row">
        <input id="seedIn" value="${s}" maxlength="24" spellcheck="false" />
        <button id="reroll" class="ghost" title="new seed">&#8635;</button>
      </div>
      <div class="row">
        <button id="start">BEGIN RUN</button>
        <button id="coop" class="ghost">CO-OP LOBBY</button>
      </div>
      <div class="sub">WASD MOVE &middot; MOUSE AIM &middot; E/SPACE USE &middot; 1-3 WEAPONS</div>
    `);
    this.root.querySelector('#coop')!.addEventListener('click', () => this.cb.onCoop());
    const input = this.root.querySelector<HTMLInputElement>('#seedIn')!;
    this.root.querySelector('#reroll')!.addEventListener('click', () => {
      input.value = randomSeedString();
    });
    const start = () => this.cb.onStart(input.value.trim() || randomSeedString());
    this.root.querySelector('#start')!.addEventListener('click', start);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') start();
    });
  }

  showIntermission(levelIndex: number, runLevels: number, st: LevelStats, canContinue = true): void {
    this.show(`
      <h2>LEVEL ${levelIndex + 1} CLEARED</h2>
      <div class="stats">
        KILLS &nbsp;${st.kills} / ${st.totalEnemies}<br/>
        SECRETS &nbsp;${st.secrets} / ${st.totalSecrets}<br/>
        TIME &nbsp;${fmtTime(st.timeSec)}
      </div>
      ${canContinue
        ? `<button id="next">${levelIndex + 1 >= runLevels ? 'FACE YOUR FATE' : 'DESCEND'}</button>`
        : '<div class="sub">THE HOST DECIDES WHEN TO DESCEND&hellip;</div>'}
    `);
    this.root.querySelector('#next')?.addEventListener('click', () => this.cb.onContinue());
  }

  /** Co-op lobby. Re-call to refresh the roster (seed input is preserved). */
  showLobby(opts: { invite: string; isHost: boolean; seed: string; players: number }): void {
    const prevSeed = this.root.querySelector<HTMLInputElement>('#seedIn')?.value;
    const seed = prevSeed || opts.seed;
    this.show(`
      <h1 style="font-size:40px">FATED</h1>
      <h2 style="font-size:20px">CO-OP LOBBY</h2>
      <div class="stats">${opts.players} MARINE${opts.players === 1 ? '' : 'S'} PRESENT</div>
      <button id="invite" class="ghost" title="copy invite link">COPY INVITE LINK</button>
      ${opts.isHost
        ? `<div class="row"><input id="seedIn" value="${seed}" maxlength="24" spellcheck="false" /><button id="reroll" class="ghost">&#8635;</button></div>
           <button id="go">BEGIN CO-OP RUN</button>`
        : '<div class="sub">WAITING FOR THE HOST TO BEGIN&hellip;</div>'}
      <button id="leave" class="ghost">LEAVE</button>
    `);
    this.root.querySelector('#invite')!.addEventListener('click', (e) => {
      void navigator.clipboard.writeText(opts.invite);
      (e.currentTarget as HTMLButtonElement).textContent = 'LINK COPIED';
    });
    this.root.querySelector('#leave')!.addEventListener('click', () => this.cb.onLeaveLobby());
    if (opts.isHost) {
      const input = this.root.querySelector<HTMLInputElement>('#seedIn')!;
      this.root.querySelector('#reroll')!.addEventListener('click', () => {
        input.value = randomSeedString();
      });
      this.root.querySelector('#go')!.addEventListener('click', () => this.cb.onCoopStart(input.value.trim() || randomSeedString()));
    }
  }

  showDeath(seed: string, levelIndex: number): void {
    this.show(`
      <h2 style="color:#d94a2a">YOU DIED</h2>
      <div class="sub">FATE CLAIMED YOU ON LEVEL ${levelIndex + 1} &middot; SEED ${seed}</div>
      <div class="row">
        <button id="retry">RESTART RUN</button>
        <button id="title" class="ghost">NEW FATE</button>
      </div>
    `);
    this.root.querySelector('#retry')!.addEventListener('click', () => this.cb.onRestart(seed));
    this.root.querySelector('#title')!.addEventListener('click', () => this.showTitle());
  }

  showVictory(seed: string, totals: LevelStats): void {
    this.show(`
      <h1 style="font-size:44px">FATE DEFIED</h1>
      <div class="stats">
        SEED &nbsp;${seed}<br/>
        KILLS &nbsp;${totals.kills} / ${totals.totalEnemies}<br/>
        SECRETS &nbsp;${totals.secrets} / ${totals.totalSecrets}<br/>
        TIME &nbsp;${fmtTime(totals.timeSec)}
      </div>
      <button id="again">TEMPT FATE AGAIN</button>
    `);
    this.root.querySelector('#again')!.addEventListener('click', () => this.showTitle());
  }

  showPaused(): void {
    this.show(`
      <h2>PAUSED</h2>
      <button id="resume">RESUME</button>
    `);
    this.root.querySelector('#resume')!.addEventListener('click', () => this.cb.onContinue());
  }
}
