/**
 * @fileoverview Renderizador HTML seguro para el Panel de Auditoría Forense v2.0.
 *
 * Todos los datos dinámicos pasan por `escapeHtml()` (en HTML/atributos) o
 * `safeJsonForScript()` (en bloques `<script>`), evitando cualquier vector XSS.
 */

const { escapeHtml, safeJsonForScript } = require('../utils/security');
const { LEGAL_TIERS, getLegalBadge } = require('../intel/jurisdiction');

function getTierColor(jur) {
    switch (jur?.legalTier) {
        case LEGAL_TIERS.EEE:
        case LEGAL_TIERS.DPF:
            return 'var(--green)';
        case LEGAL_TIERS.ADEQUACY:
            return 'var(--accent)';
        case LEGAL_TIERS.NO_ADEQUACY:
            return 'var(--amber)';
        case LEGAL_TIERS.HIGH_RISK:
            return 'var(--red)';
        default:
            return 'var(--text-3)';
    }
}

function buildHtmlDashboard(data) {
    const {
        stats,
        allBrokers,
        allBidders,
        allWebsites,
        topPurposes,
        vendorPurposes,
        topVendors,
        cmpDistribution,
        jurisdictionList
    } = data;

    const pLabels  = safeJsonForScript(topPurposes.map(p => p.purpose));
    const pData    = safeJsonForScript(topPurposes.map(p => p.count));
    const vpLabels = safeJsonForScript(vendorPurposes.slice(0, 11).map(p => p.purpose));
    const vpData   = safeJsonForScript(vendorPurposes.slice(0, 11).map(p => p.vendorCount));
    const tvLabels = safeJsonForScript(topVendors.map(v => v.vendor.length > 24 ? `${v.vendor.substring(0, 22)}...` : v.vendor));
    const tvData   = safeJsonForScript(topVendors.map(v => v.appearances));
    const tbLabels = safeJsonForScript(allBidders.slice(0, 10).map(b => b.bidder));
    const tbData   = safeJsonForScript(allBidders.slice(0, 10).map(b => b.totalBids));
    const cmLabels = safeJsonForScript(cmpDistribution.map(c => c.cmp.length > 20 ? `${c.cmp.substring(0, 18)}...` : c.cmp));
    const cmData   = safeJsonForScript(cmpDistribution.map(c => c.siteCount));

    const maxBrokerCount = allBrokers.length > 0 ? Math.max(...allBrokers.map(b => b.count), 1) : 1;
    const maxBidderBids  = allBidders.length > 0 ? Math.max(...allBidders.map(b => b.totalBids), 1) : 1;
    const maxJurCount    = jurisdictionList.length > 0 ? Math.max(...jurisdictionList.map(j => j.count), 1) : 1;
    const globalMaxCpm   = allBidders.length > 0 ? Math.max(...allBidders.map(x => parseFloat(x.maxCpm) || 0), 0.001) : 1;

    const nonEUFloat = parseFloat(stats.nonEUPercentage) || 0;
    const riskColor = stats.legalRiskIndex > 60 ? 'var(--red)' : stats.legalRiskIndex > 30 ? 'var(--amber)' : 'var(--green)';
    const nonEUColor = nonEUFloat > 60 ? 'var(--red)' : nonEUFloat > 30 ? 'var(--amber)' : 'var(--green)';
    const hasConsentViolations = stats.preConsentViolatingSites > 0 || stats.rejectViolatingSites > 0;

    const ts = new Date().toLocaleString('es-ES', {
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit'
    });

    return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Cookie-Mapper v2.0 — Panel de Auditoría Forense</title>
<meta name="description" content="Panel de auditoría forense de consentimientos TCF v2.2, subastas RTB normalizadas a EUR y transferencias internacionales (RGPD Art. 44-49).">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&display=swap" rel="stylesheet">
<script src="https://cdn.jsdelivr.net/npm/chart.js"></script>
<style>
:root {
    --bg:          #0e1117;
    --bg-card:     #161b26;
    --bg-hover:    #1c2333;
    --bg-input:    #0e1117;
    --border:      #252d3a;
    --border-light:#1e2636;
    --accent:      #3b82f6;
    --accent-dim:  rgba(59, 130, 246, 0.15);
    --green:       #22c55e;
    --green-dim:   rgba(34, 197, 94, 0.12);
    --amber:       #eab308;
    --amber-dim:   rgba(234, 179, 8, 0.12);
    --red:         #ef4444;
    --red-dim:     rgba(239, 68, 68, 0.12);
    --muted-dim:   rgba(148, 163, 184, 0.12);
    --text:        #e2e8f0;
    --text-2:      #94a3b8;
    --text-3:      #64748b;
    --sidebar-w:   240px;
    --radius:      8px;
}

*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
html { scroll-behavior: smooth; }
body {
    font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    background: var(--bg);
    color: var(--text);
    line-height: 1.55;
    font-size: 14px;
    -webkit-font-smoothing: antialiased;
}
.sidebar {
    position: fixed; left: 0; top: 0; width: var(--sidebar-w); height: 100vh;
    background: #0b0f18; border-right: 1px solid var(--border); z-index: 200;
    display: flex; flex-direction: column; transition: transform 0.25s ease;
}
.sidebar-head { padding: 20px 18px 16px; border-bottom: 1px solid var(--border); }
.sidebar-head h2 { font-size: 15px; font-weight: 800; color: var(--text); letter-spacing: -0.3px; }
.sidebar-head small { display: block; font-size: 10px; color: var(--text-3); text-transform: uppercase; letter-spacing: 1.5px; margin-top: 3px; }
.sidebar nav { flex: 1; padding: 8px 0; overflow-y: auto; }
.nav-link {
    display: flex; align-items: center; gap: 10px; padding: 9px 18px;
    color: var(--text-2); text-decoration: none; font-size: 13px; font-weight: 500;
    border-left: 2px solid transparent; transition: background 0.15s, color 0.15s, border-color 0.15s;
}
.nav-link:hover { background: rgba(59, 130, 246, 0.05); color: var(--text); }
.nav-link.active { color: var(--accent); background: rgba(59, 130, 246, 0.07); border-left-color: var(--accent); }
.nav-link svg { width: 16px; height: 16px; flex-shrink: 0; opacity: 0.65; }
.nav-link.active svg { opacity: 1; }
.sidebar-foot { padding: 14px 18px; border-top: 1px solid var(--border); font-size: 11px; color: var(--text-3); }
.hamburger {
    display: none; position: fixed; top: 12px; left: 12px; z-index: 300;
    width: 40px; height: 40px; background: var(--bg-card); border: 1px solid var(--border);
    border-radius: var(--radius); cursor: pointer; align-items: center; justify-content: center; color: var(--text);
}
.hamburger svg { width: 20px; height: 20px; }
.overlay { display: none; position: fixed; inset: 0; background: rgba(0,0,0,0.5); z-index: 150; }
.overlay.open { display: block; }
.main { margin-left: var(--sidebar-w); padding: 24px 28px 40px; max-width: 1440px; }
.section { margin-bottom: 32px; transition: opacity 0.4s ease, transform 0.4s ease; }
.section.visible { opacity: 1; transform: none; }
.sec-title {
    font-size: 14px; font-weight: 700; color: var(--text); text-transform: uppercase;
    letter-spacing: 0.6px; margin-bottom: 14px; display: flex; align-items: center; gap: 8px;
}
.sec-count { font-size: 11px; font-weight: 600; color: var(--text-3); background: rgba(255,255,255,0.04); padding: 2px 8px; border-radius: 4px; }
.header-bar {
    display: flex; justify-content: space-between; align-items: flex-start; padding: 20px 24px;
    background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius);
    margin-bottom: 28px; gap: 16px; flex-wrap: wrap;
}
.header-left { flex: 1; min-width: 280px; }
.header-bar h1 { font-size: 20px; font-weight: 800; color: var(--text); letter-spacing: -0.5px; }
.header-bar .sub { font-size: 13px; color: var(--text-2); margin-top: 4px; max-width: 780px; line-height: 1.5; }
.coverage-note {
    margin-top: 10px; font-size: 12px; color: var(--text-2);
    background: rgba(59, 130, 246, 0.08); border-left: 3px solid var(--accent);
    padding: 8px 12px; border-radius: 4px;
}
.header-meta { text-align: right; flex-shrink: 0; }
.header-meta .ts { font-size: 12px; color: var(--text-3); font-variant-numeric: tabular-nums; }
.header-meta .live {
    display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 700;
    color: var(--green); text-transform: uppercase; letter-spacing: 0.8px; margin-top: 4px;
}
.dot-live { width: 6px; height: 6px; background: var(--green); border-radius: 50%; animation: blink 2.5s ease-in-out infinite; }
@keyframes blink { 0%, 100% { opacity: 1; } 50% { opacity: 0.3; } }
.kpi-row { display: grid; grid-template-columns: repeat(6, 1fr); gap: 12px; }
.kpi {
    background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius);
    padding: 16px 18px; cursor: pointer; transition: border-color 0.2s, background 0.2s; position: relative;
}
.kpi:hover { border-color: var(--accent); background: var(--bg-hover); }
.kpi-label { font-size: 11px; font-weight: 600; color: var(--text-3); text-transform: uppercase; letter-spacing: 0.7px; margin-bottom: 8px; }
.kpi-val { font-size: 26px; font-weight: 800; letter-spacing: -0.5px; font-variant-numeric: tabular-nums; line-height: 1.1; }
.kpi-sub { font-size: 11px; color: var(--text-3); margin-top: 5px; }
.kpi-hint {
    position: absolute; top: 10px; right: 12px; width: 16px; height: 16px; border-radius: 50%;
    border: 1px solid var(--border); display: flex; align-items: center; justify-content: center;
    font-size: 10px; color: var(--text-3); font-weight: 700;
}
.info-overlay {
    display: none; position: fixed; inset: 0; background: rgba(0, 0, 0, 0.55);
    z-index: 500; align-items: center; justify-content: center;
}
.info-overlay.open { display: flex; }
.info-box {
    background: #1a1f2e; border: 1px solid var(--border); border-radius: 10px;
    max-width: 540px; width: 92%; padding: 28px 28px 24px; position: relative;
    box-shadow: 0 20px 60px rgba(0,0,0,0.5);
}
.info-box .close-btn {
    position: absolute; top: 12px; right: 14px; background: none; border: none; color: var(--text-3);
    font-size: 18px; cursor: pointer; width: 28px; height: 28px; display: flex; align-items: center; justify-content: center; border-radius: 4px;
}
.info-box .close-btn:hover { background: rgba(255,255,255,0.06); color: var(--text); }
.info-box h3 { font-size: 15px; font-weight: 700; color: var(--text); margin-bottom: 12px; padding-right: 30px; }
.info-box p { font-size: 13px; color: var(--text-2); line-height: 1.65; margin-bottom: 10px; }
.info-box .info-tag {
    display: inline-block; font-size: 10px; font-weight: 700; color: var(--text-3);
    text-transform: uppercase; letter-spacing: 1px; background: rgba(255,255,255,0.04);
    padding: 3px 8px; border-radius: 4px; margin-top: 6px;
}
.panel { background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius); padding: 18px; }
.panel-title {
    font-size: 12px; font-weight: 700; color: var(--text-3); text-transform: uppercase;
    letter-spacing: 0.7px; margin-bottom: 12px; cursor: pointer; display: flex; align-items: center; gap: 6px;
}
.panel-title .i-btn {
    width: 14px; height: 14px; border-radius: 50%; border: 1px solid var(--border);
    display: inline-flex; align-items: center; justify-content: center; font-size: 9px; color: var(--text-3); font-weight: 800; flex-shrink: 0;
}
.g2 { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.g3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 14px; }
.ctrl { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 12px; }
.ctrl input {
    flex: 1; min-width: 180px; padding: 8px 12px; background: var(--bg-input);
    border: 1px solid var(--border); border-radius: var(--radius); color: var(--text);
    font-size: 13px; font-family: inherit; outline: none; transition: border-color 0.2s;
}
.ctrl input:focus { border-color: var(--accent); }
.ctrl input::placeholder { color: var(--text-3); }
.fbtn {
    background: rgba(255,255,255,0.02); border: 1px solid var(--border); color: var(--text-3);
    padding: 7px 12px; border-radius: var(--radius); font-size: 12px; font-weight: 600;
    font-family: inherit; cursor: pointer; transition: all 0.15s; white-space: nowrap;
}
.fbtn:hover, .fbtn.on { background: var(--accent-dim); color: var(--accent); border-color: rgba(59, 130, 246, 0.3); }
.tbl-wrap { max-height: 520px; overflow: auto; border: 1px solid var(--border-light); border-radius: var(--radius); }
.tbl { width: 100%; border-collapse: collapse; font-size: 13px; white-space: nowrap; }
.tbl th {
    position: sticky; top: 0; background: #111827; text-align: left; padding: 9px 12px;
    color: var(--text-3); font-size: 11px; text-transform: uppercase; letter-spacing: 0.6px;
    font-weight: 700; border-bottom: 1px solid var(--border); z-index: 5; cursor: pointer; user-select: none;
}
.tbl th:hover { color: var(--accent); }
.tbl th .arr { margin-left: 3px; font-size: 10px; opacity: 0.35; }
.tbl th.sorted .arr { opacity: 1; color: var(--accent); }
.tbl td { padding: 8px 12px; border-bottom: 1px solid var(--border-light); vertical-align: middle; }
.tbl tbody tr:hover td { background: var(--bg-hover); }
.bar-i { display: flex; align-items: center; gap: 6px; }
.bar-i-track { flex: 1; height: 4px; background: rgba(255,255,255,0.04); border-radius: 2px; overflow: hidden; min-width: 50px; }
.bar-i-fill { height: 100%; border-radius: 2px; }
.bar-i-val { font-size: 12px; font-weight: 700; min-width: 45px; text-align: right; font-variant-numeric: tabular-nums; }
.risk-b { width: 100%; height: 5px; background: rgba(255,255,255,0.04); border-radius: 2px; overflow: hidden; margin-top: 3px; }
.risk-b-fill { height: 100%; border-radius: 2px; }
.b { display: inline-block; font-size: 11px; font-weight: 600; padding: 2px 7px; border-radius: 4px; }
.b-r  { background: var(--red-dim); color: var(--red); }
.b-g  { background: var(--green-dim); color: var(--green); }
.b-a  { background: var(--accent-dim); color: var(--accent); }
.b-y  { background: var(--amber-dim); color: var(--amber); }
.b-u  { background: var(--muted-dim); color: var(--text-2); }
.c-a  { color: var(--accent); }
.c-y  { color: var(--amber); }
.c-r  { color: var(--red); }
.c-g  { color: var(--green); }
.jr { display: flex; align-items: center; gap: 8px; padding: 7px 0; border-bottom: 1px solid var(--border-light); }
.jr:last-child { border-bottom: none; }
.jr-f { font-size: 15px; flex-shrink: 0; width: 24px; text-align: center; }
.jr-i { flex: 1; min-width: 0; }
.jr-n { font-size: 12px; font-weight: 600; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.jr-bar { height: 4px; background: rgba(255,255,255,0.04); border-radius: 2px; margin-top: 4px; overflow: hidden; }
.jr-fill { height: 100%; border-radius: 2px; }
.jr-c { font-size: 12px; font-weight: 700; color: var(--text-2); flex-shrink: 0; min-width: 50px; text-align: right; font-variant-numeric: tabular-nums; }
.jr-b { font-size: 10px; font-weight: 700; padding: 2px 6px; border-radius: 3px; flex-shrink: 0; }
.gauge-area { display: flex; flex-direction: column; align-items: center; padding: 12px 0; }
.gauge-big { font-size: 42px; font-weight: 800; letter-spacing: -1px; line-height: 1; font-variant-numeric: tabular-nums; }
.gauge-lbl { font-size: 12px; color: var(--text-2); margin-top: 8px; text-align: center; }
.gauge-desc { font-size: 12px; color: var(--text-3); text-align: center; margin-top: 8px; max-width: 280px; line-height: 1.5; }
.tier-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 14px; }
.tier-pill { background: rgba(255,255,255,0.03); border: 1px solid var(--border-light); border-radius: 6px; padding: 8px 10px; font-size: 11px; }
.tier-pill strong { display: block; font-size: 15px; margin-top: 2px; font-variant-numeric: tabular-nums; }
.footer { text-align: center; color: var(--text-3); font-size: 11px; margin-top: 40px; padding: 16px 0 8px; border-top: 1px solid var(--border-light); line-height: 1.6; }
@media (max-width: 1300px) { .kpi-row { grid-template-columns: repeat(3, 1fr); } }
@media (max-width: 1024px) {
    .g3, .g2 { grid-template-columns: 1fr; }
    .sidebar { width: 200px; }
    .main { margin-left: 200px; padding: 20px; }
}
@media (max-width: 768px) {
    .sidebar { transform: translateX(-100%); width: 260px; }
    .sidebar.open { transform: translateX(0); }
    .hamburger { display: flex; }
    .main { margin-left: 0; padding: 16px; padding-top: 60px; }
    .kpi-row { grid-template-columns: repeat(2, 1fr); }
    .tier-grid { grid-template-columns: repeat(2, 1fr); }
    .header-bar { flex-direction: column; }
    .header-meta { text-align: left; }
}
@media (max-width: 480px) {
    .kpi-row, .tier-grid { grid-template-columns: 1fr; }
    .main { padding: 12px; padding-top: 56px; }
}
@media print {
    .sidebar, .hamburger, .overlay, .kpi-hint, .i-btn, .print-btn, .exp-btn { display: none !important; }
    .main { margin-left: 0; padding: 10px; }
    .section { opacity: 1 !important; transform: none !important; }
}
</style>
</head>
<body>

