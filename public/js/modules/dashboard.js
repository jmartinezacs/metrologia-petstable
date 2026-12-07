// =====================================================================
// Panel general: KPI del programa metrológico, estado por departamento,
// pendientes de verificación, vencimientos de calibración, alertas de
// tendencia, gráficas, accesos rápidos y tarjeta de acceso autorizado.
// =====================================================================
import {
  sb, state, esc, icon, refreshIcons, todayISO, addDays, fmtDate, fmtDateTime, fmtNum, pill, makeChart, destroyCharts,
  emptyState, errorState, navigate, monthShort, must, avatarHTML, fotoDe, calPill, verPill, tipoIcono, PALETTE, cssVar, ganchos,
  push, prefs, toast, errMsg, kpiHTML, animarCifras, emoji, ilusTipo, colorTipo, paletaCat,
} from '../core.js';
import { cargarEquipos } from './equipos.js';
import { etiquetaIndividual } from './etiquetas.js';

let root, token = 0;

export default {
  async render(el) {
    root = el;
    const p = state.profile;
    el.innerHTML = `
      <section class="page-intro">
        <div><span class="eyebrow">Panel general</span>
          <h1 class="hello">Hola, ${esc(p.nombre_completo_calbas.split(' ')[0])} <span class="paws" aria-hidden="true">${icon('paw-print')}${icon('paw-print')}</span></h1>
          <p>Estado del programa de verificación y calibración de equipos de medición.</p></div>
      </section>
      <div id="dash-body" class="dash"></div>`;
    el.addEventListener('click', onClick);
    el.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-dash][role="link"], [data-go][role="link"]')) { e.preventDefault(); e.target.click(); }
    });
    await load();
  },
  destroy() { token++; root = null; },
};

function onClick(e) {
  const a = e.target.closest('[data-dash], [data-go]');
  if (!a) return;
  const act = a.dataset.dash || a.dataset.go;
  if (act === 'retry') return load();
  if (act === 'ficha') return ganchos.abrirFichaEquipo?.(a.dataset.id);
  if (act.startsWith('#')) navigate(act);
}

