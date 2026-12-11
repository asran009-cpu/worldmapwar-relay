// World Map War & Create Map — 멀티 중계 서버 (Node.js)
// 실행: node relay.js  (포트: 환경변수 PORT, 기본 8787)
// 방 = 모드별 서버 1개 (1830 · 1910 · 1936 · 1962 · 현대). 첫 접속자가 방장(게임 계산), 나머지는 상태를 받아 본다.
// v3: BOT_KEY 로 접속한 AI 방장(봇)이 있으면 언제나 봇이 방장 — 24시간 계산. 3시간이 지나면 자동 초기화.
// 방장이 나가면 가장 오래 있던 사람이 방장이 되고, 서버에 남은 마지막 상태에서 이어 간다. 아무도 없어도 상태는 남는다.
const http = require("http"), { WebSocketServer } = require("ws");
const PORT = +process.env.PORT || 8787, ROOMS = ["1830", "1910", "1936", "1962", "2014"], MAXP = +process.env.MAXP || 200;
const BOT_KEY = process.env.BOT_KEY || "", AUTO_RESET = 3 * 60 * 60 * 1000;   /* v3: AI 방장(봇) 비밀키 · 3시간 자동 초기화 */
const rooms = new Map(); for (const r of ROOMS) rooms.set(r, { id: r, socks: new Map(), host: "", bot: "", pendBot: "", hoT: null, gameT: 0, snap: null, snapSeq: 0, deltas: [], nat: new Map(), names: new Map() });
let cidN = 0;
const send = (ws, m) => { try { if (ws.readyState === 1) ws.send(typeof m === "string" ? m : JSON.stringify(m)); } catch (e) {} };
const roster = (R) => [...R.socks.keys()].map((c) => ({ cid: c, name: R.names.get(c) || "?", nat: R.nat.get(c) || 0, host: c === R.host, bot: c === R.bot }));
const stale = (R) => !!(R.snap && R.gameT && Date.now() - R.gameT >= AUTO_RESET);
function clearRoom(R) { R.snap = null; R.snapSeq = 0; R.deltas = []; R.nat = new Map(); R.gameT = 0; }
function sendState(R, cid) { const w = R.socks.get(cid); if (!w || !R.snap) return; send(w, { t: "snap", seq: R.snapSeq, data: R.snap }); for (const d of R.deltas) if (d.seq > R.snapSeq) send(w, d.raw); }
function doHandoff(R) {   /* 사람 방장 → AI 방장: 방장이 올린 최신 상태를 봇에게 넘기고 사람은 참가자로 */
  if (R.hoT) { clearTimeout(R.hoT); R.hoT = null; } const b = R.pendBot; R.pendBot = ""; if (!b || !R.socks.has(b)) return; const old = R.host; R.host = b;
  if (R.snap) sendState(R, b); else send(R.socks.get(b), { t: "nosnap" });
  if (old && old !== b && R.socks.has(old)) send(R.socks.get(old), { t: "demote" });
  bcast(R, { t: "host", host: R.host }); bcast(R, { t: "players", players: roster(R) }); }
setInterval(() => { for (const R of rooms.values()) if (!R.socks.size && stale(R)) clearRoom(R); }, 60000);
const bcast = (R, m, except) => { const s = JSON.stringify(m); for (const [c, ws] of R.socks) if (c !== except) send(ws, s); };
/* ===== AI 학습 데이터 보관 (v2) — 게임이 배운 대화를 여기에 모으고, 깃허브 저장소의 data/learn.json 에 주기적으로 커밋한다.
   깃허브 토큰은 서버 환경변수에만 둔다 (게임 파일에는 절대 넣지 않는다):
     GITHUB_TOKEN = 저장소 contents 쓰기 권한이 있는 fine-grained 토큰
     GITHUB_REPO  = 주인/저장소  (예: myname/worldmapwar-data)
     GITHUB_PATH  = data/learn.json (생략 가능)   GITHUB_BRANCH = main (생략 가능)
   토큰이 없으면 서버 메모리에만 보관한다 (서버가 재시작되면 사라짐). */
