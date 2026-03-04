'use strict';

const express = require('express');
const os = require('os');

const app = express();
const PORT = process.env.PORT || 3000;
const APP_ENV = process.env.APP_ENV || 'development';
const LOG_LEVEL = process.env.LOG_LEVEL || 'info';

// ─── Pod Identity ────────────────────────────────────────────────────────────
const POD_NAME = process.env.POD_NAME || os.hostname();
const POD_IP   = process.env.POD_IP   || getLocalIP();
const START_TIME = Date.now();

function getLocalIP() {
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    for (const iface of ifaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) return iface.address;
    }
  }
  return '127.0.0.1';
}

// ─── Per-route request counters ───────────────────────────────────────────────
const counters = { total: 0, routes: {} };

function track(route) {
  return (_req, _res, next) => {
    counters.total++;
    counters.routes[route] = (counters.routes[route] || 0) + 1;
    next();
  };
}

function getUptimeStr() {
  const secs = Math.floor((Date.now() - START_TIME) / 1000);
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  return `${h}h ${m}m ${s}s`;
}

// ─── Middleware ───────────────────────────────────────────────────────────────
app.use(express.json());
app.use((req, res, next) => {
  if (LOG_LEVEL === 'info') {
    console.log(`[${new Date().toISOString()}] [${POD_NAME}] ${req.method} ${req.url}`);
  }
  // Inject pod identity into every response header
  res.setHeader('X-Pod-Name', POD_NAME);
  res.setHeader('X-Pod-IP', POD_IP);
  next();
});

// ─── Routes ───────────────────────────────────────────────────────────────────

/**
 * GET /
 * Main endpoint — shows which pod handled this request.
 */
app.get('/', track('/'), (req, res) => {
  res.json({
    message: '🚀 Hello from Kubernetes!',
    pod: {
      name:      POD_NAME,
      ip:        POD_IP,
      env:       APP_ENV,
    },
    requestNumber: counters.total,
    uptime: getUptimeStr(),
    timestamp: new Date().toISOString(),
  });
});

/**
 * GET /stats
 * Returns full statistics for THIS pod.
 * Kubernetes Dashboard or the browser dashboard polls this.
 */
app.get('/stats', track('/stats'), (_req, res) => {
  res.json({
    pod: {
      name:      POD_NAME,
      ip:        POD_IP,
      hostname:  os.hostname(),
      platform:  os.platform(),
      cpuCores:  os.cpus().length,
      memoryMB:  Math.round(os.totalmem() / 1024 / 1024),
      freeMB:    Math.round(os.freemem()  / 1024 / 1024),
    },
    app: {
      env:       APP_ENV,
      port:      PORT,
      nodeVersion: process.version,
      pid:       process.pid,
    },
    requests: {
      total:     counters.total,
      byRoute:   counters.routes,
    },
    uptime:      getUptimeStr(),
    startedAt:   new Date(START_TIME).toISOString(),
    capturedAt:  new Date().toISOString(),
  });
});

/**
 * GET /health
 * Kubernetes LIVENESS probe — if this fails, K8s restarts the pod (auto-healing).
 */
app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'healthy', pod: POD_NAME });
});

/**
 * GET /ready
 * Kubernetes READINESS probe — if this fails, K8s stops sending traffic to this pod.
 */
app.get('/ready', (_req, res) => {
  res.status(200).json({ status: 'ready', pod: POD_NAME });
});

/**
 * GET /crash   [DEMO — auto-healing demo]
 * Simulates a crash so you can watch K8s auto-restart the pod.
 */
app.get('/crash', (_req, _res) => {
  console.error(`[${POD_NAME}] 💥 Simulated crash triggered! K8s will restart me...`);
  process.exit(1);
});

/**
 * GET /dashboard
 * A rich HTML dashboard that polls /stats on every pod and shows a live table.
 * Works via the Service (load balancer) — each refresh may hit a different pod,
 * so we accumulate stats across pods on the client side.
 */