async function load() {
  const t = ++token;
  const body = root.querySelector('#dash-body');
  body.innerHTML = `<div class="grid grid-4">${'<div class="kpi"><div class="skeleton" style="width:60%"></div><div class="skeleton" style="height:30px;width:40%"></div></div>'.repeat(4)}</div>`;
  const hoy = todayISO(), inicio = `${addDays(hoy, -180).slice(0, 7)}-01`;
  try {
    const [eqs, ver, alertas, nc] = await Promise.all([
      cargarEquipos(),
      sb.from('vw_verificaciones_todas_calbas').select('fecha_calbas, dictamen_calbas, tipo_clave_calbas').eq('estado_calbas', 'vigente').gte('fecha_calbas', inicio).limit(5000).then(must),
      sb.from('vw_alertas_tendencia_calbas').select('*').then((r) => r).catch(() => ({ data: [] })),
      sb.from('vw_no_cumple_calbas').select('id_calbas, estado_seguimiento_calbas').neq('estado_seguimiento_calbas', 'cerrado').then((r) => r).catch(() => ({ data: [] })),
    ]);
    if (t !== token || !root) return;
    const activos = eqs.filter((e) => e.activo_calbas);
    const mes = hoy.slice(0, 7);
    const verMes = ver.data.filter((v) => v.fecha_calbas.startsWith(mes));
    const ncMes = verMes.filter((v) => v.dictamen_calbas === 'NO_CUMPLE').length;
    const pendientes = activos.filter((e) => ['vencida', 'sin_registro', 'por_vencer'].includes(e.estado_verificacion_calbas));
    const calAlert = activos.filter((e) => ['vencida', 'por_vencer'].includes(e.estado_calibracion_calbas));
    const calVig = activos.filter((e) => ['vigente', 'por_vencer'].includes(e.estado_calibracion_calbas));
    const calPorVencer = activos.filter((e) => e.estado_calibracion_calbas === 'por_vencer').length;
    const calVenc = activos.filter((e) => e.estado_calibracion_calbas === 'vencida').length;
    const tendencia = (alertas.data || []).filter((a) => a.alerta_tendencia_calbas);
    const sinCerrar = nc.data || [];
    const sinSeg = sinCerrar.filter((x) => x.estado_seguimiento_calbas === 'sin_seguimiento').length;
    const conformes = verMes.length ? Math.round(((verMes.length - ncMes) / verMes.length) * 100) : null;
    const nTipos = new Set(activos.map((e) => e.tipo_clave_calbas)).size;

    destroyCharts();
    body.innerHTML = `
      <div class="grid grid-4 kx-grid" id="d-kpis">
        ${kpiHTML({ tono: 'blue', ilus: 'n_instrumentos', label: 'Equipos activos', valor: fmtNum(activos.length), desc: `${nTipos} ${nTipos === 1 ? 'tipo' : 'tipos'} de instrumento`, go: '#/equipos' })}
        ${kpiHTML({ tono: 'orange', ilus: 'n_verificar', label: 'Verificaciones mensuales', valor: fmtNum(verMes.length), desc: conformes === null ? 'Sin registros este mes' : `${conformes} % conformes este mes`, go: '#/historial', barra: conformes })}
        ${kpiHTML({ tono: 'green', ilus: 'cal_vigente', label: 'Calibraciones vigentes', valor: fmtNum(calVig.length), desc: calPorVencer ? `${calPorVencer} por vencer en 30 días` : `De ${activos.length} equipos activos`, go: '#/calibraciones?estado=vigente' })}
        ${kpiHTML({ tono: calVenc ? 'red' : 'violet', ilus: 'cal_vencida', label: 'Calibraciones vencidas', valor: fmtNum(calVenc), desc: calVenc ? 'Requieren calibración externa' : 'Ninguna vencida', go: '#/calibraciones?estado=vencida' })}
      </div>
      ${sinCerrar.length || tendencia.length ? `<div class="notice error mt">${icon('triangle-alert')}<span>${sinCerrar.length ? `<b>${sinCerrar.length} ${sinCerrar.length === 1 ? 'verificación «no cumple» sin cerrar' : 'verificaciones «no cumple» sin cerrar'}</b>${sinSeg ? ` (${sinSeg} sin acción correctiva)` : ''}. Registra la acción tomada (ajuste, reparación, calibración o retiro) y ciérrala con su evidencia; el aviso desaparece al cerrarlas. ` : ''}${tendencia.length ? `<b>${tendencia.length} báscula(s) con alerta de tendencia</b> (3 o más «no cumple» en sus últimas 5 verificaciones).` : ''}</span>
        <button class="btn red sm" data-dash="#/historial?seguimiento=pendiente">${icon('wrench')} Dar seguimiento</button></div>` : ''}
      <div class="grid grid-main mt">
        <div class="card">${cardHead('Pendientes de verificación', 'Ordenados por urgencia', `<button class="btn grad-orange" data-dash="#/verificar">${icon('clipboard-plus')} Verificar ahora</button>`)}
          ${listaPendientes(pendientes)}</div>
        <div class="card">${cardHead('Calibraciones próximas', 'Vencidas y por vencer', `<button class="btn grad-teal" data-dash="#/calibraciones">${icon('badge-check')} Ver todas las calibraciones</button>`)}
          ${listaCal(calAlert)}</div>
      </div>
      <div class="grid grid-2 mt">
        ${chartCard('ch-mes', 'Verificaciones por mes', 'Últimos 6 meses · cumple vs. no cumple')}
        ${chartCard('ch-tipo', 'Equipos por tipo', 'Inventario activo')}
      </div>
      <div class="card mt">${cardHead('Estado por departamento', 'Equipos activos, verificaciones al día y calibraciones vigentes')}${deptosHTML(activos)}</div>
      ${quickHTML()}
      ${accesoHTML()}`;
    refreshIcons();
    animarCifras(body.querySelector('#d-kpis'));
    drawCharts(ver.data, activos, inicio);
    sugerirAvisos(body, t);
    if (state.isAdmin) etiquetasDanadas(body, t, activos);
  } catch (err) {
    if (t !== token) return;
    console.error(err);
    body.innerHTML = errorState(err).replace('data-action="retry"', 'data-dash="retry"');
    refreshIcons();
  }
}

const cardHead = (title, sub = '', btn = '') =>
  `<div class="card-head center"><div><h3>${esc(title)}</h3>${sub ? `<p>${esc(sub)}</p>` : ''}</div>${btn}</div>`;
const chartCard = (id, title, sub) =>
  `<div class="card chart-card">${cardHead(title, sub)}<div class="chart-box" tabindex="0" title="Ampliar gráfica"><canvas id="${id}" role="img" aria-label="${esc(title)}"></canvas></div></div>`;
const eqIco = (e) => `<span class="eq-ico sm ilus t-${esc(e.tipo_clave_calbas.toLowerCase())}">${emoji(ilusTipo(e))}</span>`;

