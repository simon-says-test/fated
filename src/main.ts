import * as THREE from 'three';
import { GameLoop } from './core/loop';
import { Input } from './core/input';
import { randomSeedString } from './core/rng';
import { FINAL_LEVEL } from './gen/levelgen';
import { makePost } from './fx/post';
import { Game } from './game';
import { Menus } from './ui/menus';
import { NetSession } from './net/session';

const app = document.getElementById('app')!;

// --- renderer / scene / camera ---
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0a0a0c);
scene.fog = new THREE.FogExp2(0x0a0a0c, 0.02);
scene.add(new THREE.HemisphereLight(0x5a6070, 0x2a201a, 1.35));

const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.05, 200);
camera.rotation.order = 'YXZ';

const post = makePost(renderer, scene, camera);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  post.setSize(innerWidth, innerHeight);
});

// --- game + ui state machine ---
type State = 'title' | 'lobby' | 'playing' | 'paused' | 'intermission' | 'dead' | 'victory';
let state: State = 'title';
let net: NetSession | null = null;

const input = new Input(renderer.domElement);
const game = new Game(scene, camera, post, 'menu');

const setState = (s: State): void => {
  state = s;
  game.hud.setVisible(s === 'playing' || s === 'paused');
};

const beginPlay = (): void => {
  game.audioOn(); // user gesture context: safe to start audio
  menus.hide();
  setState('playing');
  input.requestLock();
};

const urlRoom = (): string | null => {
  const m = location.hash.match(/room=([a-z0-9]+)/);
  return m ? m[1] : null;
};

const leaveNet = (message?: string): void => {
  net?.leave();
  net = null;
  game.detachNet();
  location.hash = '';
  setState('title');
  menus.showTitle();
  if (message) game.hud.message(message);
};

const openLobby = (): void => {
  if (net) {
    menus.showLobby({ invite: net.room.inviteUrl(), isHost: net.isHost, seed: randomSeedString(), players: net.playerCount });
    return;
  }
  net = new NetSession(game, urlRoom());
  game.attachNet(net);
  location.hash = `room=${net.room.roomId}`;
  net.onRoster = () => {
    if (state === 'lobby') {
      menus.showLobby({ invite: net!.room.inviteUrl(), isHost: net!.isHost, seed: randomSeedString(), players: net!.playerCount });
    }
  };
  net.onStart = (seed, level, players) => {
    game.netStart(seed, level, players);
    beginPlay();
  };
  net.onComplete = (stats) => {
    document.exitPointerLock();
    if (game.levelIndex >= FINAL_LEVEL) {
      setState('victory');
      menus.showVictory(game.seed, game.totals);
    } else {
      setState('intermission');
      menus.showIntermission(game.levelIndex, FINAL_LEVEL + 1, stats, false);
    }
  };
  net.onHostLeft = () => leaveNet('THE HOST ABANDONED THE RUN');
  setState('lobby');
  menus.showLobby({ invite: net.room.inviteUrl(), isHost: net.isHost, seed: randomSeedString(), players: net.playerCount });
};

const menus = new Menus({
  onStart(seed) {
    const params = new URLSearchParams(location.search);
    params.set('seed', seed);
    history.replaceState(null, '', `${location.pathname}?${params}${location.hash}`);
    game.startRun(seed);
    beginPlay();
  },
  onContinue() {
    if (state === 'intermission') {
      game.loadLevel(game.levelIndex + 1, net?.playerCount ?? 1);
      if (net?.isHost) net.broadcastStart(game.seed, game.levelIndex, net.playerCount);
    }
    beginPlay();
  },
  onRestart(seed) {
    game.startRun(seed);
    beginPlay();
  },
  onCoop: openLobby,
  onCoopStart(seed) {
    if (!net?.isHost) return;
    net.broadcastStart(seed, 0, net.playerCount);
    game.startRun(seed, net.playerCount);
    beginPlay();
  },
  onLeaveLobby: () => leaveNet(),
});

game.onLevelComplete = () => {
  document.exitPointerLock();
  if (game.levelIndex >= FINAL_LEVEL) {
    setState('victory');
    menus.showVictory(game.seed, game.totals);
  } else {
    setState('intermission');
    menus.showIntermission(game.levelIndex, FINAL_LEVEL + 1, game.stats, !net || net.isHost);
  }
};

game.onPlayerDied = () => {
  document.exitPointerLock();
  setState('dead');
  menus.showDeath(game.seed, game.levelIndex);
};

// pointer lock lost while playing -> pause menu
input.onUnlock = () => {
  if (state === 'playing') {
    setState('paused');
    menus.showPaused();
  }
};
document.addEventListener('pointerlockchange', () => {
  if (input.locked && state === 'paused') {
    setState('playing');
    menus.hide();
  }
});

setState('title');
if (urlRoom()) {
  openLobby(); // arrived via invite link
} else {
  menus.showTitle(new URLSearchParams(location.search).get('seed') ?? randomSeedString());
}

// --- loop ---
const loop = new GameLoop({
  update(dt) {
    if (!game.hasLevel) return;
    // solo pauses with the menu; co-op keeps simulating (input is inert while unlocked)
    if (net) {
      game.update(dt, input);
    } else if (state === 'playing' && input.locked) {
      game.update(dt, input);
    }
  },
  render(alpha, time) {
    game.render(alpha, time);
    post.render();
  },
});
loop.start();

// debug/testing handle (read by scripts/smoke.mjs)
(globalThis as Record<string, unknown>).__fated = {
  get state() {
    return state;
  },
  get player() {
    const p = game.player;
    return { x: p.x, y: p.y, z: p.z, yaw: p.yaw, health: p.health };
  },
  get enemies() {
    return game.enemies.map((e) => ({ type: e.def.type, alive: e.alive, awake: e.awake }));
  },
  startRun(seed: string) {
    game.startRun(seed);
    menus.hide();
    setState('playing');
  },
  loadLevel(i: number) {
    game.loadLevel(i);
  },
  teleport(x: number, z: number, angle: number) {
    game.player.spawnAt(x, z, angle, game.level);
  },
  get levelInfo() {
    const l = game.level;
    return l ? { spawn: l.spawn, exit: l.exit, enemies: l.enemies, w: l.w, h: l.h } : null;
  },
};
