// La comida de siempre, en vóxeles: canchita, nachos y salchipapa.
// Unidades: 1 = un píxel de skin (los personajes se escalan con S = 0.045 m).
// Cada objeto es un THREE.Group con UNA sola malla (una BufferGeometry no indexada con
// colores por vértice y un MeshStandardMaterial compartido). Origen: centro de la base
// (y = 0), frente hacia +Z. En userData quedan las medidas, los triángulos y el punto de agarre.
import * as THREE from 'three';

const TAU = Math.PI * 2;

// ---------- azar con semilla (cada carga se ve igual) ----------
function semilla(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash(...ns) {
  let h = 2166136261;
  for (const n of ns) { h = Math.imul(h ^ (n | 0), 16777619); h ^= h >>> 13; }
  h = Math.imul(h, 0x5bd1e995);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
const suave = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// colores con nombre; 'nombre:n' da la variante n (un poco más clara u oscura), para textura
function paleta(defs, varia = .08) {
  const cache = new Map();
  return clave => {
    let c = cache.get(clave);
    if (c) return c;
    const [nombre, n] = String(clave).split(':');
    c = new THREE.Color(defs[nombre]);
    if (n !== undefined) c.multiplyScalar(1 + (hash(+n, nombre.charCodeAt(0), nombre.length) - .5) * 2 * varia);
    cache.set(clave, c);
    return c;
  };
}

// ---------- constructor de geometría ----------
const CARAS = {
  px: { n: [1, 0, 0], v: [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]] },
  nx: { n: [-1, 0, 0], v: [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]] },
  py: { n: [0, 1, 0], v: [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]] },
  ny: { n: [0, -1, 0], v: [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]] },
  pz: { n: [0, 0, 1], v: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]] },
  nz: { n: [0, 0, -1], v: [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]] },
};
const plana = (cara, canto) => nombre => (nombre === 'py' || nombre === 'ny' ? cara : canto);

class Malla {
  constructor(n) {
    this.pos = []; this.nor = []; this.col = [];
    this.az = semilla(n);
    this.pila = [new THREE.Matrix4()];
    this.normales = [new THREE.Matrix3()];
    this.sombra = null; // (punto, normal) => factor de luz horneada
    this.apoyos = [];   // cajas sobre las que se posan las salsas
  }
  azar(a = 0, b = 1) { return a + this.az() * (b - a); }
  elige(lista) { return lista[Math.floor(this.az() * lista.length)]; }
  tono(c, v = .06) { return new THREE.Color(c).multiplyScalar(1 + (this.az() - .5) * 2 * v); }
  matriz([x, y, z], [rx = 0, ry = 0, rz = 0]) {
    return this.pila.at(-1).clone().multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')).setPosition(x, y, z));
  }
  // dibuja fn en un sistema local trasladado y girado (orden YXZ: rumbo, cabeceo, alabeo)
  en(p, r, fn) {
    const m = this.matriz(p, r);
    this.pila.push(m); this.normales.push(new THREE.Matrix3().getNormalMatrix(m));
    fn();
    this.pila.pop(); this.normales.pop();
  }
  quad(vs, n, c) {
    const m = this.pila.at(-1), nw = n.clone().applyMatrix3(this.normales.at(-1)).normalize();
    const w = vs.map(v => v.clone().applyMatrix4(m));
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const v = w[i], cc = Array.isArray(c) ? c[i] : c, k = this.sombra ? this.sombra(v, nw) : 1;
      this.pos.push(v.x, v.y, v.z); this.nor.push(nw.x, nw.y, nw.z); this.col.push(cc.r * k, cc.g * k, cc.b * k);
    }
  }
  // caja centrada en (x,y,z) de w×h×d; color: THREE.Color o (cara) => THREE.Color; omitir: 'px ny ...'
  caja(x, y, z, w, h, d, color, omitir = '', apoyo = false) {
    for (const nombre in CARAS) {
      if (omitir.includes(nombre)) continue;
      const { n, v } = CARAS[nombre];
      const vs = v.map(([a, b, c]) => new THREE.Vector3(x + a * w / 2, y + b * h / 2, z + c * d / 2));
      this.quad(vs, new THREE.Vector3(...n), typeof color === 'function' ? color(nombre) : color);
    }
    if (apoyo) {
      const M = this.pila.at(-1).clone().multiply(new THREE.Matrix4().makeTranslation(x, y, z));
      this.apoyos.push({ inv: M.clone().invert(), caja: new THREE.Box3(new THREE.Vector3(-w / 2, -h / 2, -d / 2), new THREE.Vector3(w / 2, h / 2, d / 2)) });
    }
  }
  // altura de lo más alto entre los apoyos bajo (x, z)
  altura(x, z) {
    const r = new THREE.Ray(), p = new THREE.Vector3(); let y = 0;
    for (const a of this.apoyos) {
      r.origin.set(x, 50, z).applyMatrix4(a.inv); r.direction.set(0, -1, 0).transformDirection(a.inv);
      if (r.intersectBox(a.caja, p)) { const ym = 50 - r.origin.distanceTo(p); if (ym > y) y = ym; }
    }
    return y;
  }
  // hilo de salsa que se apoya sobre la comida, pasando por los puntos [x, z]
  chorro(pts, ancho, grueso, color) {
    let ys = pts.map(([x, z]) => this.altura(x, z));
    const ventana = (arr, r, f) => arr.map((_, i) => f(arr.slice(Math.max(0, i - r), i + r + 1)));
    ys = ventana(ys, 3, w => Math.max(...w));
    ys = ventana(ys, 4, w => w.reduce((a, b) => a + b, 0) / w.length);
    const P = pts.map(([x, z], i) => new THREE.Vector3(x, ys[i] + grueso * .25, z));
    for (let i = 0; i < P.length - 1; i++) {
      const a = P[i], b = P[i + 1], d = b.clone().sub(a), L = d.length(), mid = a.clone().add(b).multiplyScalar(.5);
      this.en([mid.x, mid.y, mid.z], [-Math.atan2(d.y, Math.hypot(d.x, d.z)), Math.atan2(d.x, d.z), 0],
        () => this.caja(0, 0, 0, ancho, grueso, L + ancho * .4, this.tono(color, .04), 'ny'));
    }
  }
}

