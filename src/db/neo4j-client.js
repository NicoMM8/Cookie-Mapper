/**
 * @fileoverview Cliente Singleton para gestionar la conexión del pool con Neo4j.
 */

const neo4j = require('neo4j-driver');
require('dotenv').config();

const uri = process.env.NEO4J_URI || 'bolt://127.0.0.1:7687';
const user = process.env.NEO4J_USER || 'neo4j';
const password = process.env.NEO4J_PASSWORD || '';

let driver;
let warnedMissingPassword = false;

/**
 * Inicializa y devuelve la conexión al driver de Neo4j.
 * @returns {neo4j.Driver} Instancia del driver de Neo4j.
 */
function getDriver() {
    if (!driver) {
        if (!password && !warnedMissingPassword) {
            warnedMissingPassword = true;
            console.warn('[NEO4J] Advertencia: NEO4J_PASSWORD no está definido en el entorno (.env).');
        }
        driver = neo4j.driver(uri, neo4j.auth.basic(user, password));
    }
    return driver;
}

/**
 * Verifica que la instancia de Neo4j sea accesible y las credenciales válidas.
 * @returns {Promise<void>}
 */
async function verifyConnectivity() {
    const activeDriver = getDriver();
    await activeDriver.verifyConnectivity();
}

/**
 * Cierra la conexión de forma segura, liberando los recursos de red.
 */
async function closeDriver() {
    if (driver) {
        await driver.close();
        driver = null;
    }
}

module.exports = {
    getDriver,
    verifyConnectivity,
    closeDriver
};
