/* Century 21 Aura · Buscador de requerimientos (inventario compartido + mis propiedades) */
(function () {
  'use strict';
  const C = window.AURA_CONFIG;
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
  const nf = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 0 });
  const TC = C.tipoCambio || 3.75; // soles por dólar, para comparar presupuestos en otra moneda
  const money = (p, m) => (p == null ? 'Sin precio' : (m === 'PEN' ? 'S/ ' : 'US$ ') + nf.format(p));

  /* ---------- Distritos de Lima y Callao: alias y aledaños ---------- */
  const D = {
    'Los Olivos': { a: ['los olivos', 'olivos'], n: ['San Martín de Porres', 'Independencia', 'Comas', 'Puente Piedra'] },
    'San Martín de Porres': { a: ['san martin de porres', 'smp', 's.m.p', 'san martin'], n: ['Los Olivos', 'Independencia', 'Rímac', 'Callao', 'Carmen de la Legua'] },
    'San Miguel': { a: ['san miguel'], n: ['Pueblo Libre', 'Magdalena del Mar', 'La Perla', 'Bellavista', 'Callao', 'Lima'] },
    'Independencia': { a: ['independencia'], n: ['Los Olivos', 'San Martín de Porres', 'Comas', 'Rímac'] },
    'Comas': { a: ['comas'], n: ['Los Olivos', 'Independencia', 'Carabayllo', 'Puente Piedra'] },
    'Puente Piedra': { a: ['puente piedra'], n: ['Los Olivos', 'Comas', 'Carabayllo', 'Ventanilla'] },
    'Carabayllo': { a: ['carabayllo'], n: ['Comas', 'Puente Piedra'] },
    'Rímac': { a: ['rimac'], n: ['San Martín de Porres', 'Independencia', 'Lima', 'San Juan de Lurigancho'] },
    'Callao': { a: ['callao'], n: ['Bellavista', 'La Perla', 'Carmen de la Legua', 'San Miguel', 'San Martín de Porres', 'Ventanilla'] },
    'Bellavista': { a: ['bellavista'], n: ['Callao', 'La Perla', 'San Miguel', 'Carmen de la Legua'] },
    'La Perla': { a: ['la perla'], n: ['Bellavista', 'Callao', 'San Miguel'] },
    'Carmen de la Legua': { a: ['carmen de la legua'], n: ['Callao', 'Bellavista', 'San Martín de Porres', 'Lima'] },
    'Ventanilla': { a: ['ventanilla'], n: ['Callao', 'Puente Piedra'] },
    'Pueblo Libre': { a: ['pueblo libre'], n: ['San Miguel', 'Magdalena del Mar', 'Jesús María', 'Lima', 'Breña'] },
    'Magdalena del Mar': { a: ['magdalena'], n: ['San Miguel', 'Pueblo Libre', 'Jesús María', 'San Isidro'] },
    'Jesús María': { a: ['jesus maria'], n: ['Pueblo Libre', 'Magdalena del Mar', 'Lince', 'Breña', 'Lima'] },
    'Breña': { a: ['brena'], n: ['Lima', 'Jesús María', 'Pueblo Libre'] },
    'Lima': { a: ['cercado de lima', 'cercado'], n: ['Breña', 'Rímac', 'La Victoria', 'San Miguel', 'Pueblo Libre', 'Jesús María'] },
    'Lince': { a: ['lince'], n: ['Jesús María', 'San Isidro', 'La Victoria'] },
    'San Isidro': { a: ['san isidro'], n: ['Miraflores', 'Lince', 'Magdalena del Mar', 'San Borja', 'Surquillo'] },
    'Miraflores': { a: ['miraflores'], n: ['San Isidro', 'Barranco', 'Surquillo', 'Santiago de Surco'] },
    'Barranco': { a: ['barranco'], n: ['Miraflores', 'Chorrillos', 'Santiago de Surco'] },
    'Santiago de Surco': { a: ['surco', 'santiago de surco'], n: ['Miraflores', 'San Borja', 'La Molina', 'Barranco', 'Chorrillos'] },
    'San Borja': { a: ['san borja'], n: ['Santiago de Surco', 'San Isidro', 'Surquillo', 'La Victoria', 'San Luis'] },
    'Surquillo': { a: ['surquillo'], n: ['Miraflores', 'San Isidro', 'San Borja', 'Santiago de Surco'] },
    'La Molina': { a: ['la molina', 'molina'], n: ['Santiago de Surco', 'Ate', 'San Borja'] },
    'Chorrillos': { a: ['chorrillos'], n: ['Barranco', 'Santiago de Surco', 'San Juan de Miraflores'] },
    'La Victoria': { a: ['la victoria'], n: ['Lima', 'San Luis', 'San Borja', 'Lince'] },
    'San Luis': { a: ['san luis'], n: ['La Victoria', 'San Borja', 'Ate'] },
    'Ate': { a: ['ate', 'ate vitarte', 'vitarte'], n: ['La Molina', 'Santa Anita', 'San Luis'] },
    'Santa Anita': { a: ['santa anita'], n: ['Ate', 'El Agustino', 'San Luis'] },
    'El Agustino': { a: ['el agustino', 'agustino'], n: ['Santa Anita', 'San Juan de Lurigancho', 'La Victoria'] },
    'San Juan de Lurigancho': { a: ['san juan de lurigancho', 'sjl'], n: ['El Agustino', 'Rímac'] },
    'San Juan de Miraflores': { a: ['san juan de miraflores', 'sjm'], n: ['Chorrillos', 'Villa María del Triunfo', 'Santiago de Surco'] },
    'Villa María del Triunfo': { a: ['villa maria del triunfo', 'vmt'], n: ['San Juan de Miraflores', 'Villa El Salvador'] },
    'Villa El Salvador': { a: ['villa el salvador', 'ves'], n: ['Villa María del Triunfo', 'Chorrillos', 'Lurín'] },
  };
  const DIST_NAMES = Object.keys(D);
  const distKey = (s) => {
    const t = norm(s);
    if (!t) return null;
    for (const name of DIST_NAMES) if (norm(name) === t || D[name].a.includes(t)) return name;
    return null;
  };
  /** Distrito de una propiedad: columna distrito o "Calle, DISTRITO, Provincia, Departamento" */
  function distritoDe(r) {
    const k = distKey(r.distrito);
    if (k) return k;
    const parts = String(r.direccion || '').split(',').map((x) => x.trim()).filter((x) => x && !/^per[uú]$/i.test(x));
    if (parts.length >= 4) { const d = distKey(parts.at(-3)); if (d) return d; }
    const t = norm(r.direccion);
    for (const name of DIST_NAMES) if ([norm(name), ...D[name].a.filter((a) => a.length > 4)].some((a) => t.includes(a))) return name;
    return r.distrito || null;
  }

  /* ---------- Leer requerimiento en texto libre ---------- */
  function parsePedido(txt) {
    const t = norm(txt);
    const q = {};
    if (/alquil|renta|arriend/.test(t)) q.op = 'Alquiler'; else if (/venta|compra|comprar/.test(t)) q.op = 'Venta';
    const tipos = [['casa', 'casa'], ['departamento', 'departamento|depa|dpto|flat'], ['terreno', 'terreno|lote'], ['local', 'local'], ['oficina', 'oficina'], ['almacen', 'almacen|deposito|galpon']];
    for (const [k, re] of tipos) if (new RegExp(`\\b(${re})`).test(t)) { q.tipo = k; break; }
    const hab = t.match(/(\d+)\s*(?:-|a|o|y)?\s*(\d+)?\s*(?:habitaciones|habitacion|hab|dormitorios|dorm|cuartos|recamaras)/);
    if (hab) q.dorm = Number(hab[1]);
    q.cochera = /cochera|estacionamiento|garaje|parking/.test(t);
    // presupuesto: "4mil a 4500 soles", "US$ 150,000", "hasta 3000"
    const nums = [...t.matchAll(/(\d+(?:[.,]\d+)*)\s*(mil|k)?/g)]
      .map((m) => { let n = Number(m[1].replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.')); if (m[2]) n *= 1000; return { n, i: m.index, raw: m[0] }; })
      .filter((x) => x.n >= 300 && !(hab && x.i >= hab.index && x.i < hab.index + hab[0].length));
    const pIdx = t.search(/presupuesto|precio|hasta|entre|desde|soles|s\/|dolares|us\$|\$/);
    const money = nums.filter((x) => pIdx < 0 || x.i >= pIdx - 15);
    if (money.length) {
      q.min = money.length > 1 ? Math.min(money[0].n, money[1].n) : null;
      q.max = money.length > 1 ? Math.max(money[0].n, money[1].n) : money[0].n;
    }
    q.moneda = /dolar|us\$|usd|\$/.test(t) && !/soles|s\//.test(t) ? 'USD' : 'PEN';
    q.zonas = [];
    for (const name of DIST_NAMES) {
      const al = [norm(name), ...D[name].a];
      if (al.some((a) => new RegExp(`(^|[^a-z])${a.replace(/[.]/g, '\\.')}([^a-z]|$)`).test(t))) q.zonas.push(name);
    }
    q.aledanas = /aledan|cercan|alrededor|colindant|vecin/.test(t);
    return q;
  }

  /* ---------- Datos ---------- */
  let cache = null;
  async function fetchAll(table) {
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const r = await fetch(`${C.supabaseUrl}/rest/v1/${table}?select=*`, { headers: { apikey: C.supabaseKey, Authorization: 'Bearer ' + C.supabaseKey, Range: `${from}-${from + 999}` } });
      const body = await r.json();
      if (!r.ok) throw Object.assign(new Error(body.message || r.statusText), { code: body.code, table });
      rows.push(...body);
      if (body.length < 1000) break;
    }
    return rows;
  }
  async function loadData(force) {
    if (cache && !force) return cache;
    const [inv, mias] = await Promise.allSettled([fetchAll(C.inventarioTable || 'inventario'), fetchAll(C.table)]);
    const rows = [];
    const notes = [];
    if (inv.status === 'fulfilled') rows.push(...inv.value.map((r) => Object.assign(r, { _fuente: 'Inventario' })));
    else notes.push(inv.reason.code === 'PGRST205' ? 'Falta crear la tabla del inventario: ejecuta <code>supabase/inventario.sql</code> en Supabase.' : 'No se pudo leer el inventario.');
    if (mias.status === 'fulfilled') rows.push(...mias.value.map((r) => Object.assign(r, { _fuente: 'Mis propiedades' })));
    const byId = new Map();
    for (const r of rows) {
      if (/\/(clientes|desarrollos|pipelines)\//i.test(r.url || '') || /^900[1-5]$/.test(r.c21_id)) continue; // no son propiedades / datos de prueba
      const id = (String(r.c21_id).match(/Id:\s*(\d+)/i) || String(r.c21_id).match(/^(\d{3,})/) || [])[1];
      if (!id) continue;
      const raw = r.raw || {};
      const st = raw.subtipoPropiedad || raw['SubTipo Pro.'];
      const mon = raw.moneda || raw.Moneda;
      const rec = Object.assign({}, r, {
        c21_id: id,
        tipo: st ? String(st).replace(/[-_]+/g, ' ') : r.tipo,
        moneda: mon && /^(USD|PEN)$/i.test(mon) ? mon.toUpperCase() : r.moneda,
        agente: r.agente || (raw.nombreAsesor || raw['Asesor Exc.'] || '').replace(/\s+/g, ' ').trim() || null,
      });
      rec.distrito = distritoDe(rec);
      const prev = byId.get(id);
      byId.set(id, prev ? Object.assign({}, rec, Object.fromEntries(Object.entries(prev).filter(([, v]) => v != null && v !== ''))) : rec);
    }
    cache = { rows: [...byId.values()], notes };
    return cache;
  }

  /* ---------- Evaluar cada propiedad contra el requerimiento ---------- */
  function evaluar(r, q) {
    const ok = [], verificar = [];
    if (q.op && r.operacion !== q.op) return null;
    if (q.tipo) {
      const t = norm(r.tipo);
      if (!t) verificar.push('tipo');
      else if (!t.includes(q.tipo) || (q.tipo === 'casa' && /campo|playa/.test(t))) return null;
      else ok.push(r.tipo);
    }
    let zonaScore = 0;
    if (q.zonas.length) {
      const d = r.distrito;
      const vecinos = new Set(q.zonas.flatMap((z) => (D[z] ? D[z].n : [])));
      if (q.zonas.includes(d)) { zonaScore = 2; ok.push(d); }
      else if (q.aledanas && vecinos.has(d)) { zonaScore = 1; ok.push(`${d} (aledaño)`); }
      else return null;
    }
    // precio, convirtiendo moneda si hace falta
    let precio = r.precio != null && r.precio > 0 ? Number(r.precio) : null;
    let aprox = false;
    if (precio != null && r.moneda && r.moneda !== q.moneda) { precio = q.moneda === 'PEN' ? precio * TC : precio / TC; aprox = true; }
    let precioScore = 0;
    if (q.max || q.min) {
      if (precio == null) verificar.push('precio');
      else {
        const min = q.min || 0, max = q.max || Infinity;
        if (precio >= min && precio <= max) { precioScore = 2; ok.push(`${aprox ? '≈ ' : ''}${q.moneda === 'PEN' ? 'S/' : 'US$'} ${nf.format(precio)}`); }
        else if (precio >= min * 0.9 && precio <= max * 1.1) { precioScore = 1; verificar.push(`precio cercano (${aprox ? '≈ ' : ''}${q.moneda === 'PEN' ? 'S/' : 'US$'} ${nf.format(precio)})`); }
        else return null;
      }
    }
    if (q.dorm) {
      if (r.dormitorios == null) verificar.push('habitaciones');
      else if (r.dormitorios < q.dorm) return null;
      else ok.push(`${r.dormitorios} hab.`);
    }
    if (q.cochera) {
      if (r.cocheras == null) verificar.push('cochera');
      else if (r.cocheras < 1) return null;
      else ok.push(`${r.cocheras} cochera${r.cocheras > 1 ? 's' : ''}`);
    }
    const score = zonaScore * 10 + precioScore * 5 + ok.length - verificar.length * 2;
    return { r, ok, verificar, score, completa: verificar.length === 0 };
  }

  /* ---------- Interfaz ---------- */
  const root = $('#buscar');
  if (!root) return;
  root.innerHTML = `
    <div class="toolbar"><h2>🔎 Buscar requerimiento</h2><span class="muted" data-v="info"></span></div>
    <textarea data-f="texto" rows="2" placeholder="Pega aquí el pedido, por ejemplo: casa en alquiler de 5-6 habitaciones, con cochera, presupuesto 4mil a 4500 soles. Zonas Los Olivos, SMP, San Miguel o aledañas"></textarea>
    <div class="bq-row">
      <button class="btn primary" data-a="leer">Leer pedido</button>
      <select data-f="op" aria-label="Operación"><option value="">Venta o alquiler</option><option>Alquiler</option><option>Venta</option></select>
      <select data-f="tipo" aria-label="Tipo"><option value="">Cualquier tipo</option><option value="casa">Casa</option><option value="departamento">Departamento</option><option value="terreno">Terreno</option><option value="local">Local</option><option value="oficina">Oficina</option><option value="almacen">Almacén</option></select>
      <label class="bq-n">Hab. mín. <input type="number" data-f="dorm" min="0" max="20"></label>
      <label class="bq-chk"><input type="checkbox" data-f="cochera"> Cochera</label>
      <span class="bq-price"><select data-f="moneda" aria-label="Moneda"><option value="PEN">S/</option><option value="USD">US$</option></select>
        <input type="number" data-f="min" placeholder="desde" aria-label="Precio desde"><input type="number" data-f="max" placeholder="hasta" aria-label="Precio hasta"></span>
    </div>
    <div class="bq-row">
      <input type="text" data-f="zonas" list="bq-distritos" placeholder="Zonas: Los Olivos, San Martín de Porres, San Miguel" aria-label="Zonas">
      <datalist id="bq-distritos">${DIST_NAMES.map((d) => `<option value="${esc(d)}">`).join('')}</datalist>
      <label class="bq-chk"><input type="checkbox" data-f="aledanas"> Incluir aledaños</label>
      <button class="btn primary" data-a="buscar">Buscar</button>
    </div>
    <div data-v="res"></div>`;

  const f = (k) => $(`[data-f=${k}]`, root);
  function setForm(q) {
    f('op').value = q.op || ''; f('tipo').value = q.tipo || ''; f('dorm').value = q.dorm || '';
    f('cochera').checked = !!q.cochera; f('moneda').value = q.moneda || 'PEN';
    f('min').value = q.min || ''; f('max').value = q.max || '';
    f('zonas').value = (q.zonas || []).join(', '); f('aledanas').checked = !!q.aledanas;
  }
  function getForm() {
    const zonas = f('zonas').value.split(',').map((z) => distKey(z) || z.trim()).filter(Boolean);
    return {
      op: f('op').value, tipo: f('tipo').value, dorm: Number(f('dorm').value) || 0, cochera: f('cochera').checked,
      moneda: f('moneda').value, min: Number(f('min').value) || 0, max: Number(f('max').value) || 0, zonas, aledanas: f('aledanas').checked,
    };
  }
  const card = (x) => {
    const r = x.r;
    return `<article class="bq-card ${x.completa ? 'full' : ''}">
      <div class="bq-top"><span class="tag ${r.operacion === 'Venta' ? 'v' : 'a'}">${esc(r.operacion || '')}</span> <b>${esc(r.tipo || 'Propiedad')}</b> · ${esc(r.distrito || '')}
        <span class="bq-price-tag">${esc(money(r.precio, r.moneda))}</span></div>
      <div class="muted">${esc(r.direccion || '')}</div>
      <div class="bq-chips">${x.ok.map((o) => `<span class="chip ok">✔ ${esc(o)}</span>`).join('')}${x.verificar.map((o) => `<span class="chip ver">? ${esc(o)}</span>`).join('')}</div>
      <div class="bq-foot"><span class="muted">${esc(r.codigo || r.c21_id)} · ${esc(r.agente || 'asesor s/d')} · ${esc(r._fuente)}</span>
        ${r.url ? `<a class="btn" href="${esc(r.url)}" target="_blank" rel="noopener">Ver en 21Online ↗</a>` : ''}</div></article>`;
  };
  async function buscar() {
    const q = getForm();
    const res = $('[data-v=res]', root);
    res.innerHTML = '<p class="muted">Buscando…</p>';
    let data;
    try { data = await loadData(true); } catch (e) { res.innerHTML = `<p class="muted">No se pudo leer Supabase: ${esc(e.message)}</p>`; return; }
    const ev = data.rows.map((r) => evaluar(r, q)).filter(Boolean).sort((a, b) => b.score - a.score);
    const full = ev.filter((x) => x.completa), parcial = ev.filter((x) => !x.completa);
    $('[data-v=info]', root).textContent = `${nf.format(data.rows.length)} propiedades en la base`;
    const resumen = [q.op, q.tipo, q.dorm && `${q.dorm}+ hab.`, q.cochera && 'cochera', (q.min || q.max) && `${q.moneda === 'PEN' ? 'S/' : 'US$'} ${q.min ? nf.format(q.min) : '0'}–${q.max ? nf.format(q.max) : '∞'}`, q.zonas.length && q.zonas.join(', ') + (q.aledanas ? ' y aledaños' : '')].filter(Boolean).join(' · ');
    res.innerHTML = `
      ${data.notes.map((n) => `<p class="bq-note">⚠ ${n}</p>`).join('')}
      <p class="muted">${esc(resumen)}</p>
      <h3 class="bq-h">Cumplen todo (${full.length})</h3>
      ${full.map(card).join('') || '<p class="muted">Ninguna propiedad en la base cumple todos los criterios.</p>'}
      <h3 class="bq-h">Posibles: falta verificar datos (${parcial.length})</h3>
      ${parcial.map(card).join('') || '<p class="muted">—</p>'}
      <p class="muted bq-small">La base se llena con lo que ves en 21Online con el extractor activo (inventario compartido incluido). Si un dato no aparece en el listado (habitaciones, cochera), ábrelo en 21Online para completarlo. Tipo de cambio usado: S/ ${TC} por US$.</p>`;
  }
  $('[data-a=leer]', root).addEventListener('click', () => { setForm(parsePedido(f('texto').value)); buscar(); });
  $('[data-a=buscar]', root).addEventListener('click', buscar);
  f('texto').addEventListener('paste', () => setTimeout(() => { setForm(parsePedido(f('texto').value)); }, 0));

  window.AuraBuscar = { parsePedido, evaluar, distritoDe };
})();
