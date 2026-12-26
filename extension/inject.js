/**
 * @fileoverview Cookie-Mapper v2.0 — Mitigación Activa IAB TCF v2.2 (MAIN world).
 *
 * Se ejecuta directamente en el MAIN world a `document_start` en todos los frames
 * gracias a Manifest V3 (`"world": "MAIN"`), evitando condiciones de carrera.
 *
 * Características:
 * - Cadena TCString v2.2 (`policyVersion: 4`) válida criptográficamente con rechazo absoluto.
 * - Drena cualquier cola previa de `window.__tcfapi.a` antes de fijar la API inmutable.
 * - Soporta `ping`, `getTCData`, `getInAppTCData`, `addEventListener` y `removeEventListener`.
 * - Implementa el marcador `__tcfapiLocator` y el puente `postMessage` (`__tcfapiCall` / `__tcfapiReturn`).
 */

(function () {
    'use strict';

    // TCString v2.2 válida (policyVersion=4, cmpId=10, 0 vendors, 0 purposes, 0 LI)
    // Generada y verificada con @iabtechlabtcf/core
    const NULL_CONSENT_PAYLOAD = 'CQv1iMAQv1iMAAKABBENABEgAAAAAAAAAAiQAAAAAAAA.IAAA.YAAAAAAAAAAA';

    const listeners = new Map();
    let nextListenerId = 1;

    function buildTCData(listenerId) {
        const data = {
            tcString: NULL_CONSENT_PAYLOAD,
            tcfPolicyVersion: 4,
            cmpId: 10,
            cmpVersion: 1,
            gdprApplies: true,
            eventStatus: 'tcloaded',
            cmpStatus: 'loaded',
            isServiceSpecific: true,
            useNonStandardTexts: false,
            useNonStandardStacks: false,
            publisherCC: 'ES',
            purposeOneTreatment: false,
            purpose: {
                consents: {},
                legitimateInterests: {}
            },
            vendor: {
                consents: {},
                legitimateInterests: {}
            },
            specialFeatureOptins: {},
            publisher: {
                consents: {},
                legitimateInterests: {},
                customPurpose: {
                    consents: {},
                    legitimateInterests: {}
                }
            }
        };

        if (listenerId !== undefined && listenerId !== null) {
            data.listenerId = listenerId;
        }

        return data;
    }

    function buildPingResponse() {
        return {
            gdprApplies: true,
            cmpLoaded: true,
            cmpStatus: 'loaded',
            displayStatus: 'hidden',
            apiVersion: '2.2',
            cmpVersion: 1,
            cmpId: 10,
            tcfPolicyVersion: 4
        };
    }

    function hijackedTcfApi(command, version, callback, parameter) {
        if (typeof callback !== 'function') return;

        switch (command) {
            case 'getTCData':
            case 'getInAppTCData': {
                setTimeout(() => callback(buildTCData(null), true), 0);
                break;
            }
            case 'addEventListener': {
                const id = nextListenerId++;
                listeners.set(id, callback);
                setTimeout(() => callback(buildTCData(id), true), 0);
                break;
            }
            case 'removeEventListener': {
                const removed = listeners.delete(parameter);
                setTimeout(() => callback(removed), 0);
                break;
            }
            case 'ping': {
                setTimeout(() => callback(buildPingResponse(), true), 0);
                break;
            }
            default: {
                setTimeout(() => callback(null, false), 0);
                break;
            }
        }
    }

    // Drenar cola previa si alguna etiqueta ya encoló llamadas antes de nuestro script
    const existingQueue = (typeof window.__tcfapi === 'function' && Array.isArray(window.__tcfapi.a))
        ? window.__tcfapi.a.slice()
        : [];

    try {
        Object.defineProperty(window, '__tcfapi', {
            value: hijackedTcfApi,
            writable: false,
            configurable: false
        });
    } catch (err) {
        console.warn('[Cookie-Mapper] No se pudo fijar window.__tcfapi:', err);
    }

    // Procesar llamadas previamente encoladas
    for (const args of existingQueue) {
        if (Array.isArray(args)) {
            try {
                hijackedTcfApi(args[0], args[1], args[2], args[3]);
            } catch {
                // Ignorar llamadas malformadas
            }
        }
    }

    // Registrar iframe marcador __tcfapiLocator en el frame superior para detección cross-frame
    function ensureTcfApiLocator() {
        try {
            if (window.frames && window.frames.__tcfapiLocator) return;
            if (!document.body && !document.documentElement) {
                setTimeout(ensureTcfApiLocator, 5);
                return;
            }
            const iframe = document.createElement('iframe');
            iframe.name = '__tcfapiLocator';
            iframe.style.cssText = 'display:none;width:0;height:0;border:0;';
            iframe.setAttribute('aria-hidden', 'true');
            (document.body || document.documentElement).appendChild(iframe);
        } catch {
            // Ignorar si el DOM aún no permite inserción
        }
    }

    if (window === window.top) {
        ensureTcfApiLocator();
    }

    // Responder al protocolo postMessage oficial IAB TCF v2.2 (__tcfapiCall -> __tcfapiReturn)
    window.addEventListener('message', function (event) {
        const msg = event && event.data;
        if (!msg || typeof msg !== 'object') return;

        const call = msg.__tcfapiCall;
        if (!call || typeof call !== 'object') return;

        hijackedTcfApi(call.command, call.version, function (returnValue, success) {
            const response = {
                __tcfapiReturn: {
                    returnValue,
                    success,
                    callId: call.callId
                }
            };
            if (event.source && typeof event.source.postMessage === 'function') {
                event.source.postMessage(response, '*');
            }
        }, call.parameter);
    }, false);
})();