app.get('/dashboard', track('/dashboard'), (_req, res) => {
  res.setHeader('Content-Type', 'text/html');
  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>⎈ Kubernetes Pod Dashboard</title>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
  <style>
    :root {
      --bg: #0a0e1a;
      --surface: #111827;
      --surface2: #1a2235;
      --border: #1e3a5f;
      --accent: #3b82f6;
      --accent2: #06b6d4;
      --green: #10b981;
      --yellow: #f59e0b;
      --red: #ef4444;
      --text: #e2e8f0;
      --muted: #64748b;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: var(--bg);
      color: var(--text);
      font-family: 'Inter', sans-serif;
      min-height: 100vh;
      padding: 0;
    }

    /* Header */
    header {
      background: linear-gradient(135deg, #0f172a 0%, #1e3a5f 100%);
      border-bottom: 1px solid var(--border);
      padding: 20px 32px;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .header-left { display: flex; align-items: center; gap: 14px; }
    .logo {
      width: 44px; height: 44px;
      background: linear-gradient(135deg, var(--accent), var(--accent2));
      border-radius: 12px;
      display: flex; align-items: center; justify-content: center;
      font-size: 22px;
    }
    h1 { font-size: 20px; font-weight: 700; }
    h1 span { color: var(--accent2); }
    .subtitle { font-size: 13px; color: var(--muted); margin-top: 2px; }
    .live-badge {
      display: flex; align-items: center; gap: 7px;
      background: rgba(16,185,129,0.1); border: 1px solid rgba(16,185,129,0.3);
      border-radius: 20px; padding: 6px 14px;
      font-size: 12px; color: var(--green); font-weight: 600;
    }
    .pulse {
      width: 8px; height: 8px; border-radius: 50%;
      background: var(--green);
      animation: pulse 1.5s infinite;
    }
    @keyframes pulse {
      0%,100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.4; transform: scale(0.8); }
    }

    /* Main layout */
    main { padding: 28px 32px; max-width: 1400px; margin: 0 auto; }

    /* Summary cards */
    .cards {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 16px;
      margin-bottom: 28px;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 20px;
      position: relative;
      overflow: hidden;
      transition: transform 0.2s, border-color 0.2s;
    }
    .card:hover { transform: translateY(-2px); border-color: var(--accent); }
    .card::before {
      content: '';
      position: absolute; top: 0; left: 0; right: 0; height: 3px;
    }
    .card.blue::before  { background: linear-gradient(90deg, var(--accent), var(--accent2)); }
    .card.green::before { background: linear-gradient(90deg, var(--green), #34d399); }
    .card.yellow::before{ background: linear-gradient(90deg, var(--yellow), #fbbf24); }
    .card.red::before   { background: linear-gradient(90deg, var(--red), #f87171); }
    .card-label { font-size: 12px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.08em; margin-bottom: 8px; }
    .card-value { font-size: 32px; font-weight: 700; font-family: 'JetBrains Mono', monospace; }
    .card-sub { font-size: 12px; color: var(--muted); margin-top: 4px; }
    .card.blue .card-value  { color: var(--accent); }
    .card.green .card-value { color: var(--green); }
    .card.yellow .card-value{ color: var(--yellow); }
    .card.red .card-value   { color: var(--red); }

    /* Section title */
    .section-title {
      font-size: 14px; font-weight: 600; color: var(--muted);
      text-transform: uppercase; letter-spacing: 0.1em;
      margin-bottom: 14px;
      display: flex; align-items: center; gap: 8px;
    }
    .section-title::after {
      content: ''; flex: 1; height: 1px; background: var(--border);
    }

    /* Pod grid */
    .pod-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));
      gap: 16px;
      margin-bottom: 28px;
    }
    .pod-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 20px;
      transition: all 0.3s;
      animation: slideIn 0.4s ease;
    }
    @keyframes slideIn {
      from { opacity: 0; transform: translateY(10px); }
      to   { opacity: 1; transform: translateY(0); }
    }
    .pod-card.active { border-color: var(--green); box-shadow: 0 0 20px rgba(16,185,129,0.1); }
    .pod-header {
      display: flex; align-items: center; justify-content: space-between;
      margin-bottom: 14px;
    }
    .pod-name {
      font-family: 'JetBrains Mono', monospace;
      font-size: 13px; font-weight: 500;
      color: var(--accent2);
      background: rgba(6,182,212,0.1);
      border: 1px solid rgba(6,182,212,0.2);
      border-radius: 8px; padding: 4px 10px;
    }
    .pod-status {
      font-size: 11px; font-weight: 600; border-radius: 20px;
      padding: 3px 10px; display: flex; align-items: center; gap: 5px;
    }
    .pod-status.running {
      background: rgba(16,185,129,0.1); border: 1px solid rgba(16,185,129,0.3);
      color: var(--green);
    }
    .pod-status.stale {
      background: rgba(245,158,11,0.1); border: 1px solid rgba(245,158,11,0.3);
      color: var(--yellow);
    }
    .pod-stat-row {
      display: flex; justify-content: space-between; align-items: center;
      padding: 8px 0; border-bottom: 1px solid rgba(30,58,95,0.5);
      font-size: 13px;
    }
    .pod-stat-row:last-child { border-bottom: none; }
    .stat-label { color: var(--muted); }
    .stat-val { font-family: 'JetBrains Mono', monospace; font-weight: 500; }
    .bar-wrap { margin-top: 12px; }
    .bar-label { font-size: 11px; color: var(--muted); margin-bottom: 4px; display: flex; justify-content: space-between; }
    .bar-bg { height: 6px; background: var(--surface2); border-radius: 99px; overflow: hidden; }
    .bar-fill { height: 100%; border-radius: 99px; transition: width 0.6s ease; }
    .bar-fill.blue { background: linear-gradient(90deg, var(--accent), var(--accent2)); }
    .bar-fill.green { background: linear-gradient(90deg, var(--green), #34d399); }

    /* Request log */
    .log-box {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 16px;
      overflow: hidden;
    }
    .log-header {
      padding: 14px 20px; border-bottom: 1px solid var(--border);
      display: flex; align-items: center; justify-content: space-between;
      font-size: 13px; font-weight: 600;
    }
    .log-list { max-height: 260px; overflow-y: auto; padding: 4px 0; }
    .log-list::-webkit-scrollbar { width: 4px; }
    .log-list::-webkit-scrollbar-track { background: transparent; }
    .log-list::-webkit-scrollbar-thumb { background: var(--border); border-radius: 99px; }
    .log-item {
      display: flex; align-items: center; gap: 14px;
      padding: 9px 20px; font-size: 12px; font-family: 'JetBrains Mono', monospace;
      border-bottom: 1px solid rgba(30,58,95,0.3);
      animation: fadeIn 0.3s ease;
    }
    @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
    .log-time { color: var(--muted); min-width: 85px; }
    .log-pod { color: var(--accent2); }
    .log-msg { color: var(--text); flex: 1; }
    .log-count { color: var(--yellow); }

    /* Controls */
    .controls {
      display: flex; gap: 10px; align-items: center; margin-bottom: 24px; flex-wrap: wrap;
    }
    .btn {
      padding: 9px 18px; border-radius: 10px; border: none;
      font-size: 13px; font-weight: 600; cursor: pointer;
      transition: all 0.2s; font-family: 'Inter', sans-serif;
    }
    .btn-primary {
      background: linear-gradient(135deg, var(--accent), var(--accent2));
      color: white;
    }
    .btn-primary:hover { transform: translateY(-1px); box-shadow: 0 4px 15px rgba(59,130,246,0.3); }
    .btn-danger {
      background: rgba(239,68,68,0.1); border: 1px solid rgba(239,68,68,0.3);
      color: var(--red);
    }
    .btn-danger:hover { background: rgba(239,68,68,0.2); }
    .btn-outline {
      background: transparent; border: 1px solid var(--border);
      color: var(--text);
    }
    .btn-outline:hover { border-color: var(--accent); color: var(--accent); }
    .interval-select {
      background: var(--surface); border: 1px solid var(--border);
      color: var(--text); border-radius: 10px; padding: 9px 14px;
      font-size: 13px; font-family: 'Inter', sans-serif; outline: none;
    }
    .last-update { margin-left: auto; font-size: 12px; color: var(--muted); }

    .empty-state {
      text-align: center; padding: 60px 20px; color: var(--muted);
    }
    .empty-state .icon { font-size: 48px; margin-bottom: 12px; }
  </style>
</head>
<body>

<header>
  <div class="header-left">
    <div class="logo">⎈</div>
    <div>
      <h1>Kubernetes <span>Pod Dashboard</span></h1>
      <div class="subtitle">Real-time pod statistics &amp; load balancer view</div>
    </div>
  </div>
  <div class="live-badge"><div class="pulse"></div> LIVE</div>
</header>

<main>
  <!-- Controls -->
  <div class="controls">
    <button class="btn btn-primary" onclick="fetchStats()">↻ Refresh Now</button>
    <button class="btn btn-danger" onclick="simulateCrash()">💥 Crash a Pod (auto-heal demo)</button>
    <button class="btn btn-outline" onclick="clearLog()">🗑 Clear Log</button>
    <select class="interval-select" id="intervalSelect" onchange="changeInterval()">
      <option value="2000">Auto-refresh: 2s</option>
      <option value="5000" selected>Auto-refresh: 5s</option>
      <option value="10000">Auto-refresh: 10s</option>
      <option value="0">Auto-refresh: Off</option>
    </select>
    <div class="last-update" id="lastUpdate">Never updated</div>
  </div>

  <!-- Summary cards -->
  <div class="cards">
    <div class="card blue">
      <div class="card-label">Active Pods Seen</div>
      <div class="card-value" id="cardPods">—</div>
      <div class="card-sub">unique pod names</div>
    </div>
    <div class="card green">
      <div class="card-label">Total Requests</div>
      <div class="card-value" id="cardTotal">—</div>
      <div class="card-sub">across all pods</div>
    </div>
    <div class="card yellow">
      <div class="card-label">Avg Requests / Pod</div>
      <div class="card-value" id="cardAvg">—</div>
      <div class="card-sub">load balance ratio</div>
    </div>
    <div class="card red">
      <div class="card-label">Pod Handling This Req</div>
      <div class="card-value" id="cardCurrent" style="font-size:14px;word-break:break-all;">—</div>
      <div class="card-sub">current pod name</div>
    </div>
  </div>

  <!-- Pod cards -->
  <div class="section-title">Per-Pod Statistics</div>
  <div class="pod-grid" id="podGrid">
    <div class="empty-state">
      <div class="icon">⎈</div>
      <div>Loading pod data…</div>
    </div>
  </div>

  <!-- Request log -->
  <div class="section-title">Request Log</div>
  <div class="log-box">
    <div class="log-header">
      <span>📡 Live Request Feed</span>
      <span id="logCount" style="color:var(--muted);font-weight:400;">0 entries</span>
    </div>
    <div class="log-list" id="logList">
      <div style="padding:20px;text-align:center;color:var(--muted);font-size:13px;">No requests logged yet…</div>
    </div>
  </div>
</main>

<script>
  // ─── State ─────────────────────────────────────────────────────────────────
  const podData = {}; // podName → latest stats snapshot
  const log     = []; // request log
  let   timer   = null;
  const SERVICE_URL = window.location.origin; // the NodePort service URL

  // ─── Fetch stats from this pod ──────────────────────────────────────────────
  async function fetchStats() {
    try {
      const res  = await fetch(SERVICE_URL + '/stats');
      const data = await res.json();
      const pn   = data.pod.name;

      // Accumulate per-pod data (keep max request count)
      if (!podData[pn] || data.requests.total >= (podData[pn].requests?.total || 0)) {
        podData[pn] = data;
      }

      // Log this request
      log.unshift({
        time:  new Date().toLocaleTimeString(),
        pod:   pn,
        total: data.requests.total,
        msg:   'GET /stats',
      });
      if (log.length > 100) log.pop();

      renderCards(data, pn);
      renderPods();
      renderLog();

      document.getElementById('lastUpdate').textContent =
        'Updated: ' + new Date().toLocaleTimeString();
    } catch (e) {
      console.error('Fetch error:', e);
    }
  }

  // ─── Render summary cards ───────────────────────────────────────────────────
  function renderCards(latest, currentPod) {
    const names  = Object.keys(podData);
    const totals = names.map(n => podData[n].requests.total);
    const grand  = totals.reduce((a,b) => a + b, 0);
    const avg    = names.length ? Math.round(grand / names.length) : 0;

    document.getElementById('cardPods').textContent    = names.length;
    document.getElementById('cardTotal').textContent   = grand;
    document.getElementById('cardAvg').textContent     = avg;
    document.getElementById('cardCurrent').textContent = currentPod;
  }

  // ─── Render pod grid ────────────────────────────────────────────────────────
  function renderPods() {
    const names = Object.keys(podData);
    if (!names.length) return;

    const maxReqs = Math.max(...names.map(n => podData[n].requests.total), 1);

    document.getElementById('podGrid').innerHTML = names.map(name => {
      const d = podData[name];
      const requests = d.requests?.total || 0;
      const memUsed  = d.pod.memoryMB - d.pod.freeMB;
      const memPct   = Math.round((memUsed / d.pod.memoryMB) * 100);
      const reqPct   = Math.round((requests / maxReqs) * 100);
      const isActive = name === lastPod;

      return \`
        <div class="pod-card \${isActive ? 'active' : ''}">
          <div class="pod-header">
            <div class="pod-name">\${name}</div>
            <div class="pod-status running"><div class="pulse"></div> Running</div>
          </div>
          <div class="pod-stat-row">
            <span class="stat-label">Pod IP</span>
            <span class="stat-val">\${d.pod.ip}</span>
          </div>
          <div class="pod-stat-row">
            <span class="stat-label">Total Requests</span>
            <span class="stat-val" style="color:var(--accent)">\${requests}</span>
          </div>
          <div class="pod-stat-row">
            <span class="stat-label">Uptime</span>
            <span class="stat-val">\${d.uptime}</span>
          </div>
          <div class="pod-stat-row">
            <span class="stat-label">Node.js</span>
            <span class="stat-val">\${d.app.nodeVersion}</span>
          </div>
          <div class="pod-stat-row">
            <span class="stat-label">CPU Cores</span>
            <span class="stat-val">\${d.pod.cpuCores}</span>
          </div>
          <div class="bar-wrap">
            <div class="bar-label"><span>Request Load</span><span>\${reqPct}%</span></div>
            <div class="bar-bg"><div class="bar-fill blue" style="width:\${reqPct}%"></div></div>
          </div>
          <div class="bar-wrap" style="margin-top:8px">
            <div class="bar-label"><span>Memory (\${memUsed}MB / \${d.pod.memoryMB}MB)</span><span>\${memPct}%</span></div>
            <div class="bar-bg"><div class="bar-fill green" style="width:\${memPct}%"></div></div>
          </div>
        </div>\`;
    }).join('');
  }

  let lastPod = '';
  async function fetchAndTrack() {
    const res  = await fetch(SERVICE_URL + '/stats').catch(() => null);
    if (!res) return;
    const data = await res.json();
    lastPod = data.pod.name;
    await fetchStats();
  }

  // ─── Render request log ─────────────────────────────────────────────────────
  function renderLog() {
    const list = document.getElementById('logList');
    if (!log.length) return;
    list.innerHTML = log.map(e => \`
      <div class="log-item">
        <span class="log-time">\${e.time}</span>
        <span class="log-pod">\${e.pod}</span>
        <span class="log-msg">\${e.msg}</span>
        <span class="log-count">req #\${e.total}</span>
      </div>\`).join('');
    document.getElementById('logCount').textContent = log.length + ' entries';
  }

  // ─── Simulate crash (auto-heal demo) ───────────────────────────────────────
  async function simulateCrash() {
    if (!confirm('This will call /crash on the current pod, killing it.\\nKubernetes will auto-restart it. Continue?')) return;
    try {
      await fetch(SERVICE_URL + '/crash');
    } catch (e) { /* expected — pod died */ }
    log.unshift({ time: new Date().toLocaleTimeString(), pod: lastPod || '?', total: 0, msg: '💥 CRASH triggered — K8s restarting…' });
    renderLog();
  }

  function clearLog() { log.length = 0; renderLog(); }

  function changeInterval() {
    const v = parseInt(document.getElementById('intervalSelect').value);
    if (timer) clearInterval(timer);
    if (v > 0) timer = setInterval(fetchAndTrack, v);
  }

  // ─── Boot ──────────────────────────────────────────────────────────────────
  fetchAndTrack();
  timer = setInterval(fetchAndTrack, 5000);
</script>
</body>
</html>`);
});

// ─── Start server ─────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`
┌─────────────────────────────────────────────────┐
│         ⎈  Kubernetes Node.js App Ready          │
├─────────────────────────────────────────────────┤
│  Pod Name : ${POD_NAME.padEnd(34)}│
│  Pod IP   : ${POD_IP.padEnd(34)}│
│  Port     : ${String(PORT).padEnd(34)}│
│  Env      : ${APP_ENV.padEnd(34)}│
├─────────────────────────────────────────────────┤
│  GET /            → Hello + pod identity         │
│  GET /stats       → Full pod statistics (JSON)   │
│  GET /dashboard   → Live web dashboard           │
│  GET /health      → Liveness probe               │
│  GET /ready       → Readiness probe              │
│  GET /crash       → Simulate crash (demo)        │
└─────────────────────────────────────────────────┘
  `);
});

module.exports = app;
