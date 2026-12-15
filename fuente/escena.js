// La sala de cine: última fila, dos personajes de Minecraft y Duna en la pantalla.
import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries as unir } from 'three/addons/utils/BufferGeometryUtils.js';
import { crearComida } from './comida.js';
const mergeGeometries = gs => unir(gs.map(g => (g.index ? g.toNonIndexed() : g)));
import { crearPost } from './post.js';
import { terciopelo as texTerciopelo, telaPanel, alfombra as texAlfombra, uvMundo, repetir } from './texturas.js';
import { salidas, portavasos, sombrasDeContacto } from './detalles.js';
let post, sombras;

export const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;
const TAU = Math.PI * 2;
const azar = (a, b) => a + Math.random() * (b - a);
const tope = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const mezcla = (a, b, t) => a + (b - a) * t;
const salida = t => 1 - Math.pow(1 - t, 3);
const vaiven = t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

// ---------- Medidas de la sala (metros) ----------
const PANT = { w: 12, h: 12 / 2.39, y: 4.35 };
const FILAS = 11, PASO = 1.15, ALTO = 0.36, Z0 = 6.2, FONDO = 21.6;
const filaZ = i => Z0 + i * PASO, filaY = i => i * ALTO;
const ULT = FILAS - 1, YU = filaY(ULT), ZU = filaZ(ULT);
const ASIENTO = 0.74, S = 0.045; // ancho de butaca y tamaño de un píxel de Minecraft
// Pose final del "sí" (ángulos en radianes, desplazamientos en píxeles de skin). Calculada con cajas
// orientadas para que la cabeza de ella toque la de él y su hombro sin atravesarlos.
const POSE = {
  el: { fx: 0, ty: .09, lean: .01, dy: 0, dx: 0, pitch: .3, yaw: .23, roll: .07, ax: -.85, az: .24 },
  ella: { fx: .02, ty: .03, lean: .16, dy: 2.79, dx: .06, pitch: .1, yaw: -.09, roll: .35, ax: -1.35, az: -.05 },
};

// ---------- Animaciones sencillas ----------
let reloj = 0;
const tweens = new Set();
function anim(obj, props, dur, { delay = 0, ease = vaiven } = {}) {
  for (const t of [...tweens]) if (t.obj === obj && Object.keys(props).some(k => k in t.props)) { tweens.delete(t); t.res(); }
  return new Promise(res => {
    if (quieto || dur <= 0) { Object.assign(obj, props); res(); return; }
    tweens.add({ obj, props, from: null, t0: reloj + delay, dur, ease, res });
  });
}
function avanzar() {
  for (const t of [...tweens]) {
    if (reloj < t.t0) continue;
    if (!t.from) { t.from = {}; for (const k in t.props) t.from[k] = t.obj[k]; }
    const k = tope((reloj - t.t0) / t.dur), e = t.ease(k);
    for (const p in t.props) t.obj[p] = mezcla(t.from[p], t.props[p], e);
    if (k >= 1) { tweens.delete(t); t.res(); }
  }
}
const espera = s => new Promise(r => setTimeout(r, quieto ? 0 : s * 1000));

// ---------- Texturas dibujadas aquí ----------
function textura(w, h, dibujo) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; dibujo(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const halo = textura(128, 128, (g) => {
  const d = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  d.addColorStop(0, 'rgba(255,255,255,1)'); d.addColorStop(.2, 'rgba(255,255,255,.55)'); d.addColorStop(.5, 'rgba(255,255,255,.12)'); d.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = d; g.fillRect(0, 0, 128, 128);
});
const corazon = textura(9, 8, (g) => {
  const m = ['.##...##.', '#AA#.#AA#', '#A######b', '#########', '.#######.', '..#####..', '...###...', '....#....'];
  m.forEach((fila, y) => [...fila].forEach((ch, x) => {
    if (ch === '.') return; g.fillStyle = ch === 'A' ? '#ffd3dc' : ch === 'b' ? '#ff6f8f' : y > 4 ? '#c8102e' : '#ee2a48'; g.fillRect(x, y, 1, 1);
  }));
});
corazon.magFilter = corazon.minFilter = THREE.NearestFilter; corazon.generateMipmaps = false;

// ---------- Escena ----------
let renderer, escena, camara, luzPantalla, luzSalaA, luzSalaB, hemi, matPantalla, matTexto, poster;
const estado = { cara: 0, casa: 1, brillo: 0, haz: 0, telon: 0, texto: 0, zoom: 1, peli: 0 };
const camRig = { de: null, a: null, k: 1, ctrl: null };
const pjs = [];
let arena = null, corazones = [], plano = 'sala', apuntador = { x: 0, y: 0, sx: 0, sy: 0 };
const dim = { w: 1, h: 1 };

function crearRenderer() {
  try {
    renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('cine'), antialias: true, powerPreference: 'high-performance' });
  } catch { return false; }
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  RectAreaLightUniformsLib.init();
  post = crearPost(renderer);
  return true;
}

