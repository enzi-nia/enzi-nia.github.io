import * as T from 'three';
import { EffectComposer } from './vendor/EffectComposer.js';
import { RenderPass } from './vendor/RenderPass.js';
import { UnrealBloomPass } from './vendor/UnrealBloomPass.js';
import { OutputPass } from './vendor/OutputPass.js';
import * as P from './props.js';
import { sfx, unlock, setMuted, hush } from './sound.js';
const { R, L, rnd } = P;

// ===== 調整する数値はここ =====
const C = {
  lanes: [-.76, 0, .76], ideal: [1.5, 1.93, 1.5],      // 竹の位置と、ひもの高さ
  tilt: 1, depth: 1.25,                              // 理想の傾き(45°)と、切り口を手前へ向ける量
  fall: 1.6, fallMul: .9, fallMin: .75,              // 落ちきるまでの秒数。段ごとに速くなる
  first: [.35, 1.1],                                 // 開始から1本目まで
  gaps: [[.35, .38, .55], [.45, .55, .95], [.2, 1.1, 1.6]], // 次の竹までの間隔 [割合, 最短, 最長]。前の竹を待たない
  hOK: .07, hZero: .9, aOK: 9, aZero: 58,           // 高さ・角度の許容
  pass: 70, slashY: 2.3                              // 次へ進める点。スペースキーで斬る高さ
};
// 公開するときは true にして、公開先のURLを入れる。true にすると「演出テスト」が消え、Xボタンが出る
const RELEASED = true, SHARE_URL = 'https://enzi-nia.github.io/kadomatsu/';
const $ = i => document.getElementById(i), clamp = T.MathUtils.clamp, lerp = T.MathUtils.lerp, V = (x, y, z) => new T.Vector3(x, y, z);
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const store = { get(k, d) { try { return JSON.parse(localStorage['kdm_' + k]) ?? d; } catch { return d; } }, set(k, v) { try { localStorage['kdm_' + k] = JSON.stringify(v); } catch { /* 保存できない環境 */ } } };
const best = store.get('best', { pts: 0, streak: 0 }); let found = store.get('found', []), seen = store.get('seen', false), muted = store.get('mute', false);
const YEAR = new Date(Date.now() + 864e5 * 31).getFullYear(), ETO = '申酉戌亥子丑寅卯辰巳午未'[YEAR % 12];

// ===== 描画の土台 =====
const renderer = new T.WebGLRenderer({ canvas: $('c'), antialias: false, powerPreference: 'high-performance' });
renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = .92;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
const scene = new T.Scene(), cam = new T.PerspectiveCamera(30, 1, .1, 60);
const comp = new EffectComposer(renderer, new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: 4 }));
const bloom = new UnrealBloomPass(new T.Vector2(4, 4), .2, .6, 1.35); { // 1画素でも壊れた値(NaN/無限大)が出ると、にじみの処理で画面全体が真っ黒になる。その画素だけ止める
  const out = new OutputPass(), G = 'vec4 okv(vec4 c){return vec4(c.r>=0.&&c.r<=200.?c.r:(c.r>200.?200.:0.),c.g>=0.&&c.g<=200.?c.g:(c.g>200.?200.:0.),c.b>=0.&&c.b<=200.?c.b:(c.b>200.?200.:0.),1.);}\n';
  for (const m of [bloom.materialHighPassFilter, out.material]) { const s = m.fragmentShader; m.fragmentShader = s.replace('void main()', G + 'void main()').replace('texture2D( tDiffuse, vUv )', 'okv(texture2D( tDiffuse, vUv ))'); if (m.fragmentShader.split('okv(').length !== 3) console.warn('okv'); }
  comp.addPass(new RenderPass(scene, cam)); comp.addPass(bloom); comp.addPass(out); }
const glow = new T.PointLight('#ffb45a', 0, 9, 1.6); glow.position.set(0, 1.9, 2.3); scene.add(glow);
const key = new T.DirectionalLight('#ffe3c2', 2.7); key.position.set(-3.5, 6, 5); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 5; key.shadow.bias = -.0004; key.shadow.normalBias = .012;
Object.assign(key.shadow.camera, { left: -3, right: 3, top: 4.5, bottom: -2.5, near: 1, far: 18 }); key.target.position.y = 1; const rim = new T.DirectionalLight('#ffd9a0', 1.6); rim.position.set(4, 3, -5); scene.add(key, key.target, rim);

const img = async (u, n) => { const i = new Image(), r = await fetch(u); if (!r.ok) throw new Error(u); i.src = URL.createObjectURL(await r.blob()); await i.decode(); $('bar').style.width = n + '%'; return i; };
const [skyI, envI, snN] = await Promise.all([img('./img/sky.jpg', 60), img('./img/env.jpg', 75), img('./img/snow_n.jpg', 95)]);
try { await Promise.race([document.fonts.load('60px "Yuji Boku"', '門松斬り点'), new Promise(r => setTimeout(r, 2500))]); } catch { /* 代替書体で表示 */ }
const texOf = (i, srgb, rep = 1) => { const t = new T.Texture(i); t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(rep, rep); t.anisotropy = 8; if (srgb) t.colorSpace = T.SRGBColorSpace; t.needsUpdate = true; return t; };
const bakeEnv = () => { // 環境光：圧縮したJPGを明るさの幅のある値へ戻す
  const w = envI.width, h = envI.height, c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(envI, 0, 0); const d = g.getImageData(0, 0, w, h).data, f = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, o = ((h - 1 - y) * w + x) * 4; for (let k = 0; k < 3; k++) { const v = Math.pow(d[i + k] / 255, 2.2); f[o + k] = Math.min(30, v / Math.max(.03, 1 - v)); } f[o + 3] = 1; }
  const t = new T.DataTexture(f, w, h, T.RGBAFormat, T.FloatType); t.mapping = T.EquirectangularReflectionMapping; t.needsUpdate = true; const pm = new T.PMREMGenerator(renderer); scene.environment = pm.fromEquirectangular(t).texture; scene.environmentIntensity = .62; t.dispose();
}; bakeEnv();
// ===== 背景：森＋鳥居を一度だけ描いて玉ボケにする =====
const skyT = texOf(skyI, false), BZ = -12, fsq = new T.Mesh(new T.PlaneGeometry(2, 2)), fcam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1), fsc = new T.Scene(); fsc.add(fsq); fsq.frustumCulled = false;
const bgScene = new T.Scene(); bgScene.environment = scene.environment; bgScene.environmentIntensity = .75;
{ const t = P.torii(); t.position.set(0, -.1, -15); t.scale.setScalar(.92); bgScene.add(t); for (const s of [-1, 1]) for (const [x, z] of [[2.7, -11.5], [3.3, -17]]) { const l = P.toro(); l.position.set(s * x, -.1, z); l.scale.setScalar(.85); bgScene.add(l); } const d = new T.DirectionalLight('#fff0dc', 2.2); d.position.set(-4, 7, 6); bgScene.add(d); }
const skyM = new T.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { t: { value: skyT }, f: { value: V(1, 1, 1) } }, vertexShader: 'varying vec2 p;void main(){p=position.xy;gl_Position=vec4(position.xy,1.,1.);}', fragmentShader: `varying vec2 p;uniform sampler2D t;uniform vec3 f;void main(){vec3 d=normalize(vec3(p*f.xy*1.9,-1.));float u=atan(d.z,d.x)/6.28318+.5,v=acos(d.y)/3.14159;v=(v*1536.-300.)/1000.;vec3 c=pow(texture2D(t,vec2(u,1.-clamp(v,.002,.998))).rgb,vec3(2.2));gl_FragColor=vec4(c/max(vec3(.06),1.-c),1.);}` });
const skyQ = new T.Mesh(new T.PlaneGeometry(2, 2), skyM); skyQ.frustumCulled = false; skyQ.renderOrder = -9; bgScene.add(skyQ);
const blurM = new T.ShaderMaterial({ depthTest: false, uniforms: { t: { value: null }, a: { value: 1 }, r: { value: .0065 } }, vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: `varying vec2 u;uniform sampler2D t;uniform float a,r;void main(){vec3 s=vec3(0.);float w=0.;for(int i=0;i<110;i++){float k=float(i),q=sqrt((k+.5)/110.)*r,h=k*2.39996;vec3 c=min(texture2D(t,u+vec2(cos(h)/a,sin(h))*q).rgb,vec3(12.));float m=.3+dot(c,vec3(.33));s+=c*m;w+=m;}gl_FragColor=vec4(s/w,1.);}` });
const mk = s => new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: s }), rtA = mk(4), rtB = mk(0);
const back = new T.Mesh(new T.PlaneGeometry(1, 1), new T.ShaderMaterial({ depthWrite: false, uniforms: { t: { value: rtB.texture }, dawn: { value: 0 }, night: { value: 0 }, sun: { value: new T.Vector3(.5, .555, .049) }, time: { value: 0 }, asp: { value: 1 } }, vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `varying vec2 u;uniform sampler2D t;uniform float dawn,time,asp,night;uniform vec3 sun;void main(){vec3 c=texture2D(t,u).rgb;c=pow(c*.42,vec3(1.22));float lamp=smoothstep(.12,.5,c.r-c.b)*smoothstep(.45,1.1,c.r);c=mix(c,c*vec3(.028,.05,.13)+c*lamp*.8,night);vec2 d=(u-sun.xy+vec2(0.,.055*(1.-dawn)))*vec2(asp,1.);float r=length(d),a=atan(d.y,d.x);float ray=.55+.45*sin(a*16.+time*.25);vec3 g=vec3(1.,.55,.2);
  c=mix(c,c*vec3(1.15,.66,.38)+g*.05,dawn);c+=dawn*(g*.9*exp(-r*8.)+vec3(1.,.66,.3)*ray*.34*exp(-r*3.8)*smoothstep(sun.z*.6,sun.z*2.8,r)+smoothstep(.2,.6,dawn)*vec3(7.,3.6,1.3)*smoothstep(sun.z+.003,sun.z-.003,r));gl_FragColor=vec4(c,1.);}` }));