<button class="hamburger" id="menuBtn" aria-label="Menú" onclick="toggleSidebar()">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
</button>
<div class="overlay" id="overlay" onclick="toggleSidebar()"></div>

<div class="info-overlay" id="infoOverlay" onclick="closeInfo(event)">
    <div class="info-box" onclick="event.stopPropagation()">
        <button class="close-btn" onclick="closeInfo()" aria-label="Cerrar">&times;</button>
        <h3 id="infoTitle"></h3>
        <p id="infoBody"></p>
        <span class="info-tag" id="infoTag"></span>
    </div>
</div>

<aside class="sidebar" id="sidebar">
    <div class="sidebar-head">
        <h2>Cookie-Mapper</h2>
        <small>Auditoría Forense v2.0</small>
    </div>
    <nav>
        <a class="nav-link active" href="#s-kpis" data-s="s-kpis">Resumen General</a>
        <a class="nav-link" href="#s-risk" data-s="s-risk">Riesgos RGPD</a>
        <a class="nav-link" href="#s-brokers" data-s="s-brokers">Cookie Syncing</a>
        <a class="nav-link" href="#s-tcf" data-s="s-tcf">TCF v2.2</a>
        <a class="nav-link" href="#s-domains" data-s="s-domains">Dominios</a>
        <a class="nav-link" href="#s-rtb" data-s="s-rtb">Ecosistema RTB</a>
        <a class="nav-link" href="#s-vendors" data-s="s-vendors">Vendors y CMPs</a>
    </nav>
    <div class="sidebar-foot">
        v2.0 &middot; ${stats.totalWebsites} dominios
    </div>
