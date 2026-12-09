// =====================================================================
// Arranque, autenticación, estructura (header/menú) y enrutamiento.
// =====================================================================
import {
  sb, state, prefs, esc, icon, refreshIcons, toast, errMsg, openModal, checkForm, must,
  destroyCharts, APP_VERSION, TZ, navigate, avatarHTML, fotoDe, restyleCharts, ganchos, push, emoji,
  BASE, EN_PORTAL, K_REMEMBER, K_THEME,
  registrarServiceWorker,
} from './core.js';
import { invitarAvisos } from './core.js';
import { montarAccesos } from './core.js';
import equipos from './modules/equipos.js';
import patrones from './modules/patrones.js';
import verificar from './modules/verificar.js';
import historial from './modules/historial.js';
import calibraciones from './modules/calibraciones.js';
import dashboard from './modules/dashboard.js';
import usuarios from './modules/usuarios.js';
import bitacora from './modules/bitacora.js';
import ayuda from './modules/ayuda.js';
import perfil from './modules/perfil.js';

const ROUTES = {
  panel:         { mod: dashboard,     icon: 'layout-dashboard', ilus: 'n_panel', label: 'Panel',                 roles: ['admin', 'usuario'], mobile: true },
  verificar:     { mod: verificar,     icon: 'clipboard-check',  ilus: 'n_verificar', label: 'Registrar verificación', short: 'Verificar', roles: ['admin', 'usuario'], mobile: true },
  historial:     { mod: historial,     icon: 'history',          ilus: 'reloj', label: 'Historial',             roles: ['admin', 'usuario'], mobile: true },
  equipos:       { mod: equipos,       icon: 'gauge',            ilus: 'n_instrumentos', label: 'Equipos',               roles: ['admin', 'usuario'], mobile: true },
  calibraciones: { mod: calibraciones, icon: 'badge-check',      ilus: 'n_calibraciones', label: 'Calibraciones',         roles: ['admin', 'usuario'], mobile: true },
  patrones:      { mod: patrones,      icon: 'weight',           ilus: 'n_patrones', label: 'Patrones',              roles: ['admin', 'usuario'] },
  usuarios:      { mod: usuarios,      icon: 'users',            ilus: 'n_usuarios', label: 'Usuarios',              roles: ['admin', 'usuario'] },
  bitacora:      { mod: bitacora,      icon: 'scroll-text',      ilus: 'n_bitacora', label: 'Bitácora',              roles: ['admin'] },
  perfil:        { mod: perfil,        icon: 'circle-user',      ilus: 'n_perfil', label: 'Mi perfil',             roles: ['admin', 'usuario'] },
  ayuda:         { mod: ayuda,         icon: 'circle-help',      ilus: 'n_ayuda', label: 'Preguntas frecuentes',  roles: ['admin', 'usuario'] },
};

const $ = (s) => document.querySelector(s);
let current = null;
let booted = false;
let routing = false;

// ---------------- Inicio ----------------
document.getElementById('year').textContent = new Date().getFullYear();
$('#app-version').textContent = `Versión ${APP_VERSION}`;
refreshIcons();
bindGlobalEvents();
registrarServiceWorker(); // sola: el de la app; en el portal: el del portal

sb.auth.onAuthStateChange((event, session) => {
  // Diferir para no ejecutar consultas dentro del callback de Auth
  setTimeout(() => handleAuth(event, session), 0);
});

async function handleAuth(event, session) {
  if (event === 'PASSWORD_RECOVERY') { await recoveryFlow(); return; }
  if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') { state.session = session; return; }
  if (!session) {
    state.session = null; state.profile = null;
    showLogin();
    return;
  }
  if (state.session?.user?.id === session.user.id && state.profile) { state.session = session; return; }
  state.session = session;
  await loadProfileAndStart();
}

