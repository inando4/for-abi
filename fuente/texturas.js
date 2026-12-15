// Texturas de la sala dibujadas con canvas al iniciar (≤512 px, se repiten).
// El relieve va horneado en el mapa de color (sombra en costuras y pliegues), que se ve aunque la luz
// sea plana y no agrega shaders: un material estándar con solo `map` comparte programa con los personajes.
// Solo el terciopelo de las butacas trae además mapa de normales (se ve de cerca, con luz rasante).
import * as THREE from 'three';

const lienzo = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

function azarSemilla(s) {
  return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// ruido suave que se repite cada n celdas (para que la textura no tenga costuras)
function ruido(n, azar) {
  const g = Float32Array.from({ length: n * n }, azar), en = (a, b) => g[((b + n) % n) * n + ((a + n) % n)];
  return (u, v) => {
    const x = u * n, y = v * n, x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = en(x0, y0) + (en(x0 + 1, y0) - en(x0, y0)) * sx, b = en(x0, y0 + 1) + (en(x0 + 1, y0 + 1) - en(x0, y0 + 1)) * sx;
    return a + (b - a) * sy;
  };
}
// manchas suaves (fbm) de w×h: se calculan en una rejilla 4 veces menor y se interpolan
function manchas(w, h, octavas, n0, azar) {
  const rs = Array.from({ length: octavas }, (_, k) => ruido(n0 << k, azar)), gw = w >> 2, gh = h >> 2, g = new Float32Array(gw * gh);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { let s = 0, a = 1, t = 0; for (const r of rs) { s += r(x / gw, y / gh) * a; t += a; a *= .5; } g[y * gw + x] = s / t; }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const fy = y / 4, y0 = Math.floor(fy), ty = fy - y0, a0 = (y0 % gh) * gw, a1 = ((y0 + 1) % gh) * gw;
    for (let x = 0; x < w; x++) {
      const fx = x / 4, x0 = Math.floor(fx), tx = fx - x0, b0 = x0 % gw, b1 = (x0 + 1) % gw;
      const top = g[a0 + b0] + (g[a0 + b1] - g[a0 + b0]) * tx, bot = g[a1 + b0] + (g[a1 + b1] - g[a1 + b0]) * tx;
      out[y * w + x] = top + (bot - top) * ty;
    }
  }
  return out;
}
// alturas (0..1) → mapa de normales (convención de three: verde hacia +v)
function normales(alt, w, h, fuerza) {
  const c = lienzo(w, h), g = c.getContext('2d'), img = g.createImageData(w, h), d = img.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const du = (alt[y * w + (x + 1) % w] - alt[y * w + (x - 1 + w) % w]) * .5 * fuerza;
    const dv = (alt[((y - 1 + h) % h) * w + x] - alt[((y + 1) % h) * w + x]) * .5 * fuerza;
    const l = 127.5 / Math.sqrt(du * du + dv * dv + 1), i = (y * w + x) * 4;
    d[i] = 127.5 - du * l; d[i + 1] = 127.5 - dv * l; d[i + 2] = 127.5 + l; d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0); return c;
}
function gris(val, w, h) { // val: Float32Array 0..1 → canvas en grises
  const c = lienzo(w, h), g = c.getContext('2d'), img = g.createImageData(w, h), d = img.data;
  for (let i = 0; i < w * h; i++) { const v = Math.max(0, Math.min(255, val[i] * 255)); d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; }
  g.putImageData(img, 0, 0); return c;
}
function tex(c, color, aniso = 4) {
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso;
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace; return t;
}

// Terciopelo de butaca: canales cosidos a lo largo de v (5 por cara), fibra y manchas de "velvet aplastado".
export function terciopelo() {
  const W = 256, azar = azarSemilla(11), mancha = manchas(W, W, 3, 4, azar), CAN = 5;
  const alt = new Float32Array(W * W), col = new Float32Array(W * W);
  const cojin = new Float32Array(W), costura = new Float32Array(W); // el perfil solo depende de u
  for (let x = 0; x < W; x++) { const s = Math.sin(Math.PI * ((x / W * CAN) % 1)); cojin[x] = Math.pow(s, .45); costura[x] = .58 + .42 * Math.pow(s, .3); }
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, f = azar();
    alt[i] = cojin[x] + (f - .5) * .05;
    col[i] = costura[x] * (.9 + .2 * mancha[i]) * (.95 + .1 * f);
  }
  return { map: tex(gris(col, W, W), true), normalMap: tex(normales(alt, W, W, 10), false) };
}

// Tela acústica acolchada para los paneles: rombos capitoné (3 por ancho de panel) y trama fina.
export function telaPanel() {
  const W = 256, azar = azarSemilla(23), mancha = manchas(W, W, 3, 4, azar), N = 3;
  const col = new Float32Array(W * W);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const u = x / W, v = y / W, i = y * W + x;
    const a = (u + v) * N, b = (u - v) * N;
    const h = Math.sin(Math.PI * (a - Math.floor(a))) * Math.sin(Math.PI * (b - Math.floor(b))), r = Math.sqrt(h);
    const f = azar(), trama = ((x + y) & 1) * .5 + ((x - y) & 2) * .25;
    col[i] = (.55 + .45 * Math.sqrt(r) * (1.15 - .15 * r)) * (.92 + .16 * mancha[i]) * (.94 + .06 * trama) * (.97 + .06 * f);
  }
  return { map: tex(gris(col, W, W), true) };
}

