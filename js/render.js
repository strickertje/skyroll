import * as THREE from '../vendor/three.module.min.js';
import { boxCenter } from './level.js';

const C = {
  skyTop: '#1b1f4b',
  skyMid: '#6a4c93',
  horizon: '#ff8c61',
  skyLow: '#3d2a5c',
  sun: '#ffd166',
  fog: '#de7f6e',
  cream: '#f4ecd8',
  teal: '#2ec4b6',
  tealDark: '#17756c',
  tealDeep: '#0d4b46',
  coral: '#ff6b6b',
  magenta: '#e84393',
  gem: '#ffd166',
  goal: '#7df9ff',
  ballBand: '#ff5d3b',
};

const MAX_TILT = (12 * Math.PI) / 180;
const TILE = 2;
const POP_TIME = 0.28;
const CAM_BACK = 6.5;
const CAM_UP = 3.6;

const FACES = [
  { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] },
  { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
  { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] },
  { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
  { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
  { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] },
];
const CORNERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTexture(w, h, draw) {
  if (typeof document === 'undefined' || !document.createElement) return null;
  const c = document.createElement('canvas');
  if (!c || !c.getContext) return null;
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) return null;
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function drawFloor(g, s) {
  g.fillStyle = C.cream;
  g.fillRect(0, 0, s, s);
  const step = s / 4;
  for (let pass = 0; pass < 2; pass++) {
    g.strokeStyle = C.teal;
    g.globalAlpha = pass ? 0.4 : 0.95;
    g.lineWidth = pass ? 2 : 5;
    const off = pass ? step / 2 : 0;
    g.beginPath();
    for (let k = -5; k <= 5; k++) {
      const x = k * step + off;
      g.moveTo(x - 8, -8);
      g.lineTo(x + s + 8, s + 8);
    }
    g.stroke();
  }
  g.globalAlpha = 0.95;
  g.fillStyle = C.teal;
  for (const [x, y] of [
    [step * 1.5, step],
    [step * 3.5, step * 3],
  ]) {
    g.beginPath();
    g.arc(x, y, s * 0.026, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;
}

function drawRamp(g, s) {
  g.fillStyle = C.cream;
  g.fillRect(0, 0, s, s);
  g.lineJoin = 'miter';
  g.lineCap = 'butt';
  const m = s * 0.1;
  for (const oy of [-s, 0, s]) {
    g.strokeStyle = C.coral;
    g.lineWidth = s * 0.1;
    g.beginPath();
    g.moveTo(m, s * 0.8 + oy);
    g.lineTo(s / 2, s * 0.45 + oy);
    g.lineTo(s - m, s * 0.8 + oy);
    g.stroke();
    g.strokeStyle = C.teal;
    g.lineWidth = s * 0.03;
    g.beginPath();
    g.moveTo(m, s * 0.3 + oy);
    g.lineTo(s / 2, s * -0.05 + oy);
    g.lineTo(s - m, s * 0.3 + oy);
    g.stroke();
  }
  g.fillStyle = C.coral;
  g.fillRect(0, 0, s * 0.035, s);
  g.fillRect(s - s * 0.035, 0, s * 0.035, s);
}

function drawBall(g, w, h) {
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, w, h);
  g.fillStyle = C.ballBand;
  const band = h * 0.16;
  g.fillRect(0, (h - band) / 2, w, band);
  const lune = w * 0.085;
  for (const u of [0.125, 0.625]) g.fillRect(u * w - lune / 2, 0, lune, h / 2);
  for (const u of [0.375, 0.875]) g.fillRect(u * w - lune / 2, h / 2, lune, h / 2);
  g.fillStyle = '#ffffff';
  g.fillRect(0, h / 2 - 2, w, 4);
}

function drawBumper(g, s) {
  g.fillStyle = C.magenta;
  g.fillRect(0, 0, s, s);
  g.strokeStyle = '#ffb3d9';
  g.lineWidth = s * 0.06;
  g.strokeRect(s * 0.12, s * 0.12, s * 0.76, s * 0.76);
  g.fillStyle = '#ffe3f1';
  g.beginPath();
  g.moveTo(s / 2, s * 0.3);
  g.lineTo(s * 0.7, s / 2);
  g.lineTo(s / 2, s * 0.7);
  g.lineTo(s * 0.3, s / 2);
  g.closePath();
  g.fill();
}

function newBucket() {
  return { pos: [], nor: [], uv: [], col: [], idx: [] };
}

function bucketGeometry(b) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
  if (b.col.length) geo.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
  geo.setIndex(b.idx);
  return geo;
}

