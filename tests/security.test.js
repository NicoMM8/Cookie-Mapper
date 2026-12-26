const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { sanitizeFilename, safePathJoin, escapeHtml, safeJsonForScript } = require('../src/utils/security');

test('sanitizeFilename elimina traversal, barras y caracteres de control', () => {
    assert.equal(sanitizeFilename('../../etc/passwd'), 'etc_passwd');
    assert.equal(sanitizeFilename('vendor\x00name/test'), 'vendorname_test');
    assert.equal(sanitizeFilename(''), 'unknown');
});

test('sanitizeFilename protege nombres reservados de Windows', () => {
    assert.notEqual(sanitizeFilename('CON').toUpperCase(), 'CON');
    assert.notEqual(sanitizeFilename('NUL.txt').toUpperCase(), 'NUL.TXT');
    assert.notEqual(sanitizeFilename('COM1').toUpperCase(), 'COM1');
});

test('sanitizeFilename respeta maxLen', () => {
    const result = sanitizeFilename('a'.repeat(120), 40);
    assert.ok(result.length <= 40);
});

test('safePathJoin permite rutas dentro del baseDir y bloquea escapes', () => {
    const base = path.resolve('evidence');
    const safe = safePathJoin(base, 'example.com-accept-1.json');
    assert.equal(path.dirname(safe), base);

    assert.throws(() => safePathJoin(base, '../secret.txt'), /Path traversal/);
    assert.throws(() => safePathJoin(base, '/etc/passwd'), /Path traversal/);
});

test('escapeHtml neutraliza vectores XSS básicos', () => {
    const payload = '<script>alert("xss")</script>&\'';
    assert.equal(escapeHtml(payload), '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;&amp;&#39;');
    assert.equal(escapeHtml(null), '');
});

test('safeJsonForScript escapa cierres de script y separadores Unicode', () => {
    const json = safeJsonForScript({ name: '</script><img src=x onerror=alert(1)>&\u2028\u2029' });
    assert.ok(!json.includes('</script>'));
    assert.ok(json.includes('\\u003c/script\\u003e'));
    assert.ok(json.includes('\\u0026'));
    assert.ok(json.includes('\\u2028'));
    assert.ok(json.includes('\\u2029'));
});
