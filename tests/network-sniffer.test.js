const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const NetworkSniffer = require('../src/crawler/network-sniffer');
const { getRootDomain, convertToEur } = NetworkSniffer;

function createMockPage() {
    const emitter = new EventEmitter();
    return {
        on: (ev, fn) => emitter.on(ev, fn),
        emit: (ev, payload) => emitter.emit(ev, payload)
    };
}

test('getRootDomain resuelve correctamente TLDs multiparte con PSL', () => {
    assert.equal(getRootDomain('https://www.dailymail.co.uk/news'), 'dailymail.co.uk');
    assert.equal(getRootDomain('eu-u.openx.net'), 'openx.net');
    assert.equal(getRootDomain('cincodias.elpais.com'), 'elpais.com');
    assert.equal(getRootDomain('www.nationalgeographic.com.es'), 'nationalgeographic.com.es');
});

test('convertToEur normaliza divisas a EUR', () => {
    assert.equal(convertToEur(1, 'EUR'), 1);
    assert.equal(convertToEur(1, 'USD'), 0.92);
    assert.equal(convertToEur(1, 'GBP'), 1.17);
});

test('NetworkSniffer descarta CDNs y falsos positivos sin señal de sync', () => {
    const page = createMockPage();
    const sniffer = new NetworkSniffer(page, 'https://www.3djuegos.com');

    page.emit('request', {
        url: () => 'https://fonts.gstatic.com/s/inter/v12/font.woff2',
        headers: () => ({ referer: 'https://www.weblogssl.com/article' })
    });
    page.emit('request', {
        url: () => 'https://s1.dmcdn.net/v/video.mp4',
        headers: () => ({ referer: 'https://www.dailymotion.com/embed' })
    });
    page.emit('request', {
        url: () => 'https://ib.adnxs.com/ut/v3/prebid',
        headers: () => ({ referer: 'https://www.3djuegos.com/' })
    });

    const report = sniffer.getReport();
    assert.equal(report.syncGraph.length, 0);
});

test('NetworkSniffer detecta y deduplica cookie syncing real (redirect_30x y referer_uid_param)', () => {
    const page = createMockPage();
    const sniffer = new NetworkSniffer(page, 'https://www.elpais.com');

    // Pre-consentimiento: redirección 302 entre dos AdTech
    page.emit('response', {
        status: () => 302,
        url: () => 'https://match.adsrvr.org/track/cmf/rubicon',
        headers: () => ({ location: 'https://pixel.rubiconproject.com/tap.php?v=8981&nid=2307' })
    });
    // Repetida para comprobar deduplicación
    page.emit('response', {
        status: () => 302,
        url: () => 'https://match.adsrvr.org/track/cmf/rubicon',
        headers: () => ({ location: 'https://pixel.rubiconproject.com/tap.php?v=8981&nid=2307' })
    });

    // Post-rechazo: petición con parámetro explícito de UID
    sniffer.setPhase('post_reject');
    page.emit('request', {
        url: () => 'https://sync.outbrain.com/sync?uid=abc123&gdpr_consent=CP123',
        headers: () => ({ referer: 'https://idsync.rlcdn.com/check' })
    });

    const report = sniffer.getReport();
    assert.equal(report.syncGraph.length, 2);

    const edge1 = report.syncGraph.find(e => e.source === 'adsrvr.org' && e.target === 'rubiconproject.com');
    assert.ok(edge1);
    assert.equal(edge1.count, 2);
    assert.equal(edge1.evidenceType, 'redirect_30x');

    const edge2 = report.syncGraph.find(e => e.source === 'rlcdn.com' && e.target === 'outbrain.com');
    assert.ok(edge2);
    assert.equal(edge2.count, 1);
    assert.equal(edge2.evidenceType, 'referer_uid_param');

    assert.ok(report.preConsentAdTechDomains.includes('adsrvr.org'));
    assert.ok(report.postActionAdTechDomains.includes('outbrain.com'));
    assert.ok(report.preConsentSyncCount > 0);
    assert.ok(report.postActionSyncCount > 0);
    // 2 redirecciones 302 (pre-consent) + 1 petición referer+UID (post-reject, SIN doble conteo)
    assert.equal(report.preConsentSyncCount, 2);
    assert.equal(report.postActionSyncCount, 1);
    assert.equal(report.syncRequestsDetected, 3);
});
