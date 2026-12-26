/**
 * @fileoverview Clasificador jurisdiccional honesto conforme a los Art. 44-49 del RGPD.
 *
 * IMPORTANTE: Los dominios que no figuran en el registro verificado NO se asumen
 * como estadounidenses ni europeos; se reportan explícitamente como `UNKNOWN`.
 */

const { escapeHtml } = require('../utils/security');

const LEGAL_TIERS = Object.freeze({
    EEE: 'EEE',
    ADEQUACY: 'ADEQUACY',
    DPF: 'DPF',
    NO_ADEQUACY: 'NO_ADEQUACY',
    HIGH_RISK: 'HIGH_RISK',
    UNKNOWN: 'UNKNOWN'
});

const JURISDICTION_REGISTRY = Object.freeze({
    // ── Google / Alphabet (EE.UU., DPF) ──
    'doubleclick.net':       { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Google LLC', dpf: true },
    'google.com':            { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Google LLC', dpf: true },
    'googlesyndication.com': { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Google LLC', dpf: true },
    'googleadservices.com':  { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Google LLC', dpf: true },
    'googletagmanager.com':  { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Google LLC', dpf: true },
    'adservice.google.com':  { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Google LLC', dpf: true },

    // ── Amazon / Microsoft / Yahoo / Oracle / Adobe / Salesforce (EE.UU., DPF) ──
    'amazon-adsystem.com':   { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Amazon Ads', dpf: true },
    'aps.amazon':            { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Amazon APS', dpf: true },
    'adnxs.com':             { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Xandr / Microsoft', dpf: true },
    'appnexus':              { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Xandr / Microsoft', dpf: true },
    'demdex.net':            { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Adobe Audience Manager', dpf: true },
    'bluekai.com':           { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Oracle Advertising', dpf: true },
    'krxd.net':              { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Salesforce Krux', dpf: true },
    'advertising.com':       { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Yahoo Advertising', dpf: true },
    'yahoo.com':             { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Yahoo Inc.', dpf: true },
    'yahooinc.com':          { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Yahoo Inc.', dpf: true },
    'turn.com':              { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Amobee / Tremor', dpf: true },

    // ── Principales SSPs / DSPs / Exchanges (EE.UU., DPF) ──
    'rubiconproject.com':    { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Magnite (Rubicon)', dpf: true },
    'rubicon':               { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Magnite (Rubicon)', dpf: true },
    'pubmatic.com':          { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'PubMatic Inc.', dpf: true },
    'pubmatic':              { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'PubMatic Inc.', dpf: true },
    'openx.net':             { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'OpenX Technologies', dpf: true },
    'openx':                 { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'OpenX Technologies', dpf: true },
    '3lift.com':             { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'TripleLift Inc.', dpf: true },
    'triplelift':            { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'TripleLift Inc.', dpf: true },
    'liveramp.com':          { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'LiveRamp Inc.', dpf: true },
    'rlcdn.com':             { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'LiveRamp Inc.', dpf: true },
    'pippio.com':            { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'LiveRamp Inc.', dpf: true },
    'lijit.com':             { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Sovrn Holdings', dpf: true },
    'sovrn.com':             { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Sovrn Holdings', dpf: true },
    'sovrn':                 { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Sovrn Holdings', dpf: true },
    'adsrvr.org':            { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'The Trade Desk', dpf: true },
    'casalemedia.com':       { country: 'Canadá',         flag: '🇨🇦', legalTier: LEGAL_TIERS.ADEQUACY, company: 'Index Exchange', dpf: false },
    'indexww.com':           { country: 'Canadá',         flag: '🇨🇦', legalTier: LEGAL_TIERS.ADEQUACY, company: 'Index Exchange', dpf: false },
    'ix':                    { country: 'Canadá',         flag: '🇨🇦', legalTier: LEGAL_TIERS.ADEQUACY, company: 'Index Exchange', dpf: false },
    'outbrain.com':          { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Outbrain Inc.', dpf: true },
    'taboola.com':           { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Taboola Inc.', dpf: true },
    'media.net':             { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Media.net', dpf: true },
    'sharethrough.com':      { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Sharethrough Inc.', dpf: true },
    '33across.com':          { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: '33Across Inc.', dpf: true },
    'quantserve.com':        { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Quantcast Corp.', dpf: true },
    'scorecardresearch.com': { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Comscore Inc.', dpf: true },
    'gumgum.com':            { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'GumGum Inc.', dpf: true },
    'yieldmo.com':           { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Yieldmo Inc.', dpf: true },
    '1rx.io':                { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Unruly / RhythmOne', dpf: true },
    'doubleverify.com':      { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'DoubleVerify', dpf: true },
    'adsafeprotected.com':   { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Integral Ad Science', dpf: true },
    'mathtag.com':           { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'MediaMath', dpf: true },
    'lotame.com':            { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Lotame Solutions', dpf: true },
    'crwdcntrl.net':         { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Lotame Solutions', dpf: true },
    'exelator.com':          { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Nielsen Marketing Cloud', dpf: true },
    'tapad.com':             { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Experian / Tapad', dpf: true },
    'liveintent.com':        { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'LiveIntent Inc.', dpf: true },
    'liadm.com':             { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'LiveIntent Inc.', dpf: true },
    'eyeota.net':            { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Dun & Bradstreet / Eyeota', dpf: true },
    'agkn.com':              { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'TransUnion / Neustar', dpf: true },
    'pulsepoint.com':        { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'PulsePoint', dpf: true },
    'contextweb.com':        { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'PulsePoint', dpf: true },
    'sonobi.com':            { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Sonobi Inc.', dpf: true },
    'undertone.com':         { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Undertone', dpf: true },
    'kargo.com':             { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Kargo Global', dpf: true },
    'innovid.com':           { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Innovid Inc.', dpf: true },
    'freewheel.tv':          { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'FreeWheel / Comcast', dpf: true },
    'fwmrm.net':             { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'FreeWheel / Comcast', dpf: true },
    'stickyadstv.com':       { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'FreeWheel / Comcast', dpf: true },
    'zemanta.com':           { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.DPF, company: 'Outbrain / Zemanta', dpf: true },

    // ── Terceros países con Decisión de Adecuación Art. 45 RGPD ──
    'id5-sync.com':          { country: 'Reino Unido',    flag: '🇬🇧', legalTier: LEGAL_TIERS.ADEQUACY, company: 'ID5 Technology Ltd', dpf: false },
    'onetag-sys.com':        { country: 'Reino Unido',    flag: '🇬🇧', legalTier: LEGAL_TIERS.ADEQUACY, company: 'OneTag Ltd', dpf: false },
    'onetag':                { country: 'Reino Unido',    flag: '🇬🇧', legalTier: LEGAL_TIERS.ADEQUACY, company: 'OneTag Ltd', dpf: false },
    'permutive.com':         { country: 'Reino Unido',    flag: '🇬🇧', legalTier: LEGAL_TIERS.ADEQUACY, company: 'Permutive Ltd', dpf: false },
    'unruly.co':             { country: 'Reino Unido',    flag: '🇬🇧', legalTier: LEGAL_TIERS.ADEQUACY, company: 'Nexxen / Unruly', dpf: false },
    'the-ozone-project.com': { country: 'Reino Unido',    flag: '🇬🇧', legalTier: LEGAL_TIERS.ADEQUACY, company: 'The Ozone Project', dpf: false },
    'bidswitch.net':         { country: 'Suiza',          flag: '🇨🇭', legalTier: LEGAL_TIERS.ADEQUACY, company: 'IPONWEB / Criteo CH', dpf: false },

    // ── Espacio Económico Europeo (EEE) ──
    'criteo.com':            { country: 'Francia',        flag: '🇫🇷', legalTier: LEGAL_TIERS.EEE, company: 'Criteo S.A.', dpf: false },
    'criteo.net':            { country: 'Francia',        flag: '🇫🇷', legalTier: LEGAL_TIERS.EEE, company: 'Criteo S.A.', dpf: false },
    'criteo':                { country: 'Francia',        flag: '🇫🇷', legalTier: LEGAL_TIERS.EEE, company: 'Criteo S.A.', dpf: false },
    'smartadserver.com':     { country: 'Francia',        flag: '🇫🇷', legalTier: LEGAL_TIERS.EEE, company: 'Equativ (Smart)', dpf: false },
    'equativ':               { country: 'Francia',        flag: '🇫🇷', legalTier: LEGAL_TIERS.EEE, company: 'Equativ (Smart)', dpf: false },
    'sparteo.com':           { country: 'Francia',        flag: '🇫🇷', legalTier: LEGAL_TIERS.EEE, company: 'Sparteo SAS', dpf: false },
    'teads.tv':              { country: 'Francia',        flag: '🇫🇷', legalTier: LEGAL_TIERS.EEE, company: 'Teads S.A.', dpf: false },
    'teads':                 { country: 'Francia',        flag: '🇫🇷', legalTier: LEGAL_TIERS.EEE, company: 'Teads S.A.', dpf: false },
    'smilewanted.com':       { country: 'Francia',        flag: '🇫🇷', legalTier: LEGAL_TIERS.EEE, company: 'Smile Wanted', dpf: false },
    'admanmedia.com':        { country: 'España',         flag: '🇪🇸', legalTier: LEGAL_TIERS.EEE, company: 'Adman Media S.L.', dpf: false },
    'richaudience.com':      { country: 'España',         flag: '🇪🇸', legalTier: LEGAL_TIERS.EEE, company: 'Rich Audience', dpf: false },
    'richaudience':          { country: 'España',         flag: '🇪🇸', legalTier: LEGAL_TIERS.EEE, company: 'Rich Audience', dpf: false },
    'seedtag.com':           { country: 'España',         flag: '🇪🇸', legalTier: LEGAL_TIERS.EEE, company: 'Seedtag Advertising', dpf: false },
    'seedtag':               { country: 'España',         flag: '🇪🇸', legalTier: LEGAL_TIERS.EEE, company: 'Seedtag Advertising', dpf: false },
    'sunmedia.tv':           { country: 'España',         flag: '🇪🇸', legalTier: LEGAL_TIERS.EEE, company: 'SunMedia', dpf: false },
    'tappx.com':             { country: 'España',         flag: '🇪🇸', legalTier: LEGAL_TIERS.EEE, company: 'Tappx', dpf: false },
    'zeotap.com':            { country: 'Alemania',       flag: '🇩🇪', legalTier: LEGAL_TIERS.EEE, company: 'Zeotap GmbH', dpf: false },
    'adition.com':           { country: 'Alemania',       flag: '🇩🇪', legalTier: LEGAL_TIERS.EEE, company: 'Virtual Minds', dpf: false },
    'semasio.net':           { country: 'Alemania',       flag: '🇩🇪', legalTier: LEGAL_TIERS.EEE, company: 'Semasio GmbH', dpf: false },
    'adform.net':            { country: 'Dinamarca',      flag: '🇩🇰', legalTier: LEGAL_TIERS.EEE, company: 'Adform A/S', dpf: false },
    'adform':                { country: 'Dinamarca',      flag: '🇩🇰', legalTier: LEGAL_TIERS.EEE, company: 'Adform A/S', dpf: false },
    'rtbhouse.com':          { country: 'Polonia',        flag: '🇵🇱', legalTier: LEGAL_TIERS.EEE, company: 'RTB House S.A.', dpf: false },
    'onaudience.com':        { country: 'Polonia',        flag: '🇵🇱', legalTier: LEGAL_TIERS.EEE, company: 'Cloud Technologies', dpf: false },
    'improvedigital.com':    { country: 'Países Bajos',   flag: '🇳🇱', legalTier: LEGAL_TIERS.EEE, company: 'Improve Digital B.V.', dpf: false },
    'eskimi.com':            { country: 'Estonia',        flag: '🇪🇪', legalTier: LEGAL_TIERS.EEE, company: 'Eskimi OÜ', dpf: false },
    'bidtheatre.com':        { country: 'Suecia',         flag: '🇸🇪', legalTier: LEGAL_TIERS.EEE, company: 'BidTheatre AB', dpf: false },
    'opera.com':             { country: 'Noruega',        flag: '🇳🇴', legalTier: LEGAL_TIERS.EEE, company: 'Opera Norway AS', dpf: false },
    'connectad.io':          { country: 'Austria',        flag: '🇦🇹', legalTier: LEGAL_TIERS.EEE, company: 'ConnectAd GmbH', dpf: false },

    // ── EE.UU. / Terceros países sin DPF verificado (SCCs + TIA requeridos) ──
    'yellowblue.io':         { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.NO_ADEQUACY, company: 'Rise Codes', dpf: false },
    'presage.io':            { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.NO_ADEQUACY, company: 'Ogury', dpf: false },
    'servenobid.com':        { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.NO_ADEQUACY, company: 'NoBid Inc.', dpf: false },
    'bricks-co.com':         { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.NO_ADEQUACY, company: 'Bricks & Co', dpf: false },
    'a-mo.net':              { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.NO_ADEQUACY, company: 'AdMixer / Amx', dpf: false },
    'amx1.net':              { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.NO_ADEQUACY, company: 'AdMixer / Amx', dpf: false },
    'omnitagjs.com':         { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.NO_ADEQUACY, company: 'Ayu Digital / Omnitag', dpf: false },
    'mgid.com':              { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.NO_ADEQUACY, company: 'MGID Inc.', dpf: false },
    'vidazoo.com':           { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.NO_ADEQUACY, company: 'Perion / Vidazoo', dpf: false },
    'narrative.io':          { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.NO_ADEQUACY, company: 'Narrative I/O', dpf: false },
    'nextmillmedia.com':     { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.NO_ADEQUACY, company: 'Next Millennium', dpf: false },
    'simpli.fi':             { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.NO_ADEQUACY, company: 'Simpli.fi', dpf: false },
    'mediavine.com':         { country: 'Estados Unidos', flag: '🇺🇸', legalTier: LEGAL_TIERS.NO_ADEQUACY, company: 'Mediavine', dpf: false },

    // ── Jurisdicciones de Alto Riesgo Sistémico (Art. 44 / Schrems II) ──
    'temu.com':              { country: 'China / Caimán', flag: '🇨🇳', legalTier: LEGAL_TIERS.HIGH_RISK, company: 'PDD Holdings / Whaleco', dpf: false },
    'inmobi.com':            { country: 'India',          flag: '🇮🇳', legalTier: LEGAL_TIERS.HIGH_RISK, company: 'InMobi Pte Ltd', dpf: false },
    'yandex.ru':             { country: 'Rusia',          flag: '🇷🇺', legalTier: LEGAL_TIERS.HIGH_RISK, company: 'Yandex LLC', dpf: false }
});

const UNKNOWN_JURISDICTION = Object.freeze({
    country: 'No verificada',
    flag: '🌐',
    legalTier: LEGAL_TIERS.UNKNOWN,
    company: null,
    dpf: false,
    nonEU: null
});

function buildResult(entry) {
    const nonEU = entry.legalTier === LEGAL_TIERS.EEE
        ? false
        : entry.legalTier === LEGAL_TIERS.UNKNOWN
            ? null
            : true;

    return {
        country: entry.country,
        flag: entry.flag,
        legalTier: entry.legalTier,
        company: entry.company || null,
        dpf: Boolean(entry.dpf),
        nonEU
    };
}

/**
 * Clasifica un dominio o código de bidder usando exclusivamente el registro verificado.
 * No inventa la jurisdicción a partir del TLD (.com/.net/.io).
 *
 * @param {string} domainOrBidder Dominio o bidderCode.
 * @returns {{country: string, flag: string, legalTier: string, company: string|null, dpf: boolean, nonEU: boolean|null}}
 */
function getJurisdiction(domainOrBidder) {
    if (!domainOrBidder) return { ...UNKNOWN_JURISDICTION };

    const clean = String(domainOrBidder).toLowerCase().trim().replace(/^www\./, '');
    if (!clean) return { ...UNKNOWN_JURISDICTION };

    if (JURISDICTION_REGISTRY[clean]) {
        return buildResult(JURISDICTION_REGISTRY[clean]);
    }

    // Coincidencia por sufijo de subdominio (ej. eu-u.openx.net -> openx.net)
    for (const [key, entry] of Object.entries(JURISDICTION_REGISTRY)) {
        if (clean.endsWith(`.${key}`)) {
            return buildResult(entry);
        }
    }

    return { ...UNKNOWN_JURISDICTION };
}

/**
 * Indica si la transferencia está confirmada fuera del EEE (excluye UNKNOWN).
 * @param {object} jur Resultado de getJurisdiction.
 * @returns {boolean}
 */
function isConfirmedNonEU(jur) {
    return Boolean(jur && jur.nonEU === true);
}

/**
 * Devuelve un badge HTML seguro para el nivel legal de la jurisdicción.
 * @param {object} jur Resultado de getJurisdiction.
 * @returns {string}
 */
function getLegalBadge(jur) {
    const tier = jur?.legalTier || LEGAL_TIERS.UNKNOWN;
    switch (tier) {
        case LEGAL_TIERS.EEE:
            return '<span class="b b-g">✓ EEE</span>';
        case LEGAL_TIERS.ADEQUACY:
            return '<span class="b b-a">✓ Adecuación</span>';
        case LEGAL_TIERS.DPF:
            return '<span class="b b-g">✓ DPF</span>';
        case LEGAL_TIERS.NO_ADEQUACY:
            return '<span class="b b-y">⚠ Sin DPF</span>';
        case LEGAL_TIERS.HIGH_RISK:
            return '<span class="b b-r">⛔ Alto Riesgo</span>';
        case LEGAL_TIERS.UNKNOWN:
        default:
            return `<span class="b b-u" title="${escapeHtml('Dominio no presente en el registro jurisdiccional verificado')}">? No verificada</span>`;
    }
}

module.exports = {
    LEGAL_TIERS,
    JURISDICTION_REGISTRY,
    getJurisdiction,
    isConfirmedNonEU,
    getLegalBadge
};
