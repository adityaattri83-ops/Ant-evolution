const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');

const W = 3000, H = 3000, FOOD = 250, BOTS = 12, EDGE = 1.1; // khane ke liye health 10% zyada
const STAGES = [ // xp, max health, size, speed
  [0, 100, 14, 190], [60, 150, 18, 180], [180, 220, 24, 170], [400, 320, 31, 160], [800, 500, 40, 150]
];
const rnd = n => Math.random() * n;
const players = new Map(), food = [];
let nextId = 1;

const newFood = () => ({ x: rnd(W), y: rnd(H) });
for (let i = 0; i < FOOD; i++) food.push(newFood());

function spawn(name, bot) {
  const p = { id: nextId++, name, bot, x: rnd(W), y: rnd(H), a: rnd(6.28), xp: 0, stage: 0, hp: 100, safe: Date.now() + 3000, move: true, pw: bot ? 0.6 : 0, boost: false };
  players.set(p.id, p);
  return p;
}
function gain(p, xp, hp) {
  p.xp += xp;
  while (p.stage < 4 && p.xp >= STAGES[p.stage + 1][0]) {
    p.stage++;
    p.hp += STAGES[p.stage][1] - STAGES[p.stage - 1][1];
  }
  p.hp = Math.min(STAGES[p.stage][1], p.hp + hp);
}

const server = http.createServer((req, res) => {
  fs.readFile(path.join(__dirname, 'index.html'), (e, data) => {
    res.writeHead(e ? 500 : 200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server, maxPayload: 256 });
wss.on('connection', ws => {
  ws.on('error', () => {});
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m) return;
    if (m.t === 'join' && !players.has(ws.pid)) {
      ws.pid = spawn(String(m.name || 'Cheenti').slice(0, 14), false).id;
      ws.send(JSON.stringify({ t: 'hi', id: ws.pid, W, H }));
    }
    const p = players.get(ws.pid);
    if (p && m.t === 'dir' && Number.isFinite(m.a)) { p.a = m.a; p.move = !!m.move; p.pw = Math.max(0, Math.min(1, +m.p || 0)); p.boost = !!m.b; }
  });
  ws.on('close', () => players.delete(ws.pid));
});

let last = Date.now();
setInterval(() => {
  const now = Date.now(), dt = (now - last) / 1000; last = now;
  let bots = 0;
  for (const p of players.values()) if (p.bot) bots++;
  if (bots < BOTS) spawn('Bot ' + nextId, true);

  for (const p of players.values()) {
    const [, max, size, speed] = STAGES[p.stage];
    if (p.bot && Math.random() < 0.03) p.a = rnd(6.28);
    const fast = p.boost && p.move && p.hp > 30;
    const v = speed * p.pw * (fast ? 1.7 : 1);
    if (fast) p.hp -= 10 * dt;
    if (p.move) {
      p.x = Math.max(0, Math.min(W, p.x + Math.cos(p.a) * v * dt));
      p.y = Math.max(0, Math.min(H, p.y + Math.sin(p.a) * v * dt));
    }
    if (p.bot && (p.x <= 0 || p.x >= W || p.y <= 0 || p.y >= H)) p.a += Math.PI;
    p.hp = Math.min(max, p.hp + 2 * dt);
    for (let i = 0; i < food.length; i++)
      if (Math.hypot(food[i].x - p.x, food[i].y - p.y) < size + 5) { gain(p, 5, 6); food[i] = newFood(); }
  }

  const list = [...players.values()];
  for (const a of list) for (const b of list) {
    if (a === b || !players.has(a.id) || !players.has(b.id)) continue;
    if (now < a.safe || now < b.safe || a.hp < b.hp * EDGE) continue;
    if (Math.hypot(a.x - b.x, a.y - b.y) < STAGES[a.stage][2] + STAGES[b.stage][2] * 0.3) {
      players.delete(b.id);
      gain(a, 30 + Math.floor(b.xp * 0.5), b.hp * 0.4);
      for (const ws of wss.clients) if (ws.pid === b.id) ws.send(JSON.stringify({ t: 'dead', by: a.name, xp: b.xp }));
    }
  }

  const ants = [...players.values()].map(p => ({ id: p.id, n: p.name, x: Math.round(p.x), y: Math.round(p.y), a: +p.a.toFixed(2), s: p.stage, r: STAGES[p.stage][2], hp: Math.round(p.hp), max: STAGES[p.stage][1], xp: p.xp, safe: now < p.safe }));
  const msg = JSON.stringify({ t: 'state', ants, food: food.map(f => [Math.round(f.x), Math.round(f.y)]) });
  for (const ws of wss.clients) if (ws.readyState === 1 && ws.bufferedAmount < 1e6) ws.send(msg);
}, 50);

server.listen(process.env.PORT || 3000, () => console.log('Game chal raha hai: http://localhost:' + (process.env.PORT || 3000)));
