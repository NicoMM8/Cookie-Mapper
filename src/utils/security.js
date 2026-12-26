/**
 * @fileoverview Utilidades de seguridad para sanitización de nombres de archivo,
 * protección frente a path traversal y escape seguro en HTML/JSON embebido.
 */

const path = require('path');

const WINDOWS_RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/**
 * Sanitiza una cadena para usarla de forma segura como nombre de archivo o segmento.
 * Evita path traversal, caracteres de control y nombres reservados en Windows.
 *
 * @param {string} input Texto de entrada.
 * @param {number} [maxLen=80] Longitud máxima resultante.
 * @returns {string} Nombre de archivo seguro.
 */
function sanitizeFilename(input, maxLen = 80) {
    if (input === null || input === undefined) return 'unknown';

    let cleaned = String(input)
        .replace(/[\x00-\x1f\x7f]/g, '')
        .replace(/[\/\\]/g, '_')
        .replace(/\.\.+/g, '_')
        .replace(/[^a-zA-Z0-9._-]+/g, '_')
        .replace(/^[._-]+|[._-]+$/g, '');

    if (!cleaned || WINDOWS_RESERVED_NAMES.test(cleaned)) {
        cleaned = cleaned ? `_${cleaned}` : 'unknown';
    }

    if (WINDOWS_RESERVED_NAMES.test(cleaned)) {
        return 'unknown';
    }

    const limit = Math.max(1, maxLen);
    cleaned = cleaned.slice(0, limit).replace(/[._-]+$/g, '');

    return cleaned || 'unknown';
}

/**
 * Une un directorio base con un nombre de archivo asegurando que la ruta final
 * no escape fuera del directorio base (prevención de path traversal).
 *
 * @param {string} baseDir Directorio base permitido.
 * @param {string} filename Nombre de archivo (no se permiten rutas absolutas ni `..`).
 * @returns {string} Ruta absoluta validada.
 */
function safePathJoin(baseDir, filename) {
    const resolvedBase = path.resolve(baseDir);
    if (typeof filename !== 'string' || !filename.trim()) {
        throw new Error('Invalid filename provided to safePathJoin');
    }

    const resolvedTarget = path.resolve(resolvedBase, filename);
    const relative = path.relative(resolvedBase, resolvedTarget);

    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
        throw new Error(`Path traversal detected: "${filename}" escapes "${resolvedBase}"`);
    }

    return resolvedTarget;
}

/**
 * Escapa caracteres especiales de HTML para prevenir XSS en plantillas HTML.
 *
 * @param {*} value Valor a escapar.
 * @returns {string} Cadena segura para interpolar en HTML o atributos.
 */
function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/**
 * Serializa datos como JSON seguro para embeber dentro de una etiqueta `<script>`.
 * Escapa `<`, `>`, `&`, U+2028 y U+2029 para evitar cierres prematuros de script o XSS.
 *
 * @param {*} data Valor serializable en JSON.
 * @returns {string} Representación JSON segura.
 */
function safeJsonForScript(data) {
    const json = JSON.stringify(data);
    if (json === undefined) return 'null';
    return json
        .replace(/</g, '\\u003c')
        .replace(/>/g, '\\u003e')
        .replace(/&/g, '\\u0026')
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029');
}

module.exports = {
    sanitizeFilename,
    safePathJoin,
    escapeHtml,
    safeJsonForScript
};
