/**
 * @fileoverview Generador limpio de la lista de objetivos (`targets.txt`) para Cookie-Mapper v2.0.
 *
 * - Corrige typos/espacios heredados (`cervantes.es`, `substack.com`, `npmjs.com`,
 *   `wetransfer.com`, `atrapalo.com`, `fonts.google.com`).
 * - Elimina duplicados.
 * - Usa `tldts.parse()` para anteponer `www.` únicamente a dominios raíz
 *   (nunca a subdominios como `cincodias.elpais.com` o `store.steampowered.com`).
 */

const fs = require('fs');
const path = require('path');
const { parse } = require('tldts');

const RAW_DOMAINS = [
    // Prensa Generalista y Medios Españoles
    'marca.com', 'elmundo.es', 'elpais.com', 'as.com', 'elconfidencial.com', 'abc.es', 'lavanguardia.com',
    'eldiario.es', 'elespanol.com', '20minutos.es', 'okdiario.com', 'rtve.es', 'lasexta.com', 'antena3.com',
    'elperiodico.com', 'larazon.es', 'publico.es', 'huffingtonpost.es', 'elcorreo.com', 'lavozdegalicia.es',
    'diariodesevilla.es', 'elcomercio.es', 'lasprovincias.es', 'heraldodearagon.es', 'farodevigo.es',
    'diariodenavarra.es', 'diariodemallorca.es', 'ultimahora.es', 'deia.eus', 'noticiasdenavarra.com',
    'ideal.es', 'hoy.es', 'laopiniondemurcia.es', 'laopiniondemalaga.es', 'lne.es', 'levante-emv.com',
    'laverdad.es', 'sur.es', 'eldiariomontanes.es', 'elnortedecastilla.es', 'eldebate.com', 'theobjective.com',
    'infolibre.es', 'cuartopoder.es', 'diariodecadiz.es', 'granadahoy.com', 'ara.cat', 'naciodigital.cat',
    'eldiariovasco.com', 'europapress.es', 'efe.com',

    // Tecnología, Motor, Economía y Gaming
    'xataka.com', 'genbeta.com', 'applesfera.com', 'xatakamovil.com', 'xatakandroid.com', 'hardzone.es',
    'adslzone.net', 'eleconomista.es', 'cincodias.elpais.com', 'expansion.com', 'vozpopuli.com',
    'libremercado.com', 'vandal.elespanol.com', '3djuegos.com', 'meristation.as.com', 'areajugones.sport.es',
    'hobbyconsolas.com', 'alfabetajuega.com', 'motorpasion.com', 'coches.net', 'coches.com',
    'autobild.es', 'km77.com', 'autofacil.es', 'caranddriver.com', 'diariomotor.com', 'computerhoy.com',
    'hipertextual.com', 'muyinteresante.es', 'espinof.com', 'gizmodo.com', 'omicrono.elespanol.com',
    'elandroidelibre.elespanol.com', 'andro4all.com', 'tuexperto.com', 'muycomputer.com', 'softzone.es',
    'investigacionyciencia.es', 'forocoches.com', 'burbuja.info', 'meneame.net', 'chollometro.com',
    'elotrolado.net', 'mediavida.com', 'bandaancha.eu', 'geeksroom.com', 'versus.com',
    'genbetadev.com', 'ipadizate.com', 'lavanguardia.com/tecnologia',

    // Estilo de Vida, Corazón, Deportes y Salud
    'hola.com', 'lecturas.com', 'diezminutos.es', 'semana.es', 'pronto.es', 'vanitatis.elconfidencial.com',
    'trendencias.com', 'glamour.es', 'elle.com', 'vogue.es', 'cosmopolitan.com', 'elmueble.com',
    'arquitecturaydiseno.es', 'cuerpomente.com', 'sabervivirtv.com', 'nationalgeographic.com.es', 'sport.es',
    'mundodeportivo.com', 'estadiodeportivo.com', 'superdeporte.es', 'defensacentral.com', 'fichajes.net',
    'besoccer.com', 'transfermarkt.es', 'todofichajes.com', 'relevo.com', 'laprovincia.es', 'canarias7.es',
    'telva.com', 'instyle.es', 'womenshealthmag.com', 'menshealth.com', 'vitonica.com',
    'webconsultas.com', 'topdoctors.es', 'doctoralia.es', 'infosalus.com',
    'gastronomiaycia.republica.com', 'directoalpaladar.com', 'bonviveur.es', 'cocinatis.com',
    'decofilia.com', 'decoesfera.com', 'revistainteriores.es', 'hogarmania.com', 'viajar.elperiodico.com',
    'clara.es', 'marie-claire.es', 'runnersworld.com', 'as.com/meristation', 'elcorreo.com/deportes',

    // E-Commerce, Clasificados, Inmobiliaria y Empleo
    'amazon.es', 'aliexpress.com', 'elcorteingles.es', 'mediamarkt.es', 'pccomponentes.com', 'decathlon.es',
    'carrefour.es', 'lidl.es', 'alcampo.es', 'mercadona.es', 'zara.com', 'pullandbear.com', 'stradivarius.com',
    'bershka.com', 'mango.com', 'zalando.es', 'shein.com', 'miravia.es', 'wallapop.com', 'milanuncios.com',
    'idealista.com', 'fotocasa.es', 'habitaclia.com', 'pisos.com', 'infojobs.net', 'turijobs.com', 'indeed.es',
    'linkedin.com', 'jobtalent.com', 'infoempleo.com', 'trabajos.com',
    'cashconverters.es', 'backmarket.es', 'recommerce.com', 'cex.es', 'game.es', 'fnac.es', 'worten.es',
    'conforama.es', 'ikea.com', 'leroymerlin.es', 'bauhaus.es', 'bricodepot.es', 'kiwoko.com', 'tiendanimal.es',
    'promofarma.com', 'dosfarma.com', 'atida.com', 'dia.es', 'eroski.es', 'consum.es',

    // Servicios, Banca, Telecomunicaciones y Energía
    'bbva.es', 'bancosantander.es', 'caixabank.es', 'ing.es', 'sabadell.com', 'bankinter.com', 'abanca.com',
    'kutxabank.es', 'unicajabanco.es', 'cajamar.es', 'movistar.es', 'vodafone.es', 'orange.es', 'yoigo.com',
    'masmovil.es', 'digimobil.es', 'pepephone.com', 'o2online.es', 'lowi.es', 'iberdrola.es', 'endesa.com',
    'naturgy.es', 'repsol.es', 'totalenergies.es', 'plenitude.es', 'holaluz.com',
    'correos.es', 'dhl.com', 'seur.com', 'mrw.es', 'gls-group.com', 'ups.com', 'fedex.com',
    'aena.es', 'renfe.com', 'alsa.es', 'avanza.es', 'ouigo.com', 'iryo.eu', 'uber.com', 'cabify.com',
    'bolt.eu', 'freenow.com', 'blablacar.es', 'getaround.com', 'zity.global', 'wible.es', 'astara.com',

    // Viajes, Turismo, Gastronomía y Ocio
    'booking.com', 'tripadvisor.es', 'skyscanner.es', 'edreams.es', 'rumbo.es', 'vueling.com', 'iberia.com',
    'aireuropa.com', 'ryanair.com', 'easyjet.com', 'kayak.es', 'trivago.es', 'airbnb.es', 'vrbo.com',
    'niumba.com', 'escapadarural.com', 'clubrural.com', 'minube.com', 'civitatis.com',
    'getyourguide.es', 'viator.com', 'tiqets.com', 'thefork.es', 'eltenedor.es', 'restaurantes.com',
    'guiarepsol.com', 'michelin.es', 'atrapalo.com', 'entradas.com', 'ticketmaster.es', 'feverup.com',
    'taquilla.com', 'filmaffinity.com', 'sensacine.com', 'ecartelera.com', 'fotogramas.es', 'kinepolis.es',
    'cinesa.es', 'yelmocines.es', 'imdb.com', 'rottentomatoes.com', 'letterboxd.com', 'justwatch.com',
    'primevideo.com', 'netflix.com', 'max.com', 'disneyplus.com', 'filmin.es', 'pluto.tv',

    // Portales Educativos, Institucionales y Utilidades
    'rae.es', 'fundeu.es', 'cervantes.es', 'aemet.es', 'dgt.es', 'boe.es', 'agenciatributaria.es',
    'seg-social.es', 'sepe.es', 'ine.es', 'cnmv.es', 'bde.es', 'mjusticia.gob.es', 'interior.gob.es',
    'lamoncloa.gob.es', 'administracion.gob.es', 'sede.agenciatributaria.gob.es',
    'upm.es', 'ucm.es', 'ub.edu', 'uab.cat', 'upc.edu', 'uam.es', 'uc3m.es', 'upv.es', 'uv.es',
    'us.es', 'uma.es', 'ugr.es', 'unizar.es', 'ehu.eus', 'ulpgc.es', 'ull.es', 'uoc.edu', 'uned.es',
    'coursera.org', 'edx.org', 'udemy.com', 'domestika.org', 'platzi.com', 'duolingo.com', 'babbel.com',
    'linguee.es', 'wordreference.com', 'deepl.com', 'translate.google.es', 'wikipedia.org', 'wikihow.com',

    // Medios e Instituciones Internacionales
    'bbc.com', 'cnn.com', 'nytimes.com', 'theguardian.com', 'dailymail.co.uk', 'reuters.com', 'bloomberg.com',
    'forbes.com', 'businessinsider.com', 'wired.com', 'techcrunch.com', 'theverge.com', 'cnet.com',
    'lefigaro.fr', 'lemonde.fr', 'corriere.it', 'repubblica.it', 'bild.de', 'spiegel.de', 'faz.net',
    'politico.eu', 'euronews.com', 'dw.com', 'france24.com', 'aljazeera.com', 'washingtonpost.com',
    'wsj.com', 'ft.com', 'economist.com', 'time.com', 'nationalgeographic.com', 'scientificamerican.com',
    'nature.com', 'sciencedirect.com', 'ncbi.nlm.nih.gov', 'arxiv.org', 'researchgate.net', 'academia.edu',
    'britannica.com', 'archive.org', 'gutenberg.org', 'medium.com', 'dev.to', 'substack.com', 'patreon.com',
    'kickstarter.com', 'indiegogo.com', 'change.org', 'avaaz.org', 'greenpeace.org', 'amnesty.org',

    // Redes Sociales, Plataformas y Herramientas
    'facebook.com', 'instagram.com', 'x.com', 'tiktok.com', 'pinterest.com',
    'reddit.com', 'tumblr.com', 'discord.com', 'telegram.org', 'whatsapp.com', 'signal.org', 'slack.com',
    'zoom.us', 'teams.microsoft.com', 'twitch.tv', 'youtube.com', 'vimeo.com', 'dailymotion.com',
    'kick.com', 'spotify.com', 'soundcloud.com', 'bandcamp.com', 'deezer.com', 'apple.com', 'google.es',
    'bing.com', 'duckduckgo.com', 'ecosia.org', 'yahoo.com', 'msn.com', 'live.com', 'outlook.com',
    'proton.me', 'canva.com', 'adobe.com', 'figma.com', 'github.com', 'gitlab.com',
    'bitbucket.org', 'sourceforge.net', 'npmjs.com', 'pypi.org', 'docker.com', 'cloudflare.com', 'fastly.com',

    // Servicios Digitales, Foros y Portales de Nicho
    'softonic.com', 'uptodown.com', 'malavida.com', 'filehippo.com', 'steamcommunity.com',
    'store.steampowered.com', 'epicgames.com', 'gog.com', 'ea.com', 'ubisoft.com', 'playstation.com',
    'xbox.com', 'nintendo.es', 'roblox.com', 'minecraft.net', 'chess.com', 'lichess.org',
    'speedtest.net', 'fast.com', 'virustotal.com', 'pastebin.com', 'imgur.com', 'giphy.com',
    'unsplash.com', 'freepik.com', 'pixabay.com', 'pexels.com', 'shutterstock.com', 'flaticon.com',
    'iconfinder.com', 'dafont.com', 'myfonts.com', 'fonts.google.com', 'wetransfer.com', 'dropbox.com',
    'drive.google.com', 'mega.nz', 'mediafire.com', 'rapidgator.net', '1fichier.com',
    'scribd.com', 'issuu.com', 'slideshare.net', 'skillshare.com', 'notion.so', 'trello.com',
    'stackoverflow.com', 'news.ycombinator.com', 'producthunt.com'
];