// Alfombra de cine: retícula de rombos vino y estrellitas rosa viejo, discretas; un metro por repetición.
export function alfombra() {
  const W = 512, c = lienzo(W, W), g = c.getContext('2d', { willReadFrequently: true }), azar = azarSemilla(5), mancha = manchas(W, W, 4, 4, azar);
  g.fillStyle = '#2a1118'; g.fillRect(0, 0, W, W);
  const P = 128; // 4 rombos por metro
  const enTodas = fn => { for (const ox of [-W, 0, W]) for (const oy of [-W, 0, W]) { g.save(); g.translate(ox, oy); fn(); g.restore(); } };
  enTodas(() => {
    g.strokeStyle = 'rgba(92,30,44,.9)'; g.lineWidth = 7;
    for (let k = -8; k <= 8; k++) { g.beginPath(); g.moveTo(k * P, 0); g.lineTo(k * P + W, W); g.moveTo(k * P, W); g.lineTo(k * P + W, 0); g.stroke(); }
    g.strokeStyle = 'rgba(20,6,10,.8)'; g.lineWidth = 2.5;
    for (let k = -8; k <= 8; k++) { g.beginPath(); g.moveTo(k * P, 0); g.lineTo(k * P + W, W); g.moveTo(k * P, W); g.lineTo(k * P + W, 0); g.stroke(); }
    // estrellitas de cuatro puntas en el centro de cada rombo
    g.fillStyle = 'rgba(150,84,78,.55)';
    for (let i = 0; i < W / P; i++) for (let j = 0; j < W / P; j++) for (const [cx, cy] of [[i * P + P / 2, j * P], [i * P, j * P + P / 2]]) {
      g.beginPath(); const r = 15, q = 3.5;
      g.moveTo(cx, cy - r); g.lineTo(cx + q, cy - q); g.lineTo(cx + r, cy); g.lineTo(cx + q, cy + q); g.lineTo(cx, cy + r); g.lineTo(cx - q, cy + q); g.lineTo(cx - r, cy); g.lineTo(cx - q, cy - q); g.closePath(); g.fill();
    }
  });
  // fibra y manchas de uso
  const img = g.getImageData(0, 0, W, W), d = img.data;
  for (let j = 0; j < W * W; j++) { const i = j * 4, k = (.86 + .24 * mancha[j]) * (.82 + .36 * azar()); d[i] *= k; d[i + 1] *= k; d[i + 2] *= k; }
  g.putImageData(img, 0, 0);
  return { map: tex(c, true, 8) };
}

// Letrero verde de salida (se ve tenue, como en sala oscura).
export function letreroSalida() {
  const c = lienzo(256, 96), g = c.getContext('2d');
  g.fillStyle = '#0c8a43'; g.fillRect(0, 0, 256, 96);
  g.strokeStyle = '#e9fff1'; g.lineWidth = 4; g.strokeRect(6, 6, 244, 84);
  g.fillStyle = '#f2fff6'; g.font = 'bold 44px system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText('SALIDA', 84, 50);
  // muñequito corriendo hacia una puerta
  g.lineCap = 'round'; g.lineWidth = 7; g.strokeStyle = '#f2fff6';
  g.beginPath(); g.arc(44, 22, 7, 0, Math.PI * 2); g.fillStyle = '#f2fff6'; g.fill();
  g.beginPath(); g.moveTo(40, 34); g.lineTo(34, 56); g.lineTo(22, 74); g.moveTo(34, 56); g.lineTo(50, 64); g.lineTo(50, 80);
  g.moveTo(40, 36); g.lineTo(56, 46); g.moveTo(40, 36); g.lineTo(24, 44); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

// Coordenadas de textura tomadas del mundo (metros) para una malla ya ubicada: así la alfombra tiene la
// misma escala en el piso y en cada escalón. Se hace una vez sobre la geometría (sin shader propio).
export function uvMundo(malla, metros = 1) {
  malla.updateMatrixWorld(true);
  const g = malla.geometry, p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(malla.matrixWorld);
  for (let i = 0; i < p.count; i++) {
    a.fromBufferAttribute(p, i).applyMatrix4(malla.matrixWorld); b.fromBufferAttribute(n, i).applyMatrix3(nm);
    uv.setXY(i, a.x / metros, (Math.abs(b.y) > Math.abs(b.z) ? a.z : a.y) / metros);
  }
  uv.needsUpdate = true; return malla;
}

// Repite una textura con otra escala sin volver a subirla a la GPU.
export function repetir(t, x, y) { const c = t.clone(); c.repeat.set(x, y); return c; }
