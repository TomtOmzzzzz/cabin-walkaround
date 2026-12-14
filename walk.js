// Clare cabin: walk-around (first person) of the finished cabin, three.js.
// Built by make_walk.py: the materials block below is copied from the animation's main.js, so both stay in step.
// Controls: click to start, W A S D or arrow keys to walk, mouse to look, Shift to walk faster, C to crouch, Space to
// jump, Esc to pause (the pause card has a mouse speed slider).
// Embeddable: the page fills whatever frame it is put in (iframe with allow="fullscreen; pointer-lock").
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Octree } from 'three/addons/math/Octree.js';
import { Capsule } from 'three/addons/math/Capsule.js';

const q = new URLSearchParams(location.search);
// phones and tablets (a touch screen as the main pointer), or ?touch: on-screen controls and lighter graphics
const TOUCH = q.has('touch') || matchMedia('(pointer: coarse)').matches;
const LITE = q.has('lite') || TOUCH;                     // ?lite: no ambient occlusion, smaller shadows (slow laptops)
// v2: eye level 1.65 m (a person about 1.77 m tall; v1 used 1.75 m at the eyes, which felt too tall)
const EYE = 1.65;                                        // eye height above the floor you stand on (m)
const RAD = 0.25;                                        // body radius (m): fits the 0.8 m doorways
const WALK = 2.0, RUN = 4.5;                             // m/s (v2: faster, Shift much faster)
const CROUCH_DROP = 0.6, CROUCH_SPEED = 0.9, JUMP_V = 3.2;   // crouch: eye 0.6 m lower, slow; jump about 0.5 m

// Blender Z-up (x, y, z) -> three Y-up (x, z, -y)
const toY = (x, y, z) => new THREE.Vector3(x, z, -y);

// ------------------------------------------------------------------ renderer
const host = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, LITE ? 1 : 1.5));
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
host.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;
{
  const c = document.createElement('canvas'); c.width = 4; c.height = 512;
  const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 512);
  gr.addColorStop(0.0, '#b5b6b9'); gr.addColorStop(0.45, '#d9d9db'); gr.addColorStop(1.0, '#e8e8e8');
  g.fillStyle = gr; g.fillRect(0, 0, 4, 512);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  scene.background = t;
}

