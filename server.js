const http = require('http');
const WebSocket = require('ws');

const PORT = process.env.PORT || 8080;

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Chess Arena WebSocket Server is running');
});

const wss = new WebSocket.Server({ server });

// وضعیت ۲ نفره
let random2PQueue = null; // { ws, p }
const privateRooms = new Map(); // code -> { host: { ws, p }, guest: { ws, p } | null }

// وضعیت ۴ نفره
let queue4P = []; // حداکثر تا ۳ نفر در انتظار؛ با نفر چهارم بازی شروع می‌شود
const rooms4P = new Map(); // roomId -> { id, players: [{ ws, p, color }] }

const TURN4 = ['r', 'u', 'y', 'g'];

function safeSend(ws, obj) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(obj));
    } catch (_) {}
  }
}

function cleanProf(p) {
  if (!p || typeof p !== 'object') return { n: '', a: 0, v: 0, nr: 0 };
  return {
    n: String(p.n || '').slice(0, 16),
    a: Math.max(0, Math.min(20, +p.a || 0)),
    v: p.v ? 1 : 0,
    nr: p.nr ? 1 : 0
  };
}

function cleanupClient(ws) {
  // خروج از صف تصادفی ۲ نفره
  if (random2PQueue && random2PQueue.ws === ws) {
    random2PQueue = null;
  }

  // خروج از اتاق خصوصی ۲ نفره
  for (const [code, room] of privateRooms.entries()) {
    if (room.host && room.host.ws === ws) {
      if (room.guest && room.guest.ws) {
        safeSend(room.guest.ws, { t: 'opp_left' });
        room.guest.ws.room2P = null;
      }
      privateRooms.delete(code);
    } else if (room.guest && room.guest.ws === ws) {
      if (room.host && room.host.ws) {
        safeSend(room.host.ws, { t: 'opp_left' });
        room.host.ws.room2P = null;
      }
      room.guest = null;
    }
  }

  // خروج از صف ۴ نفره
  const qIdx = queue4P.findIndex(item => item.ws === ws);
  if (qIdx !== -1) {
    queue4P.splice(qIdx, 1);
    for (let i = 0; i < queue4P.length; i++) {
      safeSend(queue4P[i].ws, { t: 'waiting', count: queue4P.length });
    }
  }

  // خروج از اتاق ۴ نفره
  if (ws.room4PId) {
    const r4 = rooms4P.get(ws.room4PId);
    if (r4) {
      for (const pl of r4.players) {
        pl.ws.room4PId = null;
        if (pl.ws !== ws) {
          safeSend(pl.ws, { t: 'opp_left' });
        }
      }
      rooms4P.delete(ws.room4PId);
    }
    ws.room4PId = null;
  }
}

