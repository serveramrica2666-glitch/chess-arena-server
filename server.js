const http = require('http');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 8080;
const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Chess Arena WebSocket Server is running.');
});

const wss = new WebSocketServer({ server });

const START = 'rnbqkbnrpppppppp................................PPPPPPPPRNBQKBNR';
const D = {
  N: [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]],
  B: [[-1,-1],[-1,1],[1,-1],[1,1]],
  R: [[-1,0],[1,0],[0,-1],[0,1]],
};
D.Q = D.B.concat(D.R);
D.K = D.Q;

const isW = (p) => p >= 'A' && p <= 'Z';
const col = (p) => (isW(p) ? 'w' : 'b');
const inb = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;
const sqn = (i) => 'abcdefgh'[i & 7] + (8 - (i >> 3));

function att(b, sq, by) {
  const r = sq >> 3, c = sq & 7, pr = by === 'w' ? r + 1 : r - 1;
  for (const dc of [-1, 1]) if (inb(pr, c + dc) && b[pr * 8 + c + dc] === (by === 'w' ? 'P' : 'p')) return true;
  const N = by === 'w' ? 'N' : 'n', K = by === 'w' ? 'K' : 'k';
  for (const [dr, dc] of D.N) if (inb(r + dr, c + dc) && b[(r + dr) * 8 + c + dc] === N) return true;
  for (const [dr, dc] of D.K) if (inb(r + dr, c + dc) && b[(r + dr) * 8 + c + dc] === K) return true;
  for (const [dr, dc] of D.Q) {
    let rr = r + dr, cc = c + dc;
    while (inb(rr, cc)) {
      const p = b[rr * 8 + cc];
      if (p !== '.') {
        const u = p.toUpperCase();
        if (col(p) === by && (u === 'Q' || (dr && dc ? u === 'B' : u === 'R'))) return true;
        break;
      }
      rr += dr; cc += dc;
    }
  }
  return false;
}

function gen(s) {
  const b = s.b, t = s.t, mv = [];
  for (let i = 0; i < 64; i++) {
    const p = b[i];
    if (p === '.' || col(p) !== t) continue;
    const u = p.toUpperCase(), r = i >> 3, c = i & 7;
    if (u === 'P') {
      const d = t === 'w' ? -1 : 1, st = t === 'w' ? 6 : 1, r1 = r + d;
      if (r1 >= 0 && r1 < 8) {
        if (b[r1 * 8 + c] === '.') {
          mv.push([i, r1 * 8 + c]);
          if (r === st && b[(r + 2 * d) * 8 + c] === '.') mv.push([i, (r + 2 * d) * 8 + c]);
        }
        for (const dc of [-1, 1]) {
          const cc = c + dc;
          if (cc < 0 || cc > 7) continue;
          const j = r1 * 8 + cc, q = b[j];
          if ((q !== '.' && col(q) !== t) || j === s.e) mv.push([i, j]);
        }
      }
    } else if (u === 'N' || u === 'K') {
      for (const [dr, dc] of D[u]) {
        if (!inb(r + dr, c + dc)) continue;
        const j = (r + dr) * 8 + c + dc, q = b[j];
        if (q === '.' || col(q) !== t) mv.push([i, j]);
      }
    } else {
      for (const [dr, dc] of D[u]) {
        let rr = r + dr, cc = c + dc;
        while (inb(rr, cc)) {
          const q = b[rr * 8 + cc];
          if (q === '.') mv.push([i, rr * 8 + cc]);
          else { if (col(q) !== t) mv.push([i, rr * 8 + cc]); break; }
          rr += dr; cc += dc;
        }
      }
    }
    if (u === 'K' && i === (t === 'w' ? 60 : 4)) {
      const en = t === 'w' ? 'b' : 'w', k = t === 'w' ? 'K' : 'k', q = t === 'w' ? 'Q' : 'q';
      if (!att(b, i, en)) {
        if (s.c.includes(k) && b[i + 1] === '.' && b[i + 2] === '.' && !att(b, i + 1, en) && !att(b, i + 2, en)) mv.push([i, i + 2]);
        if (s.c.includes(q) && b[i - 1] === '.' && b[i - 2] === '.' && b[i - 3] === '.' && !att(b, i - 1, en) && !att(b, i - 2, en)) mv.push([i, i - 2]);
      }
    }
  }
  return mv;
}

