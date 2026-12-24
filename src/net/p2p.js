import { Peer } from 'peerjs';

const ROOM_PREFIX = 'shaolin3d-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode() {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return code;
}

export class P2PManager {
  constructor(callbacks = {}) {
    this.peer = null;
    this.conn = null;
    this.role = 'offline'; // 'offline' | 'host' | 'guest'
    this.roomCode = '';
    this.connected = false;
    this.cb = callbacks; // { onStatus, onConnected, onDisconnected, onMessage }
  }

  _emitStatus(text, ok = false) {
    if (this.cb.onStatus) this.cb.onStatus(text, ok);
  }

  disconnect() {
    this.connected = false;
    this.role = 'offline';
    this.roomCode = '';
    try { this.conn?.close(); } catch (_) {}
    try { this.peer?.destroy(); } catch (_) {}
    this.conn = null;
    this.peer = null;
  }

  hostRoom() {
    this.disconnect();
    this.role = 'host';
    this.roomCode = generateRoomCode();
    const peerId = ROOM_PREFIX + this.roomCode;
    this._emitStatus(`建立房間 ${this.roomCode} 中...`, false);

    this.peer = new Peer(peerId, { debug: 0 });
    this.peer.on('open', () => {
      this._emitStatus(`房間已開！房號：${this.roomCode}（等待對手加入...）`, false);
    });
    this.peer.on('connection', (conn) => {
      if (this.conn && this.connected) {
        conn.close();
        return;
      }
      this.conn = conn;
      this._bindConnection(conn);
    });
    this.peer.on('error', (err) => {
      this._emitStatus(`連線錯誤：${err.type || err.message}`, false);
    });
    return this.roomCode;
  }

  joinRoom(rawCode) {
    const code = String(rawCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length < 4) {
      this._emitStatus('請輸入 4 碼房號', false);
      return;
    }
    this.disconnect();
    this.role = 'guest';
    this.roomCode = code;
    this._emitStatus(`正在連線到房間 ${code}...`, false);

    this.peer = new Peer(undefined, { debug: 0 });
    this.peer.on('open', () => {
      const conn = this.peer.connect(ROOM_PREFIX + code, { reliable: false });
      this.conn = conn;
      this._bindConnection(conn);
    });
    this.peer.on('error', (err) => {
      this._emitStatus(`找不到房間或連線失敗 (${err.type || 'error'})`, false);
    });
  }

  _bindConnection(conn) {
    conn.on('open', () => {
      this.connected = true;
      this._emitStatus(
        this.role === 'host'
          ? `✅ 對手已加入房間 ${this.roomCode}！按下「開球」開戰`
          : `✅ 已連上房間 ${this.roomCode}！等待房主開球...`,
        true
      );
      if (this.cb.onConnected) this.cb.onConnected(this.role, this.roomCode);
    });
    conn.on('data', (msg) => {
      if (this.cb.onMessage) this.cb.onMessage(msg);
    });
    conn.on('close', () => {
      this.connected = false;
      this._emitStatus('對手已斷線', false);
      if (this.cb.onDisconnected) this.cb.onDisconnected();
    });
    conn.on('error', () => {
      this.connected = false;
      this._emitStatus('連線中斷', false);
      if (this.cb.onDisconnected) this.cb.onDisconnected();
    });
  }

  send(msg) {
    if (this.conn && this.connected && this.conn.open) {
      try { this.conn.send(msg); } catch (_) {}
    }
  }
}
