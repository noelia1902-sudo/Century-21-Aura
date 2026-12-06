// ==UserScript==
// @name         Century 21 Aura · Cargador (auto-actualiza desde Vercel/GitHub)
// @namespace    https://github.com/noelia1902-sudo/century-21-aura
// @version      1.2.0
// @description  Instálalo UNA vez. Descarga y ejecuta siempre la última versión del extractor C21 Aura (Vercel, con GitHub de respaldo).
// @match        https://21online.century21.pe/*
// @run-at       document-start
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @grant        GM_download
// @grant        unsafeWindow
// @connect      century-21-aura.vercel.app
// @connect      raw.githubusercontent.com
// @connect      ukvpzyzlrapzohjuwgxi.supabase.co
// @connect      supabase.co
// @updateURL    https://century-21-aura.vercel.app/c21-aura-loader.user.js
// @downloadURL  https://century-21-aura.vercel.app/c21-aura-loader.user.js
// ==/UserScript==

/*
 * Cómo funciona
 *  - Al abrir 21Online ejecuta al instante la copia guardada del extractor (rápido y sin depender de la red).
 *  - En segundo plano consulta GitHub; si hay una versión nueva la guarda y la usa en la siguiente carga
 *    (o de inmediato si todavía no había ninguna copia).
 *  - Fuentes en orden: tu Vercel (se publica solo con cada cambio en GitHub) y, de respaldo,
 *    GitHub directamente. La primera que responda gana.
 *  - No instales a la vez este cargador y c21-aura.user.js: usa solo uno de los dos.
 */
(function () {
  'use strict';

  const REPO = 'noelia1902-sudo/century-21-aura';
  const FILE = 'tampermonkey/c21-aura.user.js';
  const SOURCES = [
    ['Vercel', 'https://century-21-aura.vercel.app/c21-aura.user.js'],
    ['GitHub main', `https://raw.githubusercontent.com/${REPO}/main/${FILE}`],
    ['GitHub rama de trabajo', `https://raw.githubusercontent.com/${REPO}/claude/peaceful-faraday-u4civh/${FILE}`],
  ];
  const CHECK_EVERY_MIN = 5;

  const W = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  const cache = GM_getValue('loader_cache', null); // { code, version, branch, fetchedAt }
  let ran = false;

  const versionOf = (code) => ((code.match(/@version\s+([^\s]+)/) || [])[1] || '?');

  function run(code, origin) {
    if (ran) return;
    ran = true;
    try {
      // Se ejecuta con los mismos permisos GM_* que tiene este cargador.
      const LOADER = { version: (typeof GM_info !== 'undefined' && GM_info.script.version) || '?', source: origin };
      new Function('GM_getValue', 'GM_setValue', 'GM_xmlhttpRequest', 'GM_download', 'unsafeWindow', 'C21_LOADER', code + '\n//# sourceURL=c21-aura.user.js')(
        GM_getValue, GM_setValue, GM_xmlhttpRequest, typeof GM_download === 'function' ? GM_download : undefined, W, LOADER
      );
      console.info(`[C21 Aura] extractor v${versionOf(code)} (${origin})`);
    } catch (e) {
      console.error('[C21 Aura] error al ejecutar el extractor', e);
    }
  }

  function get(url) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'GET', url, timeout: 15000, headers: { 'Cache-Control': 'no-cache' },
        onload: (r) => (r.status === 200 ? resolve(r.responseText) : reject(new Error('HTTP ' + r.status))),
        onerror: () => reject(new Error('red')), ontimeout: () => reject(new Error('timeout')),
      });
    });
  }

  async function update() {
    for (const [branch, url] of SOURCES) {
      try {
        const code = await get(`${url}?t=${Date.now()}`);
        if (!/==UserScript==/.test(code) || !/C21Aura/.test(code)) continue; // respuesta no válida
        const v = versionOf(code);
        const changed = !cache || cache.code !== code;
        GM_setValue('loader_cache', { code, version: v, branch, fetchedAt: Date.now() });
        if (changed && cache) console.info(`[C21 Aura] nueva versión v${v} descargada de "${branch}" — se usará al recargar la página.`);
        if (!ran) run(code, branch);
        // El aviso «Actualizar a vX» aparece dentro de la sección C21 Aura de la página.
        return;
      } catch (e) { /* probar la siguiente rama */ }
    }
    if (!ran) console.warn('[C21 Aura] no se pudo descargar el extractor (Vercel/GitHub) y no hay copia guardada.');
  }

  // 1) Ejecutar la copia guardada de inmediato (a tiempo de interceptar las peticiones de la página)
  if (cache && cache.code) run(cache.code, `copia guardada · ${cache.branch}`);

  // 2) Buscar actualización (si no hay copia, o si pasó el intervalo)
  if (!cache || Date.now() - (cache.fetchedAt || 0) > CHECK_EVERY_MIN * 60000) update();
})();
