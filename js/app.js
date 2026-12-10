import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY, EMAIL_DOMAIN } from './config.js';
import { mostrarSlot } from './slot.js';

// ---------- utilidades ----------
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const eur = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
const money = (n) => eur.format(n);
const signed = (n) => (n > 0 ? '+' : '') + eur.format(n);
const tone = (n) => (n > 0 ? 'pos' : n < 0 ? 'neg' : 'zero');
const pct = (n) => (Number.isFinite(n) ? `${Math.round(n * 100)} %` : '—');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hoy = () => new Date().toLocaleDateString('sv-SE'); // YYYY-MM-DD en hora local
const fecha = (iso) => new Date(iso + 'T00:00:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
const USER_RE = /^[a-z0-9_]{3,20}$/;

let toastTimer;
function toast(msg, isError = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.toggle('err', isError);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3000);
}

// ---------- arranque ----------
if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  $('#setup').hidden = false;
} else {
  iniciar();
}

function iniciar() {
  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

  let me = null;        // { id, username }
  let todas = [];       // visitas visibles (mías + compañeros de grupo)
  let grupos = [];      // mis grupos con sus miembros
  let grupoSel = localStorage.getItem('grupoSel');
  let codigoInvitacion = (new URLSearchParams(location.search).get('codigo') || '').trim().toUpperCase().slice(0, 6) || null;
  if (codigoInvitacion) $('#invite-note').hidden = false;
  let editId = null;    // visita en edición
  let periodo = 'todo';
  let modo = 'login';

  // ===== AUTENTICACIÓN =====
  $$('.tab').forEach((b) => b.addEventListener('click', () => {
    modo = b.dataset.mode;
    $$('.tab').forEach((x) => x.classList.toggle('active', x === b));
    $('#auth-submit').textContent = modo === 'login' ? 'Entrar' : 'Crear cuenta';
    $('#auth-form [name=password]').autocomplete = modo === 'login' ? 'current-password' : 'new-password';
    $('#auth-error').textContent = '';
  }));

  $('#auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const usuario = f.usuario.value.trim().toLowerCase();
    const password = f.password.value;
    const err = $('#auth-error');
    err.textContent = '';

    if (!USER_RE.test(usuario)) { err.textContent = 'Usuario no válido: 3–20 letras, números o _.'; return; }
    if (password.length < 6) { err.textContent = 'La contraseña debe tener al menos 6 caracteres.'; return; }

    const btn = $('#auth-submit');
    btn.disabled = true;
    const email = `${usuario}@${EMAIL_DOMAIN}`;
    try {
      if (modo === 'registro') {
        const { data, error } = await sb.auth.signUp({ email, password, options: { data: { username: usuario } } });
        if (error) throw error;
        if (!data.session) {
          err.textContent = 'Cuenta creada, pero Supabase pide confirmar email. Desactiva "Confirm email" en Authentication → Sign In / Providers → Email.';
        }
      } else {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
    } catch (ex) {
      const m = ex.message || '';
      if (/invalid login/i.test(m)) err.textContent = 'Usuario o contraseña incorrectos.';
      else if (/already registered|already exists/i.test(m)) err.textContent = 'Ese nombre de usuario ya está cogido.';
      else err.textContent = m || 'Algo ha fallado. Inténtalo otra vez.';
    } finally {
      btn.disabled = false;
    }
  });

  $('#logout').addEventListener('click', () => sb.auth.signOut());

  // No hacer llamadas a Supabase dentro del callback: se difiere con setTimeout.
  sb.auth.onAuthStateChange((_evento, session) => { setTimeout(() => manejarSesion(session), 0); });

  async function manejarSesion(session) {
    if (!session) {
      me = null;
      todas = [];
      grupos = [];
      balanceAnterior = null;
      $('#app').hidden = true;
      $('#auth').hidden = false;
      return;
    }
    if (me?.id === session.user.id) return; // simple refresco de token
    const { data: perfil } = await sb.from('profiles').select('id, username').eq('id', session.user.id).maybeSingle();
    me = perfil ?? { id: session.user.id, username: session.user.user_metadata?.username ?? 'yo' };
    $('#me-name').textContent = '👤 ' + me.username;
    $('#auth').hidden = true;
    $('#app').hidden = false;
    $('#auth-form').reset();
    resetForm();
    irA('resumen');
    await cargar();
    if (codigoInvitacion) {
      irA('grupos');
      $('#form-unirse').codigo.value = codigoInvitacion;
      toast('Pulsa "Unirme" para entrar en el grupo ' + codigoInvitacion);
      codigoInvitacion = null;
      $('#invite-note').hidden = true;
      history.replaceState(null, '', location.pathname);
    }
  }

  // ===== DATOS =====
  async function cargar() {
    const [ses, grp] = await Promise.all([
      sb.from('sesiones')
        .select('id, user_id, fecha, lugar, entrada, salida, resultado, notas, created_at, profiles(username)')
        .order('fecha', { ascending: false })
        .order('created_at', { ascending: false }),
      sb.from('grupos')
        .select('id, nombre, codigo, creado_por, created_at, miembros(user_id, joined_at, profiles(username))')
        .order('created_at', { ascending: true }),
    ]);
    const { data, error } = ses;
    if (error) { toast('Error cargando datos: ' + error.message, true); return; }
    if (grp.error) toast('Error cargando grupos: ' + grp.error.message, true);
    grupos = (grp.data ?? []).map((g) => ({
      ...g,
      miembros: (g.miembros ?? [])
        .map((m) => ({ id: m.user_id, username: m.profiles?.username ?? '¿?' }))
        .sort((a, b) => a.username.localeCompare(b.username)),
    }));
    if (!grupos.some((g) => g.id === grupoSel)) grupoSel = grupos[0]?.id ?? null;
    todas = data.map((r) => ({
      ...r,
      entrada: Number(r.entrada),
      salida: Number(r.salida),
      resultado: Number(r.resultado),
      username: r.profiles?.username ?? '¿?',
    }));
    pintarTodo();
  }

  function pintarTodo() {
    pintarResumen();
    pintarHistorial();
    pintarRanking();
    pintarGrupos();
  }

  const mias = () => todas.filter((r) => r.user_id === me.id);

  // ===== NAVEGACIÓN =====
  $$('.nav-btn').forEach((b) => b.addEventListener('click', () => irA(b.dataset.view)));
  $$('[data-goto]').forEach((b) => b.addEventListener('click', () => irA(b.dataset.goto)));
  function irA(vista) {
    $$('.nav-btn').forEach((x) => x.classList.toggle('active', x.dataset.view === vista));
    $$('.view').forEach((v) => { v.hidden = v.id !== 'view-' + vista; });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ===== FORMULARIO =====
  const form = $('#form-sesion');
  const actualizarPreview = () => {
    const e = parseFloat(form.entrada.value);
    const s = parseFloat(form.salida.value);
    const p = $('#preview');
    if (Number.isFinite(e) && Number.isFinite(s)) {
      const r = s - e;
      p.textContent = signed(r);
      p.className = tone(r);
    } else {
      p.textContent = '—';
      p.className = '';
    }
  };
  form.addEventListener('input', actualizarPreview);

  function resetForm() {
    editId = null;
    form.reset();
    form.fecha.value = hoy();
    $('#form-title').textContent = 'Nueva visita';
    $('#save-btn').textContent = 'Guardar visita';
    $('#cancel-edit').hidden = true;
    actualizarPreview();
  }
  $('#cancel-edit').addEventListener('click', resetForm);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fila = {
      fecha: form.fecha.value,
      lugar: form.lugar.value.trim() || null,
      entrada: Math.round(parseFloat(form.entrada.value) * 100) / 100,
      salida: Math.round(parseFloat(form.salida.value) * 100) / 100,
      notas: form.notas.value.trim() || null,
    };
    if (!(fila.entrada >= 0) || !(fila.salida >= 0)) { toast('Las cantidades deben ser 0 o más.', true); return; }

    const btn = $('#save-btn');
    btn.disabled = true;
    const { error } = editId
      ? await sb.from('sesiones').update(fila).eq('id', editId)
      : await sb.from('sesiones').insert({ ...fila, user_id: me.id });
    btn.disabled = false;
    if (error) { toast('No se pudo guardar: ' + error.message, true); return; }

    const r = Math.round((fila.salida - fila.entrada) * 100) / 100;
    const eraEdicion = !!editId;
    resetForm();
    if (eraEdicion) {
      toast('Visita actualizada');
      await cargar();
    } else {
      // la tragaperras mientras se recargan los datos por detrás
      await Promise.all([mostrarSlot({ resultado: r, entrada: fila.entrada }), cargar()]);
    }
  });

  function editar(id) {
    const r = todas.find((x) => x.id === id && x.user_id === me.id);
    if (!r) return;
    editId = id;
    form.fecha.value = r.fecha;
    form.lugar.value = r.lugar ?? '';
    form.entrada.value = r.entrada;
    form.salida.value = r.salida;
    form.notas.value = r.notas ?? '';
    $('#form-title').textContent = 'Editar visita';
    $('#save-btn').textContent = 'Guardar cambios';
    $('#cancel-edit').hidden = false;
    actualizarPreview();
    irA('resumen');
    form.entrada.focus();
  }

  async function borrar(id) {
    const r = todas.find((x) => x.id === id);
    if (!r || !confirm(`¿Borrar la visita del ${fecha(r.fecha)} (${signed(r.resultado)})?`)) return;
    const { error } = await sb.from('sesiones').delete().eq('id', id);
    if (error) { toast('No se pudo borrar: ' + error.message, true); return; }
    if (editId === id) resetForm();
    toast('Visita borrada');
    await cargar();
  }

  // ===== MI RESUMEN =====
  let balanceAnterior = null;
  function contarHasta(el, desdeV, hastaV, ms = 900) {
    if (desdeV === hastaV || matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = signed(hastaV); return; }
    const t0 = performance.now();
    const paso = (t) => {
      const p = Math.min(1, (t - t0) / ms);
      const v = desdeV + (hastaV - desdeV) * (1 - Math.pow(1 - p, 3));
      el.textContent = signed(Math.round(v * 100) / 100);
      if (p < 1) requestAnimationFrame(paso);
    };
    requestAnimationFrame(paso);
    el.classList.add('flash');
  }
  function pintarResumen() {
    const m = mias();
    const total = m.reduce((a, r) => a + r.resultado, 0);
    const metido = m.reduce((a, r) => a + r.entrada, 0);
    const ganadas = m.filter((r) => r.resultado > 0).length;
    const mejor = m.length ? Math.max(...m.map((r) => r.resultado)) : 0;
    const peor = m.length ? Math.min(...m.map((r) => r.resultado)) : 0;

    $('#stats').innerHTML = `
      <div class="stat main"><div class="label">Balance total</div><div class="value ${tone(total)}">${signed(total)}</div></div>
      <div class="stat"><div class="label">Visitas</div><div class="value">${m.length}</div></div>
      <div class="stat"><div class="label">Total metido</div><div class="value">${money(metido)}</div></div>
      <div class="stat"><div class="label">% ganadas</div><div class="value">${m.length ? pct(ganadas / m.length) : '—'}</div></div>
      <div class="stat"><div class="label">Mejor visita</div><div class="value ${tone(mejor)}">${m.length ? signed(mejor) : '—'}</div></div>
      <div class="stat"><div class="label">Peor visita</div><div class="value ${tone(peor)}">${m.length ? signed(peor) : '—'}</div></div>
      <div class="stat"><div class="label">Rentabilidad</div><div class="value ${tone(total)}">${metido ? pct(total / metido) : '—'}</div></div>`;
    contarHasta($('.stat.main .value'), balanceAnterior ?? 0, total);
    balanceAnterior = total;

    // lugares ya usados para autocompletar
    const lugares = [...new Set(todas.map((r) => r.lugar).filter(Boolean))];
    $('#lugares').innerHTML = lugares.map((l) => `<option value="${esc(l)}">`).join('');

    pintarGrafica(m);
  }

  function pintarGrafica(m) {
    const cont = $('#chart');
    if (m.length < 2) {
      cont.innerHTML = '<p class="empty">Apunta al menos 2 visitas para ver la gráfica.</p>';
      return;
    }
    const orden = [...m].sort((a, b) => (a.fecha + a.created_at).localeCompare(b.fecha + b.created_at));
    let acc = 0;
    const puntos = [0, ...orden.map((r) => (acc += r.resultado))];
    const W = 600, H = 160, P = 8;
    const min = Math.min(0, ...puntos), max = Math.max(0, ...puntos);
    const span = max - min || 1;
    const x = (i) => P + (i * (W - 2 * P)) / (puntos.length - 1);
    const y = (v) => P + ((max - v) * (H - 2 * P)) / span;
    const linea = puntos.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    const area = `${x(0).toFixed(1)},${y(0).toFixed(1)} ${linea} ${x(puntos.length - 1).toFixed(1)},${y(0).toFixed(1)}`;
    const last = puntos.length - 1;
    cont.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Balance acumulado: ${signed(acc)}">
        <defs>
          <linearGradient id="g-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#e8c25a" stop-opacity=".35"/>
            <stop offset="1" stop-color="#e8c25a" stop-opacity="0"/>
          </linearGradient>
          <linearGradient id="g-line" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stop-color="#a87c22"/><stop offset=".5" stop-color="#fff1b5"/><stop offset="1" stop-color="#e8c25a"/>
          </linearGradient>
        </defs>
        <polygon points="${area}" fill="url(#g-area)"/>
        <line x1="${P}" x2="${W - P}" y1="${y(0)}" y2="${y(0)}" stroke="rgba(232,194,90,.45)" stroke-dasharray="5 5" vector-effect="non-scaling-stroke"/>
        <polyline points="${linea}" fill="none" stroke="url(#g-line)" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
        <circle cx="${x(last)}" cy="${y(acc)}" r="4" fill="${acc >= 0 ? 'var(--pos)' : 'var(--neg)'}" stroke="#000" vector-effect="non-scaling-stroke"/>
      </svg>`;
  }

  // ===== HISTORIAL =====
  function pintarHistorial() {
    const m = mias();
    $('#historial-empty').hidden = m.length > 0;
    $('#historial-body').innerHTML = m.map((r) => `
      <tr>
        <td>${fecha(r.fecha)}</td>
        <td>${esc(r.lugar ?? '—')}</td>
        <td class="num">${money(r.entrada)}</td>
        <td class="num">${money(r.salida)}</td>
        <td class="num ${tone(r.resultado)}"><strong>${signed(r.resultado)}</strong></td>
        <td class="notes">${esc(r.notas ?? '')}</td>
        <td class="num">
          <button class="icon-btn" data-edit="${r.id}" title="Editar">✏️</button>
          <button class="icon-btn" data-del="${r.id}" title="Borrar">🗑️</button>
        </td>
      </tr>`).join('');
  }

  $('#historial-body').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.edit) editar(Number(b.dataset.edit));
    if (b.dataset.del) borrar(Number(b.dataset.del));
  });

  // ===== RANKING =====
  // El periodo es común a "Ranking" y "Grupos"
  $$('.chip[data-periodo]').forEach((c) => c.addEventListener('click', () => {
    periodo = c.dataset.periodo;
    $$('.chip[data-periodo]').forEach((x) => x.classList.toggle('active', x.dataset.periodo === periodo));
    pintarRanking();
    pintarRankingGrupos();
  }));

  // Primer día incluido en el periodo (YYYY-MM-DD) o null = desde siempre
  function desde() {
    const h = hoy();
    if (periodo === 'anio') return h.slice(0, 4) + '-01-01';
    if (periodo === 'mes') return h.slice(0, 7) + '-01';
    if (periodo === '30d') {
      const d = new Date();
      d.setDate(d.getDate() - 30);
      return d.toLocaleDateString('sv-SE');
    }
    return null;
  }
  const enPeriodo = (r, d = desde()) => !d || r.fecha >= d;

  $('#sel-grupo').addEventListener('change', (e) => {
    grupoSel = e.target.value;
    localStorage.setItem('grupoSel', grupoSel);
    pintarRanking();
  });

  function pintarRanking() {
    const sinGrupo = grupos.length === 0;
    $('#sin-grupo').hidden = !sinGrupo;
    $('#ranking-contenido').hidden = sinGrupo;
    if (sinGrupo) return;

    const grupo = grupos.find((g) => g.id === grupoSel) ?? grupos[0];
    $('#sel-grupo').innerHTML = grupos.map((g) =>
      `<option value="${g.id}" ${g.id === grupo.id ? 'selected' : ''}>${esc(g.nombre)}</option>`).join('');

    const ids = new Set(grupo.miembros.map((m) => m.id));
    const d = desde();
    const filas = todas.filter((r) => ids.has(r.user_id) && enPeriodo(r, d));
    const jug = new Map(grupo.miembros.map((m) =>
      [m.id, { id: m.id, nombre: m.username, total: 0, metido: 0, n: 0, ganadas: 0 }]));
    for (const r of filas) {
      const j = jug.get(r.user_id);
      j.total += r.resultado;
      j.metido += r.entrada;
      j.n += 1;
      if (r.resultado > 0) j.ganadas += 1;
      jug.set(r.user_id, j);
    }
    const lista = [...jug.values()].sort((a, b) => b.total - a.total);

    const podio = (arr, vacio) => arr.length
      ? arr.map((j, i) => `
          <li class="${j.id === me.id ? 'me' : ''}" style="--i:${i}">
            <span class="ficha ${['ficha-oro', 'ficha-plata', 'ficha-bronce'][i] ?? 'ficha-negra'}">${i + 1}</span>
            <span class="who">${esc(j.nombre)}${j.id === me.id ? ' <em class="tu">(tú)</em>' : ''}<small>${j.n} visita${j.n === 1 ? '' : 's'}</small></span>
            <span class="amt ${tone(j.total)}">${signed(j.total)}</span>
          </li>`).join('')
      : `<li class="empty-li">${vacio}</li>`;

    $('#rank-ganan').innerHTML = podio(lista.filter((j) => j.total > 0), 'Nadie va ganando… de momento.');
    $('#rank-pierden').innerHTML = podio(lista.filter((j) => j.total < 0).reverse(), 'Nadie va perdiendo. ¡Milagro!');

    // records de una sola visita
    const record = (r, sel) => {
      $(sel).innerHTML = r
        ? `<div class="big-amt ${tone(r.resultado)}">${signed(r.resultado)}</div>
           <div class="meta">${esc(r.username)} · ${fecha(r.fecha)}${r.lugar ? ' · ' + esc(r.lugar) : ''}</div>`
        : '<div class="meta">Sin datos</div>';
    };
    const porRes = [...filas].sort((a, b) => b.resultado - a.resultado);
    record(porRes.length && porRes[0].resultado > 0 ? porRes[0] : null, '#record-mejor');
    const ultimo = porRes[porRes.length - 1];
    record(ultimo && ultimo.resultado < 0 ? ultimo : null, '#record-peor');

    // clasificación general
    $('#general-empty').hidden = filas.length > 0;
    $('#general-body').innerHTML = lista.map((j, i) => `
      <tr class="${j.id === me.id ? 'me' : ''}" style="--i:${i}">
        <td>${i + 1}</td>
        <td><strong>${esc(j.nombre)}</strong></td>
        <td class="num">${j.n}</td>
        <td class="num">${money(j.metido)}</td>
        <td class="num ${tone(j.total)}"><strong>${signed(j.total)}</strong></td>
        <td class="num">${j.n ? pct(j.ganadas / j.n) : '—'}</td>
        <td class="num ${tone(j.total)}">${j.metido ? pct(j.total / j.metido) : '—'}</td>
      </tr>`).join('');

    // actividad reciente del grupo
    $('#feed').innerHTML = filas.slice(0, 15).map((r, i) => `
      <li style="--i:${i}">
        <span class="ficha ${r.resultado > 0 ? 'ficha-oro' : r.resultado < 0 ? 'ficha-roja' : 'ficha-negra'}" aria-hidden="true"></span>
        <span class="what"><strong>${esc(r.username)}</strong> ${r.lugar ? 'en ' + esc(r.lugar) : ''}
          <small>${fecha(r.fecha)} · metió ${money(r.entrada)}, salió con ${money(r.salida)}</small></span>
        <span class="amt ${tone(r.resultado)}">${signed(r.resultado)}</span>
      </li>`).join('') || '<li class="muted">Sin visitas en este periodo.</li>';
  }

  // ===== GRUPOS =====
  const enlaceInvitacion = (codigo) => `${location.origin}${location.pathname}?codigo=${codigo}`;

  async function copiar(texto, msg) {
    try {
      await navigator.clipboard.writeText(texto);
      toast(msg);
    } catch {
      prompt('Copia esto:', texto);
    }
  }

  function pintarGrupos() {
    const d = desde();
    $('#mis-grupos-empty').hidden = grupos.length > 0;
    $('#mis-grupos').innerHTML = grupos.map((g) => {
      const ids = new Set(g.miembros.map((m) => m.id));
      const total = todas.filter((r) => ids.has(r.user_id) && enPeriodo(r, d)).reduce((a, r) => a + r.resultado, 0);
      return `
        <div class="card grupo">
          <div class="grupo-head">
            <div>
              <h3>${esc(g.nombre)}</h3>
              <span class="muted">${g.miembros.length} miembro${g.miembros.length === 1 ? '' : 's'}</span>
            </div>
            <span class="total ${tone(total)}" title="Balance del grupo en el periodo">${signed(total)}</span>
          </div>
          <div class="codigo">
            <div><span class="lbl">Código</span><strong>${esc(g.codigo)}</strong></div>
            <div class="btns">
              <button class="btn ghost small" data-copiar-codigo="${esc(g.codigo)}">Copiar código</button>
              <button class="btn ghost small" data-copiar-enlace="${esc(g.codigo)}">Copiar enlace</button>
            </div>
          </div>
          <ul class="miembros">
            ${g.miembros.map((m) => `<li class="${m.id === me.id ? 'me' : ''}"><span class="ficha ficha-negra"></span>${esc(m.username)}</li>`).join('')}
          </ul>
          <div class="grupo-actions">
            <button class="btn ghost small" data-ver-grupo="${g.id}">Ver ranking</button>
            <button class="btn danger small" data-salir-grupo="${g.id}">Salir del grupo</button>
          </div>
        </div>`;
    }).join('');
    pintarRankingGrupos();
  }

  let rankingReq = 0;
  async function pintarRankingGrupos() {
    const req = ++rankingReq;
    const { data, error } = await sb.rpc('ranking_grupos', { p_desde: desde() });
    if (req !== rankingReq) return; // llegó una respuesta más nueva
    const ol = $('#rank-grupos');
    if (error) { ol.innerHTML = `<li class="empty-li">No se pudo cargar: ${esc(error.message)}</li>`; return; }
    const lista = (data ?? []).map((g) => ({ ...g, total: Number(g.total), metido: Number(g.metido) }))
      .sort((a, b) => b.total - a.total);
    ol.innerHTML = lista.length
      ? lista.map((g, i) => `
          <li class="${g.soy_miembro ? 'me' : ''}" style="--i:${i}">
            <span class="ficha ${['ficha-oro', 'ficha-plata', 'ficha-bronce'][i] ?? 'ficha-negra'}">${i + 1}</span>
            <span class="who">${esc(g.nombre)}${g.soy_miembro ? ' <em class="tu">(tu grupo)</em>' : ''}
              <small>${g.miembros} miembro${g.miembros === 1 ? '' : 's'} · ${g.visitas} visita${g.visitas === 1 ? '' : 's'} · media ${signed(g.miembros ? g.total / g.miembros : 0)} por cabeza</small></span>
            <span class="amt ${tone(g.total)}">${signed(g.total)}</span>
          </li>`).join('')
      : '<li class="empty-li">Todavía no hay grupos. ¡Crea el primero!</li>';
  }

  $('#mis-grupos').addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.copiarCodigo) copiar(b.dataset.copiarCodigo, 'Código copiado');
    if (b.dataset.copiarEnlace) copiar(enlaceInvitacion(b.dataset.copiarEnlace), 'Enlace de invitación copiado');
    if (b.dataset.verGrupo) {
      grupoSel = b.dataset.verGrupo;
      localStorage.setItem('grupoSel', grupoSel);
      pintarRanking();
      irA('ranking');
    }
    if (b.dataset.salirGrupo) {
      const g = grupos.find((x) => x.id === b.dataset.salirGrupo);
      const ultimo = g && g.miembros.length === 1;
      if (!g || !confirm(`¿Salir del grupo "${g.nombre}"?${ultimo ? '\nEres el último miembro: el grupo se borrará.' : ''}`)) return;
      const { error } = await sb.rpc('salir_grupo', { p_grupo: g.id });
      if (error) { toast('No se pudo salir: ' + error.message, true); return; }
      toast(`Has salido de "${g.nombre}"`);
      await cargar();
    }
  });

  $('#form-crear').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const btn = f.querySelector('button');
    btn.disabled = true;
    const { data, error } = await sb.rpc('crear_grupo', { p_nombre: f.nombre.value.trim() });
    btn.disabled = false;
    if (error) { toast(error.message, true); return; }
    f.reset();
    grupoSel = data.id;
    localStorage.setItem('grupoSel', grupoSel);
    toast(`Grupo "${data.nombre}" creado. Código: ${data.codigo}`);
    await cargar();
  });

  $('#form-unirse').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const btn = f.querySelector('button');
    btn.disabled = true;
    const { data, error } = await sb.rpc('unirse_grupo', { p_codigo: f.codigo.value.trim().toUpperCase() });
    btn.disabled = false;
    if (error) { toast(error.message, true); return; }
    f.reset();
    grupoSel = data.id;
    localStorage.setItem('grupoSel', grupoSel);
    toast(`¡Bienvenido a "${data.nombre}"! 🎉`);
    await cargar();
  });
}
