// Posprocesado ligero dibujado ENCIMA del render normal:
//  · el render principal sigue yendo directo al canvas (su antialiasing y su ACES quedan iguales,
//    y la pantalla sigue sin tonemapping);
//  · bloom selectivo: se dibuja aparte, a media resolución, solo lo marcado con userData.brilla
//    (pantalla, texto, LEDs, apliques, ventanilla, letreros) y la arena; lo demás tapa en negro;
//  · un último triángulo suma el bloom y aplica viñeta y grano en una sola pasada (mezcla src + dst·alfa).
// Los shaders del bloom se compilan en segundo plano (compileAsync) y el efecto entra cuando están listos.
// Respaldo: si el promedio baja de 45 fps durante 2 s, baja un nivel (2 → 1 más barato → 0 apagado).
// Para probar: ?post=0, ?post=1 o ?post=2 fija el nivel y apaga el respaldo.
import * as THREE from 'three';

const VERT = 'varying vec2 vUv; void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }';
const ABAJO = /* glsl */`
uniform sampler2D tMapa; uniform vec2 texel; uniform float umbral, rodilla, primera; varying vec2 vUv;
vec3 m(float x, float y){ return texture2D(tMapa, vUv + vec2(x, y) * texel).rgb; }
float k(vec3 c){ return 1. / (1. + max(c.r, max(c.g, c.b))); }
void main(){
  vec3 a = m(-2.,2.), b = m(0.,2.), c = m(2.,2.), d = m(-1.,1.), e = m(1.,1.), f = m(-2.,0.), g = m(0.,0.), h = m(2.,0.),
       i = m(-1.,-1.), j = m(1.,-1.), l = m(-2.,-2.), n = m(0.,-2.), o = m(2.,-2.);
  vec3 g0 = (d+e+i+j)*.25, g1 = (a+b+f+g)*.25, g2 = (b+c+g+h)*.25, g3 = (f+g+l+n)*.25, g4 = (g+h+n+o)*.25;
  vec3 col;
  if (primera > .5) {
    // promedio de Karis: una chispa suelta de arena no parpadea en el bloom
    float w0 = k(g0)*.5, w1 = k(g1)*.125, w2 = k(g2)*.125, w3 = k(g3)*.125, w4 = k(g4)*.125;
    col = (g0*w0 + g1*w1 + g2*w2 + g3*w3 + g4*w4) / (w0+w1+w2+w3+w4);
    // umbral suave sobre el canal más alto (así el naranja de los LEDs no se pierde)
    float br = max(col.r, max(col.g, col.b));
    float q = clamp(br - umbral + rodilla, 0., 2. * rodilla); q = q * q / (4. * rodilla + 1e-4);
    col *= max(q, br - umbral) / max(br, 1e-4);
  } else col = g0*.5 + (g1 + g2 + g3 + g4)*.125;
  gl_FragColor = vec4(col, 1.);
}`;
const ARRIBA = /* glsl */`
uniform sampler2D tMapa; uniform vec2 texel; varying vec2 vUv;
vec3 m(float x, float y){ return texture2D(tMapa, vUv + vec2(x, y) * texel).rgb; }
void main(){
  vec3 c = m(0.,0.)*4. + (m(-1.,0.) + m(1.,0.) + m(0.,-1.) + m(0.,1.))*2. + m(-1.,-1.) + m(1.,-1.) + m(-1.,1.) + m(1.,1.);
  gl_FragColor = vec4(c / 16., 1.);
}`;
const FINAL = /* glsl */`
uniform sampler2D tMapa; uniform float fuerza, vineta, grano, semilla, conBrillo; varying vec2 vUv;
float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main(){
  vec3 b = conBrillo > .5 ? texture2D(tMapa, vUv).rgb * fuerza : vec3(0.);
  b = 1. - exp(-b);                                   // suave: nunca satura de golpe
  vec2 d = vUv - .5; float r = dot(d, d) * 2.;        // 0 al centro, 1 en las esquinas
  float v = 1. - vineta * smoothstep(.12, 1.05, r);
  float n = h(gl_FragCoord.xy + semilla);
  gl_FragColor = vec4(b * v, v * (1. - grano * n));  // resultado = b + fondo·alfa
}`;

const NIVELES = {
  2: { escala: .5, pasos: 5, grano: .035 },
  1: { escala: .25, pasos: 4, grano: 0 },
};

