const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { parseCliArgs } = require('../src/batch-auditor');

test('parseCliArgs interpreta correctamente flags válidos', () => {
    const args = parseCliArgs([
        '--mode=compare',
        '--concurrency=6',
        '--headless=false',
        '--limit=10',
        '--no-db',
        '--evidence-dir=./tmp-ev'
    ]);

    assert.equal(args.mode, 'compare');
    assert.equal(args.concurrency, 6);
    assert.equal(args.headless, false);
    assert.equal(args.limit, 10);
    assert.equal(args.noDb, true);
    assert.equal(args.evidenceDir, path.resolve('./tmp-ev'));
});

test('parseCliArgs limita concurrency a 16 y rechaza modos inválidos', () => {
    const args = parseCliArgs(['--mode=reject', '--concurrency=99']);
    assert.equal(args.mode, 'reject');
    assert.equal(args.concurrency, 16);

    assert.throws(() => parseCliArgs(['--mode=invalid']), /Modo inválido/);
});