async function loadProfileAndStart() {
  try {
    const uid = state.session.user.id;
    const [{ data: p }, { data: deps }] = await Promise.all([
      sb.from('vw_mi_perfil_calbas').select('*').maybeSingle().then(must),
      sb.from('usuario_departamentos_calbas').select('departamento_id_calbas').eq('usuario_id_calbas', uid).then(must),
    ]);
    if (!p || !p.activo_calbas) {
      // Dentro del portal la sesión es la del portal: no se cierra, se vuelve al tablero con aviso
      if (EN_PORTAL) { location.replace('/#/inicio?sin=metrologia'); return; }
      await sb.auth.signOut({ scope: 'local' });
      showLogin('Tu cuenta no tiene acceso a Metrología o está inactiva. Solicítalo a un administrador.');
      return;
    }
    state.profile = p;
    state.isAdmin = p.rol_calbas === 'admin';
    state.deptos = (deps || []).map((d) => d.departamento_id_calbas);
    push.sincronizar();
    startApp();
  } catch (err) {
    console.error(err);
    showLogin(errMsg(err));
  }
}
ganchos.recargarPerfil = async () => {
  const { data } = must(await sb.from('vw_mi_perfil_calbas').select('*').maybeSingle());
  if (data) { state.profile = data; pintarUsuario(); }
};

function hideSplash() { $('#splash')?.classList.add('hidden'); }

function showLogin(message) {
  // El aviso de acceso denegado se conserva aunque enseguida llegue el evento de cierre de sesión
  if (!message) message = tomarErrorGoogle() || (Date.now() - (window.__avisoLogin?.t || 0) < 3000 ? window.__avisoLogin.m : message);
  if (message) window.__avisoLogin = { t: Date.now(), m: message };
  revisarGoogle();
  hideSplash();
  current?.mod?.destroy?.(); current = null; destroyCharts();
  $('#app').classList.add('hidden');
  $('#login').classList.remove('hidden');
  document.body.classList.remove('menu-open');
  const msg = $('#login-msg');
  if (message) { msg.textContent = message; msg.className = 'login-msg error'; } else { msg.className = 'login-msg hidden'; }
  const btn = $('#login-submit'); btn.disabled = false;
  btn.innerHTML = `${icon('log-in')} Entrar`;
  $('#login-remember').checked = prefs.get(K_REMEMBER) !== '0';
  refreshIcons();
}

// ---------------- Nueva versión publicada ----------------
let nuevaVersion = false;
async function revisarVersion() {
  if (nuevaVersion || !navigator.onLine || document.hidden) return;
  try {
    const r = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return;
    const { version } = await r.json();
    if (version && version !== APP_VERSION) {
      nuevaVersion = true;
      $('#update-ver').textContent = version;
      $('#update-bar').classList.remove('hidden');
      refreshIcons();
      // Actualización obligatoria (como en el portal): se aplica sola; si la persona está
      // escribiendo, espera a que deje el campo o la pantalla para no perder lo capturado.
      $('#update-bar [data-action="update-later"]')?.remove();
      const aplicar = () => { $('#update-bar span').textContent = `Actualizando a la versión ${version}…`; setTimeout(() => location.reload(), 1200); };
      const escribiendo = () => document.activeElement?.matches?.('input, textarea, select, [contenteditable]') || !!document.querySelector('#modal-root .modal-box');
      if (!escribiendo()) aplicar();
      else {
        const esperar = () => { if (escribiendo() && !document.hidden) return; document.removeEventListener('focusout', tarde); document.removeEventListener('visibilitychange', esperar); aplicar(); };
        const tarde = () => setTimeout(esperar, 400);
        document.addEventListener('focusout', tarde);
        document.addEventListener('visibilitychange', esperar);
      }
    }
  } catch { /* sin conexión o archivo no disponible */ }
}

// ---------------- Pantalla completa (app instalada en computadora) ----------------
// En Android el manifiesto ya abre en pantalla completa. En computadora Chrome/Edge no la
// admiten desde el manifiesto: se pide con la API Fullscreen al primer clic o tecla
// (el navegador exige una acción del usuario). Esc la quita; el botón la alterna.
const PC_INSTALADA = matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches && matchMedia('(pointer: fine)').matches
  && !!document.documentElement.requestFullscreen;
let fsMontada = false;

function entrarPantallaCompleta() {
  if (document.fullscreenElement) return;
  document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
}

function alternarPantallaCompleta() {
  if (document.fullscreenElement) { prefs.set('calbas.pantalla', 'no'); document.exitFullscreen().catch(() => {}); }
  else { prefs.set('calbas.pantalla', 'si'); entrarPantallaCompleta(); }
}

