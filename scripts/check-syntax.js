/**
 * @fileoverview Verifica la sintaxis de todos los archivos .js del repositorio
 * usando `node --check`.
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const TARGET_DIRS = ['src', 'extension', 'tests', 'scripts'];

function collectJsFiles(dir) {
    if (!fs.existsSync(dir)) return [];
    const results = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            results.push(...collectJsFiles(fullPath));
        } else if (entry.isFile() && entry.name.endsWith('.js')) {
            results.push(fullPath);
        }
    }
    return results;
}

function main() {
    const files = TARGET_DIRS.flatMap(d => collectJsFiles(path.join(ROOT, d)));
    let failures = 0;

    for (const file of files) {
        const res = spawnSync(process.execPath, ['--check', file], { stdio: 'inherit' });
        if (res.status !== 0) {
            failures++;
        }
    }

    if (failures > 0) {
        console.error(`[SYNTAX] ${failures} archivo(s) con errores de sintaxis.`);
        process.exit(1);
    }

    console.log(`[SYNTAX] OK: ${files.length} archivos .js verificados sin errores.`);
}

main();
