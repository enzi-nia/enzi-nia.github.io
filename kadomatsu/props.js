import * as T from 'three';
import { mergeGeometries } from './vendor/BufferGeometryUtils.js';
export const R = .17, L = 2.4, NODES = [.2, .64, 1.08, 1.5, 1.93];
export const rnd = (a = 1, b) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);
const V = (x, y, z) => new T.Vector3(x, y, z);

export function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = T.SRGBColorSpace; return t;
}
// ---- 竹 ----
function drawBamboo(g, w, h) {
  const gr = g.createLinearGradient(0, 0, w, 0);
  [['0', '#5f8b31'], ['.25', '#6f9a3a'], ['.5', '#547f2c'], ['.75', '#7da345'], ['1', '#5f8b31']].forEach(a => gr.addColorStop(+a[0], a[1]));
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 900; i++) { g.fillStyle = Math.random() < .5 ? `rgba(30,60,12,${rnd(.10)})` : `rgba(205,220,130,${rnd(.11)})`; g.fillRect(rnd(w), rnd(-h * .2, h), rnd(.5, 2.2), rnd(60, h * .6)); }
  for (let i = 0; i < 70; i++) { g.fillStyle = `rgba(60,48,20,${rnd(.05, .28)})`; const s = rnd(.6, 2.4); g.beginPath(); g.ellipse(rnd(w), rnd(h), s, s * rnd(1, 4), 0, 0, 7); g.fill(); }
  for (const n of NODES) {
    const y = h - n / L * h, p = h / L;
    let q = g.createLinearGradient(0, y, 0, y + .17 * p); q.addColorStop(0, 'rgba(232,240,220,.78)'); q.addColorStop(.25, 'rgba(225,235,210,.4)'); q.addColorStop(1, 'rgba(225,235,210,0)');
    g.fillStyle = q; g.fillRect(0, y, w, .17 * p); // 節の下の白い粉
    q = g.createLinearGradient(0, y - .13 * p, 0, y); q.addColorStop(0, 'rgba(40,66,20,0)'); q.addColorStop(1, 'rgba(40,66,20,.35)'); g.fillStyle = q; g.fillRect(0, y - .13 * p, w, .13 * p);
    g.fillStyle = 'rgba(66,52,24,.85)'; for (let x = 0; x < w; x += 2) g.fillRect(x, y - 1 + Math.sin(x * .3) * .7, 2, rnd(2, 4.5));
    g.fillStyle = 'rgba(190,200,120,.8)'; g.fillRect(0, y - 8, w, 3);
  }
}
const tex = canvasTex(512, 1024, drawBamboo);
const rough = canvasTex(128, 256, (g, w, h) => { g.fillStyle = '#777'; g.fillRect(0, 0, w, h); for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(${Math.random() < .5 ? '255,255,255' : '0,0,0'},.09)`; g.fillRect(rnd(w), rnd(-60, h), rnd(1, 3), rnd(30, 200)); } }, false);
export const bambooMat = new T.MeshPhysicalMaterial({ map: tex, roughnessMap: rough, bumpMap: rough, bumpScale: .6, roughness: .85, clearcoat: .5, clearcoatRoughness: .28 });
const fibre = canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(150,110,50,${rnd(.1, .4)})`; g.beginPath(); g.arc(rnd(w), rnd(h), rnd(.4, 1.3), 0, 7); g.fill(); } });
const capMat = new T.MeshStandardMaterial({ map: fibre, vertexColors: true, roughness: .7, side: T.DoubleSide });
export const RAD = y => { let r = R * (1.02 - .02 * y); for (const n of NODES) { const d = y - n; r += .0095 * Math.exp(-((d / .013) ** 2)) + .0065 * Math.exp(-(((d + .032) / .013) ** 2)) - .003 * Math.exp(-(((d + .015) / .008) ** 2)); } return r; };
const YS = (() => { const a = []; for (let i = 0; i <= 70; i++) a.push(i / 70 * L); for (const n of NODES) for (let j = -5; j <= 3; j++) a.push(n + j * .009); return a.sort((x, y) => x - y); })();
const geo = (p, n, u, c, ix) => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(u, 2)); if (c) g.setAttribute('color', new T.Float32BufferAttribute(c, 3)); g.setIndex(ix); return g; };
const NT = 48;
/** 平面 y=h+s*x-k*z で切った竹の、下側(low)または上側の立体を作る */
export function bamboo(h, s, k, low = true) {
  const top = (x, z) => h + s * x - k * z, G = new T.Group();
  { const p = [], n = [], u = [], ix = [];
    for (const y0 of YS) for (let j = 0; j <= NT; j++) {
      const a = j / NT * Math.PI * 2, c = Math.cos(a), d = Math.sin(a), lim = Math.min(L, top(c * R, d * R)), y = low ? Math.min(y0, lim) : Math.max(y0, lim), r = RAD(y);
      p.push(c * r, y, d * r); const sl = (RAD(y + .003) - RAD(y - .003)) / .006, q = Math.hypot(1, sl); n.push(c / q, -sl / q, d / q); u.push(j / NT, y / L); }
    const w = NT + 1; for (let i = 0; i < YS.length - 1; i++) for (let j = 0; j < NT; j++) { const a = i * w + j; ix.push(a, a + w, a + 1, a + 1, a + w, a + w + 1); }
    const m = new T.Mesh(geo(p, n, u, null, ix), bambooMat); m.castShadow = m.receiveShadow = true; G.add(m); }
  const parts = [], ring = (rs, cs, yf, nm) => { const p = [], n = [], u = [], c = [], ix = [], w = NT + 1;
    rs.forEach((r, i) => { for (let j = 0; j <= NT; j++) { const a = j / NT * Math.PI * 2, x = Math.cos(a) * r, z = Math.sin(a) * r; p.push(x, yf(x, z, i), z); const N = nm(x, z); n.push(N.x, N.y, N.z); u.push(x / R / 2 + .5, z / R / 2 + .5); const C = new T.Color(cs[i]); c.push(C.r, C.g, C.b); } });
    for (let i = 0; i < rs.length - 1; i++) for (let j = 0; j < NT; j++) { const a = i * w + j; ix.push(a, a + 1, a + w, a + 1, a + w + 1, a + w); } parts.push(geo(p, n, u, c, ix)); };
  const r0 = R * .72, sg = low ? 1 : -1, end = (yf, nm, dir) => { // 切り口・内壁・節の膜
    ring([RAD(h) + .001, R * .985, R * .95, r0], ['#5d8a33', '#a9b765', '#f3e6b4', '#fff3cf'], yf, nm);
    let lo = 9, hi = -9; for (let j = 0; j < 16; j++) { const v = yf(Math.cos(j) * r0, Math.sin(j) * r0); lo = Math.min(lo, v); hi = Math.max(hi, v); }
    const nd = dir < 0 ? [...NODES].reverse().find(v => v < lo - .03) : NODES.find(v => v > hi + .03), fl = nd !== undefined && Math.abs(nd - (dir < 0 ? lo : hi)) < .3 ? nd : dir < 0 ? lo - .3 : hi + .3;
    ring([r0, r0 * .995], ['#a8854a', '#140c04'], (x, z, i) => i ? fl : yf(x, z), (x, z) => V(-x, 0, -z).normalize());
    ring([r0, r0 * .5, .001], ['#0f0902', '#2a1d0b', '#3a2a12'], () => fl, () => V(0, -dir, 0)); };
  end((x, z) => Math.min(L, top(x, z)), () => V(-s, 1, k).normalize().multiplyScalar(sg), low ? -1 : 1);
  if (low) end(() => 0, () => V(0, -1, 0), 1); else end(() => L, () => V(0, 1, 0), -1);
  const m = new T.Mesh(mergeGeometries(parts), capMat); m.castShadow = true; G.add(m); return G;
}
// ---- 笹の葉 ----
const leafMat = new T.MeshStandardMaterial({ color: '#4f8a2c', roughness: .55, side: T.DoubleSide });
function leaf(l, w) { const p = [], n = [], u = [], ix = []; for (let i = 0; i <= 8; i++) { const t = i / 8, q = w * Math.sin(Math.PI * Math.pow(t, .6)) * (1 - t * .3), y = -l * .35 * t * t; for (const e of [-1, 0, 1]) { p.push(e * q, y + (e ? .12 * q : 0), t * l); n.push(e * .3, 1, .3); u.push(e, t); } if (i) for (const e of [0, 1]) { const a = i * 3 - 3 + e; ix.push(a, a + 1, a + 3, a + 1, a + 4, a + 3); } } return geo(p, n, u, null, ix); }
export function sasa(n = 7) { const g = []; for (let i = 0; i < n; i++) { const q = leaf(rnd(.3, .5), rnd(.022, .034)), a = rnd(6.28); q.rotateX(rnd(-.7, .5)); q.rotateY(a); q.translate(Math.sin(a) * R, rnd(-.1, .1), Math.cos(a) * R); g.push(q); } const m = new T.Mesh(mergeGeometries(g), leafMat); m.castShadow = true; return m; }
// ---- 縄 ----
export function rope(rad, th, color = '#c9a662', tilt = 0) {
  const g = []; for (let s = 0; s < 3; s++) { const N = 150, tw = Math.round(rad * 60), pts = []; for (let i = 0; i < N; i++) { const a = i / N * 6.2832, b = a * tw + s * 2.094, r = rad + Math.cos(b) * th * .55; pts.push(V(Math.cos(a) * r, Math.sin(b) * th * .55 + tilt * Math.cos(a) * r, Math.sin(a) * r)); } g.push(new T.TubeGeometry(new T.CatmullRomCurve3(pts, true), 220, th * .6, 6, true)); }
  const m = new T.Mesh(mergeGeometries(g), new T.MeshStandardMaterial({ color, roughness: .85 })); m.castShadow = true; return m;
}
/** 斬る目印の赤いひも */
export function cord(h, s) {
  const G = new T.Group(), m = new T.MeshStandardMaterial({ color: '#d8180f', roughness: .5, emissive: '#7a0703' });
  for (const o of [-.018, .018]) { const pts = []; for (let i = 0; i < 40; i++) { const a = i / 40 * 6.2832, r = R + .012; pts.push(V(Math.cos(a) * r, h + o + s * Math.cos(a) * r, Math.sin(a) * r)); } G.add(new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts, true), 60, .015, 7, true), m)); }
  return G;
}
// ---- 門松の飾り ----
const M4 = new T.Matrix4(), Q = new T.Quaternion(), UP = V(0, 1, 0);
export function pot() { // こも巻きの鉢（わらを1本ずつ立てる）
  const G = new T.Group(), H = .62, core = new T.Mesh(new T.CylinderGeometry(.43, .45, H, 40, 1), new T.MeshStandardMaterial({ color: '#6b4d22', roughness: 1 })); core.position.y = H / 2; core.receiveShadow = true; G.add(core);
  const N = 640, im = new T.InstancedMesh(new T.CylinderGeometry(.0075, .0085, 1, 5), new T.MeshStandardMaterial({ roughness: .72 }), N), c = new T.Color();
  for (let i = 0; i < N; i++) { const a = i / N * 6.2832 * 2 + rnd(.02), layer = i % 2, r = .445 + layer * .012 + rnd(.006), h = H + rnd(-.03, .06), dir = V(rnd(-.03, .03) + Math.cos(a) * -.03, 1, rnd(-.03, .03) + Math.sin(a) * -.03).normalize();
    M4.compose(V(Math.cos(a) * r, h / 2, Math.sin(a) * r), Q.setFromUnitVectors(UP, dir), V(1, h, 1)); im.setMatrixAt(i, M4); im.setColorAt(i, c.setHSL(rnd(.105, .13), rnd(.42, .62), rnd(.42, .64))); }
  im.castShadow = im.receiveShadow = true; G.add(im); const soil = new T.Mesh(new T.CircleGeometry(.43, 32), new T.MeshStandardMaterial({ color: '#4c6b2a', roughness: 1 })); soil.rotation.x = -Math.PI / 2; soil.position.y = H - .02; G.add(soil); return G;
}
const needleM = new T.MeshStandardMaterial({ roughness: .6 }), woodM = new T.MeshStandardMaterial({ color: '#5a3d26', roughness: .95 });
/** 満点のときだけ使う、下から金色に変わる竹 */
export const goldU = { value: -1 };
export const goldMat = bambooMat.clone(); goldMat.onBeforeCompile = s => {
  s.uniforms.gk = goldU; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float gk;float gm;')
    .replace('#include <color_fragment>', '#include <color_fragment>\ngm=smoothstep(gk+.02,gk-.06,vMapUv.y);float lum=dot(diffuseColor.rgb,vec3(.3,.6,.1));diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.,.66,.2)*(.55+lum*1.7),gm);')
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.27,gm);')
    .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor=mix(metalnessFactor,.82,gm);')
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vec3(1.,.56,.12)*(.1*gm+3.*gm*smoothstep(gk-.1,gk,vMapUv.y));'); };
export function koban() { // 小判
  const g = new T.CylinderGeometry(1, 1, .16, 20); g.scale(.052, .05, .085); const t = canvasTex(128, 128, (c, w) => { c.fillStyle = '#ffce4a'; c.fillRect(0, 0, w, w); c.strokeStyle = '#a8690c'; c.lineWidth = 3; for (let y = 12; y < w; y += 11) { c.beginPath(); c.moveTo(18, y); c.lineTo(w - 18, y); c.stroke(); } c.fillStyle = '#ffce4a'; c.fillRect(48, 34, 32, 60); c.strokeRect(48, 34, 32, 60); });
  return [g, new T.MeshStandardMaterial({ map: t, metalness: .75, roughness: .28, emissive: '#7a4300', emissiveIntensity: .5 })];
}
export function pine(size = 1, sad = false) { // 若松の枝。原点が根元、+Yへ伸びる
  const G = new T.Group(), tufts = [], g = []; const stem = (a, b, r) => { const t = new T.TubeGeometry(new T.CatmullRomCurve3([a, a.clone().lerp(b, .5).add(V(rnd(-.02, .02), 0, rnd(-.02, .02))), b]), 6, r, 6); g.push(t); };
  const top = V(rnd(-.04, .04), .42, 0); stem(V(0, 0, 0), top, .011); tufts.push([top, V(0, 1, 0), 1]);
  const n = sad ? 1 : 4; for (let i = 0; i < n; i++) { const a = i / n * 6.283 + rnd(.8), y = .14 + i * .055, b = V(Math.cos(a) * .13, y + .13, Math.sin(a) * .13); stem(V(0, y, 0), b, .007); tufts.push([b, V(Math.cos(a) * .6, 1, Math.sin(a) * .6).normalize(), .85]); }
  const w = new T.Mesh(mergeGeometries(g), woodM); w.castShadow = true; G.add(w);
  const K = sad ? 26 : 74, im = new T.InstancedMesh(new T.ConeGeometry(.0042, 1, 4), needleM, tufts.length * K), c = new T.Color(); let i = 0;
  for (const [p, d, s] of tufts) for (let j = 0; j < K; j++) { const t = rnd(), v = d.clone().multiplyScalar(rnd(.25, 1.1)).add(V(rnd(-1, 1), rnd(-.25, .7), rnd(-1, 1)).normalize().multiplyScalar(.75)).normalize(), l = rnd(.13, .2) * s, o = p.clone().addScaledVector(d, -.13 * t);
    M4.compose(o.addScaledVector(v, l / 2), Q.setFromUnitVectors(UP, v), V(1, l, 1)); im.setMatrixAt(i, M4); im.setColorAt(i++, sad ? c.setHSL(rnd(.1, .16), .5, rnd(.25, .4)) : c.setHSL(rnd(.27, .36), rnd(.45, .65), rnd(.13, .3))); }
  im.castShadow = true; G.add(im); G.scale.setScalar(size); return G;
}
export function ume(color = '#e8436b') { // 梅の枝
  const G = new T.Group(), g = [], pts = [V(0, 0, 0), V(.05, .2, .02), V(-.02, .4, .03), V(.07, .62, .02), V(.05, .82, .04)], cv = new T.CatmullRomCurve3(pts); g.push(new T.TubeGeometry(cv, 24, .011, 6));
  const fl = []; for (let i = 0; i < 9; i++) { const p = cv.getPoint(.3 + i * .078), a = rnd(6.28), q = p.clone().add(V(Math.cos(a) * .06, .03, Math.abs(Math.sin(a)) * .07)); g.push(new T.TubeGeometry(new T.LineCurve3(p, q), 2, .005, 5)); fl.push(q); }
  G.add(new T.Mesh(mergeGeometries(g), woodM));
  const pet = [], ye = [], o = new T.Object3D(); for (const q of fl) { o.position.copy(q); o.lookAt(q.x * 2 + rnd(-.3, .3), q.y + rnd(.2), q.z + .6); o.scale.setScalar(rnd(.8, 1.15)); o.updateMatrix(); for (let k = 0; k < 5; k++) { const s = new T.SphereGeometry(.026, 10, 8); s.scale(1, 1, .38); s.rotateX(-.45); s.translate(0, .029, 0); s.rotateZ(k * 1.2566); s.applyMatrix4(o.matrix); pet.push(s); } for (let k = 0; k < 7; k++) { const s = new T.SphereGeometry(.0042, 5, 4), a = k * .9; s.translate(Math.cos(a) * .011, Math.sin(a) * .011, .02); s.applyMatrix4(o.matrix); ye.push(s); } }
  const m = new T.Mesh(mergeGeometries(pet), new T.MeshStandardMaterial({ color, roughness: .55 })); m.castShadow = true; G.add(m, new T.Mesh(mergeGeometries(ye), new T.MeshStandardMaterial({ color: '#ffd54a', roughness: .5 }))); return G;
}
export function nanten() { // 南天の実
  const G = new T.Group(), g = [], b = [], lv = []; g.push(new T.TubeGeometry(new T.LineCurve3(V(0, 0, 0), V(0, .34, .02)), 4, .008, 6));
  for (let i = 0; i < 26; i++) { const a = i * 2.4, t = i / 26, r = .085 * (1 - t * .75), p = V(Math.cos(a) * r, .26 + t * .2, .02 + Math.sin(a) * r); g.push(new T.TubeGeometry(new T.LineCurve3(V(0, .22 + t * .17, .02), p), 1, .003, 4)); const s = new T.SphereGeometry(rnd(.019, .024), 12, 9); s.translate(p.x, p.y, p.z); b.push(s); }
  for (let i = 0; i < 7; i++) { const q = leaf(.17, .024); q.rotateX(-.5); q.rotateY(i * .9); q.translate(0, .14 + rnd(.08), 0); lv.push(q); }
  const m = new T.Mesh(mergeGeometries(b), new T.MeshPhysicalMaterial({ color: '#d1130d', roughness: .25, clearcoat: 1, clearcoatRoughness: .1 })); m.castShadow = true;
  G.add(new T.Mesh(mergeGeometries(g), woodM), m, new T.Mesh(mergeGeometries(lv), leafMat)); return G;
}
let fanTex;
export function fan() { // 金の扇
  const N = 18, p = [], u = [], ix = [], r0 = .07, r1 = .34; for (let i = 0; i <= N; i++) { const a = (i / N - .5) * 2.35, z = i % 2 ? .018 : 0; for (const r of [r0, r1]) { p.push(Math.sin(a) * r, Math.cos(a) * r, z); u.push(i / N, r === r0 ? 0 : 1); } if (i) { const a = i * 2 - 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
  let g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(u, 2)); g.setIndex(ix); g = g.toNonIndexed(); g.computeVertexNormals();
  const t = fanTex ??= canvasTex(512, 256, (c, w, h) => { c.fillStyle = '#f2c552'; c.fillRect(0, 0, w, h); for (let i = 0; i < 300; i++) { c.fillStyle = `rgba(255,245,190,${rnd(.35)})`; c.fillRect(rnd(w), rnd(h), rnd(3, 14), rnd(3, 14)); } c.fillStyle = '#c8281e'; c.beginPath(); c.ellipse(w / 2, h * .42, 74, 74, 0, 0, 7); c.fill(); c.fillRect(0, 0, w, 14); });
  const m = new T.Mesh(g, new T.MeshStandardMaterial({ map: t, metalness: .45, roughness: .35, side: T.DoubleSide })); m.castShadow = true; return m;
}
export function mizuhiki() { // 紅白金の水引
  const G = new T.Group(), cs = ['#d01c14', '#f7f3ea', '#e2ae35', '#f7f3ea', '#d01c14']; cs.forEach((c, i) => { const o = (i - 2) * .013, g = []; for (const s of [-1, 1]) { g.push(new T.TubeGeometry(new T.CatmullRomCurve3([V(0, o, 0), V(s * .1, .08 + o, .03), V(s * .2, .04 + o * 1.6, .02), V(s * .13, -.045 + o, .03), V(0, o * .6, .02)]), 26, .0062, 6)); g.push(new T.TubeGeometry(new T.CatmullRomCurve3([V(0, o, .01), V(s * .08, -.1 + o * .5, .03), V(s * (.15 + o), -.23, .02)]), 16, .0062, 6)); } const m = new T.Mesh(mergeGeometries(g), new T.MeshStandardMaterial({ color: c, roughness: .3, metalness: i === 2 ? .8 : 0 })); m.castShadow = true; G.add(m); }); return G;
}
export function crane() { // 折り鶴
  const f = (a, m) => { let g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(a, 3)); g.computeVertexNormals(); return new T.Mesh(g, m); };
  const m = new T.MeshStandardMaterial({ color: '#fff', roughness: .7, side: T.DoubleSide }), r = new T.MeshStandardMaterial({ color: '#d8281e', roughness: .7, side: T.DoubleSide }), G = new T.Group();
  G.add(f([-.05, 0, 0, .1, -.06, .03, .1, 0, 0, .1, 0, 0, .1, -.06, -.03, -.05, 0, 0, .1, 0, 0, .3, .17, .01, .14, -.04, 0, -.05, 0, 0, -.24, .15, 0, 0, -.04, 0], m), f([.3, .17, .01, .37, .12, 0, .285, .15, 0], r));
  G.wings = [1, -1].map(s => { const w = f([-.05, 0, 0, .13, 0, 0, .02, .02, s * .32], m); G.add(w); return w; }); return G;
}
// ---- 遠景：鳥居と灯籠 ----
export function torii() {
  const G = new T.Group(), red = new T.MeshStandardMaterial({ color: '#c5260f', roughness: .5 }), blk = new T.MeshStandardMaterial({ color: '#1f1b1a', roughness: .6 }), wh = new T.MeshStandardMaterial({ color: '#f2f6fb', roughness: 1 });
  const add = (g, m, x, y, z = 0, rz = 0) => { const o = new T.Mesh(g, m); o.position.set(x, y, z); o.rotation.z = rz; G.add(o); };
  for (const s of [-1, 1]) { add(new T.CylinderGeometry(.24, .29, 5.6, 24), red, s * 2.2, 2.8, 0, s * .03); add(new T.CylinderGeometry(.33, .36, .5, 24), blk, s * 2.27, .25); add(new T.BoxGeometry(.2, .5, .3), red, 0, 4.72); }
  add(new T.BoxGeometry(5.7, .34, .3), red, 0, 4.3);
  const beam = (w, h, d, lift) => { const g = new T.BoxGeometry(w, h, d, 30, 1, 1), p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + lift * Math.pow(Math.abs(p.getX(i)) / (w / 2), 2.6)); g.computeVertexNormals(); return g; };
  add(beam(6.7, .34, .42, .3), red, 0, 5.15); add(beam(7.2, .2, .62, .34), blk, 0, 5.42); add(beam(7.25, .13, .66, .34), wh, 0, 5.58);
  const straw = new T.MeshStandardMaterial({ color: '#d9bb77', roughness: 1 }), pts = [], N = 30; for (let i = 0; i <= N; i++) { const t = i / N * 2 - 1; pts.push(V(t * 2.05, 3.62 + t * t * .38, .32)); }
  add(new T.TubeGeometry(new T.CatmullRomCurve3(pts), 60, .12, 10), straw, 0, 0); for (const x of [-1.2, -.4, .4, 1.2]) for (let k = 0; k < 4; k++) add(new T.BoxGeometry(.2, .2, .01), wh, x + (k % 2) * .11, 3.42 - k * .19, .36, .5); return G;
}
export function toro() { const G = new T.Group(), st = new T.MeshStandardMaterial({ color: '#8d9094', roughness: 1 }), wh = new T.MeshStandardMaterial({ color: '#f2f6fb', roughness: 1 }), gl = new T.MeshBasicMaterial({ color: new T.Color(9, 4.2, 1.2) }); const a = (g, m, y) => { const o = new T.Mesh(g, m); o.position.y = y; G.add(o); };
  a(new T.CylinderGeometry(.4, .5, .3, 6), st, .15); a(new T.CylinderGeometry(.17, .2, 1.1, 16), st, .8); a(new T.CylinderGeometry(.42, .25, .2, 6), st, 1.42); a(new T.CylinderGeometry(.25, .25, .42, 6), gl, 1.72); for (let i = 0; i < 6; i++) { const o = new T.Mesh(new T.BoxGeometry(.08, .44, .08), st); o.position.set(Math.cos(i * 1.047) * .27, 1.72, Math.sin(i * 1.047) * .27); G.add(o); } a(new T.CylinderGeometry(.14, .62, .3, 6), st, 2.08); a(new T.CylinderGeometry(.12, .6, .2, 12), wh, 2.23); a(new T.SphereGeometry(.13, 14, 10), wh, 2.4); return G; }
