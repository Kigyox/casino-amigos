// =====================================================================
//  Tragaperras animada que se muestra al guardar una visita
//  mostrarSlot({ resultado, entrada, salida }) → Promise (al cerrarse)
// =====================================================================

const SIMBOLOS = ['🍒', '🍋', '🔔', '💎', '⭐', '🍀', '7'];
const eur = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
const signed = (n) => (n > 0 ? '+' : '') + eur.format(n);
const azar = (arr) => arr[Math.floor(Math.random() * arr.length)];
const reducido = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const MENSAJES = {
  jackpot: ['¡¡JACKPOT!!', '¡La has reventado!', '¡Hoy pagas tú las cañas!'],
  gana: ['¡Premio!', '¡Bien jugado!', '¡La suerte está contigo!', '¡Sales ganando!'],
  empate: ['Ni para ti ni para la casa', 'Tablas', 'Te vas como viniste'],
  pierde: ['La casa gana', 'Otra vez será', 'Hoy no era tu día', 'El casino te lo agradece'],
  palo: ['¡Menudo palo!', 'Esto duele…', 'Mejor no se lo cuentes a nadie'],
};

// ---------- sonido (sintetizado, sin archivos) ----------
let ctx = null;
const sonidoOn = () => localStorage.getItem('sonido') !== 'off';
function tono(freq, dur = 0.08, tipo = 'square', vol = 0.05, cuando = 0) {
  if (!sonidoOn()) return;
  try {
    ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    const t = ctx.currentTime + cuando;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = tipo;
    o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  } catch { /* sin audio, no pasa nada */ }
}
const sonidos = {
  stop: () => tono(180, 0.09, 'square', 0.06),
  jackpot: () => [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tono(f, 0.16, 'triangle', 0.08, i * 0.11)),
  gana: () => [523, 659, 784, 1047].forEach((f, i) => tono(f, 0.15, 'triangle', 0.07, i * 0.1)),
  empate: () => [440, 440].forEach((f, i) => tono(f, 0.12, 'sine', 0.06, i * 0.15)),
  pierde: () => [392, 330, 262, 196].forEach((f, i) => tono(f, 0.22, 'sawtooth', 0.04, i * 0.18)),
};

// ---------- qué sale en los rodillos ----------
function tirada(resultado, entrada) {
  if (resultado > 0 && entrada > 0 && resultado >= entrada) return { tipo: 'jackpot', reels: ['7', '7', '7'] };
  if (resultado > 0) { const s = azar(['🍒', '🔔', '💎', '⭐', '🍀']); return { tipo: 'gana', reels: [s, s, s] }; }
  if (resultado === 0) {
    const a = azar(SIMBOLOS); let b; do { b = azar(SIMBOLOS); } while (b === a);
    return { tipo: 'empate', reels: [a, a, b] };
  }
  // pérdida: los tres distintos
  const pool = [...SIMBOLOS].sort(() => Math.random() - 0.5);
  const palo = entrada > 0 && -resultado >= entrada * 0.75;
  return { tipo: palo ? 'palo' : 'pierde', reels: pool.slice(0, 3) };
}

const celda = (s) => `<div class="sym">${s === '7' ? '<span class="seven">7</span>' : s}</div>`;

// ---------- monedas ----------
function lluviaMonedas(cont, n) {
  for (let i = 0; i < n; i++) {
    const c = document.createElement('span');
    c.className = 'coin';
    c.textContent = '€';
    c.style.left = Math.random() * 100 + 'vw';
    c.style.setProperty('--d', (1.6 + Math.random() * 1.6).toFixed(2) + 's');
    c.style.setProperty('--delay', (Math.random() * 1.2).toFixed(2) + 's');
    c.style.setProperty('--s', (22 + Math.random() * 22).toFixed(0) + 'px');
    c.style.setProperty('--x', ((Math.random() - 0.5) * 160).toFixed(0) + 'px');
    cont.appendChild(c);
  }
}

function contar(el, hasta, ms) {
  if (ms <= 0) { el.textContent = signed(hasta); return; }
  const t0 = performance.now();
  const paso = (t) => {
    const p = Math.min(1, (t - t0) / ms);
    const v = hasta * (1 - Math.pow(1 - p, 3));
    el.textContent = signed(Math.round(v * 100) / 100);
    if (p < 1) requestAnimationFrame(paso);
  };
  requestAnimationFrame(paso);
}

