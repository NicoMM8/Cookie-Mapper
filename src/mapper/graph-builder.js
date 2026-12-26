/**
 * @fileoverview Constructor topológico de grafos en Neo4j para Cookie-Mapper v2.0.
 *
 * - Relanza errores en lugar de silenciarlos.
 * - Resuelve nombres reales de CMP mediante `cmpMap` (IAB CMP List).
 * - Almacena `policyUrl` de cada vendor desde la GVL v3.
 * - Agrega pujas RTB por (Website, Bidder) en EUR para no perder pujas ni mezclar divisas.
 * - Acumula aristas `SHARES_DATA_WITH` deduplicadas con `weight` y `evidenceType`.
 */

const neo4jClient = require('../db/neo4j-client');
const { TCString } = require('@iabtechlabtcf/core');
const { resolveCmpName, getVendorPrivacyUrlFromRaw, FALLBACK_CMP_NAMES } = require('../intel/catalogs');
const { convertToEur } = require('../crawler/network-sniffer');

/**
 * Extrae y estructura los datos de consentimiento de un TCString decodificado.
 * Función pura y testeable.
 *
 * @param {string} tcStringPayload TCString en Base64Url.
 * @param {object} gvl Instancia o JSON crudo de GVL v3.
 * @param {Record<number, string>} [cmpMap=FALLBACK_CMP_NAMES] Mapa de nombres CMP.
 */
function extractConsentPayloadData(tcStringPayload, gvl, cmpMap = FALLBACK_CMP_NAMES) {
    const decodedModel = TCString.decode(tcStringPayload);
    const maxVendorId = decodedModel.vendorConsents.maxId || 3000;
    const vendorsData = [];
    const vendorPurposesData = [];
    const consentedPurposesData = [];

    for (let id = 1; id <= maxVendorId; id++) {
        if (decodedModel.vendorConsents.has(id)) {
            const vendor = gvl?.vendors?.[id];
            const policyUrl = getVendorPrivacyUrlFromRaw(gvl, id);
            vendorsData.push({
                id,
                name: vendor?.name || `Unknown Vendor (${id})`,
                policyUrl: policyUrl || ''
            });

            if (Array.isArray(vendor?.purposes)) {
                vendor.purposes.forEach(pId => {
                    vendorPurposesData.push({
                        vendorId: id,
                        purposeId: pId,
                        purposeName: gvl?.purposes?.[pId]?.name || `Purpose ${pId}`
                    });
                });
            }
        }
    }

    for (let pId = 1; pId <= 24; pId++) {
        if (decodedModel.purposeConsents.has(pId)) {
            consentedPurposesData.push({
                id: pId,
                name: gvl?.purposes?.[pId]?.name || `Purpose ${pId}`
            });
        }
    }

    const cmpId = decodedModel.cmpId;
    return {
        cmpId,
        cmpName: resolveCmpName(cmpId, cmpMap),
        policyVersion: decodedModel.policyVersion,
        vendorsData,
        vendorPurposesData,
        consentedPurposesData
    };
}

/**
 * Agrega pujas RTB por bidder normalizadas a EUR para evitar sobrescritura en Neo4j.
 * @param {Array} rtbBids Lista de pujas crudas del sniffer.
 * @returns {Array<{bidder: string, bidCount: number, maxCpmEur: number, avgCpmEur: number, currency: string}>}
 */
function aggregateBidsByBidder(rtbBids) {
    if (!Array.isArray(rtbBids) || rtbBids.length === 0) return [];
    const map = new Map();

    for (const bid of rtbBids) {
        const bidder = String(bid?.bidder || 'Unknown').trim();
        const cpmEur = typeof bid?.cpmEur === 'number'
            ? bid.cpmEur
            : convertToEur(bid?.cpm || 0, bid?.currency || 'USD');

        const existing = map.get(bidder);
        if (existing) {
            existing.bidCount += 1;
            existing.sumCpmEur += cpmEur;
            if (cpmEur > existing.maxCpmEur) existing.maxCpmEur = cpmEur;
        } else {
            map.set(bidder, {
                bidder,
                bidCount: 1,
                sumCpmEur: cpmEur,
                maxCpmEur: cpmEur,
                currency: 'EUR'
            });
        }
    }

    return Array.from(map.values()).map(entry => ({
        bidder: entry.bidder,
        bidCount: entry.bidCount,
        maxCpmEur: parseFloat(entry.maxCpmEur.toFixed(4)),
        avgCpmEur: parseFloat((entry.sumCpmEur / entry.bidCount).toFixed(4)),
        currency: 'EUR'
    }));
}

/**
 * Persiste el grafo de consentimiento, RTB y cookie syncing en Neo4j.
 * Relanza cualquier error para que el auditor no contabilice falsos éxitos.
 */
