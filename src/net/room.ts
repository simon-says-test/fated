/** Thin wrapper around a Trystero P2P room (serverless WebRTC, signaling via public nostr relays). */

import { joinRoom, selfId } from 'trystero';
import type { Evt, PlayerState, Snapshot } from './protocol';

const APP_ID = 'fated-coop-v1';

export interface RoomCallbacks {
  onPeerJoin: (id: string) => void;
  onPeerLeave: (id: string) => void;
  onEvt: (e: Evt, from: string) => void;
  onState: (s: PlayerState, from: string) => void;
  onSnap: (s: Snapshot, from: string) => void;
}

export function genRoomId(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let s = '';
  for (let i = 0; i < 8; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

export class NetRoom {
  readonly selfId = selfId;
  readonly roomId: string;
  readonly isHost: boolean;
  /** Known on clients once the host broadcasts anything. */
  hostId: string | null = null;
  peers = new Set<string>();
  private room: ReturnType<typeof joinRoom>;
  private evtAction;
  private stateAction;
  private snapAction;

  constructor(roomId: string | null, cb: RoomCallbacks) {
    this.isHost = roomId === null;
    this.roomId = roomId ?? genRoomId();
    if (this.isHost) this.hostId = selfId;
    this.room = joinRoom({ appId: APP_ID }, this.roomId);

    // wire types are plain JSON; cast at this boundary (trystero wants index signatures)
    this.evtAction = this.room.makeAction('evt');
    this.stateAction = this.room.makeAction('pstate');
    this.snapAction = this.room.makeAction('snap');

    this.room.onPeerJoin = (id) => {
      this.peers.add(id);
      cb.onPeerJoin(id);
    };
    this.room.onPeerLeave = (id) => {
      this.peers.delete(id);
      cb.onPeerLeave(id);
    };
    this.evtAction.onMessage = (data, ctx) => cb.onEvt(data as unknown as Evt, ctx.peerId);
    this.stateAction.onMessage = (data, ctx) => cb.onState(data as unknown as PlayerState, ctx.peerId);
    this.snapAction.onMessage = (data, ctx) => {
      this.hostId ??= ctx.peerId; // snapshots only ever come from the host
      cb.onSnap(data as unknown as Snapshot, ctx.peerId);
    };
  }

  get playerCount(): number {
    return this.peers.size + 1;
  }

  inviteUrl(): string {
    return `${location.origin}${location.pathname}#room=${this.roomId}`;
  }

  sendEvt(e: Evt, target?: string): void {
    void this.evtAction.send(e as never, target ? { target } : undefined);
  }

  sendEvtTo(targets: string[], e: Evt): void {
    void this.evtAction.send(e as never, { target: targets });
  }

  sendState(s: PlayerState): void {
    void this.stateAction.send(s as never);
  }

  sendSnap(s: Snapshot): void {
    void this.snapAction.send(s as never);
  }

  leave(): void {
    void this.room.leave();
  }
}