const GH = { tok: process.env.GITHUB_TOKEN || "", repo: process.env.GITHUB_REPO || "", path: process.env.GITHUB_PATH || "data/learn.json", br: process.env.GITHUB_BRANCH || "main", sha: null };
const LMAX = +process.env.LEARN_MAX || 8000; let LEARN = [], lDirty = false, lSaving = false;
const ghUrl = () => `${process.env.GITHUB_API || "https://api.github.com"}/repos/${GH.repo}/contents/${GH.path}`;
const ghHdr = () => ({ Authorization: "Bearer " + GH.tok, Accept: "application/vnd.github+json", "User-Agent": "worldmapwar-relay", "X-GitHub-Api-Version": "2022-11-28" });
async function ghLoad() { if (!GH.tok || !GH.repo) return; try { const r = await fetch(ghUrl() + "?ref=" + encodeURIComponent(GH.br), { headers: ghHdr() }); if (r.status === 404) { console.log("learn: 저장소에 파일이 아직 없음 (처음 저장 때 만든다)"); return; } const j = await r.json(); GH.sha = j.sha || null; const txt = Buffer.from(j.content || "", "base64").toString("utf8"); const L = JSON.parse(txt || "[]"); if (Array.isArray(L)) LEARN = L.slice(-LMAX); console.log("learn: 깃허브에서", LEARN.length, "개 불러옴"); } catch (e) { console.warn("learn load", e.message); } }
async function ghSave() { if (!GH.tok || !GH.repo || !lDirty || lSaving) return; lSaving = true; lDirty = false;
  try { const body = { message: `AI 학습 데이터 ${LEARN.length}개`, content: Buffer.from(JSON.stringify(LEARN)).toString("base64"), branch: GH.br }; if (GH.sha) body.sha = GH.sha;
    let r = await fetch(ghUrl(), { method: "PUT", headers: { ...ghHdr(), "content-type": "application/json" }, body: JSON.stringify(body) });
    if (r.status === 409 || r.status === 422) { const g = await fetch(ghUrl() + "?ref=" + encodeURIComponent(GH.br), { headers: ghHdr() }); if (g.ok) { const j = await g.json(); GH.sha = j.sha; body.sha = j.sha; r = await fetch(ghUrl(), { method: "PUT", headers: { ...ghHdr(), "content-type": "application/json" }, body: JSON.stringify(body) }); } }
    if (r.ok) { const j = await r.json(); GH.sha = j.content && j.content.sha; console.log("learn: 깃허브에 저장", LEARN.length); } else { lDirty = true; console.warn("learn save", r.status, (await r.text()).slice(0, 200)); }
  } catch (e) { lDirty = true; console.warn("learn save", e.message); } finally { lSaving = false; } }
setInterval(ghSave, (+process.env.LEARN_SAVE_MIN || 5) * 60000); ghLoad();
const lRate = new Map();   /* 접속 주소마다 1분에 30개까지 */
const clip = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u001f]/g, " ").slice(0, n);
function learnAdd(x, ip) { const now = Date.now(), r = lRate.get(ip) || { t: now, n: 0 }; if (now - r.t > 60000) { r.t = now; r.n = 0; } if (++r.n > 30) { lRate.set(ip, r); return "too_many"; } lRate.set(ip, r);
  const q = clip(x.q, 200).trim(), a = clip(x.a, 300).trim(); if (!q || !a) return "empty"; if (LEARN.some((y) => y.q === q && y.a === a)) return "dup";
  LEARN.push({ q, a, it: clip(x.it || "none", 24), c: clip(x.c || "any", 40), t: now }); if (LEARN.length > LMAX) LEARN.splice(0, LEARN.length - LMAX); lDirty = true; return "ok"; }