// Rejilla de vóxeles alineados: solo dibuja las caras que dan al aire y fusiona
// (greedy) las caras vecinas con la misma clave de color.
class Rejilla {
  constructor(t = .5) { this.t = t; this.c = new Map(); this.min = [1e9, 1e9, 1e9]; this.max = [-1e9, -1e9, -1e9]; }
  k(i, j, l) { return ((i + 512) * 1024 + (j + 512)) * 1024 + (l + 512); }
  poner(i, j, l, v) {
    this.c.set(this.k(i, j, l), v);
    const mi = this.min, ma = this.max;
    if (i < mi[0]) mi[0] = i; if (i > ma[0]) ma[0] = i;
    if (j < mi[1]) mi[1] = j; if (j > ma[1]) ma[1] = j;
    if (l < mi[2]) mi[2] = l; if (l > ma[2]) ma[2] = l;
  }
  ver(i, j, l) { return this.c.get(this.k(i, j, l)); }
  // cara(valor, eje, signo, [i,j,l]) => clave de color o null; color(clave) => THREE.Color
  volcar(m, cara, color) {
    const { min: mi, max: ma, t } = this, D = [0, 1, 2].map(a => ma[a] - mi[a] + 1);
    const at = (x, y, z) => (x * D[1] + y) * D[2] + z;
    // copia densa (índices de valor) para no consultar el Map en cada vecino
    const vals = [], idx = new Map(), dens = new Int32Array(D[0] * D[1] * D[2]);
    for (const [k, v] of this.c) {
      let n = idx.get(v);
      if (n === undefined) { vals.push(v); n = vals.length; idx.set(v, n); }
      dens[at(Math.floor(k / 1048576) - 512 - mi[0], (Math.floor(k / 1024) % 1024) - 512 - mi[1], (k % 1024) - 512 - mi[2])] = n;
    }
    const p = [0, 0, 0];
    for (let a = 0; a < 3; a++) for (const s of [1, -1]) {
      const u = (a + 1) % 3, v = (a + 2) % 3, du = D[u], dv = D[v], mask = new Array(du * dv);
      for (let c = 0; c < D[a]; c++) {
        let hay = false;
        for (let x = 0; x < du; x++) for (let y = 0; y < dv; y++) {
          p[a] = c; p[u] = x; p[v] = y;
          const n = dens[at(p[0], p[1], p[2])];
          let clave = null;
          if (n) {
            const c2 = c + s;
            let vecino = 0;
            if (c2 >= 0 && c2 < D[a]) { p[a] = c2; vecino = dens[at(p[0], p[1], p[2])]; p[a] = c; }
            if (!vecino) clave = cara(vals[n - 1], a, s, [p[0] + mi[0], p[1] + mi[1], p[2] + mi[2]]);
          }
          mask[x * dv + y] = clave; if (clave) hay = true;
        }
        if (!hay) continue;
        for (let x = 0; x < du; x++) for (let y = 0; y < dv;) {
          const clave = mask[x * dv + y];
          if (!clave) { y++; continue; }
          let h = 1; while (y + h < dv && mask[x * dv + y + h] === clave) h++;
          let w = 1;
          ancho: while (x + w < du) { for (let k = 0; k < h; k++) if (mask[(x + w) * dv + y + k] !== clave) break ancho; w++; }
          for (let i = 0; i < w; i++) for (let k = 0; k < h; k++) mask[(x + i) * dv + y + k] = null;
          const plano = (c + mi[a] + (s > 0 ? 1 : 0)) * t;
          const esq = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([eu, ev]) => {
            const r = new THREE.Vector3(); r.setComponent(a, plano); r.setComponent(u, (mi[u] + eu) * t); r.setComponent(v, (mi[v] + ev) * t); return r;
          });
          if (s < 0) esq.reverse();
          const n = new THREE.Vector3(); n.setComponent(a, s);
          m.quad(esq, n, color(clave));
          y += h;
        }
      }
    }
  }
}