</aside>

<main class="main">
    <div class="header-bar">
        <div class="header-left">
            <h1>Cookie-Mapper v2.0 &mdash; Panel de Auditoría Forense</h1>
            <p class="sub">Resultados de la auditoría automatizada de ${stats.totalWebsites} sitios web. Se analizan consentimientos IAB TCF v2.2, subastas RTB (Prebid.js normalizadas a EUR) y sincronizaciones de identificadores (cookie syncing) filtradas frente a infraestructura CDN no-AdTech.</p>
            <div class="coverage-note">
                Cobertura de clasificación jurisdiccional verificada: <strong>${stats.verifiedCoveragePct}%</strong> (${stats.totalVerifiedSyncs.toLocaleString('es-ES')} eventos verificados, ${stats.totalUnknownSyncs.toLocaleString('es-ES')} sin verificar). Los dominios desconocidos <strong>no</strong> se imputan a EE.UU. ni a la UE por su TLD.
            </div>
        </div>
        <div class="header-meta">
            <div class="ts">${escapeHtml(ts)}</div>
            <div class="live"><span class="dot-live"></span> Generado</div>
            <div style="margin-top:8px;">
                <button class="fbtn print-btn" onclick="window.print()" aria-label="Imprimir o guardar como PDF">Imprimir / PDF</button>
            </div>
        </div>
    </div>

    <section class="section" id="s-kpis">
        <div class="sec-title">Resumen General</div>
        <div class="kpi-row">
            <div class="kpi" onclick="showInfo('Dominios Auditados','Sitios web persistidos en el grafo Neo4j tras la auditoría con Playwright. Se capturan evidencias HAR selladas con SHA-256 y cadenas TCF v2.2.','Fuente: Neo4j / targets.txt')">
                <span class="kpi-hint">i</span>
                <div class="kpi-label">Dominios Auditados</div>
                <div class="kpi-val c-a ctr" data-target="${stats.totalWebsites}">0</div>
                <div class="kpi-sub">Cobertura de la auditoría</div>
            </div>
            <div class="kpi" onclick="showInfo('Vendors Autorizados','Proveedores registrados en la IAB Global Vendor List v3 autorizados en al menos un sitio web auditado.','Fuente: IAB GVL v3 · TCF v2.2')">
                <span class="kpi-hint">i</span>
                <div class="kpi-label">Vendors Autorizados</div>
                <div class="kpi-val ctr" data-target="${stats.totalVendors}">0</div>
                <div class="kpi-sub">Proveedores IAB TCF</div>
            </div>
            <div class="kpi" onclick="showInfo('Cookie Syncing','Eventos de sincronización de identificadores entre terceros filtrados con lista de infraestructura no-AdTech y señales explícitas (30x / parámetros UID).','Método: tldts eTLD+1 + filtro AdTech')">
                <span class="kpi-hint">i</span>
                <div class="kpi-label">Eventos de Sync</div>
                <div class="kpi-val c-r ctr" data-target="${stats.totalSyncs}">0</div>
                <div class="kpi-sub">${stats.totalUnknownSyncs.toLocaleString('es-ES')} sin jurisdicción verificada</div>
            </div>
            <div class="kpi" onclick="showInfo('CPM Promedio (EUR)','Coste Por Mil impresiones medio normalizado a EUR usando tipos de cambio FX de referencia (conservando importe y divisa originales en la evidencia JSON).','Unidad: EUR / 1.000 impresiones')">
                <span class="kpi-hint">i</span>
                <div class="kpi-label">CPM Promedio</div>
                <div class="kpi-val c-y">${escapeHtml(stats.avgCpm)}<span style="font-size:13px;opacity:0.5;margin-left:3px;">&euro;</span></div>
                <div class="kpi-sub">~${escapeHtml(stats.impressionCost)} &euro;/imp &middot; EUR norm.</div>
            </div>
            <div class="kpi" onclick="showInfo('Fuera del EEE (Verificado)','Porcentaje de transferencias con jurisdicción verificada cuyo destino se encuentra fuera del EEE (incluye Adecuación Art. 45, DPF, Sin DPF y Alto Riesgo).','Cálculo: no_EEE_verificado / total_verificado × 100')">
                <span class="kpi-hint">i</span>
                <div class="kpi-label">Fuera del EEE (Verif.)</div>
                <div class="kpi-val c-r">${escapeHtml(stats.nonEUPercentage)}<span style="font-size:13px;opacity:0.5;margin-left:2px;">%</span></div>
                <div class="kpi-sub">${stats.totalNonEUSyncs.toLocaleString('es-ES')} eventos verificados</div>
            </div>
            <div class="kpi" onclick="showInfo('Bidders Únicos','Compradores o plataformas de intercambio detectados en subastas Prebid.js o como nodos de sincronización en el grafo.','Fuente: Neo4j (:Bidder)')">
                <span class="kpi-hint">i</span>
                <div class="kpi-label">Bidders / Nodos</div>
                <div class="kpi-val c-g ctr" data-target="${stats.totalBidders}">0</div>
                <div class="kpi-sub">Actores AdTech mapeados</div>
            </div>
        </div>
        ${hasConsentViolations ? `
        <div class="g2" style="margin-top:12px;">
            <div class="panel">
                <div class="kpi-label">Rastreo Pre-Consentimiento</div>
                <div class="kpi-val c-r">${stats.preConsentViolatingSites}</div>
                <div class="kpi-sub">Dominios que contactaron AdTech antes de cualquier interacción con la CMP.</div>
            </div>
            <div class="panel">
                <div class="kpi-label">Incumplimiento Post-Rechazo</div>
                <div class="kpi-val c-r">${stats.rejectViolatingSites}</div>
                <div class="kpi-sub">Dominios con actividad AdTech/RTB/sync tras pulsar &ldquo;Rechazar&rdquo;.</div>
            </div>
        </div>` : ''}
    </section>

    <section class="section" id="s-risk">
        <div class="sec-title">Centro de Riesgos RGPD <span class="sec-count">Art. 44-49</span></div>
        <div class="g3">
            <div class="panel" onclick="showInfo('Transferencias Fuera del EEE','Proporción sobre el subconjunto con jurisdicción verificada. Las entidades no verificadas se muestran aparte para evitar falsas atribuciones geográficas.','Art. 44-49 RGPD')" style="cursor:pointer;">
                <div class="gauge-area">
                    <canvas id="gauge" width="200" height="120"></canvas>
                    <div class="gauge-big" style="color:${nonEUColor};">${escapeHtml(stats.nonEUPercentage)}%</div>
                    <div class="gauge-lbl">Fuera del EEE (sobre verificadas)</div>
                </div>
            </div>
            <div class="panel" onclick="showInfo('Índice de Riesgo Legal','Puntuación 0-100 ponderando principalmente las transferencias verificadas sin adecuación ni DPF o de alto riesgo (70%), la proporción fuera del EEE (15%) y el volumen logarítmico (15%).','Escala: 0-39 Bajo · 40-69 Medio/Alto · 70-100 Crítico')" style="cursor:pointer;">
                <div class="gauge-area">
                    <div class="gauge-big" style="font-size:56px;color:${riskColor};">${stats.legalRiskIndex}</div>
                    <div class="gauge-lbl" style="font-weight:700;">Índice de Riesgo Legal</div>
                    <div class="gauge-desc">
                        ${stats.totalVerifiedSyncs === 0 ? 'Sin transferencias verificadas suficientes para puntuar.' :
                          stats.legalRiskIndex > 70 ? 'Riesgo Crítico — Alto volumen hacia jurisdicciones sin DPF/adecuación o de alto riesgo.' :
                          stats.legalRiskIndex > 40 ? 'Riesgo Alto — Se requieren SCCs/TIA y revisión jurídica.' :
                          'Riesgo Moderado/Bajo — Mayoría intra-EEE, con adecuación Art. 45 o DPF.'}
                    </div>
                </div>
                <div class="tier-grid">
                    <div class="tier-pill">EEE<strong class="c-g">${(stats.tierCounts.EEE || 0).toLocaleString('es-ES')}</strong></div>
                    <div class="tier-pill">Adecuación<strong class="c-a">${(stats.tierCounts.ADEQUACY || 0).toLocaleString('es-ES')}</strong></div>
                    <div class="tier-pill">DPF<strong class="c-g">${(stats.tierCounts.DPF || 0).toLocaleString('es-ES')}</strong></div>
                    <div class="tier-pill">Sin DPF<strong class="c-y">${(stats.tierCounts.NO_ADEQUACY || 0).toLocaleString('es-ES')}</strong></div>
                    <div class="tier-pill">Alto Riesgo<strong class="c-r">${(stats.tierCounts.HIGH_RISK || 0).toLocaleString('es-ES')}</strong></div>
                    <div class="tier-pill">No verif.<strong style="color:var(--text-2);">${(stats.tierCounts.UNKNOWN || 0).toLocaleString('es-ES')}</strong></div>
                </div>
            </div>
            <div class="panel" style="overflow-y:auto;max-height:360px;">
                <div class="panel-title">Destinos Geográficos <span class="i-btn" onclick="showInfo('Destinos Geográficos','Desglose por país según el registro verificado. Los dominios desconocidos se agrupan como No verificada.','Fuente: src/intel/jurisdiction.js')">i</span></div>
                ${jurisdictionList.length === 0 ? '<p style="color:var(--text-3);font-size:12px;">Sin datos de transferencias.</p>' :
                    jurisdictionList.map(j => {
                        const pct = Math.round((j.count / maxJurCount) * 100);
                        const col = getTierColor(j);
                        return `<div class="jr">
                            <span class="jr-f">${escapeHtml(j.flag)}</span>
                            <div class="jr-i">
                                <div class="jr-n">${escapeHtml(j.country)}</div>
                                <div class="jr-bar"><div class="jr-fill" style="width:${pct}%;background:${col};"></div></div>
                            </div>
                            ${getLegalBadge(j)}
                            <span class="jr-c">${j.count.toLocaleString('es-ES')}</span>
                        </div>`;
                    }).join('')}
            </div>
        </div>
    </section>

    <section class="section" id="s-brokers">
        <div class="sec-title">Sincronizaciones entre Terceros (Cookie Syncing) <span class="sec-count">${allBrokers.length} aristas</span></div>
        <div class="ctrl">
            <input type="text" id="brkSearch" oninput="applyFilter('tBrk',this.value)" placeholder="Buscar origen, destino o país...">
            <button class="fbtn on" onclick="setFlt('tBrk','all',this)">Todos</button>
            <button class="fbtn" onclick="setFlt('tBrk','HIGH_RISK',this)">Alto Riesgo</button>
            <button class="fbtn" onclick="setFlt('tBrk','NO_ADEQUACY',this)">Sin DPF</button>
            <button class="fbtn" onclick="setFlt('tBrk','DPF',this)">DPF</button>
            <button class="fbtn" onclick="setFlt('tBrk','EEE',this)">EEE</button>
            <button class="fbtn" onclick="setFlt('tBrk','UNKNOWN',this)">No verif.</button>
            <button class="fbtn exp-btn" onclick="exportTableCsv('tBrk','cookie-syncing.csv')">Exportar CSV</button>
        </div>
        <div class="panel" style="padding:0;">
            <div class="tbl-wrap">
                <table class="tbl" id="tBrk">
                    <thead><tr>
                        <th onclick="srt('tBrk',0)">Origen <span class="arr">&#8597;</span></th>
                        <th onclick="srt('tBrk',1)">Destino <span class="arr">&#8597;</span></th>
                        <th onclick="srt('tBrk',2)">Jurisdicción <span class="arr">&#8597;</span></th>
                        <th onclick="srt('tBrk',3)">Estado Legal <span class="arr">&#8597;</span></th>
                        <th onclick="srt('tBrk',4)" style="min-width:170px;">Volumen <span class="arr">&#8597;</span></th>
                    </tr></thead>
                    <tbody>
                        ${allBrokers.map(b => {
                            const pct = Math.round((b.count / maxBrokerCount) * 100);
                            const col = getTierColor(b.jurisdiction);
                            const tier = b.jurisdiction.legalTier || LEGAL_TIERS.UNKNOWN;
                            return `<tr data-tier="${escapeHtml(tier)}" data-country="${escapeHtml(b.jurisdiction.country)}">
                                <td><strong class="c-a">${escapeHtml(b.seller)}</strong></td>
                                <td>${escapeHtml(b.buyer)}</td>
                                <td>${escapeHtml(b.jurisdiction.flag)} ${escapeHtml(b.jurisdiction.country)}</td>
                                <td>${getLegalBadge(b.jurisdiction)}</td>
                                <td data-sort-value="${b.count}"><div class="bar-i"><div class="bar-i-track"><div class="bar-i-fill" style="width:${pct}%;background:${col};"></div></div><span class="bar-i-val">${b.count.toLocaleString('es-ES')}</span></div></td>
                            </tr>`;
                        }).join('')}
                    </tbody>
                </table>
            </div>
        </div>
    </section>

    <section class="section" id="s-tcf">
        <div class="sec-title">Análisis de Propósitos TCF v2.2</div>
        <div class="g2">
            <div class="panel">
                <div class="panel-title">Propósitos Consentidos por Webs</div>
                <div style="height:280px;position:relative;"><canvas id="chPurp"></canvas></div>
            </div>
            <div class="panel">
                <div class="panel-title">Propósitos Declarados por Vendors</div>
                <div style="height:280px;position:relative;"><canvas id="chVP"></canvas></div>
            </div>
        </div>
    </section>

    <section class="section" id="s-domains">
        <div class="sec-title">Radiografía por Dominio <span class="sec-count">${allWebsites.length} sitios</span></div>
        <div class="ctrl">
            <input type="text" id="domSearch" oninput="applyFilter('tDom',this.value)" placeholder="Buscar dominio o CMP...">
            <button class="fbtn exp-btn" onclick="exportTableCsv('tDom','dominios-auditados.csv')">Exportar CSV</button>
        </div>
        <div class="panel" style="padding:0;">
            <div class="tbl-wrap" style="max-height:580px;">
                <table class="tbl" id="tDom">
                    <thead><tr>
                        <th onclick="srt('tDom',0)">Dominio <span class="arr">&#8597;</span></th>
                        <th onclick="srt('tDom',1)">CMP <span class="arr">&#8597;</span></th>
                        <th onclick="srt('tDom',2)">Vendors <span class="arr">&#8597;</span></th>
                        <th onclick="srt('tDom',3)">Bidders <span class="arr">&#8597;</span></th>
                        <th onclick="srt('tDom',4)" style="min-width:150px;">Riesgo <span class="arr">&#8597;</span></th>
                    </tr></thead>
                    <tbody>
                        ${allWebsites.map(w => {
                            const rc = w.riskScore > 70 ? 'var(--red)' : w.riskScore > 40 ? 'var(--amber)' : 'var(--green)';
                            return `<tr>
                                <td><strong class="c-a">${escapeHtml(w.domain)}</strong></td>
                                <td>${escapeHtml(w.cmp)}</td>
                                <td data-sort-value="${w.vendorCount}"><span class="b b-a">${w.vendorCount}</span></td>
                                <td data-sort-value="${w.bidCount}"><span class="b b-y">${w.bidCount}</span></td>
                                <td data-sort-value="${w.riskScore}">
                                    <div style="display:flex;align-items:center;gap:6px;">
                                        <span style="font-weight:800;font-size:13px;color:${rc};min-width:24px;">${w.riskScore}</span>
                                        <div class="risk-b" style="flex:1;"><div class="risk-b-fill" style="width:${w.riskScore}%;background:${rc};"></div></div>
                                    </div>
                                </td>
                            </tr>`;
                        }).join('')}
                    </tbody>
                </table>
            </div>
        </div>
    </section>

    <section class="section" id="s-rtb">
        <div class="sec-title">Ecosistema RTB (EUR normalizado) <span class="sec-count">${allBidders.length} bidders</span></div>
        <div class="g2" style="margin-bottom:14px;">
            <div class="panel">
                <div class="panel-title">Top 10 Pujadores</div>
                <div style="height:280px;position:relative;"><canvas id="chBid"></canvas></div>
            </div>
            <div class="panel">
                <div class="panel-title">CPM Máximo por Bidder (EUR)</div>
                <div style="display:flex;flex-direction:column;gap:4px;max-height:280px;overflow-y:auto;">
                    ${allBidders.slice(0, 15).map(b => {
                        const mx = parseFloat(b.maxCpm) || 0;
                        const pct = Math.round((mx / globalMaxCpm) * 100);
                        return `<div class="jr" style="border-color:var(--border-light);">
                            <div class="jr-i">
                                <div class="jr-n" style="font-size:12px;">${escapeHtml(b.bidder)}</div>
                                <div class="jr-bar"><div class="jr-fill" style="width:${pct}%;background:var(--amber);"></div></div>
                            </div>
                            <span class="jr-c c-y">${escapeHtml(b.maxCpm)} &euro;</span>
                        </div>`;
                    }).join('')}
                </div>
            </div>
        </div>
        <div class="ctrl">
            <input type="text" id="bidSearch" oninput="applyFilter('tBid',this.value)" placeholder="Buscar bidder o país...">
            <button class="fbtn on" onclick="setFlt('tBid','all',this)">Todos</button>
            <button class="fbtn" onclick="setFlt('tBid','DPF',this)">DPF</button>
            <button class="fbtn" onclick="setFlt('tBid','EEE',this)">EEE</button>
            <button class="fbtn" onclick="setFlt('tBid','NO_ADEQUACY',this)">Sin DPF</button>
            <button class="fbtn" onclick="setFlt('tBid','UNKNOWN',this)">No verif.</button>
            <button class="fbtn exp-btn" onclick="exportTableCsv('tBid','bidders-rtb.csv')">Exportar CSV</button>
        </div>
        <div class="panel" style="padding:0;">
            <div class="tbl-wrap">
                <table class="tbl" id="tBid">
                    <thead><tr>
                        <th onclick="srt('tBid',0)">Bidder <span class="arr">&#8597;</span></th>
                        <th onclick="srt('tBid',1)">Jurisdicción <span class="arr">&#8597;</span></th>
                        <th onclick="srt('tBid',2)">Pujas <span class="arr">&#8597;</span></th>
                        <th onclick="srt('tBid',3)">CPM Máx (EUR) <span class="arr">&#8597;</span></th>
                        <th onclick="srt('tBid',4)">CPM Avg (EUR) <span class="arr">&#8597;</span></th>
                        <th>Estado</th>
                    </tr></thead>
                    <tbody>
                        ${allBidders.map(b => {
                            const tier = b.jurisdiction.legalTier || LEGAL_TIERS.UNKNOWN;
                            return `<tr data-tier="${escapeHtml(tier)}" data-country="${escapeHtml(b.jurisdiction.country)}">
                                <td><strong class="c-y">${escapeHtml(b.bidder)}</strong></td>
                                <td>${escapeHtml(b.jurisdiction.flag)} ${escapeHtml(b.jurisdiction.country)}</td>
                                <td data-sort-value="${b.totalBids}"><div class="bar-i"><div class="bar-i-track"><div class="bar-i-fill" style="width:${Math.round((b.totalBids / maxBidderBids) * 100)}%;background:var(--amber);"></div></div><span class="bar-i-val">${b.totalBids}</span></div></td>
                                <td data-sort-value="${parseFloat(b.maxCpm) || 0}"><span class="b b-y">${escapeHtml(b.maxCpm)} &euro;</span></td>
                                <td data-sort-value="${parseFloat(b.avgCpm) || 0}">${escapeHtml(b.avgCpm)} &euro;</td>
                                <td>${getLegalBadge(b.jurisdiction)}</td>
                            </tr>`;
                        }).join('')}
                    </tbody>
                </table>
            </div>
        </div>
    </section>

    <section class="section" id="s-vendors">
        <div class="sec-title">Vendors y Plataformas CMP</div>
        <div class="g2">
            <div class="panel">
                <div class="panel-title">Top 15 Vendors por Presencia</div>
                <div style="height:340px;position:relative;"><canvas id="chVen"></canvas></div>
            </div>
            <div class="panel">
                <div class="panel-title">Distribución de CMPs</div>
                <div style="height:340px;position:relative;"><canvas id="chCmp"></canvas></div>
            </div>
        </div>
    </section>

    <footer class="footer">
        Cookie-Mapper v2.0 &mdash; Plataforma Forense de Auditoría AdTech &copy; ${new Date().getFullYear()}<br>
        Metodología: Playwright + IAB TCF v2.2 (@iabtechlabtcf/core) + Neo4j + NetworkSniffer (tldts eTLD+1 &amp; filtro anti-CDN).
    </footer>