export function crearPost(renderer, opciones = {}) {
  const ajustes = { fuerza: 1.1, umbral: .62, rodilla: .25, vineta: .32, ...opciones };
  const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ext = renderer.extensions;
  const tipo = (ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float')) ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const forzado = new URLSearchParams(location.search).get('post');
  let nivel = forzado !== null ? Math.max(0, Math.min(2, +forzado || 0)) : 2;
  let listo = false, calentando = false, llamadas = 0, desde = 0;

  // triángulo que cubre la pantalla
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const tri = new THREE.Mesh(geo, null); tri.frustumCulled = false;
  const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const shader = (frag, uniforms, extra = {}) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, ...extra });
  const matAbajo = shader(ABAJO, { tMapa: { value: null }, texel: { value: new THREE.Vector2() }, umbral: { value: 0 }, rodilla: { value: 0 }, primera: { value: 0 } });
  const matArriba = shader(ARRIBA, { tMapa: { value: null }, texel: { value: new THREE.Vector2() } },
    { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
  const matFinal = shader(FINAL, { tMapa: { value: null }, fuerza: { value: 0 }, vineta: { value: 0 }, grano: { value: 0 }, semilla: { value: 0 }, conBrillo: { value: 1 } },
    { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor, transparent: true });

  const rt = (w, h, prof = false) => new THREE.WebGLRenderTarget(w, h, { type: tipo, depthBuffer: prof, stencilBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  let sel = null, mips = [];
  const tam = new THREE.Vector2();
  function preparar() {
    sel?.dispose(); mips.forEach(m => m.dispose()); sel = null; mips = [];
    if (nivel === 0) return;
    const { escala, pasos } = NIVELES[nivel];
    renderer.getDrawingBufferSize(tam);
    let w = Math.max(8, Math.round(tam.x * escala)), h = Math.max(8, Math.round(tam.y * escala));
    sel = rt(w, h, true);
    for (let i = 0; i < pasos && Math.min(w, h) > 12; i++) { w = Math.max(4, w >> 1); h = Math.max(4, h >> 1); mips.push(rt(w, h)); }
    matFinal.uniforms.grano.value = NIVELES[nivel].grano;
  }

  // ---- pasada selectiva: lo que no brilla se dibuja negro (tapa), lo transparente que no brilla se oculta ----
  const negros = new Map();
  function negro(o, m) { // uno por variante para que cada material negro use siempre el mismo programa
    const at = m.alphaTest || 0, inst = !!o.isInstancedMesh, clave = `${m.side}|${at}|${at && m.map ? m.map.id : ''}|${inst}`;
    let n = negros.get(clave);
    if (!n) { n = new THREE.MeshBasicMaterial({ color: 0x000000, side: m.side, alphaTest: at, map: at ? m.map : null, fog: false }); negros.set(clave, n); }
    return n;
  }
  const cambiados = [], ocultos = [], arenaLista = new WeakSet(), arenaNueva = [];
  let sustitutos = null; // durante el calentamiento: copias livianas de lo que dibuja la pasada de bloom
  const sustituto = (o, m) => {
    const s = o.isInstancedMesh ? new THREE.InstancedMesh(o.geometry, m, 1) : o.isPoints ? new THREE.Points(o.geometry, m) : new THREE.Mesh(o.geometry, m);
    s.frustumCulled = false; sustitutos.add(s);
  };
  function ocultar(o) { o.visible = false; ocultos.push(o); }
  function marcar(o) {
    if (!o.visible) return;
    if (o.userData.brilla) { if (sustitutos) sustituto(o, o.material); }
    else if (o.isPoints && o.geometry.getAttribute('alfa')) {
      // arena: entra al bloom recién cuando su shader ya está compilado para esta pasada (sin tirones)
      if (!arenaLista.has(o)) { ocultar(o); if (!arenaNueva.includes(o)) arenaNueva.push(o); }
    } else if (o.isMesh) {
      const m = o.material;
      if (Array.isArray(m) || (m.transparent && !m.alphaTest) || m.blending === THREE.AdditiveBlending) ocultar(o);
      else { const n = negro(o, m); cambiados.push(o, m); o.material = n; if (sustitutos) sustituto(o, n); }
    } else if (o.isSprite || o.isPoints || o.isLine) ocultar(o);
    for (const h of o.children) marcar(h);
  }
  function aislar(escena) {
    const fondo = escena.background; escena.background = null;
    for (const h of escena.children) marcar(h);
    return () => {
      for (let i = 0; i < cambiados.length; i += 2) cambiados[i].material = cambiados[i + 1];
      for (const o of ocultos) o.visible = true;
      cambiados.length = ocultos.length = 0; escena.background = fondo;
    };
  }
  function pasada(mat, destino) { tri.material = mat; renderer.setRenderTarget(destino); renderer.render(tri, ortho); }

  // compila en segundo plano las variantes que usa el bloom (sin trabar la carga ni la animación).
  // Se compilan copias livianas (no la escena entera: three compilaría también lo oculto).
  function calentar(escena, camara) {
    calentando = true;
    const previo = renderer.getRenderTarget(), cadena = new THREE.Scene(), final = new THREE.Scene();
    sustitutos = new THREE.Scene(); aislar(escena)(); arenaNueva.length = 0;
    renderer.setRenderTarget(sel); const espera = [renderer.compileAsync(sustitutos, camara, escena)];
    sustitutos = cadena; sustituto(tri, matAbajo); sustituto(tri, matArriba); espera.push(renderer.compileAsync(cadena, ortho, cadena));
    sustitutos = final; sustituto(tri, matFinal); sustitutos = null;
    renderer.setRenderTarget(null); espera.push(renderer.compileAsync(final, ortho, final));
    renderer.setRenderTarget(previo);
    Promise.all(espera).catch(() => {}).then(() => { listo = true; desde = v.inicio = performance.now(); });
  }
  function calentarArena(escena, camara) {
    for (const o of arenaNueva.splice(0)) {
      sustitutos = new THREE.Scene(); sustituto(o, o.material); const s = sustitutos; sustitutos = null;
      renderer.compileAsync(s, camara, escena).catch(() => {}).then(() => arenaLista.add(o));
    }
  }

  function brillo(escena, camara) {
    matAbajo.uniforms.umbral.value = ajustes.umbral; matAbajo.uniforms.rodilla.value = ajustes.rodilla;
    const sombras = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false;
    const volver = aislar(escena);
    renderer.setRenderTarget(sel); renderer.setClearColor(0x000000, 1); renderer.render(escena, camara);
    volver(); renderer.shadowMap.autoUpdate = sombras;
    if (arenaNueva.length) calentarArena(escena, camara);

    // cadena de mips: bajar (13 muestras) y volver a subir sumando (tienda 3×3)
    const auto = renderer.autoClear; renderer.autoClear = false;
    let fuente = sel;
    mips.forEach((m, i) => {
      matAbajo.uniforms.tMapa.value = fuente.texture; matAbajo.uniforms.texel.value.set(1 / fuente.width, 1 / fuente.height);
      matAbajo.uniforms.primera.value = i === 0 ? 1 : 0; pasada(matAbajo, m); fuente = m;
    });
    for (let i = mips.length - 1; i > 0; i--) {
      const de = mips[i]; matArriba.uniforms.tMapa.value = de.texture; matArriba.uniforms.texel.value.set(1 / de.width, 1 / de.height);
      pasada(matArriba, mips[i - 1]);
    }
    renderer.autoClear = auto;
  }

  // ---- vigilante de fps: cuenta solo cuadros normales (ignora pestaña oculta, pausas y compilaciones) ----
  const v = { ultimo: 0, inicio: Infinity, cuadros: 0, tiempo: 0 };
  const estado = { get nivel() { return nivel; }, get listo() { return listo; }, fps: 0 };
  window.__post = estado; // para revisar desde la consola
  function vigilar(ahora) {
    const dt = ahora - (v.ultimo || ahora); v.ultimo = ahora;
    if (forzado !== null || nivel === 0 || !listo || document.hidden || dt > 250 || ahora - v.inicio < 1500) { v.cuadros = v.tiempo = 0; return; }
    v.cuadros++; v.tiempo += dt;
    if (v.tiempo < 2000) return;
    const fps = v.cuadros * 1000 / v.tiempo; v.cuadros = v.tiempo = 0; estado.fps = Math.round(fps);
    if (fps < 45) { nivel--; preparar(); v.inicio = ahora; }
  }

  preparar();
  let semilla = 0;
  return {
    ajustes, estado,
    tamano: preparar,
    render(escena, camara) {
      vigilar(performance.now());
      const activo = nivel > 0 && listo;
      // espera unos cuadros para no competir con la compilación de la escena al cargar
      if (nivel > 0 && !listo && !calentando && ++llamadas > 4) calentar(escena, camara);
      if (activo) brillo(escena, camara);
      renderer.setRenderTarget(null);
      renderer.render(escena, camara);
      if (activo) {
        const u = matFinal.uniforms;
        const entra = Math.min(1, (performance.now() - desde) / 800); // aparece suave, sin salto
        u.tMapa.value = mips.length ? mips[0].texture : sel.texture; u.fuerza.value = ajustes.fuerza * entra; u.vineta.value = ajustes.vineta * entra;
        u.grano.value = NIVELES[nivel].grano * entra;
        u.semilla.value = quieto ? 0 : (semilla = (semilla + 97.13) % 4096);
        const auto = renderer.autoClear; renderer.autoClear = false;
        tri.material = matFinal; renderer.render(tri, ortho);
        renderer.autoClear = auto;
      }
    },
  };
}