const TARGETS_FILE = path.join(__dirname, '../../targets.txt');

/**
 * Normaliza un dominio o URL. Solo antepone `www.` si es un dominio raíz sin subdominio.
 * @param {string} raw Entrada cruda.
 * @returns {string|null} URL normalizada o null si no es válida.
 */
function normalizeTargetUrl(raw) {
    if (!raw || typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (!trimmed || /\s/.test(trimmed)) return null;

    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

    let parsedUrl;
    try {
        parsedUrl = new URL(withScheme);
    } catch {
        return null;
    }

    const host = parsedUrl.hostname.toLowerCase();
    const tldInfo = parse(host);
    if (!tldInfo.domain || !tldInfo.isIcann) return null;

    if (!tldInfo.subdomain) {
        parsedUrl.hostname = `www.${host}`;
    } else {
        parsedUrl.hostname = host;
    }

    const normalized = parsedUrl.toString();
    return parsedUrl.pathname === '/' && !parsedUrl.search ? normalized.replace(/\/$/, '') : normalized;
}

/**
 * Construye una lista deduplicada y validada de URLs objetivo.
 * @param {string[]} [rawList=RAW_DOMAINS]
 * @param {number} [limit=500]
 * @returns {string[]}
 */
function buildTargetList(rawList = RAW_DOMAINS, limit = 500) {
    const unique = new Set();
    for (const item of rawList) {
        const normalized = normalizeTargetUrl(item);
        if (normalized) {
            unique.add(normalized);
        }
        if (unique.size >= limit) break;
    }
    return Array.from(unique);
}

function main() {
    const targets = buildTargetList(RAW_DOMAINS, 500);
    fs.writeFileSync(TARGETS_FILE, targets.join('\n'), 'utf8');
    console.log(`[TARGETS] Archivo targets.txt regenerado con ${targets.length} URLs limpias y válidas: ${TARGETS_FILE}`);
}

if (require.main === module) {
    main();
}

module.exports = {
    RAW_DOMAINS,
    normalizeTargetUrl,
    buildTargetList
};
