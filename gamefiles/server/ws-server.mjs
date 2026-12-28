/**
 * Carrom Duo — Standalone Real-Time Multiplayer WebSocket Server
 * Zero external dependencies (uses Node.js built-in http + crypto).
 *
 * Run locally with:
 *   node server/ws-server.mjs
 * Then open Carrom Duo with ?ws=ws://localhost:8765
 */
import http from 'node:http';
import crypto from 'node:crypto';

const PORT = Number(process.env.PORT || 8765);
const WS_MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

const clients = new Map(); // socket -> { id, roomCode, profile, mode }
const rooms = new Map(); // code -> { code, mode, host, guest, hostReady, guestReady }
const queue = []; // sockets waiting for matchmaking

function encodeFrame(text) {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x81, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function send(socket, obj) {
  if (!socket || socket.destroyed) return;
  try {
    socket.write(encodeFrame(JSON.stringify(obj)));
  } catch {
    // ignore write error on closing socket
  }
}

function makeRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

function removeFromQueue(socket) {
  const idx = queue.indexOf(socket);
  if (idx >= 0) queue.splice(idx, 1);
}

function leaveRoom(socket) {
  const info = clients.get(socket);
  if (!info || !info.roomCode) return;
  const room = rooms.get(info.roomCode);
  info.roomCode = null;
  if (!room) return;

  const peer = room.host === socket ? room.guest : room.host;
  if (peer) {
    send(peer, { type: 'room_leave', roomCode: room.code });
    const pInfo = clients.get(peer);
    if (pInfo) pInfo.roomCode = null;
  }
  rooms.delete(room.code);
}

function handleMessage(socket, msg) {
  const info = clients.get(socket);
  if (!info) return;

  if (msg.type === 'hello') {
    info.id = String(msg.clientId || info.id);
    return;
  }

  if (msg.type === 'match_search') {
    leaveRoom(socket);
    removeFromQueue(socket);
    info.profile = msg.player || { name: 'Player', avatar: 'assets/avatar_boy.png', level: 1 };
    info.mode = msg.mode || 'classic';

    const matchIdx = queue.findIndex((s) => s !== socket && !s.destroyed && clients.get(s)?.mode === info.mode);
    if (matchIdx >= 0) {
      const host = queue.splice(matchIdx, 1)[0];
      const hostInfo = clients.get(host);
      const code = makeRoomCode();
      rooms.set(code, { code, mode: info.mode, host, guest: socket, hostReady: true, guestReady: true });
      hostInfo.roomCode = code;
      info.roomCode = code;

      send(host, { type: 'match_search', from: info.id, mode: info.mode, player: info.profile });
      send(socket, { type: 'match_accept', from: hostInfo.id, code, mode: info.mode, player: hostInfo.profile });
    } else {
      queue.push(socket);
    }
    return;
  }

  if (msg.type === 'room_create') {
    leaveRoom(socket);
    removeFromQueue(socket);
    const code = String(msg.code || makeRoomCode()).toUpperCase();
    info.roomCode = code;
    info.profile = msg.player || { name: 'Host', avatar: 'assets/avatar_boy.png', level: 1 };
    info.mode = msg.mode || 'classic';
    rooms.set(code, { code, mode: info.mode, host: socket, guest: null, hostReady: false, guestReady: false });
    return;
  }

  if (msg.type === 'room_join') {
    leaveRoom(socket);
    removeFromQueue(socket);
    const code = String(msg.code || '').toUpperCase();
    const room = rooms.get(code);
    if (!room || room.guest) {
      send(socket, { type: 'room_error', message: 'Room not found or already full.' });
      return;
    }
    room.guest = socket;
    info.roomCode = code;
    info.profile = msg.player || { name: 'Guest', avatar: 'assets/avatar_girl.png', level: 1 };
    const hostInfo = clients.get(room.host);
    send(room.host, { type: 'room_join', from: info.id, code, player: info.profile });
    send(socket, { type: 'room_welcome', from: hostInfo?.id || 'host', code, mode: room.mode, player: hostInfo?.profile });
    return;
  }

  if (msg.type === 'room_leave') {
    removeFromQueue(socket);
    leaveRoom(socket);
    return;
  }

  // Relay all room gameplay & chat messages to the peer
  if (info.roomCode) {
    const room = rooms.get(info.roomCode);
    if (!room) return;
    const peer = room.host === socket ? room.guest : room.host;
    if (peer) send(peer, msg);
  }
}

const server = http.createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ok: true, service: 'carrom-duo-ws', rooms: rooms.size, clients: clients.size }));
});

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.destroy();
    return;
  }
  const accept = crypto.createHash('sha1').update(key + WS_MAGIC).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
  );

  clients.set(socket, { id: crypto.randomUUID(), roomCode: null, profile: null, mode: 'classic' });
  let buf = Buffer.alloc(0);

  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const opcode = buf[0] & 0x0f;
      const masked = (buf[1] & 0x80) !== 0;
      let len = buf[1] & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        len = Number(buf.readBigUInt64BE(2));
        offset = 10;
      }
      const maskLen = masked ? 4 : 0;
      if (buf.length < offset + maskLen + len) return;

      let payload = buf.subarray(offset + maskLen, offset + maskLen + len);
      if (masked) {
        const mask = buf.subarray(offset, offset + 4);
        payload = Buffer.from(payload);
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
      }
      buf = buf.subarray(offset + maskLen + len);

      if (opcode === 0x8) {
        socket.end();
        return;
      }
      if (opcode === 0x1) {
        try {
          handleMessage(socket, JSON.parse(payload.toString('utf8')));
        } catch {
          // ignore malformed JSON
        }
      }
    }
  });

  socket.on('close', () => {
    removeFromQueue(socket);
    leaveRoom(socket);
    clients.delete(socket);
  });
});

server.listen(PORT, () => {
  console.log(`[Carrom Duo WS] Listening on ws://localhost:${PORT}`);
});