// ------------------------------------------------------------------ lights (as the animation)
const CEN = toY(8.0, 4.3, 1.8);
const key = new THREE.DirectionalLight(0xffffff, 3.2);
key.position.copy(toY(8.0 - 9, 4.3 - 12, 16)); key.target.position.copy(CEN);
key.castShadow = true;
key.shadow.mapSize.set(LITE ? 2048 : 4096, LITE ? 2048 : 4096);
Object.assign(key.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 60 });
key.shadow.radius = 4; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02;
scene.add(key, key.target);
const rim = new THREE.DirectionalLight(0xf2f5ff, 1.1);
rim.position.copy(toY(8.0 + 14, 4.3 + 10, 9)); rim.target.position.copy(CEN); scene.add(rim, rim.target);
const top = new THREE.DirectionalLight(0xffffff, 0.8);
top.position.copy(toY(8.0, 4.3, 12)); top.target.position.copy(CEN); scene.add(top, top.target);
const hemi = new THREE.HemisphereLight(0xf4f6fa, 0xb8b4ac, 0.55);
scene.add(hemi);
const GROUND = -0.3;                                     // site ground level (three y)
const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.ShadowMaterial({ opacity: 0.28 }));
ground.rotation.x = -Math.PI / 2; ground.position.set(7.8, GROUND, -4.3); ground.receiveShadow = true;
scene.add(ground);
let BOUND_RECT = null; const extraColliders = [];
const PLAIN = { bg: scene.background, hc: hemi.color.clone(), hg: hemi.groundColor.clone() };
const _preScenery = new Set(scene.children);
// ------------------------------------------------------------------ scenery (scenery build)
// Everything here is made in code (no downloaded models): sky with clouds, grass paddock with rolling hills beyond,
// gum trees, tussocks, granite boulders, a gravel path to the deck steps, vine rows on a far hill, and a post-and-wire
// paddock fence that is also the walking boundary. Coordinates are Blender metres (x east, y back) unless noted.
{
  const rnd = (() => { let a = 20261213; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })();
  const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  const vnoise = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  const fbm = (x, y) => { let s = 0, amp = 0.5, f = 1; for (let i = 0; i < 5; i++) { s += amp * vnoise(x * f, y * f); f *= 2.03; amp *= 0.5; } return s; };
  const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const CX = 8, CY = 4.3;
  const FENCE = { x0: -18, x1: 34, y0: -20, y1: 28 };
  BOUND_RECT = { x0: FENCE.x0 + 0.6, x1: FENCE.x1 - 0.6, y0: FENCE.y0 + 0.6, y1: FENCE.y1 - 0.6 };
  // ground height (three y): flat site inside 45 m, rolling hills beyond, rising further out
  const hB = (x, y) => {
    const r = Math.hypot(x - CX, y - CY);
    return GROUND + sstep(45, 150, r) * (fbm(x / 110 + 3.1, y / 110 - 1.7) * 34 - 4) + sstep(180, 360, r) * 22;
  };
  const P = (x, y, z) => new THREE.Vector3(x, z, -y);              // Blender -> three (z already a three height)
  const canvasTexture = (w, h, draw, repeat = true) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  };
  const mergeGeos = (list) => {
    const parts = list.map(g => g.index ? g.toNonIndexed() : g);
    let n = 0; for (const g of parts) n += g.attributes.position.count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
    let o = 0;
    for (const g of parts) {
      pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
      if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
      o += g.attributes.position.count;
    }
    const m = new THREE.BufferGeometry();
    m.setAttribute('position', new THREE.BufferAttribute(pos, 3)); m.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    m.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return m;
  };

  // ---- sky: blue overhead, pale haze at the horizon, the sun where the key light comes from, soft clouds
  const sunDir = toY(-9, -12, 16).normalize();
  const HOR = new THREE.Color().setRGB(0.78, 0.84, 0.88, THREE.LinearSRGBColorSpace);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(360, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    uniforms: { sunDir: { value: sunDir }, hor: { value: new THREE.Vector3(HOR.r, HOR.g, HOR.b) } },
    vertexShader: `varying vec3 vDir;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vDir = w.xyz - cameraPosition;
        gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `varying vec3 vDir; uniform vec3 sunDir; uniform vec3 hor;
      float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n2(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(h2(i), h2(i + vec2(1, 0)), u.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), u.x), u.y); }
      float fb(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * n2(p); p *= 2.02; a *= 0.5; } return s; }
      void main() {
        vec3 d = normalize(vDir); float y = max(d.y, 0.0);
        vec3 zen = vec3(0.20, 0.40, 0.74);
        vec3 c = mix(hor, zen, pow(y, 0.5));
        float sd = max(dot(d, normalize(sunDir)), 0.0);
        c += vec3(1.0, 0.93, 0.78) * (pow(sd, 900.0) * 6.0 + pow(sd, 14.0) * 0.22);
        if (d.y > 0.0) {
          vec2 uv = d.xz / (d.y + 0.12) * 1.3;
          float cl = smoothstep(0.50, 0.80, fb(uv + vec2(3.0, 7.0)));
          c = mix(c, vec3(0.96, 0.96, 0.97), cl * 0.8 * smoothstep(0.02, 0.3, d.y));
        } else c = hor;
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` }));
  sky.renderOrder = -10; sky.frustumCulled = false;
  scene.add(sky);
  scene.background = null;
  scene.fog = new THREE.Fog(HOR, 70, 370);
  hemi.color.set(0xe2ebf5); hemi.groundColor.set(0x8b8a5e);
  ground.visible = false;

  // ---- ground: a polar mesh round the cabin, dense near it; colour from dry/green grass noise, texture for detail
  const grassTex = canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#c4c4c4'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) {
      const x = rnd() * w, y = rnd() * h, l = 3 + rnd() * 7, a = -Math.PI / 2 + (rnd() - 0.5) * 0.9, v = 150 + rnd() * 105 | 0;
      g.strokeStyle = `rgb(${v},${v},${v})`; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
  });
  grassTex.repeat.set(1, 1);
  {
    const K = 120, S = 180, RMAX = 395;
    const pos = [], col = [], uv = [], idx = [];
    const cA = new THREE.Color(0x78844b), cB = new THREE.Color(0xae9f60), cF = new THREE.Color(0x56653a), tc = new THREE.Color();
    for (let k = 0; k <= K; k++) {
      const r = RMAX * Math.pow(k / K, 2.2);
      for (let s = 0; s < S; s++) {
        const a = s / S * Math.PI * 2, x = CX + r * Math.cos(a), y = CY + r * Math.sin(a);
        pos.push(x, hB(x, y), -y); uv.push(x / 2.5, y / 2.5);
        tc.copy(cA).lerp(cB, sstep(0.35, 0.72, fbm(x / 22, y / 22)));
        tc.lerp(cF, sstep(0.5, 0.75, fbm(x / 60 + 9, y / 60 + 4)) * sstep(50, 120, r) * 0.8);
        col.push(tc.r, tc.g, tc.b);
      }
    }
    for (let k = 0; k < K; k++) for (let s = 0; s < S; s++) {
      const i0 = k * S + s, i1 = k * S + (s + 1) % S, i2 = (k + 1) * S + s, i3 = (k + 1) * S + (s + 1) % S;
      idx.push(i0, i1, i2, i1, i3, i2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    if (g.attributes.normal.getY(S * 5) < 0) { idx.reverse(); g.setIndex(idx); g.computeVertexNormals(); }
    const terrain = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: grassTex, vertexColors: true, roughness: 1, metalness: 0 }));
    terrain.receiveShadow = true; scene.add(terrain);
  }

  // ---- gravel path from the south to the deck steps (east side)
  const pathPts = [[9.2, -19], [9.6, -9], [12.6, -3.6], [16.0, 0.8], [16.6, 4.2], [15.0, 5.7]];
  const curve = new THREE.CatmullRomCurve3(pathPts.map(([x, y]) => P(x, y, GROUND + 0.012)));
  const pathS = curve.getSpacedPoints(90);
  {
    const gravel = canvasTexture(256, 256, (g, w, h) => {
      g.fillStyle = '#b9b2a2'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 5000; i++) { const v = 120 + rnd() * 110 | 0; g.fillStyle = `rgb(${v},${v - 6},${v - 16})`;
        g.beginPath(); g.arc(rnd() * w, rnd() * h, 0.6 + rnd() * 1.8, 0, 7); g.fill(); }
    });
    const pos = [], uv = [], idx = [], W2 = 0.65;
    let len = 0;
    for (let i = 0; i < pathS.length; i++) {
      const p = pathS[i], t = curve.getTangentAt(i / (pathS.length - 1)), sdx = -t.z, sdz = t.x, n = Math.hypot(sdx, sdz);
      if (i) len += p.distanceTo(pathS[i - 1]);
      pos.push(p.x + sdx / n * W2, p.y, p.z + sdz / n * W2, p.x - sdx / n * W2, p.y, p.z - sdz / n * W2);
      uv.push(0, len / 1.3, 1, len / 1.3);
      if (i) { const a = (i - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    if (g.attributes.normal.getY(0) < 0) { idx.reverse(); g.setIndex(idx); g.computeVertexNormals(); }
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: gravel, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    m.receiveShadow = true; scene.add(m);
  }
  const nearPath = (x, y, d) => pathS.some(p => Math.hypot(p.x - x, -p.z - y) < d);
  // keep clear: the cabin and its pad, the open view from the start, the path
  const excluded = (x, y, pad = 0) => (x > -1.5 - pad && x < 18.5 + pad && y > -3 - pad && y < 10.5 + pad)
    || (x > 2 && x < 17 && y > -19 && y < -2) || nearPath(x, y, 2.0 + pad);
  const inVines = (x, y) => x > 60 && x < 186 && y > 46 && y < 150;

  // ---- gum trees: pale streaky bark, a bent trunk, a few rising limbs, sparse hanging leaf clumps (leaf cards)
  const barkTex = canvasTexture(128, 512, (g, w, h) => {
    g.fillStyle = '#d3cbbb'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) {
      const c = ['#a99f8e', '#e4dfd4', '#c7a689', '#b8b1a3', '#8f877a'][rnd() * 5 | 0];
      g.fillStyle = c; g.globalAlpha = 0.35 + rnd() * 0.5;
      g.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 14, 10 + rnd() * 90);
    }
    g.globalAlpha = 1;
  });
  const leafTex = canvasTexture(256, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const cols = ['#5c6b48', '#6f7f57', '#87966a', '#4f5c3e', '#7a8658', '#94946a'];
    for (let i = 0; i < 140; i++) {
      const rr = Math.sqrt(rnd()) * w * 0.4, aa = rnd() * Math.PI * 2;
      const x = w / 2 + Math.cos(aa) * rr, y = h / 2 + Math.sin(aa) * rr * 0.8, a = Math.PI / 2 + (rnd() - 0.5) * 1.2;
      g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = cols[rnd() * cols.length | 0];
      g.beginPath(); g.ellipse(0, 0, 15 + rnd() * 9, 3.2 + rnd() * 1.6, 0, 0, 7); g.fill(); g.restore();
    }
  }, false);
  // no mipmaps on the leaf cards: averaged far-away mip levels turn each card into a faint square
  leafTex.generateMipmaps = false; leafTex.minFilter = THREE.LinearFilter;
  const barkMat = new THREE.MeshStandardMaterial({ map: barkTex, roughness: 0.9 });
  const leafMat = new THREE.MeshStandardMaterial({ map: leafTex, alphaTest: 0.45, roughness: 0.85 });
  const leafDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: leafTex, alphaTest: 0.45 });
  const UP = new THREE.Vector3(0, 1, 0);
  function limb(r0, r1, from, to, seg = 6) {
    const L = from.distanceTo(to), g = new THREE.CylinderGeometry(r1, r0, L, seg, 4, true);
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * L / 2.5);
    g.translate(0, L / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, to.clone().sub(from).normalize()));
    g.translate(from.x, from.y, from.z);
    return g;
  }
  function treeVariant() {
    const H = 9 + rnd() * 5, wood = [], leaves = [], tips = [];
    const lean = new THREE.Vector3((rnd() - 0.5) * 0.9, 0, (rnd() - 0.5) * 0.9);
    const p0 = new THREE.Vector3(0, -0.2, 0), p1 = new THREE.Vector3(0, H * 0.35, 0).add(lean.clone().multiplyScalar(0.4)),
      p2 = new THREE.Vector3(0, H * 0.62, 0).add(lean);
    wood.push(limb(0.34, 0.26, p0, p1, 9), limb(0.26, 0.17, p1, p2, 8));
    const nL = 4 + (rnd() * 2 | 0);
    for (let i = 0; i < nL; i++) {
      const az = i / nL * Math.PI * 2 + rnd() * 0.8, el = 0.55 + rnd() * 0.55, L = H * (0.22 + rnd() * 0.16);
      const from = p1.clone().lerp(p2, 0.3 + rnd() * 0.7);
      const to = from.clone().add(new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)).multiplyScalar(L));
      wood.push(limb(0.13, 0.05, from, to, 6)); tips.push(to);
      const mid = from.clone().lerp(to, 0.6); tips.push(mid.add(new THREE.Vector3((rnd() - 0.5) * 1.5, 0.6, (rnd() - 0.5) * 1.5)));
    }
    tips.push(p2.clone().add(new THREE.Vector3(0, H * 0.12, 0)));
    for (const t of tips) {
      const n = 12 + (rnd() * 8 | 0);
      for (let i = 0; i < n; i++) {
        const s = 1.4 + rnd() * 1.0, g = new THREE.PlaneGeometry(s, s);
        g.rotateX((rnd() - 0.5) * 1.2); g.rotateY(rnd() * Math.PI); g.rotateZ((rnd() - 0.5) * 0.6);
        const o = new THREE.Vector3((rnd() - 0.5) * 3.2, (rnd() - 0.65) * 1.8, (rnd() - 0.5) * 3.2);
        g.translate(t.x + o.x, t.y + o.y, t.z + o.z);
        const nor = g.attributes.normal, dn = o.clone().add(new THREE.Vector3(0, 0.9, 0)).normalize();
        for (let k = 0; k < nor.count; k++) nor.setXYZ(k, dn.x, dn.y, dn.z);   // canopy shading, not card shading
        const back = g.clone(), ix = back.index.array;
        for (let k = 0; k < ix.length; k += 3) { const t = ix[k + 1]; ix[k + 1] = ix[k + 2]; ix[k + 2] = t; }
        leaves.push(g, back);
      }
    }
    return { wood: mergeGeos(wood), leaf: mergeGeos(leaves), H };
  }
  const VARIANTS = [treeVariant(), treeVariant(), treeVariant(), treeVariant()];
  const near = [], belt = [], far = [];
  const spaced = (list, x, y, d) => list.every(([a, b]) => Math.hypot(a - x, b - y) > d);
  for (let tries = 0; tries < 4000 && near.length < 8; tries++) {
    const x = FENCE.x0 + 2 + rnd() * (FENCE.x1 - FENCE.x0 - 4), y = FENCE.y0 + 2 + rnd() * (FENCE.y1 - FENCE.y0 - 4);
    if (!excluded(x, y, 2.5) && spaced(near, x, y, 8)) near.push([x, y]);
  }
  for (let tries = 0; tries < 6000 && belt.length < 38; tries++) {
    const side = rnd() * 4 | 0, out = 2 + rnd() * 14;
    const x = side < 2 ? FENCE.x0 - 14 + rnd() * (FENCE.x1 - FENCE.x0 + 28) : side === 2 ? FENCE.x0 - out : FENCE.x1 + out;
    const y = side >= 2 ? FENCE.y0 - 14 + rnd() * (FENCE.y1 - FENCE.y0 + 28) : side === 0 ? FENCE.y0 - out : FENCE.y1 + out;
    if (x > FENCE.x0 - 1 && x < FENCE.x1 + 1 && y > FENCE.y0 - 1 && y < FENCE.y1 + 1) continue;
    if (!nearPath(x, y, 3) && spaced(belt, x, y, 5)) belt.push([x, y]);
  }
  for (let tries = 0; tries < 20000 && far.length < 340; tries++) {
    const a = rnd() * Math.PI * 2, r = 62 + Math.sqrt(rnd()) * 270, x = CX + r * Math.cos(a), y = CY + r * Math.sin(a);
    if (inVines(x, y) || fbm(x / 70 + 5, y / 70 + 2) < 0.47) continue;
    far.push([x, y]);
  }
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
  function plant(list, shadow) {
    const byV = VARIANTS.map(() => []);
    for (const p of list) byV[rnd() * VARIANTS.length | 0].push(p);
    VARIANTS.forEach((v, i) => {
      const L = byV[i]; if (!L.length) return;
      const wood = new THREE.InstancedMesh(v.wood, barkMat, L.length), leaf = new THREE.InstancedMesh(v.leaf, leafMat, L.length);
      L.forEach(([x, y], k) => {
        const s = 0.8 + rnd() * 0.45;
        q.setFromAxisAngle(UP, rnd() * Math.PI * 2); sc.set(s, s * (0.9 + rnd() * 0.25), s);
        mtx.compose(P(x, y, hB(x, y)), q, sc); wood.setMatrixAt(k, mtx); leaf.setMatrixAt(k, mtx);
      });
      wood.castShadow = leaf.castShadow = shadow; wood.receiveShadow = leaf.receiveShadow = true;
      leaf.customDepthMaterial = leafDepth;
      scene.add(wood, leaf);
    });
  }
  plant(near, true); plant(belt, true); plant(far, false);
  // trunks are solid (the near ones inside the fence)
  for (const [x, y] of near) {
    const c = P(x, y, 0), R = 0.36, pts = [];
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; pts.push([c.x + Math.cos(a) * R, c.z + Math.sin(a) * R]); }
    for (let i = 0; i < 8; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % 8], y0 = GROUND - 0.5, y1 = GROUND + 3.5;
      extraColliders.push(new THREE.Triangle(new THREE.Vector3(ax, y0, az), new THREE.Vector3(bx, y0, bz), new THREE.Vector3(bx, y1, bz)),
                          new THREE.Triangle(new THREE.Vector3(ax, y0, az), new THREE.Vector3(bx, y1, bz), new THREE.Vector3(ax, y1, az)));
    }
  }

  // ---- tussocks (crossed grass cards) scattered in the paddock and just beyond the fence
  {
    const tex = canvasTexture(128, 128, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      for (let i = 0; i < 70; i++) {
        const c = ['#b8a56a', '#9c8f58', '#7f8a4c', '#c9b97f', '#6f7a43'][rnd() * 5 | 0];
        g.strokeStyle = c; g.lineWidth = 1.2 + rnd() * 1.4;
        const x0 = w / 2 + (rnd() - 0.5) * 18, ang = (rnd() - 0.5) * 1.5, L = h * (0.45 + rnd() * 0.5);
        g.beginPath(); g.moveTo(x0, h); g.quadraticCurveTo(x0 + Math.sin(ang) * L * 0.4, h - L * 0.6, x0 + Math.sin(ang) * L, h - L); g.stroke();
      }
    }, false);
    const parts = [];
    for (let i = 0; i < 3; i++) { const g = new THREE.PlaneGeometry(0.9, 0.7); g.translate(0, 0.33, 0); g.rotateY(i * Math.PI / 3); parts.push(g); }
    const geo = mergeGeos(parts); const nor = geo.attributes.normal; for (let k = 0; k < nor.count; k++) nor.setXYZ(k, 0, 1, 0);
    const pts = [];
    for (let tries = 0; tries < 30000 && pts.length < 1100; tries++) {
      const x = FENCE.x0 - 20 + rnd() * (FENCE.x1 - FENCE.x0 + 40), y = FENCE.y0 - 20 + rnd() * (FENCE.y1 - FENCE.y0 + 40);
      if (excluded(x, y, 1.5) || fbm(x / 9, y / 9) < 0.5) continue;
      pts.push([x, y]);
    }
    const m = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 1 }), pts.length);
    pts.forEach(([x, y], k) => { const s = 0.35 + rnd() * 0.6; q.setFromAxisAngle(UP, rnd() * 6.3); sc.set(s, s * (0.8 + rnd() * 0.5), s);
      mtx.compose(P(x, y, hB(x, y) - 0.03), q, sc); m.setMatrixAt(k, mtx); });
    m.receiveShadow = true; scene.add(m);
  }

  // ---- granite boulders, some half buried; the ones inside the fence are solid
  {
    const rockVariant = () => {
      const g = new THREE.IcosahedronGeometry(1, 3), p = g.attributes.position, o = rnd() * 50, cols = [];
      const base = new THREE.Color(0x8e8b84), lich = new THREE.Color(0xa9a46e), dark = new THREE.Color(0x67645e), c = new THREE.Color();
      for (let i = 0; i < p.count; i++) {
        const v = new THREE.Vector3().fromBufferAttribute(p, i);
        const n = vnoise(v.x * 1.7 + o, v.y * 1.7 + v.z * 1.3) * 0.45 + vnoise(v.x * 4 + o, v.z * 4 - v.y) * 0.15;
        v.multiplyScalar(0.75 + n); v.y *= 0.62; p.setXYZ(i, v.x, v.y, v.z);
        c.copy(base).lerp(dark, vnoise(v.x * 6 + o, v.z * 6) * 0.5).lerp(lich, sstep(0.62, 0.8, vnoise(v.x * 9, v.z * 9 + o)) * 0.7);
        cols.push(c.r, c.g, c.b);
      }
      g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); g.computeVertexNormals();
      return g;
    };
    const rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
    const spots = [];
    for (let tries = 0; tries < 5000 && spots.length < 12; tries++) {
      const x = FENCE.x0 + 1.5 + rnd() * (FENCE.x1 - FENCE.x0 - 3), y = FENCE.y0 + 1.5 + rnd() * (FENCE.y1 - FENCE.y0 - 3);
      if (!excluded(x, y, 1.5) && spaced(near, x, y, 3) && spaced(spots, x, y, 6)) spots.push([x, y]);
    }
    for (let tries = 0; tries < 5000 && spots.length < 50; tries++) {
      const a = rnd() * 6.3, r = 36 + rnd() * 120, x = CX + r * Math.cos(a), y = CY + r * Math.sin(a);
      if (!inVines(x, y)) spots.push([x, y]);
    }
    spots.forEach(([x, y], k) => {
      const m = new THREE.Mesh(rockVariant(), rockMat), s = k < 12 ? 0.5 + rnd() * 0.9 : 0.8 + rnd() * 2.2;
      m.scale.set(s * (1 + rnd() * 0.5), s, s * (1 + rnd() * 0.4)); m.rotation.y = rnd() * 6.3;
      m.position.copy(P(x, y, hB(x, y) - s * 0.15)); m.castShadow = m.receiveShadow = true; scene.add(m);
      if (k < 12) {
        m.updateMatrixWorld(true);
        const g = m.geometry, p = g.attributes.position, ix = g.index, at = (i) => ix ? ix.getX(i) : i;
        const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
        for (let i = 0; i < (ix ? ix.count : p.count); i += 3) {
          a.fromBufferAttribute(p, at(i)).applyMatrix4(m.matrixWorld); b.fromBufferAttribute(p, at(i + 1)).applyMatrix4(m.matrixWorld);
          c.fromBufferAttribute(p, at(i + 2)).applyMatrix4(m.matrixWorld);
          extraColliders.push(new THREE.Triangle(a.clone(), b.clone(), c.clone()));
        }
      }
    });
  }

  // ---- vine rows on a far hillside (north-east)
  {
    const hedge = new THREE.BoxGeometry(0.75, 1.15, 3.0);
    const vineMat = new THREE.MeshStandardMaterial({ color: 0x5f7d36, map: grassTex, roughness: 1 });
    const rows = [];
    for (let x = 66; x < 182; x += 2.8) for (let y = 52; y < 146; y += 3.0) rows.push([x, y]);
    const m = new THREE.InstancedMesh(hedge, vineMat, rows.length);
    rows.forEach(([x, y], k) => { q.identity(); sc.set(1, 1, 1); mtx.compose(P(x, y, hB(x, y) + 0.6), q, sc); m.setMatrixAt(k, mtx); });
    m.receiveShadow = true; scene.add(m);
  }

  // ---- post-and-wire paddock fence: the edge of the walk
  {
    const posts = [];
    const sideRun = (x0, y0, x1, y1) => { const L = Math.hypot(x1 - x0, y1 - y0), n = Math.round(L / 3);
      for (let i = 0; i < n; i++) posts.push([x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n]); };
    const { x0, x1, y0, y1 } = FENCE;
    sideRun(x0, y0, x1, y0); sideRun(x1, y0, x1, y1); sideRun(x1, y1, x0, y1); sideRun(x0, y1, x0, y0);
    const pg = new THREE.CylinderGeometry(0.055, 0.065, 1.3, 7); pg.translate(0, 0.62, 0);
    const pm = new THREE.InstancedMesh(pg, new THREE.MeshStandardMaterial({ color: 0x7d6a52, roughness: 0.95 }), posts.length);
    posts.forEach(([x, y], k) => { q.setFromAxisAngle(UP, rnd() * 6.3); sc.set(1, 0.92 + rnd() * 0.15, 1);
      mtx.compose(P(x, y, GROUND), q, sc); pm.setMatrixAt(k, mtx); });
    pm.castShadow = pm.receiveShadow = true; scene.add(pm);
    const wireMat = new THREE.MeshStandardMaterial({ color: 0x9a9da0, metalness: 0.6, roughness: 0.5 });
    for (const h of [0.45, 0.8, 1.12]) {
      for (const [ax, ay, bx, by] of [[x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]]) {
        const A = P(ax, ay, GROUND + h), B = P(bx, by, GROUND + h), L = A.distanceTo(B);
        const w = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, L, 4), wireMat);
        w.position.copy(A).lerp(B, 0.5); w.quaternion.setFromUnitVectors(UP, B.clone().sub(A).normalize()); scene.add(w);
      }
    }
  }
}

const sceneryObjs = scene.children.filter(o => !_preScenery.has(o));
const PADDOCK = { bg: scene.background, fog: scene.fog, hc: hemi.color.clone(), hg: hemi.groundColor.clone() };
let SCENERY_ON = true;


// ------------------------------------------------------------------ materials (rebuilt from the Blender values)
const lin = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace);
const css = (r, g, b) => '#' + lin(r, g, b).getHexString();
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function canvasTex(kind, c1, c2, metres) {
  const N = 512, c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d');
  g.fillStyle = css(...c1); g.fillRect(0, 0, N, N);
  if (kind === 'osb') {                       // pressed strands
    for (let i = 0; i < 2600; i++) {
      const t = rnd(); g.fillStyle = css(...c1.map((v, k) => v + (c2[k] - v) * t));
      g.save(); g.translate(rnd() * N, rnd() * N); g.rotate(rnd() * Math.PI);
      g.fillRect(-14, -3, 28 + rnd() * 20, 5 + rnd() * 3); g.restore();
    }
  } else if (kind === 'wood') {               // vertical grain
    for (let x = 0; x < N; x++) {
      const t = 0.5 + 0.5 * Math.sin(x * 0.21 + 3 * Math.sin(x * 0.013)) * Math.sin(x * 0.047);
      g.fillStyle = css(...c1.map((v, k) => v + (c2[k] - v) * t * 0.8)); g.fillRect(x, 0, 1, N);
    }
    for (let i = 0; i < 90; i++) {
      g.strokeStyle = css(...c2); g.globalAlpha = 0.25; const x = rnd() * N;
      g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + 8, N * 0.3, x - 8, N * 0.7, x, N); g.stroke();
    }
    g.globalAlpha = 1;
  } else if (kind === 'marble') {             // white stone with soft grey veins (13 Dec, vanity top)
    g.lineCap = 'round';
    for (let i = 0; i < 26; i++) {
      g.strokeStyle = css(...c2); g.globalAlpha = 0.18 + rnd() * 0.3; g.lineWidth = 0.8 + rnd() * 2.2;
      let x = rnd() * N, y = rnd() * N; g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += (rnd() - 0.3) * 90; y += (rnd() - 0.5) * 60; g.lineTo(x, y); }
      g.stroke();
    }
    g.globalAlpha = 1;
  } else if (kind === 'tile') {
    g.fillStyle = css(...c2);
    for (let i = 0; i < 900; i++) { g.globalAlpha = 0.15; g.fillRect(rnd() * N, rnd() * N, 6, 6); }
    g.globalAlpha = 1; g.strokeStyle = '#8a8a8a'; g.lineWidth = 3; g.strokeRect(0, 0, N, N);
  } else {                                    // blotchy noise (wool, stone)
    for (let i = 0; i < 1500; i++) {
      const t = rnd(); g.fillStyle = css(...c1.map((v, k) => v + (c2[k] - v) * t)); g.globalAlpha = 0.35;
      g.beginPath(); g.arc(rnd() * N, rnd() * N, 4 + rnd() * 18, 0, 6.3); g.fill();
    }
    g.globalAlpha = 1;
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / metres, 1 / metres); t.anisotropy = 8;
  return t;
}

const std = (rgb, metal, rough, extra = {}) => new THREE.MeshStandardMaterial({ color: lin(...rgb), metalness: metal, roughness: rough, ...extra });
const tex = (rgb, rgb2, rough, kind, m) => std([1, 1, 1], 0, rough, { map: canvasTex(kind, rgb, rgb2, m) });
const MAT = {
  galvanised_steel: std([0.55, 0.57, 0.60], 1.0, 0.30),
  black_painted_steel: std([0.035, 0.035, 0.04], 0.5, 0.42),
  concrete: std([0.36, 0.36, 0.35], 0, 0.9),
  pier_steel: std([0.05, 0.05, 0.055], 0.6, 0.45),
  fibre_cement_floor_sheet: std([0.55, 0.55, 0.53], 0, 0.85),
  osb: tex([0.78, 0.60, 0.36], [0.55, 0.38, 0.20], 0.8, 'osb', 0.6),
  foil_wrap: std([0.82, 0.83, 0.85], 1.0, 0.28),
  standing_seam_cladding: std([0.045, 0.047, 0.05], 0.75, 0.38),
  glass: new THREE.MeshPhysicalMaterial({ color: lin(0.92, 0.95, 0.96), roughness: 0.03, metalness: 0, transparent: true,
    opacity: 0.22, depthWrite: false, envMapIntensity: 1.6, side: THREE.DoubleSide }),
  window_frame: std([0.03, 0.03, 0.035], 0.4, 0.4),
  pipe_hot: std([0.75, 0.08, 0.06], 0, 0.35), pipe_cold: std([0.06, 0.25, 0.75], 0, 0.35),
  pvc_waste: std([0.62, 0.63, 0.64], 0, 0.45), conduit: std([0.95, 0.45, 0.05], 0, 0.45),
  switchboard: std([0.8, 0.8, 0.8], 0, 0.5),
  glass_wool: tex([0.95, 0.80, 0.25], [0.80, 0.62, 0.15], 1.0, 'noise', 0.5),
  oak_grain_panel: tex([0.62, 0.44, 0.25], [0.48, 0.32, 0.17], 0.55, 'wood', 1.2),
  stone_grey_panel: tex([0.42, 0.42, 0.41], [0.30, 0.30, 0.30], 0.6, 'noise', 0.8),
  oak_spc_floor: tex([0.66, 0.50, 0.32], [0.52, 0.38, 0.22], 0.5, 'wood', 1.2),
  grey_floor_tile: tex([0.40, 0.40, 0.40], [0.30, 0.30, 0.30], 0.5, 'tile', 0.6),
  composite_decking: tex([0.46, 0.25, 0.08], [0.35, 0.18, 0.06], 0.6, 'wood', 1.0),   // Classic Teak #B4894F (P275 §4)
  black_joinery: std([0.025, 0.025, 0.028], 0, 0.45),
  black_stone_bench: std([0.05, 0.05, 0.05], 0, 0.25),
  white_ceramic: std([0.9, 0.9, 0.88], 0, 0.15),
  linen: std([0.85, 0.84, 0.82], 0, 0.9),
  timber_battens: tex([0.62, 0.44, 0.25], [0.48, 0.32, 0.17], 0.55, 'wood', 1.2),
  stainless: std([0.8, 0.8, 0.8], 1.0, 0.25),
  // kitchen (12 Dec, P275 palette): dark stone benchtop #3E3B38, matte black tapware, Burlap seats, slate table top
  dark_stone_benchtop: tex([0.048, 0.043, 0.038], [0.03, 0.028, 0.025], 0.3, 'noise', 0.4),
  matte_black_tapware: std([0.02, 0.02, 0.022], 0.3, 0.55),
  burlap_fabric: std([0.58, 0.50, 0.40], 0, 0.95),
  slate_table_top: std([0.03, 0.03, 0.028], 0, 0.35),
  fridge_glass_door: std([0.03, 0.035, 0.04], 0.6, 0.15),
  // main room and deck (12 Dec, clip 7, P275 palette)
  monument_joinery: std([0.042, 0.045, 0.043], 0, 0.45),
  cinnamon_leather: std([0.24, 0.11, 0.06], 0, 0.5),
  tv_screen: std([0.01, 0.01, 0.012], 0.2, 0.1),
  teal_ceramic: std([0.04, 0.26, 0.26], 0, 0.3),
  cream_cushion: std([0.78, 0.74, 0.65], 0, 0.9),
  picture_print: std([0.55, 0.50, 0.44], 0, 0.8),
  // vanity, robe and display shelf
  white_stone_top: tex([0.86, 0.86, 0.85], [0.52, 0.53, 0.55], 0.22, 'marble', 0.9),
  black_timber_grain: tex([0.03, 0.03, 0.032], [0.008, 0.008, 0.01], 0.55, 'wood', 0.8),
  mirror: std([0.92, 0.93, 0.94], 1.0, 0.03, { envMapIntensity: 1.4 }),
  wine_bottle: std([0.02, 0.06, 0.03], 0.1, 0.12, { envMapIntensity: 1.6 }),
};
const unknownMats = new Set();
const matFor = (name) => MAT[name.split('.')[0]] || (unknownMats.add(name), MAT.galvanised_steel);


// ------------------------------------------------------------------ model in its finished state
const T = { start: performance.now() }; window.walkTimes = T;
const say = (t) => { document.getElementById('load').textContent = t; };
say('Loading the cabin…');
const [gltf, meta, animBuf] = await Promise.all([
  new GLTFLoader().loadAsync('./data/cabin.glb'),
  fetch('./data/scene.json').then(r => r.json()),
  fetch('./data/anim.bin').then(r => r.arrayBuffer()),
]);
T.loaded = performance.now();
const A = new Float32Array(animBuf);
const keyOf = (name) => (meta.names || {})[name] || name;
const parts = [];
gltf.scene.traverse(o => {
  if (!o.isMesh) return;
  o.material = matFor(o.material.name);
  o.castShadow = o.material !== MAT.glass; o.receiveShadow = true;
  const node = meta.objects[o.name] ? o : o.parent;
  if (node && meta.objects[node.name] && !node.userData.rest) {
    node.userData.rest = node.position.clone();
    const [appear, off, n] = meta.objects[node.name];
    parts.push({ node, appear, off, n });
  }
});
scene.add(gltf.scene);
// last recorded offset of each part = where it ends up; the switchboard and services stay hidden (inside the walls)
const END = meta.end;
for (const p of parts) {
  let o = [0, 0, 0, 1];
  for (let i = p.n - 1; i >= 0; i--) { const j = p.off + i * 5; if (A[j] <= END) { o = [A[j + 1], A[j + 2], A[j + 3], A[j + 4]]; break; } }
  const vis = p.appear < 0 || END >= p.appear;
  p.node.visible = vis && p.appear !== 690;
  p.node.position.copy(p.node.userData.rest).add(toY(o[0], o[1], o[2]));
  p.node.scale.setScalar(Math.max(o[3], 1e-4));
}
// the deck sliding door stands open, so you can walk in and out
for (const n of ['door_d01_slide_frame', 'door_d01_slide_glass'].map(keyOf)) {
  const o = gltf.scene.getObjectByName(n); if (o) o.position.add(toY(0, 1.62, 0));
}
gltf.scene.updateMatrixWorld(true);

// ------------------------------------------------------------------ build stages (demo)
const ORIGS = {}; for (const k in (meta.names || {})) ORIGS[meta.names[k]] = k;
const STAGE_NAMES = ['', 'Foundation and flooring', 'Structure and frame', 'Walls, roof and windows', 'Cladding and insulation',
  'Finishes', 'Joinery and fixtures'];
const FURN_RE = /^(bed_|bedside_[lr](_legs|_top)?$|couch_|lounger|deck_side_table|display_bench|wine_bottle|tv)/;
function stageOf(nm, p) {
  if (/^(site_pad|footing|floorsheet)/.test(nm)) return 1;
  if (/^frame_/.test(nm)) return p.appear < 140 ? 1 : 2;           // bearers and joists (cabin and deck) go in first
  if (/^backwall_frame/.test(nm)) return 2;
  // outside wall cladding (and the wrap under it) goes on with the insulation; the roof sheets stay with the walls and windows
  if (/^(clad_|wrap_)/.test(nm) && !/^(clad_roof|wrap_roof)/.test(nm)) return 4;
  if (/^(osb_|wrap_|clad_|window_|door_d01|bathbox_|ridge_cap)/.test(nm)) return 3;
  if (/^wool_/.test(nm)) return 4;
  if (/^(lining_|plining|nookhead|ceiling_|tile|btile|plank|deckboard|deckstep_|deck_screen)/.test(nm)) return 5;
  if (FURN_RE.test(nm)) return 6;
  if (/^(k_|vanity_|wc_|bath_|shower_|robe_|door_bathroom|door_wc|bedside_[lr]_sconce|switchboard)/.test(nm)) return 6;
  console.warn('no stage for', nm); return 6;
}
// what Roof off takes away: roof sheets, sarking, wrap, ridge, the bathroom pod roof, ceilings, and the roof frame
// (main-frame members that sit wholly above 2.45 m: beams, roof frames, purlins; wall frames stay)
function isRoof(nm, p, minZ) {
  if (/^(clad_roof|osb_roof|wrap_roof|ridge_cap|bathbox_roof|bathbox_fascia|ceiling_)/.test(nm)) return true;
  return /^frame_/.test(nm) && p.appear >= 140 && p.appear < 196 && minZ > 2.45;
}
const _bb = new THREE.Box3();
for (const p of parts) {
  const nm = ORIGS[p.node.name] || p.node.name;
  p.baseVis = p.node.visible;
  p.stage = stageOf(nm, p);
  p.furn = FURN_RE.test(nm);
  _bb.setFromObject(p.node);
  p.roof = isRoof(nm, p, _bb.min.y);
  // diagonal wall braces sit inside the wall and poke through the linings: shown until the linings go on
  p.inwall = /^frame_(95072|125146|197758)_0$/.test(nm);
}
// and the small brackets that hold those braces
{
  const boxes = parts.filter(p => p.inwall).map(p => new THREE.Box3().setFromObject(p.node).expandByScalar(0.05)), sz = new THREE.Vector3();
  for (const p of parts) {
    if (p.inwall || !/^frame_/.test(ORIGS[p.node.name] || p.node.name) || p.appear < 140 || p.appear >= 196) continue;
    _bb.setFromObject(p.node); _bb.getSize(sz);
    if (Math.max(sz.x, sz.y, sz.z) < 0.35 && boxes.some(b => b.intersectsBox(_bb))) p.inwall = true;
  }
}
// plumbing rough-in (stages 3-4): the film's water and waste pipes (bathroom, and the kitchen sink's supply and waste)
const plumbing = new THREE.Group();
{
  const add = (pts, r, mat) => {
    const path = new THREE.CurvePath();
    for (let i = 1; i < pts.length; i++) path.add(new THREE.LineCurve3(toY(...pts[i - 1]), toY(...pts[i])));
    const m = new THREE.Mesh(new THREE.TubeGeometry(path, Math.max(8, Math.round(path.getLength() * 30)), r, 10, false), matFor(mat));
    m.castShadow = m.receiveShadow = true; plumbing.add(m);
  };
  for (const p of meta.pipes || []) if (!/^conduit/.test(p.name)) add(p.pts, p.r, p.mat);
  scene.add(plumbing);
}
// deck roof fascia (finishes stage): the deck ceiling sits 340 mm under the roof, so close the gap at the open gable end and
// along both eaves with black fascia boards and a short soffit return, so the steel rafters and purlins are not on show
const fascia = new THREE.Group();
{
  const cladPart = parts.find(p => /^clad_/.test(ORIGS[p.node.name] || p.node.name) && !/roof/.test(ORIGS[p.node.name] || p.node.name));
  let mat = null; if (cladPart) cladPart.node.traverse(o => { if (!mat && o.isMesh) mat = o.material; });
  mat = mat || new THREE.MeshStandardMaterial({ color: 0x2b2d30, roughness: 0.6 });
  const RIDGE_Y = 3.65, RIDGE_Z = 4.08, H = 0.42, T = 0.025;
  const zs = (y) => y <= RIDGE_Y ? RIDGE_Z - (RIDGE_Y - y) * 0.703 : RIDGE_Z - (y - RIDGE_Y) * 0.519;   // deck ceiling level (Blender)
  const toThree = new THREE.Matrix4().set(0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1);         // shape (y, z) + depth x -> three
  const plate = (pts, x0, depth) => {                    // a flat board in a Blender y-z plane, from x0 for depth
    const sh = new THREE.Shape(pts.map(([y, z]) => new THREE.Vector2(y, z)));
    const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false }); g.applyMatrix4(toThree); g.translate(x0, 0, 0);
    const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; fascia.add(m);
  };
  // gable end, one board per roof slope, from the ceiling up past the roof underside
  for (const yo of [1.70, 7.02]) plate([[yo, zs(yo)], [RIDGE_Y, RIDGE_Z], [RIDGE_Y, RIDGE_Z + H], [yo, zs(yo) + H]], 13.72, T);
  // eave fascias along the deck, and the soffit returns from the ceiling edge out to them
  const X0 = 11.03, X1 = 13.72 + T;
  for (const [yo, ye] of [[1.70, 1.81], [7.02, 6.91]]) {
    const y0 = Math.min(yo, ye), y1 = Math.max(yo, ye);
    plate([[yo - Math.sign(ye - yo) * T, zs(yo)], [yo, zs(yo)], [yo, zs(yo) + H], [yo - Math.sign(ye - yo) * T, zs(yo) + H]], X0, X1 - X0);
    plate([[y0, zs(y0) - 0.012], [y1, zs(y1) - 0.012], [y1, zs(y1) + 0.008], [y0, zs(y0) + 0.008]], X0, X1 - X0);
  }
  fascia.visible = false; scene.add(fascia);
}
// connectors at the finishes stage: where each water and waste pipe comes through the wall linings, tiles or floor
const connectors = new THREE.Group();
{
  const fit = new THREE.MeshStandardMaterial({ color: 0xc9ccd1, metalness: 1, roughness: 0.28 });
  const targets = parts.filter(p => p.baseVis && p.stage === 5).map(p => p.node);
  const rc = new THREE.Raycaster(); rc.near = 0; rc.far = 0.45;
  const stub = (a, b, r, mat) => {                       // a, b in three coords: pipe stub from a to b with a fitting on the end
    const d = b.clone().sub(a), L = d.length(); d.normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, L, 12), matFor(mat));
    m.position.copy(a).addScaledVector(d, L / 2); m.quaternion.copy(q); connectors.add(m);
    const f = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.45, r * 1.45, 0.035, 12), fit);
    f.position.copy(b).addScaledVector(d, -0.0175); f.quaternion.copy(q); connectors.add(f);
  };
  const ends = [];
  for (const p of meta.pipes || []) {
    if (/^conduit/.test(p.name)) continue;
    const E = toY(...p.pts[p.pts.length - 1]);
    // hot and cold that end at the same point (the kitchen sink) sit side by side, 80 mm apart
    const dup = ends.some(e => e.distanceTo(E) < 0.03); ends.push(E.clone());
    if (p.pts[p.pts.length - 1][2] < 0.7) {                // comes up through the floor: a stub just above the floor
      rc.set(E.clone().add(new THREE.Vector3(0, 0.3, 0)), new THREE.Vector3(0, -1, 0));
      const h = rc.intersectObjects(targets, true)[0], top = h ? h.point.y : E.y;
      stub(new THREE.Vector3(E.x, top - 0.03, E.z), new THREE.Vector3(E.x, top + 0.05, E.z), p.r, p.mat);
      continue;
    }
    // ends in a wall: come out of the lining on the side of its own fixture (bath, vanity, shower, WC or kitchen sink)
    const fx = /vanity/.test(p.name) ? 'vanity_' : /shower|rose/.test(p.name) ? 'shower_' : /wc/.test(p.name) ? 'wc_' : /bath/.test(p.name) ? 'bath_'
      : /main/.test(p.name) ? 'k_sink' : null;
    let box = null, bd = 1e9;
    for (const key of fx ? [fx] : ['vanity_', 'shower_', 'wc_', 'bath_', 'k_sink']) {
      const b = new THREE.Box3(); for (const q of parts) if ((ORIGS[q.node.name] || q.node.name).startsWith(key)) b.expandByObject(q.node);
      const dd = b.isEmpty() ? 1e9 : b.distanceToPoint(E); if (dd < bd) { bd = dd; box = b; }
    }
    const c = box.getCenter(new THREE.Vector3()).sub(E); c.y = 0;
    // try the two directions towards the fixture (the larger first) and use the first that meets a wall lining
    const dx = new THREE.Vector3(Math.sign(c.x) || 1, 0, 0), dz = new THREE.Vector3(0, 0, Math.sign(c.z) || 1);
    let dir = Math.abs(c.x) > Math.abs(c.z) ? dx : dz, h = null;
    for (const d of Math.abs(c.x) > Math.abs(c.z) ? [dx, dz] : [dz, dx]) {
      rc.set(E.clone().addScaledVector(d, 0.2), d.clone().negate());           // look back at the wall from the room side
      const hh = rc.intersectObjects(targets, true).filter(q => q.distance < 0.2 + 0.25)[0];
      if (hh && hh.distance > 0.02) { dir = d; h = hh; break; }
    }
    if (dup) { const side = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(0.08); E.add(side); if (h) h.point.add(side); }
    if (h && h.distance > 0.02) stub(E, h.point.clone().addScaledVector(dir, 0.05), p.r, p.mat);
    else {                                                                        // stands free in a cupboard: the riser above the floor
      rc.set(E.clone().add(new THREE.Vector3(0, 0.05, 0)), new THREE.Vector3(0, -1, 0)); rc.far = 1.5;
      const f = rc.intersectObjects(targets, true)[0]; rc.far = 0.45;
      stub(new THREE.Vector3(E.x, (f ? f.point.y : 0.6) - 0.02, E.z), E, p.r, p.mat);
    }
  }
  connectors.visible = false; scene.add(connectors);
}
// builder's walkway and ramp (stages 1-4): boards over the deck frame to the door, then a ramp down to the ground
const ramp = new THREE.Group(), rampTris = [];
{
  const ply = new THREE.MeshStandardMaterial({ color: 0xc9a77a, roughness: 0.85 });
  const post = new THREE.MeshStandardMaterial({ color: 0x8a6d4b, roughness: 0.9 });
  const Y0 = 2.75, Y1 = 3.65, TOP = 0.625, X0 = 11.12, X1 = 13.78, X2 = 16.9, G = GROUND;
  const board = (a, b, za, zb) => {                    // a slab from x=a (top za) to x=b (top zb), Blender coords
    const L = Math.hypot(b - a, zb - za), m = new THREE.Mesh(new THREE.BoxGeometry(L, 0.04, Y1 - Y0), ply);
    m.position.copy(toY((a + b) / 2, (Y0 + Y1) / 2, (za + zb) / 2 - 0.02));
    m.rotation.z = Math.atan2(zb - za, b - a); m.castShadow = m.receiveShadow = true; ramp.add(m);
    // walking surface for collision: the top face as two triangles
    const A = toY(a, Y0, za), B = toY(b, Y0, zb), C = toY(b, Y1, zb), D = toY(a, Y1, za);
    rampTris.push(new THREE.Triangle(A, B, C), new THREE.Triangle(A, C, D));
  };
  board(X0, X1, TOP, TOP); board(X1, X2, TOP, G + 0.01);
  for (const [x, z] of [[X1, TOP], [X1 + 1.05, TOP - 0.31], [X1 + 2.1, TOP - 0.62]])
    for (const y of [Y0 + 0.06, Y1 - 0.06]) {
      const h = z - 0.04 - G, m = new THREE.Mesh(new THREE.BoxGeometry(0.07, h, 0.07), post);
      m.position.copy(toY(x, y, G + h / 2)); m.castShadow = true; ramp.add(m);
    }
  scene.add(ramp);
}
let STAGE = 6, FURN_ON = true, ROOF_ON = true;
function applyStage(skipWorld) {
  for (const p of parts)
    p.node.visible = p.baseVis && p.stage <= STAGE && (!p.furn || FURN_ON) && !(p.roof && !ROOF_ON) && !(p.inwall && STAGE >= 5);
  ramp.visible = STAGE <= 4;
  plumbing.visible = STAGE === 3 || STAGE === 4;
  connectors.visible = STAGE === 5;
  fascia.visible = STAGE >= 5 && ROOF_ON;
  for (const o of sceneryObjs) o.visible = SCENERY_ON;
  scene.background = SCENERY_ON ? PADDOCK.bg : PLAIN.bg; scene.fog = SCENERY_ON ? PADDOCK.fog : null;
  hemi.color.copy(SCENERY_ON ? PADDOCK.hc : PLAIN.hc); hemi.groundColor.copy(SCENERY_ON ? PADDOCK.hg : PLAIN.hg);
  ground.visible = !SCENERY_ON;
  gltf.scene.updateMatrixWorld(true);
  if (!skipWorld) {
    buildWorld();
    // if a wall or a piece of furniture now stands where you are, step clear of it
    for (let i = 0; i < 6; i++) { const h = world.capsuleIntersect(player); if (!h) break; player.translate(h.normal.multiplyScalar(h.depth + 0.01)); }
  }
  window.dispatchEvent(new CustomEvent('stagechange'));
}

// ------------------------------------------------------------------ collision: every visible surface of the cabin
T.placed = performance.now();
say('Preparing the walls…');
await new Promise(r => setTimeout(r, 0));
let world = null, stairs = null;
// shallow tree: the default depth (16) splits every big wall face into thousands of cells and takes ~30 s to build
const TOPY = 0.6 + EYE + 1.0;                           // floor (0.6) + eye + a jump + margin, three y
function buildWorld() {
  world = new Octree(); stairs = new Octree();
  world.maxLevel = +(q.get('lvl') || 5); world.trianglesPerLeaf = +(q.get('tpl') || 24);
  const shown = (o) => { for (let a = o; a; a = a.parent) if (!a.visible) return false; return true; };
  const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]; let n = 0;
  gltf.scene.traverse(o => {
    if (!o.isMesh || !shown(o)) return;
    const g = o.geometry, pos = g.attributes.position, idx = g.index;
    const cnt = idx ? idx.count : pos.count;
    for (let i = 0; i < cnt; i += 3) {
      for (let k = 0; k < 3; k++) v[k].fromBufferAttribute(pos, idx ? idx.getX(i + k) : i + k).applyMatrix4(o.matrixWorld);
      const t = new THREE.Triangle(v[0].clone(), v[1].clone(), v[2].clone());
      // only what a walker can touch: nothing wholly above head height (roof, ceilings, high shelves are not needed)
      if (t.getArea() > 1e-8 && Math.min(v[0].y, v[1].y, v[2].y) < TOPY) { world.addTriangle(t); n++; }
    }
  });
  if (SCENERY_ON) for (const t of extraColliders) { world.addTriangle(t); n++; }
  if (ramp.visible) for (const t of rampTris) { world.addTriangle(t); n++; }
  T.tris = n; T.trisAdded = performance.now();
  world.build();
  // surfaces a walker steps up onto (stairs, the site pad, deck boards); furniture is never climbed
  const ORIGN = {}; for (const k in (meta.names || {})) ORIGN[meta.names[k]] = k;
  for (const p of parts) {
    const nm = ORIGN[p.node.name] || p.node.name;
    if (!/^(site_pad|deckstep_tread|deckboard)/.test(nm) || !p.node.visible) continue;
    p.node.traverse(o => {
      if (!o.isMesh) return;
      const g = o.geometry, pos = g.attributes.position, idx = g.index, cnt = idx ? idx.count : pos.count;
      for (let i = 0; i < cnt; i += 3) {
        for (let k = 0; k < 3; k++) v[k].fromBufferAttribute(pos, idx ? idx.getX(i + k) : i + k).applyMatrix4(o.matrixWorld);
        const t = new THREE.Triangle(v[0].clone(), v[1].clone(), v[2].clone());
        if (t.getArea() > 1e-8) stairs.addTriangle(t);
      }
    });
  }
  if (ramp.visible) for (const t of rampTris) stairs.addTriangle(t);
  stairs.build();
  T.built = performance.now();
}
applyStage(true); buildWorld();

// ------------------------------------------------------------------ room lights; eased in when you step inside
const roomLights = [];
for (const [x, y, z, i] of [[2.75, 3.05, 2.45, 1.3], [4.7, 2.9, 2.75, 1.5], [5.95, 3.6, 2.75, 0.8], [5.0, 5.5, 2.85, 2.0],
                             [8.9, 3.0, 3.1, 2.6], [8.9, 5.5, 2.9, 2.2]]) {
  const l = new THREE.PointLight(0xfff0dc, i, 0, 2); l.position.copy(toY(x, y, z)); l.userData.full = i;
  scene.add(l); roomLights.push(l);
}
let inside = 0;
function lightFor(dt, x, y) {
  const want = (x > 1.0 && x < 11.1 && y > 1.6 && y < 6.8) ? 1 : 0;
  inside += (want - inside) * Math.min(1, dt * 3);
  scene.environmentIntensity = 0.55 - 0.13 * inside;
  hemi.intensity = 0.55 - 0.27 * inside;
  for (const l of roomLights) l.intensity = (STAGE >= 6 ? 1 : 0) * l.userData.full * (0.35 + 0.65 * inside);
}

// ------------------------------------------------------------------ camera, post
const cam = new THREE.PerspectiveCamera(62, 1, 0.05, 400);
cam.rotation.order = 'YXZ';
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, cam));
let gtao = null;
if (!LITE) {
  gtao = new GTAOPass(scene, cam, 2, 2);
  gtao.updateGtaoMaterial({ radius: 0.35, distanceExponent: 1.5, thickness: 1.0, scale: 1.0, samples: 12 });
  gtao.blendIntensity = 0.9;
  composer.addPass(gtao);
}
composer.addPass(new OutputPass());
function fit() {
  const w = host.clientWidth || innerWidth, h = host.clientHeight || innerHeight;
  renderer.setSize(w, h); composer.setSize(w, h);
  composer.setPixelRatio(renderer.getPixelRatio());
  cam.aspect = w / h; cam.updateProjectionMatrix();
}
addEventListener('resize', fit); new ResizeObserver(fit).observe(host); fit();

// ------------------------------------------------------------------ player
// start outside, in front of the cabin, looking at it; the deck and its open slider are to the right
const START = { x: 9.2, y: -9.0, yaw: 0.12, pitch: -0.03 };
const player = new Capsule(new THREE.Vector3(), new THREE.Vector3(), RAD);
const vel = new THREE.Vector3();
let onFloor = false;
function placeAt(x, y, yaw, pitch) {
  const feet = toY(x, y, 0); feet.y = GROUND;
  // stand on whatever is below (deck, floor): probe down from below the ceilings (they start about 2.4 m up)
  const H0 = 1.9, r = world.rayIntersect(new THREE.Ray(new THREE.Vector3(feet.x, H0, feet.z), new THREE.Vector3(0, -1, 0)));
  if (r && H0 - r.distance > GROUND) feet.y = H0 - r.distance;
  player.start.set(feet.x, feet.y + RAD, feet.z);
  player.end.set(feet.x, feet.y + EYE - 0.15, feet.z);
  vel.set(0, 0, 0);
  cam.rotation.set(pitch, yaw, 0);
}
placeAt(START.x, START.y, START.yaw, START.pitch);

const keys = {};
addEventListener('keydown', e => { keys[e.code] = true; if (locked() && e.code.startsWith('Arrow')) e.preventDefault(); });
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
const locked = () => document.pointerLockElement === renderer.domElement;
// Mouse look: the mouse is captured (pointer lock). Where a browser or an embedding page refuses that, fall back to
// drag-to-look (hold the button and drag), so the page always works.
const overlay = document.getElementById('start'), hint = document.getElementById('hint');
let dragMode = false, drag = null;
let SENS = 1;
try { SENS = +(localStorage.getItem('cabinWalkMouse') || 1) || 1; } catch (e) { /* storage blocked: default */ }
const look = (dx, dy, k) => {
  // Chrome on Windows sometimes reports a huge jump in one mouse event while the mouse is captured; ignore those
  if (Math.abs(dx) > 250 || Math.abs(dy) > 250) return;
  k *= SENS;
  cam.rotation.y -= dx * k;
  cam.rotation.x = THREE.MathUtils.clamp(cam.rotation.x - dy * k, -1.45, 1.45);
};
function enterDrag() {
  if (dragMode) return;
  dragMode = true; document.body.classList.add('walking');
  hint.textContent = 'W A S D walk · drag to look · Shift faster · C crouch · Space jump · R restart · Esc pause';
}
// ask for raw mouse movement first (no Windows pointer acceleration, steadier look); plain capture if not offered
let lockTry = 0;
function lockPlain() {
  lockTry = 2;
  let p; try { p = renderer.domElement.requestPointerLock(); } catch (e) { enterDrag(); return; }
  if (p && p.catch) p.catch(() => document.body.classList.remove('walking'));
}
function startWalk() {
  document.body.classList.add('started');
  if (TOUCH) {
    document.body.classList.add('walking');
    const fs = document.documentElement.requestFullscreen;
    if (fs && !document.fullscreenElement) try { const p = fs.call(document.documentElement); if (p && p.catch) p.catch(() => {}); } catch (e) { /* not offered */ }
    return;
  }
  if (dragMode) { document.body.classList.add('walking'); return; }
  lockTry = 1;
  let p; try { p = renderer.domElement.requestPointerLock({ unadjustedMovement: true }); } catch (e) { lockPlain(); return; }
  if (p && p.catch) p.catch(lockPlain); else lockTry = 2;
}
overlay.addEventListener('click', startWalk);
// ------------------------------------------------------------------ touch controls
let touchRun = false, touchCrouch = false;
const stick = { id: null, x0: 0, y0: 0, x: 0, y: 0 }, lookT = { id: null, x: 0, y: 0 };
if (TOUCH) {
  document.body.classList.add('touch');
  overlay.querySelector('.first').textContent = 'Tap to walk in';
  overlay.querySelector('.again').textContent = 'Tap to carry on';
  const lab = document.getElementById('senslab'); if (lab) lab.textContent = 'Look speed';
  const base = document.getElementById('stick'), knob = document.getElementById('knob'), R = 55;
  const cv = renderer.domElement;
  cv.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' || !document.body.classList.contains('walking')) return;
    if (stick.id === null && e.clientX < innerWidth * 0.45) {
      Object.assign(stick, { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: 0, y: 0 });
      base.style.left = e.clientX + 'px'; base.style.top = e.clientY + 'px'; knob.style.transform = '';
      base.classList.add('on');
    } else if (lookT.id === null) Object.assign(lookT, { id: e.pointerId, x: e.clientX, y: e.clientY });
    try { cv.setPointerCapture(e.pointerId); } catch (er) { /* fine */ }
    e.preventDefault();
  });
  cv.addEventListener('pointermove', e => {
    if (e.pointerId === stick.id) {
      let dx = e.clientX - stick.x0, dy = e.clientY - stick.y0; const L = Math.hypot(dx, dy);
      if (L > R) { dx *= R / L; dy *= R / L; }
      stick.x = dx / R; stick.y = dy / R; knob.style.transform = `translate(${dx}px, ${dy}px)`;
    } else if (e.pointerId === lookT.id) {
      look(e.clientX - lookT.x, e.clientY - lookT.y, 0.0055); lookT.x = e.clientX; lookT.y = e.clientY;
    }
  });
  const up = e => {
    if (e.pointerId === stick.id) { stick.id = null; stick.x = stick.y = 0; base.classList.remove('on'); }
    if (e.pointerId === lookT.id) lookT.id = null;
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  const btn = (id, fn) => { const b = document.getElementById(id);
    b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); fn(b); });
    b.addEventListener('click', e => e.stopPropagation()); };
  btn('bjump', () => { jumpQueued = true; });
  btn('bcrouch', b => { touchCrouch = !touchCrouch; b.classList.toggle('on', touchCrouch); });
  btn('brun', b => { touchRun = !touchRun; b.classList.toggle('on', touchRun); });
  // pause on click (after the tap ends), so the same tap does not land on the card and start again
  document.getElementById('bpause').addEventListener('click', e => { e.stopPropagation();
    document.body.classList.remove('walking'); stick.id = lookT.id = null; stick.x = stick.y = 0; base.classList.remove('on'); });
}
renderer.domElement.addEventListener('click', () => { if (!locked() && !document.body.classList.contains('walking')) startWalk(); });
document.addEventListener('pointerlockerror', () => { if (lockTry !== 1) document.body.classList.remove('walking'); });
// mouse speed slider on the pause card (its clicks must not start walking)
const sens = document.getElementById('sens'), sensv = document.getElementById('sensv');
if (sens) {
  const show = () => { sensv.textContent = SENS.toFixed(2).replace(/0$/, '') + '×'; };
  sens.value = SENS; show();
  sens.addEventListener('input', () => { SENS = +sens.value; show(); try { localStorage.setItem('cabinWalkMouse', SENS); } catch (e) { /* ignore */ } });
  for (const ev of ['click', 'pointerdown', 'mousedown']) document.getElementById('sensrow').addEventListener(ev, e => e.stopPropagation());
}
document.addEventListener('pointerlockchange', () => { if (!dragMode) document.body.classList.toggle('walking', locked()); });
document.addEventListener('mousemove', e => { if (locked()) look(e.movementX, e.movementY, 0.0022); });
renderer.domElement.addEventListener('pointerdown', e => {
  if (!dragMode) return;
  drag = [e.clientX, e.clientY]; renderer.domElement.setPointerCapture(e.pointerId);
});
renderer.domElement.addEventListener('pointermove', e => {
  if (!drag) return;
  look(e.clientX - drag[0], e.clientY - drag[1], 0.004); drag = [e.clientX, e.clientY];
});
renderer.domElement.addEventListener('pointerup', () => { drag = null; });
// Space jumps (once per press), C crouches while held
let jumpQueued = false, crouch = 0;
addEventListener('keydown', e => {
  if (e.code === 'Space') { if (!e.repeat) jumpQueued = true; if (document.body.classList.contains('walking')) e.preventDefault(); }
});
addEventListener('keydown', e => { if (e.code === 'Escape' && dragMode) document.body.classList.remove('walking'); });


// ------------------------------------------------------------------ side menu on the pause screen (demo)
{
  const card = document.getElementById('card'), hintEl = document.getElementById('hint');
  // nothing in the menu starts the walk except the orange button (clicking the view on the right also does)
  for (const ev of ['click', 'pointerdown', 'mousedown', 'touchstart']) card.addEventListener(ev, e => e.stopPropagation());
  card.querySelector('.go').addEventListener('click', () => { if (document.body.classList.contains('ready')) startWalk(); });
  if (TOUCH) document.getElementById('resume').textContent = 'Tap the view to walk on';
  let busy = 0;
  const run = () => { document.body.classList.add('updating'); clearTimeout(busy);
    setTimeout(() => { applyStage(); busy = setTimeout(() => document.body.classList.remove('updating'), 150); }, 30); };
  for (const r of card.querySelectorAll('input[name=stage]')) r.addEventListener('change', () => { STAGE = +r.value; run(); });
  document.getElementById('tFurn').addEventListener('change', e => { FURN_ON = e.target.checked; run(); });
  document.getElementById('tRoof').addEventListener('change', e => { ROOF_ON = e.target.checked; run(); });
  for (const r of card.querySelectorAll('input[name=scen]')) r.addEventListener('change', () => { SCENERY_ON = r.value === 'paddock'; run(); });
  // keys 1-6 change the stage while walking
  addEventListener('keydown', e => {
    const m = /^Digit([1-6])$/.exec(e.code); if (!m || e.repeat) return;
    STAGE = +m[1]; run();
  });
  const show = () => {
    card.querySelector(`input[name=stage][value="${STAGE}"]`).checked = true;
    document.getElementById('tFurn').checked = FURN_ON; document.getElementById('tRoof').checked = ROOF_ON;
    card.querySelector(`input[name=scen][value="${SCENERY_ON ? 'paddock' : 'plain'}"]`).checked = true;
    hintEl.textContent = TOUCH ? '' : `Stage ${STAGE} · ${STAGE_NAMES[STAGE]}   ·   1–6 change stage   ·   Esc menu`;
  };
  addEventListener('stagechange', show); show();
  window.walkStage = (st, opt = {}) => { STAGE = st; if ('furn' in opt) FURN_ON = opt.furn; if ('roof' in opt) ROOF_ON = opt.roof;
    if ('scenery' in opt) SCENERY_ON = opt.scenery; applyStage();
    return { STAGE, FURN_ON, ROOF_ON, SCENERY_ON, visible: parts.filter(p => p.node.visible).length, tris: T.tris }; };
}

const fwd = new THREE.Vector3(), side = new THREE.Vector3();
const STEP = 0.32, DOWN = new THREE.Vector3(0, -1, 0);   // highest step a walker climbs without thinking (m)
function collide() {
  const hit = world.capsuleIntersect(player);
  onFloor = false;
  if (hit) {
    onFloor = hit.normal.y > 0.5;
    if (!onFloor) vel.addScaledVector(hit.normal, -hit.normal.dot(vel));
    if (hit.depth >= 1e-10) player.translate(hit.normal.multiplyScalar(hit.depth));
  }
  if (player.start.y - RAD < GROUND) { player.translate(new THREE.Vector3(0, GROUND - (player.start.y - RAD), 0)); onFloor = true; }
}
function step(dt) {
  if (!document.body.classList.contains('walking')) { for (const k in keys) keys[k] = false; jumpQueued = false; }
  const crouching = !!keys.KeyC || touchCrouch;
  const sp = crouching ? CROUCH_SPEED : (keys.ShiftLeft || keys.ShiftRight || touchRun) ? RUN : WALK;
  if (jumpQueued) { jumpQueued = false; if (onFloor && !crouching) { vel.y = JUMP_V; onFloor = false; } }
  cam.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
  side.crossVectors(fwd, cam.up);
  const wish = new THREE.Vector3();
  if (keys.KeyW || keys.ArrowUp) wish.add(fwd);
  if (keys.KeyS || keys.ArrowDown) wish.sub(fwd);
  if (keys.KeyD || keys.ArrowRight) wish.add(side);
  if (keys.KeyA || keys.ArrowLeft) wish.sub(side);
  if (wish.lengthSq() > 0) wish.normalize().multiplyScalar(sp);
  else if (stick.x || stick.y) {                          // joystick: how far it is pushed sets the speed
    wish.addScaledVector(fwd, -stick.y).addScaledVector(side, stick.x);
    const m = Math.min(1, wish.length()); if (m > 0.08) wish.normalize().multiplyScalar(sp * m); else wish.set(0, 0, 0);
  }
  // walking: velocity follows the keys quickly on the ground; gravity pulls down
  const k = onFloor ? Math.min(1, dt * 12) : Math.min(1, dt * 2);
  vel.x += (wish.x - vel.x) * k; vel.z += (wish.z - vel.z) * k;
  vel.y = onFloor ? Math.max(0, vel.y) - 9.8 * dt : vel.y - 9.8 * dt;
  const move = vel.clone().multiplyScalar(dt);
  player.translate(move);
  // stairs and thresholds: if a low edge blocks the way while walking on a floor, lift over it (up to STEP) and
  // set the feet down on the tread, instead of stopping at the riser
  const hit = onFloor && (move.x || move.z) ? world.capsuleIntersect(player) : null;
  if (hit && hit.normal.y < 0.5) {
    const up = new THREE.Vector3(0, STEP, 0);
    player.translate(up);
    if (!world.capsuleIntersect(player)) {
      // find the tread just ahead of the feet (the body's centre is still short of the edge)
      const ahead = new THREE.Vector3(move.x, 0, move.z).normalize().multiplyScalar(RAD + 0.06);
      const ray = new THREE.Ray(new THREE.Vector3(player.start.x + ahead.x, player.start.y - RAD + 0.01, player.start.z + ahead.z), DOWN);
      const r = world.rayIntersect(ray), rs = stairs.rayIntersect(ray);
      if (r && rs && Math.abs(r.distance - rs.distance) < 0.02 && r.distance <= STEP + 0.02) {
        player.translate(new THREE.Vector3(0, -Math.max(0, r.distance - 0.01), 0));
        player.translate(ahead.multiplyScalar(0.2));         // onto the tread, so the next step starts from it
      } else player.translate(up.negate());
    } else player.translate(up.negate());
  }
  collide();
  // keep inside the paddock fence (Blender x = three x, Blender y = -three z)
  { const B = BOUND_RECT, bx = player.end.x, by = -player.end.z;
    const cx = Math.min(B.x1, Math.max(B.x0, bx)), cy = Math.min(B.y1, Math.max(B.y0, by));
    if (cx !== bx || cy !== by) player.translate(new THREE.Vector3(cx - bx, 0, -(cy - by))); }
  if (player.end.y < GROUND - 5) placeAt(START.x, START.y, START.yaw, START.pitch);
}

addEventListener('keydown', e => { if (e.code === 'KeyR') placeAt(START.x, START.y, START.yaw, START.pitch); });

// ------------------------------------------------------------------ loop
const clock = new THREE.Clock();
document.body.classList.add('ready');
say('');
window.walkInfo = () => { const p = player.end; return { at: [p.x, -p.z, p.y - (EYE - 0.15)].map(v => +v.toFixed(2)), eye: +(p.y + 0.15).toFixed(2), onFloor, inside: +inside.toFixed(2) }; };
const ORIG = {}; for (const k in (meta.names || {})) ORIG[meta.names[k]] = k;
window.walkFind = (prefix) => parts.filter(p => (ORIG[p.node.name] || p.node.name).startsWith(prefix) && p.node.visible).map(p => {
  const b = new THREE.Box3().setFromObject(p.node);
  return [ORIG[p.node.name] || p.node.name, ...[b.min.x, -b.max.z, b.min.y, b.max.x, -b.min.z, b.max.y].map(v => +v.toFixed(2))]; });
window.walkDebug = { world, player, THREE, cam }; window.walkParts = parts; window.walkMeta = meta;
window.walkTouch = () => ({ TOUCH, LITE, stick: { ...stick }, touchRun, touchCrouch });
window.walkTo = (x, y, yaw = 0, pitch = 0) => { placeAt(x, y, yaw, pitch); return window.walkInfo(); };
window.walkKeys = (k, secs) => { for (const c of k.split(',')) keys[c] = true; return new Promise(r => setTimeout(() => { for (const c of k.split(',')) keys[c] = false; r(window.walkInfo()); }, secs * 1000)); };
let firstFrame = true, eyeY = player.end.y + 0.15;
renderer.setAnimationLoop(() => {
  if (firstFrame) { firstFrame = false; requestAnimationFrame(() => { T.firstFrame = performance.now(); }); }
  const dt = Math.min(0.05, clock.getDelta()), N = 5;
  for (let i = 0; i < N; i++) step(dt / N);
  // the eye follows the body; height changes (steps) are eased so climbing does not jolt; crouching lowers it
  crouch += ((keys.KeyC || touchCrouch ? 1 : 0) - crouch) * Math.min(1, dt * 10);
  const ey = player.end.y + 0.15 - crouch * CROUCH_DROP;
  eyeY = Math.abs(ey - eyeY) > 1 ? ey : eyeY + (ey - eyeY) * Math.min(1, dt * 14);
  cam.position.set(player.end.x, eyeY, player.end.z);
  lightFor(dt, cam.position.x, -cam.position.z);
  composer.render();
});