function montarPantallaCompleta() {
  if (!PC_INSTALADA || fsMontada) return;
  fsMontada = true;
  const btn = $('.fs-btn');
  btn.classList.remove('hidden');
  const pintar = () => {
    const en = !!document.fullscreenElement;
    btn.innerHTML = icon(en ? 'minimize' : 'maximize');
    btn.title = en ? 'Salir de pantalla completa' : 'Pantalla completa';
    btn.setAttribute('aria-label', btn.title);
    refreshIcons();
  };
  document.addEventListener('fullscreenchange', pintar);
  pintar();
  const auto = (e) => {
    document.removeEventListener('pointerdown', auto, true);
    document.removeEventListener('keydown', auto, true);
    if (prefs.get('calbas.pantalla') === 'no' || e.target.closest?.('.fs-btn')) return;
    entrarPantallaCompleta();
  };
  document.addEventListener('pointerdown', auto, true);
  document.addEventListener('keydown', auto, true);
}

function pintarUsuario() {
  const p = state.profile;
  $('#top-avatar').outerHTML = avatarHTML(p.nombre_completo_calbas, fotoDe(p.correo_calbas, p.avatar_url_calbas)).replace('class="avatar ', 'id="top-avatar" class="avatar ');
  $('#top-name').textContent = p.nombre_completo_calbas;
  $('#top-role').textContent = state.isAdmin ? 'Administrador' : 'Usuario';
}

// Menú de accesos del botón «+» (marca.css §31, montarAccesos de core.js): primero el registro nuevo, luego las vistas principales
function accesosApp() {
  const crear = [{ l: 'Registrar verificación', ico: 'clipboard-check', accion: 'fab-verificar' }];
  const fuera = ['panel', 'perfil', 'ayuda', 'usuarios', 'bitacora', 'importar', 'verificar'];
  const vistas = Object.entries(ROUTES).filter(([k, r]) => allowed(k) && !r.oculto && !fuera.includes(k))
    .map(([k, r]) => ({ l: r.label, ico: r.icon, go: `#/${k}` }));
  return [...crear.filter(Boolean), ...vistas].slice(0, 6);
}

function startApp() {
  // Invitación a activar las notificaciones (solo fuera del portal)
  setTimeout(() => invitarAvisos().catch(() => {}), 2500);
  hideSplash();
  $('#login').classList.add('hidden');
  $('#app').classList.remove('hidden');
  pintarUsuario();
  buildNav();
  montarAccesos(accesosApp());
  updateThemeButton();
  if (!booted) {
    booted = true;
    startClock();
    window.addEventListener('hashchange', route);
    revisarVersion();
    setInterval(revisarVersion, 10 * 60 * 1000);
    document.addEventListener('visibilitychange', revisarVersion);
  }
  closeMenu();
  montarPantallaCompleta();
  route();
}

// ---------------- Navegación ----------------
function allowed(name) { const r = ROUTES[name]; return r && r.roles.includes(state.isAdmin ? 'admin' : 'usuario'); }

function buildNav() {
  const items = Object.entries(ROUTES).filter(([k]) => allowed(k));
  // Ilustración a color de cada sección (respaldo lucide si una ruta no la tiene)
  const ico = (r) => (r.ilus ? emoji(r.ilus, 'nav-ilus') : icon(r.icon));
  $('#nav').innerHTML = items.map(([k, r]) => `<a href="#/${k}" data-route="${k}">${ico(r)}<span>${esc(r.label)}</span></a>`).join('');
  $('#mobile-nav').innerHTML = items.filter(([, r]) => r.mobile).slice(0, 5)
    .map(([k, r]) => `<a href="#/${k}" data-route="${k}">${ico(r)}<span>${esc(r.short || r.label)}</span></a>`).join('');
  refreshIcons();
}

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, qs] = raw.split('?');
  return { name: path || 'panel', params: Object.fromEntries(new URLSearchParams(qs || '')) };
}

