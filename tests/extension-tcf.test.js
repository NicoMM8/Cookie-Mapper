const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { TCString } = require('@iabtechlabtcf/core');

test('extension/manifest.json usa Manifest V3 MAIN world sin permiso scripting innecesario', () => {
    const manifestPath = path.join(__dirname, '../extension/manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

    assert.equal(manifest.manifest_version, 3);
    assert.ok(!manifest.permissions || !manifest.permissions.includes('scripting'));
    assert.equal(manifest.content_scripts.length, 1);
    assert.equal(manifest.content_scripts[0].world, 'MAIN');
    assert.equal(manifest.content_scripts[0].run_at, 'document_start');
    assert.deepEqual(manifest.content_scripts[0].js, ['inject.js']);
});

test('extension/inject.js contiene un TCString v2.2 válido con rechazo absoluto', () => {
    const injectPath = path.join(__dirname, '../extension/inject.js');
    const code = fs.readFileSync(injectPath, 'utf8');

    const match = code.match(/NULL_CONSENT_PAYLOAD\s*=\s*'([^']+)'/);
    assert.ok(match, 'Debe definir NULL_CONSENT_PAYLOAD');

    const decoded = TCString.decode(match[1]);
    assert.equal(decoded.version, 2);
    assert.equal(decoded.policyVersion, 4);
    assert.equal(decoded.vendorConsents.size, 0);
    assert.equal(decoded.purposeConsents.size, 0);
    assert.equal(decoded.vendorLegitimateInterests.size, 0);
    assert.equal(decoded.purposeLegitimateInterests.size, 0);

    assert.ok(code.includes('__tcfapiLocator'));
    assert.ok(code.includes('__tcfapiCall'));
    assert.ok(code.includes('__tcfapiReturn'));
});

test('extension/inject.js se ejecuta en sandbox VM: drena cola, fija API inmutable, crea locator y responde postMessage', async () => {
    const injectPath = path.join(__dirname, '../extension/inject.js');
    const code = fs.readFileSync(injectPath, 'utf8');

    const appended = [];
    const messageListeners = [];
    const queuedResults = [];

    const queuedStub = function () {};
    queuedStub.a = [['ping', 2, (data, ok) => queuedResults.push({ data, ok })]];

    const mockWindow = {
        __tcfapi: queuedStub,
        frames: {},
        addEventListener(type, fn) {
            if (type === 'message') messageListeners.push(fn);
        }
    };
    mockWindow.top = mockWindow;

    const mockDocument = {
        documentElement: {
            appendChild(el) {
                appended.push(el);
                if (el.name) mockWindow.frames[el.name] = {};
            }
        },
        body: null,
        createElement(tag) {
            return {
                tag,
                name: '',
                style: { cssText: '' },
                attributes: {},
                setAttribute(k, v) { this.attributes[k] = v; }
            };
        }
    };

    const sandbox = {
        window: mockWindow,
        document: mockDocument,
        console: { warn: () => {}, info: () => {}, error: () => {} },
        setTimeout: (fn) => { fn(); return 1; }
    };

    vm.runInNewContext(code, sandbox, { filename: 'inject.js' });

    // 1. Inmutabilidad de window.__tcfapi
    const desc = Object.getOwnPropertyDescriptor(mockWindow, '__tcfapi');
    assert.equal(desc.writable, false);
    assert.equal(desc.configurable, false);

    // 2. Cola previa drenada
    assert.equal(queuedResults.length, 1);
    assert.equal(queuedResults[0].ok, true);
    assert.equal(queuedResults[0].data.apiVersion, '2.2');
    assert.equal(queuedResults[0].data.tcfPolicyVersion, 4);

    // 3. Iframe __tcfapiLocator creado
    assert.equal(appended.length, 1);
    assert.equal(appended[0].name, '__tcfapiLocator');
    assert.ok(mockWindow.frames.__tcfapiLocator);

    // 4. Comandos getTCData, getInAppTCData, addEventListener y removeEventListener
    let tcData = null;
    mockWindow.__tcfapi('getTCData', 2, (data, ok) => { tcData = { data, ok }; });
    assert.equal(tcData.ok, true);
    assert.equal(tcData.data.tcfPolicyVersion, 4);
    assert.equal(Object.keys(tcData.data.vendor.consents).length, 0);

    let inAppData = null;
    mockWindow.__tcfapi('getInAppTCData', 2, (data, ok) => { inAppData = { data, ok }; });
    assert.equal(inAppData.ok, true);

    let listenerId = null;
    mockWindow.__tcfapi('addEventListener', 2, (data, ok) => {
        assert.equal(ok, true);
        listenerId = data.listenerId;
    });
    assert.equal(typeof listenerId, 'number');

    let removed = null;
    mockWindow.__tcfapi('removeEventListener', 2, (ok) => { removed = ok; }, listenerId);
    assert.equal(removed, true);

    let removedAgain = null;
    mockWindow.__tcfapi('removeEventListener', 2, (ok) => { removedAgain = ok; }, listenerId);
    assert.equal(removedAgain, false);

    // 5. Puente cross-frame postMessage (__tcfapiCall -> __tcfapiReturn)
    assert.equal(messageListeners.length, 1);
    const posted = [];
    messageListeners[0]({
        data: { __tcfapiCall: { command: 'ping', version: 2, callId: 'call-42' } },
        source: { postMessage: (msg, origin) => posted.push({ msg, origin }) }
    });
    assert.equal(posted.length, 1);
    assert.equal(posted[0].msg.__tcfapiReturn.callId, 'call-42');
    assert.equal(posted[0].msg.__tcfapiReturn.success, true);
    assert.equal(posted[0].msg.__tcfapiReturn.returnValue.apiVersion, '2.2');
});