function sala() {
  escena = new THREE.Scene(); escena.background = new THREE.Color('#050307');
  escena.fog = new THREE.FogExp2('#0a0508', .018);
  camara = new THREE.PerspectiveCamera(50, 1, .05, 80);

  const tTerc = texTerciopelo(), tPanel = telaPanel();
  const alfombra = new THREE.MeshStandardMaterial({ color: '#ffffff', map: texAlfombra().map, roughness: 1 });
  const pared = new THREE.MeshStandardMaterial({ color: '#3d0e19', roughness: .92 });
  const panel = new THREE.MeshStandardMaterial({ color: '#5a1526', roughness: .95, map: repetir(tPanel.map, 1, 3) });
  const negro = new THREE.MeshStandardMaterial({ color: '#08060a', roughness: 1 });

  // piso escalonado
  const piso = new THREE.Mesh(new THREE.PlaneGeometry(18, Z0 + 1), alfombra); piso.rotation.x = -Math.PI / 2; piso.position.set(0, 0, (Z0 - PASO / 2) / 2); uvMundo(piso); escena.add(piso);
  for (let i = 0; i < FILAS; i++) {
    const z0 = filaZ(i) - PASO / 2, z1 = i === ULT ? FONDO : filaZ(i) + PASO / 2, h = Math.max(.02, filaY(i));
    const b = new THREE.Mesh(new THREE.BoxGeometry(18, h, z1 - z0), alfombra); b.position.set(0, h / 2, (z0 + z1) / 2); uvMundo(b); escena.add(b);
  }
  // luces de escalón en los pasillos
  const led = new THREE.InstancedMesh(new THREE.BoxGeometry(.16, .03, .03), new THREE.MeshBasicMaterial({ color: '#ffb465' }), FILAS * 2);
  const m4 = new THREE.Matrix4(); let n = 0;
  for (let i = 0; i < FILAS; i++) for (const x of [-7.25, 7.25]) { m4.makeTranslation(x, filaY(i) + .02, filaZ(i) - PASO / 2 + .02); led.setMatrixAt(n++, m4); }
  led.userData.brilla = true; escena.add(led);

  // paredes, techo, fondo
  for (const lado of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(FONDO, 10.5), pared); p.rotation.y = -lado * Math.PI / 2; p.position.set(9 * lado, 5.25, FONDO / 2); escena.add(p);
    for (let z = 2.2; z < FONDO - 1; z += 2.3) {
      const pn = new THREE.Mesh(new RoundedBoxGeometry(.14, 5.6, 1.9, 2, .05), panel); pn.position.set(lado * 8.93, 5.6, z); escena.add(pn);
    }
  }
  const techo = new THREE.Mesh(new THREE.PlaneGeometry(18, FONDO), new THREE.MeshStandardMaterial({ color: '#0b0910', roughness: 1 })); techo.rotation.x = Math.PI / 2; techo.position.set(0, 10.5, FONDO / 2); escena.add(techo);
  const fondo = new THREE.Mesh(new THREE.PlaneGeometry(18, 10.5), pared); fondo.rotation.y = Math.PI; fondo.position.set(0, 5.25, FONDO); escena.add(fondo);
  const frente = new THREE.Mesh(new THREE.PlaneGeometry(18, 10.5), negro); frente.position.set(0, 5.25, -.02); escena.add(frente);

  // ventanilla del proyector
  const vent = new THREE.Mesh(new THREE.PlaneGeometry(.7, .42), new THREE.MeshBasicMaterial({ color: '#fff1d6' })); vent.rotation.y = Math.PI; vent.position.set(0, 7.4, FONDO - .02); vent.userData.brilla = true; escena.add(vent);
  const brilloVent = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, color: '#ffd9a0', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
  brilloVent.scale.setScalar(2.6); brilloVent.position.set(0, 7.4, FONDO - .1); escena.add(brilloVent);

  // pantalla con el afiche
  matPantalla = new THREE.MeshBasicMaterial({ map: poster, color: 0x000000, toneMapped: false });
  const pantalla = new THREE.Mesh(new THREE.PlaneGeometry(PANT.w, PANT.h), matPantalla); pantalla.position.set(0, PANT.y, .04); pantalla.userData.brilla = true; escena.add(pantalla);
  const marco = new THREE.Mesh(new THREE.PlaneGeometry(PANT.w + .6, PANT.h + .5), new THREE.MeshBasicMaterial({ color: '#000' })); marco.position.set(0, PANT.y, .02); escena.add(marco);
  matTexto = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, toneMapped: false, depthWrite: false });
  const texto = new THREE.Mesh(new THREE.PlaneGeometry(PANT.w, PANT.h), matTexto); texto.position.set(0, PANT.y, .07); texto.userData.brilla = true; escena.add(texto);

  // telón
  const tela = new THREE.MeshStandardMaterial({ color: '#8a1020', roughness: .62, side: THREE.DoubleSide });
  const telaCenefa = new THREE.MeshStandardMaterial({ color: '#8a1020', roughness: .75, map: repetir(tTerc.map, 16, 1) });
  const g = new THREE.PlaneGeometry(7.5, 7.4, 160, 1); g.translate(3.75, 0, 0);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) { const x = pos.getX(i); pos.setZ(i, .2 * Math.sin(x * 6.3) + .06 * Math.sin(x * 15.1)); }
  g.computeVertexNormals();
  const telones = [-1, 1].map(lado => {
    const t = new THREE.Mesh(g, tela); t.position.set(lado * 7.5, PANT.y + .25, .7); t.scale.x = -lado; escena.add(t); return t;
  });
  const cenefa = new THREE.Mesh(new THREE.BoxGeometry(16, 1.1, .5), telaCenefa); cenefa.position.set(0, PANT.y + PANT.h / 2 + .95, .75); escena.add(cenefa);

  // apliques de pared
  const aplique = new THREE.MeshStandardMaterial({ color: '#3a1a10', emissive: '#ffbe78', emissiveIntensity: 2 });
  const glows = [];
  for (const lado of [-1, 1]) for (const z of [4.5, 9.2, 13.9, 18.6]) {
    const a = new THREE.Mesh(new THREE.CylinderGeometry(.16, .1, .42, 12, 1, false, 0, Math.PI), aplique);
    a.rotation.y = lado > 0 ? Math.PI / 2 : -Math.PI / 2; a.position.set(lado * 8.86, 5.4, z); a.userData.brilla = true; escena.add(a);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, color: '#ffb36b', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); s.scale.set(2.6, 3.4, 1); s.position.set(lado * 8.7, 5.5, z); escena.add(s); glows.push(s);
  }

  // afiche enmarcado en la pared izquierda
  const afiche = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 2.4), new THREE.MeshBasicMaterial({ map: texAfiche, toneMapped: false, color: '#e6e0d8' }));
  afiche.rotation.y = Math.PI / 2; afiche.position.set(-8.84, 4.2, 10.4); escena.add(afiche);
  const caja = new THREE.Mesh(new RoundedBoxGeometry(.1, 2.7, 1.9, 2, .03), new THREE.MeshStandardMaterial({ color: '#1a1214', metalness: .4, roughness: .4 })); caja.position.set(-8.92, 4.2, 10.4); escena.add(caja);

  // butacas
  const butaca = mergeGeometries([
    new RoundedBoxGeometry(.6, .13, .46, 2, .045).translate(0, .44, -.02),
    new RoundedBoxGeometry(.62, .64, .1, 2, .045).rotateX(.16).translate(0, .8, .22),
  ]);
  const brazo = mergeGeometries([new RoundedBoxGeometry(.075, .07, .46, 2, .03).translate(0, .67, .02), new THREE.BoxGeometry(.05, .64, .08).translate(0, .33, .2), ...portavasos()]);
  const terciopelo = new THREE.MeshPhysicalMaterial({ color: '#9a1629', roughness: .84, sheen: 1, sheenColor: new THREE.Color('#ff7a7a'), sheenRoughness: .45, specularIntensity: .45, map: tTerc.map, normalMap: tTerc.normalMap, normalScale: new THREE.Vector2(.8, .8) });
  const madera = new THREE.MeshStandardMaterial({ color: '#2a1410', roughness: .55 });
  const porFila = 18, xs = Array.from({ length: porFila }, (_, k) => (k - porFila / 2 + .5) * ASIENTO);
  const b1 = new THREE.InstancedMesh(butaca, terciopelo, FILAS * porFila), b2 = new THREE.InstancedMesh(brazo, madera, FILAS * (porFila + 1));
  let a = 0, c = 0;
  for (let i = 0; i < FILAS; i++) {
    xs.forEach(x => { m4.makeTranslation(x, filaY(i), filaZ(i) + .05); b1.setMatrixAt(a++, m4); });
    for (let k = 0; k <= porFila; k++) { m4.makeTranslation((k - porFila / 2) * ASIENTO, filaY(i), filaZ(i) + .05); b2.setMatrixAt(c++, m4); }
  }
  escena.add(b1, b2);
  salidas(escena, [{ pos: [-8.2, 0, 0] }, { pos: [-7.8, YU, FONDO - .01], giro: Math.PI }]);
  const cerca = [-1.11, -.37, .37, 1.11].map(x => butaca.clone().translate(x, YU, ZU + .05)).concat([-1.48, -.74, 0, .74, 1.48].map(x => brazo.clone().translate(x, YU, ZU + .05)));
  sombras = sombrasDeContacto(renderer, escena, { objetivo: new THREE.Vector3(0, YU + 1, ZU + .1), desde: new THREE.Vector3(1.5, 1.6, -2.4), receptores: cerca });

  // estrellas del techo
  const N = 900, pe = new Float32Array(N * 3), fase = new Float32Array(N);
  for (let i = 0; i < N; i++) { pe.set([azar(-8.8, 8.8), 10.45, azar(.5, FONDO - .3)], i * 3); fase[i] = azar(0, TAU); }
  const ge = new THREE.BufferGeometry(); ge.setAttribute('position', new THREE.BufferAttribute(pe, 3)); ge.setAttribute('fase', new THREE.BufferAttribute(fase, 1));
  const matEst = new THREE.ShaderMaterial({
    uniforms: { t: { value: 0 }, luz: { value: 0 }, escala: { value: 400 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'attribute float fase; uniform float t, escala; varying float v; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); v = .55+.45*sin(t*(1.+fract(fase*7.)*1.6)+fase); gl_PointSize = escala*(.018+.02*fract(fase*13.))/-mv.z; gl_Position = projectionMatrix*mv; }',
    fragmentShader: 'uniform float luz; varying float v; void main(){ float d = length(gl_PointCoord-.5); float a = smoothstep(.5,.0,d); gl_FragColor = vec4(vec3(1.,.9,.76)*a*v*luz, 1.); }',
  });
  escena.add(new THREE.Points(ge, matEst));

  // haz del proyector
  const P = new THREE.Vector3(0, 7.4, FONDO - .05), hw = PANT.w / 2, hh = PANT.h / 2;
  const esq = [[-hw, hh], [hw, hh], [hw, -hh], [-hw, -hh]].map(([x, y]) => new THREE.Vector3(x, PANT.y + y, .1));
  const vh = [], uh = [];
  for (let i = 0; i < 4; i++) { const a2 = esq[i], b = esq[(i + 1) % 4]; vh.push(...P.toArray(), ...a2.toArray(), ...b.toArray()); uh.push(.5, 0, 0, 1, 1, 1); }
  const gh = new THREE.BufferGeometry(); gh.setAttribute('position', new THREE.Float32BufferAttribute(vh, 3)); gh.setAttribute('uv', new THREE.Float32BufferAttribute(uh, 2));
  const matHaz = new THREE.ShaderMaterial({
    uniforms: { t: { value: 0 }, luz: { value: 0 }, tinte: { value: new THREE.Color(1, .9, .72) } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: 'varying vec2 vUv; varying vec3 vP; void main(){ vUv = uv; vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'uniform float t, luz; uniform vec3 tinte; varying vec2 vUv; varying vec3 vP; void main(){ float l = vUv.y; float borde = smoothstep(0.,.35,vUv.x)*smoothstep(1.,.65,vUv.x); float n = .75+.25*sin(vP.x*3.1+vP.y*2.3+t*.7)*sin(vP.z*1.7-t*.5); float a = luz*(.018+.07*pow(1.-l,2.2))*mix(.55,1.,borde)*n; gl_FragColor = vec4(tinte*a,1.); }',
  });
  escena.add(new THREE.Mesh(gh, matHaz));
  // polvo en el haz
  const NP = 420, pp = new Float32Array(NP * 3), sem = [];
  for (let i = 0; i < NP; i++) { const l = Math.pow(Math.random(), .7), u = azar(-.9, .9), v = azar(-.9, .9); sem.push([l, u, v, azar(0, TAU)]); }
  const gp = new THREE.BufferGeometry(); gp.setAttribute('position', new THREE.BufferAttribute(pp, 3));
  const matPolvo = new THREE.ShaderMaterial({
    uniforms: { luz: { value: 0 }, escala: { value: 400 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'uniform float escala; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); gl_PointSize = escala*.012/-mv.z; gl_Position = projectionMatrix*mv; }',
    fragmentShader: 'uniform float luz; void main(){ float a = smoothstep(.5,.0,length(gl_PointCoord-.5)); gl_FragColor = vec4(vec3(1.,.88,.7)*a*luz*.55,1.); }',
  });
  escena.add(new THREE.Points(gp, matPolvo));

  // luces
  luzPantalla = new THREE.RectAreaLight('#f2b67e', 0, PANT.w, PANT.h); luzPantalla.position.set(0, PANT.y, .12); luzPantalla.lookAt(0, PANT.y, 10); escena.add(luzPantalla);
  hemi = new THREE.HemisphereLight('#6b4a5e', '#1a0a10', .6); escena.add(hemi);
  luzSalaA = new THREE.PointLight('#ffb870', 0, 0, 2); luzSalaA.position.set(-6.5, 6.5, 11); escena.add(luzSalaA);
  luzSalaB = new THREE.PointLight('#ffb870', 0, 0, 2); luzSalaB.position.set(6.5, 6.5, 11); escena.add(luzSalaB);
  const nuca = new THREE.DirectionalLight('#ffcf9e', 3.2); nuca.position.set(0, 9, FONDO + 3); nuca.target.position.set(0, YU + 1, ZU); escena.add(nuca, nuca.target);

  const cara = new THREE.PointLight('#ffd2a6', 0, 6, 2); cara.position.set(.4, YU + 1.6, ZU - 1.4); escena.add(cara);
  // "película": planos de distinto color y brillo que cambian con cortes suaves
  const TOMAS = ['#ffb066', '#ffd29a', '#ff8a4c', '#9db8ff', '#6f86ff', '#ffe9c9', '#ff6a3d', '#c8d6ff'].map(c => new THREE.Color(c));
  const film = { color: new THREE.Color('#ffd29a'), meta: new THREE.Color('#ffd29a'), luz: 1, metaLuz: 1, fin: 0 };
  const BASE = new THREE.Color('#f2b67e'), CARA = new THREE.Color('#ffd2a6'), HAZ = new THREE.Color(1, .9, .72), tmp = new THREE.Color();
  return {
    cada(dt) {
      if (reloj > film.fin) {
        const destello = Math.random() < .12;
        film.meta.copy(destello ? TOMAS[5] : TOMAS[Math.random() * TOMAS.length | 0]);
        film.metaLuz = destello ? 1.7 : azar(.45, 1.25); film.fin = reloj + (destello ? azar(.12, .25) : azar(1.3, 3.6));
      }
      const v = 1 - Math.exp(-dt * 9); film.color.lerp(film.meta, v); film.luz += (film.metaLuz - film.luz) * v;
      const p = estado.peli, parpadeo = 1 + p * (.05 * Math.sin(reloj * 23) + .04 * Math.sin(reloj * 37.7));
      const fl = mezcla(1, film.luz, p) * parpadeo;
      cara.color.copy(CARA).lerp(film.color, p); cara.intensity = 2.2 * estado.cara * mezcla(1, film.luz * 1.15, p) * parpadeo;
      sombras.cada(.6 * estado.cara);
      const casa = estado.casa;
      hemi.intensity = .14 - .07 * p + .6 * casa; luzSalaA.intensity = luzSalaB.intensity = 70 * casa;
      aplique.emissiveIntensity = .25 - .15 * p + 2.2 * casa; glows.forEach(s => { s.material.opacity = .18 - .1 * p + .7 * casa; });
      matEst.uniforms.t.value = reloj; matEst.uniforms.luz.value = .25 + .9 * (1 - casa);
      matHaz.uniforms.t.value = reloj; matHaz.uniforms.luz.value = estado.haz * (.45 + .55 * estado.brillo) * fl;
      matHaz.uniforms.tinte.value.copy(HAZ).lerp(film.color, p * .7);
      // de frente, la ventanilla del proyector queda detrás del texto: se atenúa un poco
      matPolvo.uniforms.luz.value = estado.haz * fl; brilloVent.material.opacity = estado.haz * .9 * fl * (1 - .85 * estado.cara);
      vent.material.color.setScalar((.15 + .85 * estado.haz) * (1 - .93 * estado.cara));
      matPantalla.color.copy(tmp.setRGB(1, 1, 1).lerp(film.color, p * .45)).multiplyScalar(estado.brillo * estado.haz * fl);
      luzPantalla.color.copy(BASE).lerp(film.color, p);
      luzPantalla.intensity = 7 * estado.brillo * estado.haz * fl;
      // acercamiento lento a la imagen
      const z = estado.zoom; // la imagen ya viene en 2.39:1
      poster.repeat.set(1 / z, 1 / z); poster.offset.set((1 - 1 / z) / 2, (1 - 1 / z) / 2);
      telones.forEach(t => { t.scale.x = Math.sign(t.scale.x) * mezcla(1, .16, estado.telon); });
      matTexto.opacity = estado.texto;
      const sx = matEst.uniforms.escala.value = matPolvo.uniforms.escala.value = dim.h * renderer.getPixelRatio() * .9;
      for (let i = 0; i < NP; i++) {
        const [l, u, v, f] = sem[i], ll = (l + reloj * .004 + i * .0001) % 1;
        const x = mezcla(P.x, u * hw, ll) + Math.sin(reloj * .3 + f) * .12, y = mezcla(P.y, PANT.y + v * hh, ll) + Math.cos(reloj * .23 + f) * .1;
        pp[i * 3] = x; pp[i * 3 + 1] = y; pp[i * 3 + 2] = mezcla(P.z, .1, ll);
      }
      gp.attributes.position.needsUpdate = true; void sx;
    },
  };
}

// ---------- Personajes de Minecraft ----------
function cajaSkin(w, h, d, u, v, inf = 0) {
  const hx = w / 2 + inf, hy = h / 2 + inf, hz = d / 2 + inf, e = .01;
  const caras = [
    [[[-hx, hy, hz], [hx, hy, hz], [-hx, -hy, hz], [hx, -hy, hz]], [u + d, v + d, w, h]],
    [[[hx, hy, -hz], [-hx, hy, -hz], [hx, -hy, -hz], [-hx, -hy, -hz]], [u + 2 * d + w, v + d, w, h]],
    [[[-hx, hy, -hz], [-hx, hy, hz], [-hx, -hy, -hz], [-hx, -hy, hz]], [u, v + d, d, h]],
    [[[hx, hy, hz], [hx, hy, -hz], [hx, -hy, hz], [hx, -hy, -hz]], [u + d + w, v + d, d, h]],
    [[[-hx, hy, -hz], [hx, hy, -hz], [-hx, hy, hz], [hx, hy, hz]], [u + d, v, w, d]],
    [[[-hx, -hy, hz], [hx, -hy, hz], [-hx, -hy, -hz], [hx, -hy, -hz]], [u + d + w, v, w, d]],
  ];
  const pos = [], uv = [], nor = [], idx = [];
  caras.forEach(([[tl, tr, bl, br], [x, y, cw, ch]], i) => {
    pos.push(...tl, ...tr, ...bl, ...br);
    const a = (x + e) / 64, b = (x + cw - e) / 64, c = 1 - (y + e) / 64, dd = 1 - (y + ch - e) / 64;
    uv.push(a, c, b, c, a, dd, b, dd);
    const n = new THREE.Vector3().subVectors(new THREE.Vector3(...bl), new THREE.Vector3(...tl)).cross(new THREE.Vector3().subVectors(new THREE.Vector3(...tr), new THREE.Vector3(...tl))).normalize();
    for (let k = 0; k < 4; k++) nor.push(n.x, n.y, n.z);
    const o = i * 4; idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  return g;
}

function personaje(tex, delgado, x) {
  const base = new THREE.MeshStandardMaterial({ map: tex, roughness: .9 });
  const capa = new THREE.MeshStandardMaterial({ map: tex, roughness: .9, alphaTest: .5, side: THREE.DoubleSide });
  const pieza = (padre, [w, h, d, u, v], [u2, v2], y) => {
    const a = new THREE.Mesh(cajaSkin(w, h, d, u, v), base), b = new THREE.Mesh(cajaSkin(w, h, d, u2, v2, w === 8 && h === 8 ? .5 : .25), capa);
    a.position.y = b.position.y = y; padre.add(a, b);
  };
  const aw = delgado ? 3 : 4;
  const raiz = new THREE.Group(); raiz.scale.setScalar(S); raiz.rotation.y = Math.PI;
  raiz.position.set(x, YU + .505 + 2 * S, ZU + .06);
  const cuerpo = new THREE.Group(); raiz.add(cuerpo); pieza(cuerpo, [8, 12, 4, 16, 16], [16, 32], 6);
  const cabeza = new THREE.Group(); cabeza.position.y = 12; cuerpo.add(cabeza); pieza(cabeza, [8, 8, 8, 0, 0], [32, 0], 4);
  const bD = new THREE.Group(); bD.position.set(-(4 + aw / 2), 10, 0); cuerpo.add(bD); pieza(bD, [aw, 12, 4, 40, 16], [40, 32], -4);
  const bI = new THREE.Group(); bI.position.set(4 + aw / 2, 10, 0); cuerpo.add(bI); pieza(bI, [aw, 12, 4, 32, 48], [48, 48], -4);
  const pD = new THREE.Group(); pD.position.set(-2, 0, 0); raiz.add(pD); pieza(pD, [4, 12, 4, 0, 16], [0, 32], -6);
  const pI = new THREE.Group(); pI.position.set(2, 0, 0); raiz.add(pI); pieza(pI, [4, 12, 4, 16, 48], [0, 48], -6);
  pD.rotation.x = pI.rotation.x = -Math.PI / 2; pD.rotation.y = .05; pI.rotation.y = -.05;
  escena.add(raiz); raiz.traverse(o => { o.castShadow = true; }); // proyectan sombra de contacto
  return { raiz, cuerpo, cabeza, bD, bI, x0: x, pose: { mira: 0, inclina: 0, manos: 0, asiente: 0, nervio: 0, saca: 0 }, f: azar(0, TAU) };
}

// él a la izquierda (desde atrás), ella a la derecha; "hacia el otro" se mide en el espacio del modelo
function posar(p, hacia, esElla) {
  const q = p.pose, T = esElla ? POSE.ella : POSE.el, k = q.inclina, m = q.manos;
  p.raiz.position.x = p.x0 - hacia * T.dx * S * k;
  p.cuerpo.rotation.set(T.fx * k, hacia * T.ty * k, -hacia * T.lean * k);
  p.cuerpo.position.y = Math.sin(reloj * 1.7 + p.f) * .12 * (1 - k) - T.dy * k;
  const nervio = .5 * q.nervio * Math.max(0, Math.sin(reloj * .9 + p.f)) ** 6;
  p.cabeza.rotation.y = hacia * (mezcla(.5 * q.mira, T.yaw, k) + nervio) + Math.sin(reloj * .31 + p.f) * .04 * (1 - k);
  p.cabeza.rotation.z = -hacia * T.roll * k;
  p.cabeza.rotation.x = mezcla(.06, T.pitch, k) + .2 * Math.max(0, Math.sin(q.asiente * TAU * 2)) * Math.sin(q.asiente * Math.PI);
  const brazoOtro = hacia > 0 ? p.bI : p.bD, brazoLejos = hacia > 0 ? p.bD : p.bI;
  // el brazo de afuera saca la comida: sube y vuelve
  const saca = Math.sin(tope(q.saca) * Math.PI);
  brazoLejos.rotation.set(-.62 - .75 * saca, 0, -hacia * (.06 + .12 * saca));
  brazoOtro.rotation.set(mezcla(-.62, T.ax, m), 0, hacia * mezcla(.06, T.az, m));
}

// ---------- La arena escribe en la pantalla ----------
function escribirEnPantalla(lineas) {
  const W = 2048, H = Math.round(2048 / 2.39), c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });
  let tam = 190; g.font = `${tam}px Letra`;
  const ancho = Math.max(...lineas.map(l => g.measureText(l).width)); tam = Math.min(tam, tam * W * .82 / ancho); g.font = `${tam}px Letra`;
  g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillStyle = '#fff';
  const alto = tam * 1.16, y0 = H * .43 - (lineas.length - 1) * alto / 2 + tam * .3;
  lineas.forEach((l, i) => g.fillText(l, W / 2, y0 + i * alto));
  const d = g.getImageData(0, 0, W, H).data, pts = [];
  for (let y = 0; y < H; y += 3) for (let x = 0; x < W; x += 3) if (d[(y * W + x) * 4 + 3] > 140) pts.push([x, y]);
  // texto nítido que aparece al final
  g.clearRect(0, 0, W, H); g.shadowColor = 'rgba(255,214,150,.75)'; g.shadowBlur = 26; g.fillStyle = '#fff4e2';
  lineas.forEach((l, i) => g.fillText(l, W / 2, y0 + i * alto));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; matTexto.map = t; matTexto.needsUpdate = true;

  for (let i = pts.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [pts[i], pts[j]] = [pts[j], pts[i]]; }
  const N = Math.min(pts.length, 2600), mundo = ([x, y]) => [(x / W - .5) * PANT.w, PANT.y + (.5 - y / H) * PANT.h];
  const datos = pts.slice(0, N).map(p => {
    const [tx, ty] = mundo(p), sx = azar(-.5, .5) * PANT.w, sy = PANT.y - PANT.h * azar(.18, .5);
    return { sx, sy, tx, ty, cx: (sx + tx) / 2 + azar(-1.5, 1.5), cy: Math.max(sy, ty) + azar(.2, 1.4), ini: reloj + (p[0] / W) * 2.2 + azar(0, .6), dur: azar(1.2, 2), modo: 'escribe' };
  });
  if (arena) escena.remove(arena.puntos);
  const pos = new Float32Array(N * 3), fase = new Float32Array(N), alfa = new Float32Array(N).fill(0);
  datos.forEach((p, i) => { pos.set([p.sx, p.sy, .1], i * 3); fase[i] = azar(0, TAU); });
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('fase', new THREE.BufferAttribute(fase, 1)); geo.setAttribute('alfa', new THREE.BufferAttribute(alfa, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { t: { value: 0 }, escala: { value: 400 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'attribute float fase, alfa; uniform float t, escala; varying float a; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); a = alfa*(.7+.3*sin(t*2.3+fase)); gl_PointSize = escala*.05/-mv.z; gl_Position = projectionMatrix*mv; }',
    fragmentShader: 'varying float a; void main(){ float d = length(gl_PointCoord-.5); float k = smoothstep(.5,.05,d); gl_FragColor = vec4(mix(vec3(1.,.72,.38),vec3(1.,.97,.9),k)*k*a,1.); }',
  });
  arena = { datos, geo, mat, puntos: new THREE.Points(geo, mat) }; escena.add(arena.puntos);
  if (quieto) datos.forEach(p => { p.ini = -9; });
}
function moverArena() {
  if (!arena) return;
  const pos = arena.geo.attributes.position.array, al = arena.geo.attributes.alfa.array;
  arena.mat.uniforms.t.value = reloj; arena.mat.uniforms.escala.value = dim.h * renderer.getPixelRatio() * .9;
  arena.datos.forEach((p, i) => {
    const k = tope((reloj - p.ini) / p.dur), e = p.modo === 'escribe' ? salida(k) : k, q = 1 - e;
    let x = q * q * p.sx + 2 * q * e * p.cx + e * e * p.tx, y = q * q * p.sy + 2 * q * e * p.cy + e * e * p.ty;
    if (p.modo === 'escribe') al[i] = k <= 0 ? 0 : tope(k * 3) * (1 - estado.texto * .55);
    else { al[i] = (1 - k) * (p.a0 ?? 1); if (p.modo === 'cae') x += Math.sin(reloj * 2 + i) * .03 * k; }
    pos[i * 3] = x; pos[i * 3 + 1] = y;
  });
  arena.geo.attributes.position.needsUpdate = arena.geo.attributes.alfa.needsUpdate = true;
}
function soltarArena(modo) {
  if (!arena) return;
  arena.datos.forEach(p => {
    const k = tope((reloj - p.ini) / p.dur), e = salida(k), q = 1 - e;
    p.sx = q * q * p.sx + 2 * q * e * p.cx + e * e * p.tx; p.sy = q * q * p.sy + 2 * q * e * p.cy + e * e * p.ty; p.a0 = 1;
    p.modo = modo; p.ini = reloj + azar(0, .5); p.dur = azar(1.4, 2.6);
    if (modo === 'cae') { p.tx = p.sx + azar(-.3, .3); p.ty = PANT.y - PANT.h * azar(.3, .55); p.cx = p.sx; p.cy = p.sy; }
    else { const a = azar(0, TAU), r = azar(2, 7); p.tx = p.sx + Math.cos(a) * r; p.ty = p.sy + Math.sin(a) * r * .6; p.cx = (p.sx + p.tx) / 2; p.cy = (p.sy + p.ty) / 2 + 1; }
    if (quieto) p.ini = -9;
  });
}

// ---------- Corazones ----------
function lanzarCorazones(n, alSalir) {
  for (let i = 0; i < n; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: corazon, transparent: true, depthWrite: false }));
    s.scale.setScalar(0); escena.add(s);
    const lado = i % 2 ? 1 : -1, vertical = dim.w < dim.h;
    corazones.push({ s, ini: reloj + (quieto ? 0 : i * .55 + azar(0, .15)), x: vertical ? lado * azar(.45, .7) : azar(-.22, .22), y0: vertical ? YU + azar(1, 1.25) : YU + 1.38, z: ZU + azar(-.1, .1), f: azar(0, TAU), tam: azar(.075, .1), vida: quieto ? 99 : 3.4 });
    if (alSalir && !quieto) setTimeout(alSalir, (i * .55) * 1000);
  }
}
function moverCorazones() {
  corazones = corazones.filter(c => {
    const k = (reloj - c.ini) / c.vida;
    if (k < 0) return true;
    if (k >= 1) { escena.remove(c.s); return false; }
    c.s.position.set(c.x + Math.sin(reloj * 1.6 + c.f) * .035, c.y0 + k * .32, c.z);
    c.s.scale.setScalar(c.tam * salida(tope(k * 5))); c.s.material.opacity = .85 * (1 - tope((k - .6) / .4));
    return true;
  });
}

// ---------- Comida ----------
// En el espacio de cada personaje (píxeles de skin, +z hacia la pantalla): canchita en el regazo de él,
// salchipapa en el de ella y los nachos sobre el apoyabrazos de su lado.
let comida = [];
const rebote = t => 1 + 2.70158 * Math.pow(t - 1, 3) + 1.70158 * Math.pow(t - 1, 2);
function prepararComida() {
  const c = crearComida();
  comida = [
    { obj: c.palomitas, pj: el, pos: [0, .9, 7.2], rot: 0, lado: 1, tam: .8 },
    { obj: c.salchipapa, pj: ella, pos: [-.4, 2.3, 6.6], rot: Math.PI, lado: -1, tam: .9 },
    { obj: c.nachos, pj: ella, pos: [-10.9, 2.5, .6], rot: 0, lado: -1, tam: .9 }, // totopos de cara a la cámara de frente
  ];
  for (const k of comida) { k.pj.raiz.add(k.obj); k.obj.rotation.y = k.rot; k.obj.visible = false; k.k = 0; k.obj.traverse(o => { o.castShadow = true; }); }
}
function moverComida() {
  for (const c of comida) {
    c.obj.visible = c.k > 0; if (!c.obj.visible) continue;
    const t = tope(c.k), e = rebote(t), q = 1 - salida(t), [x, y, z] = c.pos;
    // sale desde abajo y de afuera, con un saltito
    c.obj.position.set(x + c.lado * 7 * q, y - 9 * q + Math.sin(t * Math.PI) * 3, z + 2 * q);
    c.obj.scale.setScalar(c.tam * (.35 + .65 * e)); c.obj.rotation.z = c.lado * .5 * q;
  }
}
async function sacarComida(pop) {
  for (let i = 0; i < comida.length; i++) {
    const c = comida[i];
    anim(c.pj.pose, { saca: 1 }, .9).then(() => { c.pj.pose.saca = 0; });
    anim(c, { k: 1 }, .75, { delay: .22, ease: t => t });
    if (pop && !quieto) setTimeout(() => pop(i), 420);
    await espera(.75);
  }
}
function mostrarComida() { for (const c of comida) c.k = 1; }

// ---------- Cámara ----------
function planos() {
  const asp = dim.w / dim.h, ancho = asp > 1.15;
  return {
    sala: { pos: [ancho ? 6.6 : 5.4, 3.0, ancho ? 4.4 : 3.2], mira: [-.4, 4.0, 15.2], vfov: 50, hfov: 0, ox: 0, oy: ancho ? 0 : -.1 },
    atras: { pos: [0, YU + (ancho ? 2.45 : 2.3), ZU + 2.45], mira: [0, PANT.y - .6, 0], vfov: 46, hfov: 2 * Math.atan(6.7 / (ZU + 2.45)), ox: 0, oy: ancho ? .02 : .04 },
    frente: ancho ? { pos: [.06, YU + 1.55, ZU - 3.0], mira: [0, YU + .93, ZU], vfov: 34, hfov: 0, ox: -.19, oy: .02 } : { pos: [.06, YU + 1.42, ZU - 2.35], mira: [0, YU + .98, ZU], vfov: 38, hfov: 2 * Math.atan(1.0 / 2.35), ox: 0, oy: asp > .52 ? -.37 : -.27 },
  };
}
function fov(p) { return Math.max(p.vfov, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(p.hfov / 2) / (dim.w / dim.h)))); }
function moverCamara(a, dur, alto = 0) {
  const P = planos(); plano = a;
  const de = camRig.actual || P[a];
  camRig.de = { ...de, pos: [...de.pos], mira: [...de.mira] }; camRig.a = a;
  const m = camRig.de.pos.map((v, i) => (v + P[a].pos[i]) / 2); m[1] += alto; if (alto) m[0] += alto * .9;
  camRig.ctrl = m; camRig.k = 0;
  return anim(camRig, { k: 1 }, dur);
}
function camaraCada() {
  const P = planos(), B = P[camRig.a || plano], A = camRig.de || B, k = vaiven(tope(camRig.k)), q = 1 - k, C = camRig.ctrl || B.pos;
  const pos = [0, 1, 2].map(i => q * q * A.pos[i] + 2 * q * k * C[i] + k * k * B.pos[i]);
  const mira = [0, 1, 2].map(i => mezcla(A.mira[i], B.mira[i], k));
  const actual = { pos, mira, vfov: mezcla(fov(A), fov(B), k), hfov: 0, ox: mezcla(A.ox, B.ox, k), oy: mezcla(A.oy, B.oy, k) };
  camRig.actual = actual;
  apuntador.sx += (apuntador.x - apuntador.sx) * .04; apuntador.sy += (apuntador.y - apuntador.sy) * .04;
  camara.position.set(pos[0] + apuntador.sx * .12, pos[1] - apuntador.sy * .06, pos[2]);
  camara.lookAt(mira[0], mira[1], mira[2]);
  camara.fov = actual.vfov; camara.aspect = dim.w / dim.h;
  camara.setViewOffset(dim.w, dim.h, actual.ox * dim.w, actual.oy * dim.h, dim.w, dim.h);
  camara.updateProjectionMatrix();
}

// ---------- Arranque ----------
let texAfiche, sala3d, el, ella;
const cargar = url => new Promise((res, rej) => new THREE.TextureLoader().load(url, res, undefined, rej));

function tamano() {
  dim.w = innerWidth; dim.h = innerHeight;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, dim.w < 900 ? 1.75 : 2));
  renderer.setSize(dim.w, dim.h, false);
  post.tamano();
}