let pendingRoute = false;
async function route() {
  if (!state.profile) return;
  if (routing) { pendingRoute = true; return; }
  routing = true;
  try {
    let { name, params } = parseHash();
    if (!allowed(name)) {
      if (ROUTES[name]) toast('No tiene permiso para acceder a esa sección.', 'warning');
      name = 'panel'; params = {};
      history.replaceState(null, '', '#/panel');
    }
    current?.mod?.destroy?.();
    destroyCharts();
    const r = ROUTES[name];
    current = r;
    document.querySelectorAll('[data-route]').forEach((a) => {
      const on = a.dataset.route === name;
      a.classList.toggle('active', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    document.title = 'Metrología';
    document.body.dataset.route = name;
    closeMenu();
    // Contenedor nuevo en cada ruta: así no se acumulan los eventos que cada módulo
    // registra en él (antes, al volver a una página, un clic abría el formulario dos veces)
    const anterior = $('#view');
    const view = anterior.cloneNode(false);
    view.classList.remove('entra');
    anterior.replaceWith(view);
    window.scrollTo(0, 0);
    // Entrada animada de la vista y barra de carga bajo el encabezado mientras render() espera
    document.body.classList.add('cargando');
    view.classList.add('entra');
    await r.mod.render(view, params);
    refreshIcons();
  } catch (err) {
    console.error(err);
    $('#view').innerHTML = `<div class="card">${esc(errMsg(err))}</div>`;
  } finally {
    document.body.classList.remove('cargando');
    routing = false;
    if (pendingRoute) { pendingRoute = false; route(); }
  }
}

// ---------------- Eventos globales ----------------
function bindGlobalEvents() {
  document.addEventListener('click', async (e) => {
    if (e.target.closest('#nav a, #mobile-nav a')) closeMenu();
    const a = e.target.closest('[data-action]');
    if (!a) return;
    switch (a.dataset.action) {
      case 'toggle-menu': toggleMenu(); break;
      case 'close-menu': closeMenu(); break;
      case 'toggle-theme': cycleTheme(); break;
      case 'set-theme': setTheme(a.dataset.tema); break;
      case 'go-profile': navigate('#/perfil'); break;
      case 'go-home': navigate('#/panel'); break;
      case 'fab-verificar': navigate('#/verificar'); break;
      case 'toggle-fs': alternarPantallaCompleta(); break;
      case 'logout': await logout(); break;
      case 'reload-app': location.reload(); break;
      case 'update-later': $('#update-bar').classList.add('hidden'); break;
      case 'toggle-pw': togglePw(a); break;
      case 'forgot': await forgotPassword(); break;
      case 'login-google': await loginGoogle(a); break;
      default: break;
    }
  });
  $('#login-form').addEventListener('submit', login);
  window.addEventListener('online', updateNet);
  window.addEventListener('offline', updateNet);
  updateNet();
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.body.classList.contains('menu-open') && !document.querySelector('.modal')) closeMenu();
  });
}

function setMenu(open) {
  document.body.classList.toggle('menu-open', open);
  document.querySelector('.top .menu-btn')?.setAttribute('aria-expanded', String(open));
}
function toggleMenu() { setMenu(!document.body.classList.contains('menu-open')); }
function closeMenu() { setMenu(false); }

function togglePw(btn) {
  const inp = btn.parentElement.querySelector('input');
  const show = inp.type === 'password';
  inp.type = show ? 'text' : 'password';
  btn.setAttribute('aria-label', show ? 'Ocultar contraseña' : 'Mostrar contraseña');
  btn.innerHTML = icon(show ? 'eye-off' : 'eye');
  refreshIcons();
}

function updateNet() {
  const el = $('#net-status');
  if (!el) return;
  const on = navigator.onLine;
  el.textContent = on ? 'En vivo' : 'Sin conexión';
  el.classList.toggle('off', !on);
  if (booted && !on) toast('Sin conexión. Los cambios no se guardarán hasta recuperar la red.', 'warning');
}