function listaPendientes(rows) {
  if (!rows.length) return emptyState({ ico: 'circle-check-big', title: 'Todo al día', text: 'Todos los equipos activos tienen su verificación vigente.' });
  const orden = { vencida: 0, sin_registro: 1, por_vencer: 2 };
  rows = [...rows].sort((a, b) => orden[a.estado_verificacion_calbas] - orden[b.estado_verificacion_calbas] || String(a.proxima_verificacion_calbas).localeCompare(String(b.proxima_verificacion_calbas)));
  return `<div class="list">${rows.slice(0, 7).map((e) => `
    <button class="list-item" data-dash="#/verificar?equipo=${e.id_calbas}" style="text-align:left;cursor:pointer;color:inherit">
      ${eqIco(e)}<div class="li-main"><b>${esc(e.codigo_calbas)} · ${esc(e.tipo_nombre_calbas)}</b>
      <span>${esc(e.departamento_calbas || '')}${e.proxima_verificacion_calbas ? ` · tocaba el ${fmtDate(e.proxima_verificacion_calbas)}` : ' · nunca verificado'}${atraso(e)}</span></div>
      ${verPill(e.estado_verificacion_calbas)}</button>`).join('')}</div>
    ${rows.length > 7 ? `<p class="hint">Y ${rows.length - 7} más en <a href="#/equipos?estado=ver_atrasada">Equipos</a>.</p>` : ''}`;
}

function listaCal(rows) {
  if (!rows.length) return emptyState({ ico: 'badge-check', title: 'Sin vencimientos próximos', text: 'Ninguna calibración vence en los próximos 30 días.' });
  rows = [...rows].sort((a, b) => (a.dias_calibracion_calbas ?? 0) - (b.dias_calibracion_calbas ?? 0));
  return `<div class="list">${rows.slice(0, 7).map((e) => `
    <button class="list-item" data-dash="ficha" data-id="${e.id_calbas}" style="text-align:left;cursor:pointer;color:inherit">
      <div class="date-chip"><small>${esc(monthShort(e.vencimiento_calibracion_calbas))}</small><b>${esc(e.vencimiento_calibracion_calbas.slice(8, 10))}</b></div>
      <div class="li-main"><b>${esc(e.codigo_calbas)} · ${esc(e.tipo_nombre_calbas)}</b><span>${esc(e.proveedor_laboratorio_calbas || 'Laboratorio no registrado')} · ${e.dias_calibracion_calbas < 0 ? `vencida hace ${-e.dias_calibracion_calbas} días` : `vence en ${e.dias_calibracion_calbas} días`}</span></div>
      ${calPill(e.estado_calibracion_calbas)}</button>`).join('')}</div>`;
}

function deptosHTML(activos) {
  const g = {};
  activos.forEach((e) => {
    const d = (g[e.departamento_calbas || 'Sin departamento'] ||= { total: 0, verOk: 0, calOk: 0, nc: 0 });
    d.total++;
    if (e.estado_verificacion_calbas === 'al_dia' || e.estado_verificacion_calbas === 'por_vencer') d.verOk++;
    if (e.estado_calibracion_calbas === 'vigente' || e.estado_calibracion_calbas === 'por_vencer') d.calOk++;
    if (e.ultimo_dictamen_calbas === 'NO_CUMPLE') d.nc++;
  });
  const ent = Object.entries(g).sort((a, b) => a[0].localeCompare(b[0]));
  if (!ent.length) return emptyState({ ico: 'building-2', title: 'Sin equipos' });
  const bar = (n, total) => { const p = total ? Math.round((n / total) * 100) : 0; return `<div class="meter"><span style="width:${p}%" class="${p === 100 ? 'ok' : p >= 70 ? 'warn' : 'bad'}"></span></div><small>${n}/${total} · ${p} %</small>`; };
  return `<div class="dept-status">${ent.map(([n, d]) => `<div class="dept-row">
      <div class="dept-name"><b>${esc(n)}</b><span>${d.total} equipo(s)${d.nc ? ` · ${pill(`${d.nc} no cumple`, 'bad')}` : ''}</span></div>
      <div class="dept-metric"><span>Verificación al día</span>${bar(d.verOk, d.total)}</div>
      <div class="dept-metric"><span>Calibración vigente</span>${bar(d.calOk, d.total)}</div></div>`).join('')}</div>`;
}

