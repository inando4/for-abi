// Detalles baratos de la sala: letreros de salida, portavasos y sombras de contacto de los personajes.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { letreroSalida } from './texturas.js';

// Puerta oscura con su letrero verde encima. `pos` = centro de la base de la puerta, `giro` = rotación en Y.
export function salidas(escena, lista) {
  const mapa = letreroSalida();
  // toneMapped: false → comparte programa con la pantalla y el afiche (no compila uno nuevo)
  const matLetrero = new THREE.MeshBasicMaterial({ map: mapa, color: new THREE.Color(.5, .5, .5), toneMapped: false });
  const matCaja = new THREE.MeshStandardMaterial({ color: '#1b1416', roughness: .6, metalness: .3 });
  const matPuerta = new THREE.MeshStandardMaterial({ color: '#160a0d', roughness: .85 });
  const matMarco = new THREE.MeshStandardMaterial({ color: '#2a1a16', roughness: .5, metalness: .4 });
  const gLetrero = new THREE.PlaneGeometry(.56, .21), gCaja = new THREE.BoxGeometry(.62, .26, .07);
  const gPuerta = new THREE.PlaneGeometry(1.1, 2.15), gMarco = new THREE.PlaneGeometry(1.22, 2.22);
  const letreros = [];
  for (const { pos, giro = 0 } of lista) {
    const g = new THREE.Group(); g.position.set(...pos); g.rotation.y = giro; escena.add(g);
    const marco = new THREE.Mesh(gMarco, matMarco); marco.position.set(0, 1.11, .005);
    const puerta = new THREE.Mesh(gPuerta, matPuerta); puerta.position.set(0, 1.075, .012);
    const caja = new THREE.Mesh(gCaja, matCaja); caja.position.set(0, 2.5, .035);
    const letrero = new THREE.Mesh(gLetrero, matLetrero); letrero.position.set(0, 2.5, .072); letrero.userData.brilla = true;
    g.add(marco, puerta, caja, letrero); letreros.push(letrero);
  }
  return letreros;
}

// Portavasos en la punta delantera de un apoyabrazos (mismo sistema de coordenadas que la geometría del brazo).
export function portavasos() {
  const aro = new THREE.CylinderGeometry(.052, .044, .075, 14, 1, true).translate(0, .64, -.25);
  const fondo = new THREE.CircleGeometry(.044, 14).rotateX(-Math.PI / 2).translate(0, .605, -.25);
  const soporte = new THREE.BoxGeometry(.04, .02, .06).translate(0, .66, -.2);
  return [aro, fondo, soporte];
}

// ---------- Sombras de contacto ----------
// Mapa de profundidad propio, visto desde una luz imaginaria, con SOLO lo que tenga castShadow (los personajes).
// Una "capa receptora" (copia transparente de las butacas y brazos cercanos) oscurece donde cae esa sombra.
// No agrega luces a la escena, así que no encarece ningún otro shader.
const CAPA = 7;
const VERT_SOMBRA = /* glsl */`
uniform mat4 matLuz; varying vec4 vLuz; varying vec3 vNormal;
void main(){ vec4 p = modelMatrix * vec4(position, 1.); vLuz = matLuz * p; vNormal = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * p; }`;
const FRAG_SOMBRA = /* glsl */`
uniform sampler2DShadow prof; uniform vec3 haciaLuz; uniform float fuerza, radio, sesgo; varying vec4 vLuz; varying vec3 vNormal;
void main(){
  vec3 p = vLuz.xyz / vLuz.w * .5 + .5;
  if (p.x < 0. || p.x > 1. || p.y < 0. || p.y > 1. || p.z > 1.) discard;
  float z = p.z - sesgo, s = 0.;
  s += texture(prof, vec3(p.xy, z));
  s += texture(prof, vec3(p.xy + vec2(-.7, -1.) * radio, z)); s += texture(prof, vec3(p.xy + vec2(1., -.7) * radio, z));
  s += texture(prof, vec3(p.xy + vec2(.7, 1.) * radio, z));   s += texture(prof, vec3(p.xy + vec2(-1., .7) * radio, z));
  s += texture(prof, vec3(p.xy + vec2(-2., .3) * radio, z));  s += texture(prof, vec3(p.xy + vec2(2., -.3) * radio, z));
  s += texture(prof, vec3(p.xy + vec2(.3, 2.) * radio, z));   s += texture(prof, vec3(p.xy + vec2(-.3, -2.) * radio, z));
  float sombra = 1. - s / 9.;                                          // 1 = tapado por un personaje
  float cara = smoothstep(0., .35, dot(normalize(vNormal), haciaLuz)); // solo lo que mira hacia la luz
  gl_FragColor = vec4(0., 0., 0., sombra * cara * fuerza);
}`;

