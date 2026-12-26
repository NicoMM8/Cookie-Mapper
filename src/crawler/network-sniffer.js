/**
 * @fileoverview Motor forense de análisis de tráfico de red para Cookie-Mapper.
 *
 * Cambios metodológicos v2.0:
 * - Resolución real de eTLD+1 mediante `tldts` (Public Suffix List).
 * - Filtrado estricto de falsos positivos: excluye CDNs, fuentes, vídeo y CMPs.
 * - Exige señal forense explícita (redirección 30x con AdTech/UID o parámetro
 *   de sincronización con AdTech conocido) antes de registrar aristas `syncGraph`.
 * - Deduplicación por página con contador `count` y tipo de evidencia (`evidenceType`).
 * - Seguimiento de fases de consentimiento (`pre_consent`, `post_reject`, `post_accept`).
 * - Normalización de pujas RTB (Prebid.js) a EUR conservando moneda e importe original.
 */

const { getDomain } = require('tldts');
const {
    NON_ADTECH_INFRA_DOMAINS,
    KNOWN_ADTECH_DOMAINS,
    FX_TO_EUR
} = require('../data/adtech-domains');

const SYNC_URL_REGEX = /(?:sync|match|usersync|setuid|getuid|uid=|uuid=|userid=|google_gid=|buyeruid=|gdpr_consent=|id5=|pixel|bounce)/i;
const STRICT_SYNC_PARAM_REGEX = /(?:[?&](?:uid|uuid|userid|google_gid|buyeruid|gdpr_consent|id5)=|usersync|setuid|getuid|match)/i;
const VALID_PHASES = new Set(['pre_consent', 'post_reject', 'post_accept']);

/**
 * Devuelve el dominio registrable (eTLD+1) usando la Public Suffix List.
 * @param {string} hostnameOrUrl Hostname o URL completa.
 * @returns {string}
 */
function getRootDomain(hostnameOrUrl) {
    if (!hostnameOrUrl) return '';
    try {
        const domain = getDomain(String(hostnameOrUrl).trim(), { allowPrivateDomains: false });
        if (domain) return domain.toLowerCase();
    } catch {
        // Fallback abajo
    }

    try {
        const host = new URL(hostnameOrUrl).hostname.toLowerCase().replace(/^www\./, '');
        return host;
    } catch {
        return String(hostnameOrUrl).toLowerCase().trim().replace(/^www\./, '');
    }
}

/**
 * Convierte un importe CPM desde su divisa original a EUR aproximado.
 * @param {number} amount Importe numérico.
 * @param {string} currency Código ISO-4217 (ej. USD, EUR, GBP).
 * @returns {number}
 */
function convertToEur(amount, currency = 'USD') {
    const numeric = Number.isFinite(amount) ? amount : parseFloat(amount) || 0;
    const code = String(currency || 'USD').toUpperCase().trim();
    const rate = Object.prototype.hasOwnProperty.call(FX_TO_EUR, code) ? FX_TO_EUR[code] : FX_TO_EUR.USD;
    return parseFloat((numeric * rate).toFixed(4));
}

/**
 * Determina si una URL contiene señales de sincronización de identificadores.
 * @param {string} urlStr URL completa.
 * @param {boolean} [strict=false] Si es true, exige parámetros explícitos de UID/sync.
 * @returns {boolean}
 */
function hasSyncSignal(urlStr, strict = false) {
    if (!urlStr) return false;
    return strict ? STRICT_SYNC_PARAM_REGEX.test(urlStr) : SYNC_URL_REGEX.test(urlStr);
}

function isNonAdTechInfra(rootDomain) {
    return NON_ADTECH_INFRA_DOMAINS.has(rootDomain);
}

function isKnownAdTech(rootDomain) {
    return KNOWN_ADTECH_DOMAINS.has(rootDomain);
}

class NetworkSniffer {
    constructor(page, targetUrl) {
        this.page = page;
        this.targetUrl = targetUrl;
        this.mainDomain = getRootDomain(targetUrl);

        this.phase = 'pre_consent';
        this.bids = [];
        this.syncRequests = 0;
        this.syncEdgeMap = new Map();

        this.preConsentAdTechDomains = new Set();
        this.preConsentSyncCount = 0;
        this.postActionAdTechDomains = new Set();
        this.postActionSyncCount = 0;

        this._setupListeners();
    }

    /**
     * Cambia la fase actual de auditoría para separar tráfico previo al consentimiento
     * del tráfico posterior a aceptar o rechazar.
     * @param {'pre_consent'|'post_reject'|'post_accept'} phase
     */
    setPhase(phase) {
        if (VALID_PHASES.has(phase)) {
            this.phase = phase;
        }
    }

    _getRootDomain(hostnameOrUrl) {
        return getRootDomain(hostnameOrUrl);
    }

    _recordAdTechContact(domain) {
        if (!domain || domain === this.mainDomain || !isKnownAdTech(domain)) return;
        if (this.phase === 'pre_consent') {
            this.preConsentAdTechDomains.add(domain);
        } else {
            this.postActionAdTechDomains.add(domain);
        }
    }

    _recordSyncHit() {
        this.syncRequests++;
        if (this.phase === 'pre_consent') {
            this.preConsentSyncCount++;
        } else {
            this.postActionSyncCount++;
        }
    }

