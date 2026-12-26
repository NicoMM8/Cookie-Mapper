/**
 * @fileoverview Automatizador Legal RGPD v2.0.
 * Conecta con Neo4j para extraer proveedores detectados junto con sus dominios de origen
 * y su URL oficial de privacidad/DPO (desde Neo4j o GVL cacheada), evitando colisiones
 * de nombres de archivo e incluyendo un índice CSV (`indice_dpo.csv`) para seguimiento.
 */

const fs = require('fs');
const path = require('path');
require('dotenv').config();

const { getDriver, closeDriver } = require('../db/neo4j-client');
const { loadCachedRawGvl, getVendorPrivacyUrlFromRaw, fetchCatalogs } = require('../intel/catalogs');
const { loadFromEvidenceDir, DEFAULT_EVIDENCE_DIR } = require('../reports/evidence-loader');
const { sanitizeFilename, safePathJoin } = require('../utils/security');

const CONFIG = {
    templatePath: path.join(__dirname, '../../plantilla_borrado_rgpd.md'),
    outputDir: path.join(__dirname, '../../output/cartas_rgpd'),
    userName: process.env.RGPD_USER_NAME || '[Tu Nombre]',
    cookieId: process.env.RGPD_COOKIE_ID || '[No proporcionado - Solicito borrado por Email/IP]',
    adId: process.env.RGPD_AD_ID || '[No proporcionado]',
    ip: process.env.RGPD_IP || 'auto',
    email: process.env.RGPD_EMAIL || '[No proporcionado]'
};

function getTemplate(templatePath = CONFIG.templatePath) {
    if (!fs.existsSync(templatePath)) {
        throw new Error(`Plantilla no encontrada en: ${templatePath}`);
    }
    return fs.readFileSync(templatePath, 'utf8');
}