back.renderOrder = -5; back.position.z = BZ; scene.add(back);
// ===== 雪の地面 =====
{ const g = new T.PlaneGeometry(26, 30, 130, 150), p = g.attributes.position; g.rotateX(-Math.PI / 2); for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i) + 5, r = Math.hypot(x, z); p.setY(i, (Math.sin(x * 1.3 + z * .7) * .05 + Math.sin(z * 1.9 - x * .8) * .04) * clamp((r - 1) / 2, 0, 1)); } g.computeVertexNormals();
  const m = new T.MeshStandardMaterial({ normalMap: (q => { q.repeat.set(7, 10.5); return q; })(texOf(snN, false, 7)), normalScale: new T.Vector2(1.1, 1.1), color: '#e9f0fb', roughness: .85, transparent: true });
  m.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 wq;').replace('#include <begin_vertex>', '#include <begin_vertex>\nwq=position;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 wq;').replace('#include <opaque_fragment>', 'diffuseColor.a=smoothstep(-13.5,-7.5,wq.z);\n#include <opaque_fragment>'); };
  const o = new T.Mesh(g, m); o.receiveShadow = true; o.renderOrder = -4; o.position.z = 6.5; scene.add(o); }

// ===== 画面サイズ =====
let W = 1, H = 1, dpr = 1, vh = 2.45, camZ = 9, y0 = 3.6, quality = 1, shot = { x: 0, y: 1.7, z: 9 }, view = { ox: 0, oy: 0 };
const fx = $('fx').getContext('2d');
function resize() {
  W = innerWidth; H = innerHeight; if (!W || !H) return; const a = W / H; dpr = Math.min(devicePixelRatio || 1, 2) * quality; renderer.setPixelRatio(dpr); renderer.setSize(W, H, false); comp.setPixelRatio(dpr); comp.setSize(W, H);
  $('fx').width = W; $('fx').height = H; const t = Math.tan(Math.PI / 12); vh = Math.max(2.4, 2.95 / a / 2); camZ = vh / t; const cy = vh * .66; y0 = cy + vh + .12; cam.aspect = a; cam.updateProjectionMatrix(); shot = { x: 0, y: cy, z: camZ }; if (mode !== 'end') { cam.position.set(0, cy, camZ); endK = 0; }
  // 背景を焼く
  const bh = 2 * (camZ - BZ) * t * 1.5, ba = Math.max(a * 1.25, .75); back.scale.set(bh * ba, bh, 1); back.position.y = cy; back.material.uniforms.asp.value = ba;
  const bc = new T.PerspectiveCamera(2 * Math.atan(bh / 2 / (camZ - BZ)) * 180 / Math.PI, ba, 1, 80); bc.position.set(0, cy, camZ); const hh = 1024, ww = Math.min(2048, Math.round(hh * ba)); rtA.setSize(ww, hh); rtB.setSize(ww, hh);
  const q = Math.tan(bc.fov * Math.PI / 360); skyM.uniforms.f.value.set(q * ba, q, 1); const tm = renderer.toneMapping; renderer.toneMapping = T.NoToneMapping;
  renderer.setRenderTarget(rtA); renderer.clear(); renderer.render(bgScene, bc); blurM.uniforms.t.value = rtA.texture; blurM.uniforms.a.value = ba; fsq.material = blurM; renderer.setRenderTarget(rtB); renderer.render(fsc, fcam); renderer.setRenderTarget(null); renderer.toneMapping = tm;
}
// 門松を置く範囲(px)。縦画面は、Xの一覧で上下が切られても残る「中央の3:4」に、門松・名前・点を入れる
const safeTop = () => W >= H ? H * .06 : Math.max((H - W * 4 / 3) / 2, H * (W < 500 ? .165 : .075));
let uiPx = 245; const frameBox = k => W >= H ? { top: H * .07, bottom: H * .945 } : { top: safeTop(), bottom: lerp(Math.min(H * .7, H / 2 + W * .32), H - uiPx - 12, k) };
const lighten = () => { dpr = Math.min(devicePixelRatio || 1, 2) * quality; renderer.setPixelRatio(dpr); comp.setPixelRatio(dpr); if (!lost) comp.render(); }; // 画質だけ下げる。直後に描かないと一瞬黒くなる
// ===== 粒 =====
const soft = P.canvasTex(64, 64, (g, w) => { const q = g.createRadialGradient(32, 32, 0, 32, 32, 32); q.addColorStop(0, '#fff'); q.addColorStop(.4, 'rgba(255,255,255,.55)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(0, 0, w, w); });
function Dots(n, blending) {
  const pos = new Float32Array(n * 3).fill(-99), col = new Float32Array(n * 4), sz = new Float32Array(n), a = Array.from({ length: n }, () => ({ l: 0 })); let k = 0; const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('col', new T.BufferAttribute(col, 4)); g.setAttribute('sz', new T.BufferAttribute(sz, 1));
  const m = new T.ShaderMaterial({ transparent: true, depthWrite: false, blending, uniforms: { t: { value: soft }, s: { value: 1 } }, vertexShader: 'attribute vec4 col;attribute float sz;uniform float s;varying vec4 c;void main(){c=col;vec4 v=modelViewMatrix*vec4(position,1.);gl_PointSize=sz*s/-v.z;gl_Position=projectionMatrix*v;}', fragmentShader: 'varying vec4 c;uniform sampler2D t;void main(){gl_FragColor=c*vec4(1.,1.,1.,texture2D(t,gl_PointCoord).a);}' });
  const o = new T.Points(g, m); o.frustumCulled = false; scene.add(o);
  return { add(x, y, z, vx, vy, vz, c, s, l, gr = -3, dr = 1) { Object.assign(a[k = (k + 1) % n], { x, y, z, vx, vy, vz, c, s, l, m: l, gr, dr }); }, tick(dt) { m.uniforms.s.value = H * dpr / (2 * Math.tan(Math.PI / 12)); for (let i = 0; i < n; i++) { const p = a[i]; if (p.l <= 0) { sz[i] = 0; continue; } p.l -= dt; const q = Math.exp(-p.dr * dt); p.vx *= q; p.vy = p.vy * q + p.gr * dt; p.vz *= q; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; pos.set([p.x, p.y, p.z], i * 3); const f = Math.max(0, p.l / p.m); col.set([p.c[0], p.c[1], p.c[2], (p.c[3] ?? 1) * Math.min(1, f * 1.6)], i * 4); sz[i] = p.s; } for (const q in g.attributes) g.attributes[q].needsUpdate = true; } };
}
const puff = Dots(500, T.NormalBlending), spark = Dots(2800, T.AdditiveBlending);
const Bits = (n, geo, mat) => { // 竹くず・金箔・紙吹雪・小判
  const im = new T.InstancedMesh(geo, mat, n), a = Array.from({ length: n }, () => ({ l: 0 })), o = new T.Object3D(), c = new T.Color(); let k = 0; o.scale.setScalar(0); o.updateMatrix(); for (let i = 0; i < n; i++) { im.setMatrixAt(i, o.matrix); im.setColorAt(i, c); } im.frustumCulled = false; scene.add(im);
  return { reset() { for (const q of a) if (q.l > 0) q.l = 0; }, add(p, v, col, w, h, l, gr = -7, dr = .8) { k = (k + 1) % n; a[k] = { p, v, w, h, l, gr, dr, r: V(rnd(6), rnd(6), rnd(6)), s: V(rnd(-12, 12), rnd(-12, 12), rnd(-6, 6)) }; im.setColorAt(k, c.set(col)); im.instanceColor.needsUpdate = true; }, tick(dt) { for (let i = 0; i < n; i++) { const p = a[i]; if (p.l <= -1) continue; p.l -= dt; if (p.l <= 0) { p.l = -1; o.scale.setScalar(0); } else { p.v.y += p.gr * dt; p.v.multiplyScalar(Math.exp(-p.dr * dt)); p.p.addScaledVector(p.v, dt); if (p.p.y < .015) { p.p.y = .015; p.v.set(0, 0, 0); p.s.multiplyScalar(0); } p.r.addScaledVector(p.s, dt); o.position.copy(p.p); o.rotation.set(p.r.x, p.r.y, p.r.z); const f = Math.min(1, p.l * 3); o.scale.set(p.w * f, p.h * f, 1); } o.updateMatrix(); im.setMatrixAt(i, o.matrix); } im.instanceMatrix.needsUpdate = true; } };
};
const chips = Bits(560, new T.PlaneGeometry(1, 1), new T.MeshStandardMaterial({ side: T.DoubleSide, roughness: .35, metalness: .25 })), coins = Bits(150, ...P.koban());
const flakes = (() => { const n = 420, p = new Float32Array(n * 3), s = new Float32Array(n); for (let i = 0; i < n; i++) { p.set([rnd(-6, 6), rnd(0, 9), rnd(-6, 6)], i * 3); s[i] = rnd(.018, .05); } const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(p, 3)); g.setAttribute('sz', new T.BufferAttribute(s, 1)); const m = new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: { value: soft }, s: { value: 1 }, time: { value: 0 } }, vertexShader: 'attribute float sz;uniform float s,time;void main(){vec3 p=position;p.y=mod(p.y-time*(.35+sz*9.),9.)-.2;p.x+=sin(time*.6+position.z*3.)*.25;vec4 v=modelViewMatrix*vec4(p,1.);gl_PointSize=min(sz*s/-v.z,40.);gl_Position=projectionMatrix*v;}', fragmentShader: 'uniform sampler2D t;void main(){gl_FragColor=vec4(1.4,1.45,1.5,texture2D(t,gl_PointCoord).a*.8);}' }); const o = new T.Points(g, m); o.frustumCulled = false; scene.add(o); return m; })();
const puffs = (x, z, n, v = 1) => { for (let i = 0; i < n; i++) { const a = rnd(6.28), q = rnd(.5, 1.6) * v; puff.add(x + Math.cos(a) * .16, .04, z + Math.sin(a) * .16, Math.cos(a) * q, rnd(.4, 2.1) * v, Math.sin(a) * q, [1.1, 1.15, 1.25, .75], rnd(.05, .2), rnd(.4, .9), -4, 2); } };
// 夜空の大玉：二重の輪と、しだれる尾
const bigBurst = (x, y, z, q = 1) => { const c = [[3.4, 1, .25], [3.2, 2.2, .5], [3, .5, .9], [.7, 1.9, 3.4], [.9, 3, 1.1]], a = c[rnd(5) | 0], b = c[rnd(5) | 0]; for (let i = 0; i < 230; i++) { const o = i < 160, d = V(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize().multiplyScalar((o ? rnd(3.5, 3.9) : rnd(1.7, 2)) * q); spark.add(x, y, z, d.x, d.y, d.z, o ? a : b, rnd(.06, .11), rnd(1.3, 2.3), -.75, 1.75); } spark.add(x, y, z, 0, 0, 0, [1.2, .9, .6, .5], .5 * q, .22, 0); sfx('boom'); };
const PILLAR = new T.Mesh(new T.CylinderGeometry(1.5, 1.05, 9, 48, 1, true), new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.BackSide, uniforms: { k: { value: 0 }, time: { value: 0 } }, vertexShader: 'varying vec2 u;varying float f;void main(){u=uv;vec3 n=normalize(normalMatrix*normal);f=abs(n.z);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 u;varying float f;uniform float k,time;void main(){float s=.5+.5*sin(u.x*150.+sin(u.y*9.-time*7.)*1.4);s*=.6+.4*sin(u.x*61.-time*5.);float v=smoothstep(0.,.03,u.y)*pow(1.-u.y,1.3);gl_FragColor=vec4(vec3(1.9,1.02,.26)*(.22+s*.6)*pow(f,1.6)*v*k,1.);}' })); PILLAR.position.y = 4.5; PILLAR.visible = false; scene.add(PILLAR);
const RING = new T.Mesh(new T.RingGeometry(.82, 1, 72), new T.MeshBasicMaterial({ color: new T.Color(4, 2.2, .7), transparent: true, blending: T.AdditiveBlending, depthWrite: false })); RING.rotation.x = -Math.PI / 2; RING.position.y = .1; RING.visible = false; scene.add(RING);
const burst = (x, y, z) => { const c = [[3, 1.1, .3], [3, 2.2, .7], [2.8, .4, .5], [1.2, 2.2, 3]][rnd(4) | 0]; for (let i = 0; i < 130; i++) { const d = V(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize().multiplyScalar(rnd(2.6, 3.2)); spark.add(x, y, z, d.x, d.y, d.z, c, rnd(.07, .13), rnd(.9, 1.7), -.9, 1.7); } sfx('boom'); };

// ===== 進行 =====
let mode = 'title', bam = [], flying = [], world = new T.Group(), level = 1, streak = 0, order = [], wait = 0, slow = 1, slowT = 0, shake = 0, tut = 0, fallT = 1.5, endT = 0, endK = 0, ev = [], anim = [], tier = 0, dawn = 0, dawnTo = 0, kado = null, result = null, cranes = [], clock = 0, swipeId = 0;
scene.add(world);
let night = 0, nightTo = 0, pillarTo = 0, push = 0, pushTo = 0, showK = 1, showTo = 1, clutch = 0, heartT = 0, vig = 0, show = false, kamiSeen = store.get('kami', false), goldT = -1;
const dispose = o => o.traverse(m => { if (m.geometry) m.geometry.dispose(); if (m.isInstancedMesh) m.dispose(); });
const clear = () => { dispose(world); world.clear(); bam = []; flying = []; ev = []; anim = []; cranes = []; kado = null; coins.reset(); chips.reset(); tier = 0; dawnTo = 0; nightTo = pillarTo = pushTo = 0; showK = showTo = 1; clutch = 0; show = false; goldT = -1; P.goldU.value = -1; PILLAR.material.uniforms.k.value = 0; hush(false); big(''); };
const big = (c, h = '') => { const e = $('big'); e.className = c; if (c !== 'name out') e.innerHTML = h; };
function newBam(i) {
  const g = new T.Group(), full = P.bamboo(L + 1, 0, 0), leaves = P.sasa(); leaves.position.y = 2.18; const s = i === 0 ? 1 : i === 2 ? -1 : Math.random() < .5 ? 1 : -1, c = P.cord(C.ideal[i], s * C.tilt); g.add(full, leaves, c);
  g.position.set(C.lanes[i], y0, 0); full.rotation.y = 0; world.add(g); return { i, g, full, leaves, cord: c, s, state: 'hang', y: y0, t: 0, v: 0, h: L, cut: 0, pts: 0, miss: false, ph: rnd(6) };
}
function start(reset) {
  dbg = null;   if (reset) { streak = 0; level = 1; } clear(); mode = 'play'; hold(); bam = [0, 1, 2].map(newBam); order = [0, 1, 2].sort(() => Math.random() - .5); fallT = Math.max(C.fallMin, C.fall * C.fallMul ** (level - 1)); wait = rnd(...C.first); slow = 1; slowT = 0; tut = seen ? 0 : 1; endK = 0; view = { ox: 0, oy: 0 }; cam.clearViewOffset(); cam.position.set(shot.x, shot.y, shot.z);
  for (const i of ['title', 'res', 'mark']) $(i).hidden = true; $('hud').hidden = false; $('lv').textContent = level > 1 ? '連続 ' + (level - 1) : ''; sfx('ka'); sfx('ka', .16);
}
function drop(b) { b.state = 'fall'; b.t = 0; sfx('drop'); dust(b.g.position.x); }
const dust = x => { for (let i = 0; i < 12; i++) puff.add(x + rnd(-.2, .2), y0 - .15 + rnd(.3), rnd(-.1, .2), rnd(-.3, .3), -rnd(.8), 0, [1.2, 1.2, 1.3, .9], rnd(.04, .1), .8, -3, 1); };
const pop = (x, y, t, sub, cls = '') => { const p = V(x, y, 0).project(cam), e = document.createElement('div'); e.className = 'pop ' + cls; e.textContent = t; if (sub) { const s = document.createElement('small'); s.textContent = sub; e.append(s); } document.body.append(e); const w = e.offsetWidth; e.style.left = clamp((p.x + 1) / 2 * W - w / 2, 6, W - w - 6) + 'px'; e.style.top = clamp((1 - p.y) / 2 * H, 60, H - 90) + 'px'; setTimeout(() => e.remove(), 1100); };

const BLADE = new T.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, uniforms: { a: { value: 1 } }, vertexShader: 'varying vec2 u;void main(){u=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 u;uniform float a;void main(){float w=(1.-u.x*u.x)*a;float d=abs(u.y)/max(w,.001);gl_FragColor=vec4(vec3(5.,5.2,5.6)*smoothstep(1.,.1,d),1.);}' });
/** h: 竹の下端から切り口までの高さ, m: 画面上での刃の傾き */
function shape(b, h, m) {
  h = clamp(h, .16, L - .05); m = clamp(m, -2.2, 2.2); b.h = h; b.cut = m; const ang = Math.atan(m) * 57.3, da = Math.abs(ang - b.s * 45), e = Math.abs(h - C.ideal[b.i]);
  const hs = e < C.hOK ? 1 : Math.max(0, 1 - (e - C.hOK) / C.hZero) ** 1.25, as = da < C.aOK ? 1 : Math.max(0, 1 - (da - C.aOK) / C.aZero); b.pts = Math.round(100 * hs * (.62 + .38 * as));
  dispose(b.g); b.g.clear(); b.low = P.bamboo(h, m, C.depth); b.g.add(b.low); return { h, m, hs, as };
}
function cut(b, h0, m0) {
  const { h, m, hs, as } = shape(b, h0, m0); b.state = 'cut'; const up = new T.Group(), um = P.bamboo(h, m, C.depth, false); um.position.y = -h; up.add(um); if (h < 2.05) { const l = P.sasa(); l.position.y = 2.18 - h; up.add(l); }
  const x = b.g.position.x, y = b.y + h, d = m > 0 ? -1 : 1; up.position.set(x, y, 0); world.add(up); flying.push({ g: up, v: V(d * rnd(1.5, 2.3), rnd(1.8, 2.8), rnd(.6, 1.6)), w: V(rnd(-1, 2), rnd(-3, 3), -d * rnd(2.5, 4.5)), t: 0 });
  const dir = V(1, m, 0).normalize(); for (let i = 0; i < 34; i++) { const q = rnd(-.16, .16); chips.add(V(x + q, y + m * q, rnd(-.1, .2)), dir.clone().multiplyScalar(rnd(-3, 3)).add(V(rnd(-1, 1), rnd(0, 2.6), rnd(0, 2))), ['#f6ecc0', '#c9d37a', '#6f9a3a', '#fff6d8'][rnd(4) | 0], rnd(.008, .022), rnd(.03, .11), rnd(.6, 1.3)); }
  for (let i = 0; i < 8; i++) chips.add(V(x + rnd(-.1, .1), b.y + C.ideal[b.i], .2), V(rnd(-2, 2), rnd(1, 3), rnd(0, 2)), '#d8180f', .02, .12, 1.4);
  const bl = new T.Mesh(new T.PlaneGeometry(4.6, .16), BLADE.clone()); bl.position.set(x, y, .3); bl.rotation.z = Math.atan(m); world.add(bl); anim.push({ t: 0, d: .28, real: true, f: k => { bl.material.uniforms.a.value = 1 - k; if (k >= 1) { world.remove(bl); bl.geometry.dispose(); bl.material.dispose(); } } });
  const good = b.pts >= 95, kami = good && clutch; slowT = kami ? .95 : good ? .3 : .16; slow = kami ? .025 : good ? .06 : .12; if (kami) sfx('still'); if (!calm) shake = good ? .05 : .025; flash(good ? .5 : .22); sfx('whoosh'); sfx('cut', b.pts / 100); navigator.vibrate?.(good ? [18, 30, 40] : 16);
  const lab = b.pts >= 95 ? '神業' : b.pts >= 80 ? '見事' : b.pts >= 55 ? '良し' : 'ずれた'; pop(x, b.y + h + .55, lab, b.pts + '点' + (hs < .8 ? (h < C.ideal[b.i] ? ' 短い' : ' 長い') : as < .8 ? ' 角度' : ''), good ? 'gold' : b.pts < 55 ? 'bad' : '');
  if (tut) { tut = 0; seen = true; store.set('seen', true); $('guide').hidden = true; }
}
{ const m = new T.Mesh(new T.PlaneGeometry(.01, .01), BLADE.clone()); m.position.y = -50; m.frustumCulled = false; scene.add(m); }
const flash = a => { if (calm) return; const e = $('flash'); e.style.transition = 'none'; e.style.opacity = a; requestAnimationFrame(() => { e.style.transition = 'opacity .25s'; e.style.opacity = 0; }); };
function land(b) { if (b.state === 'fall') { b.miss = true; b.pts = 0; b.state = 'done'; pop(b.g.position.x, 1.6, '斬れず', '', 'bad'); if (!calm) shake = .06; } else b.state = 'done'; b.y = -.05; b.t = 0; b.sq = 1; sfx('thud'); sfx('kon', .8 + b.i * .1); puffs(b.g.position.x, 0, 34); }

