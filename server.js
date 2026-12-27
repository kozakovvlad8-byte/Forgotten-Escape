// Lab Escape multiplayer server.
// It does two jobs: 1) gives the game page to browsers, 2) passes messages between players in the same room.
const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000, MAX_PLAYERS = 3;
const GAME = path.join(__dirname, 'lab-escape.html');

const web = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url !== '/' && url !== '/lab-escape.html') { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  fs.createReadStream(GAME).pipe(res);
});

const rooms = new Map(); // code -> { seed, diff, players: Map(id -> socket) }
const newCode = () => {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code;
  do code = Array.from({ length: 4 }, () => letters[Math.random() * letters.length | 0]).join('');
  while (rooms.has(code));
  return code;
};
const send = (ws, msg) => ws.readyState === 1 && ws.send(JSON.stringify(msg));

const wss = new WebSocketServer({ server: web, maxPayload: 512 });
wss.on('connection', ws => {
  let room = null, code = '', id = 0;
  ws.alive = true;
  ws.on('pong', () => ws.alive = true);
  ws.on('error', () => {});
  ws.on('message', data => {
    let m;
    try { m = JSON.parse(data); } catch (e) { return; }
    if (!m) return;

    if (m.t === 'join' && !room) {
      code = String(m.room || '').toUpperCase().slice(0, 4);
      if (!code) {
        code = newCode();
        rooms.set(code, { seed: 1 + (Math.random() * 1e9 | 0), diff: [0, 1, 2].includes(m.diff) ? m.diff : 1, players: new Map() });
      }
      const found = rooms.get(code);
      if (!found) return send(ws, { t: 'error', text: 'No room with that code.' });
      if (found.players.size >= MAX_PLAYERS) return send(ws, { t: 'error', text: 'That room is full.' });
      room = found;
      id = 1; while (room.players.has(id)) id++;
      room.players.set(id, ws);
      send(ws, { t: 'joined', room: code, id, seed: room.seed, diff: room.diff });
    } else if (m.t === 'pos' && room && [m.x, m.z, m.yaw].every(Number.isFinite)) {
      for (const [other, socket] of room.players)
        if (other !== id) send(socket, { t: 'pos', id, x: m.x, z: m.z, yaw: m.yaw, h: !!m.h });
    }
  });
  ws.on('close', () => {
    if (!room) return;
    room.players.delete(id);
    for (const socket of room.players.values()) send(socket, { t: 'left', id });
    if (!room.players.size) rooms.delete(code);
  });
});

// drop players whose connection silently died
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) ws.terminate();
    else { ws.alive = false; ws.ping(); }
  }
}, 30000);
web.listen(PORT, () => console.log('Lab Escape server running: http://localhost:' + PORT));
