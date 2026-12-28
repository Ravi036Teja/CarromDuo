/**
 * Carrom Duo — Production-Ready Real-Time Multiplayer, Friends & Signaling Server
 * Zero external dependencies (Node.js built-in http, crypto, fs, path).
 *
 * Run locally or deploy to any Node.js host:
 *   node server/ws-server.mjs
 *
 * Serves both the Carrom Duo web client (with automatic same-origin WebSocket config)
 * and the real-time WebSocket server for:
 *   - Unique player registration & live online/in-match presence
 *   - Real-user search, friend requests, accept/decline, and real-time notifications
 *   - Private 2-player room creation, joining, ready-up, and match invites
 *   - Real-time 1v1 matchmaking, gameplay state sync, chat, and WebRTC voice signaling
 */
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.PORT || 8765);
const WS_MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_FILE = path.join(__dirname, 'social-data.json');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

// Runtime state
const clients = new Map(); // socket -> { clientId, accountId, roomCode, profile, mode, status }
const accountSockets = new Map(); // accountId -> Set<socket>
const rooms = new Map(); // code -> { code, mode, host, guest, hostReady, guestReady, createdAt }
const queue = []; // sockets waiting for online 1v1 matchmaking

// Persistent social directory (real users only)
let socialStore = {
  users: {}, // accountId -> { id, tag, name, avatar, level, trophies, lastSeen }
  friends: {}, // accountId -> string[] (friend accountIds)
  requests: {}, // targetAccountId -> Array<{ id, fromId, tag, name, avatar, level, trophies, note, createdAt }>
};

function loadSocialStore() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
      if (raw && typeof raw === 'object') {
        socialStore.users = raw.users && typeof raw.users === 'object' ? raw.users : {};
        socialStore.friends = raw.friends && typeof raw.friends === 'object' ? raw.friends : {};
        socialStore.requests = raw.requests && typeof raw.requests === 'object' ? raw.requests : {};
      }
    }
  } catch {
    // start clean if file unreadable
  }
}

let saveTimer = null;
function scheduleSaveStore() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      fs.writeFileSync(DATA_FILE, JSON.stringify(socialStore, null, 2), 'utf8');
    } catch {
      // ignore if filesystem is read-only
    }
  }, 400);
}

loadSocialStore();