function drawCharts(ver, activos, inicio) {
  const meses = [];
  for (let d = inicio; meses.length < 7; d = addDays(`${d.slice(0, 7)}-28`, 5)) meses.push(d.slice(0, 7));
  const cuenta = (m, dic) => ver.filter((v) => v.fecha_calbas.startsWith(m) && v.dictamen_calbas === dic).length;
  const c1 = document.getElementById('ch-mes');
  if (c1) makeChart(c1, {
    type: 'bar',
    data: { labels: meses.map((m) => monthShort(`${m}-15`)), datasets: [
      { label: 'Cumple', data: meses.map((m) => cuenta(m, 'CUMPLE')), backgroundColor: cssVar('--ok') || PALETTE[3], _colores: () => cssVar('--ok') || PALETTE[3], stack: 's' },
      { label: 'No cumple', data: meses.map((m) => cuenta(m, 'NO_CUMPLE')), backgroundColor: cssVar('--bad') || PALETTE[5], _colores: () => cssVar('--bad') || PALETTE[5], stack: 's' },
    ] },
    options: { scales: { x: { stacked: true }, y: { stacked: true } } },
  });
  // Equipos por tipo: cada tipo conserva su color (v8.0); los tipos nuevos usan la paleta categórica
  const tipos = {}, claves = {};
  activos.forEach((e) => { tipos[e.tipo_nombre_calbas] = (tipos[e.tipo_nombre_calbas] || 0) + 1; claves[e.tipo_nombre_calbas] = e.tipo_clave_calbas; });
  const nombres = Object.keys(tipos);
  // Los tipos sin color propio toman la paleta categórica en orden (el primero, azul)
  const colores = () => { let k = 0; return nombres.map((n) => colorTipo(claves[n], ['BASCULA', 'TERMOMETRO', 'POTENCIOMETRO', 'MICROPIPETA'].includes(claves[n]) ? 0 : k++)); };
  const c2 = document.getElementById('ch-tipo');
  if (c2) makeChart(c2, {
    type: 'doughnut',
    data: { labels: nombres, datasets: [{ data: Object.values(tipos), backgroundColor: colores(), _colores: colores, _centro: { valor: fmtNum(activos.length), etiqueta: 'equipos' } }] },
    options: { plugins: { legend: { position: window.innerWidth < 560 ? 'bottom' : 'right' } } },
  });
}

function quickHTML() {
  const items = [
    ['#/verificar', 'clipboard-plus', 'Registrar verificación', 'Tres lecturas contra un patrón'],
    ['#/historial', 'history', 'Historial', 'Consulta y exporta registros'],
    ['#/equipos', 'gauge', 'Equipos', 'Inventario y fichas técnicas'],
    state.isAdmin ? ['#/calibraciones', 'badge-check', 'Calibraciones', 'Certificados y vencimientos'] : ['#/patrones', 'weight', 'Patrones', 'Pesas y referencias vigentes'],
  ];
  return `<section class="card mt quick-section">${cardHead('Accesos rápidos', 'Las acciones más utilizadas')}
    <div class="quick-grid">${items.map(([a, ic, t, s]) => `<button class="quick-action" data-dash="${a}"><span class="qi">${icon(ic)}</span><b>${esc(t)}</b><span>${esc(s)}</span></button>`).join('')}</div></section>`;
}

function accesoHTML() {
  const p = state.profile;
  const u = state.session?.user;
  return `<section class="access-card mt" aria-label="Acceso autorizado">
    <div class="access-photo">${avatarHTML(p.nombre_completo_calbas, fotoDe(p.correo_calbas, p.avatar_url_calbas), 'xl')}<span class="access-check">${icon('badge-check')}</span></div>
    <div class="access-info">
      <span class="access-badge">${icon('shield-check')} Acceso autorizado</span>
      <h2>${esc(p.nombre_completo_calbas)}</h2>
      <p class="access-puesto">${esc(p.puesto_calbas || 'Puesto no registrado')}</p>
      <div class="access-tags">
        <span>${icon(state.isAdmin ? 'crown' : 'user')} ${state.isAdmin ? 'Administrador' : 'Usuario'}</span>
        <span>${icon('building-2')} ${esc(p.departamento_calbas || 'Sin departamento')}</span>
        <span>${icon('mail')} ${esc(p.correo_calbas)}</span>
        <span>${icon('clock')} Último acceso: ${fmtDateTime(u?.last_sign_in_at)}</span>
      </div>
      <p class="access-foot">${icon('lock')} Sesión verificada con tu cuenta corporativa Pet's Table.</p>
    </div>
  </section>`;
}

