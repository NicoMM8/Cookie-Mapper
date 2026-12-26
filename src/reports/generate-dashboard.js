/**
 * @fileoverview Punto de entrada del generador del Panel de Auditoría Forense v2.0.
 *
 * Modos:
 *   - Por defecto: lee desde Neo4j.
 *   - `--from-evidence`: lee directamente desde `evidence/*.json` sin necesitar Neo4j.
 *   - `--evidence-dir=PATH`: directorio alternativo de evidencias.
 *   - `--out=PATH`: ruta de salida alternativa para el HTML.
 */

const fs = require('fs');
const path = require('path');
require('dotenv').config();

const { getDriver, closeDriver } = require('../db/neo4j-client');
const { fetchCmpMap, fetchCatalogs } = require('../intel/catalogs');
const { fetchDashboardMetrics } = require('./queries');
const { loadMetricsFromEvidenceDir, DEFAULT_EVIDENCE_DIR } = require('./evidence-loader');
const { buildHtmlDashboard } = require('./template');

const OUTPUT_DIR = path.join(__dirname, '../../output');
const DEFAULT_OUTPUT_FILE = path.join(OUTPUT_DIR, 'dashboard.html');

function parseArgs(argv = process.argv.slice(2)) {
    const opts = {
        fromEvidence: false,
        evidenceDir: DEFAULT_EVIDENCE_DIR,
        outFile: DEFAULT_OUTPUT_FILE
    };

    for (const token of argv) {
        if (token === '--from-evidence') {
            opts.fromEvidence = true;
        } else if (token.startsWith('--evidence-dir=')) {
            opts.evidenceDir = path.resolve(token.slice('--evidence-dir='.length));
        } else if (token.startsWith('--out=')) {
            opts.outFile = path.resolve(token.slice('--out='.length));
        }
    }

    return opts;
}

async function main() {
    const opts = parseArgs();
    const outDir = path.dirname(opts.outFile);

    if (!fs.existsSync(outDir)) {
        fs.mkdirSync(outDir, { recursive: true });
    }

    let data;
    if (opts.fromEvidence) {
        console.log(`[DASHBOARD] Modo offline: leyendo evidencias desde ${opts.evidenceDir}...`);
        const catalogs = await fetchCatalogs();
        data = loadMetricsFromEvidenceDir(opts.evidenceDir, {
            gvl: catalogs.gvl,
            cmpMap: catalogs.cmpMap
        });
        console.log(`[DASHBOARD] Evidencias procesadas: ${data.meta.filesProcessed} | Aristas de ruido CDN filtradas: ${data.meta.filteredNoiseEdges}`);
    } else {
        const driver = getDriver();
        const session = driver.session();
        try {
            console.log('[DASHBOARD] Cargando catálogo oficial CMP IAB y métricas de Neo4j...');
            const cmpMap = await fetchCmpMap();
            data = await fetchDashboardMetrics(session, cmpMap);
        } finally {
            await session.close().catch(() => {});
            await closeDriver().catch(() => {});
        }
    }

    const html = buildHtmlDashboard(data);
    fs.writeFileSync(opts.outFile, html, 'utf8');

    console.log('===================================================');
    console.log('[DASHBOARD] Panel v2.0 generado correctamente:');
    console.log(`-> file:///${opts.outFile.replace(/\\/g, '/')}`);
    console.log('===================================================');
}

if (require.main === module) {
    main().catch(err => {
        console.error('[DASHBOARD] Error:', err.message);
        process.exitCode = 1;
    });
}

module.exports = { main, parseArgs };
