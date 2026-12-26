const test = require('node:test');
const assert = require('node:assert/strict');
const { LEGAL_TIERS, getJurisdiction, getLegalBadge, isConfirmedNonEU } = require('../src/intel/jurisdiction');
const { resolveCmpName, buildCmpMap } = require('../src/intel/catalogs');

test('getJurisdiction clasifica correctamente EEE, Adecuación, DPF, Sin DPF y Alto Riesgo', () => {
    const criteo = getJurisdiction('criteo.com');
    assert.equal(criteo.legalTier, LEGAL_TIERS.EEE);
    assert.equal(isConfirmedNonEU(criteo), false);

    const id5 = getJurisdiction('id5-sync.com');
    assert.equal(id5.legalTier, LEGAL_TIERS.ADEQUACY);
    assert.equal(id5.country, 'Reino Unido');
    assert.equal(isConfirmedNonEU(id5), true);

    const bidswitch = getJurisdiction('bidswitch.net');
    assert.equal(bidswitch.legalTier, LEGAL_TIERS.ADEQUACY);
    assert.equal(bidswitch.country, 'Suiza');

    const openx = getJurisdiction('eu-u.openx.net');
    assert.equal(openx.legalTier, LEGAL_TIERS.DPF);
    assert.equal(openx.dpf, true);

    const temu = getJurisdiction('temu.com');
    assert.equal(temu.legalTier, LEGAL_TIERS.HIGH_RISK);
});

test('getJurisdiction NO inventa EE.UU. para dominios desconocidos (.com/.io/.net)', () => {
    const unknown = getJurisdiction('totally-unknown-example-domain.com');
    assert.equal(unknown.legalTier, LEGAL_TIERS.UNKNOWN);
    assert.equal(unknown.nonEU, null);
    assert.equal(isConfirmedNonEU(unknown), false);
    assert.match(getLegalBadge(unknown), /No verificada/);
});

test('resolveCmpName resuelve IDs numéricos y cadenas legacy CMP_ID_N', () => {
    const cmpMap = buildCmpMap({ cmps: { 7: { id: 7, name: 'Didomi' }, 28: { id: 28, name: 'OneTrust' } } });
    assert.equal(resolveCmpName(7, cmpMap), 'Didomi');
    assert.equal(resolveCmpName('CMP_ID_7', cmpMap), 'Didomi');
    assert.equal(resolveCmpName('CMP_ID_28', cmpMap), 'OneTrust');
    assert.equal(resolveCmpName('CMP_ID_9999', cmpMap), 'CMP #9999');
    assert.equal(resolveCmpName(null, cmpMap), 'No detectada');
});
