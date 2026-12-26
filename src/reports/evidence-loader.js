/**
 * @fileoverview Cargador offline de evidencias (`evidence/*.json`) para generar
 * el Dashboard y las cartas RGPD sin necesitar una instancia Neo4j activa.
 *
 * Aplica filtrado retroactivo sobre `syncGraph` de capturas legacy para eliminar
 * falsos positivos de CDNs, fuentes, vídeo y CMPs.
 */

const fs = require('fs');
const path = require('path');

const { extractConsentPayloadData, aggregateBidsByBidder } = require('../mapper/graph-builder');
const { getRootDomain, convertToEur, isNonAdTechInfra, isKnownAdTech } = require('../crawler/network-sniffer');
const { resolveCmpName, FALLBACK_CMP_NAMES } = require('../intel/catalogs');
const { getJurisdiction } = require('../intel/jurisdiction');
const { computeDerivedMetrics, translatePurpose } = require('./queries');

const DEFAULT_EVIDENCE_DIR = path.join(__dirname, '../../evidence');

/**
 * Filtra y normaliza una arista `syncGraph` (moderna o legacy).
 * Devuelve `{ source, target, count, evidenceType }` o `null` si es ruido CDN/no-AdTech.
 */
function filterLegacySyncEdge(edge, mainDomain) {
    if (!edge || !edge.source || !edge.target) return null;

    const source = getRootDomain(edge.source);
    const target = getRootDomain(edge.target);
    const rootMain = getRootDomain(mainDomain);

    if (!source || !target) return null;
    if (source === target) return null;
    if (rootMain && (source === rootMain || target === rootMain)) return null;
    if (isNonAdTechInfra(source) || isNonAdTechInfra(target)) return null;

    const hasModernEvidence = edge.evidenceType === 'redirect_30x' || edge.evidenceType === 'referer_uid_param';
    if (!hasModernEvidence && !isKnownAdTech(source) && !isKnownAdTech(target)) {
        return null;
    }

    const count = Number(edge.count) > 0 ? Number(edge.count) : 1;
    return {
        source,
        target,
        count,
        evidenceType: edge.evidenceType || 'legacy_filtered'
    };
}

/**
 * Lee y agrega los manifiestos `.json` de `evidenceDir`, devolviendo un objeto
 * compatible con `buildHtmlDashboard(data)` y una lista de `vendors` para RGPD.
 */
