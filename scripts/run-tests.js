/**
 * @fileoverview Ejecuta explícitamente todos los archivos `tests/*.test.js` con `node --test`.
 * Evita depender de expansión de globs del shell o del soporte nativo de Node 22+,
 * garantizando compatibilidad idéntica en Node 20.x, Node 22.x, Windows y Linux.
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const TESTS_DIR = path.resolve(__dirname, '../tests');

function main() {
    if (!fs.existsSync(TESTS_DIR)) {
        console.error(`[TEST] No se encontró el directorio de tests: ${TESTS_DIR}`);
        process.exit(1);
    }

    const files = fs.readdirSync(TESTS_DIR)
        .filter(name => name.endsWith('.test.js'))
        .sort()
        .map(name => path.join(TESTS_DIR, name));

    if (files.length === 0) {
        console.error(`[TEST] No se encontraron archivos *.test.js en: ${TESTS_DIR}`);
        process.exit(1);
    }

    const res = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' });
    process.exit(res.status ?? 1);
}

main();
