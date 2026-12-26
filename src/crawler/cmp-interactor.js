/**
 * @fileoverview Interacción multi-CMP y multi-iframe (Didomi, OneTrust, Quantcast,
 * Sourcepoint, Cookiebot, Sibbo, TrustArc) + extracción de TCString desde
 * `__tcfapi`, cookies y `localStorage`.
 */

const TARGET_COOKIE_NAMES = ['euconsent-v2', 'euconsent'];

const CMP_SELECTORS = {
    accept: [
        { name: 'Didomi', selector: '#didomi-notice-agree-button' },
        { name: 'OneTrust', selector: '#onetrust-accept-btn-handler' },
        { name: 'Quantcast', selector: '.qc-cmp2-summary-buttons button[mode="primary"], button.css-47sehv' },
        { name: 'Sourcepoint', selector: 'button[title="Aceptar"], button[title="Accept"], button.sp_choice_type_11' },
        { name: 'Cookiebot', selector: '#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll, #CybotCookiebotDialogBodyButtonAccept' },
        { name: 'Sibbo', selector: '#sibbo-cmp-agree-button, .sibbo-cmp-accept' },
        { name: 'TrustArc', selector: '#truste-consent-button, .call[role="button"]' }
    ],
    reject: [
        { name: 'Didomi', selector: '#didomi-notice-disagree-button, .didomi-continue-without-agreeing' },
        { name: 'OneTrust', selector: '#onetrust-reject-all-handler' },
        { name: 'Quantcast', selector: '.qc-cmp2-summary-buttons button[mode="secondary"]' },
        { name: 'Sourcepoint', selector: 'button[title="Rechazar"], button[title="Reject"], button.sp_choice_type_13' },
        { name: 'Cookiebot', selector: '#CybotCookiebotDialogBodyButtonDecline, #CybotCookiebotDialogBodyLevelButtonLevelOptinDeclineAll' },
        { name: 'Sibbo', selector: '#sibbo-cmp-reject-button, .sibbo-cmp-reject' },
        { name: 'TrustArc', selector: '#truste-consent-required' }
    ]
};

const GENERIC_BUTTON_REGEX = {
    accept: /^(?:aceptar(?:\s+todo|\s+y\s+cerrar|\s+cookies)?|acepto|accept(?:\s+all)?|agree|allow\s+all|i\s+accept)$/i,
    reject: /^(?:rechazar(?:\s+todo|\s+todas|\s+cookies)?|no\s+acepto|continuar\s+sin\s+aceptar|reject(?:\s+all)?|decline(?:\s+all)?|deny\s+all|disagree|only\s+necessary|solo\s+necesarias)$/i
};

async function tryClickSelectorsInFrame(frame, selectorList, timeoutMs) {
    for (const { name, selector } of selectorList) {
        try {
            const loc = frame.locator(selector).first();
            const isVisible = await loc.isVisible({ timeout: Math.min(timeoutMs, 600) }).catch(() => false);
            if (isVisible) {
                await loc.click({ force: true, timeout: timeoutMs });
                return { clicked: true, cmpHint: name, strategy: 'selector' };
            }
        } catch {
            // Probar siguiente selector
        }
    }
    return { clicked: false, cmpHint: null, strategy: null };
}

async function tryClickGenericButtonInFrame(frame, mode, timeoutMs) {
    const regex = GENERIC_BUTTON_REGEX[mode];
    if (!regex) return { clicked: false, cmpHint: null, strategy: null };

    try {
        const btn = frame.getByRole('button', { name: regex }).first();
        const isVisible = await btn.isVisible({ timeout: Math.min(timeoutMs, 600) }).catch(() => false);
        if (isVisible) {
            await btn.click({ force: true, timeout: timeoutMs });
            return { clicked: true, cmpHint: 'Generic', strategy: 'role-button' };
        }
    } catch {
        // Ignorar si no hay coincidencia o el frame se cerró
    }
    return { clicked: false, cmpHint: null, strategy: null };
}

/**
 * Busca e interactúa con el banner CMP en el frame principal y en todos los iframes.
 *
 * @param {import('playwright').Page} page
 * @param {'accept'|'reject'} [mode='accept']
 * @param {{timeoutMs?: number}} [options]
 * @returns {Promise<{clicked: boolean, cmpHint: string|null, strategy: string|null, frameUrl: string|null}>}
 */
async function interactWithCMP(page, mode = 'accept', { timeoutMs = 2000 } = {}) {
    const normalizedMode = mode === 'reject' ? 'reject' : 'accept';
    const selectorList = CMP_SELECTORS[normalizedMode];
    const frames = typeof page.frames === 'function' ? page.frames() : [page.mainFrame()];

    // 1. Selectores conocidos en todos los frames
    for (const frame of frames) {
        const result = await tryClickSelectorsInFrame(frame, selectorList, timeoutMs);
        if (result.clicked) {
            return { ...result, frameUrl: frame.url ? frame.url() : null };
        }
    }

    // 2. Heurística accesible por texto de botón en todos los frames
    for (const frame of frames) {
        const result = await tryClickGenericButtonInFrame(frame, normalizedMode, timeoutMs);
        if (result.clicked) {
            return { ...result, frameUrl: frame.url ? frame.url() : null };
        }
    }

    return { clicked: false, cmpHint: null, strategy: null, frameUrl: null };
}

/**
 * Extrae el TCString desde `__tcfapi`, cookies (`euconsent-v2`, `euconsent`) o `localStorage`.
 *
 * @param {import('playwright').Page} page
 * @param {import('playwright').BrowserContext} context
 * @returns {Promise<{tcString: string|null, source: string|null}>}
 */
async function extractTCString(page, context) {
    // 1. Intentar API oficial window.__tcfapi('getTCData')
    const apiPayload = await page.evaluate(() => new Promise((resolve) => {
        if (typeof window.__tcfapi !== 'function') return resolve(null);
        const timer = setTimeout(() => resolve(null), 1500);
        try {
            window.__tcfapi('getTCData', 2, (tcData, success) => {
                clearTimeout(timer);
                if (success && tcData && typeof tcData.tcString === 'string' && tcData.tcString.length > 10) {
                    resolve(tcData.tcString);
                } else {
                    resolve(null);
                }
            });
        } catch {
            clearTimeout(timer);
            resolve(null);
        }
    })).catch(() => null);

    if (apiPayload) {
        return { tcString: apiPayload, source: 'tcfapi' };
    }

    // 2. Intentar almacén de cookies
    const cookies = await context.cookies().catch(() => []);
    const consentCookie = cookies.find(c => TARGET_COOKIE_NAMES.includes(c.name) && c.value && c.value.length > 10);
    if (consentCookie) {
        return { tcString: consentCookie.value, source: `cookie:${consentCookie.name}` };
    }

    // 3. Intentar localStorage
    const lsPayload = await page.evaluate((names) => {
        for (const name of names) {
            const val = window.localStorage.getItem(name);
            if (val && val.length > 10) return val;
        }
        return null;
    }, TARGET_COOKIE_NAMES).catch(() => null);

    if (lsPayload) {
        return { tcString: lsPayload, source: 'localStorage' };
    }

    return { tcString: null, source: null };
}

module.exports = {
    TARGET_COOKIE_NAMES,
    CMP_SELECTORS,
    GENERIC_BUTTON_REGEX,
    interactWithCMP,
    extractTCString
};