async function fetchPublicIP() {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
        const res = await fetch('https://api.ipify.org', { signal: controller.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.text()).trim() || '[No proporcionado]';
    } catch {
        console.warn('[RGPD] No se pudo automatizar la IP. Usando valor por defecto.');
        return '[No proporcionado]';
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Construye un nombre de archivo único y seguro incluyendo el `vendorId`
 * para evitar sobrescrituras cuando dos vendors comparten prefijo.
 */
function buildVendorFilename(vendor) {
    const idPart = sanitizeFilename(String(vendor?.id ?? '0'), 16);
    const namePart = sanitizeFilename(vendor?.name || 'vendor', 50);
    return `Supresion_Art17_${idPart}_${namePart}.md`;
}

/**
 * Renderiza la carta legal personalizada para un proveedor.
 */
function buildPersonalizedLetter(template, vendor, userData, dateString) {
    const sitesList = Array.isArray(vendor?.sites) && vendor.sites.length > 0
        ? vendor.sites.slice(0, 15).join(', ') + (vendor.sites.length > 15 ? ` (+${vendor.sites.length - 15} más)` : '')
        : 'No especificado';

    const privacyUrl = vendor?.policyUrl && String(vendor.policyUrl).trim()
        ? String(vendor.policyUrl).trim()
        : '[Consultar registro público IAB GVL]';

    return template
        .replace(/\[EMPRESA\]/g, vendor.name || 'Proveedor desconocido')
        .replace(/\[VENDOR_ID\]/g, String(vendor.id ?? 'N/A'))
        .replace(/\[SITIOS_DETECTADOS\]/g, sitesList)
        .replace(/\[URL_PRIVACIDAD\]/g, privacyUrl)
        .replace(/\[USUARIO\]/g, userData.userName)
        .replace(/\[FECHA\]/g, dateString)
        .replace(/\[Insertar ID de cookie extraído\]/g, userData.cookieId)
        .replace(/\[Insertar ID de publicidad\]/g, userData.adId)
        .replace(/\[Insertar IP\]/g, userData.ip)
        .replace(/\[Insertar Email\]/g, userData.email);
}

function csvEscape(value) {
    const str = value === null || value === undefined ? '' : String(value);
    if (/[",\r\n]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
}

/**
 * Genera el contenido CSV del índice de seguimiento de solicitudes DPO.
 */
function buildDpoCsv(entries) {
    const header = ['vendor_id', 'vendor_name', 'policy_url', 'sites_count', 'sample_sites', 'letter_file', 'status'].join(',');
    const rows = entries.map(e => [
        csvEscape(e.id),
        csvEscape(e.name),
        csvEscape(e.policyUrl || ''),
        csvEscape(e.sitesCount || 0),
        csvEscape((e.sites || []).slice(0, 5).join('; ')),
        csvEscape(e.filename),
        csvEscape('pendiente')
    ].join(','));
    return [header, ...rows].join('\n') + '\n';
}

function parseCliArgs(argv = process.argv.slice(2)) {
    const opts = {
        fromEvidence: false,
        evidenceDir: DEFAULT_EVIDENCE_DIR,
        outputDir: CONFIG.outputDir
    };

    for (const token of argv) {
        if (token === '--from-evidence') {
            opts.fromEvidence = true;
        } else if (token.startsWith('--evidence-dir=')) {
            opts.evidenceDir = path.resolve(token.slice('--evidence-dir='.length));
        } else if (token.startsWith('--output-dir=')) {
            opts.outputDir = path.resolve(token.slice('--output-dir='.length));
        }
    }

    return opts;
}

async function generateLegalRequests(argv = process.argv.slice(2)) {
    const opts = parseCliArgs(argv);
    console.log(`[RGPD] Iniciando motor de automatización legal v2.0 (${opts.fromEvidence ? 'offline/evidencias' : 'Neo4j'})...`);

    const userData = { ...CONFIG };
    if (userData.ip === 'auto' || userData.ip === '') {
        console.log('[RGPD] Detectando IP pública...');
        userData.ip = await fetchPublicIP();
    }

    if (!fs.existsSync(opts.outputDir)) {
        fs.mkdirSync(opts.outputDir, { recursive: true });
    }

    try {
        const template = getTemplate();
        const dateString = new Date().toLocaleDateString('es-ES');
        let vendors = [];

        if (opts.fromEvidence) {
            const catalogs = await fetchCatalogs();
            const offline = loadFromEvidenceDir(opts.evidenceDir, {
                gvl: catalogs.gvl,
                cmpMap: catalogs.cmpMap
            });
            vendors = offline.vendorsForRgpd || [];
            console.log(`[RGPD] Evidencias procesadas: ${offline.meta.filesProcessed}`);
        } else {
            const driver = getDriver();
            const session = driver.session();
            const cachedRawGvl = loadCachedRawGvl();

            try {
                console.log('[RGPD] Consultando el grafo en Neo4j...');
                const result = await session.run(`
                    MATCH (v:Vendor)
                    OPTIONAL MATCH (w:Website)-[:AUTHORIZES_DATA_FLOW]->(v)
                    RETURN v.iabId AS vendorId,
                           v.name AS vendorName,
                           coalesce(v.policyUrl, '') AS policyUrl,
                           collect(DISTINCT w.domain) AS sites
                    ORDER BY v.name ASC
                `);

                vendors = result.records.map(record => {
                    const rawId = record.get('vendorId');
                    const id = typeof rawId?.toNumber === 'function' ? rawId.toNumber() : rawId;
                    const name = record.get('vendorName') || `Vendor ${id}`;
                    const dbPolicyUrl = record.get('policyUrl') || '';
                    const policyUrl = dbPolicyUrl || getVendorPrivacyUrlFromRaw(cachedRawGvl, id) || '';
                    const sites = (record.get('sites') || []).filter(Boolean).sort();
                    return { id, name, policyUrl, sites };
                });
            } finally {
                await session.close().catch(() => {});
                await closeDriver().catch(() => {});
            }
        }

        console.log(`[RGPD] Se han detectado ${vendors.length} proveedores de AdTech.`);

        const csvEntries = [];
        for (const vendor of vendors) {
            const filename = buildVendorFilename(vendor);
            const filePath = safePathJoin(opts.outputDir, filename);
            const letter = buildPersonalizedLetter(template, vendor, userData, dateString);
            fs.writeFileSync(filePath, letter, 'utf8');

            csvEntries.push({
                id: vendor.id,
                name: vendor.name,
                policyUrl: vendor.policyUrl,
                sitesCount: vendor.sites.length,
                sites: vendor.sites,
                filename
            });
        }

        const csvPath = safePathJoin(opts.outputDir, 'indice_dpo.csv');
        fs.writeFileSync(csvPath, buildDpoCsv(csvEntries), 'utf8');

        console.log(`[RGPD] Éxito: ${csvEntries.length} cartas generadas + indice_dpo.csv en ${opts.outputDir}`);
    } catch (err) {
        console.error('[RGPD] Error durante la generación:', err.message);
        process.exitCode = 1;
    }
}

if (require.main === module) {
    generateLegalRequests();
}

module.exports = {
    buildVendorFilename,
    buildPersonalizedLetter,
    buildDpoCsv,
    csvEscape,
    parseCliArgs,
    generateLegalRequests
};