// objetivo: centro de los personajes; desde: vector hacia la luz imaginaria; receptores: geometrías ya en coordenadas de mundo.
export function sombrasDeContacto(renderer, escena, { objetivo, desde, receptores, tam = 1.1, mapa = 1024 }) {
  const cam = new THREE.OrthographicCamera(-tam, tam, tam, -tam, .2, desde.length() + 2.5);
  cam.position.copy(objetivo).add(desde); cam.lookAt(objetivo); cam.updateMatrixWorld(); cam.layers.set(CAPA);
  const rt = new THREE.WebGLRenderTarget(mapa, mapa, { depthBuffer: true, depthTexture: new THREE.DepthTexture(mapa, mapa) });
  rt.depthTexture.compareFunction = THREE.LessEqualCompare; rt.depthTexture.minFilter = rt.depthTexture.magFilter = THREE.LinearFilter;
  const soloProf = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });

  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT_SOMBRA, fragmentShader: FRAG_SOMBRA, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    uniforms: {
      prof: { value: rt.depthTexture }, matLuz: { value: new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse) },
      haciaLuz: { value: desde.clone().normalize() }, fuerza: { value: 0 }, radio: { value: 2.2 / mapa }, sesgo: { value: .002 },
    },
  });
  const capa = new THREE.Mesh(mergeGeometries(receptores.map(g => (g.index ? g.toNonIndexed() : g))), mat);
  capa.visible = false; capa.renderOrder = 1; escena.add(capa);

  // compila sus dos shaders en segundo plano poco después de cargar (no en el momento del "sí")
  let cuadros = 0;
  function calentar() {
    const previo = renderer.getRenderTarget(), a = new THREE.Scene(), b = new THREE.Scene();
    a.add(new THREE.Mesh(capa.geometry, mat)); b.add(new THREE.Mesh(new THREE.BoxGeometry(), soloProf));
    renderer.setRenderTarget(null); renderer.compileAsync(a, cam, a).catch(() => {});
    renderer.setRenderTarget(rt); renderer.compileAsync(b, cam, b).catch(() => {});
    renderer.setRenderTarget(previo);
  }

  return {
    capa,
    // llamar una vez por cuadro, antes de dibujar; fuerza 0 = apagado (no cuesta nada)
    cada(fuerza) {
      if (++cuadros === 20) calentar();
      mat.uniforms.fuerza.value = fuerza; capa.visible = false;
      if (fuerza < .002) return;
      // las luces también entran a la capa: así three no recalcula el estado de luces entre pasadas
      let n = 0; escena.traverse(o => { if (o.isLight) o.layers.enable(CAPA); else if (o.isMesh && o.castShadow) { o.layers.enable(CAPA); n++; } });
      if (!n) return;
      const antes = renderer.getRenderTarget(), fondo = escena.background, sobre = escena.overrideMaterial;
      escena.background = null; escena.overrideMaterial = soloProf;
      renderer.setRenderTarget(rt); renderer.clear(false, true, false); renderer.render(escena, cam);
      escena.background = fondo; escena.overrideMaterial = sobre; renderer.setRenderTarget(antes);
      capa.visible = true;
    },
  };
}