function play(s, [f, to]) {
  const b = s.b.split(''), p = b[f], t = s.t, u = p.toUpperCase();
  let e = -1, c = s.c, cap = b[to] !== '.';
  if (u === 'P' && to === s.e && !cap) { b[to + (t === 'w' ? 8 : -8)] = '.'; cap = true; }
  if (u === 'P' && Math.abs(to - f) === 16) e = (f + to) / 2;
  if (u === 'K' && Math.abs(to - f) === 2) {
    const rf = to > f ? f + 3 : f - 4, rt = to > f ? f + 1 : f - 1;
    b[rt] = b[rf]; b[rf] = '.';
  }
  b[to] = p; b[f] = '.';
  const promo = u === 'P' && (to < 8 || to > 55);
  if (promo) b[to] = t === 'w' ? 'Q' : 'q';
  const rm = (x) => { c = c.replace(x, ''); };
  if (u === 'K') { if (t === 'w') { rm('K'); rm('Q'); } else { rm('k'); rm('q'); } }
  [[0, 'q'], [7, 'k'], [56, 'Q'], [63, 'K']].forEach(([q, k]) => { if (f === q || to === q) rm(k); });
  const nm = (u === 'P' ? '' : u) + sqn(f) + (cap ? 'x' : '-') + sqn(to) + (promo ? '=Q' : '');
  return {
    b: b.join(''),
    t: t === 'w' ? 'b' : 'w',
    c,
    e,
    last: [f, to],
    mv: (s.mv || []).concat(nm),
    x: cap,
    pm: promo,
    ca: u === 'K' && Math.abs(to - f) === 2,
  };
}

const kingSq = (b, t) => b.indexOf(t === 'w' ? 'K' : 'k');
function legal(s) {
  return gen(s).filter((m) => {
    const n = play(s, m);
    return !att(n.b, kingSq(n.b, s.t), n.t);
  });
}

const freshState = () => ({
  b: START,
  t: 'w',
  c: 'KQkq',
  e: -1,
  last: null,
  mv: [],
  cl: { w: 600000, b: 600000 },
  to: null,
});

const cleanP = (q) => ({
  n: String(q && q.n || '').slice(0, 16),
  a: Math.max(0, Math.min(7, +(q && q.a) || 0)),
  v: q && q.v ? 1 : 0,
});

let waitingRandom = null;
const rooms = new Map();
const clients = new Map();

function send(ws, obj) {
  if (ws && ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(obj));
  }
}

function createRoomObj(code, isPrivate, label) {
  return {
    code,
    isPrivate,
    label,
    players: { w: null, b: null },
    state: freshState(),
    lastTickAt: null,
  };
}

function syncClocks(room) {
  if (!room.lastTickAt) return;
  const s = room.state;
  const moves = (s.mv || []).length;
  const bothPresent = !!(room.players.w && room.players.b);
  const now = Date.now();
  if (!s.to && moves >= 2 && bothPresent) {
    const elapsed = Math.max(0, now - room.lastTickAt);
    s.cl[s.t] = Math.max(0, s.cl[s.t] - elapsed);
    if (s.cl[s.t] <= 0) {
      s.cl[s.t] = 0;
      s.to = s.t;
    }
  }
  room.lastTickAt = now;
}

function startMatch(room) {
  room.state = freshState();
  room.lastTickAt = Date.now();
  const { w, b } = room.players;
  if (w) {
    send(w, {
      t: 'matched',
      seat: 'w',
      roomCode: room.code,
      label: room.label,
      isPrivate: room.isPrivate,
      opp: b ? cleanP(b.profile) : null,
      state: room.state,
    });
  }
  if (b) {
    send(b, {
      t: 'matched',
      seat: 'b',
      roomCode: room.code,
      label: room.label,
      isPrivate: room.isPrivate,
      opp: w ? cleanP(w.profile) : null,
      state: room.state,
    });
  }
}

function leaveCurrent(ws) {
  const info = clients.get(ws);
  if (!info) return;

  if (waitingRandom === ws) {
    waitingRandom = null;
  }

  if (info.roomCode && rooms.has(info.roomCode)) {
    const room = rooms.get(info.roomCode);
    syncClocks(room);
    if (info.seat && room.players[info.seat] === ws) {
      room.players[info.seat] = null;
    }
    const otherSeat = info.seat === 'w' ? 'b' : 'w';
    const other = room.players[otherSeat];
    if (other) {
      send(other, { t: 'opp_left' });
    }
    if (!room.players.w && !room.players.b) {
      rooms.delete(info.roomCode);
    }
  }

  info.roomCode = null;
  info.seat = null;
}