// ---------- la máquina ----------
export function mostrarSlot({ resultado, entrada }) {
  return new Promise((resolve) => {
    const sinAnim = reducido();
    const { tipo, reels } = tirada(resultado, entrada);
    const tono_ = resultado > 0 ? 'pos' : resultado < 0 ? 'neg' : 'zero';

    const ov = document.createElement('div');
    ov.className = 'slot-overlay';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-label', 'Resultado de la visita');
    ov.innerHTML = `
      <div class="slot-machine">
        <div class="bulbs" aria-hidden="true"></div>
        <button class="slot-sound" type="button" aria-label="Activar o quitar sonido">${sonidoOn() ? '🔊' : '🔇'}</button>
        <div class="slot-title">Ranking <b>Casino</b></div>
        <div class="slot-window">
          ${reels.map(() => '<div class="reel"><div class="strip"></div></div>').join('')}
          <div class="payline" aria-hidden="true"></div>
        </div>
        <div class="slot-result" aria-live="polite">
          <div class="slot-msg">&nbsp;</div>
          <div class="slot-amt ${tono_}">&nbsp;</div>
        </div>
        <button class="btn primary slot-ok" type="button">${resultado > 0 ? 'Cobrar' : 'Seguir'}</button>
        <div class="lever" aria-hidden="true"><span></span></div>
      </div>`;
    document.body.appendChild(ov);

    const maquina = ov.querySelector('.slot-machine');
    const strips = [...ov.querySelectorAll('.strip')];
    const ALTO = parseFloat(getComputedStyle(maquina).getPropertyValue('--slot-h')) || 96; // alto de cada símbolo
    const anims = [];
    const timers = [];

    // cada rodillo: muchos símbolos al azar y el final abajo del todo
    strips.forEach((strip, i) => {
      const n = sinAnim ? 1 : 18 + i * 7;
      const lista = Array.from({ length: n }, () => azar(SIMBOLOS));
      lista.push(reels[i]);
      strip.innerHTML = lista.map(celda).join('');
      const fin = -(lista.length - 1) * ALTO;
      if (sinAnim) { strip.style.transform = `translateY(${fin}px)`; return; }
      const dur = 1100 + i * 550;
      const a = strip.animate(
        [{ transform: 'translateY(0)', filter: 'blur(0)' },
         { transform: `translateY(${fin * 0.3}px)`, filter: 'blur(2px)', offset: 0.25 },
         { transform: `translateY(${fin + 14}px)`, filter: 'blur(0)', offset: 0.92 },
         { transform: `translateY(${fin}px)`, filter: 'blur(0)' }],
        { duration: dur, easing: 'cubic-bezier(.25,.1,.25,1)', fill: 'forwards' });
      a.onfinish = () => sonidos.stop();
      anims.push(a);
    });

    const tiempoGiro = sinAnim ? 0 : 1100 + (reels.length - 1) * 550 + 100;
    requestAnimationFrame(() => ov.classList.add('show'));
    if (!sinAnim) maquina.classList.add('pulling');

    timers.push(setTimeout(() => {
      maquina.classList.add('done', tipo);
      ov.querySelector('.slot-msg').textContent = azar(MENSAJES[tipo]);
      contar(ov.querySelector('.slot-amt'), resultado, sinAnim ? 0 : 900);
      if (tipo === 'jackpot' || tipo === 'gana') {
        if (!sinAnim) lluviaMonedas(ov, tipo === 'jackpot' ? 70 : 32);
      }
      sonidos[tipo === 'palo' ? 'pierde' : tipo]?.();
      ov.querySelector('.slot-ok').focus();
    }, tiempoGiro));

    const cerrar = () => {
      timers.forEach(clearTimeout);
      anims.forEach((a) => a.cancel());
      document.removeEventListener('keydown', onKey);
      ov.classList.remove('show');
      setTimeout(() => { ov.remove(); resolve(); }, sinAnim ? 0 : 250);
    };
    const onKey = (e) => { if (e.key === 'Escape' || (e.key === 'Enter' && maquina.classList.contains('done'))) cerrar(); };
    document.addEventListener('keydown', onKey);

    ov.querySelector('.slot-ok').addEventListener('click', cerrar);
    ov.addEventListener('click', (e) => { if (e.target === ov) cerrar(); });
    ov.querySelector('.slot-sound').addEventListener('click', (e) => {
      localStorage.setItem('sonido', sonidoOn() ? 'off' : 'on');
      e.currentTarget.textContent = sonidoOn() ? '🔊' : '🔇';
    });
  });
}