</main>

<script>
if (typeof Chart !== 'undefined') {
Chart.defaults.color = '#64748b';
Chart.defaults.font.family = "'Inter', sans-serif";
Chart.defaults.font.size = 11;
Chart.defaults.plugins.legend.labels.boxWidth = 10;

var palette = ['#3b82f6','#6366f1','#ef4444','#eab308','#22c55e','#f97316','#a78bfa','#f472b6','#14b8a6','#fb7185','#818cf8'];

new Chart(document.getElementById('chPurp').getContext('2d'), {
    type: 'doughnut',
    data: { labels: ${pLabels}, datasets: [{ data: ${pData}, backgroundColor: palette, borderWidth: 0, hoverOffset: 5 }] },
    options: { responsive: true, maintainAspectRatio: false, cutout: '60%', plugins: { legend: { position: 'bottom', labels: { padding: 6, font: { size: 10 } } } } }
});

new Chart(document.getElementById('chVP').getContext('2d'), {
    type: 'bar',
    data: { labels: ${vpLabels}, datasets: [{ data: ${vpData}, backgroundColor: 'rgba(99,102,241,0.4)', borderColor: 'rgba(99,102,241,0.7)', borderWidth: 1, borderRadius: 3, barThickness: 13 }] },
    options: { responsive: true, maintainAspectRatio: false, indexAxis: 'y', plugins: { legend: { display: false } },
        scales: { x: { grid: { color: 'rgba(255,255,255,0.03)' } }, y: { grid: { display: false }, ticks: { font: { size: 9 }, callback: function(v) { var l = this.getLabelForValue(v); return l.length > 30 ? l.substring(0, 28) + '...' : l; } } } }
    }
});

new Chart(document.getElementById('chBid').getContext('2d'), {
    type: 'bar',
    data: { labels: ${tbLabels}, datasets: [{ data: ${tbData}, backgroundColor: 'rgba(234,179,8,0.35)', borderColor: 'rgba(234,179,8,0.7)', borderWidth: 1, borderRadius: 3, barThickness: 16 }] },
    options: { responsive: true, maintainAspectRatio: false, indexAxis: 'y', plugins: { legend: { display: false } },
        scales: { x: { grid: { color: 'rgba(255,255,255,0.03)' } }, y: { grid: { display: false }, ticks: { font: { size: 10 } } } }
    }
});

new Chart(document.getElementById('chVen').getContext('2d'), {
    type: 'bar',
    data: { labels: ${tvLabels}, datasets: [{ data: ${tvData}, backgroundColor: 'rgba(59,130,246,0.35)', borderColor: 'rgba(59,130,246,0.7)', borderWidth: 1, borderRadius: 3, barThickness: 13 }] },
    options: { responsive: true, maintainAspectRatio: false, indexAxis: 'y', plugins: { legend: { display: false } },
        scales: { x: { grid: { color: 'rgba(255,255,255,0.03)' } }, y: { grid: { display: false }, ticks: { font: { size: 9 } } } }
    }
});

new Chart(document.getElementById('chCmp').getContext('2d'), {
    type: 'doughnut',
    data: { labels: ${cmLabels}, datasets: [{ data: ${cmData}, backgroundColor: palette.slice().reverse(), borderWidth: 0, hoverOffset: 5 }] },
    options: { responsive: true, maintainAspectRatio: false, cutout: '55%', plugins: { legend: { position: 'bottom', labels: { padding: 6, font: { size: 10 } } } } }
});
}

