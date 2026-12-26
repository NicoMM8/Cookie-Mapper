const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { GVL, TCModel, TCString } = require('@iabtechlabtcf/core');

const { verifyEvidenceDirectory } = require('../src/utils/verify-evidence');
const { loadMetricsFromEvidenceDir } = require('../src/reports/evidence-loader');
const { buildHtmlDashboard } = require('../src/reports/template');

function sha256(buf) {
    return crypto.createHash('sha256').update(buf).digest('hex');
}

function makeTmpDir() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'cookie-mapper-test-'));
}

test('verifyEvidenceDirectory detecta VALID, TAMPERED, MISSING_HAR y ORPHAN_HAR', async () => {
    const dir = makeTmpDir();
    try {
        const validHar = Buffer.from('{"log":{"entries":[]}}');
        fs.writeFileSync(path.join(dir, 'valid.har'), validHar);
        fs.writeFileSync(path.join(dir, 'valid.json'), JSON.stringify({ harHash: sha256(validHar) }));

        fs.writeFileSync(path.join(dir, 'tampered.har'), Buffer.from('MODIFIED'));
        fs.writeFileSync(path.join(dir, 'tampered.json'), JSON.stringify({ harHash: sha256(Buffer.from('ORIGINAL')) }));

        fs.writeFileSync(path.join(dir, 'missing.json'), JSON.stringify({ harHash: 'deadbeef' }));
        fs.writeFileSync(path.join(dir, 'orphan.har'), Buffer.from('ORPHAN'));

        const report = await verifyEvidenceDirectory(dir, { cleanOrphans: false });
        assert.equal(report.summary.manifestsTotal, 3);
        assert.equal(report.summary.valid, 1);
        assert.equal(report.summary.tampered, 1);
        assert.equal(report.summary.missingHar, 1);
        assert.equal(report.summary.orphanHars, 1);
        assert.equal(report.summary.orphansRemoved, 0);
        assert.equal(fs.existsSync(path.join(dir, 'orphan.har')), true);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('loadMetricsFromEvidenceDir filtra ruido CDN legacy, decodifica TCString y soporta CSV en dashboard', () => {
    const dir = makeTmpDir();
    try {
        const gvl = new GVL({
            gvlSpecificationVersion: 3,
            vendorListVersion: 1,
            tcfPolicyVersion: 4,
            lastUpdated: '2026-01-01T00:00:00Z',
            purposes: { 1: { id: 1, name: 'Store and/or access information on a device' } },
            specialPurposes: {},
            features: {},
            specialFeatures: {},
            stacks: {},
            dataCategories: {},
            vendors: {
                755: {
                    id: 755,
                    name: 'Google Advertising Products',
                    purposes: [1],
                    legIntPurposes: [],
                    flexiblePurposes: [],
                    specialPurposes: [],
                    features: [],
                    specialFeatures: [],
                    usesCookies: true,
                    urls: [{ langId: 'en', privacy: 'https://policies.google.com/privacy' }]
                }
            }
        });

        const model = new TCModel(gvl);
        model.cmpId = 7;
        model.cmpVersion = 1;
        model.consentScreen = 1;
        model.publisherCountryCode = 'ES';
        model.isServiceSpecific = true;
        model.purposeConsents.set([1]);
        model.vendorConsents.set([755]);
        const tcString = TCString.encode(model);

        fs.writeFileSync(path.join(dir, 'elpais.json'), JSON.stringify({
            url: 'https://www.elpais.com',
            tcString,
            harHash: 'abc',
            networkIntelligence: {
                rtbBids: [{ bidder: 'rubicon', cpm: 1.0, currency: 'USD' }],
                syncGraph: [
                    { source: 'weblogssl.com', target: 'gstatic.com' },       // ruido CDN -> filtrado
                    { source: 'dailymotion.com', target: 'dmcdn.net' },       // ruido CDN -> filtrado
                    { source: 'adsrvr.org', target: 'doubleclick.net' }       // AdTech real -> conservado
                ]
            }
        }));

        const data = loadMetricsFromEvidenceDir(dir, { gvl });
        assert.equal(data.meta.filesProcessed, 1);
        assert.equal(data.meta.filteredNoiseEdges, 2);
        assert.equal(data.stats.totalWebsites, 1);
        assert.equal(data.stats.totalVendors, 1);
        assert.equal(data.stats.totalSyncs, 1);
        assert.equal(data.allWebsites[0].cmp, 'Didomi');
        assert.equal(data.vendorsForRgpd[0].policyUrl, 'https://policies.google.com/privacy');

        const html = buildHtmlDashboard(data);
        assert.ok(html.includes('exportTableCsv'));
        assert.ok(html.includes('Imprimir / PDF'));
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