function loadFromEvidenceDir(evidenceDir = DEFAULT_EVIDENCE_DIR, { gvl = null, cmpMap = FALLBACK_CMP_NAMES } = {}) {
    if (!fs.existsSync(evidenceDir)) {
        return {
            ...computeDerivedMetrics({}),
            vendorsForRgpd: [],
            meta: { source: 'evidence', filesProcessed: 0, filesSkipped: 0, filteredNoiseEdges: 0 }
        };
    }

    const jsonFiles = fs.readdirSync(evidenceDir)
        .filter(f => f.endsWith('.json'))
        .sort();

    const websiteMap = new Map();
    const vendorMap = new Map(); // id -> { id, name, policyUrl, sites: Set }
    const bidderNodes = new Set();
    const bidderStats = new Map(); // bidder -> { totalBids, maxCpmEur, sumCpmEur }
    const brokerEdgeMap = new Map(); // "src->dst" -> { seller, buyer, count, evidenceType }
    const purposeWebMap = new Map(); // translated -> Set(domain)
    const vendorPurposeMap = new Map(); // translated -> Set(vendorId)
    const cmpCountMap = new Map(); // cmpName -> Set(domain)

    let filesProcessed = 0;
    let filesSkipped = 0;
    let filteredNoiseEdges = 0;
    let preConsentViolatingSites = 0;
    let rejectViolatingSites = 0;
    let totalBids = 0;
    let sumBidCpmEur = 0;
    let maxBidCpmEur = 0;
    let totalSyncs = 0;

    for (const filename of jsonFiles) {
        let manifest;
        try {
            manifest = JSON.parse(fs.readFileSync(path.join(evidenceDir, filename), 'utf8'));
        } catch {
            filesSkipped++;
            continue;
        }

        const url = manifest.url || '';
        const domain = getRootDomain(url) || url || filename;
        if (!websiteMap.has(domain)) {
            websiteMap.set(domain, {
                domain,
                cmp: 'No detectada',
                vendorIds: new Set(),
                bidderCodes: new Set(),
                preConsentCount: 0,
                rejectViolated: false
            });
        }
        const siteEntry = websiteMap.get(domain);
        const ni = manifest.networkIntelligence || {};

        if (Array.isArray(ni.preConsentAdTechDomains) && ni.preConsentAdTechDomains.length > 0) {
            siteEntry.preConsentCount = Math.max(siteEntry.preConsentCount, ni.preConsentAdTechDomains.length);
        }
        if (manifest.rejectViolated === true) {
            siteEntry.rejectViolated = true;
        }

        if (manifest.tcString && gvl) {
            try {
                const consent = extractConsentPayloadData(manifest.tcString, gvl, cmpMap);
                const resolvedCmp = resolveCmpName(consent.cmpName || consent.cmpId, cmpMap);
                siteEntry.cmp = resolvedCmp;

                if (!cmpCountMap.has(resolvedCmp)) cmpCountMap.set(resolvedCmp, new Set());
                cmpCountMap.get(resolvedCmp).add(domain);

                for (const v of consent.vendorsData) {
                    siteEntry.vendorIds.add(v.id);
                    if (!vendorMap.has(v.id)) {
                        vendorMap.set(v.id, {
                            id: v.id,
                            name: v.name,
                            policyUrl: v.policyUrl || '',
                            sites: new Set()
                        });
                    } else if (!vendorMap.get(v.id).policyUrl && v.policyUrl) {
                        vendorMap.get(v.id).policyUrl = v.policyUrl;
                    }
                    vendorMap.get(v.id).sites.add(domain);
                }

                for (const p of consent.consentedPurposesData) {
                    const label = translatePurpose(p.name);
                    if (!purposeWebMap.has(label)) purposeWebMap.set(label, new Set());
                    purposeWebMap.get(label).add(domain);
                }

                for (const vp of consent.vendorPurposesData) {
                    const label = translatePurpose(vp.purposeName);
                    if (!vendorPurposeMap.has(label)) vendorPurposeMap.set(label, new Set());
                    vendorPurposeMap.get(label).add(vp.vendorId);
                }
            } catch {
                // Ignorar TCString corrupto sin abortar todo el lote
            }
        }

        // Pujas RTB normalizadas a EUR
        const rawBids = Array.isArray(ni.rtbBids) ? ni.rtbBids : [];
        if (rawBids.length > 0) {
            const aggBids = aggregateBidsByBidder(rawBids);
            for (const ab of aggBids) {
                siteEntry.bidderCodes.add(ab.bidder);
                bidderNodes.add(ab.bidder);
                totalBids += ab.bidCount;
                sumBidCpmEur += ab.avgCpmEur * ab.bidCount;
                if (ab.maxCpmEur > maxBidCpmEur) maxBidCpmEur = ab.maxCpmEur;

                const cur = bidderStats.get(ab.bidder) || { totalBids: 0, maxCpmEur: 0, sumCpmEur: 0 };
                cur.totalBids += ab.bidCount;
                cur.sumCpmEur += ab.avgCpmEur * ab.bidCount;
                if (ab.maxCpmEur > cur.maxCpmEur) cur.maxCpmEur = ab.maxCpmEur;
                bidderStats.set(ab.bidder, cur);
            }
        }

        // SyncGraph con filtrado retroactivo de ruido CDN
        const rawSyncs = Array.isArray(ni.syncGraph) ? ni.syncGraph : [];
        for (const edge of rawSyncs) {
            const clean = filterLegacySyncEdge(edge, domain);
            if (!clean) {
                filteredNoiseEdges += (Number(edge?.count) > 0 ? Number(edge.count) : 1);
                continue;
            }

            bidderNodes.add(clean.source);
            bidderNodes.add(clean.target);
            totalSyncs += clean.count;

            const key = `${clean.source}->${clean.target}`;
            const existing = brokerEdgeMap.get(key);
            if (existing) {
                existing.count += clean.count;
                if (clean.evidenceType === 'redirect_30x') existing.evidenceType = 'redirect_30x';
            } else {
                brokerEdgeMap.set(key, {
                    seller: clean.source,
                    buyer: clean.target,
                    count: clean.count,
                    evidenceType: clean.evidenceType
                });
            }
        }

        filesProcessed++;
    }

    const websites = Array.from(websiteMap.values()).map(s => {
        if (s.preConsentCount > 0) preConsentViolatingSites++;
        if (s.rejectViolated) rejectViolatingSites++;
        return {
            domain: s.domain,
            cmp: s.cmp,
            preConsentCount: s.preConsentCount,
            rejectViolated: s.rejectViolated,
            vendorCount: s.vendorIds.size,
            bidCount: s.bidderCodes.size
        };
    }).sort((a, b) => b.vendorCount - a.vendorCount);

    const brokers = Array.from(brokerEdgeMap.values())
        .map(b => ({ ...b, jurisdiction: getJurisdiction(b.buyer) }))
        .sort((a, b) => b.count - a.count);

    const bidders = Array.from(bidderStats.entries())
        .map(([bidder, st]) => ({
            bidder,
            totalBids: st.totalBids,
            maxCpm: st.maxCpmEur.toFixed(3),
            avgCpm: (st.totalBids > 0 ? st.sumCpmEur / st.totalBids : 0).toFixed(3),
            jurisdiction: getJurisdiction(bidder)
        }))
        .sort((a, b) => b.totalBids - a.totalBids);

    const transferMap = new Map();
    for (const b of brokers) {
        transferMap.set(b.buyer, (transferMap.get(b.buyer) || 0) + b.count);
    }
    const transfers = Array.from(transferMap.entries()).map(([target, count]) => ({ target, count }));

    const topPurposes = Array.from(purposeWebMap.entries())
        .map(([purpose, set]) => ({ purpose, count: set.size }))
        .sort((a, b) => b.count - a.count);

    const vendorPurposes = Array.from(vendorPurposeMap.entries())
        .map(([purpose, set]) => ({ purpose, vendorCount: set.size }))
        .sort((a, b) => b.vendorCount - a.vendorCount);

    const topVendors = Array.from(vendorMap.values())
        .map(v => ({ vendor: v.name, appearances: v.sites.size }))
        .sort((a, b) => b.appearances - a.appearances)
        .slice(0, 15);

    const cmpDistribution = Array.from(cmpCountMap.entries())
        .map(([cmp, set]) => ({ cmp, siteCount: set.size }))
        .sort((a, b) => b.siteCount - a.siteCount);

    const vendorsForRgpd = Array.from(vendorMap.values())
        .map(v => ({
            id: v.id,
            name: v.name,
            policyUrl: v.policyUrl,
            sites: Array.from(v.sites).sort()
        }))
        .sort((a, b) => a.name.localeCompare(b.name, 'es'));

    const derived = computeDerivedMetrics({
        totalWebsites: websites.length,
        totalVendors: vendorMap.size,
        totalBidders: bidderNodes.size,
        totalBids,
        avgCpmEur: totalBids > 0 ? sumBidCpmEur / totalBids : 0,
        maxCpmEur: maxBidCpmEur,
        totalSyncs,
        preConsentViolatingSites,
        rejectViolatingSites,
        brokers,
        bidders,
        websites,
        topPurposes,
        vendorPurposes,
        topVendors,
        cmpDistribution,
        transfers
    });

    return {
        ...derived,
        vendorsForRgpd,
        meta: {
            source: 'evidence',
            filesProcessed,
            filesSkipped,
            filteredNoiseEdges
        }
    };
}

function loadMetricsFromEvidenceDir(evidenceDir, options) {
    return loadFromEvidenceDir(evidenceDir, options);
}

module.exports = {
    DEFAULT_EVIDENCE_DIR,
    filterLegacySyncEdge,
    loadFromEvidenceDir,
    loadMetricsFromEvidenceDir
};