function empaquetar(m, nombre, mat, agarre) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(m.nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(m.col, 3));
  g.computeBoundingBox(); g.computeBoundingSphere();
  const malla = new THREE.Mesh(g, mat); malla.name = nombre;
  const grupo = new THREE.Group(); grupo.name = nombre; grupo.add(malla);
  const tam = g.boundingBox.getSize(new THREE.Vector3());
  grupo.userData = { medidas: { ancho: tam.x, alto: tam.y, fondo: tam.z }, triangulos: m.pos.length / 9, agarre };
  return grupo;
}

// envase de 8×2×6 px con pie metido y esquinas redondeadas (celdas de medio píxel)
function bandeja(g) {
  for (let j = 0; j < 4; j++) for (let i = -8; i < 8; i++) for (let l = -6; l < 6; l++) {
    const ei = i === -8 || i === 7, el = l === -6 || l === 5;
    if (ei && el) continue;
    if (j === 0) { if (!ei && !el && !((i === -7 || i === 6) && (l === -5 || l === 4))) g.poner(i, j, l, 'piso'); continue; }
    if (ei || el) g.poner(i, j, l, 'pared');
  }
}
// ¿la cara de una celda de pared mira hacia afuera del envase?
const haciaFuera = (eje, s, i, l) => (eje === 0 && s * (i + .5) > 0) || (eje === 2 && s * (l + .5) > 0);