(function() {
    var c = document.getElementById('gauge');
    var ctx = c.getContext('2d');
    var dpr = window.devicePixelRatio || 1;
    var w = c.width, h = c.height;
    c.width = w * dpr; c.height = h * dpr;
    c.style.width = w + 'px'; c.style.height = h + 'px';
    ctx.scale(dpr, dpr);

    var cx = w / 2, cy = h - 8, r = Math.min(cx, cy) - 12;
    var sa = Math.PI, ea = 2 * Math.PI;
    var pct = ${nonEUFloat} / 100;

    ctx.beginPath(); ctx.arc(cx, cy, r, sa, ea);
    ctx.lineWidth = 14; ctx.strokeStyle = 'rgba(255,255,255,0.04)'; ctx.lineCap = 'round'; ctx.stroke();

    var g = ctx.createLinearGradient(0, cy, w, cy);
    g.addColorStop(0, '#22c55e'); g.addColorStop(0.4, '#eab308'); g.addColorStop(0.7, '#f97316'); g.addColorStop(1, '#ef4444');
    ctx.beginPath(); ctx.arc(cx, cy, r, sa, sa + (ea - sa) * pct);
    ctx.lineWidth = 14; ctx.strokeStyle = g; ctx.lineCap = 'round'; ctx.stroke();

    var na = sa + (ea - sa) * pct;
    ctx.beginPath(); ctx.arc(cx + r * Math.cos(na), cy + r * Math.sin(na), 4, 0, 2 * Math.PI);
    ctx.fillStyle = '#fff'; ctx.fill();
})();

