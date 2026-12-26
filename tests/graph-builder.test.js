const test = require('node:test');
const assert = require('node:assert/strict');
const { GVL, TCModel, TCString } = require('@iabtechlabtcf/core');
const {
    extractConsentPayloadData,
    aggregateBidsByBidder,
    persistConsentGraph
} = require('../src/mapper/graph-builder');
const neo4jClient = require('../src/db/neo4j-client');

function buildMockGvl() {
    const raw = {
        gvlSpecificationVersion: 3,
        vendorListVersion: 1,
        tcfPolicyVersion: 4,
        lastUpdated: '2026-01-01T00:00:00Z',
        purposes: {
            1: { id: 1, name: 'Store and/or access information on a device' },
            2: { id: 2, name: 'Use limited data to select advertising' }
        },
        specialPurposes: {},
        features: {},
        specialFeatures: {},
        stacks: {},
        dataCategories: {},
        vendors: {
            755: {
                id: 755,
                name: 'Google Advertising Products',
                purposes: [1, 2],
                legIntPurposes: [],
                flexiblePurposes: [],
                specialPurposes: [],
                features: [],
                specialFeatures: [],
                usesCookies: true,
                urls: [{ langId: 'en', privacy: 'https://policies.google.com/privacy' }]
            }
        }
    };
    return { raw, gvl: new GVL(raw) };
}

test('extractConsentPayloadData decodifica vendors, propósitos, CMP y policyUrl', () => {
    const { gvl } = buildMockGvl();
    const model = new TCModel(gvl);
    model.cmpId = 7;
    model.cmpVersion = 1;
    model.consentScreen = 1;
    model.publisherCountryCode = 'ES';
    model.isServiceSpecific = true;
    model.purposeConsents.set([1, 2]);
    model.vendorConsents.set([755]);

    const encoded = TCString.encode(model);
    const extracted = extractConsentPayloadData(encoded, gvl);

    assert.equal(extracted.cmpId, 7);
    assert.equal(extracted.cmpName, 'Didomi');
    assert.equal(extracted.vendorsData.length, 1);
    assert.equal(extracted.vendorsData[0].id, 755);
    assert.equal(extracted.vendorsData[0].name, 'Google Advertising Products');
    assert.equal(extracted.vendorsData[0].policyUrl, 'https://policies.google.com/privacy');
    assert.equal(extracted.consentedPurposesData.length, 2);
});

test('aggregateBidsByBidder agrupa pujas del mismo bidder y normaliza divisas a EUR', () => {
    const aggregated = aggregateBidsByBidder([
        { bidder: 'rubicon', cpm: 1.0, currency: 'EUR' },
        { bidder: 'rubicon', cpm: 2.0, currency: 'USD' }, // 1.84 EUR
        { bidder: 'pubmatic', cpm: 1.0, currency: 'GBP' } // 1.17 EUR
    ]);

    assert.equal(aggregated.length, 2);
    const rubicon = aggregated.find(b => b.bidder === 'rubicon');
    assert.equal(rubicon.bidCount, 2);
    assert.equal(rubicon.maxCpmEur, 1.84);
    assert.equal(rubicon.avgCpmEur, 1.42);
    assert.equal(rubicon.currency, 'EUR');

    const pubmatic = aggregated.find(b => b.bidder === 'pubmatic');
    assert.equal(pubmatic.maxCpmEur, 1.17);
});

test('persistConsentGraph propaga errores reales en lugar de silenciarlos', async () => {
    const origGetDriver = neo4jClient.getDriver;
    let closed = false;

    neo4jClient.getDriver = () => ({
        session: () => ({
            executeWrite: async () => { throw new Error('Simulated Neo4j failure'); },
            close: async () => { closed = true; }
        })
    });

    try {
        const { gvl } = buildMockGvl();
        const model = new TCModel(gvl);
        model.cmpId = 7;
        model.cmpVersion = 1;
        model.consentScreen = 1;
        model.publisherCountryCode = 'ES';
        model.isServiceSpecific = true;
        const encoded = TCString.encode(model);

        await assert.rejects(
            () => persistConsentGraph('https://www.elpais.com', encoded, gvl),
            /Simulated Neo4j failure/
        );
        assert.equal(closed, true);
    } finally {
        neo4jClient.getDriver = origGetDriver;
    }
});
