/**
 * @fileoverview Verificador forense de cadena de custodia SHA-256 para evidencias HAR/JSON.
 *
 * Modo seguro por defecto (solo lectura): nunca elimina archivos salvo que se
 * indique explícitamente `--clean-orphans`.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { safePathJoin } = require('./security');

const DEFAULT_EVIDENCE_DIR = path.join(__dirname, '../../evidence');

/**
 * Calcula el hash SHA-256 de un archivo mediante streaming.
 * @param {string} filePath Ruta absoluta al archivo.
 * @returns {Promise<string>} Digest hexadecimal en minúsculas.
 */
function computeSha256(filePath) {
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash('sha256');
        const stream = fs.createReadStream(filePath);
        stream.on('data', chunk => hash.update(chunk));
        stream.on('end', () => resolve(hash.digest('hex')));
        stream.on('error', reject);
    });
}

/**
 * Verifica la integridad de todos los manifiestos `.json` y detecta `.har` huérfanos.
 *
 * @param {string} [evidenceDir=DEFAULT_EVIDENCE_DIR]
 * @param {{cleanOrphans?: boolean}} [options]
 * @returns {Promise<object>} Informe detallado de integridad.
 */
async function verifyEvidenceDirectory(evidenceDir = DEFAULT_EVIDENCE_DIR, { cleanOrphans = false } = {}) {
    if (!fs.existsSync(evidenceDir)) {
        return {
            evidenceDir,
            checkedAt: new Date().toISOString(),
            summary: {
                manifestsTotal: 0,
                valid: 0,
                tampered: 0,
                missingHar: 0,
                unsigned: 0,
                invalidJson: 0,
                orphanHars: 0,
                orphanBytes: 0,
                orphanMB: 0,
                orphansRemoved: 0
            },
            details: [],
            orphans: []
        };
    }

    const entries = fs.readdirSync(evidenceDir, { withFileTypes: true }).filter(e => e.isFile());
    const jsonFiles = entries.filter(e => e.name.endsWith('.json')).map(e => e.name).sort();
    const harFiles = new Set(entries.filter(e => e.name.endsWith('.har')).map(e => e.name));
    const referencedHars = new Set();

    const details = [];
    const summary = {
        manifestsTotal: jsonFiles.length,
        valid: 0,
        tampered: 0,
        missingHar: 0,
        unsigned: 0,
        invalidJson: 0,
        orphanHars: 0,
        orphanBytes: 0,
        orphanMB: 0,
        orphansRemoved: 0
    };

    for (const jsonName of jsonFiles) {
        const jsonPath = safePathJoin(evidenceDir, jsonName);
        let manifest;
        try {
            manifest = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
        } catch (err) {
            summary.invalidJson++;
            details.push({ manifest: jsonName, status: 'INVALID_JSON', error: err.message });
            continue;
        }

        const expectedHarName = (typeof manifest.harFile === 'string' && manifest.harFile.trim())
            ? path.basename(manifest.harFile.trim())
            : jsonName.replace(/\.json$/i, '.har');

        let harPath;
        try {
            harPath = safePathJoin(evidenceDir, expectedHarName);
        } catch (err) {
            summary.tampered++;
            details.push({ manifest: jsonName, harFile: expectedHarName, status: 'TAMPERED', error: err.message });
            continue;
        }

        referencedHars.add(expectedHarName);

        const expectedHash = typeof manifest.harHash === 'string' ? manifest.harHash.trim().toLowerCase() : '';
        if (!expectedHash || expectedHash === 'n/a') {
            summary.unsigned++;
            details.push({ manifest: jsonName, harFile: expectedHarName, status: 'UNSIGNED' });
            continue;
        }

        if (!fs.existsSync(harPath)) {
            summary.missingHar++;
            details.push({ manifest: jsonName, harFile: expectedHarName, status: 'MISSING_HAR', expectedHash });
            continue;
        }

        const actualHash = (await computeSha256(harPath)).toLowerCase();
        if (actualHash === expectedHash) {
            summary.valid++;
            details.push({ manifest: jsonName, harFile: expectedHarName, status: 'VALID', sha256: actualHash });
        } else {
            summary.tampered++;
            details.push({
                manifest: jsonName,
                harFile: expectedHarName,
                status: 'TAMPERED',
                expectedHash,
                actualHash
            });
        }
    }

    const orphans = [];
    for (const harName of Array.from(harFiles).sort()) {
        if (referencedHars.has(harName)) continue;
        const harPath = safePathJoin(evidenceDir, harName);
        const size = fs.statSync(harPath).size;
        summary.orphanHars++;
        summary.orphanBytes += size;
        orphans.push({ harFile: harName, bytes: size });

        if (cleanOrphans) {
            fs.unlinkSync(harPath);
            summary.orphansRemoved++;
        }
    }

    summary.orphanMB = parseFloat((summary.orphanBytes / (1024 * 1024)).toFixed(2));

    return {
        evidenceDir,
        checkedAt: new Date().toISOString(),
        summary,
        details,
        orphans
    };
}

function parseArgs(argv = process.argv.slice(2)) {
    const opts = {
        evidenceDir: DEFAULT_EVIDENCE_DIR,
        cleanOrphans: false,
        outPath: null
    };

    for (const token of argv) {
        if (token.startsWith('--evidence-dir=')) {
            opts.evidenceDir = path.resolve(token.slice('--evidence-dir='.length));
        } else if (token === '--clean-orphans') {
            opts.cleanOrphans = true;
        } else if (token.startsWith('--out=')) {
            opts.outPath = path.resolve(token.slice('--out='.length));
        }
    }

    return opts;
}

async function main() {
    const opts = parseArgs();
    console.log(`[CUSTODY] Verificando integridad SHA-256 en: ${opts.evidenceDir}`);
    if (opts.cleanOrphans) {
        console.log('[CUSTODY] Modo --clean-orphans activo: se eliminarán los .har huérfanos.');
    }

    const report = await verifyEvidenceDirectory(opts.evidenceDir, { cleanOrphans: opts.cleanOrphans });
    const s = report.summary;

    console.log(`[CUSTODY] Manifiestos: ${s.manifestsTotal} | VALID: ${s.valid} | TAMPERED: ${s.tampered} | MISSING_HAR: ${s.missingHar} | UNSIGNED: ${s.unsigned} | INVALID_JSON: ${s.invalidJson}`);
    console.log(`[CUSTODY] HAR huérfanos: ${s.orphanHars} (${s.orphanMB} MB)${opts.cleanOrphans ? ` | eliminados: ${s.orphansRemoved}` : ''}`);

    if (opts.outPath) {
        const outDir = path.dirname(opts.outPath);
        if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
        fs.writeFileSync(opts.outPath, JSON.stringify(report, null, 2), 'utf8');
        console.log(`[CUSTODY] Informe exportado en: ${opts.outPath}`);
    }

    if (s.tampered > 0) {
        console.error(`[CUSTODY] ALERTA: Se detectaron ${s.tampered} evidencia(s) alterada(s) (TAMPERED).`);
        process.exitCode = 1;
    }
}

if (require.main === module) {
    main().catch(err => {
        console.error('[CUSTODY] Error fatal:', err.message);
        process.exit(1);
    });
}

module.exports = {
    computeSha256,
    verifyEvidenceDirectory,
    parseArgs
};