var sections = document.querySelectorAll('.section');
var navLinks = document.querySelectorAll('.nav-link');
var obs = new IntersectionObserver(function(entries) {
    entries.forEach(function(e) {
        if (e.isIntersecting) {
            e.target.classList.add('visible');
            var id = e.target.id;
            navLinks.forEach(function(l) { l.classList.toggle('active', l.getAttribute('data-s') === id); });
        }
    });
}, { threshold: 0.12, rootMargin: '-40px 0px -35% 0px' });
sections.forEach(function(s) { obs.observe(s); });

var cObs = new IntersectionObserver(function(entries) {
    entries.forEach(function(e) {
        if (!e.isIntersecting) return;
        var el = e.target;
        var target = parseInt(el.getAttribute('data-target'), 10);
        if (isNaN(target)) return;
        var dur = 800, start = performance.now();
        function step(now) {
            var p = Math.min((now - start) / dur, 1);
            var v = 1 - Math.pow(1 - p, 3);
            el.textContent = Math.round(v * target).toLocaleString('es-ES');
            if (p < 1) requestAnimationFrame(step);
        }
        requestAnimationFrame(step);
        cObs.unobserve(el);
    });
}, { threshold: 0.5 });
document.querySelectorAll('.ctr').forEach(function(el) { if (el.getAttribute('data-target')) cObs.observe(el); });