// ======================= CANCHITA =======================
function palomitas(mat) {
  const m = new Malla(7);
  const col = paleta({
    rojo: '#d8222c', blanco: '#fbf6ee', borde: '#fffdf8', fondo: '#d8bc84', base: '#8e1a1f',
    blancoP: '#ffffff', crema: '#fff3d6', manteca: '#ffe597', dorada: '#f9cf5f',
  });

  // --- balde (celdas de 1/4 px): cuatro tramos de 1,25 px que se abren de 6 a 7,5 px y un borde de 8 px (arriba en y = 6) ---
  const g = new Rejilla(.25);
  const tramos = [[0, 4, 12], [5, 9, 13], [10, 14, 14], [15, 19, 15], [20, 23, 16]]; // [j0, j1, media anchura en celdas]
  tramos.forEach(([j0, j1, W], tramo) => {
    for (let j = j0; j <= j1; j++) for (let i = -W; i < W; i++) for (let l = -W; l < W; l++) {
      const ci = Math.min(i + W, W - 1 - i), cl = Math.min(l + W, W - 1 - l);
      if (ci + cl < 2) continue; // esquinas achaflanadas
      if (tramo === 4 && Math.abs(i + .5) < 14 && Math.abs(l + .5) < 14) continue; // boca
      g.poner(i, j, l, tramo);
    }
  });
  // rayas verticales que se abren con el balde: 5 por lado, medidas sobre el perímetro
  const N = 5;
  const raya = (x, z) => {
    const ax = Math.abs(x), az = Math.abs(z);
    const [lado, u] = ax >= az ? [x > 0 ? 0 : 2, (x > 0 ? -z : z) / ax] : [z > 0 ? 1 : 3, (z > 0 ? x : -x) / az];
    return Math.floor((lado + (u + 1) / 2) * N);
  };
  m.sombra = (v, n) => (.6 + .4 * suave(-.5, 4.5, v.y)) * (n.y < -.5 ? .6 : 1);
  g.volcar(m, (tramo, eje, s, [i, j, l]) => {
    if (tramo === 4) return 'borde';
    if (eje === 1 && s < 0) return 'base';
    const r = raya((i + .5) * .25, (l + .5) * .25);
    return (r % 2 ? 'blanco:' : 'rojo:') + ((hash(r, tramo) * 3) | 0);
  }, col);

  // --- cúpula de canchita (celdas de 1/2 px): granos redondeados con 2-3 bultos cada uno ---
  const R = 4.4, base = 5.6, nc = (x, z) => Math.pow(x ** 4 + z ** 4, .25);
  const cima = (x, z) => { const r = nc(x, z) / R; return base + .5 + 2.4 * Math.pow(Math.max(0, 1 - r * r), .75); };
  const tonos = ['blancoP', 'blancoP', 'blancoP', 'crema', 'crema', 'crema', 'manteca', 'manteca', 'dorada'];
  const p = new Rejilla(.5), mejor = new Map();
  const libre = (i, j, l) => j * .5 >= 6 || (Math.abs((i + .5) * .5) < 3.5 && Math.abs((l + .5) * .5) < 3.5); // no pisar el borde
  const grano = (x, y, z, r, t) => {
    const lob = [[x, y, z, r]];
    for (let k = 0, n = m.az() < .5 ? 3 : 2; k < n; k++) {
      const a = m.azar(0, TAU), e = m.azar(-.3, 1);
      lob.push([x + Math.cos(a) * Math.cos(e) * r * .85, y + Math.sin(e) * r * .85, z + Math.sin(a) * Math.cos(e) * r * .85, r * m.azar(.55, .75)]);
    }
    for (const [a, b, c, rr] of lob) {
      for (let i = Math.floor((a - rr) / .5); i <= Math.floor((a + rr) / .5); i++)
        for (let j = Math.max(10, Math.floor((b - rr) / .5)); j <= Math.floor((b + rr) / .5); j++)
          for (let l = Math.floor((c - rr) / .5); l <= Math.floor((c + rr) / .5); l++) {
            if (!libre(i, j, l)) continue;
            const d = Math.hypot((i + .5) * .5 - a, (j + .5) * .5 - b, (l + .5) * .5 - c) / rr, k = p.k(i, j, l), ant = mejor.get(k);
            if (d < 1 && (!ant || d < ant)) { mejor.set(k, d); p.poner(i, j, l, t); }
          }
    }
  };
  let n = 0;
  for (let a = 0; a < 8; a++) for (let b = 0; b < 8; b++) {
    const px = -4.025 + a * 1.15 + m.azar(-.3, .3), pz = -4.025 + b * 1.15 + m.azar(-.3, .3);
    if (nc(px, pz) > 4.5) continue;
    grano(px, cima(px, pz) - .35 + m.azar(-.2, .2), pz, m.azar(.6, .8), m.elige(tonos) + ':' + (n++ % 3));
  }
  // relleno a la sombra por debajo, para que entre grano y grano se vea profundidad
  for (let i = -8; i < 8; i++) for (let l = -8; l < 8; l++) {
    const x = (i + .5) * .5, z = (l + .5) * .5;
    if (nc(x, z) > 3.4) continue;
    for (let j = 10; (j + .5) * .5 < cima(x, z) - .7; j++) if (libre(i, j, l) && p.ver(i, j, l) === undefined) p.poner(i, j, l, 'fondo');
  }
  m.sombra = (v, n) => (.6 + .4 * suave(cima(v.x, v.z) - 1.6, cima(v.x, v.z) - .1, v.y)) * (n.y < -.5 ? .55 : 1);
  p.volcar(m, (t, eje, s) => (eje === 1 && s < 0 ? 'fondo' : t), col);
  m.sombra = null;

  // granos sueltos de cubitos, girados: encima de la cúpula, colgando del borde y un par cayendo
  const suelto = (x, y, z, r, u = .55) => m.en([x, y, z], r, () => {
    const t = col(m.elige(tonos));
    m.caja(0, 0, 0, u, u, u, m.tono(t, .04));
    const dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0]].sort(() => m.az() - .5);
    for (let k = 0; k < 3; k++) {
      const [a, b, c] = dirs[k], q = u * m.azar(.75, .95);
      m.caja(a * u * .75, b * u * .75, c * u * .75, q, q, q, m.tono(m.az() < .7 ? t : col(m.elige(tonos)), .05));
    }
  });
  const giro = () => [m.azar(-1.5, 1.5), m.azar(0, TAU), m.azar(-1.5, 1.5)];
  for (let x = -3; x <= 3.1; x += 2) for (let z = -3; z <= 3.1; z += 2) {
    const px = x + m.azar(-.5, .5), pz = z + m.azar(-.5, .5);
    suelto(px, cima(px, pz) + .2, pz, giro());
  }
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * TAU + m.azar(-.2, .2), r = 4.15;
    const x = Math.sin(a) * r, z = Math.cos(a) * r, f = r / nc(x, z) * 1.04;
    suelto(x * f, 6.35 + m.azar(0, .25), z * f, giro());
  }
  suelto(4.6, 4.9, 3.0, [.5, .3, .7]);
  suelto(3.4, 3.1, 4.7, [-.4, 1.2, .3]);
  return empaquetar(m, 'palomitas', mat, new THREE.Vector3(3.5, 3.0, 0));
}

