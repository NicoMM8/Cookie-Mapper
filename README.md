# Cookie-Mapper v2.0 — Plataforma Forense de Auditoría AdTech

Plataforma de investigación técnica y *Legal Tech* diseñada para auditar el cumplimiento del estándar **IAB TCF v2.2**, interceptar subastas **RTB (Prebid.js)** y sincronizaciones de identificadores (*Cookie Syncing*), modelar la topología en **Neo4j** y automatizar solicitudes **RGPD (Art. 17 y 21)**.

## Qué hace Cookie-Mapper v2.0

### 1. Extracción Forense y Auditoría Multi-Modo (`src/batch-auditor.js`)
* **Modos de auditoría:** `--mode=accept`, `--mode=reject` y `--mode=compare` (dos contextos aislados por dominio: rechazo vs aceptación) para detectar rastreo previo al consentimiento o tras pulsar *Rechazar*.
* **Interacción multi-CMP y multi-iframe:** Didomi, OneTrust, Quantcast, Sourcepoint, Cookiebot, Sibbo, TrustArc y heurística accesible genérica (`src/crawler/cmp-interactor.js`).
* **Extracción multi-fuente de TCString:** `window.__tcfapi('getTCData')`, cookies (`euconsent-v2`, `euconsent`) y `localStorage`.
* **Cadena de custodia:** cada captura `.har` válida se sella con hash **SHA-256** junto a su manifiesto `.json` (los `.har` huérfanos sin evidencia se eliminan automáticamente).
* **Seguridad de rutas:** sanitización de nombres de archivo y prevención de *path traversal* (`src/utils/security.js`).

### 2. Detector Forense de Cookie Syncing y RTB (`src/crawler/network-sniffer.js`)
* **Resolución real de eTLD+1** mediante `tldts` (Public Suffix List).
* **Filtrado anti falsos positivos:** excluye CDNs, fuentes, vídeo, captchas y CMPs (`src/data/adtech-domains.js`). Solo registra aristas entre terceros cuando existe señal forense explícita (`redirect_30x` o `referer_uid_param` con AdTech conocido).
* **Deduplicación por dominio** con contador de frecuencia (`count`) y tipo de evidencia (`evidenceType`).
* **Normalización económica RTB:** espera condicionada sobre `window.pbjs` (sin pausas ciegas de 10 s) y conversión aproximada a **EUR** conservando importe y divisa originales.

### 3. Catálogos IAB Oficiales y Clasificación Legal Honesta (`src/intel/`)
* **Caché de 24 h** en `cache/` para la **IAB GVL v3** (`vendor-list.json`) y la **IAB CMP List v2** (`cmp-list.json`), resolviendo nombres reales de CMPs (incluidas entradas legacy `CMP_ID_N`) y URLs oficiales de privacidad de cada vendor.
* **Clasificación jurisdiccional transparente (Art. 44-49 RGPD)** en 6 niveles: `EEE`, `ADEQUACY` (Art. 45), `DPF` (UE-EE.UU.), `NO_ADEQUACY` (sin DPF verificado), `HIGH_RISK` y `UNKNOWN` (**no** se asume EE.UU. ni UE por el TLD `.com`/`.net`/`.io`).
* La cobertura exacta de transferencias verificadas vs no verificadas se muestra de forma explícita en el dashboard.

### 4. Grafo Topológico Neo4j y Dashboard Modular
* **Persistencia transaccional** con `UNWIND` y `MERGE` por lotes (`src/mapper/graph-builder.js`), agregación de pujas por `(Website, Bidder)` y propagación real de errores.
* **Dashboard autocontenido** dividido en `src/reports/queries.js`, `src/reports/template.js` y `src/reports/generate-dashboard.js`, con escape HTML/JSON seguro contra XSS, filtros por nivel legal, ordenación de tablas, Chart.js y gauge Canvas 2D.

### 5. Automatización Legal RGPD (`src/rgpd/legal-automator.js`)
* Genera cartas Art. 17/21 en `output/cartas_rgpd/` incluyendo **ID IAB**, **dominios donde se detectó el proveedor** y **URL de privacidad/DPO** de la GVL v3.
* Nombres de archivo sin colisiones (`Supresion_Art17_<id>_<nombre>.md`) y un índice CSV (`indice_dpo.csv`) para seguimiento de envíos.

### 6. Extensión Chrome Manifest V3 (`extension/`)
* Inyección directa en `world: "MAIN"` a `document_start` en todos los frames (sin script puente).
* `TCString` v2.2 válido (`policyVersion: 4`, 0 vendors, 0 purposes, 0 legitimate interests) generado y verificado con `@iabtechlabtcf/core`.
* Soporte para drenaje de colas previas `window.__tcfapi.a`, comandos `ping`/`getTCData`/`getInAppTCData`/`addEventListener`/`removeEventListener`, iframe `__tcfapiLocator` y puente `postMessage`.

