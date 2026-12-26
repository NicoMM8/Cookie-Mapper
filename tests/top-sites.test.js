const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeTargetUrl, buildTargetList, RAW_DOMAINS } = require('../src/utils/top-sites-generator');

test('normalizeTargetUrl solo antepone www. a dominios raíz y nunca a subdominios', () => {
    assert.equal(normalizeTargetUrl('elpais.com'), 'https://www.elpais.com');
    assert.equal(normalizeTargetUrl('cincodias.elpais.com'), 'https://cincodias.elpais.com');
    assert.equal(normalizeTargetUrl('store.steampowered.com'), 'https://store.steampowered.com');
    assert.equal(normalizeTargetUrl('fonts.google.com'), 'https://fonts.google.com');
    assert.equal(normalizeTargetUrl('bad domain.com'), null);
});

test('buildTargetList produce URLs válidas, sin espacios ni duplicados', () => {
    const list = buildTargetList(RAW_DOMAINS, 500);
    assert.ok(list.length >= 450, `Se esperaban >=450 URLs, obtenidas: ${list.length}`);
    assert.equal(new Set(list).size, list.length);

    for (const url of list) {
        assert.ok(url.startsWith('https://'), `URL inválida: ${url}`);
        assert.ok(!/\s/.test(url), `URL con espacios: ${url}`);
        assert.ok(!/^https:\/\/www\.[^.]+\.[^.]+\.[^.]+$/i.test(url) || url.includes('.co.') || url.includes('.com.') || url.includes('.gob.') || url.includes('.nlm.'), `Posible www. sobre subdominio: ${url}`);
    }
});