async function iniciar(cfg) {
  if (!crearRenderer()) throw new Error('sin WebGL');
  const [p, a, s1, s2] = await Promise.all([cargar('recursos/dune-pantalla.webp'), cargar('recursos/dune-afiche.webp'), cargar(cfg.skinEl), cargar(cfg.skinElla)]);
  poster = p; texAfiche = a;
  for (const t of [p, a]) { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; }
  for (const t of [s1, s2]) { t.colorSpace = THREE.SRGBColorSpace; t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; }
  sala3d = sala();
  el = personaje(s1, cfg.skinElDelgada, -ASIENTO / 2); ella = personaje(s2, cfg.skinEllaDelgada, ASIENTO / 2); pjs.push(el, ella);
  prepararComida();
  tamano(); addEventListener('resize', tamano);
  addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { apuntador.x = e.clientX / dim.w * 2 - 1; apuntador.y = e.clientY / dim.h * 2 - 1; } }, { passive: true });
  let antes = performance.now();
  renderer.setAnimationLoop(ahora => {
    const dt = Math.min(.1, (ahora - antes) / 1000); antes = ahora; reloj += dt;
    avanzar(); sala3d.cada(dt); moverArena(); moverCorazones(); moverComida();
    posar(el, -1, false); posar(ella, 1, true);
    if (!quieto && plano !== 'sala') estado.zoom = 1 + .05 * (.5 + .5 * Math.sin(reloj * .05));
    camaraCada(); post.render(escena, camara);
  });
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
}