function showInfo(title, body, tag) {
    document.getElementById('infoTitle').textContent = title;
    document.getElementById('infoBody').textContent = body;
    document.getElementById('infoTag').textContent = tag || '';
    document.getElementById('infoOverlay').classList.add('open');
}
function closeInfo(ev) {
    if (ev && ev.target !== ev.currentTarget) return;
    document.getElementById('infoOverlay').classList.remove('open');
}
document.addEventListener('keydown', function(e) { if (e.key === 'Escape') closeInfo(); });

function toggleSidebar() {
    document.getElementById('sidebar').classList.toggle('open');
    document.getElementById('overlay').classList.toggle('open');
}
navLinks.forEach(function(l) {
    l.addEventListener('click', function() {
        if (window.innerWidth <= 768) {
            document.getElementById('sidebar').classList.remove('open');
            document.getElementById('overlay').classList.remove('open');
        }
    });
});

var sortSt = {};
function srt(tid, ci) {
    var tbl = document.getElementById(tid);
    var tb = tbl.querySelector('tbody');
    var rows = Array.from(tb.querySelectorAll('tr'));
    var ths = tbl.querySelectorAll('th');
    var k = tid + '_' + ci;
    var dir = sortSt[k] === 'asc' ? 'desc' : 'asc';
    sortSt[k] = dir;

    ths.forEach(function(th, i) {
        th.classList.toggle('sorted', i === ci);
        var a = th.querySelector('.arr');
        if (a) a.innerHTML = i === ci ? (dir === 'asc' ? '&#8593;' : '&#8595;') : '&#8597;';
    });

    rows.sort(function(a, b) {
        var av = a.cells[ci].getAttribute('data-sort-value') || a.cells[ci].textContent.trim();
        var bv = b.cells[ci].getAttribute('data-sort-value') || b.cells[ci].textContent.trim();
        var an = parseFloat(av.replace(/[^0-9.,-]/g, '').replace(',', '.'));
        var bn = parseFloat(bv.replace(/[^0-9.,-]/g, '').replace(',', '.'));
        if (!isNaN(an) && !isNaN(bn)) return dir === 'asc' ? an - bn : bn - an;
        return dir === 'asc' ? av.localeCompare(bv, 'es') : bv.localeCompare(av, 'es');
    });
    rows.forEach(function(r) { tb.appendChild(r); });
}