// ===== 入力 =====
const ray = new T.Raycaster(), pl = new T.Plane(V(0, 0, 1), -R), toW = (x, y) => { ray.setFromCamera(new T.Vector2(x / W * 2 - 1, 1 - y / H * 2), cam); return ray.ray.intersectPlane(pl, V(0, 0, 0)); };
let trail = [], down = null;
function slash(a, b) { if (dbg) return; // 直前の点aから今の点bまでの線が、落ちる竹を横切ったか
  if (mode !== 'play') return; for (const q of bam) { if (q.state !== 'fall') continue; const x = q.g.position.x; if ((a.w.x - x) * (b.w.x - x) > 0 || Math.abs(a.w.x - b.w.x) < 1e-4) continue; const k = (x - a.w.x) / (b.w.x - a.w.x), y = lerp(a.w.y, b.w.y, k), by = q.y - q.v * slow * (clutch ? .5 : 1) * (tut === 2 ? 0 : 1) * clamp((performance.now() - lastNow) / 1000, 0, .03), h = y - by; if (h < .02 || h > L) continue;
    let o = a; for (const p of trail) if (b.t - p.t < 90 && Math.hypot(p.x - b.x, p.y - b.y) > 14) { o = p; break; } const dx = b.w.x - o.w.x; cut(q, h, Math.abs(dx) < .01 ? 2 : (b.w.y - o.w.y) / dx); }
}
const pt = e => ({ x: e.clientX, y: e.clientY, t: performance.now(), w: toW(e.clientX, e.clientY) }), cv = $('c');
cv.addEventListener('pointerdown', e => { unlock(); if (mode === 'end') { if (!show) ff = 3; else if (kamiSeen || dbg) { ff = 14; hush(true); big(''); } return; } if (down && e.pointerType === 'touch' && !e.isPrimary) return; down = { id: e.pointerId, p: pt(e), far: 0 }; trail = [down.p]; try { cv.setPointerCapture(e.pointerId); } catch { /* 合成イベント */ } });
cv.addEventListener('pointermove', e => { if (!down || e.pointerId !== down.id) return; const es = e.getCoalescedEvents?.() ?? []; for (const c of es.length ? es : [e]) { const p = pt(c), a = trail[trail.length - 1]; if (Math.hypot(p.x - down.p.x, p.y - down.p.y) > 12 && !down.far) { down.far = 1; if (mode === 'play') sfx('whoosh'); } trail.push(p); if (trail.length > 40) trail.shift(); if (a) slash(a, p); } });
for (const t of ['touchstart', 'touchmove']) cv.addEventListener(t, e => { if (e.cancelable) e.preventDefault(); }, { passive: false }); // 端からの「戻る」や引っぱり更新を止める
// 斬っている最中に「戻る」が起きても、ページに残る
let guard = false; const hold = () => { if (guard) return; try { history.pushState({ kdm: 1 }, ''); guard = true; } catch { /* 履歴を使えない環境 */ } };
addEventListener('popstate', () => { guard = false; if (mode === 'play') hold(); });
cv.addEventListener('pointerdown', () => { if (mode === 'play') hold(); });
const up = e => { if (!down || e.pointerId !== down.id) return; if (!down.far && !dbg && mode === 'play' && e.type === 'pointerup') { const p = pt(e), b = bam.filter(q => q.state === 'fall' && Math.abs(q.g.position.x - p.w.x) < .42)[0]; if (b && p.w.y - b.y > .02 && p.w.y - b.y < L) cut(b, p.w.y - b.y, 0); } down = null; };
cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); cv.addEventListener('lostpointercapture', e => { if (down?.id === e.pointerId) down = null; }); document.addEventListener('visibilitychange', () => { down = null; trail = []; if (!document.hidden) unlock(true); });
addEventListener('keydown', e => { if (dbg || e.code !== 'Space' || e.repeat || mode !== 'play' || $('zukan').open) return; e.preventDefault(); unlock(); const b = bam.filter(q => q.state === 'fall').sort((p, q) => p.y - q.y)[0]; if (b && C.slashY - b.y > .1 && C.slashY - b.y < L) cut(b, C.slashY - b.y, b.s * C.tilt); else sfx('whoosh'); });

