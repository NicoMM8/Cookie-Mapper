const test = require('node:test');
const assert = require('node:assert/strict');
const { computeDerivedMetrics } = require('../src/reports/queries');
const { buildHtmlDashboard } = require('../src/reports/template');
const { getJurisdiction } = require('../src/intel/jurisdiction');

test('computeDerivedMetrics maneja base de datos vacía sin lanzar errores', () => {
    const data = computeDerivedMetrics({});
    assert.equal(data.stats.totalWebsites, 0);
    assert.equal(data.stats.nonEUPercentage, '0.0');
    assert.equal(data.stats.verifiedCoveragePct, '0.0');
    assert.equal(data.stats.legalRiskIndex, 0);

    const html = buildHtmlDashboard(data);
    assert.ok(html.includes('Cookie-Mapper v2.0'));
});

test('computeDerivedMetrics separa transferencias desconocidas de verificadas', () => {
    const data = computeDerivedMetrics({
        totalWebsites: 2,
        totalSyncs: 100,
        transfers: [
            { target: 'criteo.com', count: 20 },
            { target: 'doubleclick.net', count: 20 },
            { target: 'temu.com', count: 10 },
            { target: 'mystery-tracker.com', count: 50 }
        ]
    });

    assert.equal(data.stats.totalVerifiedSyncs, 50);
    assert.equal(data.stats.totalUnknownSyncs, 50);
    assert.equal(data.stats.verifiedCoveragePct, '50.0');
    assert.equal(data.stats.totalEUSyncs, 20);
    assert.equal(data.stats.totalNonEUSyncs, 30);
    assert.equal(data.stats.nonEUPercentage, '60.0');
});

test('buildHtmlDashboard escapa cargas XSS en dominios, vendors, brokers y bidders', () => {
    const xss = '<script>alert("xss")</script>';
    const data = computeDerivedMetrics({
        totalWebsites: 1,
        websites: [{ domain: xss, cmp: xss, vendorCount: 1, bidCount: 1 }],
        brokers: [{ seller: xss, buyer: 'doubleclick.net', count: 5, jurisdiction: getJurisdiction('doubleclick.net') }],
        bidders: [{ bidder: xss, totalBids: 2, maxCpm: '1.500', avgCpm: '1.200', jurisdiction: getJurisdiction('criteo.com') }],
        topVendors: [{ vendor: xss, appearances: 1 }],
        topPurposes: [{ purpose: xss, count: 1 }],
        cmpDistribution: [{ cmp: xss, siteCount: 1 }]
    });

    const html = buildHtmlDashboard(data);
    assert.ok(!html.includes(xss), 'El HTML no debe contener <script> sin escapar');
    assert.ok(html.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'));
    assert.ok(html.includes('\\u003cscript\\u003e'));
});

test('buildHtmlDashboard genera <script> inline sintácticamente válido y secciones visibles', () => {
    const data = computeDerivedMetrics({
        totalWebsites: 1,
        websites: [{ domain: 'elpais.com', cmp: 'Didomi', vendorCount: 10, bidCount: 2 }],
        brokers: [{ seller: 'adsrvr.org', buyer: 'doubleclick.net', count: 3, jurisdiction: getJurisdiction('doubleclick.net') }],
        bidders: [{ bidder: 'rubicon', totalBids: 2, maxCpm: '1.500', avgCpm: '1.200', jurisdiction: getJurisdiction('rubicon') }],
        topVendors: [{ vendor: 'Google LLC', appearances: 1 }],
        topPurposes: [{ purpose: 'Almacenar información', count: 1 }],
        cmpDistribution: [{ cmp: 'Didomi', siteCount: 1 }]
    });

    const html = buildHtmlDashboard(data);
    const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
    assert.ok(scriptMatch, 'Debe incluir bloque <script> inline');
    assert.doesNotThrow(() => new Function(scriptMatch[1]), 'El JS inline debe ser sintácticamente válido');

    assert.ok(!/\.section\s*\{[^}]*opacity\s*:\s*0/.test(html), 'Las secciones no deben quedar ocultas con opacity: 0');
    assert.ok(html.includes("typeof Chart !== 'undefined'"), 'Debe proteger la inicialización de Chart.js');
});

test('computeDerivedMetrics separa EE.UU. (DPF) y EE.UU. (Sin DPF) en jurisdictionList', () => {
    const data = computeDerivedMetrics({
        transfers: [
            { target: 'doubleclick.net', count: 100 },
            { target: 'a-mo.net', count: 40 },
            { target: 'criteo.com', count: 25 }
        ]
    });

    const usDpf = data.jurisdictionList.find(j => j.country === 'Estados Unidos (DPF)');
    const usNoDpf = data.jurisdictionList.find(j => j.country === 'Estados Unidos (Sin DPF)');
    assert.ok(usDpf);
    assert.ok(usNoDpf);
    assert.equal(usDpf.count, 100);
    assert.equal(usDpf.legalTier, 'DPF');
    assert.equal(usNoDpf.count, 40);
    assert.equal(usNoDpf.legalTier, 'NO_ADEQUACY');
});
