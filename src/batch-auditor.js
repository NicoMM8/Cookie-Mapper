/**
 * @fileoverview Orquestador forense batch para Cookie-Mapper v2.0.
 *
 * Modos soportados:
 *   - `--mode=accept`  (por defecto): interactúa aceptando cookies.
 *   - `--mode=reject`:  interactúa rechazando cookies y detecta rastreo tras rechazo.
 *   - `--mode=compare`: audita cada sitio en dos contextos aislados (reject + accept).
 *
 * Flags opcionales:
 *   --concurrency=N   Concurrencia de workers (por defecto 4 o AUDIT_CONCURRENCY).
 *   --headless=bool   Modo headless (por defecto true o AUDIT_HEADLESS).
 *   --limit=N         Limita el número de dominios a auditar.
 *   --targets=PATH    Ruta alternativa a targets.txt.
 *   --no-db           No persiste en Neo4j (solo guarda evidencias firmadas).
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { chromium } = require('playwright');
require('dotenv').config();

const { fetchCatalogs } = require('./intel/catalogs');
const { persistConsentGraph } = require('./mapper/graph-builder');
const { verifyConnectivity, closeDriver } = require('./db/neo4j-client');
const NetworkSniffer = require('./crawler/network-sniffer');
const { interactWithCMP, extractTCString } = require('./crawler/cmp-interactor');
const { sanitizeFilename, safePathJoin } = require('./utils/security');

const VALID_MODES = new Set(['accept', 'reject', 'compare']);

const Logger = {
    info: (msg) => console.log(`[INFO] ${new Date().toISOString()} - ${msg}`),
    warn: (msg) => console.warn(`[WARN] ${new Date().toISOString()} - ${msg}`),
    error: (msg, err) => console.error(`[ERROR] ${new Date().toISOString()} - ${msg}`, err?.message || err || '')
};

function parseCliArgs(argv = process.argv.slice(2)) {
    const args = {
        mode: (process.env.AUDIT_MODE || 'accept').toLowerCase(),
        concurrency: parseInt(process.env.AUDIT_CONCURRENCY || '4', 10) || 4,
        headless: process.env.AUDIT_HEADLESS !== 'false',
        limit: null,
        targetsFile: path.join(__dirname, '../targets.txt'),
        evidenceDir: path.join(__dirname, '../evidence'),
        noDb: false,
        navigationWaitMs: 3000,
        postInteractionWaitMs: 2000,
        bidWaitMs: 4000
    };

    for (const token of argv) {
        if (token.startsWith('--mode=')) {
            args.mode = token.slice('--mode='.length).toLowerCase();
        } else if (token.startsWith('--concurrency=')) {
            const parsed = parseInt(token.slice('--concurrency='.length), 10);
            if (parsed > 0) args.concurrency = Math.min(parsed, 16);
        } else if (token.startsWith('--headless=')) {
            args.headless = token.slice('--headless='.length).toLowerCase() !== 'false';
        } else if (token.startsWith('--limit=')) {
            const parsed = parseInt(token.slice('--limit='.length), 10);
            if (parsed > 0) args.limit = parsed;
        } else if (token.startsWith('--targets=')) {
            args.targetsFile = path.resolve(token.slice('--targets='.length));
        } else if (token.startsWith('--evidence-dir=')) {
            args.evidenceDir = path.resolve(token.slice('--evidence-dir='.length));
        } else if (token === '--no-db') {
            args.noDb = true;
        }
    }

    if (!VALID_MODES.has(args.mode)) {
        throw new Error(`Modo inválido "${args.mode}". Usa --mode=accept|reject|compare`);
    }

    return args;
}

function removeFileIfExists(filePath) {
    try {
        if (filePath && fs.existsSync(filePath)) {
            fs.unlinkSync(filePath);
        }
    } catch (err) {
        Logger.warn(`No se pudo eliminar archivo temporal ${filePath}: ${err.message}`);
    }
}

async function computeSha256(filePath) {
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash('sha256');
        const stream = fs.createReadStream(filePath);
        stream.on('data', chunk => hash.update(chunk));
        stream.on('end', () => resolve(hash.digest('hex')));
        stream.on('error', reject);
    });
}

async function extractPayload(context, targetUrl, mode, config) {
    const page = await context.newPage();
    const sniffer = new NetworkSniffer(page, targetUrl);

    try {
        sniffer.setPhase('pre_consent');

        await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 35000 }).catch(() => {
            Logger.warn(`Timeout reaching ${targetUrl}, attempting extraction anyway.`);
        });

        await page.waitForTimeout(config.navigationWaitMs);

        // Interacción CMP (aceptar o rechazar según modo)
        sniffer.setPhase(mode === 'reject' ? 'post_reject' : 'post_accept');
        const cmpInteraction = await interactWithCMP(page, mode, { timeoutMs: 2500 });

        await page.waitForTimeout(config.postInteractionWaitMs);
        await sniffer.extractBids({ maxWaitMs: config.bidWaitMs });

        const networkIntelligence = sniffer.getReport();
        const { tcString, source: tcSource } = await extractTCString(page, context);

        const rejectViolated = mode === 'reject' && (
            networkIntelligence.postActionAdTechDomains.length > 0 ||
            networkIntelligence.postActionSyncCount > 0 ||
            networkIntelligence.rtbBids.length > 0
        );

        return {
            tcString,
            tcSource,
            cmpInteraction,
            auditMode: mode,
            rejectViolated,
            networkIntelligence
        };
    } catch (err) {
        Logger.error(`Failed payload extraction for ${targetUrl} (${mode})`, err);
        return null;
    } finally {
        await page.close().catch(() => {});
    }
}

async function auditSingleMode({ browser, url, mode, evidenceDir, catalogs, config, workerId, currentIdx }) {
    let rawHostname = 'unknown';
    try {
        rawHostname = new URL(url).hostname;
    } catch {
        // Fallback unknown
    }

    const safeHost = sanitizeFilename(rawHostname, 60);
    const timestamp = Date.now();
    const baseName = `${safeHost}-${mode}-${timestamp}`;
    const recordHarPath = safePathJoin(evidenceDir, `${baseName}.har`);
    const evidenceJsonPath = safePathJoin(evidenceDir, `${baseName}.json`);

    const context = await browser.newContext({
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        viewport: { width: 1280, height: 720 },
        deviceScaleFactor: 1,
        isMobile: false,
        hasTouch: false,
        locale: 'es-ES',
        recordHar: { path: recordHarPath }
    });

    let extractionData = null;
    let shouldKeepHar = false;

    try {
        Logger.info(`[W${workerId}] [${currentIdx}] Auditing (${mode}): ${url}`);
        const data = await extractPayload(context, url, mode, config);

        const hasPreConsentEvidence = Boolean(
            data?.networkIntelligence?.preConsentAdTechDomains?.length ||
            data?.networkIntelligence?.preConsentSyncCount > 0
        );
        const hasValidEvidence = Boolean(data?.tcString || hasPreConsentEvidence);

        if (!hasValidEvidence) {
            Logger.warn(`[W${workerId}] No valid TCF or pre-consent tracking evidence for ${url} (${mode}). Removing orphan HAR.`);
            return false;
        }

        extractionData = data;
        shouldKeepHar = true;
    } catch (err) {
        Logger.error(`[W${workerId}] Extraction error for ${url} (${mode})`, err);
        return false;
    } finally {
        await context.close().catch(() => {});
    }

    if (!shouldKeepHar || !extractionData) {
        removeFileIfExists(recordHarPath);
        return false;
    }

    let harHash = 'N/A';
    if (fs.existsSync(recordHarPath)) {
        try {
            harHash = await computeSha256(recordHarPath);
        } catch (err) {
            Logger.warn(`[W${workerId}] SHA-256 failed for ${recordHarPath}: ${err.message}`);
        }
    }

    if (!config.noDb && extractionData.tcString) {
        try {
            await persistConsentGraph(
                url,
                extractionData.tcString,
                catalogs.gvl,
                extractionData.networkIntelligence,
                catalogs.cmpMap,
                {
                    auditMode: mode,
                    harHash,
                    preConsentTrackersCount: extractionData.networkIntelligence.preConsentAdTechDomains.length,
                    preConsentSyncCount: extractionData.networkIntelligence.preConsentSyncCount,
                    rejectViolated: extractionData.rejectViolated
                }
            );
        } catch (err) {
            Logger.error(`[W${workerId}] Neo4j persistence failed for ${url} (${mode}); marking run as failed`, err);
            removeFileIfExists(recordHarPath);
            return false;
        }
    }

    try {
        fs.writeFileSync(evidenceJsonPath, JSON.stringify({
            url,
            timestamp: new Date(timestamp).toISOString(),
            auditMode: mode,
            tcString: extractionData.tcString,
            tcSource: extractionData.tcSource,
            cmpInteraction: extractionData.cmpInteraction,
            rejectViolated: extractionData.rejectViolated,
            harFile: path.basename(recordHarPath),
            harHash,
            networkIntelligence: extractionData.networkIntelligence
        }, null, 2));
        Logger.info(`[W${workerId}] Evidence signed (${mode}, SHA-256): ${harHash}`);
        return true;
    } catch (err) {
        Logger.warn(`[W${workerId}] Failed to write evidence JSON for ${url}: ${err.message}`);
        removeFileIfExists(recordHarPath);
        return false;
    }
}

async function processQueue(urls, browser, catalogs, config) {
    let successCount = 0;
    let processedCount = 0;
    const evidenceDir = config.evidenceDir || path.join(__dirname, '../evidence');
    const modesToRun = config.mode === 'compare' ? ['reject', 'accept'] : [config.mode];

    if (!fs.existsSync(evidenceDir)) {
        fs.mkdirSync(evidenceDir, { recursive: true });
    }

    const workers = Array.from({ length: config.concurrency }, async (_, workerId) => {
        while (urls.length > 0) {
            const url = urls.shift();
            if (!url) break;
            const currentIdx = ++processedCount;

            for (const mode of modesToRun) {
                const ok = await auditSingleMode({
                    browser,
                    url,
                    mode,
                    evidenceDir,
                    catalogs,
                    config,
                    workerId,
                    currentIdx
                });
                if (ok) successCount++;
            }
        }
    });

    await Promise.all(workers);
    return successCount;
}

async function main() {
    const config = parseCliArgs();

    if (!fs.existsSync(config.targetsFile)) {
        Logger.error(`Target file missing: ${config.targetsFile}`);
        process.exit(1);
    }

    const rawTargets = fs.readFileSync(config.targetsFile, 'utf8');
    let urls = rawTargets.split(/\r?\n/).map(u => u.trim()).filter(u => u.startsWith('http'));

    if (config.limit) {
        urls = urls.slice(0, config.limit);
    }

    if (!urls.length) {
        Logger.warn('No valid URLs found in target file.');
        process.exit(0);
    }

    Logger.info(`Bootstrapping Cookie-Mapper v2.0 | mode=${config.mode} | concurrency=${config.concurrency} | headless=${config.headless} | noDb=${config.noDb}`);
    Logger.info(`Loaded ${urls.length} targets.`);

    if (!config.noDb) {
        try {
            await verifyConnectivity();
            Logger.info('Neo4j connectivity verified.');
        } catch (err) {
            Logger.error('Fatal: Cannot connect to Neo4j. Use --no-db to run evidence-only mode.', err);
            process.exit(1);
        }
    }

    let catalogs;
    try {
        catalogs = await fetchCatalogs();
        Logger.info(`Catalogs loaded. CMP entries: ${Object.keys(catalogs.cmpMap).length}`);
    } catch (err) {
        Logger.error('Fatal: Could not load IAB catalogs (GVL / CMP List)', err);
        process.exit(1);
    }

    const browser = await chromium.launch({ headless: config.headless });
    try {
        const expectedRuns = urls.length * (config.mode === 'compare' ? 2 : 1);
        const successCount = await processQueue([...urls], browser, catalogs, config);
        Logger.info(`Audit complete. Successfully captured ${successCount}/${expectedRuns} runs.`);
    } finally {
        await browser.close().catch(() => {});
        await closeDriver().catch(() => {});
    }
}

if (require.main === module) {
    main().catch(err => {
        Logger.error('Unhandled fatal error', err);
        process.exit(1);
    });
}

module.exports = { parseCliArgs };
