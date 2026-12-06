/* Century 21 Aura · Dashboard (sin dependencias) */
(function () {
  'use strict';
  const C = window.AURA_CONFIG;
  const $ = (s) => document.querySelector(s);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const nf = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 0 });
  const compact = new Intl.NumberFormat('es-PE', { notation: 'compact', maximumFractionDigits: 1 });
  const money = (p, m, short) => (p == null ? '—' : (m === 'PEN' ? 'S/ ' : m === 'EUR' ? '€ ' : 'US$ ') + (short ? compact : nf).format(p));

  const state = {
    all: [],
    view: localStorage.getItem('aura_view') || (matchMedia('(max-width:640px)').matches ? 'grid' : 'table'),
    sort: { key: 'updated_at', dir: -1 },
    page: 0,
    pageSize: 50,
  };
  const FILTERS = { op: 'operacion', tipo: 'tipo', dist: 'distrito', estado: 'estado' };

  /* Solo las propiedades de la dueña (C.owner): su nombre debe estar en el asesor/agente */
  const ownerTokens = String(C.owner || '').split(/\s+/).map(norm).filter((t) => t.length >= 3);
  function isMine(r) {
    if (!ownerTokens.length) return true;
    if (/\/(clientes|contactos|desarrollos|pipelines)\//i.test(r.url || '')) return false;
    if (!/\/propiedades\//i.test(r.url || '') && !/\d{3,}/.test(String(r.c21_id))) return false; // fichas sueltas (no son propiedades)
    const raw = r.raw || {};
    const who = norm([r.agente, raw.nombreAsesor, raw['Asesor Exc.'], raw['Agente Colocador'], raw.nombreAsesorCierre].filter(Boolean).join(' '));
    return ownerTokens.every((t) => who.includes(t));
  }
  /* Distrito/provincia desde "Calle 123, La Victoria, Lima, Lima" si no vinieron por separado */
  function enrich(r) {
    if (r.direccion && !r.distrito) {
      const p = r.direccion.split(',').map((x) => x.trim()).filter((x) => x && !/^per[uú]$/i.test(x));
      if (p.length >= 4) { r.distrito = p.at(-3); r.provincia = r.provincia || p.at(-2); r.departamento = r.departamento || p.at(-1); }
    }
    const raw = r.raw || {};
    const pretty = (v) => { const t = String(v).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]+/g, ' ').trim().toLowerCase(); const f = { com: 'comercial', 'en promocion': 'en promoción' }[t] || t; return f.charAt(0).toUpperCase() + f.slice(1); };
    const st = raw.subtipoPropiedad || raw['SubTipo Pro.']; if (st) r.tipo = pretty(st);
    if (r.estado) r.estado = pretty(r.estado);
    const mon = raw.moneda || raw.Moneda; if (mon && /^(USD|PEN|EUR)$/i.test(mon)) r.moneda = mon.toUpperCase(); // la columna Moneda manda sobre el símbolo "$"
    if (r.precio === 0) r.precio = null;
    if (/^(venta|alquiler)$/i.test(r.tipo || '')) r.tipo = null; // dato mal mapeado por versiones antiguas
    if (r.codigo) { r.codigo = r.codigo.replace(/\s*Id:\s*\d+\s*$/i, '').trim(); if (!/^\d/.test(r.codigo)) r.codigo = null; }
    return r;
  }

  /* ---------------- Datos ---------------- */
  async function load() {
    setStatus('Cargando…');
    const rows = [];
    const step = 1000;
    try {
      for (let from = 0; ; from += step) {
        const r = await fetch(`${C.supabaseUrl}/rest/v1/${C.table}?select=*&order=updated_at.desc`, {
          headers: { apikey: C.supabaseKey, Authorization: 'Bearer ' + C.supabaseKey, Range: `${from}-${from + step - 1}`, 'Range-Unit': 'items' },
        });
        const body = await r.json();
        if (!r.ok) throw Object.assign(new Error(body.message || r.statusText), { code: body.code });
        rows.push(...body);
        if (body.length < step) break;
      }
      $('#setup').hidden = true;
      // Un registro por propiedad (ID numérico), solo las de la dueña
      const byId = new Map();
      const mine = rows.filter(isMine).map(enrich).sort((a, b) => (a.origen === 'api' ? -1 : 0) - (b.origen === 'api' ? -1 : 0)); // los datos de la API primero
      for (const r of mine) {
        const id = (String(r.c21_id).match(/Id:\s*(\d+)/i) || String(r.c21_id).match(/^(\d+)/) || [])[1] || r.c21_id;
        r.c21_id = id;
        const prev = byId.get(id);
        byId.set(id, prev ? Object.assign({}, r, Object.fromEntries(Object.entries(prev).filter(([, v]) => v != null))) : r);
      }
      state.all = [...byId.values()];
      setStatus(`${state.all.length} propiedades · ${new Date().toLocaleTimeString('es-PE')}`);
    } catch (e) {
      state.all = [];
      showSetup(e);
      setStatus('Sin conexión a datos');
    }
    fillFilters();
    render();
  }

  function showSetup(e) {
    const missing = e.code === 'PGRST205' || /schema cache|does not exist/.test(e.message);
    const el = $('#setup');
    el.hidden = false;
    el.className = 'setup';
    el.innerHTML = missing
      ? `<h2 style="margin-top:0">Falta crear la tabla en Supabase</h2>
         <ol><li>Abre tu proyecto en <a href="https://supabase.com/dashboard/project/${esc(new URL(C.supabaseUrl).hostname.split('.')[0])}/sql/new" target="_blank" rel="noopener">Supabase → SQL Editor</a>.</li>
         <li>Pega el contenido de <code>supabase/schema.sql</code> (está en el repositorio) y pulsa <b>Run</b>.</li>
         <li>Vuelve aquí y pulsa <b>Actualizar</b>.</li></ol>`
      : `<h2 style="margin-top:0">No se pudieron leer los datos</h2><p>${esc(e.message)}</p>`;
  }
  const ownerLabel = C.owner ? `Mis propiedades · ${C.owner}` : 'Mis propiedades';
  const setStatus = (t) => { $('#status').textContent = t; $('#sub').textContent = t.includes('propiedades') ? `${ownerLabel} · ${t.split('·')[0].trim()}` : ownerLabel; };
  document.title = `Century 21 Aura · ${ownerLabel}`;

  /* ---------------- Filtros ---------------- */
  function fillFilters() {
    for (const [id, col] of Object.entries(FILTERS)) {
      const sel = $('#f-' + id);
      const keep = sel.value || localStorage.getItem('aura_f_' + id) || '';
      const vals = [...new Set(state.all.map((r) => r[col]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
      sel.length = 1;
      for (const v of vals) sel.add(new Option(v, v));
      sel.value = vals.includes(keep) ? keep : '';
    }
  }
  function filtered() {
    const q = norm($('#q').value);
    const f = {};
    for (const [id, col] of Object.entries(FILTERS)) if ($('#f-' + id).value) f[col] = $('#f-' + id).value;
    return state.all.filter((r) => {
      for (const [col, v] of Object.entries(f)) if (r[col] !== v) return false;
      if (q && !norm([r.codigo, r.c21_id, r.titulo, r.direccion, r.distrito, r.provincia, r.tipo, r.agente].join(' ')).includes(q)) return false;
      return true;
    });
  }

  /* ---------------- Render ---------------- */
  /* ---------------- Resumen: ingresaron hoy ---------------- */
  const dayKey = (d) => { const x = new Date(d); return isNaN(x) ? null : `${x.getFullYear()}-${x.getMonth() + 1}-${x.getDate()}`; };
  const todayKey = () => dayKey(new Date());
  // "Ingresó hoy": se registró hoy en 21Online (fecha de publicación) o llegó hoy por primera vez al dashboard
  const ingreso = (r) => {
    const pub = r.fecha_publicacion ? new Date(r.fecha_publicacion + 'T12:00:00') : null;
    if (pub && dayKey(pub) === todayKey()) return pub;
    return r.created_at ? new Date(r.created_at) : pub;
  };
  function renderToday() {
    const all = state.all.map((r) => ({ r, t: ingreso(r) })).filter((x) => x.t).sort((a, b) => b.t - a.t);
    const hoy = all.filter((x) => dayKey(x.t) === todayKey());
    const fechaHoy = new Date().toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long' });
    const list = (hoy.length ? hoy : all.slice(0, 5));
    const sum = (arr, mon) => arr.filter((x) => x.r.precio > 0 && (x.r.moneda || 'USD') === mon).reduce((s, x) => s + Number(x.r.precio), 0);
    const usd = sum(hoy, 'USD'), pen = sum(hoy, 'PEN');
    const venta = hoy.filter((x) => x.r.operacion === 'Venta').length, alq = hoy.filter((x) => x.r.operacion === 'Alquiler').length;
    const item = ({ r, t }) => `<div class="today-item" data-id="${esc(r.c21_id)}">
        <span class="hr">${esc(hoy.length ? t.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' }) : t.toLocaleDateString('es-PE', { day: 'numeric', month: 'short' }))}</span>
        <span class="ti"><div>${hoy.length ? '<span class="today-new">NUEVA</span>' : ''}${opTag(r.operacion)} <b>${esc(r.tipo || 'Propiedad')}</b> · ${esc(r.distrito || '')}</div>
          <div class="muted">${esc(r.codigo || r.c21_id)} · ${esc(r.direccion || '')}</div></span>
        <span class="pr">${esc(money(r.precio, r.moneda))}</span></div>`;
    $('#today').innerHTML = `
      <div class="today-head"><h2>${hoy.length ? `Ingresaron hoy: ${hoy.length} ${hoy.length === 1 ? 'propiedad' : 'propiedades'}` : 'Hoy no ingresaron propiedades nuevas'}</h2>
        <span class="muted">${esc(fechaHoy.charAt(0).toUpperCase() + fechaHoy.slice(1))}${hoy.length ? '' : ' · últimas ingresadas'}</span></div>
      ${hoy.length ? `<div class="today-stats">
        <div><b>${venta}</b>en venta</div><div><b>${alq}</b>en alquiler</div>
        ${usd ? `<div><b>US$ ${esc(compact.format(usd))}</b>valor en dólares</div>` : ''}
        ${pen ? `<div><b>S/ ${esc(compact.format(pen))}</b>valor en soles</div>` : ''}</div>` : ''}
      <div class="today-list">${list.map(item).join('') || '<div class="muted">Aún no hay propiedades.</div>'}</div>`;
    $('#today').querySelectorAll('[data-id]').forEach((el) => el.addEventListener('click', () => openDetail(el.dataset.id)));
  }

  function render() {
    renderToday();
    const rows = filtered();
    renderKpis(rows);
    renderBars('#ch-dist', groupCount(rows, 'distrito').slice(0, 10), (v) => nf.format(v), 'dist');
    renderBars('#ch-tipo', groupCount(rows, 'tipo').slice(0, 10), (v) => nf.format(v), 'tipo');
    const venta = rows.filter((r) => r.operacion === 'Venta' && r.moneda !== 'PEN' && r.precio > 0);
    renderBars('#ch-precio', groupAvg(venta, 'distrito', 'precio').slice(0, 10), (v) => 'US$ ' + compact.format(v), 'dist', true);
    renderList(rows);
  }

  function renderKpis(rows) {
    const venta = rows.filter((r) => r.operacion === 'Venta');
    const alq = rows.filter((r) => r.operacion === 'Alquiler');
    const ventaUsd = venta.filter((r) => r.moneda !== 'PEN' && r.precio > 0);
    const total = ventaUsd.reduce((s, r) => s + Number(r.precio), 0);
    const ppm = ventaUsd.filter((r) => (r.area_construida || r.area_total) > 0).map((r) => r.precio / (r.area_construida || r.area_total));
    const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
    const recientes = rows.filter((r) => Date.now() - new Date(r.created_at).getTime() < 7 * 864e5).length;
    const k = [
      ['Propiedades', nf.format(rows.length), `${recientes} nuevas en 7 días`],
      ['En venta', nf.format(venta.length), rows.length ? Math.round((venta.length / rows.length) * 100) + '% del total' : ''],
      ['En alquiler', nf.format(alq.length), rows.length ? Math.round((alq.length / rows.length) * 100) + '% del total' : ''],
      ['Valor cartera en venta', ventaUsd.length ? 'US$ ' + compact.format(total) : '—', `${ventaUsd.length} con precio en US$`],
      ['Precio mediano venta', ventaUsd.length ? 'US$ ' + compact.format(median(ventaUsd.map((r) => Number(r.precio)))) : '—', 'US$'],
      ['Precio mediano por m²', ppm.length ? 'US$ ' + nf.format(median(ppm)) : '—', `${ppm.length} con área`],
    ];
    $('#kpis').innerHTML = k.map(([l, v, s]) => `<div class="kpi"><div class="lbl">${esc(l)}</div><div class="val">${esc(v)}</div><div class="sub">${esc(s)}</div></div>`).join('');
  }

  function groupCount(rows, col) {
    const m = new Map();
    for (const r of rows) { const k = r[col] || 'Sin dato'; m.set(k, (m.get(k) || 0) + 1); }
    return [...m].map(([name, value]) => ({ name, value, n: value })).sort((a, b) => b.value - a.value);
  }
  function groupAvg(rows, col, val) {
    const m = new Map();
    for (const r of rows) { const k = r[col] || 'Sin dato'; const g = m.get(k) || { s: 0, n: 0 }; g.s += Number(r[val]); g.n++; m.set(k, g); }
    return [...m].map(([name, g]) => ({ name, value: g.s / g.n, n: g.n })).sort((a, b) => b.value - a.value);
  }

  function renderBars(sel, data, fmt, filterId, avg) {
    const el = $(sel);
    if (!data.length) { el.innerHTML = '<div class="muted">Sin datos</div>'; return; }
    const max = Math.max(...data.map((d) => d.value));
    el.innerHTML = data.map((d, i) => `<div class="bar${d.name !== 'Sin dato' ? ' clickable' : ''}" data-i="${i}">
        <span class="name" title="${esc(d.name)}">${esc(d.name)}</span>
        <span class="track"><span class="fill" style="display:block;width:${Math.max(1, (d.value / max) * 100)}%"></span></span>
        <span class="num">${esc(fmt(d.value))}</span></div>`).join('');
    el.querySelectorAll('.bar').forEach((b) => {
      const d = data[b.dataset.i];
      const tipHtml = `<b>${esc(d.name)}</b><br>${avg ? `Promedio: ${esc(fmt(d.value))}<br>${d.n} propiedades` : `${d.value} propiedades`}`;
      b.addEventListener('pointermove', (e) => showTip(e, tipHtml));
      b.addEventListener('pointerleave', hideTip);
      if (d.name !== 'Sin dato') b.addEventListener('click', () => { const s = $('#f-' + filterId); s.value = s.value === d.name ? '' : d.name; onFilter(); });
    });
  }
  const tip = $('#tip');
  function showTip(e, html) {
    tip.innerHTML = html; tip.style.display = 'block';
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = Math.min(innerWidth - w - 8, e.clientX + 12) + 'px';
    tip.style.top = Math.max(8, e.clientY - h - 10) + 'px';
  }
  const hideTip = () => (tip.style.display = 'none');

  const COLS = [
    ['codigo', 'Código'], ['operacion', 'Operación'], ['tipo', 'Tipo'], ['precio', 'Precio', 'num'], ['distrito', 'Distrito'],
    ['direccion', 'Dirección'], ['area_total', 'Área m²', 'num'], ['dormitorios', 'Dorm.', 'num'], ['banos', 'Baños', 'num'],
    ['estado', 'Estado'], ['updated_at', 'Actualizado'],
  ];
  function sortRows(rows) {
    const { key, dir } = state.sort;
    return [...rows].sort((a, b) => {
      const x = a[key], y = b[key];
      if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
      return (typeof x === 'number' ? x - y : String(x).localeCompare(String(y), 'es', { numeric: true })) * dir;
    });
  }
  const opTag = (op) => (op ? `<span class="tag ${op === 'Venta' ? 'v' : op === 'Alquiler' ? 'a' : ''}">${esc(op)}</span>` : '');
  const cell = (r, k) => {
    if (k === 'precio') return esc(money(r.precio, r.moneda));
    if (k === 'operacion') return opTag(r.operacion);
    if (k === 'updated_at') return r.updated_at ? esc(new Date(r.updated_at).toLocaleDateString('es-PE')) : '';
    if (k === 'codigo') return esc(r.codigo || r.c21_id);
    if (k === 'area_total') return r.area_total != null ? esc(nf.format(r.area_total)) : '';
    return esc(r[k] ?? '');
  };

  function renderList(rows) {
    rows = sortRows(rows);
    const pages = Math.max(1, Math.ceil(rows.length / state.pageSize));
    state.page = Math.min(state.page, pages - 1);
    const slice = rows.slice(state.page * state.pageSize, (state.page + 1) * state.pageSize);
    $('#list-title').textContent = `Propiedades (${nf.format(rows.length)})`;
    $('#v-table').classList.toggle('on', state.view === 'table');
    $('#v-grid').classList.toggle('on', state.view === 'grid');
    const list = $('#list');
    if (!rows.length) {
      list.innerHTML = `<div class="empty">${state.all.length ? 'Ningún resultado con estos filtros.' : 'Aún no hay propiedades. Usa el extractor en 21Online y pulsa «Enviar a Supabase».'}</div>`;
    } else if (state.view === 'table') {
      list.innerHTML = `<div class="tablewrap"><table><thead><tr>${COLS.map(([k, l, c]) => `<th data-k="${k}" class="${c || ''}">${esc(l)}${state.sort.key === k ? (state.sort.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr></thead>
        <tbody>${slice.map((r) => `<tr data-id="${esc(r.c21_id)}">${COLS.map(([k, , c]) => `<td class="${c || ''}">${cell(r, k)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
      list.querySelectorAll('th').forEach((th) => th.addEventListener('click', () => {
        const k = th.dataset.k; state.sort = { key: k, dir: state.sort.key === k ? -state.sort.dir : 1 }; render();
      }));
    } else {
      list.innerHTML = `<div class="grid">${slice.map((r) => `<article class="card" data-id="${esc(r.c21_id)}">
        <div class="ph" style="${r.imagen_url ? `background-image:url('${esc(r.imagen_url)}')` : ''}">${r.imagen_url ? '' : '⌂'}</div>
        <div class="bd"><div>${opTag(r.operacion)} ${r.tipo ? `<span class="tag">${esc(r.tipo)}</span>` : ''}</div>
        <div class="pr">${esc(money(r.precio, r.moneda))}</div>
        <div>${esc(r.titulo || r.direccion || r.codigo || '')}</div>
        <div class="muted">${esc([r.distrito, r.provincia].filter(Boolean).join(', '))}</div>
        <div class="muted">${esc(specs(r))}</div></div></article>`).join('')}</div>`;
    }
    list.querySelectorAll('[data-id]').forEach((el) => el.addEventListener('click', () => openDetail(el.dataset.id)));
    $('#pager').innerHTML = pages > 1 ? `<button class="btn" id="pg-prev" ${state.page ? '' : 'disabled'}>‹ Anterior</button><span class="muted">${state.page + 1} / ${pages}</span><button class="btn" id="pg-next" ${state.page < pages - 1 ? '' : 'disabled'}>Siguiente ›</button>` : '';
    if (pages > 1) {
      $('#pg-prev').onclick = () => { state.page--; render(); };
      $('#pg-next').onclick = () => { state.page++; render(); };
    }
  }
  const specs = (r) => [r.area_total && nf.format(r.area_total) + ' m²', r.dormitorios != null && r.dormitorios + ' dorm.', r.banos != null && r.banos + ' baños', r.cocheras != null && r.cocheras + ' coch.'].filter(Boolean).join(' · ');

  function openDetail(id) {
    const r = state.all.find((x) => String(x.c21_id) === id);
    if (!r) return;
    const fields = [
      ['Código', r.codigo || r.c21_id], ['Operación', r.operacion], ['Tipo', r.tipo], ['Estado', r.estado], ['Precio', money(r.precio, r.moneda)],
      ['Dirección', r.direccion], ['Distrito', r.distrito], ['Provincia', r.provincia], ['Departamento', r.departamento],
      ['Área total', r.area_total && r.area_total + ' m²'], ['Área construida', r.area_construida && r.area_construida + ' m²'],
      ['Dormitorios', r.dormitorios], ['Baños', r.banos], ['Cocheras', r.cocheras], ['Agente', r.agente], ['Captado por', r.captado_por],
      ['Publicación', r.fecha_publicacion], ['Actualizado', r.updated_at && new Date(r.updated_at).toLocaleString('es-PE')],
    ].filter(([, v]) => v != null && v !== '');
    const dlg = $('#dlg');
    dlg.innerHTML = `${r.imagen_url ? `<div class="dlg-ph" style="background-image:url('${esc(r.imagen_url)}')"></div>` : ''}
      <div class="dlg-bd"><div>${opTag(r.operacion)} ${r.tipo ? `<span class="tag">${esc(r.tipo)}</span>` : ''}</div>
      <h2 style="margin:8px 0 0">${esc(money(r.precio, r.moneda))}</h2><div>${esc(r.titulo || r.direccion || '')}</div>
      <dl>${fields.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl></div>
      <div class="dlg-actions">${r.url ? `<a class="btn" href="${esc(r.url)}" target="_blank" rel="noopener" style="text-decoration:none">Abrir en 21Online ↗</a>` : ''}<button class="btn" id="dlg-close">Cerrar</button></div>`;
    dlg.showModal();
    $('#dlg-close').onclick = () => dlg.close();
  }
  $('#dlg').addEventListener('click', (e) => { if (e.target.id === 'dlg') e.target.close(); });

  function exportCSV() {
    const cols = ['c21_id', 'codigo', 'titulo', 'operacion', 'tipo', 'estado', 'precio', 'moneda', 'direccion', 'distrito', 'provincia', 'departamento', 'area_total', 'area_construida', 'dormitorios', 'banos', 'cocheras', 'agente', 'captado_por', 'url', 'fecha_publicacion', 'updated_at'];
    const q = (v) => (v == null ? '' : /[",\n;]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const csv = '﻿' + [cols.join(',')].concat(sortRows(filtered()).map((r) => cols.map((c) => q(r[c])).join(','))).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `mis_propiedades_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  }

  /* ---------------- Eventos ---------------- */
  function onFilter() {
    for (const id of Object.keys(FILTERS)) localStorage.setItem('aura_f_' + id, $('#f-' + id).value);
    state.page = 0; render();
  }
  let qt; $('#q').addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(onFilter, 150); });
  for (const id of Object.keys(FILTERS)) $('#f-' + id).addEventListener('change', onFilter);
  $('#v-table').onclick = () => { state.view = 'table'; localStorage.setItem('aura_view', 'table'); render(); };
  $('#v-grid').onclick = () => { state.view = 'grid'; localStorage.setItem('aura_view', 'grid'); render(); };
  $('#csv').onclick = exportCSV;
  $('#reload').onclick = load;
  $('#theme').onclick = () => {
    const cur = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    document.documentElement.dataset.theme = cur === 'dark' ? 'light' : 'dark';
    localStorage.setItem('aura_theme', document.documentElement.dataset.theme);
  };
  if (localStorage.getItem('aura_theme')) document.documentElement.dataset.theme = localStorage.getItem('aura_theme');

  // Marcador para celular: descarga la última versión del extractor (Vercel, con GitHub de respaldo)
  $('#bm').value = "javascript:(function(){var U=['https://century-21-aura.vercel.app/c21-aura.user.js','https://raw.githubusercontent.com/noelia1902-sudo/century-21-aura/main/tampermonkey/c21-aura.user.js','https://raw.githubusercontent.com/noelia1902-sudo/century-21-aura/claude/peaceful-faraday-u4civh/tampermonkey/c21-aura.user.js'];function run(c){new Function(c)()}function go(i){if(i>=U.length){var c=localStorage.getItem('c21aura_code');if(c)run(c);else alert('C21 Aura: no se pudo descargar el extractor');return}fetch(U[i]+'?t='+Date.now(),{cache:'no-store'}).then(function(r){if(!r.ok)throw 0;return r.text()}).then(function(c){if(c.indexOf('C21Aura')<0)throw 0;localStorage.setItem('c21aura_code',c);run(c)}).catch(function(){go(i+1)})}go(0)})();";
  $('#bm-copy').onclick = async () => {
    try { await navigator.clipboard.writeText($('#bm').value); $('#bm-copy').textContent = 'Copiado ✔'; }
    catch { $('#bm').select(); document.execCommand('copy'); $('#bm-copy').textContent = 'Copiado ✔'; }
  };

  // Recargar datos al volver a esta pestaña (p. ej. desde la llave 🔑 de 21Online)
  let lastLoad = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - lastLoad > 15000) { lastLoad = Date.now(); load(); }
  });

  load();
})();