function buildScene(level) {
  const ballR = num(level.ballRadius, 0.5);
  const boxes = level.boxes || [];
  const gemList = level.gems || [];
  const start = level.start || [0, ballR, 0];

  const V = new THREE.Vector3();
  const N = new THREE.Vector3();
  const Q = new THREE.Quaternion();
  const E = new THREE.Euler();
  const M = new THREE.Matrix4();
  const S = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0);
  const FRONT = new THREE.Vector3(0, 0, 1);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(C.fog, 45, 210);

  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1500);
  scene.add(camera);

  const hemi = new THREE.HemisphereLight('#c9b8f0', '#7a4a5e', 1.25);
  const sunLight = new THREE.DirectionalLight('#ffe6c2', 2.5);
  sunLight.position.set(-0.45, 0.82, 0.36);
  scene.add(hemi, sunLight);

  const textures = {
    floor: canvasTexture(256, 256, drawFloor),
    ramp: canvasTexture(256, 256, drawRamp),
    ball: canvasTexture(512, 256, drawBall),
    bumper: canvasTexture(128, 128, drawBumper),
  };

  const stage = new THREE.Group();
  scene.add(stage);

  const sideTop = new THREE.Color(C.tealDark);
  const sideBottom = new THREE.Color(C.tealDeep);

  function pushBox(top, side, size, matrix, quat, isRamp) {
    const h = [size[0] / 2, size[1] / 2, size[2] / 2];
    for (const f of FACES) {
      const isTop = f.n[1] === 1;
      const b = isTop ? top : side;
      const base = b.pos.length / 3;
      const hn = Math.abs(f.n[0]) * h[0] + Math.abs(f.n[1]) * h[1] + Math.abs(f.n[2]) * h[2];
      const hu = Math.abs(f.u[0]) * h[0] + Math.abs(f.u[1]) * h[1] + Math.abs(f.u[2]) * h[2];
      const hv = Math.abs(f.v[0]) * h[0] + Math.abs(f.v[1]) * h[1] + Math.abs(f.v[2]) * h[2];
      for (const [su, sv] of CORNERS) {
        const lx = f.n[0] * hn + f.u[0] * hu * su + f.v[0] * hv * sv;
        const ly = f.n[1] * hn + f.u[1] * hu * su + f.v[1] * hv * sv;
        const lz = f.n[2] * hn + f.u[2] * hu * su + f.v[2] * hv * sv;
        V.set(lx, ly, lz).applyMatrix4(matrix);
        b.pos.push(V.x, V.y, V.z);
        N.set(f.n[0], f.n[1], f.n[2]).applyQuaternion(quat);
        b.nor.push(N.x, N.y, N.z);
        if (isTop) {
          b.uv.push(isRamp ? lx / size[0] + 0.5 : lx / TILE + 0.5, -lz / TILE);
        } else {
          b.uv.push(0, 0);
          const c = f.n[1] === -1 || ly < 0 ? sideBottom : sideTop;
          b.col.push(c.r, c.g, c.b);
        }
      }
      b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }

  const floorMat = new THREE.MeshLambertMaterial({ color: textures.floor ? '#ffffff' : C.cream, map: textures.floor });
  const rampMat = new THREE.MeshLambertMaterial({ color: textures.ramp ? '#ffffff' : C.cream, map: textures.ramp });
  const sideMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const bumperMat = new THREE.MeshStandardMaterial({
    color: textures.bumper ? '#ffffff' : C.magenta,
    map: textures.bumper,
    emissive: C.magenta,
    emissiveIntensity: 0.6,
    roughness: 0.4,
    metalness: 0,
  });
  const bumperEdgeMat = new THREE.LineBasicMaterial({ color: '#ffd6ea' });

  const staticFloorTop = newBucket();
  const staticRampTop = newBucket();
  const staticSide = newBucket();
  const movers = [];
  const bumpers = [];
  const rayBoxes = [];
  const bounds = new THREE.Box3();

  for (const box of boxes) {
    const rot = box.rot || [0, 0, 0];
    const q = new THREE.Quaternion().setFromEuler(E.set(rot[0], rot[1], rot[2], 'XYZ'));
    const qi = q.clone().invert();
    rayBoxes.push({
      box,
      q,
      qi,
      ld: new THREE.Vector3(0, -1, 0).applyQuaternion(qi),
      half: [box.size[0] / 2, box.size[1] / 2, box.size[2] / 2],
    });
    bounds.expandByPoint(V.set(box.pos[0], box.pos[1], box.pos[2]));

    if (box.kind === 'bumper') {
      const geo = new THREE.BoxGeometry(box.size[0], box.size[1], box.size[2]);
      const mesh = new THREE.Mesh(geo, bumperMat);
      mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), bumperEdgeMat));
      mesh.quaternion.copy(q);
      mesh.position.set(box.pos[0], box.pos[1], box.pos[2]);
      stage.add(mesh);
      bumpers.push({ box, obj: mesh });
      continue;
    }

    const isRamp = box.kind === 'ramp';
    if (box.move) {
      const top = newBucket();
      const side = newBucket();
      pushBox(top, side, box.size, M.identity(), Q.identity(), isRamp);
      const group = new THREE.Group();
      group.add(new THREE.Mesh(bucketGeometry(top), isRamp ? rampMat : floorMat));
      group.add(new THREE.Mesh(bucketGeometry(side), sideMat));
      group.quaternion.copy(q);
      group.position.set(box.pos[0], box.pos[1], box.pos[2]);
      stage.add(group);
      movers.push({ box, obj: group });
    } else {
      M.compose(V.set(box.pos[0], box.pos[1], box.pos[2]), q, S.set(1, 1, 1));
      pushBox(isRamp ? staticRampTop : staticFloorTop, staticSide, box.size, M.clone(), q, isRamp);
    }
  }

  if (staticFloorTop.idx.length) stage.add(new THREE.Mesh(bucketGeometry(staticFloorTop), floorMat));
  if (staticRampTop.idx.length) stage.add(new THREE.Mesh(bucketGeometry(staticRampTop), rampMat));
  if (staticSide.idx.length) stage.add(new THREE.Mesh(bucketGeometry(staticSide), sideMat));

  if (bounds.isEmpty()) bounds.expandByPoint(V.set(start[0], start[1], start[2]));
  const centre = bounds.getCenter(new THREE.Vector3());
  const span = Math.max(20, 0.5 * Math.hypot(bounds.max.x - bounds.min.x, bounds.max.z - bounds.min.z));

  const glowMat = new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 400 } },
    vertexShader: `
      attribute float aSize;
      attribute vec3 aColor;
      uniform float uScale;
      varying vec3 vColor;
      void main() {
        vColor = aColor;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = min(aSize * uScale / max(-mv.z, 0.1), 220.0);
      }`,
    fragmentShader: `
      varying vec3 vColor;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = pow(max(1.0 - d, 0.0), 2.2);
        gl_FragColor = vec4(vColor * a, 1.0);
        #include <colorspace_fragment>
      }`,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });

  function glowPoints(count, colorAt) {
    const geo = new THREE.BufferGeometry();
    const pos = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    const size = new THREE.BufferAttribute(new Float32Array(count), 1);
    const col = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    pos.setUsage(THREE.DynamicDrawUsage);
    size.setUsage(THREE.DynamicDrawUsage);
    const c = new THREE.Color();
    for (let i = 0; i < count; i++) {
      c.set(colorAt(i));
      col.setXYZ(i, c.r, c.g, c.b);
    }
    geo.setAttribute('position', pos);
    geo.setAttribute('aSize', size);
    geo.setAttribute('aColor', col);
    const pts = new THREE.Points(geo, glowMat);
    pts.frustumCulled = false;
    return { pts, pos, size };
  }

  let gems = null;
  let gemHalo = null;
  const gemGot = new Uint8Array(gemList.length);
  const gemPop = new Float32Array(gemList.length).fill(-1);
  if (gemList.length) {
    const geo = new THREE.OctahedronGeometry(0.27, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: C.gem,
      emissive: C.gem,
      emissiveIntensity: 0.85,
      roughness: 0.25,
      metalness: 0,
      flatShading: true,
    });
    gems = new THREE.InstancedMesh(geo, mat, gemList.length);
    gems.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    gems.frustumCulled = false;
    stage.add(gems);
    gemHalo = glowPoints(gemList.length, () => '#b8862e');
    stage.add(gemHalo.pts);
  }

  let goal = null;
  if (level.goal && level.goal.pos) {
    const gr = num(level.goal.radius, 1.2);
    const group = new THREE.Group();
    group.position.set(level.goal.pos[0], level.goal.pos[1] - ballR + 0.05, level.goal.pos[2]);
    const ringGeo = new THREE.TorusGeometry(gr, 0.09, 8, 40).rotateX(Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({ color: C.goal });
    const base = new THREE.Mesh(ringGeo, ringMat);
    const floats = [new THREE.Mesh(ringGeo, ringMat), new THREE.Mesh(ringGeo, ringMat)];
    const discMat = new THREE.MeshBasicMaterial({
      color: C.goal,
      transparent: true,
      opacity: 0.2,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const disc = new THREE.Mesh(new THREE.CircleGeometry(gr * 0.96, 32).rotateX(-Math.PI / 2), discMat);
    const pillarMat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(C.goal) }, uTime: { value: 0 }, uPower: { value: 1 } },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uTime;
        uniform float uPower;
        varying vec2 vUv;
        void main() {
          float a = pow(1.0 - vUv.y, 1.7) * (0.3 + 0.08 * sin(vUv.y * 34.0 - uTime * 4.0)) * uPower;
          gl_FragColor = vec4(uColor * a, 1.0);
          #include <colorspace_fragment>
        }`,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const pillarH = 18;
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(gr * 0.86, gr * 0.86, pillarH, 24, 1, true), pillarMat);
    pillar.position.y = pillarH / 2;
    group.add(base, floats[0], floats[1], disc, pillar);
    stage.add(group);
    goal = { group, base, floats, discMat, pillarMat };
  }

  const blobMat = new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: 0.5 } },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        float d = length(vUv - 0.5) * 2.0;
        gl_FragColor = vec4(0.05, 0.02, 0.12, uOpacity * (1.0 - smoothstep(0.3, 1.0, d)));
      }`,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), blobMat);
  blob.visible = false;
  stage.add(blob);

  const ballMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: textures.ball,
    roughness: 0.32,
    metalness: 0,
    emissive: '#2a1420',
    emissiveIntensity: 0.35,
  });
  const ball = new THREE.Mesh(new THREE.SphereGeometry(ballR, 32, 20), ballMat);
  ball.position.set(start[0], start[1], start[2]);
  scene.add(ball);

  const sunDir = new THREE.Vector3(-0.25, 0.11, -0.96).normalize();
  const skyMat = new THREE.ShaderMaterial({
    uniforms: {
      uTop: { value: new THREE.Color(C.skyTop) },
      uMid: { value: new THREE.Color(C.skyMid) },
      uHor: { value: new THREE.Color(C.horizon) },
      uLow: { value: new THREE.Color(C.skyLow) },
      uSun: { value: new THREE.Color(C.sun) },
      uSunDir: { value: sunDir },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 uTop;
      uniform vec3 uMid;
      uniform vec3 uHor;
      uniform vec3 uLow;
      uniform vec3 uSun;
      uniform vec3 uSunDir;
      varying vec3 vDir;
      void main() {
        vec3 dir = normalize(vDir);
        float h = dir.y;
        vec3 c = mix(uHor, uMid, smoothstep(0.0, 0.3, h));
        c = mix(c, uTop, smoothstep(0.24, 0.8, h));
        c = mix(uLow, c, smoothstep(-0.5, 0.02, h));
        float d = max(dot(dir, uSunDir), 0.0);
        c += uSun * (smoothstep(0.9982, 0.9990, d) + 0.4 * pow(d, 40.0)) + uHor * 0.22 * pow(d, 5.0);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(600, 24, 16), skyMat);
  sky.frustumCulled = false;
  // Drawn after the other opaque meshes so only uncovered pixels run the sky shader.
  sky.renderOrder = 1000;
  scene.add(sky);

  const rnd = mulberry32(20261218);
  const decor = new THREE.Group();
  decor.position.copy(centre);
  scene.add(decor);

  const islandCount = 8;
  const rockGeo = new THREE.ConeGeometry(1, 1, 7).rotateX(Math.PI).translate(0, -0.5, 0);
  const capGeo = new THREE.CylinderGeometry(1.05, 1, 0.14, 7).translate(0, 0.07, 0);
  const rocks = new THREE.InstancedMesh(rockGeo, new THREE.MeshLambertMaterial({ color: '#4b3b7a', flatShading: true }), islandCount);
  const caps = new THREE.InstancedMesh(capGeo, new THREE.MeshLambertMaterial({ color: '#3fb5a8', flatShading: true }), islandCount);
  const islandTops = [];
  for (let i = 0; i < islandCount; i++) {
    const a = ((i + rnd() * 0.7) / islandCount) * Math.PI * 2;
    const rad = span + 34 + rnd() * 70;
    const r = 4 + rnd() * 6;
    const hgt = 7 + rnd() * 10;
    const y = -22 + rnd() * 34;
    V.set(Math.sin(a) * rad, y, Math.cos(a) * rad);
    Q.setFromAxisAngle(UP, rnd() * 6.28);
    M.compose(V, Q, S.set(r, hgt, r));
    rocks.setMatrixAt(i, M);
    M.compose(V, Q, S.set(r, r * 0.6, r));
    caps.setMatrixAt(i, M);
    islandTops.push([V.x, V.y + 1.6, V.z]);
  }
  rocks.frustumCulled = false;
  caps.frustumCulled = false;
  decor.add(rocks, caps);

  const cloudGroup = new THREE.Group();
  const puffs = [];
  for (let i = 0; i < 7; i++) {
    const a = ((i + rnd()) / 7) * Math.PI * 2;
    const rad = span + 70 + rnd() * 120;
    const y = i % 3 === 2 ? -34 + rnd() * 12 : 14 + rnd() * 46;
    const n = 4 + Math.floor(rnd() * 3);
    for (let k = 0; k < n; k++) {
      puffs.push({
        x: Math.sin(a) * rad + (k - n / 2) * 7 + rnd() * 3,
        y: y + rnd() * 2.5,
        z: Math.cos(a) * rad + (rnd() - 0.5) * 8,
        sx: 7 + rnd() * 6,
        sy: 2.4 + rnd() * 1.8,
        sz: 5 + rnd() * 4,
      });
    }
  }
  const clouds = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 1),
    new THREE.MeshLambertMaterial({ color: '#ffc4ad', emissive: C.skyMid, emissiveIntensity: 0.55, fog: false, flatShading: true }),
    puffs.length,
  );
  puffs.forEach((p, i) => {
    M.compose(V.set(p.x, p.y, p.z), Q.identity(), S.set(p.sx, p.sy, p.sz));
    clouds.setMatrixAt(i, M);
  });
  clouds.frustumCulled = false;
  cloudGroup.add(clouds);
  decor.add(cloudGroup);

  const lanternBase = [];
  for (const t of islandTops) lanternBase.push({ x: t[0], y: t[1], z: t[2], ph: rnd() * 6.28, amp: 0.25, size: 5 });
  for (let i = 0; i < 46; i++) {
    const a = rnd() * Math.PI * 2;
    const rad = span + 22 + rnd() * 130;
    lanternBase.push({
      x: Math.sin(a) * rad,
      y: -14 + rnd() * 58,
      z: Math.cos(a) * rad,
      ph: rnd() * 6.28,
      amp: 1.5 + rnd() * 2.5,
      size: 2.2 + rnd() * 2.6,
    });
  }
  const lanternTints = ['#ffd166', '#ff9a52', '#ffb86b', '#ffe29a'];
  const lanterns = glowPoints(lanternBase.length, (i) => lanternTints[i % lanternTints.length]);
  lanternBase.forEach((l, i) => lanterns.size.setX(i, l.size));
  decor.add(lanterns.pts);

  const startYaw = num(level.startYaw, 0);
  const titleCentre = new THREE.Vector3(start[0] - Math.sin(startYaw) * 6, start[1], start[2] - Math.cos(startYaw) * 6);

  const ballPos = new THREE.Vector3(start[0], start[1], start[2]);
  const camPos = new THREE.Vector3();
  const camLook = new THREE.Vector3();
  const want = new THREE.Vector3();
  const look = new THREE.Vector3();
  const hitNormal = new THREE.Vector3();
  let camReady = false;
  let prevPhase = '';
  let orbit = 0;
  let followRate = 9;
  let tiltX = 0;
  let tiltZ = 0;
  let clock = 0;

  function castDown(o, time) {
    let best = Infinity;
    for (const b of rayBoxes) {
      const c = boxCenter(b.box, time);
      V.set(o.x - c[0], o.y - c[1], o.z - c[2]).applyQuaternion(b.qi);
      let tmin = -Infinity;
      let tmax = Infinity;
      let axis = -1;
      for (let a = 0; a < 3; a++) {
        const p = V.getComponent(a);
        const d = b.ld.getComponent(a);
        const h = b.half[a];
        if (Math.abs(d) < 1e-8) {
          if (Math.abs(p) > h) {
            tmin = Infinity;
            break;
          }
          continue;
        }
        let t1 = (-h - p) / d;
        let t2 = (h - p) / d;
        if (t1 > t2) {
          const t = t1;
          t1 = t2;
          t2 = t;
        }
        if (t1 > tmin) {
          tmin = t1;
          axis = a;
        }
        if (t2 < tmax) tmax = t2;
      }
      if (axis < 0 || tmin > tmax || tmin < 0 || tmin >= best) continue;
      best = tmin;
      hitNormal
        .set(0, 0, 0)
        .setComponent(axis, b.ld.getComponent(axis) > 0 ? -1 : 1)
        .applyQuaternion(b.q);
    }
    return best;
  }

  function update(frame) {
    const f = frame || {};
    const st = f.state || {};
    const dt = clamp(num(f.dt, 1 / 60), 0, 0.1);
    clock = num(f.now, clock + dt);
    const now = clock;
    const time = num(st.time, 0);
    const phase = f.phase || st.status || 'playing';
    const yaw = num(f.camYaw, 0);

    const p = st.pos;
    if (p && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2])) ballPos.set(p[0], p[1], p[2]);
    ball.position.copy(ballPos);
    const q = st.quat;
    if (q && Number.isFinite(q[0] + q[1] + q[2] + q[3]) && q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3] > 1e-6) {
      ball.quaternion.set(q[0], q[1], q[2], q[3]).normalize();
    }

    let tx = 0;
    let tz = 0;
    if ((phase === 'playing' || phase === 'ready') && f.tilt) {
      tx = num(f.tilt.x, 0);
      tz = num(f.tilt.z, 0);
      const m = Math.hypot(tx, tz);
      if (m > 1) {
        tx /= m;
        tz /= m;
      }
    }
    const kt = 1 - Math.exp(-dt * 10);
    tiltX += (tx - tiltX) * kt;
    tiltZ += (tz - tiltZ) * kt;
    // Pivoting on the ball centre keeps the ball tangent to whatever surface it rests on.
    stage.quaternion.setFromEuler(E.set(tiltZ * MAX_TILT, 0, -tiltX * MAX_TILT, 'XYZ'));
    stage.position.copy(ballPos).sub(V.copy(ballPos).applyQuaternion(stage.quaternion));

    for (const m of movers) {
      const c = boxCenter(m.box, time);
      m.obj.position.set(c[0], c[1], c[2]);
    }
    const pulse = Math.sin(now * 5);
    bumperMat.emissiveIntensity = 0.6 + 0.3 * pulse;
    for (const b of bumpers) {
      const c = boxCenter(b.box, time);
      b.obj.position.set(c[0], c[1], c[2]);
      b.obj.scale.setScalar(1 + 0.02 * pulse);
    }

    if (gems) {
      const got = st.gems;
      for (let i = 0; i < gemList.length; i++) {
        const g = gemList[i].pos;
        const has = !!(got && got[i]);
        if (has && !gemGot[i]) gemPop[i] = 0;
        if (!has) gemPop[i] = -1;
        gemGot[i] = has ? 1 : 0;
        let s = 1;
        let lift = Math.sin(now * 2.2 + i * 0.9) * 0.1;
        if (has) {
          s = 0;
          if (gemPop[i] >= 0 && gemPop[i] < POP_TIME) {
            gemPop[i] += dt;
            const k = Math.min(gemPop[i] / POP_TIME, 1);
            s = k < 0.35 ? 1 + 2 * k : 1.7 * (1 - (k - 0.35) / 0.65);
            lift += k * 0.7;
          }
        }
        Q.setFromAxisAngle(UP, now * 1.8 + i * 0.7);
        M.compose(V.set(g[0], g[1] + lift, g[2]), Q, S.set(s, s * 1.5, s));
        gems.setMatrixAt(i, M);
        gemHalo.pos.setXYZ(i, g[0], s > 0 ? g[1] + lift : -1e4, g[2]);
        gemHalo.size.setX(i, 1.9 * s);
      }
      gems.instanceMatrix.needsUpdate = true;
      gemHalo.pos.needsUpdate = true;
      gemHalo.size.needsUpdate = true;
    }

    if (goal) {
      const won = phase === 'goal';
      goal.base.rotation.y = now * 0.6;
      goal.floats.forEach((ring, i) => {
        const h = (now * (won ? 1.6 : 0.7) + i * 1.6) % 3.2;
        ring.position.y = h;
        ring.scale.setScalar(Math.max(0.05, 1 - (h / 3.2) * 0.75));
      });
      goal.discMat.opacity = (won ? 0.4 : 0.2) + 0.08 * Math.sin(now * 3);
      goal.pillarMat.uniforms.uTime.value = now;
      goal.pillarMat.uniforms.uPower.value = won ? 1.8 : 1;
    }

    const drop = castDown(ballPos, time);
    if (Number.isFinite(drop)) {
      const gap = Math.max(0, drop - ballR);
      blob.visible = true;
      blob.position.set(ballPos.x, ballPos.y - drop, ballPos.z).addScaledVector(hitNormal, 0.025);
      blob.quaternion.setFromUnitVectors(FRONT, hitNormal);
      blob.scale.setScalar(ballR * 2.5 * (1 + gap * 0.14));
      blobMat.uniforms.uOpacity.value = 0.55 * clamp(1 - gap / 10, 0.12, 1);
    } else {
      blob.visible = false;
    }

    const changed = phase !== prevPhase;
    let snap = !camReady;
    if (changed) {
      if (prevPhase === 'fell' || prevPhase === 'goal' || prevPhase === 'timeup') snap = true;
      if (prevPhase === 'title') followRate = 1.5;
      if (phase === 'goal') orbit = yaw;
    }
    followRate = Math.min(9, followRate + dt * 5);
    let rate = followRate;
    const sy = Math.sin(yaw);
    const cy = Math.cos(yaw);
    if (phase === 'title') {
      const a = now * 0.18;
      want.set(titleCentre.x + Math.sin(a) * 12, titleCentre.y + 7, titleCentre.z + Math.cos(a) * 12);
      look.copy(titleCentre);
      rate = 3;
    } else if (phase === 'goal') {
      orbit += dt * 0.5;
      want.set(ballPos.x + Math.sin(orbit) * 5.5, ballPos.y + 2.8, ballPos.z + Math.cos(orbit) * 5.5);
      look.set(ballPos.x, ballPos.y + 0.4, ballPos.z);
      rate = 4;
    } else if (phase === 'fell' && camReady && !snap) {
      want.copy(camPos);
      look.copy(ballPos);
    } else {
      want.set(ballPos.x + sy * CAM_BACK, ballPos.y + CAM_UP, ballPos.z + cy * CAM_BACK);
      look.set(ballPos.x - sy * 2, ballPos.y + 0.8, ballPos.z - cy * 2);
    }
    if (snap || camPos.distanceToSquared(want) > 3600) {
      camPos.copy(want);
      camLook.copy(look);
      camReady = true;
    } else {
      camPos.lerp(want, 1 - Math.exp(-dt * rate));
      camLook.lerp(look, 1 - Math.exp(-dt * Math.max(rate, 6) * 1.4));
    }
    prevPhase = phase;
    camera.position.copy(camPos);
    if (camPos.distanceToSquared(camLook) > 1e-6) camera.lookAt(camLook);

    sky.position.copy(camPos);
    cloudGroup.rotation.y = now * 0.006;
    for (let i = 0; i < lanternBase.length; i++) {
      const l = lanternBase[i];
      lanterns.pos.setXYZ(i, l.x + Math.sin(now * 0.13 + l.ph) * l.amp, l.y + Math.sin(now * 0.25 + l.ph * 2) * l.amp, l.z);
    }
    lanterns.pos.needsUpdate = true;
  }

  function setViewport(width, height, pixelRatio) {
    const aspect = width / height;
    const t = clamp((1.25 - aspect) / 0.65, 0, 1);
    camera.aspect = aspect;
    camera.fov = 55 + 21 * t * t * (3 - 2 * t);
    camera.updateProjectionMatrix();
    glowMat.uniforms.uScale.value = (height * pixelRatio) / (2 * Math.tan((camera.fov * Math.PI) / 360));
  }

  return { scene, camera, stage, ball, blob, gems, textures, update, setViewport };
}