// ======================= NACHOS =======================
function nachos(mat) {
  const m = new Malla(19), g = new Rejilla(.5);
  const col = paleta({
    carton: '#c42d27', cartonIn: '#7e1f1c', franja: '#f6c835', filo: '#fbf3e4', piso: '#8a2622',
    vaso: '#f4efe6', vasoBorde: '#fffdf8', queso: '#ff8400', quesoC: '#ff9d1c',
    tortilla: '#fde7a2', tortilla2: '#f9de8e', tostada: '#e2aa48', jala: '#2f9a33', jalaC: '#b7e06a',
  });
  // vasito de queso cheddar en el fondo derecho (centro x = 2.2, z = -1; 3 px de diámetro, 3 px de alto)
  const cx = 2.2, cz = -1, rv = 1.3;
  const enVaso = (i, l) => Math.hypot((i + .5) * .5 - cx, (l + .5) * .5 - cz) <= rv;
  bandeja(g);
  for (let i = 0; i < 8; i++) for (let l = -6; l < 3; l++) {
    if (!enVaso(i, l)) continue;
    const borde = !enVaso(i + 1, l) || !enVaso(i - 1, l) || !enVaso(i, l + 1) || !enVaso(i, l - 1);
    for (let j = 1; j <= 5; j++) if (borde || j < 5) g.poner(i, j, l, borde ? 'vaso' : 'queso');
  }
  // el queso rebalsa un poquito por el frente
  g.poner(4, 5, 0, 'queso'); g.poner(4, 5, 1, 'queso');
  m.sombra = (v, n) => (.68 + .32 * suave(0, 2.5, v.y)) * (n.y < -.5 ? .6 : 1);
  g.volcar(m, (v, eje, s, [i, j, l]) => {
    if (v === 'queso') return eje === 1 && s > 0 ? 'quesoC' : 'queso:' + ((hash(i, j, l) * 3) | 0);
    if (v === 'vaso') return eje === 1 && s > 0 ? 'vasoBorde' : 'vaso:' + ((hash(i, l) * 2) | 0);
    if (v === 'piso') return eje === 1 && s > 0 ? 'piso' : 'carton:0';
    if (eje === 1) return s > 0 ? 'filo' : 'carton:0';
    if (!haciaFuera(eje, s, i, l)) return 'cartonIn';
    return j === 2 ? 'franja' : 'carton:' + ((hash(i, l, j) * 3) | 0);
  }, col);
  m.sombra = null;

  // totopo: triángulo escalonado de 6 filas (punta hacia +z local), cara dorada clara y canto tostado
  const totopo = (x, y, z, r, base, extra) => m.en([x, y, z], r, () => {
    const alto = base * .86, n = 6, f = alto / n;
    const cara = m.tono(col(m.elige(['tortilla', 'tortilla2'])), .05), canto = m.tono(col('tostada'), .06);
    for (let k = 0; k < n; k++) {
      const w = base * (1 - k / n), z = -alto / 2 + (k + .5) * f, e = .3, c = m.tono(cara, .03);
      if (w < 1) { m.caja(0, 0, z, w, .28, f, plana(m.tono(canto, .04).lerp(cara, .35), canto), '', true); continue; }
      // orilla tostada a cada lado del escalón, como el contorno de un ítem de Minecraft
      m.caja(0, 0, z, w - 2 * e, .28, f, plana(k === 0 ? c.clone().lerp(canto, .45) : c, canto), '', true);
      for (const sx of [-1, 1]) m.caja(sx * (w - e) / 2, 0, z, e, .28, f, plana(m.tono(canto, .04).lerp(cara, .25), canto));
    }
    if (extra) extra(base, alto);
  });
  const jalapeno = (x, z) => {
    const h = .12, y = .14 + h / 2, v = m.tono(col('jala'), .05);
    m.caja(x, y, z, .56, h, .96, v); m.caja(x - .38, y, z, .2, h, .56, v); m.caja(x + .38, y, z, .2, h, .56, v);
    m.caja(x, y + .02, z, .4, h, .4, col('jalaC'));
  };
  // manchón de queso encima de la cara del totopo
  const queso = (b, a) => {
    const x = m.azar(-.35, .35), z = m.azar(-a * .2, a * .05), q = m.tono(col('quesoC'), .05);
    m.caja(x, .19, z, m.azar(.9, 1.2), .12, m.azar(.6, .8), q);
    m.caja(x + m.azar(-.35, .35), .2, z + m.azar(-.45, -.3), m.azar(.5, .7), .12, .5, q);
  };
  // esquinas del totopo en el mundo
  const esquinas = (x, y, z, r, base) => {
    const M = m.matriz([x, y, z], r), alto = base * .86;
    return [[-base / 2, 0, -alto / 2], [base / 2, 0, -alto / 2], [0, 0, alto / 2], [0, 0, 0]].map(q => new THREE.Vector3(...q).applyMatrix4(M));
  };
  // lo apoya a la altura "piso" y lo corre hacia adentro hasta que no atraviese la bandeja ni el vaso
  const poner = (x, z, r, piso, base, extra) => {
    for (let k = 0; k < 30; k++) {
      const y = piso - Math.min(...esquinas(x, 0, z, r, base).map(w => w.y)), es = esquinas(x, y, z, r, base);
      const fuera = es.find(w => (Math.abs(w.x) > 3.4 || Math.abs(w.z) > 2.4) && w.y < 2.3);
      const vaso = es.find(w => Math.hypot(w.x - cx, w.z - cz) < rv + .25 && w.y < 2.9);
      if (!fuera && !vaso) { totopo(x, y, z, r, base, extra); return; }
      const w = fuera || vaso, dx = fuera ? -Math.sign(w.x) * (Math.abs(w.x) > 3.4) : w.x - cx, dz = fuera ? -Math.sign(w.z) * (Math.abs(w.z) > 2.4) : w.z - cz;
      const d = Math.hypot(dx, dz) || 1; x += dx / d * .12; z += dz / d * .12;
    }
  };
  let jal = 0;
  const adorno = (conQueso, conJala) => (b, a) => {
    if (conQueso) queso(b, a);
    if (conJala) { jal++; jalapeno(m.azar(-.35, .35) + (conQueso ? .3 : 0), a * m.azar(.02, .15)); }
  };
  const P = Math.PI;
  // fondo casi plano (se ve entre los huecos)
  poner(-1.6, .9, [.1, .7, .05], .55, 3.3);
  poner(-.6, -1.2, [-.08, 2.4, .1], .55, 3.3);
  poner(-2.4, -1.0, [.05, -1.1, -.08], .55, 3.2);
  // abanico: parados, recostados hacia atrás con la cara al frente (se leen de lejos)
  poner(-1.7, -1.3, [-1.15, P + .2, .12], .8, 3.8, adorno(false, true));
  poner(-.2, -.5, [-1.0, P - .35, .18], .75, 3.6, adorno(true, true));
  poner(-1.9, .8, [-.75, P + .35, -.12], .9, 3.5, adorno(true, false));
  // uno asomando por la izquierda
  poner(-2.9, 1.3, [-.55, -P / 2 - .5, .15], 1.6, 3.1, adorno(true, false));
  // delante del vasito, recostados contra él
  poner(2.5, 1.5, [-.6, P - .25, .1], .6, 3.0, adorno(false, true));
  poner(1.1, 1.3, [-.45, P + .5, -.1], .7, 3.1);
  // uno remojado en el queso: la punta dentro del vasito, la cara al frente
  totopo(2.2, 4.0, -1.5, [1.2, .2, 0], 3.5, (b, a) => m.caja(0, -.02, a * .3, b * .45, .34, a * .38, col('queso:1')));
  return empaquetar(m, 'nachos', mat, new THREE.Vector3(-4, 1, 0));
}

