const test = require('node:test');
const assert = require('node:assert/strict');
const { interactWithCMP, extractTCString } = require('../src/crawler/cmp-interactor');

function createMockFrame({ url = 'https://example.com', visibleSelectors = [], visibleButton = false } = {}) {
    const clicked = [];
    return {
        clicked,
        url: () => url,
        locator: (selector) => ({
            first: () => ({
                isVisible: async () => visibleSelectors.includes(selector),
                click: async () => { clicked.push(selector); }
            })
        }),
        getByRole: () => ({
            first: () => ({
                isVisible: async () => visibleButton,
                click: async () => { clicked.push('role:button'); }
            })
        })
    };
}

test('interactWithCMP pulsa selector OneTrust de rechazo en un iframe hijo', async () => {
    const mainFrame = createMockFrame({ url: 'https://www.example.es' });
    const cmpIframe = createMockFrame({
        url: 'https://cmp.iframe.example',
        visibleSelectors: ['#onetrust-reject-all-handler']
    });
    const page = { frames: () => [mainFrame, cmpIframe] };

    const res = await interactWithCMP(page, 'reject');
    assert.equal(res.clicked, true);
    assert.equal(res.cmpHint, 'OneTrust');
    assert.equal(res.strategy, 'selector');
    assert.equal(res.frameUrl, 'https://cmp.iframe.example');
    assert.deepEqual(cmpIframe.clicked, ['#onetrust-reject-all-handler']);
});

test('interactWithCMP recurre a heurística accesible cuando no coincide selector', async () => {
    const mainFrame = createMockFrame({ visibleButton: true });
    const page = { frames: () => [mainFrame] };

    const res = await interactWithCMP(page, 'accept');
    assert.equal(res.clicked, true);
    assert.equal(res.cmpHint, 'Generic');
    assert.equal(res.strategy, 'role-button');
});

test('extractTCString respeta prioridad: tcfapi -> cookies -> localStorage', async () => {
    // 1. __tcfapi tiene prioridad
    const pageApi = {
        evaluate: async () => 'CQv1iMAQv1iMAAKABBENABEgAAAAAAAAAAiQAAAAAAAA.IAAA.YAAAAAAAAAAA'
    };
    const ctxCookies = {
        cookies: async () => [{ name: 'euconsent-v2', value: 'COOKIE_VALUE_LONG_ENOUGH' }]
    };
    const r1 = await extractTCString(pageApi, ctxCookies);
    assert.equal(r1.source, 'tcfapi');

    // 2. Sin __tcfapi -> cookies
    const pageNoApi = {
        evaluate: async () => null
    };
    const r2 = await extractTCString(pageNoApi, ctxCookies);
    assert.equal(r2.source, 'cookie:euconsent-v2');
    assert.equal(r2.tcString, 'COOKIE_VALUE_LONG_ENOUGH');

    // 3. Sin __tcfapi ni cookies -> localStorage
    let callIdx = 0;
    const pageLs = {
        evaluate: async () => (++callIdx === 1 ? null : 'LS_VALUE_LONG_ENOUGH')
    };
    const ctxEmpty = { cookies: async () => [] };
    const r3 = await extractTCString(pageLs, ctxEmpty);
    assert.equal(r3.source, 'localStorage');
    assert.equal(r3.tcString, 'LS_VALUE_LONG_ENOUGH');
});
