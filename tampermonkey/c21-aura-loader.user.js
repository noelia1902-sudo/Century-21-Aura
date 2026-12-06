// ==UserScript==
// @name         Century 21 Aura · Cargador (auto-actualiza desde GitHub)
// @namespace    https://github.com/noelia1902-sudo/century-21-aura
// @version      1.0.0
// @description  Instálalo UNA vez. Descarga y ejecuta siempre la última versión del extractor C21 Aura desde GitHub.
// @match        https://21online.century21.pe/*
// @run-at       document-start
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @grant        GM_download
// @grant        unsafeWindow
// @connect      raw.githubusercontent.com
// @connect      ukvpzyzlrapzohjuwgxi.supabase.co
// @connect      supabase.co
// ==/UserScript==

/*
 * Cómo funciona
 *  - Al abrir 21Online ejecuta al instante la copia guardada del extractor (rápido y sin depender de la red).
 *  - En segundo plano consulta GitHub; si hay una versión nueva la guarda y la usa en la siguiente carga
 *    (o de inmediato si todavía no había ninguna copia).
 *  - Prueba las ramas en orden: la primera que exista gana.
 *  - No instales a la vez este cargador y c21-aura.user.js: usa solo uno de los dos.
 */
(function () {
  'use strict';

  const REPO = 'noelia1902-sudo/century-21-aura';
  const FILE = 'tampermonkey/c21-aura.user.js';
  const BRANCHES = ['main', 'claude/peaceful-faraday-u4civh'];
  const CHECK_EVERY_MIN = 5; // GitHub cachea los archivos ~5 minutos

  const W = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  const cache = GM_getValue('loader_cache', null); // { code, version, branch, fetchedAt }
  let ran = false;

  const versionOf = (code) => ((code.match(/@version\s+([^\s]+)/) || [])[1] || '?');
  const newer = (a, b) => {
    const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
    return false;
  };

  function run(code, origin) {
    if (ran) return;
    ran = true;
    try {
      // Se ejecuta con los mismos permisos GM_* que tiene este cargador.
      new Function('GM_getValue', 'GM_setValue', 'GM_xmlhttpRequest', 'GM_download', 'unsafeWindow', code + '\n//# sourceURL=c21-aura.user.js')(
        GM_getValue, GM_setValue, GM_xmlhttpRequest, typeof GM_download === 'function' ? GM_download : undefined, W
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
    for (const branch of BRANCHES) {
      try {
        const code = await get(`https://raw.githubusercontent.com/${REPO}/${branch}/${FILE}?t=${Date.now()}`);
        if (!/==UserScript==/.test(code) || !/C21Aura/.test(code)) continue; // respuesta no válida
        const v = versionOf(code);
        const changed = !cache || cache.code !== code;
        GM_setValue('loader_cache', { code, version: v, branch, fetchedAt: Date.now() });
        if (changed && cache) console.info(`[C21 Aura] nueva versión v${v} descargada de "${branch}" — se usará al recargar la página.`);
        if (!ran) run(code, 'GitHub ' + branch);
        else if (changed && cache && newer(v, cache.version)) toast(`C21 Aura v${v} disponible · recarga la página`);
        return;
      } catch (e) { /* probar la siguiente rama */ }
    }
    if (!ran) console.warn('[C21 Aura] no se pudo descargar el extractor desde GitHub y no hay copia guardada.');
  }

  function toast(msg) {
    const show = () => {
      const t = document.createElement('div');
      t.textContent = msg;
      t.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:84px;z-index:2147483002;background:#1d1d1b;color:#fff;padding:10px 16px;border-radius:10px;font:14px system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.25);cursor:pointer';
      t.onclick = () => location.reload();
      document.body.appendChild(t);
      setTimeout(() => t.remove(), 8000);
    };
    document.body ? show() : addEventListener('DOMContentLoaded', show);
  }

  // 1) Ejecutar la copia guardada de inmediato (a tiempo de interceptar las peticiones de la página)
  if (cache && cache.code) run(cache.code, `copia guardada · ${cache.branch}`);

  // 2) Buscar actualización (si no hay copia, o si pasó el intervalo)
  if (!cache || Date.now() - (cache.fetchedAt || 0) > CHECK_EVERY_MIN * 60000) update();
})();
