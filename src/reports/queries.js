/**
 * @fileoverview Consultas Cypher y cálculo de métricas derivadas para el panel forense.
 * Mantiene compatibilidad hacia atrás con grafos legacy (`r.cpm`, `CMP_ID_N`).
 */

const { resolveCmpName, FALLBACK_CMP_NAMES } = require('../intel/catalogs');
const { LEGAL_TIERS, getJurisdiction } = require('../intel/jurisdiction');

const PURPOSE_TRANSLATIONS = Object.freeze({
    'Store and/or access information on a device': 'Almacenar o acceder a información en un dispositivo',
    'Use limited data to select advertising': 'Usar datos limitados para seleccionar anuncios',
    'Create profiles for personalised advertising': 'Crear perfiles para publicidad personalizada',
    'Use profiles to select personalised advertising': 'Usar perfiles para seleccionar publicidad personalizada',
    'Create profiles to personalise content': 'Crear perfiles para personalizar contenidos',
    'Use profiles to select personalised content': 'Usar perfiles para seleccionar contenido personalizado',
    'Measure advertising performance': 'Medir el rendimiento de los anuncios',
    'Measure content performance': 'Medir el rendimiento del contenido',
    'Understand audiences through statistics or combinations of data from different sources': 'Comprender al público a través de estadísticas o combinaciones de datos',
    'Develop and improve services': 'Desarrollar y mejorar los servicios',
    'Use limited data to select content': 'Usar datos limitados para seleccionar contenido'
});

function translatePurpose(name) {
    if (!name) return 'Propósito no especificado';
    if (PURPOSE_TRANSLATIONS[name]) return PURPOSE_TRANSLATIONS[name];
    for (const [en, es] of Object.entries(PURPOSE_TRANSLATIONS)) {
        if (name.toLowerCase().includes(en.toLowerCase())) return es;
    }
    return name;
}

/**
 * Convierte de forma segura un entero Neo4j, número JS o null/undefined a number.
 */