function encodeFrame(text, opcode = 0x1) {
  const payload = Buffer.isBuffer(text) ? text : Buffer.from(String(text), 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x80 | opcode, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function send(socket, obj) {
  if (!socket || socket.destroyed) return;
  try {
    socket.write(encodeFrame(JSON.stringify(obj), 0x1));
  } catch {
    // ignore write error on closing socket
  }
}

function sendToAccount(accountId, obj) {
  const sockets = accountSockets.get(accountId);
  if (!sockets) return false;
  let delivered = false;
  for (const s of sockets) {
    if (!s.destroyed) {
      send(s, obj);
      delivered = true;
    }
  }
  return delivered;
}

function getAccountLiveStatus(accountId) {
  const sockets = accountSockets.get(accountId);
  if (!sockets || sockets.size === 0) return { status: 'offline', detail: 'Offline' };
  let inMatch = false;
  for (const s of sockets) {
    const info = clients.get(s);
    if (info && info.status === 'in-match') {
      inMatch = true;
      break;
    }
  }
  return inMatch
    ? { status: 'in-match', detail: 'In a Match' }
    : { status: 'online', detail: 'Online Now' };
}

function buildFriendsListFor(accountId) {
  const ids = Array.isArray(socialStore.friends[accountId]) ? socialStore.friends[accountId] : [];
  const list = [];
  for (const fid of ids) {
    const u = socialStore.users[fid];
    if (!u) continue;
    const live = getAccountLiveStatus(fid);
    list.push({
      id: u.id,
      tag: u.tag,
      name: u.name,
      avatar: u.avatar,
      level: u.level,
      trophies: u.trophies,
      status: live.status,
      statusDetail: live.detail,
    });
  }
  return list;
}

function sendSocialSync(accountId) {
  const friends = buildFriendsListFor(accountId);
  const requests = Array.isArray(socialStore.requests[accountId])
    ? socialStore.requests[accountId]
    : [];
  sendToAccount(accountId, {
    type: 'social_sync',
    friends,
    friendRequests: requests,
  });
}

function broadcastPresenceToFriends(accountId) {
  const u = socialStore.users[accountId];
  if (!u) return;
  const live = getAccountLiveStatus(accountId);
  const friendIds = Array.isArray(socialStore.friends[accountId]) ? socialStore.friends[accountId] : [];
  for (const fid of friendIds) {
    sendToAccount(fid, {
      type: 'presence_update',
      friend: {
        id: u.id,
        tag: u.tag,
        name: u.name,
        avatar: u.avatar,
        level: u.level,
        trophies: u.trophies,
        status: live.status,
        statusDetail: live.detail,
      },
    });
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

function bindSocketToAccount(socket, accountId) {
  const info = clients.get(socket);
  if (!info) return;
  if (info.accountId && info.accountId !== accountId) {
    const prevSet = accountSockets.get(info.accountId);
    if (prevSet) {
      prevSet.delete(socket);
      if (prevSet.size === 0) accountSockets.delete(info.accountId);
    }
  }
  info.accountId = accountId;
  if (!accountSockets.has(accountId)) {
    accountSockets.set(accountId, new Set());
  }
  accountSockets.get(accountId).add(socket);
}

function handleMessage(socket, msg) {
  const info = clients.get(socket);
  if (!info || !msg || typeof msg !== 'object') return;

  if (msg.type === 'ping') {
    send(socket, { type: 'pong', ts: Date.now() });
    return;
  }

  if (msg.type === 'hello') {
    info.clientId = String(msg.clientId || info.clientId);
    return;
  }

  // Real user account registration & presence sync
  if (msg.type === 'register' && msg.profile && msg.profile.id) {
    const p = msg.profile;
    const accountId = String(p.id).slice(0, 64);
    const tag = String(p.tag || '1000').replace(/[^0-9]/g, '').slice(0, 4) || '1000';
    const name = String(p.name || `PLAYER_${tag}`).trim().toUpperCase().slice(0, 14) || `PLAYER_${tag}`;
    const avatar = String(p.avatar || 'assets/avatar_boy.png');
    const level = Math.max(1, Number(p.level) || 1);
    const trophies = Math.max(0, Number(p.trophies) || 0);

    socialStore.users[accountId] = {
      id: accountId,
      tag,
      name,
      avatar,
      level,
      trophies,
      lastSeen: Date.now(),
    };
    if (!socialStore.friends[accountId]) socialStore.friends[accountId] = [];
    if (!socialStore.requests[accountId]) socialStore.requests[accountId] = [];

    info.profile = { id: accountId, tag, name, avatar, level, trophies };
    info.status = msg.status === 'in-match' ? 'in-match' : 'online';
    bindSocketToAccount(socket, accountId);
    scheduleSaveStore();

    sendSocialSync(accountId);
    broadcastPresenceToFriends(accountId);
    return;
  }

  if (msg.type === 'presence_update' && info.accountId) {
    info.status = msg.status === 'in-match' ? 'in-match' : 'online';
    if (msg.profile && socialStore.users[info.accountId]) {
      const u = socialStore.users[info.accountId];
      if (msg.profile.name) u.name = String(msg.profile.name).trim().toUpperCase().slice(0, 14);
      if (Number.isFinite(msg.profile.level)) u.level = Math.max(1, Number(msg.profile.level));
      if (Number.isFinite(msg.profile.trophies)) u.trophies = Math.max(0, Number(msg.profile.trophies));
      if (msg.profile.avatar) u.avatar = String(msg.profile.avatar);
      scheduleSaveStore();
    }
    broadcastPresenceToFriends(info.accountId);
    return;
  }

  // Search ONLY real registered users
  if (msg.type === 'search_users') {
    const rawQuery = String(msg.query || '').trim().toUpperCase();
    if (rawQuery.length < 2) {
      send(socket, { type: 'search_results', query: rawQuery, users: [] });
      return;
    }

    const myFriends = new Set(socialStore.friends[info.accountId] || []);
    const results = [];
    for (const u of Object.values(socialStore.users)) {
      if (u.id === info.accountId) continue;
      const fullTag = `${u.name}#${u.tag}`.toUpperCase();
      if (
        u.name.toUpperCase().includes(rawQuery) ||
        fullTag.includes(rawQuery) ||
        u.tag === rawQuery.replace(/^#/, '')
      ) {
        const live = getAccountLiveStatus(u.id);
        const alreadyFriend = myFriends.has(u.id);
        const targetReqs = socialStore.requests[u.id] || [];
        const requestPending = targetReqs.some((r) => r.fromId === info.accountId);
        results.push({
          id: u.id,
          tag: u.tag,
          name: u.name,
          avatar: u.avatar,
          level: u.level,
          trophies: u.trophies,
          status: live.status,
          statusDetail: live.detail,
          alreadyFriend,
          requestPending,
        });
      }
      if (results.length >= 20) break;
    }

    results.sort((a, b) => (a.status === 'online' ? -1 : 1) - (b.status === 'online' ? -1 : 1));
    send(socket, { type: 'search_results', query: rawQuery, users: results });
    return;
  }

  // Send real friend request to another registered user
  if (msg.type === 'friend_request' && info.accountId) {
    const sender = socialStore.users[info.accountId];
    if (!sender) return;

    let target = null;
    if (msg.targetId && socialStore.users[msg.targetId]) {
      target = socialStore.users[msg.targetId];
    } else if (msg.targetQuery) {
      const q = String(msg.targetQuery).trim().toUpperCase();
      target = Object.values(socialStore.users).find(
        (u) => u.id !== info.accountId && (`${u.name}#${u.tag}`.toUpperCase() === q || u.name.toUpperCase() === q)
      );
    }

    if (!target) {
      send(socket, {
        type: 'friend_error',
        message: 'Player not found. Ask your friend to open Carrom Duo first and share their exact Name#Tag.',
      });
      return;
    }
    if (target.id === sender.id) {
      send(socket, { type: 'friend_error', message: "You can't send a friend request to yourself." });
      return;
    }

    const senderFriends = socialStore.friends[sender.id] || [];
    if (senderFriends.includes(target.id)) {
      send(socket, { type: 'friend_error', message: `${target.name} is already in your Friends list.` });
      return;
    }

    // Check if target already sent us a request -> auto-accept!
    const myIncoming = socialStore.requests[sender.id] || [];
    const reciprocalIdx = myIncoming.findIndex((r) => r.fromId === target.id);
    if (reciprocalIdx >= 0) {
      myIncoming.splice(reciprocalIdx, 1);
      if (!socialStore.friends[sender.id]) socialStore.friends[sender.id] = [];
      if (!socialStore.friends[target.id]) socialStore.friends[target.id] = [];
      if (!socialStore.friends[sender.id].includes(target.id)) socialStore.friends[sender.id].push(target.id);
      if (!socialStore.friends[target.id].includes(sender.id)) socialStore.friends[target.id].push(sender.id);
      scheduleSaveStore();
      sendSocialSync(sender.id);
      sendSocialSync(target.id);
      sendToAccount(target.id, {
        type: 'friend_request_accepted',
        friend: { ...sender, ...getAccountLiveStatus(sender.id) },
      });
      send(socket, {
        type: 'friend_request_sent',
        targetName: target.name,
        autoAccepted: true,
      });
      return;
    }

    if (!socialStore.requests[target.id]) socialStore.requests[target.id] = [];
    if (socialStore.requests[target.id].some((r) => r.fromId === sender.id)) {
      send(socket, { type: 'friend_error', message: `Friend request already sent to ${target.name}.` });
      return;
    }

    const reqObj = {
      id: `req_${crypto.randomUUID().slice(0, 12)}`,
      fromId: sender.id,
      tag: sender.tag,
      name: sender.name,
      avatar: sender.avatar,
      level: sender.level,
      trophies: sender.trophies,
      note: String(msg.note || "Let's play Carrom Duo!").slice(0, 60),
      createdAt: Date.now(),
    };
    socialStore.requests[target.id].push(reqObj);
    scheduleSaveStore();

    send(socket, { type: 'friend_request_sent', targetId: target.id, targetName: target.name });
    sendToAccount(target.id, { type: 'friend_request_received', request: reqObj });
    sendSocialSync(target.id);
    return;
  }

  if (msg.type === 'friend_accept' && info.accountId) {
    const reqList = socialStore.requests[info.accountId] || [];
    const idx = reqList.findIndex((r) => r.id === msg.requestId || r.fromId === msg.fromId);
    if (idx === -1) return;
    const req = reqList.splice(idx, 1)[0];

    if (!socialStore.friends[info.accountId]) socialStore.friends[info.accountId] = [];
    if (!socialStore.friends[req.fromId]) socialStore.friends[req.fromId] = [];
    if (!socialStore.friends[info.accountId].includes(req.fromId)) {
      socialStore.friends[info.accountId].push(req.fromId);
    }
    if (!socialStore.friends[req.fromId].includes(info.accountId)) {
      socialStore.friends[req.fromId].push(info.accountId);
    }
    scheduleSaveStore();

    const me = socialStore.users[info.accountId];
    sendSocialSync(info.accountId);
    sendSocialSync(req.fromId);
    if (me) {
      const live = getAccountLiveStatus(me.id);
      sendToAccount(req.fromId, {
        type: 'friend_request_accepted',
        friend: {
          id: me.id,
          tag: me.tag,
          name: me.name,
          avatar: me.avatar,
          level: me.level,
          trophies: me.trophies,
          status: live.status,
          statusDetail: live.detail,
        },
      });
    }
    return;
  }

  if (msg.type === 'friend_decline' && info.accountId) {
    const reqList = socialStore.requests[info.accountId] || [];
    const idx = reqList.findIndex((r) => r.id === msg.requestId || r.fromId === msg.fromId);
    if (idx >= 0) {
      reqList.splice(idx, 1);
      scheduleSaveStore();
      sendSocialSync(info.accountId);
    }
    return;
  }

  if (msg.type === 'friend_remove' && info.accountId && msg.friendId) {
    const fid = String(msg.friendId);
    if (Array.isArray(socialStore.friends[info.accountId])) {
      socialStore.friends[info.accountId] = socialStore.friends[info.accountId].filter((id) => id !== fid);
    }
    if (Array.isArray(socialStore.friends[fid])) {
      socialStore.friends[fid] = socialStore.friends[fid].filter((id) => id !== info.accountId);
    }
    scheduleSaveStore();
    sendSocialSync(info.accountId);
    sendSocialSync(fid);
    return;
  }

  // Real-time match invite notification to a friend
  if (msg.type === 'friend_invite' && info.accountId) {
    const sender = socialStore.users[info.accountId] || info.profile;
    const targetId = String(msg.targetId || '');
    const code = String(msg.code || info.roomCode || '').toUpperCase();
    if (!sender || !targetId || !code) return;

    const delivered = sendToAccount(targetId, {
      type: 'friend_invite_received',
      invite: {
        id: `inv_${crypto.randomUUID().slice(0, 10)}`,
        fromId: sender.id,
        fromName: sender.name,
        fromAvatar: sender.avatar,
        fromLevel: sender.level,
        roomCode: code,
        mode: msg.mode || 'classic',
        ts: Date.now(),
      },
    });

    send(socket, {
      type: 'friend_invite_ack',
      targetId,
      delivered,
      code,
    });
    return;
  }

  // Online 1v1 matchmaking
  if (msg.type === 'match_search') {
    leaveRoom(socket);
    removeFromQueue(socket);
    info.profile = msg.player || info.profile || { name: 'Player', avatar: 'assets/avatar_boy.png', level: 1 };
    info.mode = msg.mode || 'classic';

    const matchIdx = queue.findIndex((s) => s !== socket && !s.destroyed && clients.get(s)?.mode === info.mode);
    if (matchIdx >= 0) {
      const host = queue.splice(matchIdx, 1)[0];
      const hostInfo = clients.get(host);
      const code = makeRoomCode();
      rooms.set(code, {
        code,
        mode: info.mode,
        host,
        guest: socket,
        hostReady: true,
        guestReady: true,
        createdAt: Date.now(),
      });
      hostInfo.roomCode = code;
      info.roomCode = code;

      send(host, { type: 'match_found', from: info.clientId, code, localPlayer: 1, mode: info.mode, player: info.profile });
      send(socket, { type: 'match_found', from: hostInfo.clientId, code, localPlayer: 2, mode: info.mode, player: hostInfo.profile });
    } else {
      queue.push(socket);
    }
    return;
  }

  // Private 2-player room creation
  if (msg.type === 'room_create') {
    leaveRoom(socket);
    removeFromQueue(socket);
    let code = String(msg.code || makeRoomCode()).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    if (code.length < 4 || rooms.has(code)) {
      code = makeRoomCode();
    }
    info.roomCode = code;
    info.profile = msg.player || info.profile || { name: 'Host', avatar: 'assets/avatar_boy.png', level: 1 };
    info.mode = msg.mode || 'classic';
    rooms.set(code, {
      code,
      mode: info.mode,
      host: socket,
      guest: null,
      hostReady: false,
      guestReady: false,
      createdAt: Date.now(),
    });
    send(socket, { type: 'room_created', code, mode: info.mode });
    return;
  }

  // Private 2-player room join
  if (msg.type === 'room_join') {
    leaveRoom(socket);
    removeFromQueue(socket);
    const code = String(msg.code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const room = rooms.get(code);
    if (!room) {
      send(socket, { type: 'room_error', code, message: `Room "${code}" not found. Check the code and try again.` });
      return;
    }
    if (room.host === socket) {
      send(socket, { type: 'room_error', code, message: 'You are already hosting this room.' });
      return;
    }
    if (room.guest && !room.guest.destroyed) {
      send(socket, { type: 'room_error', code, message: `Room "${code}" is already full.` });
      return;
    }
    room.guest = socket;
    info.roomCode = code;
    info.profile = msg.player || info.profile || { name: 'Guest', avatar: 'assets/avatar_girl.png', level: 1 };
    const hostInfo = clients.get(room.host);
    send(room.host, { type: 'room_join', from: info.clientId, code, player: info.profile });
    send(socket, { type: 'room_welcome', from: hostInfo?.clientId || 'host', code, mode: room.mode, player: hostInfo?.profile });
    return;
  }

  if (msg.type === 'room_leave') {
    removeFromQueue(socket);
    leaveRoom(socket);
    return;
  }

  // Relay all room gameplay, chat, rematch, and WebRTC voice signals to the peer
  if (info.roomCode) {
    const room = rooms.get(info.roomCode);
    if (!room) return;
    const peer = room.host === socket ? room.guest : room.host;
    if (peer) send(peer, { ...msg, from: info.clientId, roomCode: room.code });
  }
}

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/api/health' || urlPath === '/health') {
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(
      JSON.stringify({
        ok: true,
        service: 'carrom-duo-ws',
        rooms: rooms.size,
        onlineSockets: clients.size,
        registeredUsers: Object.keys(socialStore.users).length,
      })
    );
    return;
  }

  // Serve static game files so deploying this server hosts both frontend + WebSocket seamlessly
  let relPath = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  relPath = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
  const fullPath = path.join(ROOT_DIR, relPath);

  if (!fullPath.startsWith(ROOT_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
    return;
  }

  const ext = path.extname(fullPath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';

  if (relPath === 'index.html') {
    let html = fs.readFileSync(fullPath, 'utf8');
    const wsBootstrap =
      '<script>if(!window.CARROM_WS_URL){window.CARROM_WS_URL=(location.protocol==="https:"?"wss://":"ws://")+location.host;}</script>';
    html = html.replace('</head>', `  ${wsBootstrap}\n</head>`);
    res.writeHead(200, { 'Content-Type': mime });
    res.end(html);
    return;
  }

  res.writeHead(200, { 'Content-Type': mime });
  fs.createReadStream(fullPath).pipe(res);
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

  clients.set(socket, {
    clientId: crypto.randomUUID(),
    accountId: null,
    roomCode: null,
    profile: null,
    mode: 'classic',
    status: 'online',
  });

  let buf = Buffer.alloc(0);

  const cleanup = () => {
    removeFromQueue(socket);
    leaveRoom(socket);
    const info = clients.get(socket);
    clients.delete(socket);
    if (info && info.accountId) {
      const set = accountSockets.get(info.accountId);
      if (set) {
        set.delete(socket);
        if (set.size === 0) {
          accountSockets.delete(info.accountId);
          if (socialStore.users[info.accountId]) {
            socialStore.users[info.accountId].lastSeen = Date.now();
            scheduleSaveStore();
          }
        }
      }
      broadcastPresenceToFriends(info.accountId);
    }
  };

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
        try {
          socket.end();
        } catch {
          // ignore
        }
        return;
      }
      if (opcode === 0x9) {
        // Respond to WebSocket Ping with Pong
        try {
          socket.write(encodeFrame(payload, 0xa));
        } catch {
          // ignore
        }
        continue;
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

  socket.on('error', () => {
    cleanup();
  });

  socket.on('close', () => {
    cleanup();
  });
});

server.listen(PORT, () => {
  console.log(`[Carrom Duo Server] HTTP + WebSocket listening on http://localhost:${PORT}`);
});