export function createRenderer(canvas, level, options) {
  const opts = options || {};
  const built = buildScene(level || {});
  let gl = null;
  let lost = false;
  let warned = false;

  if (!opts.headless) {
    try {
      gl = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: false,
        stencil: false,
        powerPreference: 'high-performance',
      });
      gl.setClearColor(C.fog, 1);
      const aniso = Math.min(8, gl.capabilities.getMaxAnisotropy());
      for (const key of ['floor', 'ramp']) if (built.textures[key]) built.textures[key].anisotropy = aniso;
    } catch (err) {
      gl = null;
    }
    if (canvas && canvas.addEventListener) {
      canvas.addEventListener('webglcontextlost', (e) => {
        if (e && e.preventDefault) e.preventDefault();
        lost = true;
      });
      canvas.addEventListener('webglcontextrestored', () => {
        lost = false;
      });
    }
  }

  function resize(width, height, dpr) {
    const w = Math.max(1, Math.floor(num(width, 1)));
    const h = Math.max(1, Math.floor(num(height, 1)));
    const pr = clamp(num(dpr, 1), 0.5, 2);
    built.setViewport(w, h, pr);
    if (gl) {
      try {
        gl.setPixelRatio(pr);
        gl.setSize(w, h, true);
      } catch (err) {
        lost = true;
      }
    }
  }

  function render(frame) {
    built.update(frame);
    if (!gl || lost) return;
    try {
      gl.render(built.scene, built.camera);
    } catch (err) {
      if (!warned && typeof console !== 'undefined') console.warn('Skyroll renderer skipped a frame:', err);
      warned = true;
    }
  }

  const win = typeof window !== 'undefined' ? window : null;
  resize(
    (canvas && canvas.clientWidth) || (win && win.innerWidth) || 390,
    (canvas && canvas.clientHeight) || (win && win.innerHeight) || 844,
    (win && win.devicePixelRatio) || 1,
  );

  return {
    resize,
    render,
    update: built.update,
    scene: built.scene,
    camera: built.camera,
    parts: built,
    get ok() {
      return !!gl && !lost;
    },
  };
}
