// ==UserScript==
// @name         Century 21 Aura · Extractor 21Online → Supabase
// @namespace    https://github.com/noelia1902-sudo/century-21-aura
// @version      1.9.1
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
    agentName: 'Noelia Cuellar', // asesora dueña de las propiedades (se guarda en "captado_por")
    onlyMine: true,       // en "propiedades" solo van las de agentName
    inventario: true,     // las demás (inventario compartido / oficina) van a la tabla "inventario" para el buscador
    inventarioTable: 'inventario',
    fastMode: true,       // más filas por página + sin animaciones
    perPage: 200,         // filas a pedir por página en las tablas
    autoSend: true,       // enviar a Supabase automáticamente tras cada captura
    bgEnabled: true,      // fondo personalizado en 21Online
    bgColor: '#cfe8d8',   // verde (basado en el verde corporativo #008a4f de 21Online)
    maxPages: 100,        // límite de páginas al recorrer
  };

  const GM = {
    get: (k, d) => (typeof GM_getValue === 'function' ? GM_getValue(k, d) : JSON.parse(localStorage.getItem('c21aura_' + k) ?? 'null') ?? d),
    set: (k, v) => (typeof GM_setValue === 'function' ? GM_setValue(k, v) : localStorage.setItem('c21aura_' + k, JSON.stringify(v))),
  };
  const cfg = Object.assign({}, DEFAULTS, GM.get('config', {}));

  /* Versión (debe coincidir con @version de la cabecera) */
  const VERSION = '1.9.1';
  const UPDATE_SOURCES = [
    'https://century-21-aura.vercel.app/c21-aura.user.js',
    'https://raw.githubusercontent.com/noelia1902-sudo/century-21-aura/main/tampermonkey/c21-aura.user.js',
    'https://raw.githubusercontent.com/noelia1902-sudo/century-21-aura/claude/peaceful-faraday-u4civh/tampermonkey/c21-aura.user.js',
  ];
  const VERSION_URL = 'https://century-21-aura.vercel.app/version.json';
  // ¿Cómo se está ejecutando? cargador (Tampermonkey) | instalado directo (Tampermonkey) | marcador
  const RUN_MODE = typeof C21_LOADER !== 'undefined' || (typeof GM_info !== 'undefined' && /cargador/i.test((GM_info.script || {}).name || ''))
    ? 'cargador' : typeof GM_getValue === 'function' ? 'tampermonkey' : 'marcador';
  const LOADER_VERSION = typeof C21_LOADER !== 'undefined' ? C21_LOADER.version : typeof GM_info !== 'undefined' && RUN_MODE === 'cargador' ? GM_info.script.version : null;
  const saveCfg = () => GM.set('config', cfg);
  if (!cfg.migrated19) { cfg.inventario = true; cfg.inventarioTable = cfg.inventarioTable || 'inventario'; cfg.migrated19 = true; saveCfg(); }
  if (!cfg.migrated18) { // v1.8: solo las propiedades de Noelia Cuellar; limpiar capturas antiguas (incluían clientes)
    cfg.agentName = cfg.agentName || DEFAULTS.agentName; cfg.onlyMine = true; cfg.migrated18 = true; saveCfg();
    GM.set('items', {});
  }
  if (!cfg.migrated17) { cfg.autoSend = true; cfg.migrated17 = true; saveCfg(); } // v1.7: la llave va al dashboard, el envío es automático
  const W = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  if (W.C21Aura) { if (W.C21Aura.open) W.C21Aura.open(); return; } // ya cargado (p. ej. marcador pulsado dos veces)

  /* ------------------------------------------------------------------ *
   *  Almacén local de propiedades capturadas (sobrevive recargas)       *
   * ------------------------------------------------------------------ */
  const store = {
    items: GM.get('items', {}),   // c21_id -> { data, sent: bool }
    save() { GM.set('items', this.items); },
    count() { return Object.values(this.items).filter((i) => (i.dest || 'propiedades') === 'propiedades').length; }, // la insignia cuenta solo las tuyas
    pending() { return Object.values(this.items).filter((i) => !i.sent && (i.dest || 'propiedades') === 'propiedades').length; },
    clear() { this.items = {}; this.save(); },
    upsert(rec) {
      const weak = rec._weak; delete rec._weak;
      const dest = rec._dest || 'propiedades'; delete rec._dest;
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
      this.items[rec.c21_id] = { data: merged, sent: prev && !changed ? prev.sent : false, weak: prev ? prev.weak && weak : weak, dest: prev && prev.dest === 'propiedades' ? 'propiedades' : dest };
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
    tipo: ['subtipopro', 'subtipopropiedad', 'subtipopropiedadtans', 'tipopro', 'tipo', 'tipopropiedad', 'propertytype', 'type', 'tipoinmueble', 'categoria', 'tipodepropiedad', 'subtipo', 'clase'],
    operacion: ['tipoope', 'tipooper', 'operacion', 'tipooperacion', 'transaction', 'transactiontype', 'operation', 'negocio', 'tipodeoperacion', 'modalidad'],
    estado: ['estado', 'status', 'estatus', 'situacion', 'estadopropiedad', 'estadolisting'],
    precio: ['precio', 'price', 'valor', 'precioventa', 'preciorenta', 'precioalquiler', 'listprice', 'monto', 'preciolista', 'preciousd', 'preciopublicado'],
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
    agente: ['asesorexc', 'asesorexclusiva', 'nombreasesor', 'agente', 'asesor', 'agent', 'broker', 'captador', 'agentname', 'nombreagente', 'asesorcomercial', 'responsable'],
    url: ['url', 'link', 'enlace', 'href', 'permalink'],
    imagen_url: ['imagen', 'image', 'foto', 'photo', 'thumbnail', 'portada', 'img', 'mainimage', 'fotoprincipal', 'imagenprincipal', 'thumb'],
    fecha_publicacion: ['fechapublicacion', 'fecha', 'createdat', 'fechaalta', 'publishedat', 'fechacreacion', 'date', 'fechaingreso', 'fechaderegistro'],
  };
  const KEYMAP = {};
  for (const [col, list] of Object.entries(SYNONYMS)) for (const s of list) KEYMAP[s] = KEYMAP[s] || col;
  // Campos que NO deben confundirse con columnas principales (cierres, ids internos, personas)
  const IGNORE = new Set(['agentecolocador', 'nombreasesorcierre', 'preciocierre', 'monedacierre', 'fechacierre', 'claveinterna', 'claveoficina',
    'idasesorvendedor', 'idasesorcomprador', 'idasesorexclusiva', 'idasesor', 'nombrevendedor', 'nombrecomprador', 'clienteexc', 'clientecierre',
    'tipooperaciontrans', 'tipopropiedadtrans', 'tipodecontratotrans', 'tipocont', 'tipocontr', 'tipocontrato', 'tipodecontrato', 'afiliadoscompartida', 'compartidocon', 'compartidoconc21']);
  // Datos personales de clientes: nunca se guardan
  const PII = /e-?mail|correo|celular|telefono|tel(casa|ofna|efono)|^tel|whats|vendedor|comprador|cliente|propietario|dni|documento|nacimiento|apellido|estado ?civil|genero|g[eé]nero|representad|persona ?moral|razon ?social/i;
  const SKIP_PATHS = /^\/(clientes|contactos|desarrollos|pipelines|usuarios|agenda|calendario|tareas|leads|prospectos)(\/|$)/i;

  function mapKey(key) {
    const parts = String(key).split('.');
    const full = norm(parts.join(''));
    const last = norm(parts[parts.length - 1]);
    if (IGNORE.has(full) || IGNORE.has(last)) return null;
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
  const pretty = (v) => {
    const t = String(v || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]+/g, ' ').trim().toLowerCase();
    const fix = { com: 'comercial', hab: 'habitacional', enpromocion: 'en promoción', 'en promocion': 'en promoción' };
    const out = fix[t] || fix[t.replace(/\s/g, '')] || t;
    return out ? out.charAt(0).toUpperCase() + out.slice(1) : null;
  };
  /** ¿El registro pertenece a la asesora configurada? Busca su nombre en los campos de asesor/agente. */
  function isMine(flat) {
    const tokens = norm(cfg.agentName || '').length ? String(cfg.agentName).split(/\s+/).map(norm).filter((t) => t.length >= 3) : [];
    if (!tokens.length) return true;
    const who = Object.entries(flat).filter(([k, v]) => v && typeof v !== 'object' && /asesor|agente|colocador|captador|responsable|usuario/i.test(k) && !/^id/.test(norm(k)) && !/^\d+$/.test(String(v)))
      .map(([, v]) => norm(v)).join(' ');
    return tokens.every((t) => who.includes(t));
  }

  /** Registros de personas (clientes, propietarios, representantes): nunca se guardan. */
  function isClient(flat) {
    const keys = Object.keys(flat).map(norm);
    const has = (re) => keys.some((k) => re.test(k));
    const personal = has(/^(nombrepersonamoral|apellidop|apellidom|apellidopaterno|apellidomaterno|estadocivil|representadopor|etiquetas|fechanacimiento|genero)$/);
    const property = has(/^(clave|precioventa|preciorenta|precio|tipopropiedad|subtipopropiedad|tipopro|subtipopro|m2|areaconstruida|superficie)$/);
    return personal && !property;
  }

  function normalize(raw, origen) {
    const flatAll = flatten(raw);
    const mine = !cfg.onlyMine || isMine(flatAll);
    if (!mine && !cfg.inventario) return null;
    const pageUrl = String(flatAll.url || flatAll.link || '');
    if (/\/(clientes|contactos|desarrollos|pipelines)\//i.test(pageUrl)) return null;
    if (/\/(agregar|nuevo|nueva|crear|create)(\/|[?#]|$)/i.test(pageUrl)) return null; // formulario vacío de alta
    if (isClient(flatAll)) return null; // registro de cliente/propietario (p. ej. el buscador de propietario)
    const flat = {};
    for (const [k, v] of Object.entries(flatAll)) if (!PII.test(k)) flat[k] = v;
    const rec = {};
    let mapped = 0;
    for (const [k, v] of Object.entries(flat)) {
      const col = mapKey(k);
      if (!col || v == null || v === '') continue;
      if (rec[col] != null && !(col === 'moneda' && rec._monedaSimbolo)) continue; // la columna Moneda corrige al símbolo "$"
      mapped++;
      switch (col) {
        case 'precio':
          rec.precio = parseNumber(v);
          if (!rec.moneda) { rec.moneda = parseCurrency(v); rec._monedaSimbolo = true; }
          break;
        case 'area_total': case 'area_construida': case 'banos':
          rec[col] = parseNumber(v); break;
        case 'dormitorios': case 'cocheras': {
          const n = parseNumber(v); rec[col] = n == null ? null : Math.round(n); break;
        }
        case 'moneda': rec.moneda = parseCurrency(v) || textOf(v); delete rec._monedaSimbolo; break;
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
    if (rec.operacion) rec.operacion = /alqu|rent|arri/i.test(rec.operacion) ? 'Alquiler' : /vent|sale/i.test(rec.operacion) ? 'Venta' : pretty(rec.operacion);
    const sub = Object.entries(flat).find(([k, v]) => /^subtipo/.test(norm(k)) && v && typeof v !== 'object');
    if (sub) rec.tipo = sub[1]; // el subtipo (departamento, casa, local…) es más útil que "habitacional"
    if (rec.tipo) rec.tipo = pretty(rec.tipo);
    if (rec.precio === 0) delete rec.precio; // "$0.00" = sin precio
    // "Calle 123, La Victoria, Lima, Lima" → distrito / provincia / departamento
    if (rec.direccion && !rec.distrito) {
      const parts = rec.direccion.split(',').map((x) => x.trim()).filter((x) => x && !/^per[uú]$/i.test(x));
      if (parts.length >= 4) { rec.departamento = rec.departamento || parts.at(-1); rec.provincia = rec.provincia || parts.at(-2); rec.distrito = parts.at(-3); }
    }
    if (rec.estado) rec.estado = pretty(rec.estado);
    if (rec.agente) rec.agente = rec.agente.replace(/\s+/g, ' ').trim();
    // Código "43948--66Id: 43948" → código 43948--66 e ID 43948
    if (rec.codigo) {
      const m = rec.codigo.match(/^(\d+)--\d+/);
      rec.codigo = rec.codigo.replace(/\s*Id:\s*\d+\s*$/i, '').trim();
      if (/^-*\d*-*$/.test(rec.codigo) && !/^\d+--\d+$/.test(rec.codigo)) delete rec.codigo; // "--66" (borrador sin código)
      if (m && (!rec.c21_id || /--|Id:/i.test(rec.c21_id))) rec.c21_id = m[1];
    }
    const urlId = rec.url && (rec.url.match(/\/propiedades\/(?:ver|detalle|editar|show)\/(\d+)/i) || [])[1];
    if (urlId && (!rec.c21_id || /\D/.test(rec.c21_id))) rec.c21_id = urlId;
    const useful = ['precio', 'direccion', 'distrito', 'tipo', 'dormitorios', 'area_total', 'codigo', 'titulo', 'operacion'].filter((c) => rec[c] != null).length;
    if (useful < 2) return null;
    if (!rec.c21_id) rec._weak = true;
    if (!rec.c21_id) rec.c21_id = rec.codigo || (rec.url && (rec.url.match(/\/(\d{3,})(?:[/?#]|$)/) || [])[1]) || 'h' + hash([rec.titulo, rec.direccion, rec.precio, rec.tipo].join('|'));
    rec.c21_id = String(rec.c21_id);
    if (cfg.agentName && mine) rec.captado_por = cfg.agentName;
    // Las de otros asesores van al inventario (buscador de requerimientos), solo si parecen propiedades completas
    if (!mine) {
      if (!rec.operacion || !rec.direccion || (rec.precio == null && !rec.tipo) || !/\d/.test(rec.c21_id)) return null;
      rec._dest = 'inventario';
    }
    delete rec._monedaSimbolo;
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
    if (SKIP_PATHS.test(location.pathname)) return;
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
      // Casillas y opciones: solo cuentan si están marcadas (antes se leía su value "1" aunque estuvieran vacías)
      if (target.type === 'checkbox' || target.type === 'radio') { if (target.checked) put(lb.textContent, 'Sí'); return; }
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
    if (SKIP_PATHS.test(location.pathname)) { ui.refresh(); return 0; }
    let n = 0;
    for (const o of scrapeTables()) {
      const rec = normalize(o, 'tabla');
      if (rec && store.upsert(rec)) n++;
    }
    const det = /\/(agregar|nuevo|nueva|crear|create)(\/|$)/i.test(location.pathname) ? null : scrapeDetail();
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

  let sending = false, sendingPromise = null;
  function sendToSupabase() {
    if (!sendingPromise) sendingPromise = doSend().finally(() => { sendingPromise = null; });
    return sendingPromise;
  }
  async function doSend() {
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
      const table = (it.dest || 'propiedades') === 'inventario' ? cfg.inventarioTable || 'inventario' : cfg.table;
      const sig = Object.keys(row).sort().join(',');
      const g = table + '|' + sig;
      (groups[g] = groups[g] || []).push({ it, row });
    }
    let ok = 0, fail = 0, lastErr = '';
    for (const [g, list] of Object.entries(groups)) {
      const [table, sig] = g.split('|');
      for (let i = 0; i < list.length; i += 200) {
        const batch = list.slice(i, i + 200);
        const url = `${cfg.supabaseUrl}/rest/v1/${table}?on_conflict=c21_id&columns=${encodeURIComponent(sig)}`;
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
      const hint = /PGRST205|does not exist|schema cache/.test(lastErr) ? (/inventario/.test(lastErr) ? ' → Falta la tabla del inventario: ejecuta supabase/inventario.sql en Supabase.' : ' → Falta crear la tabla: ejecuta supabase/schema.sql en Supabase.') : '';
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
  /** Icono de llave: lanzador del panel de información */
  const KEY_SVG = `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="7.5" cy="15.5" r="4.5"/><path d="M10.7 12.3 21 2"/><path d="m16 7 3 3"/><path d="m19 4 2 2"/></svg>`;

  const logs = [];
  function log(msg) { logs.unshift(`${new Date().toLocaleTimeString()} · ${msg}`); logs.length = Math.min(logs.length, 30); ui.refresh(); }

  const CSS = `
  /* Sección integrada en el contenido de 21Online (estilo tarjeta Metronic) */
  #c21aura-panel{position:relative;display:block;margin:0 0 25px;background:#fff;border-radius:.42rem;box-shadow:0 0 30px 0 rgba(82,63,105,.05);font:13px/1.45 Poppins,Helvetica,sans-serif;color:#3f4254;border:1px solid #ebedf3}
  #c21aura-panel.min{display:none}
  #c21aura-panel header{display:flex;align-items:center;gap:10px;padding:14px 22px;border-bottom:1px solid #ebedf3;min-height:60px;box-sizing:border-box}
  #c21aura-panel header .key{display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:.42rem;background:#f6f1e7;color:#a8975f}
  #c21aura-panel header .key svg{width:20px;height:20px}
  #c21aura-panel header b{flex:1;font-size:15px;font-weight:600;color:#181c32}
  #c21aura-panel header b small{display:block;font-size:12px;font-weight:400;color:#b5b5c3}
  #c21aura-panel header button{background:#f3f6f9;border:0;border-radius:.42rem;color:#7e8299;font-size:18px;line-height:1;cursor:pointer;width:34px;height:34px}
  #c21aura-panel header button:hover{background:#e4e6ef;color:#3f4254}
  #c21aura-panel .c21-body{padding:18px 22px 20px}
  #c21aura-panel .c21-top{display:grid;grid-template-columns:minmax(220px,300px) 1fr;gap:18px;align-items:start}
  #c21aura-panel .c21-stats{display:grid;grid-template-columns:1fr 1fr;gap:10px}
  #c21aura-panel .c21-stat{background:#f6f1e7;border-radius:.42rem;padding:10px 12px}
  #c21aura-panel .c21-stat div{font-size:22px;font-weight:600;color:#181c32}
  #c21aura-panel .c21-stat small{color:#7e8299}
  #c21aura-panel .c21-btns{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}
  #c21aura-panel button.c21b{border:1px solid #e4e6ef;background:#fff;border-radius:.42rem;padding:9px 10px;cursor:pointer;font:inherit;font-size:13px;font-weight:500;color:#3f4254;min-height:40px}
  #c21aura-panel button.c21b:hover{background:#f3f6f9;border-color:#d6d6e0}
  #c21aura-panel button.c21b.primary{background:#beaf87;border-color:#beaf87;color:#1d1d1b;font-weight:600}
  #c21aura-panel button.c21b.primary:hover{background:#ad9d72}
  #c21aura-panel button.c21b.on{background:#1d1d1b;border-color:#1d1d1b;color:#fff}
  #c21aura-panel .c21-status{margin-top:12px;font-size:12px;color:#7e8299;min-height:16px;word-break:break-word}
  #c21aura-panel .c21-status.err{color:#f64e60}
  #c21aura-panel .c21-more{display:grid;grid-template-columns:1fr 1fr;gap:18px;margin-top:6px}
  #c21aura-panel details{margin-top:8px}
  #c21aura-panel summary{cursor:pointer;color:#7e8299;font-size:12px;padding:4px 0}
  #c21aura-panel .c21-cfg{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:4px 14px}
  #c21aura-panel label{display:block;font-size:12px;margin:6px 0 2px;color:#3f4254}
  #c21aura-panel input[type=text],#c21aura-panel input[type=number]{width:100%;box-sizing:border-box;border:1px solid #e4e6ef;background:#f3f6f9;border-radius:.42rem;padding:7px 9px;font:inherit;font-size:12px;color:#3f4254}
  #c21aura-panel .chk{display:flex;gap:6px;align-items:center;margin-top:8px}
  #c21aura-panel .c21-log{max-height:130px;overflow:auto;font-size:11px;color:#7e8299;background:#f3f6f9;border-radius:.42rem;padding:6px 8px;margin-top:6px}
  #c21aura-panel .c21-ver{display:inline-block;margin-left:8px;padding:1px 7px;border-radius:99px;background:#f3f6f9;color:#7e8299;font-size:11px;font-weight:500;vertical-align:middle}
  #c21aura-panel .c21-upd{width:auto;height:auto;line-height:1.3;flex-shrink:0;display:none;align-items:center;gap:8px;background:#1d1d1b;color:#fff;border:0;border-radius:.42rem;padding:8px 14px;font:inherit;font-size:13px;font-weight:600;cursor:pointer;white-space:nowrap}
  #c21aura-panel .c21-upd.on{display:inline-flex}
  #c21aura-panel .c21-upd:hover{background:#3a3a37}
  #c21aura-panel .c21-upd i{font-style:normal;color:#beaf87}
  #c21aura-panel .c21-upd[disabled]{opacity:.7;cursor:wait}
  #c21aura-panel .c21-foot{margin-top:12px;font-size:11px;color:#b5b5c3;display:flex;gap:10px;flex-wrap:wrap;align-items:center}
  #c21aura-panel .c21-foot a{color:#a8975f;cursor:pointer;text-decoration:underline}
  #c21aura-panel .c21-top > *,#c21aura-panel .c21-more > *{min-width:0}
  .c21aura-badge.upd{background:#1d1d1b;color:#beaf87}
  /* Insignia (cantidad) sobre la llave */
  .c21aura-badge{display:none;position:absolute;top:-3px;right:-3px;min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:#beaf87;color:#1d1d1b;font:700 10px/18px Poppins,system-ui,sans-serif;text-align:center;box-sizing:border-box}
  .c21aura-badge.on{display:block}
  .c21aura-badge.pend{background:#f64e60;color:#fff}
  /* Llave en la cabecera de 21Online */
  .c21aura-topkey{display:inline-flex;align-items:center;justify-content:center;position:relative;width:40px;height:40px;border-radius:.42rem;cursor:pointer;color:#a8975f;background:transparent;border:0;margin:0 4px;padding:0;align-self:center}
  .c21aura-topkey:hover,.c21aura-topkey.open{background:#f6f1e7;color:#8a7a45}
  #kt_header_mobile .c21aura-topkey{color:#beaf87}
  #kt_header_mobile .c21aura-topkey:hover,#kt_header_mobile .c21aura-topkey.open{background:rgba(190,175,135,.18)}
  .c21aura-topkey svg{width:22px;height:22px}
  .c21aura-topkey.busy svg{animation:c21spin .8s linear infinite!important}
  @keyframes c21spin{to{transform:rotate(360deg)}}
  /* Opción en el menú lateral */
  .c21aura-menu .menu-icon svg{width:20px;height:20px;color:#beaf87}
  /* Barra mínima si la página no tiene cabecera reconocible */
  .c21aura-strip{display:flex;justify-content:flex-end;margin:0 0 12px}
  /* Celular */
  @media (max-width:640px){
    #c21aura-panel{margin:0 0 16px;max-width:calc(100vw - 24px);box-sizing:border-box}
    #c21aura-panel header{flex-wrap:wrap}
    #c21aura-panel .c21-upd.on{order:5;width:100%;justify-content:center;min-height:44px}
    #c21aura-panel header{padding:12px 14px}
    #c21aura-panel .c21-body{padding:14px}
    #c21aura-panel .c21-top,#c21aura-panel .c21-more{grid-template-columns:1fr}
    #c21aura-panel .c21-btns{grid-template-columns:1fr 1fr}
    #c21aura-panel button.c21b{min-height:46px;font-size:14px}
    #c21aura-panel button.c21b.primary{grid-column:span 2}
    #c21aura-panel input[type=text],#c21aura-panel input[type=number]{font-size:16px;padding:10px}
    #c21aura-panel input[type=checkbox]{width:22px;height:22px}
    #c21aura-panel label,#c21aura-panel summary{font-size:14px}
    .c21aura-topkey{width:44px;height:44px}
  }
  /* Vista de tarjetas (ideal en celular) */
  #c21aura-cards{margin-top:16px;border-top:1px solid #ebedf3;padding-top:14px}
  #c21aura-cards .top{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
  #c21aura-cards .top input{flex:1 1 200px;min-width:0;border:1px solid #e4e6ef;background:#f3f6f9;border-radius:.42rem;padding:9px 11px;font:inherit;font-size:14px}
  #c21aura-cards .top select{border:1px solid #e4e6ef;background:#f3f6f9;border-radius:.42rem;padding:8px 6px;font:inherit;font-size:14px}
  #c21aura-cards .count{padding:8px 0;color:#7e8299;font-size:12px}
  #c21aura-cards .list{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px;max-height:70vh;overflow:auto;-webkit-overflow-scrolling:touch}
  #c21aura-cards .card{background:#fff;border:1px solid #ebedf3;border-radius:.42rem;overflow:hidden;display:flex;flex-direction:column}
  #c21aura-cards .ph{height:140px;background:#f6f1e7 center/cover no-repeat}
  #c21aura-cards .bd{padding:10px 12px;display:flex;flex-direction:column;gap:3px}
  #c21aura-cards .pr{font-size:17px;font-weight:700;color:#181c32}
  #c21aura-cards .tg{display:inline-block;font-size:11px;font-weight:600;padding:2px 8px;border-radius:99px;background:#1d1d1b;color:#fff;margin-right:4px}
  #c21aura-cards .tg.alt{background:#beaf87;color:#1d1d1b}
  #c21aura-cards .mt{color:#7e8299;font-size:12px}
  #c21aura-cards a.go{margin-top:6px;text-align:center;padding:9px;border-radius:.42rem;background:#f3f6f9;color:#3f4254;text-decoration:none;font-weight:600}
  @media (max-width:640px){#c21aura-cards .list{grid-template-columns:1fr;max-height:none}}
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

  /* ------------------------------------------------------------------ *
   *  Tema: fondo de la plataforma 21Online                              *
   * ------------------------------------------------------------------ */
  function themeCSS(color) {
    return `
    body,#kt_body,.d-flex.flex-column.flex-root,#kt_wrapper,.wrapper,#kt_content,.content,.page,.subheader,#kt_subheader{background-color:${color}!important}
    .subheader{box-shadow:none!important}`;
  }
  function applyTheme() {
    const root = document.head || document.documentElement;
    if (!root) { document.addEventListener('readystatechange', applyTheme, { once: true }); return; }
    let st = document.getElementById('c21aura-theme');
    if (!st) {
      st = document.createElement('style');
      st.id = 'c21aura-theme';
      root.appendChild(st);
    }
    st.textContent = cfg.bgEnabled && /^#[0-9a-f]{3,8}$/i.test(cfg.bgColor || '') ? themeCSS(cfg.bgColor) : '';
  }

  const ui = {
    el: null,
    mount() {
      if (this.el || !document.body) return;
      const st = document.createElement('style'); st.textContent = CSS + MOBILE_SITE_CSS + (cfg.fastMode ? FAST_CSS : ''); document.head.appendChild(st);
      const el = document.createElement('section');
      el.id = 'c21aura-panel';
      el.setAttribute('aria-label', 'C21 Aura');
      el.classList.add('min'); // oculta: la llave lleva al dashboard (herramientas avanzadas: Alt+K)
      el.innerHTML = `
        <header><span class="key">${KEY_SVG}</span><b>C21 Aura · Información de propiedades<span class="c21-ver" data-v="ver">v${VERSION}</span><small>Captura, organiza y envía tus propiedades al dashboard</small></b><button class="c21-upd" data-a="update" title="Descargar la nueva versión y recargar"><i>⬆</i><span data-v="updtxt">Actualizar</span></button><button data-a="min" title="Cerrar (Alt+K)" aria-label="Cerrar">✕</button></header>
        <div class="c21-body">
          <div class="c21-top">
            <div class="c21-stats">
              <div class="c21-stat"><div data-v="total">0</div><small>capturadas</small></div>
              <div class="c21-stat"><div data-v="pending">0</div><small>por enviar</small></div>
            </div>
            <div class="c21-btns">
              <button class="c21b primary" data-a="send">⇪ Enviar a Supabase</button>
              <button class="c21b" data-a="scan">⟳ Escanear página</button>
              <button class="c21b" data-a="crawl">⏭ Recorrer páginas</button>
              <button class="c21b" data-a="cards">▦ Tarjetas</button>
              <button class="c21b" data-a="dash">📊 Dashboard</button>
              <button class="c21b" data-a="csv">⬇ CSV</button>
              <button class="c21b" data-a="clear">🗑 Limpiar</button>
            </div>
          </div>
          <div class="c21-status" data-v="status"></div>
          <div data-v="cards"></div>
          <div class="c21-more">
            <details><summary>⚙ Configuración</summary>
              <div class="c21-cfg">
                <div><label>Tu nombre (marca "mis propiedades")</label><input type="text" data-c="agentName" placeholder="Ej. Noelia"></div>
                <div><label>Filas por página en modo rápido</label><input type="number" data-c="perPage" min="10" max="1000"></div>
                <div><label>Máx. páginas al recorrer</label><input type="number" data-c="maxPages" min="1" max="1000"></div>
                <div><label>Dashboard (Vercel)</label><input type="text" data-c="dashboardUrl"></div>
                <div><label>Supabase URL</label><input type="text" data-c="supabaseUrl"></div>
                <div><label>Supabase anon key</label><input type="text" data-c="supabaseKey"></div>
                <div><label>Tabla</label><input type="text" data-c="table"></div>
              </div>
              <div class="chk"><input type="checkbox" data-c="fastMode" id="c21fast"><label for="c21fast" style="margin:0">Modo rápido (más filas, sin animaciones)</label></div>
              <div class="chk"><input type="checkbox" data-c="autoSend" id="c21auto"><label for="c21auto" style="margin:0">Enviar automáticamente</label></div>
              <div class="chk"><input type="checkbox" data-c="bgEnabled" id="c21bg"><label for="c21bg" style="margin:0">Fondo de color en 21Online</label>
                <input type="color" data-c="bgColor" aria-label="Color de fondo" style="width:40px;height:28px;border:1px solid #e4e6ef;border-radius:6px;padding:0;background:none;cursor:pointer">
                <button type="button" class="c21b" data-a="bgreset" style="min-height:28px;padding:3px 10px">Verde original</button></div>
            </details>
            <details><summary>Registro</summary><div class="c21-log" data-v="log"></div></details>
          </div>
          <div class="c21-foot"><span>Extractor v${VERSION}${LOADER_VERSION ? ` · cargador v${LOADER_VERSION}` : ''} · modo ${RUN_MODE}</span><span data-v="updinfo"></span><a data-a="check">Buscar actualización</a></div>
        </div>`;
      this.el = el;
      this.place();
      el.addEventListener('click', (e) => {
        const a = e.target.closest('[data-a]');
        if (!a) return;
        const act = a.dataset.a;
        if (act === 'min') ui.toggle(false);
        if (act === 'update') { applyUpdate(); return; }
        if (act === 'check') { checkUpdate(true); return; }
        if (act === 'bgreset') { cfg.bgColor = DEFAULTS.bgColor; cfg.bgEnabled = true; saveCfg(); applyTheme(); el.querySelector('[data-c=bgColor]').value = cfg.bgColor; el.querySelector('[data-c=bgEnabled]').checked = true; ui.status('Fondo verde restaurado'); return; }
        if (act === 'cards') { toggleCards(); return; }
        if (act === 'dash') { window.open(cfg.dashboardUrl || DEFAULTS.dashboardUrl, '_blank', 'noopener'); return; }
        if (act === 'scan') scanPage();
        if (act === 'send') sendToSupabase();
        if (act === 'csv') exportCSV();
        if (act === 'crawl') {
          if (GM.get('crawling', false)) { stopCrawl(); ui.status('Recorrido detenido'); }
          else { GM.set('crawlPage', 0); a.textContent = '■ Detener'; crawl(); }
        }
        if (act === 'clear' && confirm('¿Borrar las propiedades capturadas en este navegador? (No borra Supabase)')) { store.clear(); ui.refresh(); ui.status('Memoria local vaciada'); }
      });
      el.querySelectorAll('[data-c]').forEach((inp) => {
        const k = inp.dataset.c;
        if (inp.type === 'checkbox') inp.checked = !!cfg[k]; else inp.value = cfg[k];
        if (inp.type === 'color') inp.addEventListener('input', () => { cfg.bgColor = inp.value; applyTheme(); });
        inp.addEventListener('change', () => {
          cfg[k] = inp.type === 'checkbox' ? inp.checked : inp.type === 'number' ? Number(inp.value) : inp.value.trim();
          saveCfg();
          if (k === 'agentName') Object.values(store.items).forEach((i) => { i.data.captado_por = cfg.agentName || undefined; i.sent = false; });
          if (k === 'bgColor' || k === 'bgEnabled') applyTheme();
          store.save(); ui.refresh(); ui.status('Configuración guardada');
        });
      });
      // Atajo de teclado Alt+K
      document.addEventListener('keydown', (e) => { if (e.altKey && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); ui.toggle(); } });
      this.mountKeys();
      // 21Online puede redibujar cabecera/menú: volver a colocar la llave si desaparece
      let t;
      new MutationObserver(() => { clearTimeout(t); t = setTimeout(() => { if (!document.querySelector('.c21aura-topkey') || !el.isConnected) { this.place(); this.mountKeys(); } }, 300); })
        .observe(document.body, { childList: true, subtree: true });
      this.refresh();
    },
    /** Inserta la sección al inicio del contenido de la página. */
    place() {
      const hosts = ['#kt_content .container-fluid', '#kt_content .container', '#kt_content', '.content .container-fluid', '.content .container', '.content', 'main', '#kt_wrapper'];
      let host = null;
      for (const s of hosts) { host = document.querySelector(s); if (host && !host.closest('#c21aura-panel')) break; host = null; }
      host = host || document.body;
      if (this.el.parentElement !== host) host.insertBefore(this.el, host.firstChild);
      return host;
    },
    toggle(open) {
      const el = this.el;
      if (!el) return;
      if (open === undefined) open = el.classList.contains('min');
      el.classList.toggle('min', !open);
      GM.set('panelOpen', open);
      document.querySelectorAll('.c21aura-topkey, .c21aura-menu').forEach((k) => { k.classList.toggle('open', open); k.classList.toggle('menu-item-active', open && k.classList.contains('c21aura-menu')); });
      document.querySelectorAll('.c21aura-topkey').forEach((k) => k.setAttribute('aria-expanded', String(open)));
      if (open) {
        // en celular, cerrar el menú lateral de 21Online si estaba abierto
        const ov = document.querySelector('.aside-overlay'); if (ov && document.querySelector('.aside-on')) ov.click();
        el.scrollIntoView({ behavior: 'auto', block: 'start' });
      }
    },
    keyButton() {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'c21aura-topkey';
      btn.title = `Ir a mi dashboard · C21 Aura v${VERSION}`;
      btn.setAttribute('aria-label', 'Ir al dashboard de C21 Aura');
      btn.innerHTML = KEY_SVG + '<span class="c21aura-badge"></span>';
      btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); goDashboard(); });
      return btn;
    },
    /** Llave en la cabecera (escritorio y celular) y opción en el menú lateral de 21Online. */
    mountKeys() {
      let placed = 0;
      const desk = document.querySelector('#kt_header .topbar') || document.querySelector('.header .topbar, .topbar');
      if (desk && !desk.querySelector('.c21aura-topkey')) { desk.insertBefore(this.keyButton(), desk.firstChild); }
      if (desk) placed++;
      const mob = document.querySelector('#kt_header_mobile');
      if (mob) {
        const bar = [...mob.children].reverse().find((c) => c.querySelector('button, a, .btn')) || mob;
        if (!mob.querySelector('.c21aura-topkey')) bar.insertBefore(this.keyButton(), bar.firstChild);
        placed++;
      }
      document.querySelectorAll('.c21aura-menu').forEach((m) => m.remove()); // una sola llave (la de la cabecera)
      // Sin cabecera reconocible: una franja con la llave justo encima de la sección
      if (!placed && !document.querySelector('.c21aura-strip')) {
        const strip = document.createElement('div');
        strip.className = 'c21aura-strip';
        strip.appendChild(this.keyButton());
        this.el.parentElement.insertBefore(strip, this.el);
      }
      this.refresh();
    },
    refresh() {
      if (!this.el) return;
      this.el.querySelector('[data-v=total]').textContent = store.count();
      this.el.querySelector('[data-v=pending]').textContent = store.pending();
      const n = store.count(), pend = store.pending();
      document.querySelectorAll('.c21aura-badge').forEach((b) => {
        b.className = 'c21aura-badge';
        b.textContent = pend ? (pend > 999 ? '999+' : pend) : n > 999 ? '999+' : n;
        b.classList.toggle('on', n > 0);
        b.classList.toggle('pend', pend > 0);
        b.title = pend ? `${pend} por enviar` : `${n} capturadas`;
      });
      const ub = this.el.querySelector('[data-a=update]');
      ub.classList.toggle('on', !!update.available);
      this.el.querySelector('[data-v=updtxt]').textContent = update.available ? `Actualizar a v${update.version}` : 'Actualizar';
      this.el.querySelector('[data-v=updinfo]').textContent = update.available ? `· nueva versión v${update.version} disponible` : update.checkedAt ? `· al día (revisado ${new Date(update.checkedAt).toLocaleTimeString()})` : '';
      this.el.querySelector('[data-v=log]').innerHTML = logs.map((l) => `<div>${l.replace(/</g, '&lt;')}</div>`).join('');
      if (cardsRender) cardsRender();
    },
    status(msg, err) {
      if (!this.el) return;
      const s = this.el.querySelector('[data-v=status]');
      s.textContent = msg; s.classList.toggle('err', !!err);
      log(msg);
    },
  };

  /* ------------------------------------------------------------------ *
   *  10) LLAVE → DASHBOARD                                              *
   * ------------------------------------------------------------------ */
  function dashboardUrl() { return cfg.dashboardUrl || DEFAULTS.dashboardUrl; }
  /** Envía lo pendiente (en silencio) y abre el dashboard en otra pestaña. */
  async function goDashboard() {
    const url = dashboardUrl();
    // Abrir la pestaña dentro del clic (si no, el navegador la bloquea) y luego llevarla al dashboard
    let win = null;
    try { win = window.open('', '_blank'); } catch { /* bloqueado */ }
    if (win) { try { win.document.title = 'C21 Aura'; win.document.body.innerHTML = '<p style="font:16px system-ui;padding:24px;color:#555">Abriendo tu dashboard…</p>'; } catch { /* sin acceso */ } }
    document.querySelectorAll('.c21aura-topkey').forEach((k) => k.classList.add('busy'));
    try {
      if (Object.values(store.items).some((i) => !i.sent)) await Promise.race([sendToSupabase(), sleep(8000)]);
    } catch { /* el dashboard se abre igual */ }
    document.querySelectorAll('.c21aura-topkey').forEach((k) => k.classList.remove('busy'));
    const target = url + (url.includes('?') ? '&' : '?') + 'from=21online&t=' + Date.now();
    if (win && !win.closed) { try { win.opener = null; } catch { /* ignorar */ } win.location.href = target; }
    else location.href = target; // pestañas emergentes bloqueadas: abrir en la misma
  }

  /* ------------------------------------------------------------------ *
   *  9) VERSIÓN Y ACTUALIZACIÓN CON UN CLIC                             *
   * ------------------------------------------------------------------ */
  const update = { available: false, version: null, checkedAt: 0 };
  const isNewer = (a, b) => {
    const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
    return false;
  };
  function getText(url) {
    return new Promise((resolve, reject) => {
      const u = url + (url.includes('?') ? '&' : '?') + 't=' + Date.now();
      if (typeof GM_xmlhttpRequest === 'function') {
        GM_xmlhttpRequest({ method: 'GET', url: u, timeout: 15000, headers: { 'Cache-Control': 'no-cache' },
          onload: (r) => (r.status === 200 ? resolve(r.responseText) : reject(new Error('HTTP ' + r.status))),
          onerror: () => reject(new Error('red')), ontimeout: () => reject(new Error('timeout')) });
      } else fetch(u, { cache: 'no-store' }).then((r) => (r.ok ? r.text() : Promise.reject(new Error('HTTP ' + r.status)))).then(resolve, reject);
    });
  }
  const versionIn = (code) => (String(code).match(/@version\s+([\d.]+)/) || [])[1] || null;

  /** Consulta la última versión publicada (version.json en Vercel; si falla, lee el script). */
  async function checkUpdate(manual) {
    let remote = null;
    try { remote = JSON.parse(await getText(VERSION_URL)).version; } catch { /* probar con el script */ }
    if (!remote) for (const u of UPDATE_SOURCES) { try { remote = versionIn(await getText(u)); if (remote) break; } catch { /* siguiente */ } }
    update.checkedAt = Date.now();
    if (remote && isNewer(remote, VERSION)) {
      const first = !update.available;
      Object.assign(update, { available: true, version: remote });
      if (first) { log(`Nueva versión v${remote} disponible (tienes v${VERSION})`); prefetchUpdate(); }
    } else if (manual) ui.status(remote ? `Tienes la última versión (v${VERSION}) ✔` : 'No se pudo consultar la versión publicada', !remote);
    ui.refresh();
  }

  /** Deja la nueva versión descargada: se usa sola en la siguiente página que abras de 21Online. */
  async function prefetchUpdate() {
    if (RUN_MODE === 'tampermonkey' || update.ready) return; // Tampermonkey se actualiza solo con @updateURL
    for (const u of UPDATE_SOURCES) {
      try {
        const code = await getText(u);
        const v = versionIn(code);
        if (!v || !/C21Aura/.test(code) || !isNewer(v, VERSION)) continue;
        if (RUN_MODE === 'cargador') GM.set('loader_cache', { code, version: v, branch: u.includes('vercel') ? 'Vercel' : 'GitHub', fetchedAt: Date.now() });
        try { localStorage.setItem('c21aura_code', code); } catch { /* sin espacio */ }
        GM.set('justUpdatedFrom', VERSION);
        update.ready = true;
        log(`v${v} descargada · se aplica al cambiar de página`);
        document.querySelectorAll('.c21aura-topkey').forEach((k) => (k.title = `Ir a mi dashboard · v${v} lista (se aplica al cambiar de página)`));
        return;
      } catch { /* siguiente fuente */ }
    }
  }

  /** Descarga la nueva versión, la deja lista para el cargador/marcador y recarga la página. */
  async function applyUpdate() {
    const btn = ui.el.querySelector('[data-a=update]');
    btn.disabled = true;
    ui.el.querySelector('[data-v=updtxt]').textContent = 'Descargando…';
    if (RUN_MODE === 'tampermonkey') {
      // Instalado directo en Tampermonkey: Tampermonkey muestra su pantalla de actualización
      GM.set('justUpdatedFrom', VERSION);
      window.open(UPDATE_SOURCES[0], '_blank');
      ui.status('Confirma «Actualizar» en Tampermonkey y luego recarga esta página.');
      btn.disabled = false; ui.refresh();
      return;
    }
    for (const u of UPDATE_SOURCES) {
      try {
        const code = await getText(u);
        const v = versionIn(code);
        if (!v || !/C21Aura/.test(code)) continue;
        if (RUN_MODE === 'cargador') GM.set('loader_cache', { code, version: v, branch: u.includes('vercel') ? 'Vercel' : 'GitHub', fetchedAt: Date.now() });
        try { localStorage.setItem('c21aura_code', code); } catch { /* sin espacio */ }
        GM.set('justUpdatedFrom', VERSION);
        ui.status(`v${v} descargada · recargando…`);
        setTimeout(() => location.reload(), 400);
        return;
      } catch { /* siguiente fuente */ }
    }
    btn.disabled = false; ui.refresh();
    ui.status('No se pudo descargar la actualización. Intenta de nuevo.', true);
  }

  /* ------------------------------------------------------------------ *
   *  8) VISTA DE TARJETAS (dentro de la sección, cómoda en celular)   *
   * ------------------------------------------------------------------ */
  const escHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (p, m) => (p == null ? 'Precio s/d' : (m === 'PEN' ? 'S/ ' : m === 'EUR' ? '€ ' : 'US$ ') + Number(p).toLocaleString('es-PE'));
  let cardsRender = null;
  function toggleCards() {
    const host = ui.el.querySelector('[data-v=cards]');
    const btn = ui.el.querySelector('[data-a=cards]');
    if (host.firstChild) { host.innerHTML = ''; cardsRender = null; btn.classList.remove('on'); return; }
    btn.classList.add('on');
    host.innerHTML = `<div id="c21aura-cards"><div class="top"><input type="search" placeholder="Buscar distrito, dirección, código…" aria-label="Buscar">
      <select aria-label="Operación"><option value="">Todas</option><option>Venta</option><option>Alquiler</option></select></div>
      <div class="count"></div><div class="list"></div></div>`;
    const q = host.querySelector('input'), sel = host.querySelector('select'), list = host.querySelector('.list'), cnt = host.querySelector('.count');
    cardsRender = () => {
      const all = Object.values(store.items).map((i) => i.data);
      const t = norm(q.value);
      const rows = all.filter((d) => (!sel.value || d.operacion === sel.value) && (!t || norm([d.codigo, d.titulo, d.direccion, d.distrito, d.tipo].join(' ')).includes(t)));
      cnt.textContent = `${rows.length} de ${all.length} propiedades`;
      list.innerHTML = rows.slice(0, 300).map((d) => `<div class="card">
        <div class="ph" style="background-image:${d.imagen_url ? `url('${escHtml(d.imagen_url)}')` : 'none'}"></div>
        <div class="bd"><div>${d.operacion ? `<span class="tg">${escHtml(d.operacion)}</span>` : ''}${d.tipo ? `<span class="tg alt">${escHtml(d.tipo)}</span>` : ''}</div>
        <div class="pr">${escHtml(money(d.precio, d.moneda))}</div>
        <div>${escHtml(d.titulo || d.direccion || d.codigo || '')}</div>
        <div class="mt">${escHtml([d.distrito, d.provincia].filter(Boolean).join(', '))}</div>
        <div class="mt">${escHtml([d.area_total && d.area_total + ' m²', d.dormitorios != null && d.dormitorios + ' dorm.', d.banos != null && d.banos + ' baños', d.cocheras != null && d.cocheras + ' coch.'].filter(Boolean).join(' · '))}</div>
        ${d.url ? `<a class="go" href="${escHtml(d.url)}">Abrir ficha</a>` : ''}</div></div>`).join('') || '<p style="padding:8px 0;color:#7e8299">Sin propiedades. Usa «Escanear página» o «Recorrer páginas».</p>';
    };
    q.addEventListener('input', cardsRender); sel.addEventListener('change', cardsRender);
    cardsRender();
  }

  /* ------------------------------------------------------------------ *
   *  Arranque                                                           *
   * ------------------------------------------------------------------ */
  installHooks();
  applyTheme(); // el fondo se aplica antes de que se pinte la página
  const boot = () => {
    applyTheme();
    if (/\/login/.test(location.pathname)) return; // no estorbar en el login
    ui.mount();
    const from = GM.get('justUpdatedFrom', null);
    if (from) { GM.set('justUpdatedFrom', null); if (from !== VERSION) log(`✔ Actualizado de v${from} a v${VERSION}`); }
    setTimeout(scanPage, 1200);
    setTimeout(checkUpdate, 3000);
    setInterval(checkUpdate, 15 * 60000);
    if (GM.get('crawling', false)) {
      const btn = ui.el.querySelector('[data-a=crawl]'); if (btn) btn.textContent = '■ Detener';
      setTimeout(crawl, 1500);
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  // API de depuración en la consola: C21Aura.scan(), C21Aura.send(), C21Aura.items()
  W.C21Aura = { version: VERSION, mode: RUN_MODE, checkUpdate: () => checkUpdate(true), open: () => ui.toggle(true), scan: scanPage, send: sendToSupabase, items: () => Object.values(store.items).map((i) => i.data), normalize, config: cfg };
})();