export const Cine = {
  quieto,
  iniciar,
  async entrar() {
    anim(estado, { casa: .05 }, 3.4, { delay: .3 });
    anim(estado, { haz: 1 }, 1.4, { delay: 1.1 });
    anim(estado, { brillo: 1 }, 2.4, { delay: 1.4 });
    anim(estado, { telon: 1 }, 4.2, { delay: .7 });
    await moverCamara('atras', 5.2, 1.6);
  },
  async preguntar(lineas) {
    el.pose.nervio = 1;
    await anim(estado, { brillo: .34 }, 1.2);
    escribirEnPantalla(lineas);
    await espera(3.9);
    await anim(estado, { texto: 1 }, 1.2);
  },
  async si() {
    el.pose.nervio = 0; soltarArena('dispersa');
    anim(estado, { texto: 0 }, .8); anim(estado, { brillo: .85 }, 2);
    anim(estado, { cara: 1 }, 2.5, { delay: 1 });
    await moverCamara('frente', 3.4, 1.5);
    anim(el.pose, { mira: 1 }, .7); await anim(ella.pose, { mira: 1 }, .8, { delay: .15 });
    anim(el.pose, { manos: 1 }, 1.1, { delay: .1 }); anim(ella.pose, { manos: 1 }, 1.1, { delay: .2 });
    await espera(.6);
    anim(ella.pose, { inclina: 1 }, 1.5); anim(el.pose, { inclina: 1 }, 1.2, { delay: .8 });
    await espera(1.3);
  },
  // sacan la comida, se apagan las luces y empieza la película
  async pelicula(pop) {
    await sacarComida(pop);
    anim(estado, { casa: 0 }, 2.4); anim(estado, { brillo: 1 }, 2.4, { delay: .4 }); await anim(estado, { peli: 1 }, 2.6, { delay: .6 });
  },
  corazones: lanzarCorazones,
  async no() {
    el.pose.nervio = 0; soltarArena('cae');
    anim(estado, { texto: 0 }, .8); anim(estado, { brillo: 1 }, 2.2);
    anim(el.pose, { mira: 1 }, .7); await anim(ella.pose, { mira: 1 }, .7, { delay: .2 });
    await anim(el.pose, { asiente: 1 }, 1.2, { ease: t => t });
    el.pose.asiente = 0; await espera(.4);
    anim(el.pose, { mira: 0 }, 1); await anim(ella.pose, { mira: 0 }, 1);
  },
  bajoPantalla() { const v = new THREE.Vector3(0, PANT.y - PANT.h / 2, 0).project(camara); return (1 - v.y) / 2 * dim.h; },
  directo(r) { // ya había respondido antes: ir sin animación larga
    estado.casa = .05; estado.haz = 1; estado.telon = 1; estado.brillo = r === 'si' ? .85 : 1;
    if (r === 'si') {
      Object.assign(estado, { cara: 1, casa: 0, peli: 1, brillo: 1 }); camRig.actual = null; plano = 'frente'; camRig.a = 'frente'; camRig.de = null; camRig.k = 1;
      for (const k of ['mira', 'inclina', 'manos']) ella.pose[k] = el.pose[k] = 1;
      mostrarComida();
    }
    else { camRig.actual = null; plano = 'atras'; camRig.a = 'atras'; camRig.de = null; camRig.k = 1; }
  },
};