const server = http.createServer((req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "content-type"); res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  if (req.method === "OPTIONS") { res.statusCode = 204; return res.end(); }
  if (req.url.startsWith("/learn")) { res.setHeader("content-type", "application/json; charset=utf-8");
    if (req.method === "GET") { const u = new URL(req.url, "http://x"), lim = Math.max(1, Math.min(3000, +u.searchParams.get("limit") || 1500)); return res.end(JSON.stringify(LEARN.slice(-lim).reverse())); }
    if (req.method === "POST") { let buf = ""; req.on("data", (c) => { buf += c; if (buf.length > 20000) req.destroy(); }); req.on("end", () => { let x; try { x = JSON.parse(buf); } catch (e) { res.statusCode = 400; return res.end('{"ok":false}'); } const ip = (req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim(); const st = learnAdd(x || {}, ip); res.statusCode = st === "too_many" ? 429 : 200; res.end(JSON.stringify({ ok: st === "ok" || st === "dup", st, n: LEARN.length })); }); return; }
    res.statusCode = 405; return res.end("{}"); }
  if (req.url.startsWith("/rooms")) { res.setHeader("content-type", "application/json"); return res.end(JSON.stringify(ROOMS.map((r) => { const R = rooms.get(r); return { id: r, players: R.socks.size - (R.bot && R.socks.has(R.bot) ? 1 : 0), max: MAXP, running: !!R.snap || !!R.host, ai: !!(R.bot && R.socks.has(R.bot)), resetIn: R.gameT ? Math.max(0, AUTO_RESET - (Date.now() - R.gameT)) : 0 }; }))); }
  res.end("World Map War relay OK");
});
const wss = new WebSocketServer({ server, maxPayload: 64 * 1024 * 1024 });
wss.on("connection", (ws, req) => {
  const u = new URL(req.url, "http://x"), R = rooms.get(u.searchParams.get("room") || "");
  if (!R) { send(ws, { t: "err", msg: "없는 서버" }); return ws.close(); }
  if (R.socks.size >= MAXP) { send(ws, { t: "err", msg: "서버가 꽉 찼습니다" }); return ws.close(); }
  const cid = "c" + (++cidN).toString(36) + Math.random().toString(36).slice(2, 6);
  const isBot = !!BOT_KEY && u.searchParams.get("bot") === BOT_KEY;
  R.socks.set(cid, ws); R.names.set(cid, isBot ? "🤖 AI 방장" : (u.searchParams.get("name") || "플레이어").slice(0, 20));
  if (stale(R) && (isBot || !R.host)) clearRoom(R);   /* 3시간이 지난 판은 새로 */
  if (isBot) { if (R.bot && R.socks.has(R.bot) && R.bot !== cid) { send(ws, { t: "err", msg: "이미 AI 방장이 있습니다" }); R.socks.delete(cid); R.names.delete(cid); return ws.close(); } R.bot = cid; }
  let pend = false; if (!R.host) R.host = cid; else if (isBot && R.host !== cid) { pend = true; R.pendBot = cid; send(R.socks.get(R.host), { t: "handoff" }); R.hoT = setTimeout(() => doHandoff(R), 12000); }
  send(ws, { t: "welcome", cid, host: pend ? cid : R.host, room: R.id, hasSnap: pend ? true : !!R.snap, players: roster(R) });
  if (R.host === cid && R.snap) { send(ws, { t: "snap", seq: R.snapSeq, data: R.snap }); for (const d of R.deltas) send(ws, d.raw); }
  if (R.host !== cid) send(R.socks.get(R.host), { t: "join", cid, name: R.names.get(cid) });
  bcast(R, { t: "players", players: roster(R) });
  ws.on("message", (buf) => {
    let m; try { m = JSON.parse(buf.toString()); } catch (e) { return; }
    if (process.env.DEBUG) console.log(R.id, cid, m.t, buf.length);
    const isHost = cid === R.host;
    if (m.t === "snap" && isHost) { R.snap = m.data; R.snapSeq = m.seq; if (m.gameT) R.gameT = +m.gameT || R.gameT; R.deltas = R.deltas.filter((d) => d.seq > m.seq); return; }
    if (m.t === "handoffok" && isHost) { if (R.pendBot) doHandoff(R); return; }
    if (m.t === "d" && isHost) { const raw = JSON.stringify(m); R.deltas.push({ seq: m.seq, raw }); if (R.deltas.length > 3000) R.deltas.shift(); for (const [c, w] of R.socks) if (c !== cid) send(w, raw); return; }
    if (m.t === "getsnap") { if (R.snap) { send(ws, { t: "snap", seq: R.snapSeq, data: R.snap }); for (const d of R.deltas) if (d.seq > R.snapSeq) send(ws, d.raw); } else send(R.socks.get(R.host), { t: "needsnap", cid }); return; }
    if (m.t === "nat" && isHost) { R.nat = new Map(Object.entries(m.nat || {})); bcast(R, { t: "players", players: roster(R) }); return; }
    if (m.t === "reset" && isHost) { clearRoom(R); bcast(R, { t: "reset", auto: !!m.auto }, cid); bcast(R, { t: "players", players: roster(R) }); return; }
    if (m.to === "host") { m.from = cid; return send(R.socks.get(R.host), m); }
    if (m.to && R.socks.has(m.to) && isHost) return send(R.socks.get(m.to), m);
    if (m.to === "all" && isHost) return bcast(R, m, cid);
  });
  ws.on("close", () => {
    R.socks.delete(cid); R.names.delete(cid); R.nat.delete(cid); if (R.bot === cid) R.bot = ""; if (R.pendBot === cid) { R.pendBot = ""; if (R.hoT) { clearTimeout(R.hoT); R.hoT = null; } }
    if (R.host === cid && R.pendBot) { doHandoff(R); bcast(R, { t: "players", players: roster(R) }); return; }   /* 사람 방장이 나가면 기다리던 AI 방장이 바로 */
    if (R.host === cid) { R.host = R.socks.size ? [...R.socks.keys()][0] : ""; if (R.host) { const h = R.socks.get(R.host); send(h, { t: "promote" }); if (R.snap) { send(h, { t: "snap", seq: R.snapSeq, data: R.snap }); for (const d of R.deltas) if (d.seq > R.snapSeq) send(h, d.raw); } } bcast(R, { t: "host", host: R.host }); }
    else if (R.host) send(R.socks.get(R.host), { t: "leave", cid });
    bcast(R, { t: "players", players: roster(R) });
  });
});
server.listen(PORT, () => console.log("relay on :" + PORT));
process.on("SIGTERM", async () => { try { await ghSave(); } catch (e) {} process.exit(0); });   /* 서버가 꺼지기 전에 남은 학습 데이터를 깃허브에 저장 */
