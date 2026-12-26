/**
 * @fileoverview Gestión de catálogos oficiales IAB (GVL v3 y CMP List v2) con caché en disco (24h).
 */

const fs = require('fs');
const path = require('path');
const { GVL } = require('@iabtechlabtcf/core');

const CACHE_DIR = path.join(__dirname, '../../cache');
const GVL_ENDPOINT = 'https://vendor-list.consensu.org/v3/vendor-list.json';
const CMP_LIST_ENDPOINT = 'https://cmplist.consensu.org/v2/cmp-list.json';
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Mapa de respaldo de las CMPs más extendidas en España y Europa.
 */
const FALLBACK_CMP_NAMES = Object.freeze({
    2: 'AppConsent',
    3: 'Sirdata',
    5: 'Usercentrics',
    6: 'Sourcepoint',
    7: 'Didomi',
    10: 'Quantcast Choice',
    14: 'Factor Eleven',
    21: 'Traffective',
    28: 'OneTrust',
    31: 'ConsentManager',
    35: 'Civic UK',
    40: 'Oil.js / Axel Springer',
    47: 'Klaro',
    68: 'Admiral',
    76: 'Sibbo Ventures',
    88: 'Sovrn CMP',
    92: 'Commanders Act',
    103: 'Tealium',
    112: 'Axeptio',
    123: 'LiveRamp Privacy Manager',
    134: 'Cookiebot (Usercentrics)',
    143: 'Clickio',
    158: 'iubenda',
    167: 'Osano',
    203: 'CookieYes',
    219: 'Borlabs Cookie',
    241: 'Complianz',
    279: 'TrustArc',
    300: 'Google Funding Choices',
    323: 'InMobi Choice',
    354: 'Marphel / Marfeel CMP',
    367: 'Privacy Cloud',
    394: 'Funding Choices (Legacy)'
});

function ensureCacheDir(cacheDir) {
    if (!fs.existsSync(cacheDir)) {
        fs.mkdirSync(cacheDir, { recursive: true });
    }
}