// Invita a activar los avisos push si este dispositivo aún no los tiene
async function sugerirAvisos(body, t) {
  if (prefs.get('calbas.avisos.omitir') === '1' || (await push.estado()) !== 'inactivo' || t !== token) return;
  const n = document.createElement('div');
  n.className = 'notice info avisos-sugerencia';
  n.innerHTML = `${icon('bell-ring')}<span><b>Activa los avisos en este dispositivo.</b> ${state.isAdmin
    ? 'Te avisaremos de las calibraciones por vencer, de las verificaciones con 3 días de atraso y de cada «no cumple».'
    : 'Te avisaremos cada mañana de los equipos que te toca verificar.'}</span>
    <div class="btns"><button class="btn navy sm" data-av="on">${icon('bell-ring')} Activar</button><button class="btn secondary sm" data-av="no">Ahora no</button></div>`;
  body.prepend(n);
  refreshIcons();
  n.querySelector('[data-av="no"]').addEventListener('click', () => { prefs.set('calbas.avisos.omitir', '1'); n.remove(); });
  n.querySelector('[data-av="on"]').addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    try { await push.activar(); toast('Avisos activados en este dispositivo.', 'success'); n.remove(); } catch (err) { toast(errMsg(err), 'error'); e.currentTarget.disabled = false; }
  });
}

// Días de atraso; desde 3 días se avisa a los administradores (recordatorios_calbas)
function atraso(e) {
  if (e.estado_verificacion_calbas !== 'vencida' || !e.proxima_verificacion_calbas) return '';
  const d = Math.round((new Date(`${todayISO()}T00:00:00`) - new Date(`${e.proxima_verificacion_calbas}T00:00:00`)) / 864e5);
  return d > 0 ? ` · <b class="${d >= 3 ? 'txt-bad' : ''}">${d} ${d === 1 ? 'día' : 'días'} de atraso</b>` : '';
}

// Etiquetas reportadas como dañadas en las verificaciones (solo administradores)
async function etiquetasDanadas(body, t, equipos) {
  const { data } = await sb.from('vw_etiquetas_danadas_calbas').select('*').is('reemplazada_at_calbas', null).order('created_at_calbas');
  if (!data?.length || t !== token) return;
  const card = document.createElement('div');
  card.className = 'card mt etq-pendientes alerta-card';
  card.setAttribute('role', 'alert');
  card.innerHTML = `<div class="alerta-head"><span class="alerta-ilus">${emoji('etiqueta_danada')}</span><div><h3>Etiquetas por reemplazar</h3>
      <p>${data.length} ${data.length === 1 ? 'etiqueta reportada' : 'etiquetas reportadas'} como dañada${data.length === 1 ? '' : 's'} en la verificación. Imprime la nueva, colócala y márcala como reemplazada.</p></div>
      <span class="alerta-n">${data.length}</span></div>
    <div class="list">${data.map((x) => `<div class="list-item">
      <span class="eq-ico sm t-${esc(String(x.tipo_clave_calbas).toLowerCase())}">${icon('tag')}</span>
      <div class="li-main"><b>${esc(x.codigo_calbas)} · ${esc(x.tipo_nombre_calbas)}</b>
        <span>${esc([x.departamento_calbas, x.ubicacion_calbas].filter(Boolean).join(' · '))} · reportó ${esc(x.reportada_por_nombre_calbas || '—')} el ${fmtDate(x.created_at_calbas)}</span></div>
      <div class="btns"><button class="btn outline sm" data-etq-pdf="${x.id_calbas}">${icon('printer')} Imprimir</button>
        <button class="btn green sm" data-etq-ok="${x.id_calbas}">${icon('check')} Reemplazada</button></div></div>`).join('')}</div>`;
  const ref = body.querySelector('.grid.grid-main');
  ref ? ref.before(card) : body.append(card);
  refreshIcons();
  card.addEventListener('click', async (ev) => {
    const pdf = ev.target.closest('[data-etq-pdf]'), ok = ev.target.closest('[data-etq-ok]');
    const x = data.find((r) => String(r.id_calbas) === (pdf || ok)?.dataset[pdf ? 'etqPdf' : 'etqOk']);
    if (!x) return;
    if (pdf) { etiquetaIndividual(equipos.find((e) => e.id_calbas === x.equipo_id_calbas) || x); return; }
    ok.disabled = true;
    try {
      must(await sb.from('etiquetas_danadas_calbas').update({ reemplazada_at_calbas: new Date().toISOString(), reemplazada_por_calbas: state.session.user.id }).eq('id_calbas', x.id_calbas));
      toast(`Etiqueta de ${x.codigo_calbas} marcada como reemplazada.`, 'success');
      ok.closest('.list-item').remove();
      const n = card.querySelectorAll('.list-item').length, cifra = card.querySelector('.alerta-n');
      if (cifra) cifra.textContent = n;
      if (!card.querySelector('.list-item')) card.remove();
    } catch (err) { toast(errMsg(err), 'error'); ok.disabled = false; }
  });
}