## Pila Tecnológica
- **Node.js ≥ 20** (con `node:test` nativo)
- **Playwright** (Chromium)
- **Neo4j 5 Community & Cypher** (`neo4j-driver`)
- **@iabtechlabtcf/core** (TCF v2.2)
- **tldts** (Public Suffix List)
- **Chart.js** (panel HTML)

## Instalación y Configuración

```bash
# 1. Instalar dependencias
npm install

# 2. Instalar Chromium para Playwright
npx playwright install chromium

# 3. Configurar variables de entorno
cp .env.example .env
# Edita .env y define una contraseña segura en NEO4J_PASSWORD

# 4. Levantar Neo4j en localhost (puertos vinculados a 127.0.0.1)
docker compose up -d
```

## Comandos Disponibles

```bash
# Regenerar lista limpia de objetivos (targets.txt)
npm run targets

# Auditar en modo aceptar (por defecto)
npm run audit

# Auditar en modo rechazar o comparativo (rechazar vs aceptar)
npm run audit:reject
npm run audit:compare

# Ejemplo rápido sin Neo4j (solo evidencias firmadas en evidence/)
node src/batch-auditor.js --mode=compare --limit=5 --no-db

# Generar el dashboard HTML en output/dashboard.html (Neo4j u offline desde evidence/)
npm run dashboard
npm run dashboard:offline

# Generar cartas RGPD + indice_dpo.csv en output/cartas_rgpd/ (Neo4j u offline)
npm run rgpd
npm run rgpd:offline

# Verificar cadena de custodia SHA-256 de evidence/ (solo lectura por defecto)
node src/utils/verify-evidence.js --out=output/custody_report.json

# Verificación de sintaxis y tests unitarios
npm run lint:syntax
npm test
```

## Estructura del Proyecto

```text
src/
  batch-auditor.js          # Orquestador CLI multi-modo
  crawler/
    cmp-interactor.js       # Interacción multi-CMP/iframe y extracción TCString
    network-sniffer.js      # Análisis RTB/EUR y Cookie Syncing filtrado
  data/
    adtech-domains.js       # Listas anti-CDN, AdTech conocidos y FX a EUR
  db/
    neo4j-client.js         # Pool singleton Neo4j
    reset-db.js             # Vaciado de base de datos
  intel/
    catalogs.js             # Caché 24h de IAB GVL v3 y CMP List v2
    jurisdiction.js         # Registro jurisdiccional Art. 44-49 (6 niveles)
  mapper/
    graph-builder.js        # Persistencia transaccional en Neo4j
  reports/
    queries.js              # Consultas Cypher y métricas derivadas
    template.js             # Plantilla HTML segura (escapeHtml/safeJsonForScript)
    generate-dashboard.js   # CLI del dashboard
  rgpd/
    legal-automator.js      # Generador de cartas Art. 17/21 + índice CSV
  utils/
    security.js             # Sanitización de rutas/archivos y escape XSS
    top-sites-generator.js  # Generador limpio de targets.txt
extension/
  manifest.json             # MV3 con world: "MAIN"
  inject.js                 # Hijack TCF v2.2 + __tcfapiLocator
scripts/
  check-syntax.js           # Verificación node --check recursiva
tests/                      # Suite de tests unitarios (node:test)
```

## Limitaciones Conocidas
* La clasificación jurisdiccional depende de un registro curado (`src/intel/jurisdiction.js`) y **no** realiza todavía consultas en vivo a la API del *Data Privacy Framework*; por eso los dominios no catalogados se muestran explícitamente como `No verificada`.
* La conversión FX a EUR usa tipos de cambio estáticos de referencia para comparar pujas entre divisas.
* Las pruebas automatizadas en CI cubren sintaxis y lógica pura; la ejecución del crawler contra sitios reales requiere red y un entorno Neo4j activo.

## Referencias
1. **Reglamento (UE) 2016/679 (RGPD)** — Art. 17, 19, 21 y 44-49.
2. **Decisión de Ejecución (UE) 2023/1795** — Marco de Privacidad de Datos UE-EE.UU. (DPF).
3. **AEPD** — Guías técnicas sobre el uso de cookies y transferencias internacionales.
4. **Matte, C., Bielova, N., & Santos, C. (2020):** *Do Cookie Banners Respect my Choice? Measuring Legal Compliance of Banners from IAB Europe's TCF*. IEEE S&P.
5. **Nouwens, M. et al. (2020):** *Dark Patterns after the GDPR: Scraping Consent Pop-ups and Demonstrating their Influence*. ACM CHI.
