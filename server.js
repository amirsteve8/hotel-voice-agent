// The Bistro Mobile Dining: zero-dependency Node server.
// Run: node server.js  →  guest app http://localhost:3000  ·  staff board http://localhost:3000/staff
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

// Load .env (KEY=value lines) without dependencies; real env vars win.
try {
  for (const line of fs.readFileSync(path.join(__dirname, ".env"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
} catch {}
const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, "public");
const DB = path.join(__dirname, "data", "orders.json");
const STATUSES = ["received", "preparing", "ready", "completed", "canceled"];

function load() {
  try { return JSON.parse(fs.readFileSync(DB, "utf8")); } catch { return []; }
}
function save(orders) {
  fs.mkdirSync(path.dirname(DB), { recursive: true });
  fs.writeFileSync(DB + ".tmp", JSON.stringify(orders, null, 2));
  fs.renameSync(DB + ".tmp", DB);
}
let orders = load();

function send(res, code, body, type = "application/json") {
  res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(type === "application/json" ? JSON.stringify(body) : body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", c => { data += c; if (data.length > 1e6) req.destroy(); });
    req.on("end", () => { try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(e); } });
  });
}
const str = (v, max = 200) => String(v ?? "").trim().slice(0, max);
const LOCATIONS = ["Guest room", "Lobby", "Pool deck", "Meeting room"];
const publicView = o => ({ id: o.id, number: o.number, type: o.type, status: o.status, mode: o.mode, location: o.location, time: o.time, outlet: o.outlet,
  name: o.guest.name.split(" ")[0], room: o.guest.room, total: o.totals.total, messages: o.messages || [], createdAt: o.createdAt, updatedAt: o.updatedAt });

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  const p = url.pathname;
  try {
    // ---- API ----
    if (p === "/api/orders" && req.method === "POST") {
      const b = await readBody(req);
      const items = Array.isArray(b.items) ? b.items.slice(0, 50).map(i => ({
        name: str(i.name, 80), mods: str(i.mods, 200), note: str(i.note, 200),
        qty: Math.max(1, Math.min(20, parseInt(i.qty) || 1)), price: Math.max(0, Number(i.price) || 0),
      })) : [];
      const guest = { name: str(b.guest?.name, 80), hotel: str(b.guest?.hotel, 80), room: str(b.guest?.room, 10), phone: str(b.guest?.phone, 30) };
      if (!items.length) return send(res, 400, { error: "Your bag is empty." });
      if (!guest.name || !guest.room) return send(res, 400, { error: "Please enter your name and room number." });
      const type = b.type === "request" ? "request" : "order";
      if (type === "request") items.forEach(i => { i.price = 0; });
      const mode = type === "request" || b.mode === "delivery" ? "delivery" : "pickup";
      const location = mode === "delivery" ? (type === "request" ? "Guest room" : LOCATIONS.includes(b.location) ? b.location : "Guest room") : null;
      const sub = items.reduce((s, i) => s + i.price * i.qty, 0);
      const fee = mode === "delivery" && type === "order" ? 5 : 0, tax = +(sub * 0.0825).toFixed(2);
      const tipPct = type === "order" ? Math.max(0, Math.min(30, Number(b.tipPct) || 0)) : 0, tip = +(sub * tipPct / 100).toFixed(2);
      const now = new Date().toISOString();
      const order = {
        id: crypto.randomUUID(), type, number: (type === "request" ? "R-" : "B-") + (2047 + orders.length), status: "received", location, locationDetail: location && !["Guest room", "Lobby"].includes(location) ? str(b.locationDetail, 80) : "", messages: [],
        outlet: str(b.outlet, 40) || "The Bistro", mode, time: str(b.time, 40) || "ASAP",
        payment: type === "request" ? "Complimentary" : b.payment === "pickup" ? "Pay at pickup" : "Charge to room",
        utensils: type === "order" && !!b.utensils, guest, items,
        totals: { sub: +sub.toFixed(2), fee, tax, tip, total: +(sub + fee + tax + tip).toFixed(2) },
        createdAt: now, updatedAt: now,
      };
      orders.push(order); save(orders);
      return send(res, 201, publicView(order));
    }
    let m;
    if ((m = p.match(/^\/api\/orders\/([\w-]+)\/messages$/)) && req.method === "POST") {
      const o = orders.find(x => x.id === m[1]);
      if (!o) return send(res, 404, { error: "Order not found" });
      const b = await readBody(req), text = str(b.text, 500);
      if (!text) return send(res, 400, { error: "Message is empty" });
      (o.messages ||= []).push({ from: b.from === "staff" ? "staff" : "guest", text, at: new Date().toISOString() });
      o.updatedAt = new Date().toISOString(); save(orders);
      return send(res, 201, publicView(o));
    }
    if ((m = p.match(/^\/api\/orders\/([\w-]+)$/))) {
      const o = orders.find(x => x.id === m[1]);
      if (!o) return send(res, 404, { error: "Order not found" });
      if (req.method === "GET") return send(res, 200, publicView(o));
      if (req.method === "PATCH") {
        const b = await readBody(req);
        if (!STATUSES.includes(b.status)) return send(res, 400, { error: "Bad status" });
        o.status = b.status; o.updatedAt = new Date().toISOString(); save(orders);
        return send(res, 200, o);
      }
    }
    // ---- local-only voice setup (key never sent back to the browser) ----
    if (p === "/api/admin/voice-config") {
      const ip = req.socket.remoteAddress || "";
      if (!["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(ip)) return send(res, 403, { error: "Setup is only available on this computer." });
      const status = () => ({ hasKey: !!process.env.RETELL_API_KEY, keyEnd: (process.env.RETELL_API_KEY || "").slice(-4), agentId: process.env.RETELL_AGENT_ID || "" });
      if (req.method === "GET") return send(res, 200, status());
      if (req.method === "POST") {
        const b = await readBody(req);
        const key = str(b.apiKey, 200), agent = str(b.agentId, 100);
        if (key && !/^[\w-]{10,200}$/.test(key)) return send(res, 400, { error: "That doesn't look like a Retell API key." });
        if (agent && !/^[\w-]{4,100}$/.test(agent)) return send(res, 400, { error: "That doesn't look like an agent ID." });
        if (key) {
          const r = await fetch("https://api.retellai.com/list-agents", { headers: { Authorization: "Bearer " + key } });
          if (r.status === 401 || r.status === 403) return send(res, 400, { error: "Retell rejected this key. Check it and try again." });
          process.env.RETELL_API_KEY = key;
        }
        if (b.agentId !== undefined) process.env.RETELL_AGENT_ID = agent;
        const envPath = path.join(__dirname, ".env");
        let lines = []; try { lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/); } catch {}
        const set = (k, v) => { const i = lines.findIndex(l => l.startsWith(k + "=")); if (i >= 0) lines[i] = k + "=" + v; else lines.push(k + "=" + v); };
        set("RETELL_API_KEY", process.env.RETELL_API_KEY || ""); set("RETELL_AGENT_ID", process.env.RETELL_AGENT_ID || "");
        fs.writeFileSync(envPath, lines.filter((l, i) => l || i < lines.length - 1).join("\n") + "\n", { mode: 0o600 });
        return send(res, 200, status());
      }
    }
    if (p === "/api/voice/web-call" && req.method === "POST") {
      const key = process.env.RETELL_API_KEY, agent = process.env.RETELL_AGENT_ID;
      if (!key || !agent) return send(res, 503, { error: "The voice assistant isn't connected yet. Please call the front desk." });
      const r = await fetch("https://api.retellai.com/v3/create-web-call", {
        method: "POST", headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
        body: JSON.stringify({ agent_id: agent }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { console.error("Retell create-web-call failed", r.status, d); return send(res, 502, { error: "The voice assistant couldn't start. Please try again." }); }
      return send(res, 200, { call_id: d.call_id, access_token: d.access_token, transport: d.transport, ice_servers: d.ice_servers });
    }
    if (p === "/api/staff/orders" && req.method === "GET") {
      return send(res, 200, [...orders].reverse());
    }

    // ---- static ----
    const file = p === "/" ? "index.html" : p === "/order" ? "order.html" : p === "/staff" ? "staff.html" : p === "/setup" ? "setup.html" : p.slice(1);
    const full = path.join(PUBLIC, path.normalize(file));
    if (!full.startsWith(PUBLIC) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) return send(res, 404, "Not found", "text/plain");
    return send(res, 200, fs.readFileSync(full), MIME[path.extname(full)] || "application/octet-stream");
  } catch (e) {
    console.error(e);
    return send(res, 500, { error: "Server error" });
  }
});

server.listen(PORT, () => {
  console.log(`Guest app:   http://localhost:${PORT}`);
  console.log(`Ordering:    http://localhost:${PORT}/order`);
  console.log(`Staff board: http://localhost:${PORT}/staff`);
  console.log(`Voice agent: ${process.env.RETELL_API_KEY && process.env.RETELL_AGENT_ID ? "connected" : "not configured (set RETELL_API_KEY and RETELL_AGENT_ID in .env)"}`);
});