function toNum(value, fallback = 0) {
    if (value === null || value === undefined) return fallback;
    if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
    if (typeof value.toNumber === 'function') return value.toNumber();
    const parsed = parseFloat(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * Calcula métricas agregadas y cobertura verificada de forma pura (testeable sin Neo4j).
 */
function computeDerivedMetrics({
    totalWebsites = 0,
    totalVendors = 0,
    totalBidders = 0,
    totalBids = 0,
    avgCpmEur = 0,
    maxCpmEur = 0,
    totalSyncs = 0,
    preConsentViolatingSites = 0,
    rejectViolatingSites = 0,
    brokers = [],
    bidders = [],
    websites = [],
    topPurposes = [],
    vendorPurposes = [],
    topVendors = [],
    cmpDistribution = [],
    transfers = []
} = {}) {
    const tierCounts = {
        [LEGAL_TIERS.EEE]: 0,
        [LEGAL_TIERS.ADEQUACY]: 0,
        [LEGAL_TIERS.DPF]: 0,
        [LEGAL_TIERS.NO_ADEQUACY]: 0,
        [LEGAL_TIERS.HIGH_RISK]: 0,
        [LEGAL_TIERS.UNKNOWN]: 0
    };

    const jurisdictionBreakdown = {};
    let totalVerifiedSyncs = 0;
    let totalNonEUVerifiedSyncs = 0;
    let totalEUSyncs = 0;
    let totalUnknownSyncs = 0;
    let totalTransfersWeight = 0;

    for (const transfer of transfers) {
        const count = toNum(transfer.count, 0);
        const jur = getJurisdiction(transfer.target);
        totalTransfersWeight += count;

        const tier = jur.legalTier || LEGAL_TIERS.UNKNOWN;
        tierCounts[tier] = (tierCounts[tier] || 0) + count;

        const breakdownKey = `${jur.country}::${tier}`;
        if (!jurisdictionBreakdown[breakdownKey]) {
            let displayCountry = jur.country;
            if (tier === LEGAL_TIERS.DPF) displayCountry = `${jur.country} (DPF)`;
            else if (tier === LEGAL_TIERS.NO_ADEQUACY) displayCountry = `${jur.country} (Sin DPF)`;
            jurisdictionBreakdown[breakdownKey] = {
                country: displayCountry,
                baseCountry: jur.country,
                flag: jur.flag,
                count: 0,
                legalTier: tier,
                nonEU: jur.nonEU
            };
        }
        jurisdictionBreakdown[breakdownKey].count += count;

        if (tier === LEGAL_TIERS.UNKNOWN) {
            totalUnknownSyncs += count;
        } else {
            totalVerifiedSyncs += count;
            if (tier === LEGAL_TIERS.EEE) {
                totalEUSyncs += count;
            } else {
                totalNonEUVerifiedSyncs += count;
            }
        }
    }

    const confirmedNonEUPercentage = totalVerifiedSyncs > 0
        ? ((totalNonEUVerifiedSyncs / totalVerifiedSyncs) * 100).toFixed(1)
        : '0.0';

    const verifiedCoveragePct = totalTransfersWeight > 0
        ? ((totalVerifiedSyncs / totalTransfersWeight) * 100).toFixed(1)
        : '0.0';

    const maxVendors = Math.max(...websites.map(w => w.vendorCount), 1);
    const maxBids = Math.max(...websites.map(w => w.bidCount), 1);
    const enrichedWebsites = websites.map(w => {
        const normV = w.vendorCount / maxVendors;
        const normB = w.bidCount / maxBids;
        return {
            ...w,
            riskScore: Math.min(100, Math.round((normV * 55) + (normB * 45)))
        };
    });

    const pctFloat = parseFloat(confirmedNonEUPercentage);
    const unguaranteedCount = tierCounts[LEGAL_TIERS.NO_ADEQUACY] + tierCounts[LEGAL_TIERS.HIGH_RISK];
    const unguaranteedPct = totalVerifiedSyncs > 0 ? (unguaranteedCount / totalVerifiedSyncs) * 100 : 0;
    const volumeFactor = totalVerifiedSyncs > 0 ? Math.min(1, Math.log10(totalVerifiedSyncs) / 5) : 0;
    const legalRiskIndex = totalVerifiedSyncs > 0
        ? Math.min(100, Math.round((unguaranteedPct * 0.7) + (pctFloat * 0.15) + (volumeFactor * 15)))
        : 0;

    const jurisdictionList = Object.values(jurisdictionBreakdown)
        .sort((a, b) => b.count - a.count);

    const safeAvgCpm = toNum(avgCpmEur, 0);
    const safeMaxCpm = toNum(maxCpmEur, 0);

    return {
        stats: {
            totalWebsites: toNum(totalWebsites),
            totalVendors: toNum(totalVendors),
            totalBidders: toNum(totalBidders),
            totalBids: toNum(totalBids),
            avgCpm: safeAvgCpm.toFixed(3),
            maxCpm: safeMaxCpm.toFixed(3),
            impressionCost: (safeAvgCpm / 1000).toFixed(5),
            totalSyncs: toNum(totalSyncs),
            nonEUPercentage: confirmedNonEUPercentage,
            totalNonEUSyncs: totalNonEUVerifiedSyncs,
            totalEUSyncs,
            totalUnknownSyncs,
            totalVerifiedSyncs,
            verifiedCoveragePct,
            preConsentViolatingSites: toNum(preConsentViolatingSites),
            rejectViolatingSites: toNum(rejectViolatingSites),
            legalRiskIndex,
            tierCounts
        },
        allBrokers: brokers,
        allBidders: bidders,
        allWebsites: enrichedWebsites,
        topPurposes,
        vendorPurposes,
        topVendors,
        cmpDistribution,
        jurisdictionList
    };
}

/**
 * Extrae y transforma todos los datos desde Neo4j para el dashboard.
 */
async function fetchDashboardMetrics(session, cmpMap = FALLBACK_CMP_NAMES) {
    const websitesRes = await session.run(`
        MATCH (w:Website)
        RETURN count(w) AS count,
               sum(CASE WHEN coalesce(w.preConsentTrackersCount, 0) > 0 THEN 1 ELSE 0 END) AS preConsentViolations,
               sum(CASE WHEN coalesce(w.rejectViolated, false) = true THEN 1 ELSE 0 END) AS rejectViolations
    `);
    const vendorsRes = await session.run(`MATCH (v:Vendor) RETURN count(v) AS count`);
    const biddersCountRes = await session.run(`MATCH (b:Bidder) RETURN count(b) AS count`);
    const bidsRes = await session.run(`
        MATCH ()-[b:RECEIVED_BID]->()
        RETURN coalesce(sum(coalesce(b.bidCount, 1)), 0) AS totalBids,
               coalesce(avg(coalesce(b.avgCpmEur, b.cpm, 0)), 0) AS avgCpm,
               coalesce(max(coalesce(b.maxCpmEur, b.cpm, 0)), 0) AS maxCpm
    `);
    const syncsRes = await session.run(`
        MATCH ()-[s:SHARES_DATA_WITH]->()
        RETURN coalesce(sum(coalesce(s.weight, 1)), 0) AS totalSyncs
    `);

    const brokersRes = await session.run(`
        MATCH (v1:Bidder)-[r:SHARES_DATA_WITH]->(v2:Bidder)
        RETURN v1.name AS seller, v2.name AS buyer, sum(coalesce(r.weight, 1)) AS count,
               coalesce(head(collect(r.evidenceType)), 'legacy') AS evidenceType
        ORDER BY count DESC
    `);
    const brokers = brokersRes.records.map(r => ({
        seller: r.get('seller'),
        buyer: r.get('buyer'),
        count: toNum(r.get('count')),
        evidenceType: r.get('evidenceType'),
        jurisdiction: getJurisdiction(r.get('buyer'))
    }));

    const biddersRes = await session.run(`
        MATCH (w:Website)-[r:RECEIVED_BID]->(b:Bidder)
        RETURN b.name AS bidder,
               sum(coalesce(r.bidCount, 1)) AS totalBids,
               max(coalesce(r.maxCpmEur, r.cpm, 0)) AS maxCpm,
               avg(coalesce(r.avgCpmEur, r.cpm, 0)) AS avgCpm
        ORDER BY totalBids DESC
    `);
    const bidders = biddersRes.records.map(r => ({
        bidder: r.get('bidder'),
        totalBids: toNum(r.get('totalBids')),
        maxCpm: toNum(r.get('maxCpm')).toFixed(3),
        avgCpm: toNum(r.get('avgCpm')).toFixed(3),
        jurisdiction: getJurisdiction(r.get('bidder'))
    }));

    const sitesListRes = await session.run(`
        MATCH (w:Website)
        OPTIONAL MATCH (w)-[:USES_CMP]->(c:CMP)
        OPTIONAL MATCH (w)-[:AUTHORIZES_DATA_FLOW]->(v:Vendor)
        OPTIONAL MATCH (w)-[:RECEIVED_BID]->(b:Bidder)
        RETURN w.domain AS domain,
               coalesce(c.name, 'No detectada') AS cmp,
               coalesce(w.preConsentTrackersCount, 0) AS preConsentCount,
               coalesce(w.rejectViolated, false) AS rejectViolated,
               count(DISTINCT v) AS vendorCount,
               count(DISTINCT b) AS bidCount
        ORDER BY vendorCount DESC
    `);
    const websites = sitesListRes.records.map(r => ({
        domain: r.get('domain'),
        cmp: resolveCmpName(r.get('cmp'), cmpMap),
        preConsentCount: toNum(r.get('preConsentCount')),
        rejectViolated: Boolean(r.get('rejectViolated')),
        vendorCount: toNum(r.get('vendorCount')),
        bidCount: toNum(r.get('bidCount'))
    }));

    const purposesRes = await session.run(`
        MATCH (w:Website)-[:CONSENTS_TO_PURPOSE]->(p:Purpose)
        RETURN p.name AS purpose, count(w) AS count
        ORDER BY count DESC
    `);
    const topPurposes = purposesRes.records.map(r => ({
        purpose: translatePurpose(r.get('purpose')),
        count: toNum(r.get('count'))
    }));

    const vendorPurposesRes = await session.run(`
        MATCH (v:Vendor)-[:DECLARES_PURPOSE]->(p:Purpose)
        RETURN p.name AS purpose, count(DISTINCT v) AS vendorCount
        ORDER BY vendorCount DESC
    `);
    const vendorPurposes = vendorPurposesRes.records.map(r => ({
        purpose: translatePurpose(r.get('purpose')),
        vendorCount: toNum(r.get('vendorCount'))
    }));

    const topVendorsRes = await session.run(`
        MATCH (w:Website)-[:AUTHORIZES_DATA_FLOW]->(v:Vendor)
        RETURN v.name AS vendor, count(DISTINCT w) AS appearances
        ORDER BY appearances DESC
        LIMIT 15
    `);
    const topVendors = topVendorsRes.records.map(r => ({
        vendor: r.get('vendor'),
        appearances: toNum(r.get('appearances'))
    }));

    const cmpDistRes = await session.run(`
        MATCH (w:Website)-[:USES_CMP]->(c:CMP)
        RETURN c.name AS cmp, count(w) AS siteCount
        ORDER BY siteCount DESC
    `);
    // Agrupar CMPs si alguna legacy y otra resuelta comparten nombre
    const cmpCounts = new Map();
    for (const r of cmpDistRes.records) {
        const resolved = resolveCmpName(r.get('cmp'), cmpMap);
        cmpCounts.set(resolved, (cmpCounts.get(resolved) || 0) + toNum(r.get('siteCount')));
    }
    const cmpDistribution = Array.from(cmpCounts.entries())
        .map(([cmp, siteCount]) => ({ cmp, siteCount }))
        .sort((a, b) => b.siteCount - a.siteCount);

    const transfersRes = await session.run(`
        MATCH (v1:Bidder)-[r:SHARES_DATA_WITH]->(v2:Bidder)
        RETURN v2.name AS target, sum(coalesce(r.weight, 1)) AS count
    `);
    const transfers = transfersRes.records.map(r => ({
        target: r.get('target'),
        count: toNum(r.get('count'))
    }));

    const wRec = websitesRes.records[0];
    const bRec = bidsRes.records[0];

    return computeDerivedMetrics({
        totalWebsites: wRec ? toNum(wRec.get('count')) : 0,
        preConsentViolatingSites: wRec ? toNum(wRec.get('preConsentViolations')) : 0,
        rejectViolatingSites: wRec ? toNum(wRec.get('rejectViolations')) : 0,
        totalVendors: vendorsRes.records[0] ? toNum(vendorsRes.records[0].get('count')) : 0,
        totalBidders: biddersCountRes.records[0] ? toNum(biddersCountRes.records[0].get('count')) : 0,
        totalBids: bRec ? toNum(bRec.get('totalBids')) : 0,
        avgCpmEur: bRec ? toNum(bRec.get('avgCpm')) : 0,
        maxCpmEur: bRec ? toNum(bRec.get('maxCpm')) : 0,
        totalSyncs: syncsRes.records[0] ? toNum(syncsRes.records[0].get('totalSyncs')) : 0,
        brokers,
        bidders,
        websites,
        topPurposes,
        vendorPurposes,
        topVendors,
        cmpDistribution,
        transfers
    });
}

module.exports = {
    PURPOSE_TRANSLATIONS,
    translatePurpose,
    toNum,
    computeDerivedMetrics,
    fetchDashboardMetrics
};
