// ==UserScript==
// @name         Century 21 Aura · Extractor 21Online → Supabase
// @namespace    https://github.com/noelia1902-sudo/century-21-aura
// @version      1.3.0
// @description  Acelera 21Online (más filas por página, sin animaciones), lo adapta al celular y extrae tus propiedades de forma ordenada hacia Supabase.
// @match        https://21online.century21.pe/*
// @run-at       document-start
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @grant        GM_download
// @grant        unsafeWindow
// @connect      ukvpzyzlrapzohjuwgxi.supabase.co
// @connect      supabase.co
// @connect      century-21-aura.vercel.app
// @updateURL    https://century-21-aura.vercel.app/c21-aura.user.js
// @downloadURL  https://century-21-aura.vercel.app/c21-aura.user.js
// ==/UserScript==

(function () {
  'use strict';

  /* ------------------------------------------------------------------ *
   *  Configuración (editable desde el panel ⚙)                          *
   * ------------------------------------------------------------------ */
  const DEFAULTS = {
    supabaseUrl: 'https://ukvpzyzlrapzohjuwgxi.supabase.co',
    supabaseKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVrdnB6eXpscmFwem9oanV3Z3hpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY1ODY1OTksImV4cCI6MjExMjE2MjU5OX0.YXx0a_9jPYFpvbGwABTAMeCrqawz2hl3j-xJaF_BS3c',
    table: 'propiedades',
    dashboardUrl: 'https://century-21-aura.vercel.app/',
    agentName: '',        // se guarda en "captado_por" para filtrar "mis propiedades"
    fastMode: true,       // más filas por página + sin animaciones
    perPage: 200,         // filas a pedir por página en las tablas
    autoSend: false,      // enviar a Supabase automáticamente tras cada captura
    maxPages: 100,        // límite de páginas al recorrer
  };

  const GM = {
    get: (k, d) => (typeof GM_getValue === 'function' ? GM_getValue(k, d) : JSON.parse(localStorage.getItem('c21aura_' + k) ?? 'null') ?? d),
    set: (k, v) => (typeof GM_setValue === 'function' ? GM_setValue(k, v) : localStorage.setItem('c21aura_' + k, JSON.stringify(v))),
  };
  const cfg = Object.assign({}, DEFAULTS, GM.get('config', {}));
  const saveCfg = () => GM.set('config', cfg);
  const W = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  if (W.C21Aura) { const p = document.getElementById('c21aura-panel'); if (p) p.classList.remove('min'); return; } // ya cargado (p. ej. marcador pulsado dos veces)

  /* ------------------------------------------------------------------ *
   *  Almacén local de propiedades capturadas (sobrevive recargas)       *
   * ------------------------------------------------------------------ */
  const store = {
    items: GM.get('items', {}),   // c21_id -> { data, sent: bool }
    save() { GM.set('items', this.items); },
    count() { return Object.keys(this.items).length; },
    pending() { return Object.values(this.items).filter((i) => !i.sent).length; },
    clear() { this.items = {}; this.save(); },
    upsert(rec) {
      const weak = rec._weak; delete rec._weak;
      // Deduplicar: la misma propiedad puede llegar por tabla (solo código) y por API (id real)
      if (rec.codigo) {
        const twinKey = Object.keys(this.items).find((k) => k !== rec.c21_id && this.items[k].data.codigo === rec.codigo);
        if (twinKey) {
          const twin = this.items[twinKey];
          if (weak || !twin.weak) rec.c21_id = twinKey;                        // usar la clave ya existente
          else { delete this.items[twinKey]; this.items[rec.c21_id] = this.items[rec.c21_id] || { data: twin.data, sent: false }; this.items[rec.c21_id].data.c21_id = rec.c21_id; }
        }
      }
      const prev = this.items[rec.c21_id];
      const merged = Object.assign({}, prev ? prev.data : {}, stripEmpty(rec));
      merged.raw = Object.assign({}, prev && prev.data.raw, rec.raw);
      const changed = !prev || JSON.stringify(prev.data) !== JSON.stringify(merged);
      this.items[rec.c21_id] = { data: merged, sent: prev && !changed ? prev.sent : false, weak: prev ? prev.weak && weak : weak };
      return changed;
    },
  };

  /* ------------------------------------------------------------------ *
   *  Normalización de campos (español / inglés → columnas Supabase)    *
   * ------------------------------------------------------------------ */
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');

  const SYNONYMS = {
    c21_id: ['id', 'idpropiedad', 'propiedadid', 'propertyid', 'listingid', 'idinmueble', 'inmuebleid', 'idlisting'],
    codigo: ['codigo', 'code', 'cod', 'referencia', 'reference', 'ref', 'mls', 'mlsid', 'listingcode', 'codigopropiedad', 'codigointerno', 'clave'],
    titulo: ['titulo', 'title', 'nombre', 'name', 'headline', 'descripcioncorta', 'nombrepropiedad'],
    tipo: ['tipo', 'tipopropiedad', 'propertytype', 'type', 'tipoinmueble', 'categoria', 'tipodepropiedad', 'subtipo', 'clase'],
    operacion: ['operacion', 'tipooperacion', 'transaction', 'transactiontype', 'operation', 'negocio', 'tipodeoperacion', 'modalidad'],
    estado: ['estado', 'status', 'estatus', 'situacion', 'estadopropiedad', 'estadolisting'],
    precio: ['precio', 'price', 'valor', 'precioventa', 'precioalquiler', 'listprice', 'monto', 'preciolista', 'preciousd', 'preciopublicado'],
    moneda: ['moneda', 'currency', 'divisa', 'tipomoneda'],
    direccion: ['direccion', 'address', 'calle', 'ubicacion', 'domicilio', 'direccioncompleta'],
    distrito: ['distrito', 'district', 'barrio', 'colonia', 'zona', 'localidad', 'urbanizacion'],
    provincia: ['provincia', 'province', 'ciudad', 'city', 'municipio'],
    departamento: ['departamento', 'region', 'state', 'dpto'],
    area_total: ['areatotal', 'area', 'superficie', 'superficietotal', 'm2', 'metros', 'lotsize', 'areaterreno', 'terreno', 'areatotalm2', 'mts2'],
    area_construida: ['areaconstruida', 'superficieconstruida', 'areatechada', 'builtarea', 'construccion', 'areaconstruidam2', 'areautil'],
    dormitorios: ['dormitorios', 'habitaciones', 'recamaras', 'bedrooms', 'cuartos', 'dorm', 'ambientes'],
    banos: ['banos', 'bathrooms', 'baths', 'banoscompletos'],
    cocheras: ['cocheras', 'estacionamientos', 'parking', 'garage', 'garajes', 'parqueos', 'cochera'],
    agente: ['agente', 'asesor', 'agent', 'broker', 'captador', 'agentname', 'nombreagente', 'asesorcomercial', 'responsable'],
    url: ['url', 'link', 'enlace', 'href', 'permalink'],
    imagen_url: ['imagen', 'image', 'foto', 'photo', 'thumbnail', 'portada', 'img', 'mainimage', 'fotoprincipal', 'imagenprincipal', 'thumb'],
    fecha_publicacion: ['fechapublicacion', 'fecha', 'createdat', 'fechaalta', 'publishedat', 'fechacreacion', 'date', 'fechaingreso', 'fechaderegistro'],
  };
  const KEYMAP = {};
  for (const [col, list] of Object.entries(SYNONYMS)) for (const s of list) KEYMAP[s] = KEYMAP[s] || col;

  function mapKey(key) {
    const parts = String(key).split('.');
    const full = norm(parts.join(''));
    const last = norm(parts[parts.length - 1]);
    if (KEYMAP[full]) return KEYMAP[full];
    if (KEYMAP[last]) return KEYMAP[last];
    // coincidencias parciales para cabeceras tipo "Precio (US$)"
    for (const [col, list] of Object.entries(SYNONYMS)) {
      if (col === 'c21_id') continue;
      if (list.some((s) => s.length >= 4 && last.startsWith(s))) return col;
    }
    return null;
  }

  function parseNumber(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return isFinite(v) ? v : null;
    let s = String(v).replace(/[^\d.,-]/g, '');
    if (!s || !/\d/.test(s)) return null;
    const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
    if (lc > -1 && ld > -1) s = lc > ld ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    else if (lc > -1) s = /,\d{3}(?!\d)/.test(s) && !/,\d{1,2}$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
    else if ((s.match(/\./g) || []).length > 1 || /^-?\d{1,3}\.\d{3}$/.test(s)) s = s.replace(/\./g, ''); // 250.000 = miles
    const n = parseFloat(s);
    return isFinite(n) ? n : null;
  }
  function parseCurrency(v) {
    const s = String(v || '').toUpperCase();
    if (/US\$|USD|\$\s*US|DOLAR/.test(s)) return 'USD';
    if (/S\/|PEN|SOLES|S\.\//.test(s)) return 'PEN';
    if (/€|EUR/.test(s)) return 'EUR';
    if (/\$/.test(s)) return 'USD';
    return null;
  }
  function parseDate(v) {
    if (!v) return null;
    const s = String(v).trim();
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
    if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    return null;
  }
  function textOf(v) {
    if (v == null) return null;
    if (typeof v === 'object') return v.nombre || v.name || v.descripcion || v.label || v.text || v.title || null;
    const s = String(v).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    return s || null;
  }
  function stripEmpty(o) {
    const r = {};
    for (const [k, v] of Object.entries(o)) if (v !== null && v !== undefined && v !== '' && !(typeof v === 'number' && isNaN(v))) r[k] = v;
    return r;
  }
  function hash(str) {
    let h = 5381;
    for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }
  function absUrl(u) {
    try { return u ? new URL(u, location.href).href : null; } catch { return null; }
  }

  function flatten(obj, prefix = '', out = {}, depth = 0) {
    for (const [k, v] of Object.entries(obj || {})) {
      const key = prefix ? prefix + '.' + k : k;
      if (v && typeof v === 'object' && !Array.isArray(v) && depth < 3) {
        if (!textOf(v) || Object.keys(v).length > 3) flatten(v, key, out, depth + 1);
        else out[key] = textOf(v);
      } else if (Array.isArray(v)) {
        if (v.length && typeof v[0] !== 'object') out[key] = v.join(', ');
        else if (v.length && v[0] && typeof v[0] === 'object' && /foto|image|img|photo|galer/i.test(k)) out[key] = v[0].url || v[0].src || v[0].path || null;
      } else out[key] = v;
    }
    return out;
  }

  /** Convierte un objeto cualquiera (JSON o fila de tabla) en registro normalizado. */
  function normalize(raw, origen) {
    const flat = flatten(raw);
    const rec = {};
    let mapped = 0;
    for (const [k, v] of Object.entries(flat)) {
      const col = mapKey(k);
      if (!col || v == null || v === '' || rec[col] != null) continue;
      mapped++;
      switch (col) {
        case 'precio':
          rec.precio = parseNumber(v);
          if (!rec.moneda) rec.moneda = parseCurrency(v);
          break;
        case 'area_total': case 'area_construida': case 'banos':
          rec[col] = parseNumber(v); break;
        case 'dormitorios': case 'cocheras': {
          const n = parseNumber(v); rec[col] = n == null ? null : Math.round(n); break;
        }
        case 'moneda': rec.moneda = parseCurrency(v) || textOf(v); break;
        case 'fecha_publicacion': rec.fecha_publicacion = parseDate(v); break;
        case 'url': case 'imagen_url': rec[col] = absUrl(textOf(v)); break;
        case 'c21_id': case 'codigo': rec[col] = String(textOf(v) ?? v).trim(); break;
        default: rec[col] = textOf(v);
      }
    }
    // Operación deducida del texto si no viene explícita
    const blob = JSON.stringify(flat).toLowerCase();
    if (!rec.operacion) {
      if (/alquiler|rent|arriendo/.test(blob)) rec.operacion = 'Alquiler';
      else if (/venta|sale|vende/.test(blob)) rec.operacion = 'Venta';
    }
    if (rec.operacion) rec.operacion = /alqu|rent|arri/i.test(rec.operacion) ? 'Alquiler' : /vent|sale/i.test(rec.operacion) ? 'Venta' : rec.operacion;
    const useful = ['precio', 'direccion', 'distrito', 'tipo', 'dormitorios', 'area_total', 'codigo', 'titulo', 'operacion'].filter((c) => rec[c] != null).length;
    if (useful < 2) return null;
    if (!rec.c21_id) rec._weak = true;
    if (!rec.c21_id) rec.c21_id = rec.codigo || (rec.url && (rec.url.match(/\/(\d{3,})(?:[/?#]|$)/) || [])[1]) || 'h' + hash([rec.titulo, rec.direccion, rec.precio, rec.tipo].join('|'));
    rec.c21_id = String(rec.c21_id);
    if (cfg.agentName) rec.captado_por = cfg.agentName;
    rec.origen = origen;
    rec.raw = flat;
    return stripEmpty(rec);
  }

  /* ------------------------------------------------------------------ *
   *  1) MODO RÁPIDO: más filas por página en las peticiones AJAX        *
   * ------------------------------------------------------------------ */
  const PAGE_PARAMS = [
    /((?:^|[?&])pagination(?:%5B|\[)perpage(?:%5D|\])=)(\d+)/i,  // KTDatatable (Metronic)
    /((?:^|[?&])length=)(\d+)/i,                                  // DataTables
    /((?:^|[?&])(?:per_?page|perPage|limit|pageSize|page_size)=)(\d+)/i,
  ];
  function boostParams(str) {
    if (!cfg.fastMode || typeof str !== 'string') return str;
    for (const re of PAGE_PARAMS) {
      str = str.replace(re, (m, pre, n) => (Number(n) > 0 && Number(n) < cfg.perPage ? pre + cfg.perPage : m));
    }
    return str;
  }
  function boostBody(body) {
    if (!cfg.fastMode || !body) return body;
    if (typeof body === 'string') {
      if (body.trim().startsWith('{')) {
        try {
          const j = JSON.parse(body);
          for (const k of ['perpage', 'perPage', 'per_page', 'length', 'limit', 'pageSize']) if (typeof j[k] === 'number' && j[k] < cfg.perPage) j[k] = cfg.perPage;
          if (j.pagination && j.pagination.perpage < cfg.perPage) j.pagination.perpage = cfg.perPage;
          return JSON.stringify(j);
        } catch { return body; }
      }
      return boostParams(body);
    }
    if (body instanceof W.FormData || body instanceof W.URLSearchParams) {
      for (const k of ['pagination[perpage]', 'length', 'per_page', 'perPage', 'limit']) {
        const v = body.get(k);
        if (v && Number(v) > 0 && Number(v) < cfg.perPage) body.set(k, String(cfg.perPage));
      }
    }
    return body;
  }

  /* ------------------------------------------------------------------ *
   *  2) CAPTURA: intercepta respuestas JSON (XHR + fetch)               *
   * ------------------------------------------------------------------ */
  function findArrays(node, out = [], depth = 0) {
    if (!node || depth > 5) return out;
    if (Array.isArray(node)) {
      if (node.length && node.filter((x) => x && typeof x === 'object' && !Array.isArray(x)).length >= Math.ceil(node.length * 0.8)) out.push(node);
      else node.slice(0, 50).forEach((x) => findArrays(x, out, depth + 1));
    } else if (typeof node === 'object') {
      const keys = Object.keys(node);
      // objeto individual (ej. detalle de propiedad)
      if (keys.length >= 5 && depth <= 1) out.push([node]);
      for (const k of keys) findArrays(node[k], out, depth + 1);
    }
    return out;
  }
  function ingestJSON(json, source) {
    let n = 0;
    for (const arr of findArrays(json)) {
      for (const obj of arr) {
        const rec = normalize(obj, 'api');
        if (rec && store.upsert(rec)) n++;
      }
    }
    if (n) {
      store.save();
      log(`+${n} desde ${source}`);
      ui.refresh();
      maybeAutoSend();
    }
  }
  function tryParse(text) {
    if (!text || typeof text !== 'string') return null;
    const t = text.trim();
    if (!(t.startsWith('{') || t.startsWith('['))) return null;
    try { return JSON.parse(t); } catch { return null; }
  }

  function installHooks() {
    const XHR = W.XMLHttpRequest && W.XMLHttpRequest.prototype;
    if (XHR && !XHR.__c21aura) {
      XHR.__c21aura = true;
      const open = XHR.open, send = XHR.send;
      XHR.open = function (method, url, ...rest) {
        this.__c21url = String(url);
        return open.call(this, method, boostParams(String(url)), ...rest);
      };
      XHR.send = function (body) {
        this.addEventListener('load', () => {
          try {
            const type = this.getResponseHeader('content-type') || '';
            if (!/json|javascript|text/.test(type)) return;
            const json = this.responseType === 'json' ? this.response : tryParse(this.responseText);
            if (json) ingestJSON(json, shortUrl(this.__c21url));
          } catch (e) { /* ignorar */ }
        });
        return send.call(this, boostBody(body));
      };
    }
    if (W.fetch && !W.fetch.__c21aura) {
      const origFetch = W.fetch;
      const hooked = function (input, init) {
        try {
          if (typeof input === 'string') input = boostParams(input);
          if (init && init.body) init.body = boostBody(init.body);
        } catch { /* ignorar */ }
        const url = typeof input === 'string' ? input : input && input.url;
        return origFetch.call(this, input, init).then((res) => {
          try {
            const type = res.headers.get('content-type') || '';
            if (/json/.test(type)) res.clone().json().then((j) => ingestJSON(j, shortUrl(url))).catch(() => {});
          } catch { /* ignorar */ }
          return res;
        });
      };
      hooked.__c21aura = true;
      W.fetch = hooked;
    }
  }
  const shortUrl = (u) => { try { return new URL(u, location.href).pathname; } catch { return String(u); } };

  /* ------------------------------------------------------------------ *
   *  3) CAPTURA: lectura del HTML (tablas, KTDatatable, fichas)         *
   * ------------------------------------------------------------------ */
  const clean = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');

  function scrapeTables() {
    const results = [];
    // a) tablas HTML clásicas y DataTables
    document.querySelectorAll('table').forEach((table) => {
      if (table.closest('#c21aura-panel')) return;
      let headers = [...table.querySelectorAll('thead th')].map(clean);
      let rows = [...table.querySelectorAll('tbody tr')];
      if (!headers.length) {
        const first = table.querySelector('tr');
        headers = first ? [...first.children].map(clean) : [];
        rows = rows.slice(1);
      }
      if (headers.filter(Boolean).length < 2) return;
      rows.forEach((tr) => results.push(rowToObj(headers, [...tr.children], tr)));
    });
    // b) KTDatatable (Metronic convierte la tabla en divs/spans)
    document.querySelectorAll('.datatable.datatable-default, .datatable').forEach((dt) => {
      if (dt.tagName === 'TABLE') return;
      const head = dt.querySelector('.datatable-head .datatable-row');
      if (!head) return;
      const headers = [...head.querySelectorAll('.datatable-cell')].map(clean);
      dt.querySelectorAll('.datatable-body .datatable-row').forEach((row) => results.push(rowToObj(headers, [...row.querySelectorAll(':scope > .datatable-cell')], row)));
    });
    // c) tarjetas de propiedades (listados tipo grilla)
    document.querySelectorAll('[class*="property"], [class*="propiedad"], [class*="listing"], .card').forEach((card) => {
      if (card.closest('#c21aura-panel') || card.querySelector('table') || card.closest('table')) return;
      const txt = clean(card);
      if (txt.length < 20 || txt.length > 1500 || !/(US\$|S\/|\$)\s?[\d.,]+/.test(txt)) return;
      const obj = {};
      card.querySelectorAll('[class]').forEach((el) => {
        const key = [...el.classList].map(mapKey).find(Boolean);
        if (key && !obj[key] && el.children.length === 0) obj[key] = clean(el);
      });
      const price = txt.match(/(US\$|S\/\.?|\$)\s?[\d.,]+/);
      if (price && !obj.precio) obj.precio = price[0];
      const d = txt.match(/(\d+)\s*(dorm|hab)/i); if (d) obj.dormitorios = d[1];
      const b = txt.match(/(\d+)\s*bañ/i); if (b) obj.banos = b[1];
      const a = txt.match(/([\d.,]+)\s*m(²|2)/i); if (a) obj.area_total = a[1];
      const h = card.querySelector('h1,h2,h3,h4,h5,.title,.card-title'); if (h) obj.titulo = clean(h);
      decorateLinks(obj, card);
      results.push(obj);
    });
    return results;
  }
  function rowToObj(headers, cells, rowEl) {
    const obj = {};
    cells.forEach((td, i) => {
      const h = headers[i];
      if (!h) return;
      obj[h] = clean(td);
      const img = td.querySelector('img');
      if (img && !obj.imagen) obj.imagen = img.getAttribute('data-src') || img.src;
    });
    decorateLinks(obj, rowEl);
    return obj;
  }
  function decorateLinks(obj, el) {
    const a = [...el.querySelectorAll('a[href]')].find((x) => /propiedad|property|inmueble|listing|ver|show|detalle|edit/i.test(x.getAttribute('href')) && !/^javascript|#$/.test(x.getAttribute('href')));
    if (a && !obj.url) obj.url = a.href;
    const idAttr = el.getAttribute && (el.getAttribute('data-id') || el.getAttribute('data-row-id') || el.getAttribute('data-property-id'));
    if (idAttr && !obj.id) obj.id = idAttr;
    if (!obj.id) {
      const cb = el.querySelector && el.querySelector('input[type=checkbox][value]');
      if (cb && /^\d+$/.test(cb.value)) obj.id = cb.value;
    }
    if (!obj.imagen) {
      const img = el.querySelector && el.querySelector('img');
      if (img) obj.imagen = img.getAttribute('data-src') || img.src;
    }
  }

  /** Ficha de detalle: pares etiqueta/valor (label+input, dt/dd, th/td, "Etiqueta: valor"). */
  function scrapeDetail() {
    const obj = {};
    const put = (k, v) => { k = clean({ textContent: k }).replace(/[:*]+$/, ''); if (k && v && !obj[k]) obj[k] = v; };
    document.querySelectorAll('label').forEach((lb) => {
      if (lb.closest('#c21aura-panel')) return;
      const target = (lb.htmlFor && document.getElementById(lb.htmlFor)) || lb.parentElement.querySelector('input:not([type=hidden]):not([type=checkbox]),select,textarea');
      if (!target) return;
      const val = target.tagName === 'SELECT' ? clean(target.selectedOptions[0]) : target.value;
      put(lb.textContent, val);
    });
    document.querySelectorAll('dt').forEach((dt) => dt.nextElementSibling && put(dt.textContent, clean(dt.nextElementSibling)));
    document.querySelectorAll('tr').forEach((tr) => { if (tr.children.length === 2 && tr.children[0].tagName === 'TH') put(tr.children[0].textContent, clean(tr.children[1])); });
    document.querySelectorAll('strong, b, .font-weight-bold, .font-weight-bolder').forEach((el) => {
      const t = clean(el);
      if (!/:$/.test(t) || t.length > 40) return;
      const rest = clean(el.parentElement).replace(t, '').trim();
      if (rest && rest.length < 200) put(t, rest);
    });
    if (Object.keys(obj).length < 4) return null;
    const idm = location.pathname.match(/\/(\d{2,})(?:\/|$)/);
    if (idm) obj.id = idm[1];
    obj.url = location.href;
    const img = document.querySelector('.carousel img, .gallery img, img[src*="propiedad"], img[src*="property"], img[src*="upload"]');
    if (img) obj.imagen = img.src;
    return obj;
  }

  function scanPage() {
    let n = 0;
    for (const o of scrapeTables()) {
      const rec = normalize(o, 'tabla');
      if (rec && store.upsert(rec)) n++;
    }
    const det = scrapeDetail();
    if (det) {
      const rec = normalize(det, 'detalle');
      if (rec && store.upsert(rec)) n++;
    }
    store.save();
    log(n ? `Escaneo: +${n} propiedades` : 'Escaneo: sin cambios');
    ui.refresh();
    maybeAutoSend();
    return n;
  }

  /* ------------------------------------------------------------------ *
   *  4) RECORRER TODAS LAS PÁGINAS                                      *
   * ------------------------------------------------------------------ */
  const NEXT_SELECTORS = [
    '.datatable-pager-link-next:not(.datatable-pager-link-disabled)',
    '.paginate_button.next:not(.disabled)',
    '.page-item.next:not(.disabled) a',
    'li.next:not(.disabled) a',
    'a[rel="next"]',
    '.pagination a[aria-label*="Next" i]',
    '.pagination a[aria-label*="Siguiente" i]',
  ];
  function findNext() {
    for (const s of NEXT_SELECTORS) {
      const el = document.querySelector(s);
      if (el && !el.closest('.disabled') && !el.hasAttribute('disabled')) return el;
    }
    return [...document.querySelectorAll('.pagination a, .pager a')].find((a) => /^(›|»|>|siguiente|next)$/i.test(clean(a))) || null;
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function waitForChange(prevSig, timeout = 15000) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      await sleep(400);
      if (pageSignature() !== prevSig) { await sleep(300); return true; }
    }
    return false;
  }
  const pageSignature = () => clean(document.querySelector('tbody, .datatable-body, .pagination') || document.body).slice(0, 500);

  async function crawl() {
    let page = GM.get('crawlPage', 0);
    GM.set('crawling', true);
    while (page < cfg.maxPages && GM.get('crawling', false)) {
      scanPage();
      page++;
      GM.set('crawlPage', page);
      ui.status(`Recorriendo… página ${page}`);
      const next = findNext();
      if (!next) break;
      const href = next.getAttribute('href');
      if (href && !/^(#|javascript)/i.test(href)) { next.click(); return; } // navegación completa: continúa al recargar
      const sig = pageSignature();
      next.click();
      if (!(await waitForChange(sig))) break;
    }
    stopCrawl();
    ui.status(`Recorrido terminado (${page} páginas)`);
    if (cfg.autoSend) sendToSupabase();
  }
  function stopCrawl() {
    GM.set('crawling', false); GM.set('crawlPage', 0);
    const btn = ui.el && ui.el.querySelector('[data-a=crawl]'); if (btn) btn.textContent = '⏭ Recorrer páginas';
  }

  /* ------------------------------------------------------------------ *
   *  5) ENVÍO A SUPABASE (upsert por lotes)                             *
   * ------------------------------------------------------------------ */
  const COLUMNS = ['c21_id', 'codigo', 'titulo', 'tipo', 'operacion', 'estado', 'precio', 'moneda', 'direccion', 'distrito', 'provincia', 'departamento', 'area_total', 'area_construida', 'dormitorios', 'banos', 'cocheras', 'agente', 'captado_por', 'url', 'imagen_url', 'fecha_publicacion', 'origen', 'raw'];

  function http(method, url, body, headers) {
    return new Promise((resolve, reject) => {
      const h = Object.assign({ apikey: cfg.supabaseKey, Authorization: 'Bearer ' + cfg.supabaseKey, 'Content-Type': 'application/json' }, headers);
      if (typeof GM_xmlhttpRequest === 'function') {
        GM_xmlhttpRequest({ method, url, headers: h, data: body, onload: (r) => resolve({ status: r.status, text: r.responseText }), onerror: (e) => reject(new Error('Error de red')), ontimeout: () => reject(new Error('Timeout')) });
      } else {
        fetch(url, { method, headers: h, body }).then(async (r) => resolve({ status: r.status, text: await r.text() }), reject);
      }
    });
  }

  let sending = false;
  async function sendToSupabase() {
    if (sending) return;
    const pend = Object.values(store.items).filter((i) => !i.sent);
    if (!pend.length) { ui.status('Nada pendiente de enviar ✔'); return; }
    sending = true;
    ui.status(`Enviando ${pend.length}…`);
    // Agrupar por conjunto de columnas: así nunca se sobreescriben datos existentes con vacíos.
    const groups = {};
    for (const it of pend) {
      const row = {};
      for (const c of COLUMNS) if (it.data[c] != null) row[c] = it.data[c];
      const sig = Object.keys(row).sort().join(',');
      (groups[sig] = groups[sig] || []).push({ it, row });
    }
    let ok = 0, fail = 0, lastErr = '';
    for (const [sig, list] of Object.entries(groups)) {
      for (let i = 0; i < list.length; i += 200) {
        const batch = list.slice(i, i + 200);
        const url = `${cfg.supabaseUrl}/rest/v1/${cfg.table}?on_conflict=c21_id&columns=${encodeURIComponent(sig)}`;
        try {
          const r = await http('POST', url, JSON.stringify(batch.map((b) => b.row)), { Prefer: 'resolution=merge-duplicates,return=minimal' });
          if (r.status >= 200 && r.status < 300) { batch.forEach((b) => (b.it.sent = true)); ok += batch.length; }
          else { fail += batch.length; lastErr = `${r.status} ${r.text.slice(0, 200)}`; }
        } catch (e) { fail += batch.length; lastErr = e.message; }
      }
    }
    store.save();
    sending = false;
    ui.refresh();
    if (fail) {
      const hint = /PGRST205|does not exist|schema cache/.test(lastErr) ? ' → Falta crear la tabla: ejecuta supabase/schema.sql en Supabase.' : '';
      ui.status(`⚠ ${ok} enviadas, ${fail} con error: ${lastErr}${hint}`, true);
    } else ui.status(`✔ ${ok} propiedades guardadas en Supabase · ábrelas con «📊 Dashboard»`);
  }
  let autoTimer = null;
  function maybeAutoSend() {
    if (!cfg.autoSend) return;
    clearTimeout(autoTimer);
    autoTimer = setTimeout(sendToSupabase, 2500);
  }

  /* ------------------------------------------------------------------ *
   *  6) EXPORTAR                                                        *
   * ------------------------------------------------------------------ */
  function download(name, text, type) {
    const blob = new Blob([text], { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
  }
  function exportCSV() {
    const cols = COLUMNS.filter((c) => c !== 'raw');
    const esc = (v) => (v == null ? '' : /[",\n;]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const lines = [cols.join(',')].concat(Object.values(store.items).map((i) => cols.map((c) => esc(i.data[c])).join(',')));
    download(`propiedades_c21_${new Date().toISOString().slice(0, 10)}.csv`, '﻿' + lines.join('\n'), 'text/csv');
  }

  /* ------------------------------------------------------------------ *
   *  7) PANEL FLOTANTE                                                  *
   * ------------------------------------------------------------------ */
  const logs = [];
  function log(msg) { logs.unshift(`${new Date().toLocaleTimeString()} · ${msg}`); logs.length = Math.min(logs.length, 30); ui.refresh(); }

  const CSS = `
  #c21aura-panel{position:fixed;right:16px;bottom:16px;z-index:2147483000;width:300px;font:13px/1.4 Poppins,system-ui,sans-serif;color:#1d1d1b;background:#fff;border:1px solid #d6d1c4;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.18);overflow:hidden}
  #c21aura-panel.min .c21-body{display:none}
  #c21aura-panel header{display:flex;align-items:center;gap:8px;padding:10px 12px;background:#1d1d1b;color:#fff;cursor:move;user-select:none}
  #c21aura-panel header b{flex:1;font-weight:600;letter-spacing:.3px}
  #c21aura-panel header span.dot{width:10px;height:10px;border-radius:50%;background:#beaf87}
  #c21aura-panel header button{background:none;border:0;color:#fff;font-size:15px;cursor:pointer;padding:0 4px}
  #c21aura-panel .c21-body{padding:12px}
  #c21aura-panel .c21-stats{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px}
  #c21aura-panel .c21-stat{background:#f6f4ef;border-radius:8px;padding:8px}
  #c21aura-panel .c21-stat div{font-size:20px;font-weight:600}
  #c21aura-panel .c21-stat small{color:#666}
  #c21aura-panel .c21-btns{display:grid;grid-template-columns:1fr 1fr;gap:6px}
  #c21aura-panel button.c21b{border:1px solid #d6d1c4;background:#fff;border-radius:8px;padding:7px 6px;cursor:pointer;font:inherit;font-size:12px;color:#1d1d1b}
  #c21aura-panel button.c21b:hover{background:#f6f4ef}
  #c21aura-panel button.c21b.primary{background:#beaf87;border-color:#beaf87;color:#1d1d1b;font-weight:600;grid-column:span 2}
  #c21aura-panel .c21-status{margin-top:8px;font-size:12px;color:#444;min-height:16px;word-break:break-word}
  #c21aura-panel .c21-status.err{color:#b3261e}
  #c21aura-panel details{margin-top:8px}
  #c21aura-panel summary{cursor:pointer;color:#666;font-size:12px}
  #c21aura-panel label{display:block;font-size:12px;margin:6px 0 2px;color:#444}
  #c21aura-panel input[type=text],#c21aura-panel input[type=number]{width:100%;box-sizing:border-box;border:1px solid #d6d1c4;border-radius:6px;padding:5px 6px;font:inherit;font-size:12px}
  #c21aura-panel .chk{display:flex;gap:6px;align-items:center}
  #c21aura-panel .c21-log{max-height:110px;overflow:auto;font-size:11px;color:#666;background:#faf9f6;border-radius:6px;padding:6px;margin-top:6px}
  #c21aura-panel button.c21b.cards{grid-column:span 2}
  /* Minimizado = botón flotante redondo */
  #c21aura-panel.min{width:56px;height:56px;border-radius:50%;border:0;background:#1d1d1b;cursor:pointer}
  #c21aura-panel.min header{height:56px;padding:0;justify-content:center;cursor:pointer}
  #c21aura-panel.min header b,#c21aura-panel.min header button,#c21aura-panel.min header .dot{display:none}
  #c21aura-panel .fab{display:none;color:#beaf87;font-weight:700;font-size:15px}
  #c21aura-panel.min .fab{display:block}
  /* Celular: panel tipo "bottom sheet" y botones táctiles */
  @media (max-width:640px),(pointer:coarse){
    #c21aura-panel:not(.min){left:8px!important;right:8px!important;top:auto!important;bottom:calc(8px + env(safe-area-inset-bottom))!important;width:auto;max-height:78vh;overflow:auto;font-size:15px;border-radius:16px}
    #c21aura-panel:not(.min) header{cursor:default;padding:14px 16px;position:sticky;top:0;z-index:1}
    #c21aura-panel header button{font-size:22px;padding:0 10px;min-width:44px;min-height:32px}
    #c21aura-panel button.c21b{min-height:46px;font-size:14px}
    #c21aura-panel .c21-stat div{font-size:24px}
    #c21aura-panel input[type=text],#c21aura-panel input[type=number]{font-size:16px;padding:10px}
    #c21aura-panel input[type=checkbox]{width:22px;height:22px}
    #c21aura-panel label{font-size:14px}
    #c21aura-panel summary{font-size:14px;padding:8px 0}
    #c21aura-panel.min{right:14px!important;left:auto!important;top:auto!important;bottom:calc(14px + env(safe-area-inset-bottom))!important}
  }
  /* Vista de tarjetas (ideal en celular) */
  #c21aura-cards{position:fixed;inset:0;z-index:2147483001;background:#f6f4ef;display:flex;flex-direction:column;font:14px/1.4 Poppins,system-ui,sans-serif;color:#1d1d1b}
  #c21aura-cards .top{display:flex;gap:8px;align-items:center;padding:10px;padding-top:calc(10px + env(safe-area-inset-top));background:#1d1d1b}
  #c21aura-cards .top input{flex:1;min-width:0;border:0;border-radius:10px;padding:11px 12px;font:inherit;font-size:16px}
  #c21aura-cards .top select{border:0;border-radius:10px;padding:10px 6px;font:inherit;font-size:15px;max-width:34%}
  #c21aura-cards .top button{background:none;border:0;color:#fff;font-size:26px;min-width:44px;min-height:44px;cursor:pointer}
  #c21aura-cards .count{padding:8px 12px;color:#666;font-size:13px}
  #c21aura-cards .list{flex:1;overflow:auto;-webkit-overflow-scrolling:touch;padding:0 10px calc(16px + env(safe-area-inset-bottom));display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:10px;align-content:start}
  #c21aura-cards .card{background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,.08);display:flex;flex-direction:column}
  #c21aura-cards .ph{height:150px;background:#e9e5da center/cover no-repeat}
  #c21aura-cards .bd{padding:10px 12px;display:flex;flex-direction:column;gap:4px}
  #c21aura-cards .pr{font-size:18px;font-weight:700}
  #c21aura-cards .tg{display:inline-block;font-size:11px;font-weight:600;padding:2px 8px;border-radius:99px;background:#1d1d1b;color:#fff;margin-right:4px}
  #c21aura-cards .tg.alt{background:#beaf87;color:#1d1d1b}
  #c21aura-cards .mt{color:#555;font-size:13px}
  #c21aura-cards a.go{margin-top:6px;text-align:center;padding:10px;border-radius:10px;background:#f6f4ef;color:#1d1d1b;text-decoration:none;font-weight:600}
  `;
  const FAST_CSS = `*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important;scroll-behavior:auto!important}
  .page-loader,.page-loading-overlay,#kt_page_loader{display:none!important} body.page-loading{overflow:auto!important}`;
  /* Ajustes de 21Online en pantallas pequeñas: tablas desplazables, sin cortes */
  const MOBILE_SITE_CSS = `@media (max-width:640px){
    table,.datatable,.dataTables_wrapper{display:block;max-width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch}
    .datatable .datatable-table{min-width:720px}
    .container,.container-fluid{padding-left:8px!important;padding-right:8px!important}
    .card-body{padding:12px!important}
    .datatable-pager,.dataTables_paginate{display:flex;flex-wrap:wrap;gap:4px}
    .datatable-pager-link,.paginate_button,.page-link{min-width:40px;min-height:40px;display:inline-flex!important;align-items:center;justify-content:center}
    input,select,textarea{font-size:16px!important}
  }`;
  const isMobile = () => matchMedia('(max-width:640px), (pointer:coarse)').matches;

  const ui = {
    el: null,
    mount() {
      if (this.el || !document.body) return;
      const st = document.createElement('style'); st.textContent = CSS + MOBILE_SITE_CSS + (cfg.fastMode ? FAST_CSS : ''); document.head.appendChild(st);
      const el = document.createElement('div');
      el.id = 'c21aura-panel';
      if (GM.get('minimized', isMobile())) el.classList.add('min');
      el.innerHTML = `
        <header data-a="fab"><span class="fab" data-v="fab">21</span><span class="dot"></span><b>C21 Aura · Extractor</b><button data-a="min" title="Minimizar">–</button></header>
        <div class="c21-body">
          <div class="c21-stats">
            <div class="c21-stat"><div data-v="total">0</div><small>capturadas</small></div>
            <div class="c21-stat"><div data-v="pending">0</div><small>por enviar</small></div>
          </div>
          <div class="c21-btns">
            <button class="c21b primary" data-a="send">⇪ Enviar a Supabase</button>
            <button class="c21b" data-a="scan">⟳ Escanear página</button>
            <button class="c21b" data-a="crawl">⏭ Recorrer páginas</button>
            <button class="c21b" data-a="csv">⬇ CSV</button>
            <button class="c21b" data-a="clear">🗑 Limpiar</button>
            <button class="c21b" data-a="cards">📱 Tarjetas</button>
            <button class="c21b" data-a="dash">📊 Dashboard</button>
          </div>
          <div class="c21-status" data-v="status"></div>
          <details><summary>⚙ Configuración</summary>
            <label>Tu nombre (marca "mis propiedades")</label><input type="text" data-c="agentName" placeholder="Ej. Noelia">
            <div class="chk"><input type="checkbox" data-c="fastMode" id="c21fast"><label for="c21fast" style="margin:0">Modo rápido (más filas, sin animaciones)</label></div>
            <label>Filas por página en modo rápido</label><input type="number" data-c="perPage" min="10" max="1000">
            <div class="chk"><input type="checkbox" data-c="autoSend" id="c21auto"><label for="c21auto" style="margin:0">Enviar automáticamente</label></div>
            <label>Máx. páginas al recorrer</label><input type="number" data-c="maxPages" min="1" max="1000">
            <label>Supabase URL</label><input type="text" data-c="supabaseUrl">
            <label>Supabase anon key</label><input type="text" data-c="supabaseKey">
            <label>Tabla</label><input type="text" data-c="table">
            <label>Dashboard (Vercel)</label><input type="text" data-c="dashboardUrl">
          </details>
          <details><summary>Registro</summary><div class="c21-log" data-v="log"></div></details>
        </div>`;
      document.body.appendChild(el);
      this.el = el;
      el.addEventListener('click', (e) => {
        const a = e.target.closest('[data-a]');
        if (!a) return;
        const act = a.dataset.a;
        if (act === 'fab') { if (el.classList.contains('min') && !el.__dragged) { el.classList.remove('min'); GM.set('minimized', false); } return; }
        if (act === 'cards') { openCards(); return; }
        if (act === 'dash') { window.open(cfg.dashboardUrl || DEFAULTS.dashboardUrl, '_blank', 'noopener'); return; }
        if (act === 'min') { el.classList.toggle('min'); GM.set('minimized', el.classList.contains('min')); }
        if (act === 'scan') scanPage();
        if (act === 'send') sendToSupabase();
        if (act === 'csv') exportCSV();
        if (act === 'crawl') {
          if (GM.get('crawling', false)) { stopCrawl(); ui.status('Recorrido detenido'); a.textContent = '⏭ Recorrer páginas'; }
          else { GM.set('crawlPage', 0); a.textContent = '■ Detener'; crawl(); }
        }
        if (act === 'clear' && confirm('¿Borrar las propiedades capturadas en este navegador? (No borra Supabase)')) { store.clear(); ui.refresh(); ui.status('Memoria local vaciada'); }
      });
      el.querySelectorAll('[data-c]').forEach((inp) => {
        const k = inp.dataset.c;
        if (inp.type === 'checkbox') inp.checked = !!cfg[k]; else inp.value = cfg[k];
        inp.addEventListener('change', () => {
          cfg[k] = inp.type === 'checkbox' ? inp.checked : inp.type === 'number' ? Number(inp.value) : inp.value.trim();
          saveCfg();
          if (k === 'agentName') Object.values(store.items).forEach((i) => { i.data.captado_por = cfg.agentName || undefined; i.sent = false; });
          store.save(); ui.refresh(); ui.status('Configuración guardada');
        });
      });
      this.dragable(el, el.querySelector('header'));
      this.refresh();
    },
    dragable(el, handle) {
      handle.addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'mouse' || isMobile() || e.target.tagName === 'BUTTON') return;
        const r = el.getBoundingClientRect(); const sx = e.clientX, sy = e.clientY;
        el.__dragged = false;
        const mv = (ev) => {
          if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) > 4) el.__dragged = true;
          el.style.left = r.left + ev.clientX - sx + 'px'; el.style.top = r.top + ev.clientY - sy + 'px'; el.style.right = 'auto'; el.style.bottom = 'auto';
        };
        const up = () => { document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); setTimeout(() => (el.__dragged = false), 0); };
        document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up);
      });
    },
    refresh() {
      if (!this.el) return;
      this.el.querySelector('[data-v=total]').textContent = store.count();
      this.el.querySelector('[data-v=pending]').textContent = store.pending();
      this.el.querySelector('[data-v=fab]').textContent = store.count() > 999 ? '999+' : store.count() || '21';
      this.el.querySelector('[data-v=log]').innerHTML = logs.map((l) => `<div>${l.replace(/</g, '&lt;')}</div>`).join('');
    },
    status(msg, err) {
      if (!this.el) return;
      const s = this.el.querySelector('[data-v=status]');
      s.textContent = msg; s.classList.toggle('err', !!err);
      log(msg);
    },
  };

  /* ------------------------------------------------------------------ *
   *  8) VISTA DE TARJETAS (rápida y cómoda en celular)                  *
   * ------------------------------------------------------------------ */
  const escHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (p, m) => (p == null ? 'Precio s/d' : (m === 'PEN' ? 'S/ ' : m === 'EUR' ? '€ ' : 'US$ ') + Number(p).toLocaleString('es-PE'));
  function openCards() {
    if (document.getElementById('c21aura-cards')) return;
    const ov = document.createElement('div');
    ov.id = 'c21aura-cards';
    ov.innerHTML = `<div class="top"><input type="search" placeholder="Buscar distrito, dirección, código…" aria-label="Buscar">
      <select aria-label="Operación"><option value="">Todas</option><option>Venta</option><option>Alquiler</option></select>
      <button aria-label="Cerrar">✕</button></div><div class="count"></div><div class="list"></div>`;
    document.body.appendChild(ov);
    const prevOverflow = document.body.style.overflow; document.body.style.overflow = 'hidden';
    const q = ov.querySelector('input'), sel = ov.querySelector('select'), list = ov.querySelector('.list'), cnt = ov.querySelector('.count');
    const all = Object.values(store.items).map((i) => i.data);
    const render = () => {
      const t = norm(q.value);
      const rows = all.filter((d) => (!sel.value || d.operacion === sel.value) && (!t || norm([d.codigo, d.titulo, d.direccion, d.distrito, d.tipo].join(' ')).includes(t)));
      cnt.textContent = `${rows.length} de ${all.length} propiedades`;
      list.innerHTML = rows.slice(0, 300).map((d) => `<div class="card">
        <div class="ph" style="background-image:${d.imagen_url ? `url('${escHtml(d.imagen_url)}')` : 'none'}"></div>
        <div class="bd"><div>${d.operacion ? `<span class="tg">${escHtml(d.operacion)}</span>` : ''}${d.tipo ? `<span class="tg alt">${escHtml(d.tipo)}</span>` : ''}</div>
        <div class="pr">${escHtml(money(d.precio, d.moneda))}</div>
        <div>${escHtml(d.titulo || d.direccion || d.codigo || '')}</div>
        <div class="mt">${escHtml([d.distrito, d.provincia].filter(Boolean).join(', '))}</div>
        <div class="mt">${[d.area_total && d.area_total + ' m²', d.dormitorios != null && d.dormitorios + ' dorm.', d.banos != null && d.banos + ' baños', d.cocheras != null && d.cocheras + ' coch.'].filter(Boolean).join(' · ')}</div>
        ${d.url ? `<a class="go" href="${escHtml(d.url)}">Abrir ficha</a>` : ''}</div></div>`).join('') || '<p style="padding:16px;color:#666">Sin propiedades. Usa «Escanear página» o «Recorrer páginas».</p>';
    };
    q.addEventListener('input', render); sel.addEventListener('change', render);
    ov.querySelector('.top button').addEventListener('click', () => { ov.remove(); document.body.style.overflow = prevOverflow; });
    render();
  }

  /* ------------------------------------------------------------------ *
   *  Arranque                                                           *
   * ------------------------------------------------------------------ */
  installHooks();
  const boot = () => {
    if (/\/login/.test(location.pathname)) return; // no estorbar en el login
    ui.mount();
    setTimeout(scanPage, 1200);
    if (GM.get('crawling', false)) {
      const btn = ui.el.querySelector('[data-a=crawl]'); if (btn) btn.textContent = '■ Detener';
      setTimeout(crawl, 1500);
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  // API de depuración en la consola: C21Aura.scan(), C21Aura.send(), C21Aura.items()
  W.C21Aura = { scan: scanPage, send: sendToSupabase, items: () => Object.values(store.items).map((i) => i.data), normalize, config: cfg };
})();