function startClock() {
  const dEl = $('#clock-date'), tEl = $('#clock-time');
  const parts = new Intl.DateTimeFormat('es-MX', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const time = new Intl.DateTimeFormat('es-MX', { timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const tick = () => {
    const now = new Date();
    const p = Object.fromEntries(parts.formatToParts(now).map((x) => [x.type, x.value]));
    const wd = p.weekday.charAt(0).toUpperCase() + p.weekday.slice(1);
    dEl.textContent = `${wd} ${p.day} de ${p.month} del ${p.year}`;
    tEl.textContent = time.format(now);
  };
  tick(); setInterval(tick, 1000);
}

// ---------------- Tema ----------------
function currentTheme() { return prefs.get(K_THEME) || 'system'; }
// Cambio de tema: fundido de toda la pantalla con View Transitions (lo hace el compositor, sin
// recalcular cada elemento ni dejar textos a medio color). Sin soporte o con movimiento reducido, al instante.
export function setTheme(t) {
  const ya = () => aplicarTema(t);
  if (document.startViewTransition && document.visibilityState === 'visible' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    // Un cambio rápido cancela el fundido anterior: no es un error
    const vt = document.startViewTransition(ya);
    [vt.ready, vt.finished, vt.updateCallbackDone].forEach((p) => p.catch(() => {}));
  }
  else ya();
}
function aplicarTema(t) {
  if (t === 'light' || t === 'dark') { document.documentElement.setAttribute('data-theme', t); prefs.set(K_THEME, t); }
  else { document.documentElement.removeAttribute('data-theme'); prefs.del(K_THEME); }
  updateThemeButton();
  setTimeout(restyleCharts, 0);
}
window.__calbasSetTheme = setTheme;
window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
  if (currentTheme() !== 'system') return;
  updateThemeButton();
  setTimeout(restyleCharts, 0);
});
function effectiveDark() {
  const t = currentTheme();
  return t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
}
function cycleTheme() { setTheme(effectiveDark() ? 'light' : 'dark'); }
function updateThemeButton() {
  // Selector del menú lateral (celular), como en Ruta de calidad y Servicio médico
  document.querySelectorAll('.side-tema [data-tema]').forEach((b) => { const on = (b.dataset.tema === 'dark') === effectiveDark(); b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); });
  const dark = effectiveDark();
  const btn = document.querySelector('.theme-toggle');
  btn.classList.toggle('is-dark', dark);
  btn.setAttribute('aria-label', dark ? 'Modo oscuro activo. Cambiar a modo claro' : 'Modo claro activo. Cambiar a modo oscuro');
}

// ---------------- Inicio de sesión con Google (Supabase Auth) ----------------
// Google solo identifica a la persona. La cuenta debe existir (el servidor impide altas nuevas:
// disparador portal_bloquear_alta_oauth) y, igual que con contraseña, después se revisa que esté
// activa y con acceso en la tabla de usuarios de esta app; si no, se cierra la sesión con un aviso.
async function loginGoogle(btn) {
  const msg = $('#login-msg');
  msg.className = 'login-msg hidden';
  prefs.set(K_REMEMBER, $('#login-remember').checked ? '1' : '0');
  btn.disabled = true;
  const { error } = await sb.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: `${location.origin}${location.pathname}`, queryParams: { prompt: 'select_account', hd: 'petstable.mx' } },
  });
  if (error) { btn.disabled = false; msg.textContent = 'No se pudo abrir Google. Intenta de nuevo.'; msg.className = 'login-msg error'; }
}
// El botón aparece solo cuando el proveedor Google está activo en Supabase (configuración pública
// de Auth); mientras no lo esté, el inicio de sesión se ve como siempre.
var googleRevisado = null;
function revisarGoogle() {
  googleRevisado ||= fetch(`${sb.supabaseUrl}/auth/v1/settings`, { headers: { apikey: sb.supabaseKey } })
    .then((r) => (r.ok ? r.json() : null)).then((s) => !!s?.external?.google).catch(() => false);
  googleRevisado.then((ok) => document.querySelectorAll('.login-o, .btn-google').forEach((el) => el.classList.toggle('hidden', !ok)));
}


// Error que Google o Supabase devuelven en la dirección (#error=… o ?error=…): se muestra una vez
// en el inicio de sesión y se limpia la dirección.
function tomarErrorGoogle() {
  const p = new URLSearchParams(location.hash.slice(1)), q = new URLSearchParams(location.search);
  const desc = p.get('error_description') || q.get('error_description') || '';
  const code = p.get('error') || q.get('error') || '';
  if (!desc && !code) return '';
  history.replaceState(history.state, '', location.pathname);
  if (/saving new user|portal_sin_registro|not allowed|signup/i.test(desc)) return 'Tu cuenta de Google no está registrada en Pet\'s Table. Pide tu acceso a un administrador.';
  if (code === 'access_denied') return 'Se canceló el inicio de sesión con Google.';
  return `No se pudo entrar con Google${desc ? `: ${desc}` : '.'}`;
}