    _processSyncEdge(sourceUrlStr, targetUrlStr, evidenceType) {
        try {
            const sourceUrl = new URL(sourceUrlStr);
            const targetUrl = new URL(targetUrlStr);

            if (sourceUrl.protocol !== 'https:' && sourceUrl.protocol !== 'http:') return false;
            if (targetUrl.protocol !== 'https:' && targetUrl.protocol !== 'http:') return false;

            const sourceDomain = getRootDomain(sourceUrl.hostname);
            const targetDomain = getRootDomain(targetUrl.hostname);

            if (!sourceDomain || !targetDomain) return false;
            if (sourceDomain === targetDomain) return false;
            if (sourceDomain === this.mainDomain || targetDomain === this.mainDomain) return false;
            if (isNonAdTechInfra(sourceDomain) || isNonAdTechInfra(targetDomain)) return false;

            const involvesAdTech = isKnownAdTech(sourceDomain) || isKnownAdTech(targetDomain);

            if (evidenceType === 'redirect_30x') {
                const urlHasSignal = hasSyncSignal(sourceUrlStr, false) || hasSyncSignal(targetUrlStr, false);
                if (!involvesAdTech && !urlHasSignal) return false;
            } else if (evidenceType === 'referer_uid_param') {
                if (!involvesAdTech || !hasSyncSignal(targetUrlStr, true)) return false;
            } else {
                return false;
            }

            const key = `${sourceDomain}->${targetDomain}`;
            const existing = this.syncEdgeMap.get(key);
            if (existing) {
                existing.count += 1;
                if (evidenceType === 'redirect_30x') {
                    existing.evidenceType = 'redirect_30x';
                }
            } else {
                this.syncEdgeMap.set(key, {
                    source: sourceDomain,
                    target: targetDomain,
                    count: 1,
                    evidenceType
                });
            }

            this._recordSyncHit();
            return true;
        } catch {
            // Ignorar URLs malformadas
            return false;
        }
    }

    _setupListeners() {
        if (!this.page || typeof this.page.on !== 'function') return;

        this.page.on('request', request => {
            const reqUrl = request.url();
            const targetRoot = getRootDomain(reqUrl);
            this._recordAdTechContact(targetRoot);

            const headers = request.headers();
            let recordedEdge = false;
            if (headers && headers.referer) {
                recordedEdge = this._processSyncEdge(headers.referer, reqUrl, 'referer_uid_param');
            }

            if (!recordedEdge && isKnownAdTech(targetRoot) && hasSyncSignal(reqUrl, true)) {
                this._recordSyncHit();
            }
        });

        this.page.on('response', response => {
            const status = response.status();
            if (status < 300 || status > 308) return;

            const headers = response.headers();
            if (!headers || !headers.location) return;

            try {
                const targetUrl = new URL(headers.location, response.url()).href;
                this._recordAdTechContact(getRootDomain(response.url()));
                this._recordAdTechContact(getRootDomain(targetUrl));
                this._processSyncEdge(response.url(), targetUrl, 'redirect_30x');
            } catch {
                // Ignorar redirecciones relativas o absolutas inválidas
            }
        });
    }

    /**
     * Extrae pujas RTB desde `window.pbjs` esperando de forma condicionada
     * en lugar de bloquear un tiempo fijo de 10s en cada dominio.
     *
     * @param {{maxWaitMs?: number}} [options]
     * @returns {Promise<Array>}
     */
    async extractBids({ maxWaitMs = 4000 } = {}) {
        try {
            const pbjsReady = await this.page.waitForFunction(
                () => typeof window.pbjs !== 'undefined' && typeof window.pbjs.getBidResponses === 'function',
                null,
                { timeout: maxWaitMs, polling: 250 }
            ).then(() => true).catch(() => false);

            if (!pbjsReady) {
                return [];
            }

            // Pequeño margen para que terminen de resolverse las pujas asíncronas activas
            await this.page.waitForTimeout(800);

            const prebidData = await this.page.evaluate(() => {
                if (typeof window.pbjs === 'undefined' || typeof window.pbjs.getBidResponses !== 'function') {
                    return null;
                }

                const responses = window.pbjs.getBidResponses();
                if (!responses || typeof responses !== 'object') return null;

                return Object.values(responses).flatMap(adUnit =>
                    ((adUnit && adUnit.bids) || []).map(bid => ({
                        bidder: bid.bidderCode || bid.bidder || 'Unknown',
                        cpm: parseFloat(bid.cpm) || 0.0,
                        currency: String(bid.currency || 'USD').toUpperCase(),
                        timeToRespondMs: Number(bid.timeToRespond) || 0
                    }))
                );
            });

            if (Array.isArray(prebidData) && prebidData.length > 0) {
                this.bids = prebidData.map(bid => ({
                    bidder: bid.bidder,
                    originalCpm: bid.cpm,
                    currency: bid.currency,
                    cpmEur: convertToEur(bid.cpm, bid.currency),
                    cpm: convertToEur(bid.cpm, bid.currency),
                    timeToRespondMs: bid.timeToRespondMs
                }));
            }

            return this.bids;
        } catch (err) {
            console.error(`[NetworkSniffer] Prebid extraction failed: ${err.message}`);
            return [];
        }
    }

    getReport() {
        return {
            rtbBids: this.bids,
            syncRequestsDetected: this.syncRequests,
            syncGraph: Array.from(this.syncEdgeMap.values()),
            preConsentAdTechDomains: Array.from(this.preConsentAdTechDomains).sort(),
            preConsentSyncCount: this.preConsentSyncCount,
            postActionAdTechDomains: Array.from(this.postActionAdTechDomains).sort(),
            postActionSyncCount: this.postActionSyncCount
        };
    }
}

module.exports = NetworkSniffer;
module.exports.getRootDomain = getRootDomain;
module.exports.convertToEur = convertToEur;
module.exports.hasSyncSignal = hasSyncSignal;
module.exports.isNonAdTechInfra = isNonAdTechInfra;
module.exports.isKnownAdTech = isKnownAdTech;