// ======================= SALCHIPAPA =======================
function salchipapa(mat) {
  const m = new Malla(31), g = new Rejilla(.5);
  const col = paleta({
    tecno: '#fbfaf6', tecnoIn: '#e2ded4', piso: '#cfc9bb',
    papa: '#fde08f', papa2: '#ffe9a8', papa3: '#f6cf6a', tostada: '#d0913a',
    piel: '#73402a', piel2: '#7e472d', carne: '#ffb8c8', carne2: '#ffaabb',
    ketchup: '#f0281a', mayo: '#fffaf0', mostaza: '#ffd60a', tenedor: '#fbfbf8',
  }, .035);
  bandeja(g);
  m.sombra = (v, n) => (.74 + .26 * suave(0, 2, v.y)) * (n.y < -.5 ? .6 : 1);
  g.volcar(m, (v, eje, s, [i, j, l]) => {
    if (v === 'piso') return eje === 1 && s > 0 ? 'piso' : 'tecno:' + ((hash(i, l) * 4) | 0);
    if (eje === 1) return 'tecno:' + ((hash(i, l, j) * 4) | 0);
    return (haciaFuera(eje, s, i, l) ? 'tecno:' : 'tecnoIn:') + ((hash(i, j, l) * 4) | 0);
  }, col);
  m.sombra = null;

  // papa frita: palito de ~0.55×0.55×4.5 con los extremos cortados más oscuros; a veces punta tostada
  const papa = (x, y, z, r) => m.en([x, y, z], r, () => {
    const L = m.azar(3.8, 5), a = m.azar(.52, .62), c = m.tono(col(m.elige(['papa', 'papa', 'papa2', 'papa3'])), .05);
    const extremo = n => (n === 'pz' || n === 'nz' ? c.clone().multiplyScalar(.85) : c);
    if (m.az() < .4) {
      m.caja(0, 0, -.3, a, a, L - .6, extremo, '', true);
      m.caja(0, 0, L / 2 - .3, a * .97, a * .97, .6, m.tono(col('tostada'), .06), '', true);
    } else m.caja(0, 0, 0, a, a, L, extremo, '', true);
  });
  // ¿la papa atraviesa la bandeja? (sus puntas, por debajo del borde, deben quedar adentro)
  const choca = (x, y, z, r, L = 5) => {
    const M = m.matriz([x, y, z], r);
    for (const pz of [-L / 2, 0, L / 2]) {
      const w = new THREE.Vector3(0, 0, pz).applyMatrix4(M);
      if (w.y < .9) return true;
      if ((Math.abs(w.x) > 3.4 || Math.abs(w.z) > 2.4) && w.y < 2.5) return true;
    }
    return false;
  };
  // rodaja de salchicha: moneda en cruz (piel rojiza) con el corte rosado que asoma arriba y abajo
  const rodaja = (x, y, z, r) => m.en([x, y, z], r, () => {
    const h = .45, piel = m.tono(col(m.az() < .5 ? 'piel' : 'piel2'), .06);
    m.caja(0, 0, 0, 1.3, h, 2.0, piel, '', true); m.caja(-.825, 0, 0, .35, h, 1.3, piel); m.caja(.825, 0, 0, .35, h, 1.3, piel);
    const carne = m.tono(col(m.az() < .5 ? 'carne' : 'carne2'), .04);
    m.caja(0, 0, 0, .9, h + .1, 1.5, carne); m.caja(-.6, 0, 0, .3, h + .1, .9, carne); m.caja(.6, 0, 0, .3, h + .1, .9, carne);
  });

  const capas = [
    { n: 18, y: [1.1, 1.4], inc: .18, area: 1 },
    { n: 18, y: [1.7, 2.2], inc: .3, area: .9 },
    { n: 13, y: [2.4, 2.9], inc: .35, area: .72 },
  ];
  for (const c of capas) for (let k = 0, intentos = 0; k < c.n && intentos < 600; intentos++) {
    const x = m.azar(-2.9, 2.9) * c.area, z = m.azar(-1.9, 1.9) * c.area, y = m.azar(...c.y);
    const r = [m.azar(-c.inc, c.inc), Math.PI / 2 + m.azar(-.6, .6) + (m.az() < .5 ? Math.PI : 0), m.azar(-c.inc, c.inc)]; // más de costado que de punta al frente
    if (choca(x, y, z, r)) continue;
    papa(x, y, z, r); k++;
  }
  // papas que asoman por encima del borde
  for (const [x, z, ry] of [[-2.6, -1.0, -Math.PI / 2 - .3], [2.5, 1.0, Math.PI / 2 - .2], [-1.0, 1.8, .25], [1.4, -1.7, Math.PI - .3], [-2.2, 1.5, -.7], [.8, 1.9, -.2]]) {
    papa(x, 2.6, z, [-.28, ry, m.azar(-.2, .2)]);
  }
  // rodajas encima, casi planas, repartidas
  for (const [x, z] of [[-2.3, -.9], [-.6, .9], [1.0, -.7], [2.3, .8], [-1.6, 1.5], [-.3, -1.4], [1.2, 1.5]]) {
    const xx = x + m.azar(-.25, .25), zz = z + m.azar(-.25, .25);
    rodaja(xx, Math.max(2.2, m.altura(xx, zz)) - .1, zz, [m.azar(-.2, .2), m.azar(0, TAU), m.azar(-.2, .2)]);
  }

  // salsas en zigzag: ketchup y mayonesa cruzadas, y una ola fina de mostaza
  const zigzag = (x0, x1, za, zb, pasadas, fase = 0) => {
    const pts = [], L = Math.hypot(x1 - x0, (zb - za) * pasadas), n = Math.ceil(L / .4);
    for (let i = 0; i <= n; i++) {
      const t = i / n, w = (t * pasadas + fase) % 2, f = w < 1 ? w : 2 - w;
      pts.push([x0 + (x1 - x0) * t, za + (zb - za) * f]);
    }
    return pts;
  };
  m.chorro(zigzag(-2.9, 2.8, -1.7, 1.6, 5), .3, .2, col('ketchup'));
  m.chorro(zigzag(-2.7, 3.0, 1.6, -1.6, 5), .3, .2, col('mayo'));
  const must = [];
  for (let x = -2.8; x <= 2.8; x += .4) must.push([x, .55 * Math.sin(x * 2.4 + 1) + .1]);
  m.chorro(must, .26, .18, col('mostaza'));

  // tenedorcito de plástico clavado (puntas en el origen local, mango hacia +y)
  const tc = col('tenedor');
  m.en([1.9, 2.8, -.8], [-.38, .5, -.32], () => {
    for (const x of [-.34, 0, .34]) m.caja(x, .5, 0, .18, 1, .14, tc);
    m.caja(0, 1.2, 0, .9, .4, .14, tc);
    m.caja(0, 1.6, 0, .45, .4, .14, tc);
    m.caja(0, 2.8, 0, .38, 2, .14, tc);
  });
  return empaquetar(m, 'salchipapa', mat, new THREE.Vector3(-4, 1, 0));
}

export function crearComida() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .75 });
  return { palomitas: palomitas(mat), nachos: nachos(mat), salchipapa: salchipapa(mat) };
}
