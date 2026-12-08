const http = require('http');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 8080;

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Chess Arena WebSocket Server is running');
});

const wss = new WebSocketServer({ server });

let waitingRandom = null;
const rooms = new Map();
const peers = new Map();

function send(ws, data) {
  if (ws && ws.readyState === 1) {
    try {
      ws.send(JSON.stringify(data));
    } catch (_) {}
  }
}

function cleanup(ws) {
  if (waitingRandom && waitingRandom.ws === ws) {
    waitingRandom = null;
  }

  for (const [code, room] of rooms.entries()) {
    if (room.host && room.host.ws === ws) {
      if (room.guest && room.guest.ws) {
        send(room.guest.ws, { t: 'opp_left' });
        peers.delete(room.guest.ws);
      }
      rooms.delete(code);
    } else if (room.guest && room.guest.ws === ws) {
      if (room.host && room.host.ws) {
        send(room.host.ws, { t: 'opp_left' });
      }
      room.guest = null;
      rooms.delete(code);
    }
  }

  const partner = peers.get(ws);
  if (partner) {
    peers.delete(partner);
    peers.delete(ws);
    send(partner, { t: 'opp_left' });
  }
}

wss.on('connection', (ws) => {
  ws.on('message', (raw) => {
    let msg = null;
    try {
      msg = JSON.parse(String(raw));
    } catch (_) {
      return;
    }
    if (!msg || !msg.t) return;

    if (msg.t === 'find') {
      cleanup(ws);
      if (waitingRandom && waitingRandom.ws.readyState === 1 && waitingRandom.ws !== ws) {
        const p1 = waitingRandom;
        const p2 = { ws, prof: msg.p || null };
        waitingRandom = null;

        peers.set(p1.ws, p2.ws);
        peers.set(p2.ws, p1.ws);

        send(p1.ws, { t: 'matched', color: 'w', opp: p2.prof });
        send(p2.ws, { t: 'matched', color: 'b', opp: p1.prof });
      } else {
        waitingRandom = { ws, prof: msg.p || null };
        send(ws, { t: 'waiting' });
      }
      return;
    }

    if (msg.t === 'create') {
      cleanup(ws);
      const code = String(msg.room || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!code) return send(ws, { t: 'err', msg: 'کد اتاق نامعتبر است' });
      rooms.set(code, { host: { ws, prof: msg.p || null }, guest: null });
      send(ws, { t: 'waiting', room: code });
      return;
    }

    if (msg.t === 'join') {
      cleanup(ws);
      const code = String(msg.room || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const room = rooms.get(code);
      if (!room || !room.host || room.host.ws.readyState !== 1) {
        return send(ws, { t: 'err', msg: 'اتاق پیدا نشد یا بسته شده است' });
      }
      if (room.guest) {
        return send(ws, { t: 'err', msg: 'این اتاق پر است' });
      }

      room.guest = { ws, prof: msg.p || null };
      peers.set(room.host.ws, room.guest.ws);
      peers.set(room.guest.ws, room.host.ws);

      send(room.host.ws, { t: 'matched', color: 'w', opp: room.guest.prof });
      send(room.guest.ws, { t: 'matched', color: 'b', opp: room.host.prof });
      return;
    }

    if (msg.t === 's' || msg.t === 'new') {
      const partner = peers.get(ws);
      if (partner) send(partner, msg);
    }
  });

  ws.on('close', () => cleanup(ws));
  ws.on('error', () => cleanup(ws));
});

server.listen(PORT, () => {
  console.log('Chess Arena server listening on port', PORT);
});