// ===== 判定 =====
const SHAPES = [['神松', '文句なし。いい年になる'], ['極上の門松', '老舗の玄関に置ける'], ['見事な門松', 'ご近所に自慢しよう'], ['ふつうの門松', 'ちゃんと正月は来る'], ['いびつ松', '味がある、ということで'], ['右肩上がり松', '今年の運気、右肩上がり'], ['右肩下がり松', '見る向きを変えれば上がってる'], ['谷松', '真ん中がへこんだ。心もへこんだ'], ['背比べ松', '三本とも、ゆずらない'], ['寸胴松', '斜めに斬る気、なし'], ['たけのこ松', '春が早く来すぎた'], ['アンテナ松', '初詣の電波がよく入る'], ['とびでた松', '出る竹は、斬られそこねた'], ['竹やぶ', '竹は無事だった']];
function judge() {
  const [l, c, r] = bam.map(b => b.h), ms = bam.filter(b => b.miss).length, yama = Math.round(100 * Math.max(0, 1 - Math.max(0, Math.abs(c - (l + r) / 2 - .43) - .05) / .7) * Math.max(0, 1 - Math.max(0, Math.abs(l - r) - .06) / .7)), pts = Math.round(bam.reduce((a, b) => a + b.pts, 0) / 3 * .75 + (ms ? 0 : yama * .25)); let k;
  if (ms >= 2) k = 13; else if (ms) k = bam[1].miss ? 11 : 12; else if (bam.every(b => Math.abs(b.cut) < .2)) k = 9; else if (Math.max(l, c, r) < 1) k = 10; else if (pts >= 97) k = 0; else if (pts >= 90) k = 1; else if (pts >= C.pass) k = 2; else if (c < Math.min(l, r) - .08) k = 7; else if (c - l > .12 && r - c > .12) k = 5; else if (l - c > .12 && c - r > .12) k = 6; else if (Math.max(l, c, r) - Math.min(l, c, r) < .12) k = 8; else k = pts >= 50 ? 3 : 4;
  return { pts, yama, k, hs: [l, c, r], tier: ms ? (pts >= 55 ? 1 : 0) : pts >= 97 ? 5 : pts >= 90 ? 4 : pts >= C.pass ? 3 : pts >= 50 ? 2 : pts >= 30 ? 1 : 0 };
}
// ===== 仕上げの演出 =====
const at = (t, f) => ev.push({ t, f }), back1 = k => { const c = 1.9; return 1 + (c + 1) * (k - 1) ** 3 + c * (k - 1) ** 2; };
const grow = (o, d = .45) => { const s = o.scale.x; o.scale.setScalar(.001); kado.add(o); anim.push({ t: 0, d, f: k => o.scale.setScalar(Math.max(.001, s * back1(k))) }); };
function finale() {
  mode = 'end'; endT = 0; ff = 1; result = judge(); tier = result.tier; kado = new T.Group(); world.add(kado); $('hud').hidden = true; $('mark').hidden = false; const pot = P.pot(); pot.position.y = 5; world.add(pot); potO = pot;
  at(.25, () => anim.push({ t: 0, d: .32, f: k => { pot.position.y = 5 * (1 - k * k) - .03; if (k >= 1) { sfx('don'); puffs(0, .3, 60, 1.4); if (!calm) shake = .06; } } }));
  const go = [[-.215, .13], [0, -.15], [.215, .13]];
  [0, 2, 1].forEach((i, n) => at(.75 + n * .36, () => { const b = bam[i], a = b.g.position.clone(), e = V(go[i][0], .1, go[i][1]); anim.push({ t: 0, d: .36, f: k => { const x = b.g.position; x.lerpVectors(a, e, k); x.y = lerp(a.y, e.y, k) + Math.sin(k * Math.PI) * (n === 2 ? .6 : .8); b.g.rotation.z = Math.sin(k * Math.PI) * -.12 * Math.sign(e.x - a.x || 0); if (k >= 1) { b.sq = .8; sfx('kon', n === 2 ? .8 : 1 + n * .12); if (n === 2) sfx('don', 0, .7); puffs(e.x, .3, 8, .6); } } }); }));
  let t = 1.95; for (const y of [.13, .32, .51]) { at(t, () => { const r = P.rope(.475, .021); r.position.y = y; grow(r, .3); sfx('pop', y * 6); }); t += .13; }
  const N = [1, 3, 6, 9, 11, 13][tier]; for (let i = 0; i < N; i++) at(t += (tier > 1 ? .075 : .2), () => { const f = N === 1 ? .8 : N < 4 ? [.2, 1.5, 2.9][i] : i / (N - 1) * 3.9 - .38, p = P.pine(tier ? rnd(.95, 1.15) : .8, !tier), lean = tier ? .5 : 1.25; p.position.set(Math.cos(f) * .33, .55, Math.sin(f) * .3); p.quaternion.setFromUnitVectors(V(0, 1, 0), V(Math.cos(f) * lean, 1, Math.sin(f) * lean * .8).normalize()); grow(p); sfx('pop', i); });
  if (tier >= 2) for (const [x, r] of [[-.3, .35], [.3, -.35]].slice(0, tier - 1)) at(t += .1, () => { const u = P.ume(x < 0 ? '#ec4e78' : '#fff3f4'); u.position.set(x, .52, .18); u.rotation.z = r; if (x > 0) u.rotation.y = .4; grow(u); sfx('pop', 8); });
  if (tier >= 3) for (const x of [-.13, .15]) at(t += .1, () => { const u = P.nanten(); u.position.set(x, .54, .34); u.rotation.set(.35, 0, -x * 1.6); grow(u); sfx('pop', 9); });
  if (tier >= 4) { at(t += .12, () => { const u = P.fan(); u.position.set(0, .62, .47); u.rotation.x = -.16; u.scale.setScalar(.85); grow(u); sfx('pop', 11); }); }
  if (tier >= 3) at(t += .12, () => { const u = P.mizuhiki(); u.position.set(0, .34, .53); u.scale.setScalar(1.15); grow(u); sfx('pop', 12); });
  if (tier === 5) { kamiShow(t + .35); return; }
  t += .3; at(t, () => { dawnTo = [0, 0, .12, .45, .85, 1][tier]; if (tier >= 2) { sfx('don', 0, .9); sfx('koto', true, [0, 0, 5, 7, 9, 11][tier]); } else if (tier) sfx('sad'); else { sfx('caw'); sfx('sad'); } if (!calm && tier >= 3) flash(.6); if (tier >= 3) sfx('suzu', .4); showRes(); });
  if (tier >= 3) for (let i = 0; i < [0, 0, 0, 60, 150, 260][tier]; i++) at(t + rnd(0, tier > 3 ? 3 : 1.4), () => chips.add(V(rnd(-2.2, 2.2), rnd(3.4, 4.6), rnd(-1.5, 1.8)), V(rnd(-.4, .4), rnd(-.6, 0), rnd(-.3, .3)), ['#ffd45e', '#f7c33a', '#ffe9a6', '#ffd45e', '#e0241a', '#fff'][rnd(tier > 3 ? 6 : 3) | 0], rnd(.03, .065), rnd(.03, .08), rnd(5, 8), -1.1, 1.3));
  if (tier >= 4) for (let i = 0; i < (tier > 4 ? 11 : 4); i++) at(t + .4 + i * .42 + rnd(.2), () => burst(rnd(-1.8, 1.8), rnd(2.5, 3.9), -4));
  if (tier === 5) at(t + .3, () => { for (let i = 0; i < 9; i++) { const c = P.crane(); c.scale.setScalar(rnd(.55, .9)); c.position.set(-3.4 - i * .5, 2 + (i % 3) * .42 + rnd(.2), -1.6 + rnd(1)); c.userData = { s: rnd(.9, 1.2), p: rnd(6) }; world.add(c); cranes.push(c); } });
  at(t + .7, () => { ready = true; });
}
function kamiShow(t) { // 97点以上：夜 → 太鼓 → 爆発 → 一周 → 初日の出
  show = true; showK = showTo = 0; const full = result.pts === 100;
  for (let i = 0; i < 9; i++) at(t - .3, () => { const f = 3.6 + i / 8 * 2.2, p = P.pine(rnd(.95, 1.15)); p.position.set(Math.cos(f) * .33, .55, Math.sin(f) * .3); p.quaternion.setFromUnitVectors(V(0, 1, 0), V(Math.cos(f) * .5, 1, Math.sin(f) * .4).normalize()); kado.add(p); }); // 一周するので裏にも松
  at(t, () => { nightTo = 1; pushTo = 1; }); t += 1.05; at(t + 1.7, () => sfx('rise'));
  const gaps = [.56, .5, .44, .38, .32, .27, .22, .18, .15, .13, .11, .1, .1, .1], n = gaps.length; gaps.forEach((g, i) => { at(t, () => { sfx('don', 0, .35 + i / n * .6); if (i > 6) sfx('ka'); big('num', `<span>${Math.floor((result.pts - 4) * ((i + 1) / n) ** 1.25)}</span>`); if (!calm) shake = .012 + i * .002; navigator.vibrate?.(10); }); t += g; });
  t += .55; at(t, () => { // 爆発
    big('num', `<span style="color:#ffd968">${result.pts}</span>`); sfx('gong'); sfx('don'); sfx('suzu', .15); pillarTo = 1; at(endT + .9, () => { pillarTo = .2; }); pushTo = -.5; if (!calm) shake = .13; navigator.vibrate?.([60, 40, 60, 40, 160]); nightTo = .86; if (full) { goldT = 0; for (const b of bam) b.low.children[0].material = P.goldMat; }
    RING.visible = true; anim.push({ t: 0, d: .7, f: k => { RING.scale.setScalar(.4 + 2.7 * (1 - (1 - k) ** 2)); RING.material.opacity = (1 - k) ** 1.5; if (k >= 1) RING.visible = false; } });
    for (let i = 0; i < 260; i++) { const a = rnd(6.28), q = rnd(1, 4.6); spark.add(Math.cos(a) * .4, rnd(.3, 1.6), Math.sin(a) * .4, Math.cos(a) * q, rnd(1, 6.5), Math.sin(a) * q * .6, [3, 1.8, .5], rnd(.03, .09), rnd(.7, 1.9), -4, 1.2); }
    for (let i = 0; i < 130; i++) { const a = rnd(6.28), q = rnd(.6, 3); chips.add(V(Math.cos(a) * .4, rnd(.6, 1.6), Math.sin(a) * .4), V(Math.cos(a) * q, rnd(3, 7.5), Math.sin(a) * q * .7), ['#ffd45e', '#f7c33a', '#ffe9a6', '#e0241a', '#fff'][rnd(5) | 0], rnd(.03, .065), rnd(.03, .08), rnd(5, 8), -2.4, 1.3); } });
  at(t + .75, () => { big('name', '<div><span>神</span></div>'); sfx('don'); if (!calm) shake = .09; });
  at(t + 1.12, () => { big('name', '<div><span style="animation:none">神</span><span>松</span></div>'); sfx('don'); sfx('gong'); if (!calm) shake = .11; navigator.vibrate?.(80); });
  at(t + 2.2, () => big('name out')); at(t + 2.7, () => big(''));
  for (let i = 0; i < 13; i++) { const w = t + .5 + i * .37 + rnd(.12); at(w - .35, () => sfx('shu')); at(w, () => bigBurst(rnd(-2.2, 2.2), rnd(2.6, 4.3), -4.5, rnd(.7, 1.05))); }
  at(t + 1.9, () => { if (calm) return; const g = new T.Group(); world.add(g); for (const o of [...world.children]) if (o === kado || o === potO || bam.some(b => b.g === o)) g.attach(o); anim.push({ t: 0, d: 3.5, f: k => { const e = k < .5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2; g.rotation.y = e * Math.PI * 2; } }); });
  if (full) for (let i = 0; i < 130; i++) at(t + 1.1 + rnd(5.2), () => { coins.add(V(rnd(-1.9, 1.9), rnd(4, 5.4), rnd(-1.4, 1.7)), V(rnd(-.2, .2), rnd(-1.5, 0), 0), '#fff', 1, 1, rnd(7, 11), -5, .25); if (i % 3 === 0) sfx('coin'); });
  at(t + 5.35, () => { for (const x of [-1.9, -.7, .7, 1.9]) bigBurst(x, rnd(3, 4.1), -4.5, 1); });
  at(t + 5.9, () => { nightTo = 0; dawnTo = 1; showTo = 1; pillarTo = .04; pushTo = 0; sfx('koto', true, 11); sfx('suzu', .8); for (let i = 0; i < 9; i++) { const c = P.crane(); c.scale.setScalar(rnd(.55, .9)); c.position.set(-3.4 - i * .5, 2 + (i % 3) * .42 + rnd(.2), -1.6 + rnd(1)); c.userData = { s: rnd(.9, 1.2), p: rnd(6) }; world.add(c); cranes.push(c); } });
  for (let i = 0; i < 170; i++) at(t + 5.9 + rnd(4), () => chips.add(V(rnd(-2.2, 2.2), rnd(3.4, 4.6), rnd(-1.5, 1.8)), V(rnd(-.4, .4), rnd(-.6, 0), rnd(-.3, .3)), ['#ffd45e', '#f7c33a', '#ffe9a6', '#fff', '#e0241a'][rnd(5) | 0], rnd(.03, .065), rnd(.03, .08), rnd(5, 8), -1.1, 1.3));
  at(t + 6.9, () => { ff = 1; hush(false); show = false; showTo = 1; pillarTo = 0; big(''); if (!dbg) { kamiSeen = true; store.set('kami', true); } sfx('don', 0, .8); showRes(); });
}
let ff = 1, ready = false, potO = null, dbg = null;
/** 演出テスト：斬った形を並べて、すぐ仕上げへ進む。'slow' は3本目だけ自動で斬る */
function preview(v) {
  unlock(); start(true); dbg = v; tut = 0; const slowRun = v === 'slow', i3 = order[2], cs = slowRun ? C.ideal.map(h => [h, 1]) : v;
  bam.forEach((b, i) => { if (slowRun && i === i3) return; const c = cs[i]; if (c) shape(b, c[0], slowRun ? b.s : i === 1 ? c[1] * b.s : c[1]); else b.miss = true; b.state = 'done'; b.y = b.g.position.y = -.05; b.g.rotation.z = 0; });
  order = slowRun ? [i3] : []; wait = .8;
}
const bars = hs => hs.map(h => '▁▂▃▄▅▆▇█'[clamp(Math.round(h / L * 8) - 1, 0, 7)]).join('');
function shareText() { const [n, s] = SHAPES[result.k]; const w = bam.filter(b => !b.miss).length; return `${w ? `落ちてくる竹を${w}本斬ったら` : '落ちてくる竹を1本も斬れず'}「${n}」ができた（${result.pts}点）\n${bars(result.hs)} ${s}\n${streak > 1 ? `${streak}連続成功中\n` : ''}#門松斬り`; }
$('x').hidden = !RELEASED;
function layout() { const st = document.documentElement.style; st.setProperty('--top', Math.round(safeTop()) + 'px'); if (!$('res').hidden && W < H) { uiPx = H - $('card').offsetTop; st.setProperty('--name', Math.min(H * .096, 100, (H - uiPx - 24 - safeTop()) / ($('name').textContent.length * .98)) + 'px'); } }
function showRes() {
  const { pts, k } = result, ok = pts >= C.pass && !bam.some(b => b.miss), n = SHAPES[k][0], s = pts === 100 ? '百点満点。今年はもう勝ち' : SHAPES[k][1]; if (ok && !dbg) streak++; const nb = !dbg && pts > best.pts; if (!dbg) { best.pts = Math.max(best.pts, pts); best.streak = Math.max(best.streak, streak); store.set('best', best); } const isNew = !dbg && !found.includes(k); if (isNew) { found.push(k); store.set('found', found); }
  $('new').hidden = !isNew; $('name').textContent = n; $('name').className = k < 2 ? 'gold' : ''; $('say').textContent = s; $('parts').replaceChildren(...['左', '中', '右', '山なり'].map((t, i) => { const e = document.createElement('span'), b = document.createElement('b'); b.textContent = i > 2 ? (bam.some(q => q.miss) ? '×' : result.yama) : bam[i].miss ? '×' : bam[i].pts; e.append(t + ' ', b); return e; }));
  $('next').textContent = dbg ? 'もう一度見る' : ok ? `${streak + 1}基目へ` : 'もう一回'; $('next').dataset.ok = ok ? 1 : ''; $('x').href = 'https://x.com/intent/post?text=' + encodeURIComponent(shareText()) + (SHARE_URL && '&url=' + encodeURIComponent(SHARE_URL));
  $('res').hidden = false; for (const e of [$('name'), $('card')]) { e.style.animation = 'none'; e.offsetWidth; e.style.animation = ''; }
  const t0 = performance.now(), num = () => { const q = calm ? 1 : clamp((performance.now() - t0) / 700, 0, 1); $('pts').innerHTML = `${Math.round(pts * (1 - (1 - q) ** 3))}<small>点${nb && q >= 1 && pts ? ' 自己最高' : ''}</small>`; if (q < 1 && mode === 'end') requestAnimationFrame(num); }; num(); layout(); if (ok) navigator.vibrate?.([30, 60, 30, 60, 80]);
}
// ===== 毎フレーム =====
let lastNow = performance.now(), fpsN = 0, fpsT = 0;
function step(real) {
  if (slowT > 0) { slowT -= real; if (slowT <= 0) slow = 1; } const dt = real * (mode === 'end' ? ff : slow * (clutch ? .5 : 1)); clock += real;
  if (mode === 'play') {
    if (dbg === 'slow') { const b = bam.find(q => q.state === 'fall' && q.y < 1.15); if (b) cut(b, C.ideal[b.i], b.s); }
    const last = bam.find(b => b.state === 'fall'), was = clutch; clutch = last && !tut && bam.filter(b => b !== last && b.pts >= 95).length === 2 ? 1 : 0; if (clutch) { if (!was) heartT = 0; heartT -= real; if (heartT <= 0) { heartT = .52; sfx('heart'); navigator.vibrate?.(12); } }
    for (const b of bam) {
      if (b.state === 'hang') { b.g.position.y = b.y = y0 + Math.sin(clock * 1.7 + b.ph) * .025; b.g.rotation.z = Math.sin(clock * 1.2 + b.ph) * .008; }
      else if (b.state === 'fall' || b.state === 'cut') { let d = dt; if (tut === 2 && b.state === 'fall') d *= .035; b.t += d; const g = 2 * y0 / fallT ** 2; b.v = g * b.t; b.y = b.state === 'cut' && b.y0 === undefined ? b.y : b.y; b.y -= b.v * d; b.g.position.y = b.y; b.g.rotation.z *= .9; if (tut === 1 && b.y + C.ideal[b.i] < shot.y + .75) { tut = 2; const p = V(b.g.position.x, b.y + C.ideal[b.i], R).project(cam), G = $('guide'); G.hidden = false; G.style.transform = `translate(${(p.x + 1) / 2 * W}px,${(1 - p.y) / 2 * H}px)`; G.lastElementChild.style.left = W / 2 - (p.x + 1) / 2 * W + 'px'; G.firstElementChild.style.transform = `rotate(${b.s > 0 ? -45 : 45}deg)`; } if (b.y <= -.05) { if (tut) { tut = 0; $('guide').hidden = true; } land(b); } }
    }
    if (!tut || order.length === 3) wait -= dt; // 練習の1本を斬るまでは次を出さない
    if (wait <= 0 && order.length) {
      if (level >= 2 && !tut && !dbg && Math.random() < .22) { dust(C.lanes[rnd(3) | 0]); sfx('creak'); wait = rnd(.25, .7); } // 雪だけ落ちるフェイント
      else { drop(bam[order.shift()]); let r = Math.random(), g = C.gaps.find(q => (r -= q[0]) < 0) || C.gaps[1]; wait = rnd(g[1], g[2]) * Math.max(.5, .93 ** (level - 1)); }
    }
    if (!order.length && bam.every(b => b.state === 'done') && !flying.some(f => f.t < .5)) { endWait += real; if (endWait > .35) { endWait = 0; finale(); } }
  }
  for (const b of bam) if (b.sq > 0) { b.sq = Math.max(0, b.sq - dt * 4.5); const s = Math.sin(b.sq * 9) * b.sq * .055; b.g.scale.set(1 + s, 1 - s, 1 + s); if (mode === 'play') b.g.position.y = b.y; }
  flying = flying.filter(f => { f.t += dt; f.v.y -= 7 * dt; f.g.position.addScaledVector(f.v, dt); f.g.rotation.x += f.w.x * dt; f.g.rotation.y += f.w.y * dt; f.g.rotation.z += f.w.z * dt; if (f.g.position.y < -3) { dispose(f.g); world.remove(f.g); return false; } return true; });
  if (mode === 'end') { endT += dt; const e = ev.filter(q => q.t <= endT); if (e.length) { ev = ev.filter(q => q.t > endT); e.forEach(q => q.f()); } endK = Math.min(1, endK + dt / 1.6);
    for (const c of cranes) { c.position.x += c.userData.s * dt; c.position.y += Math.sin(clock * 2 + c.userData.p) * .002; c.wings.forEach((w, i) => w.rotation.x = (i ? -1 : 1) * Math.sin(clock * 7 + c.userData.p) * .5); } }
  anim = anim.filter(a => { a.t += a.real ? real : dt; const k = Math.min(1, a.t / a.d); a.f(k); return k < 1; });
  // カメラ
  if (mode === 'end') { // 門松の実寸から距離を逆算して、必ず画面に収める
    const k = endK * endK * (3 - 2 * endK), a = W / H, land = a >= 1, t = Math.tan(Math.PI / 12), D = .55, yB = -.05, yT = (bam.some(b => b.miss) ? L + .3 : Math.max(...bam.map(b => b.h)) + .34) + .8 * (1 - T.MathUtils.smoothstep(endT, 1.5, 2.4)), f = frameBox(showK), nT = 1 - 2 * f.top / H, nB = 1 - 2 * f.bottom / H;
    const z = Math.max((yT - yB - D * t * nB) / (t * (nT - nB)), .98 / (t * a) + .5) * (1 + .1 * (1 - push) * (1 - showK)), cy = (yT / z + yB / (z - D) - t * (nT + nB)) / (1 / z + 1 / (z - D));
    cam.position.set(lerp(shot.x, Math.sin(clock * .25) * .35, k), lerp(shot.y, cy, k), lerp(shot.z, z, k)); if (land) cam.setViewOffset(W, H, -W * .14 * k * showK, 0, W, H); else if (view.v) cam.clearViewOffset(); view.v = land; cam.rotation.y = Math.atan2(cam.position.x, cam.position.z) * k; }
  else { cam.position.set(shot.x, shot.y, shot.z); cam.rotation.set(0, 0, 0); if (mode === 'title') cam.position.x = Math.sin(clock * .3) * .12; } if (clutch || vig > .01) { const z = 1 + .07 * vig; if (mode === 'play') { cam.zoom = z; cam.updateProjectionMatrix(); } } if (mode !== 'play' && cam.zoom !== 1) { cam.zoom = 1; cam.updateProjectionMatrix(); }
  if (shake > .001) { cam.position.x += rnd(-shake, shake); cam.position.y += rnd(-shake, shake); shake *= Math.exp(-real * 11); }
  dawn += (dawnTo - dawn) * Math.min(1, dt * 1.6); back.material.uniforms.dawn.value = dawn; back.material.uniforms.time.value = clock; key.color.setRGB(1, lerp(.78, .66, dawn), lerp(.55, .33, dawn)); const ease = (a, b, q) => a + (b - a) * Math.min(1, dt * q); night = mode === 'end' ? ease(night, nightTo, 3.2) : 0; push = ease(push, pushTo, 2.4); showK = ease(showK, showTo, 3); vig += ((clutch || (slowT > .1 && slow < .03) ? 1 : 0) - vig) * Math.min(1, real * 6); $('vig').style.opacity = vig.toFixed(3);
  const pu = PILLAR.material.uniforms; pu.k.value = mode === 'end' ? ease(pu.k.value, pillarTo, pillarTo > pu.k.value ? 7 : 1.1) : 0; pu.time.value = clock; PILLAR.visible = pu.k.value > .01; if (goldT >= 0) { goldT += dt; P.goldU.value = Math.min(1.3, goldT * .85); }
  key.intensity = 2.7 * (1 - .95 * night); scene.environmentIntensity = .62 * (1 - .86 * night); glow.intensity = night * (4.6 + pu.k.value * 4); bloom.strength = .2 + .3 * night; back.material.uniforms.night.value = night;
  { const S = back.material.uniforms.sun.value; if (tier === 5) { const q = (cam.position.z - BZ) / cam.position.z; S.set(.5 + cam.position.x * (1 - q) / back.scale.x, .5 + (cam.position.y + (1.98 - cam.position.y) * q - back.position.y) / back.scale.y, .062); } else S.set(.5, .555, .049); }
  rim.intensity = (1.6 + dawn * 1.2) * (1 - .8 * night); flakes.uniforms.time.value = clock; flakes.uniforms.s.value = H * dpr / (2 * Math.tan(Math.PI / 12)); puff.tick(dt); spark.tick(dt); chips.tick(dt); coins.tick(dt);
  // 刀の軌跡
  fx.clearRect(0, 0, W, H); const now = performance.now(), q = trail.filter(p => now - p.t < 130); if (q.length > 1) { for (const [c, w] of [['rgba(120,190,255,.35)', 20], ['#fff', 8]]) { fx.fillStyle = c; fx.beginPath(); const s = q.map((p, i) => { const a = q[Math.max(0, i - 1)], b = q[Math.min(q.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.y - a.y) || 1, k = i / (q.length - 1) * w / 2; return [p.x, p.y, -(b.y - a.y) / l * k, (b.x - a.x) / l * k]; }); s.forEach((p, i) => fx[i ? 'lineTo' : 'moveTo'](p[0] + p[2], p[1] + p[3])); s.reverse().forEach(p => fx.lineTo(p[0] - p[2], p[1] - p[3])); fx.fill(); } }
}
let endWait = 0, paused = false;
function frame(n) {
  const raw = (n - lastNow) / 1000; lastNow = n; if (!paused) step(clamp(raw, 0, .05)); if (!lost) comp.render();
  if (raw < .2) { fpsN++; fpsT += raw; if (fpsT > 2.5) { const f = fpsN / fpsT; fpsN = fpsT = 0; if (f < 42 && !DBG) { if (quality > .8) { quality = .75; lighten(); } else if (bloom.enabled) { bloom.enabled = false; quality = .62; key.shadow.mapSize.set(1024, 1024); key.shadow.map?.dispose(); key.shadow.map = null; lighten(); } } } }
  requestAnimationFrame(frame);
}
// ===== 画面まわり =====
const DBG = !RELEASED && location.hash === '#debug';
function title() { mode = 'title'; clear(); bam = [0, 1, 2].map(newBam); result = null; // 見本の門松
  const h = [1.5, 1.93, 1.5], g = [[-.215, .13], [0, -.15], [.215, .13]]; for (const b of bam) world.remove(b.g); kado = new T.Group(); world.add(kado); const s = kado; g.forEach(([x, z], i) => { const b = P.bamboo(h[i], [1, -1, -1][i], C.depth); b.position.set(x, .1, z); s.add(b); }); s.add(P.pot()); for (const y of [.13, .32, .51]) { const r = P.rope(.475, .021); r.position.y = y; s.add(r); } for (let i = 0; i < 11; i++) { const f = i / 10 * 3.9 - .38, p = P.pine(rnd(.95, 1.15)); p.position.set(Math.cos(f) * .33, .55, Math.sin(f) * .3); p.quaternion.setFromUnitVectors(V(0, 1, 0), V(Math.cos(f) * .5, 1, Math.sin(f) * .4).normalize()); s.add(p); }
  for (const x of [-.13, .15]) { const u = P.nanten(); u.position.set(x, .54, .34); u.rotation.set(.35, 0, -x * 1.6); s.add(u); } const u = P.ume(); u.position.set(-.3, .52, .18); u.rotation.z = .35; s.add(u); const m = P.mizuhiki(); m.position.set(0, .34, .53); m.scale.setScalar(1.15); s.add(m); bam = []; const po = W / H < 1; s.position.set(po ? -.28 : 0, 0, po ? 3 : .8); cam.setViewOffset(W, H, 0, H * (po ? clamp(.115 + (844 - H) * .0005, .1, .24) : .13), W, H);
  $('title').hidden = false; $('res').hidden = $('mark').hidden = $('hud').hidden = true; $('nen').textContent = `謹賀新年 ${YEAR}・${ETO}年`; $('zuBtn').textContent = `門松図鑑 ${found.length}/${SHAPES.length}`; }
const toast = t => { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(toast.i); toast.i = setTimeout(() => $('toast').hidden = true, 1600); };
const icon = () => { $('snd').innerHTML = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor"/>${muted ? '<path d="M17 9l5 6M22 9l-5 6"/>' : '<path d="M17 9q2 3 0 6M20 6.500q4 5.500 0 11"/>'}</svg>`; }; icon(); setMuted(muted);
$('go').onclick = () => { unlock(); start(true); };
$('next').onclick = e => { unlock(); if (dbg) { preview(dbg); return; } const ok = e.currentTarget.dataset.ok; if (ok) level++; start(!ok); };
$('snd').onclick = () => { muted = !muted; store.set('mute', muted); setMuted(muted); icon(); };
$('copy').onclick = async () => { try { await navigator.clipboard.writeText(shareText() + (SHARE_URL && '\n' + SHARE_URL)); toast('コピーした'); } catch { toast('コピーできなかった'); } };
$('zu2').onclick = $('zuBtn').onclick = () => { const X = [[6, 8, 6, 1], [6, 8, 6, 1], [6, 8, 6, 1], [6, 7.500, 5, 1], [7, 5, 4, 1], [4, 6, 8, 1], [8, 6, 4, 1], [8, 4, 8, 1], [7, 7, 7, 1], [6, 8, 6, 0], [3, 4, 3, 1], [5, 10, 5, 0], [10, 7, 5, 0], [10, 10, 10, 0]]; $('zu').innerHTML = SHAPES.map(([n], i) => { const ok = found.includes(i); return `<li class="${ok ? '' : 'no'}"><svg viewBox="0 0 30 30" fill="${ok ? '#5f8f33' : '#1d1a1833'}">${X[i].slice(0, 3).map((h, j) => { const x = 1 + j * 10, y = 30 - h * 2.8, s = X[i][3] * (j === 2 ? 3 : -3); return `<path d="M${x} 30V${y - s}L${x + 8} ${y + s}V30z"/>`; }).join('')}</svg>${ok ? n : '？？？'}</li>`; }).join(''); $('zukan').showModal(); };
$('zuX').onclick = () => $('zukan').close();
async function photo() { // 門松の写真に名前と点を入れる
  comp.render(); const c = document.createElement('canvas'), s = 1080, g = c.getContext('2d'); c.width = s; c.height = 1350; const k = Math.max(s / cv.width, 1350 / cv.height), w = cv.width * k, h = cv.height * k, p = V(0, 1.2, 0).project(cam), cx = (p.x + 1) / 2 * w, cy = (1 - p.y) / 2 * h; g.drawImage(cv, clamp(s / 2 - cx, s - w, 0), clamp(600 - cy, 1350 - h, 0), w, h);
  const q = g.createLinearGradient(0, 1060, 0, 1350); q.addColorStop(0, 'rgba(247,249,252,0)'); q.addColorStop(.5, 'rgba(247,249,252,.92)'); g.fillStyle = q; g.fillRect(0, 1000, s, 350); g.fillStyle = '#c8281e'; const f = '"Yuji Boku","Yu Mincho",serif'; g.font = `112px ${f}`; g.fillText(SHAPES[result.k][0], 60, 1240, 700); g.fillStyle = '#1d1a18'; g.font = `38px ${f}`; g.fillText(`門松斬り　謹賀新年 ${YEAR}`, 62, 1305); g.textAlign = 'right'; g.font = `120px ${f}`; g.fillText(result.pts + '点', 1020, 1250); return new Promise(r => c.toBlob(r, 'image/jpeg', .92));
}
let dl = null; if (self.claude?.use) self.claude.use('downloads').then(d => { if (d) { dl = d; $('save').hidden = false; } }).catch(() => {}); else $('save').hidden = false;
$('save').onclick = async () => { const b = await photo(), n = `kadomatsu-${result.pts}.jpg`; try { if (dl) await dl.save({ filename: n, data: b }); else { const F = new File([b], n, { type: b.type }); if (navigator.canShare?.({ files: [F] }) && matchMedia('(pointer:coarse)').matches) await navigator.share({ files: [F], text: shareText() }); else { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = n; a.click(); } } } catch { /* 本人がやめた */ } };
let rz = 0, lost = false;
addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (innerWidth === W && innerHeight === H) return; resize(); layout(); if (!lost) comp.render(); if (mode === 'title') title(); }, 120); });
$('c').addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; });
$('c').addEventListener('webglcontextrestored', () => setTimeout(() => { bakeEnv(); bgScene.environment = scene.environment; resize(); lost = false; }, 0));
if (DBG) self.G = { world, get kado() { return kado; }, low() { quality = .62; bloom.enabled = false; lighten(); }, set paused(v) { paused = v; }, state: () => ({ mode, down: !!down, tris: renderer.info.memory.geometries, tex: renderer.info.memory.textures, prog: renderer.info.programs.length, kids: world.children.length, level, streak }), start, cut, step, title, get bam() { return bam; }, set level(v) { level = v; }, set seen(v) { seen = v; }, get mode() { return mode; }, photo, C, V, get cam() { return cam; }, get result() { return result; }, renderer };
{ const m = new T.Mesh(new T.PlaneGeometry(.01, .01), P.goldMat); m.position.y = -50; m.frustumCulled = false; scene.add(m); // 本番の一瞬で固まらないよう先に用意
  PILLAR.visible = RING.visible = true; renderer.setRenderTarget(comp.renderTarget1); renderer.compile(scene, cam); renderer.setRenderTarget(null); PILLAR.visible = RING.visible = false; }
resize(); layout(); title(); self.kdmOK = true; requestAnimationFrame(n => { lastNow = n; frame(n); $('load').style.opacity = 0; setTimeout(() => $('load').remove(), 500); });