async function persistConsentGraph(
    targetUrl,
    tcStringPayload,
    gvl,
    networkIntelligence = null,
    cmpMap = FALLBACK_CMP_NAMES,
    auditMeta = {}
) {
    const driver = neo4jClient.getDriver();
    const session = driver.session();

    try {
        const consent = extractConsentPayloadData(tcStringPayload, gvl, cmpMap);

        let domain = targetUrl;
        try {
            domain = new URL(targetUrl).hostname.replace(/^www\./, '');
        } catch {
            // Mantener valor original si no es URL parseable
        }

        const bidsData = aggregateBidsByBidder(networkIntelligence?.rtbBids);
        const syncsData = Array.isArray(networkIntelligence?.syncGraph)
            ? networkIntelligence.syncGraph.map(edge => ({
                source: edge.source,
                target: edge.target,
                count: Number(edge.count) > 0 ? Number(edge.count) : 1,
                evidenceType: edge.evidenceType || 'unknown'
            }))
            : [];

        const preConsentTrackersCount = Number(auditMeta.preConsentTrackersCount) || 0;
        const preConsentSyncCount = Number(auditMeta.preConsentSyncCount) || 0;
        const rejectViolated = Boolean(auditMeta.rejectViolated);
        const auditMode = auditMeta.auditMode || 'accept';
        const harHash = auditMeta.harHash || '';

        await session.executeWrite(async tx => {
            await tx.run(`
                MERGE (w:Website { domain: $domain })
                ON CREATE SET w.url = $url, w.firstScanned = timestamp()
                SET w.lastScanned = timestamp(),
                    w.lastAuditMode = $auditMode,
                    w.harHash = $harHash,
                    w.preConsentTrackersCount = $preConsentTrackersCount,
                    w.preConsentSyncCount = $preConsentSyncCount,
                    w.rejectViolated = $rejectViolated

                MERGE (c:CMP { id: $cmpId })
                SET c.name = $cmpName

                MERGE (w)-[:USES_CMP]->(c)
            `, {
                domain,
                url: targetUrl,
                cmpId: consent.cmpId,
                cmpName: consent.cmpName,
                auditMode,
                harHash,
                preConsentTrackersCount,
                preConsentSyncCount,
                rejectViolated
            });

            if (consent.vendorsData.length) {
                await tx.run(`
                    MATCH (w:Website { domain: $domain })
                    UNWIND $vendors AS vData
                    MERGE (v:Vendor { iabId: vData.id })
                    SET v.name = vData.name,
                        v.policyUrl = CASE WHEN vData.policyUrl <> '' THEN vData.policyUrl ELSE coalesce(v.policyUrl, '') END
                    MERGE (w)-[r:AUTHORIZES_DATA_FLOW]->(v)
                    ON CREATE SET r.timestamp = timestamp()
                `, { domain, vendors: consent.vendorsData });
            }

            if (consent.consentedPurposesData.length) {
                await tx.run(`
                    MATCH (w:Website { domain: $domain })
                    UNWIND $purposes AS pData
                    MERGE (p:Purpose { id: pData.id })
                    SET p.name = pData.name
                    MERGE (w)-[:CONSENTS_TO_PURPOSE]->(p)
                `, { domain, purposes: consent.consentedPurposesData });
            }

            if (consent.vendorPurposesData.length) {
                await tx.run(`
                    UNWIND $vendorPurposes AS vpData
                    MATCH (v:Vendor { iabId: vpData.vendorId })
                    MERGE (p:Purpose { id: vpData.purposeId })
                    SET p.name = vpData.purposeName
                    MERGE (v)-[:DECLARES_PURPOSE]->(p)
                `, { vendorPurposes: consent.vendorPurposesData });
            }

            if (bidsData.length) {
                await tx.run(`
                    MATCH (w:Website { domain: $domain })
                    UNWIND $bids AS bid
                    MERGE (b:Bidder { code: bid.bidder })
                    ON CREATE SET b.name = bid.bidder
                    MERGE (w)-[r:RECEIVED_BID]->(b)
                    ON CREATE SET r.timestamp = timestamp()
                    SET r.bidCount = bid.bidCount,
                        r.maxCpmEur = bid.maxCpmEur,
                        r.avgCpmEur = bid.avgCpmEur,
                        r.cpm = bid.avgCpmEur,
                        r.currency = 'EUR'
                `, { domain, bids: bidsData });
            }

            if (syncsData.length) {
                await tx.run(`
                    UNWIND $syncs AS sync
                    MERGE (b1:Bidder { code: sync.source })
                    ON CREATE SET b1.name = sync.source
                    MERGE (b2:Bidder { code: sync.target })
                    ON CREATE SET b2.name = sync.target
                    MERGE (b1)-[r:SHARES_DATA_WITH]->(b2)
                    ON CREATE SET r.timestamp = timestamp(), r.weight = sync.count, r.evidenceType = sync.evidenceType
                    ON MATCH SET r.weight = coalesce(r.weight, 0) + sync.count,
                                 r.evidenceType = CASE WHEN sync.evidenceType = 'redirect_30x' THEN 'redirect_30x' ELSE coalesce(r.evidenceType, sync.evidenceType) END
                `, { syncs: syncsData });
            }
        });
    } catch (err) {
        console.error(`[GraphBuilder] Topology persistence failed for ${targetUrl}:`, err.message);
        throw err;
    } finally {
        await session.close();
    }
}

module.exports = {
    extractConsentPayloadData,
    aggregateBidsByBidder,
    persistConsentGraph
};
