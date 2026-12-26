const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildVendorFilename, buildPersonalizedLetter, buildDpoCsv } = require('../src/rgpd/legal-automator');

test('buildVendorFilename evita colisiones cuando dos vendors comparten prefijo largo', () => {
    const f1 = buildVendorFilename({ id: 101, name: 'Super Long Advertising Technology Corporation Alpha Holdings GmbH' });
    const f2 = buildVendorFilename({ id: 202, name: 'Super Long Advertising Technology Corporation Alpha Holdings LLC' });
    assert.notEqual(f1, f2);
    assert.ok(f1.includes('101'));
    assert.ok(f2.includes('202'));
});

test('buildPersonalizedLetter inyecta dominios detectados y URL de privacidad', () => {
    const template = fs.readFileSync(path.join(__dirname, '../plantilla_borrado_rgpd.md'), 'utf8');
    const letter = buildPersonalizedLetter(
        template,
        { id: 755, name: 'Google LLC', policyUrl: 'https://policies.google.com/privacy', sites: ['elpais.com', 'marca.com'] },
        { userName: 'Ana López', cookieId: 'abc', adId: 'def', ip: '1.2.3.4', email: 'ana@example.com' },
        '26/12/2026'
    );

    assert.ok(letter.includes('Google LLC'));
    assert.ok(letter.includes('755'));
    assert.ok(letter.includes('elpais.com, marca.com'));
    assert.ok(letter.includes('https://policies.google.com/privacy'));
    assert.ok(letter.includes('Ana López'));
});

test('buildDpoCsv escapa comas y comillas correctamente', () => {
    const csv = buildDpoCsv([{
        id: 1,
        name: 'Acme, "AdTech" Inc.',
        policyUrl: 'https://acme.example/privacy',
        sitesCount: 2,
        sites: ['a.es', 'b.es'],
        filename: 'Supresion_Art17_1_Acme.md'
    }]);

    assert.ok(csv.includes('vendor_id,vendor_name,policy_url'));
    assert.ok(csv.includes('"Acme, ""AdTech"" Inc."'));
});
