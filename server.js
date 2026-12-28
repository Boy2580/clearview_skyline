const crypto = require("crypto");
const WebSocket = require("ws");

const wss = new WebSocket.Server({ port: process.env.PORT || 8080 });
const rooms = new Map();
let queue = null;

const makeCode = () => crypto.randomBytes(3).toString("hex").toUpperCase();
const send = (ws, obj) => ws && ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(obj));

function startMatch(code, room) {
  const [a, b] = room.players;
  const seed = Math.floor(Math.random() * 1e9);
  room.seed = seed;
  send(a, { type: "matched", code, role: "P1", opponent: b.profile, seed });
  send(b, { type: "matched", code, role: "P2", opponent: a.profile, seed });
}

wss.on("connection", (ws) => {
  ws.profile = { name: "PLAYER", avatar: "solo" };

  ws.on("message", (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    if (msg.type === "hello") {
      ws.profile = {
        name: String(msg.name || "PLAYER").slice(0, 14),
        avatar: msg.avatar || "solo"
      };
    } else if (msg.type === "create_room") {
      const code = makeCode();
      rooms.set(code, { players: [ws], seed: 0 });
      ws.roomCode = code;
      send(ws, { type: "room_created", code });
    } else if (msg.type === "join_room") {
      const code = String(msg.code || "").trim().toUpperCase();
      const room = rooms.get(code);
      if (!room || room.players.length >= 2) {
        return send(ws, { type: "error", message: "ไม่พบห้องหรือห้องเต็ม" });
      }
      room.players.push(ws);
      ws.roomCode = code;
      startMatch(code, room);
    } else if (msg.type === "quick_match") {
      if (queue && queue !== ws && queue.readyState === WebSocket.OPEN) {
        const host = queue;
        queue = null;
        const code = makeCode();
        const room = { players: [host, ws], seed: 0 };
        rooms.set(code, room);
        host.roomCode = code;
        ws.roomCode = code;
        startMatch(code, room);
      } else {
        queue = ws;
        send(ws, { type: "queued" });
      }
    } else if (ws.roomCode) {
      const room = rooms.get(ws.roomCode);
      if (!room) return;
      const peer = room.players.find((p) => p !== ws);
      if (!peer) return;

      if (msg.type === "game_state") {
        send(peer, { type: "opponent_state", score: msg.score, hp: msg.hp, wave: msg.wave, combo: msg.combo });
      } else if (msg.type === "send_attack") {
        send(peer, { type: "incoming_attack", lane: msg.lane, kind: "smoke" });
      }
    }
  });

  ws.on("close", () => {
    if (queue === ws) queue = null;
    if (!ws.roomCode) return;
    const room = rooms.get(ws.roomCode);
    if (!room) return;
    room.players = room.players.filter((p) => p !== ws);
    if (room.players.length === 1) send(room.players[0], { type: "opponent_left" });
    if (room.players.length === 0) rooms.delete(ws.roomCode);
  });
});

console.log("CLEARVIEW WebSocket server running on port", process.env.PORT || 8080);