function start4PlayerMatch(fourEntries) {
  const roomId = 'R4_' + Math.random().toString(36).slice(2, 8).toUpperCase();
  const players = fourEntries.map((entry, idx) => ({
    ws: entry.ws,
    p: entry.p,
    color: TURN4[idx]
  }));

  rooms4P.set(roomId, { id: roomId, players });
  const publicProfiles = players.map(x => x.p);

  for (const pl of players) {
    pl.ws.room4PId = roomId;
    safeSend(pl.ws, {
      t: 'matched4',
      room: roomId,
      color: pl.color,
      players: publicProfiles
    });
  }
}

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.room2P = null;
  ws.room4PId = null;

  ws.on('pong', () => {
    ws.isAlive = true;
  });

  ws.on('message', (raw) => {
    ws.isAlive = true;
    let d = null;
    try {
      d = JSON.parse(raw.toString());
    } catch (_) {
      return;
    }
    if (!d || !d.t) return;

    const prof = cleanProf(d.p);

    // ----- جست‌وجوی تصادفی ۲ نفره -----
    if (d.t === 'find') {
      cleanupClient(ws);
      if (random2PQueue && random2PQueue.ws !== ws && random2PQueue.ws.readyState === WebSocket.OPEN) {
        const waiter = random2PQueue;
        random2PQueue = null;
        const pairId = 'P2_' + Math.random().toString(36).slice(2, 8).toUpperCase();
        waiter.ws.room2P = { pairId, peer: ws };
        ws.room2P = { pairId, peer: waiter.ws };

        safeSend(waiter.ws, { t: 'matched', color: 'w', opp: prof });
        safeSend(ws, { t: 'matched', color: 'b', opp: waiter.p });
      } else {
        random2PQueue = { ws, p: prof };
        safeSend(ws, { t: 'waiting' });
      }
      return;
    }

    // ----- ساخت اتاق خصوصی ۲ نفره -----
    if (d.t === 'create') {
      cleanupClient(ws);
      const code = String(d.room || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      if (!code) return safeSend(ws, { t: 'err', msg: 'کد اتاق نامعتبر است' });
      if (privateRooms.has(code)) privateRooms.delete(code);

      privateRooms.set(code, { host: { ws, p: prof }, guest: null });
      ws.room2P = { code, role: 'host' };
      safeSend(ws, { t: 'waiting', room: code });
      return;
    }

    // ----- ورود به اتاق خصوصی ۲ نفره -----
    if (d.t === 'join') {
      cleanupClient(ws);
      const code = String(d.room || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      const room = privateRooms.get(code);
      if (!room || !room.host || room.host.ws.readyState !== WebSocket.OPEN) {
        return safeSend(ws, { t: 'err', msg: 'اتاق پیدا نشد یا میزبان خارج شده است' });
      }
      if (room.guest && room.guest.ws.readyState === WebSocket.OPEN) {
        return safeSend(ws, { t: 'err', msg: 'ظرفیت اتاق پر است' });
      }

      room.guest = { ws, p: prof };
      room.host.ws.room2P = { code, role: 'host', peer: ws };
      ws.room2P = { code, role: 'guest', peer: room.host.ws };

      safeSend(room.host.ws, { t: 'matched', room: code, color: 'w', opp: prof });
      safeSend(ws, { t: 'matched', room: code, color: 'b', opp: room.host.p });
      return;
    }

    // ----- همگام‌سازی بازی ۲ نفره -----
    if (d.t === 's' || d.t === 'new') {
      if (ws.room2P && ws.room2P.code) {
        const room = privateRooms.get(ws.room2P.code);
        if (room) {
          const target = room.host && room.host.ws === ws ? room.guest : room.host;
          if (target && target.ws) safeSend(target.ws, d);
        }
      } else if (ws.room2P && ws.room2P.peer) {
        safeSend(ws.room2P.peer, d);
      }
      return;
    }

    // ----- صف بازی آنلاین چهارنفره -----
    if (d.t === 'find4') {
      cleanupClient(ws);
      queue4P.push({ ws, p: prof });

      if (queue4P.length >= 4) {
        const four = queue4P.splice(0, 4);
        start4PlayerMatch(four);
      } else {
        for (const item of queue4P) {
          safeSend(item.ws, { t: 'waiting', count: queue4P.length });
        }
      }
      return;
    }

    // ----- همگام‌سازی حرکات و ساعت در بازی چهارنفره -----
    if (d.t === 'm4' && ws.room4PId) {
      const r4 = rooms4P.get(ws.room4PId);
      if (!r4) return;
      for (const pl of r4.players) {
        if (pl.ws !== ws) {
          safeSend(pl.ws, { t: 'm4', b4: d.b4 });
        }
      }
    }
  });

  ws.on('close', () => {
    cleanupClient(ws);
  });

  ws.on('error', () => {
    cleanupClient(ws);
  });
});

// بررسی زنده بودن اتصالات هر ۳۰ ثانیه
const heartbeat = setInterval(() => {
  wss.clients.forEach((ws) => {
    if (ws.isAlive === false) {
      cleanupClient(ws);
      return ws.terminate();
    }
    ws.isAlive = false;
    try {
      ws.ping();
    } catch (_) {}
  });
}, 30000);

wss.on('close', () => {
  clearInterval(heartbeat);
});

server.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});
