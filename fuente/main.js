import { Cine, quieto } from './escena.js';

const cfg = window.INVITACION, $ = s => document.querySelector(s);
// En tu compu, o con ?prueba en el link, la respuesta llega marcada como prueba y no se guarda.
const prueba = /^(localhost|127\.|192\.168\.|$)/.test(location.hostname) || new URLSearchParams(location.search).has('prueba');

// ---------- Textos ----------
const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
const dias = Math.round((Date.parse(cfg.fecha) - Date.parse(hoy)) / 864e5);
const cerca = dias === 0 ? 'hoy' : dias === 1 ? 'mañana' : '';
const corto = cfg.fechaTexto.split(' de ')[0];
const mayus = t => t[0].toUpperCase() + t.slice(1);
const lineas = ['¿Quisieras ir conmigo', `al cine ${cerca || 'el ' + corto}? :3`];
const textos = {
  saludo: `¡${cfg.nombre}!`, pregunta: lineas.join(' '),
  detalle: `${cfg.pelicula} · ${cfg.cine} · ${cfg.hora}`,
  pelicula: cfg.pelicula, hora: cfg.hora, cine: cfg.cine, cuando: mayus(cfg.fechaTexto),
  vemos: cerca ? `¡Nos vemos ${cerca}! n.n` : '¡Nos vemos! n.n',
  seremos: `¡${cerca ? mayus(cerca) : 'Pronto'} seremos nosotros con popcorn, salchipapa y nachos!`,
};
document.querySelectorAll('[data-texto]').forEach(el => { el.textContent = textos[el.dataset.texto]; });
if (cfg.titulo) document.title = cfg.titulo;

// ---------- Música ----------
// bucle de 4 compases del sonido del TikTok (en muestras a 44.1 kHz); la intro suena una sola vez
const BUCLE = [142877 / 44100, 448645 / 44100]; let ctx, volumen, encendida = true;
const archivo = fetch('recursos/musica.mp3').then(r => r.ok ? r.arrayBuffer() : Promise.reject()).catch(() => null);
async function musica() {
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC || ctx) return;
  ctx = new AC(); volumen = ctx.createGain(); volumen.gain.value = 0; volumen.connect(ctx.destination); ctx.resume();
  $('#sonido').hidden = false;
  const datos = await archivo; if (!datos) return;
  const f = ctx.createBufferSource(); f.buffer = await ctx.decodeAudioData(datos);
  f.loop = true; [f.loopStart, f.loopEnd] = BUCLE; f.connect(volumen); f.start(0);
  nivel(encendida ? .55 : 0, 1.4);
}
function nivel(v, seg) { volumen.gain.cancelScheduledValues(ctx.currentTime); volumen.gain.setTargetAtTime(v, ctx.currentTime, seg); }
$('#sonido').addEventListener('click', e => { encendida = !encendida; e.currentTarget.setAttribute('aria-pressed', encendida); nivel(encendida ? .55 : 0, .15); });
document.addEventListener('visibilitychange', () => { if (ctx) document.hidden ? ctx.suspend() : ctx.resume(); });
function nota(fr, cuando, v, dura) {
  if (!ctx || !encendida) return; const i = ctx.currentTime + cuando;
  [[1, 1], [2.01, .3], [3.98, .12]].forEach(([k, a]) => {
    const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = fr * k;
    g.gain.setValueAtTime(0, i); g.gain.linearRampToValueAtTime(v * a, i + .006); g.gain.exponentialRampToValueAtTime(.0001, i + dura / k);
    o.connect(g).connect(ctx.destination); o.start(i); o.stop(i + dura);
  });
}
const NOTAS = [880, 987.77, 1108.73, 1174.66, 1318.51, 1479.98]; let nCor = 0;
const burbuja = () => nota(NOTAS[nCor++ % NOTAS.length], 0, .035, .5);
const pop = (i = 0) => nota([523.25, 659.25, 783.99][i % 3], 0, .05, .25);

// ---------- Escenas ----------
let actual = 'inicio', respondio = 0, con3d = true;
const seccion = n => $(`[data-nombre="${n}"]`), espera = ms => new Promise(r => setTimeout(r, quieto ? 0 : ms));
async function salir() {
  const a = seccion(actual); if (!a || a.hidden) return;
  a.classList.add('sale'); a.inert = true; await espera(500); a.hidden = true; a.classList.remove('sale');
}
async function ir(n) {
  await salir(); actual = n; document.body.dataset.escena = n;
  if (con3d) document.documentElement.style.setProperty('--bajo', Math.round(Cine.bajoPantalla()) + 'px');
  const b = seccion(n); b.hidden = false; b.inert = false; b.scrollTop = 0; b.querySelector('h1').focus({ preventScroll: true });
}
async function preguntar() {
  $('#si').disabled = $('#no').disabled = false;
  if (con3d) await Cine.preguntar(lineas);
  await ir('pregunta');
}

if (new URLSearchParams(location.search).has('depurar')) window.Cine = Cine; // solo para pruebas
const listo = Cine.iniciar(cfg).catch(e => { console.warn(e); con3d = false; document.body.classList.add('sin3d'); });
listo.then(() => { const b = $('#empezar'); b.disabled = false; b.textContent = 'Entrar a la sala'; document.body.classList.add('lista'); });

$('#empezar').addEventListener('click', async e => {
  e.currentTarget.disabled = true; musica().catch(() => {});
  await document.fonts.load('400 40px Letra');
  const previa = !prueba && leer();
  if (previa) { if (con3d) Cine.directo(previa); await ir(previa); return; }
  salir(); if (con3d) await Cine.entrar();
  preguntar();
});

// ---------- Respuesta ----------
// Se guarda al tocar el botón; si el aviso no sale, se reintenta en silencio (y al volver a abrir la página).
const leer = k => { try { return localStorage.getItem(k || 'respuesta'); } catch { return null; } };
const guardar = (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch {} };
async function avisar(r) {
  const frase = (r === 'si' ? 'Dijo que sí' : 'Dijo que esta vez no') + (prueba ? ' [prueba]' : '');
  const q = new URLSearchParams({ title: 'Respuesta a tu invitación', tags: r === 'si' ? 'tada,popcorn' : 'envelope', priority: '4' });
  for (let i = 0; i < 12; i++) {
    try { const res = await fetch(`https://ntfy.sh/${cfg.canal}?${q}`, { method: 'POST', body: frase, keepalive: true }); if (res.ok) return true; } catch {}
    await new Promise(x => setTimeout(x, Math.min(15000, 1000 * (i + 1))));
  }
  return false;
}
async function enviar(r) {
  if (!prueba) { guardar('respuesta', r); guardar('pendiente', r); }
  if (await avisar(r) && !prueba) guardar('pendiente', null);
}
const pendiente = !prueba && leer('pendiente');
if (pendiente) enviar(pendiente);

for (const r of ['si', 'no']) $('#' + r).addEventListener('click', async () => {
  if (respondio++) return;
  $('#si').disabled = $('#no').disabled = true; enviar(r); salir();
  if (r === 'si') {
    [587.33, 739.99, 880, 1174.66].forEach((f, i) => nota(f, .1 + i * .11, .08, 1.6));
    if (con3d) { await Cine.si(); Cine.corazones(3, burbuja); }
  } else if (con3d) await Cine.no();
  await ir(r);
  if (r === 'si' && con3d) Cine.pelicula(pop);
});