function readFreshCache(filePath, ttlMs) {
    if (!fs.existsSync(filePath)) return null;
    try {
        const stats = fs.statSync(filePath);
        if (Date.now() - stats.mtimeMs > ttlMs) return null;
        return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch {
        return null;
    }
}

function readStaleCache(filePath) {
    if (!fs.existsSync(filePath)) return null;
    try {
        return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch {
        return null;
    }
}

async function fetchJsonWithCache(url, cacheFilename, { cacheDir = CACHE_DIR, ttlMs = DEFAULT_TTL_MS, timeoutMs = 15000 } = {}) {
    ensureCacheDir(cacheDir);
    const cachePath = path.join(cacheDir, cacheFilename);

    const fresh = readFreshCache(cachePath, ttlMs);
    if (fresh) return { data: fresh, source: 'cache' };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
        const data = await res.json();
        try {
            fs.writeFileSync(cachePath, JSON.stringify(data), 'utf8');
        } catch {
            // Ignorar error de escritura en caché si el sistema de archivos es solo lectura
        }
        return { data, source: 'network' };
    } catch (err) {
        const stale = readStaleCache(cachePath);
        if (stale) {
            console.warn(`[CATALOGS] Fallo al actualizar ${url} (${err.message}). Usando caché expirada.`);
            return { data: stale, source: 'stale-cache' };
        }
        throw err;
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Construye un mapa numérico id -> nombre a partir de la respuesta de IAB cmp-list.json.
 * @param {object|null} rawCmpList JSON oficial de CMP list.
 * @returns {Record<number, string>}
 */
function buildCmpMap(rawCmpList) {
    const map = { ...FALLBACK_CMP_NAMES };
    const cmps = rawCmpList?.cmps;
    if (cmps && typeof cmps === 'object') {
        for (const [key, entry] of Object.entries(cmps)) {
            const id = parseInt(entry?.id ?? key, 10);
            if (!Number.isNaN(id) && entry?.name) {
                map[id] = String(entry.name).trim();
            }
        }
    }
    return map;
}

/**
 * Extrae la URL de política de privacidad de un vendor desde el objeto GVL v3.
 * @param {object|null} rawGvl JSON crudo de la GVL v3.
 * @param {number|string} vendorId ID IAB del vendor.
 * @returns {string|null}
 */
function getVendorPrivacyUrlFromRaw(rawGvl, vendorId) {
    const vendor = rawGvl?.vendors?.[vendorId];
    if (!vendor) return null;

    if (typeof vendor.policyUrl === 'string' && vendor.policyUrl.trim()) {
        return vendor.policyUrl.trim();
    }

    if (Array.isArray(vendor.urls) && vendor.urls.length > 0) {
        const esEntry = vendor.urls.find(u => /^es\b/i.test(u.langId || '') && u.privacy);
        if (esEntry) return esEntry.privacy;
        const enEntry = vendor.urls.find(u => /^en\b/i.test(u.langId || '') && u.privacy);
        if (enEntry) return enEntry.privacy;
        const anyEntry = vendor.urls.find(u => u.privacy);
        if (anyEntry) return anyEntry.privacy;
    }

    return null;
}

/**
 * Resuelve un identificador o cadena legacy de CMP (p. ej. "CMP_ID_7" o 7) a su nombre comercial.
 *
 * @param {number|string|null|undefined} cmpIdOrRaw Identificador o cadena almacenada.
 * @param {Record<number, string>} [cmpMap=FALLBACK_CMP_NAMES] Mapa de nombres CMP.
 * @returns {string}
 */
function resolveCmpName(cmpIdOrRaw, cmpMap = FALLBACK_CMP_NAMES) {
    if (cmpIdOrRaw === null || cmpIdOrRaw === undefined || cmpIdOrRaw === '') {
        return 'No detectada';
    }

    if (typeof cmpIdOrRaw === 'number') {
        return cmpMap[cmpIdOrRaw] || `CMP #${cmpIdOrRaw}`;
    }

    const str = String(cmpIdOrRaw).trim();
    if (!str || /^no detectada$/i.test(str)) return 'No detectada';

    const legacyMatch = str.match(/^CMP_ID_(\d+)$/i) || str.match(/^CMP\s*#?\s*(\d+)$/i) || str.match(/^(\d+)$/);
    if (legacyMatch) {
        const id = parseInt(legacyMatch[1], 10);
        return cmpMap[id] || `CMP #${id}`;
    }

    return str;
}

/**
 * Carga la lista de CMPs desde red/caché con respaldo local seguro.
 * @param {object} [options]
 * @returns {Promise<Record<number, string>>}
 */
async function fetchCmpMap(options = {}) {
    try {
        const { data } = await fetchJsonWithCache(CMP_LIST_ENDPOINT, 'cmp-list.json', options);
        return buildCmpMap(data);
    } catch (err) {
        console.warn(`[CATALOGS] No se pudo cargar CMP list oficial (${err.message}). Usando mapa local de respaldo.`);
        return { ...FALLBACK_CMP_NAMES };
    }
}

/**
 * Carga la GVL v3 oficial (instancia GVL + JSON crudo + helper de URLs de privacidad).
 * @param {object} [options]
 * @returns {Promise<{gvl: GVL, rawGvl: object, getVendorPrivacyUrl: (vendorId: number|string) => string|null}>}
 */
async function fetchGvl(options = {}) {
    const { data: rawGvl } = await fetchJsonWithCache(GVL_ENDPOINT, 'vendor-list.json', options);
    const gvl = new GVL(rawGvl);
    return {
        gvl,
        rawGvl,
        getVendorPrivacyUrl: (vendorId) => getVendorPrivacyUrlFromRaw(rawGvl, vendorId)
    };
}

/**
 * Descarga (o lee desde caché de 24h) los catálogos oficiales IAB: GVL v3 y CMP List v2.
 * @param {object} [options]
 */
async function fetchCatalogs(options = {}) {
    const [gvlBundle, cmpMap] = await Promise.all([
        fetchGvl(options),
        fetchCmpMap(options)
    ]);

    return {
        ...gvlBundle,
        cmpMap
    };
}

/**
 * Lee solo la GVL desde caché local si existe (sin realizar llamadas de red).
 * @param {string} [cacheDir=CACHE_DIR]
 * @returns {object|null}
 */
function loadCachedRawGvl(cacheDir = CACHE_DIR) {
    return readStaleCache(path.join(cacheDir, 'vendor-list.json'));
}

module.exports = {
    GVL_ENDPOINT,
    CMP_LIST_ENDPOINT,
    FALLBACK_CMP_NAMES,
    buildCmpMap,
    resolveCmpName,
    getVendorPrivacyUrlFromRaw,
    fetchCmpMap,
    fetchGvl,
    fetchCatalogs,
    loadCachedRawGvl
};