wss.on('connection', (ws) => {
  clients.set(ws, { profile: { n: '', a: 0, v: 0 }, roomCode: null, seat: null });
  send(ws, { t: 'hello' });

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch (e) { return; }
    if (!msg || typeof msg.t !== 'string') return;

    const info = clients.get(ws);
    if (!info) return;

    if (msg.t === 'ping') {
      return send(ws, { t: 'pong' });
    }

    if (msg.t === 'profile') {
      info.profile = cleanP(msg.p);
      if (info.roomCode && rooms.has(info.roomCode)) {
        const room = rooms.get(info.roomCode);
        const other = room.players[info.seat === 'w' ? 'b' : 'w'];
        if (other) send(other, { t: 'opp_profile', opp: info.profile });
      }
      return;
    }

    if (msg.t === 'find_random') {
      leaveCurrent(ws);
      if (msg.p) info.profile = cleanP(msg.p);

      if (waitingRandom && waitingRandom !== ws && waitingRandom.readyState === waitingRandom.OPEN) {
        const host = waitingRandom;
        waitingRandom = null;
        const hostInfo = clients.get(host);
        const code = 'RND-' + Math.random().toString(36).slice(2, 7).toUpperCase();
        const room = createRoomObj(code, false, '⚡ آنلاین تصادفی');
        room.players.w = host;
        room.players.b = ws;
        rooms.set(code, room);

        hostInfo.roomCode = code;
        hostInfo.seat = 'w';
        info.roomCode = code;
        info.seat = 'b';

        startMatch(room);
      } else {
        waitingRandom = ws;
        send(ws, { t: 'waiting', title: 'در حال جست‌وجوی حریف...', desc: 'منتظر یک بازیکن دیگر...' });
      }
      return;
    }

    if (msg.t === 'create_room') {
      leaveCurrent(ws);
      if (msg.p) info.profile = cleanP(msg.p);
      let code = String(msg.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (code.length < 3) code = Math.random().toString(36).slice(2, 6).toUpperCase();
      if (rooms.has(code)) {
        return send(ws, { t: 'err', message: 'این کد اتاق در حال حاضر استفاده می‌شود؛ دوباره تلاش کن' });
      }
      const room = createRoomObj(code, true, 'اتاق: ' + code);
      room.players.w = ws;
      rooms.set(code, room);
      info.roomCode = code;
      info.seat = 'w';
      send(ws, { t: 'waiting', title: 'اتاق ' + code, desc: 'کد را برای دوستت بفرست و منتظر بمان...', roomCode: code });
      return;
    }

    if (msg.t === 'join_room') {
      leaveCurrent(ws);
      if (msg.p) info.profile = cleanP(msg.p);
      const code = String(msg.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const room = rooms.get(code);
      if (!room) {
        return send(ws, { t: 'err', message: 'اتاقی با این کد پیدا نشد' });
      }
      if (room.players.w && room.players.b) {
        return send(ws, { t: 'err', message: 'این اتاق پر است' });
      }
      const seat = !room.players.w ? 'w' : 'b';
      room.players[seat] = ws;
      info.roomCode = code;
      info.seat = seat;
      startMatch(room);
      return;
    }

    if (msg.t === 'move') {
      if (!info.roomCode || !rooms.has(info.roomCode)) return;
      const room = rooms.get(info.roomCode);
      if (info.seat !== room.state.t) return;
      if (!Array.isArray(msg.m) || msg.m.length !== 2) return;

      syncClocks(room);
      if (room.state.to) return;

      const [f, to] = msg.m;
      const legalMoves = legal(room.state);
      const ok = legalMoves.some((x) => x[0] === f && x[1] === to);
      if (!ok) return;

      const next = play(room.state, [f, to]);
      room.state = {
        ...next,
        cl: { ...room.state.cl },
        to: null,
      };
      room.lastTickAt = Date.now();

      for (const side of ['w', 'b']) {
        const pws = room.players[side];
        if (pws) send(pws, { t: 'state', s: room.state });
      }
      return;
    }

    if (msg.t === 'flag') {
      if (!info.roomCode || !rooms.has(info.roomCode)) return;
      const room = rooms.get(info.roomCode);
      syncClocks(room);
      const side = msg.side === 'b' ? 'b' : 'w';
      room.state.cl[side] = 0;
      room.state.to = side;
      for (const s of ['w', 'b']) {
        const pws = room.players[s];
        if (pws) send(pws, { t: 'state', s: room.state });
      }
      return;
    }

    if (msg.t === 'new_game') {
      if (!info.roomCode || !rooms.has(info.roomCode)) return;
      const room = rooms.get(info.roomCode);
      room.state = freshState();
      room.lastTickAt = Date.now();
      for (const s of ['w', 'b']) {
        const pws = room.players[s];
        if (pws) send(pws, { t: 'new_game', s: room.state });
      }
      return;
    }

    if (msg.t === 'leave') {
      leaveCurrent(ws);
    }
  });

  ws.on('close', () => {
    leaveCurrent(ws);
    clients.delete(ws);
  });
});

server.listen(PORT, () => {
  console.log('Chess WebSocket server running on port', PORT);
});