// ---------------- Autenticación ----------------
async function login(e) {
  e.preventDefault();
  const form = e.currentTarget;
  const msg = $('#login-msg');
  msg.className = 'login-msg hidden';
  if (!checkForm(form, {
    email: (v) => (/@petstable\.mx$/i.test(v) ? '' : 'Usa tu correo corporativo @petstable.mx.'),
  })) return;
  const btn = $('#login-submit');
  if (btn.disabled) return;
  btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span> Verificando…';
  prefs.set(K_REMEMBER, $('#login-remember').checked ? '1' : '0');
  const { error } = await sb.auth.signInWithPassword({
    email: form.email.value.trim().toLowerCase(),
    password: form.password.value,
  });
  if (error) {
    btn.disabled = false; btn.innerHTML = `${icon('log-in')} Entrar`; refreshIcons();
    msg.className = 'login-msg error';
    msg.textContent = /invalid login credentials/i.test(error.message)
      ? 'Correo o contraseña incorrectos.'
      : /email not confirmed/i.test(error.message) ? 'Tu correo aún no está confirmado. Revisa tu bandeja de entrada.'
      : /rate limit|too many/i.test(error.message) ? 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.'
      : errMsg(error);
    return;
  }
  form.password.value = '';
}

async function logout() {
  await push.desvincular();
  // scope "local": cierra solo esta sesión (otras apps de Pet's Table comparten la cuenta)
  await sb.auth.signOut({ scope: 'local' });
  // Dentro del portal se cierra la sesión del portal: se vuelve a su inicio de sesión
  if (EN_PORTAL) { location.replace('/'); return; }
  state.profile = null; state.session = null;
  history.replaceState(null, '', location.pathname);
  showLogin();
  toast('Sesión cerrada.', 'success');
}

async function forgotPassword() {
  const email = $('#login-email').value.trim();
  await openModal({
    title: 'Restablecer contraseña',
    subtitle: 'Te enviaremos un enlace a tu correo corporativo.',
    size: 'sm', submitText: 'Enviar enlace', confirmDiscard: false,
    body: `<div class="field"><label for="fp-email">Correo corporativo <span class="req">*</span></label>
      <input id="fp-email" name="email" type="email" required maxlength="120" value="${esc(email)}" placeholder="nombre@petstable.mx"></div>
      <p class="hint">Esta contraseña es la misma de tu cuenta Pet's Table en las demás aplicaciones.</p>`,
    onSubmit: async ({ form }) => {
      if (!checkForm(form, { email: (v) => (/@petstable\.mx$/i.test(v) ? '' : 'Usa tu correo @petstable.mx.') })) return false;
      const { error } = await sb.auth.resetPasswordForEmail(form.email.value.trim().toLowerCase(), { redirectTo: `${location.origin}${BASE}` });
      if (error) throw error;
      toast('Si el correo está registrado, recibirás un enlace para restablecer tu contraseña.', 'success', 7000);
    },
  });
}

async function recoveryFlow() {
  hideSplash();
  $('#login').classList.remove('hidden');
  await openModal({
    title: 'Define tu nueva contraseña', size: 'sm', submitText: 'Guardar contraseña', confirmDiscard: false,
    body: `<div class="field"><label for="np1">Nueva contraseña <span class="req">*</span></label>
        <input id="np1" name="p1" type="password" autocomplete="new-password" minlength="8" maxlength="128" required></div>
      <div class="field"><label for="np2">Confirmar contraseña <span class="req">*</span></label>
        <input id="np2" name="p2" type="password" autocomplete="new-password" minlength="8" maxlength="128" required></div>
      <p class="hint">Mínimo 8 caracteres. Combina letras, números y símbolos.</p>`,
    onSubmit: async ({ form }) => {
      if (!checkForm(form, { p2: (v, f) => (v !== f.p1.value ? 'Las contraseñas no coinciden.' : '') })) return false;
      const { error } = await sb.auth.updateUser({ password: form.p1.value });
      if (error) throw error;
      toast('Contraseña actualizada.', 'success');
    },
  });
  history.replaceState(null, '', location.pathname);
  const { data } = await sb.auth.getSession();
  if (data.session) { state.session = data.session; await loadProfileAndStart(); } else showLogin();
}

// Si la sesión inicial no dispara eventos (p. ej. sin sesión guardada), mostrar login
setTimeout(async () => {
  if (!$('#splash').classList.contains('hidden')) {
    const { data } = await sb.auth.getSession();
    if (!data.session) showLogin();
  }
}, 2500);