var fltSt = {};
function setFlt(tid, type, btn) {
    fltSt[tid] = type;
    var ctrl = btn.parentElement;
    ctrl.querySelectorAll('.fbtn').forEach(function(b) { b.classList.remove('on'); });
    btn.classList.add('on');
    var inp = ctrl.querySelector('input');
    applyFilter(tid, inp ? inp.value : '');
}
function applyFilter(tid, query) {
    var tbl = document.getElementById(tid);
    if (!tbl) return;
    var rows = tbl.querySelectorAll('tbody tr');
    var flt = fltSt[tid] || 'all';
    var q = (query || '').toLowerCase().trim();
    rows.forEach(function(r) {
        var txt = r.textContent.toLowerCase();
        var tier = r.getAttribute('data-tier') || '';
        var mq = !q || txt.indexOf(q) !== -1;
        var mf = flt === 'all' || tier === flt;
        r.style.display = (mq && mf) ? '' : 'none';
    });
}

function csvSafeCell(raw) {
    var str = String(raw === null || raw === undefined ? '' : raw).replace(/\\s+/g, ' ').trim();
    if (/^[=+\\-@\\t\\r]/.test(str)) {
        str = "'" + str;
    }
    if (/[",\\r\\n]/.test(str)) {
        return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
}

function exportTableCsv(tid, filename) {
    var tbl = document.getElementById(tid);
    if (!tbl) return;
    var lines = [];
    var headerCells = Array.from(tbl.querySelectorAll('thead th')).map(function(th) {
        return csvSafeCell(th.textContent.replace(/[↕↑↓]/g, '').trim());
    });
    lines.push(headerCells.join(','));

    Array.from(tbl.querySelectorAll('tbody tr')).forEach(function(tr) {
        if (tr.style.display === 'none') return;
        var cols = Array.from(tr.cells).map(function(td) {
            return csvSafeCell(td.textContent);
        });
        lines.push(cols.join(','));
    });

    var blob = new Blob(['\\uFEFF' + lines.join('\\r\\n') + '\\r\\n'], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename || (tid + '.csv');
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function() { URL.revokeObjectURL(url); }, 1000);
}
</script>
</body>
</html>`;
}

module.exports = {
    buildHtmlDashboard,
    getTierColor
};
