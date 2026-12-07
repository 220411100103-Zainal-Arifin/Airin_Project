import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import RAPIER from "@dimforge/rapier3d-compat";

async function main() {
  // ===============================================================
  // BAGIAN A. DUNIA 3D: arena lingkaran, batu, rumput, fisika
  // ===============================================================
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const STEP = 1 / 60;
  let accumulator = 0;

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const normAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const $ = (id) => document.getElementById(id);
  function mulberry32(a) {
    return () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const BG = 0xf3f1ea;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(BG);
  scene.fog = new THREE.Fog(BG, 34, 90);

  const camera = new THREE.PerspectiveCamera(
    40,
    innerWidth / innerHeight,
    0.1,
    150,
  );
  camera.position.set(0, 14, 25);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  document.body.appendChild(renderer.domElement);
  renderer.domElement.style.touchAction = "none";

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0.9, 0);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI / 2 - 0.05;
  controls.minDistance = 4;
  controls.maxDistance = 34;
  controls.update();

  scene.add(new THREE.HemisphereLight(0xffffff, 0xd9d5c8, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(6, 12, 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {
    left: -19,
    right: 19,
    top: 19,
    bottom: -19,
    near: 1,
    far: 70,
  });
  sun.shadow.radius = 4;
  scene.add(sun);

  const outlineMat = new THREE.MeshBasicMaterial({
    color: 0x25232b,
    side: THREE.BackSide,
  });
  const toon = (color) => new THREE.MeshToonMaterial({ color });

  function makeMesh(geometry, color, outline = 0.06) {
    const mesh = new THREE.Mesh(geometry, toon(color));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (outline > 0) {
      const edge = new THREE.Mesh(geometry, outlineMat);
      edge.scale.setScalar(1 + outline);
      mesh.add(edge);
    }
    return mesh;
  }

  // ---- Lantai tak berbatas (visual) + tanah ----
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), toon(BG));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(150, 0.5, 150).setTranslation(0, -0.5, 0),
  );

  // ---- Arena lingkaran: dinding tak terlihat berbentuk cincin ----
  const ARENA_R = 14;
  const MARGIN = 0.7; // jarak aman karakter dari tepi
  const clampToArena = (p, m = MARGIN) => {
    const max = ARENA_R - m;
    const d = Math.hypot(p.x, p.z);
    if (d <= max) return { x: p.x, z: p.z };
    const k = max / d;
    return { x: p.x * k, z: p.z * k };
  };
  {
    const N = 40;
    const ringR = ARENA_R + 0.5;
    const half = ringR * Math.tan(Math.PI / N) + 0.15;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      const th = -(a + Math.PI / 2); // sumbu x lokal segmen menyinggung lingkaran
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(half, 3, 0.5)
          .setTranslation(Math.cos(a) * ringR, 3, Math.sin(a) * ringR)
          .setRotation({ x: 0, y: Math.sin(th / 2), z: 0, w: Math.cos(th / 2) })
          .setRestitution(0.3),
      );
    }
    const platform = new THREE.Mesh(
      new THREE.CircleGeometry(ARENA_R, 96),
      toon(0xeae6d8),
    );
    platform.rotation.x = -Math.PI / 2;
    platform.position.y = 0.01;
    platform.receiveShadow = true;
    scene.add(platform);

    // dua garis tepi: satu rapi, satu bergoyang seperti digambar tangan
    const ring = (wobble, y) => {
      const pts = [];
      for (let i = 0; i < 160; i++) {
        const a = (i / 160) * Math.PI * 2;
        const r = ARENA_R + wobble * Math.sin(a * 5 + 1.3) + wobble * 0.6;
        pts.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
      }
      return new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: 0x25232b }),
      );
    };
    scene.add(ring(0, 0.02), ring(0.06, 0.02));
  }

  // ---- Batu: padat (menghalangi karakter dan benda) ----
  const rocks = []; // { x, z, r }
  {
    const rng = mulberry32(7);
    for (let i = 0; i < 16; i++) {
      let x = 0;
      let z = 0;
      let r = 0.5;
      for (let tries = 0; tries < 40; tries++) {
        const ang = rng() * Math.PI * 2;
        const dist = 4.5 + rng() * (ARENA_R - 5.7);
        r = 0.45 + rng() * 0.75;
        x = Math.cos(ang) * dist;
        z = Math.sin(ang) * dist;
        if (rocks.every((k) => Math.hypot(k.x - x, k.z - z) > k.r + r + 0.9))
          break;
      }
      const mesh = makeMesh(
        new THREE.IcosahedronGeometry(r, 0),
        0xdad9d3,
        0.05,
      );
      mesh.scale.set(1, 0.65, 1);
      mesh.rotation.y = rng() * 6.28;
      mesh.position.set(x, r * 0.3, z);
      scene.add(mesh);
      world.createCollider(
        RAPIER.ColliderDesc.cylinder(r * 0.47, r * 0.92).setTranslation(
          x,
          r * 0.47,
          z,
        ),
      );
      rocks.push({ x, z, r });
    }
  }
  const avoidRocks = (p) => {
    for (const k of rocks) {
      const dx = p.x - k.x;
      const dz = p.z - k.z;
      const d = Math.hypot(dx, dz);
      const min = k.r * 0.95 + 0.42;
      if (d < min && d > 1e-4) {
        p.x = k.x + (dx / d) * min;
        p.z = k.z + (dz / d) * min;
      }
    }
    return p;
  };

  const grassSpots = []; // titik rumpun rumput, untuk disentuh karakter

  // ---- Rumput: rumpun kecil, satu InstancedMesh ----
  {
    const rng = mulberry32(21);
    const geo = new THREE.ConeGeometry(0.045, 0.28, 4);
    geo.translate(0, 0.17, 0);
    const N = 600;
    const grass = new THREE.InstancedMesh(geo, toon(0x3d3b45), N);
    grass.receiveShadow = true;
    const dummy = new THREE.Object3D();
    let i = 0;
    while (i < N) {
      const a = rng() * Math.PI * 2;
      const d = 0.8 + Math.sqrt(rng()) * (ARENA_R - 1.4);
      const cx = Math.cos(a) * d;
      const cz = Math.sin(a) * d;
      if (rocks.some((k) => Math.hypot(k.x - cx, k.z - cz) < k.r + 0.3))
        continue;
      grassSpots.push({ x: cx, z: cz });
      for (let b = 0; b < 3 && i < N; b++, i++) {
        const s = 0.7 + rng() * 0.8;
        dummy.position.set(
          cx + (rng() - 0.5) * 0.28,
          0.01,
          cz + (rng() - 0.5) * 0.28,
        );
        dummy.rotation.set(
          (rng() - 0.5) * 0.5,
          rng() * 6.28,
          (rng() - 0.5) * 0.5,
        );
        dummy.scale.set(s, s * (0.8 + rng() * 0.6), s);
        dummy.updateMatrix();
        grass.setMatrixAt(i, dummy.matrix);
      }
    }
    scene.add(grass);
  }

  // ===============================================================
  // BAGIAN A2. KARAKTER: tubuh, wajah ekspresif, efek simbol
  // ===============================================================
  const character = new THREE.Group();
  const HEAD_Y = 1.4;
  const INK = 0x1b1a22;
  const ink = new THREE.MeshBasicMaterial({ color: INK });

  const cloak = makeMesh(
    new THREE.CylinderGeometry(0.34, 0.62, 1.0, 28),
    0x34327a,
  );
  cloak.position.y = 0.5;
  character.add(cloak);

  const collar = makeMesh(
    new THREE.TorusGeometry(0.33, 0.09, 10, 28),
    0xf4f1e8,
    0.04,
  );
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.98;
  character.add(collar);

  const hands = [-1, 1].map((s) => {
    const h = makeMesh(new THREE.SphereGeometry(0.11, 14, 12), 0xf4f1e8, 0.08);
    h.position.set(s * 0.4, 0.62, 0.18);
    character.add(h);
    return h;
  });

  const headG = new THREE.Group();
  headG.position.y = HEAD_Y;
  character.add(headG);
  headG.add(makeMesh(new THREE.SphereGeometry(0.5, 32, 24), 0xf7e6d3));
  const hairTop = makeMesh(
    new THREE.SphereGeometry(0.54, 32, 24, 0, Math.PI * 2, 0, Math.PI * 0.52),
    0x2a2a6a,
    0.05,
  );
  hairTop.position.set(0, 0, -0.02);
  headG.add(hairTop);
  for (const side of [-1, 1]) {
    const lock = makeMesh(
      new THREE.CapsuleGeometry(0.14, 0.4, 6, 12),
      0x2a2a6a,
      0.08,
    );
    lock.position.set(side * 0.46, -0.15, -0.02);
    headG.add(lock);
  }

  // wajah: mata bulat, mata tersenyum (busur), alis, mulut, pipi merona
  const eyes = [];
  const arcEyes = [];
  const brows = [];
  const blushes = [];
  const arcGeo = new THREE.TorusGeometry(0.06, 0.016, 6, 14, Math.PI);
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 12), ink);
    eye.position.set(side * 0.17, -0.07, 0.465);
    headG.add(eye);
    eyes.push(eye);

    const arc = new THREE.Mesh(arcGeo, ink); // busur "∩" = mata tertawa
    arc.position.set(side * 0.17, -0.1, 0.47);
    arc.visible = false;
    headG.add(arc);
    arcEyes.push(arc);

    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.028, 0.02), ink);
    brow.position.set(side * 0.17, 0.07, 0.47);
    headG.add(brow);
    brows.push(brow);

    const blush = new THREE.Mesh(
      new THREE.CircleGeometry(0.075, 16),
      new THREE.MeshBasicMaterial({
        color: 0xff8fa8,
        transparent: true,
        opacity: 0,
      }),
    );
    blush.position.set(side * 0.3, -0.16, 0.385);
    blush.rotation.y = side * 0.7;
    headG.add(blush);
    blushes.push(blush);
  }
  const mouthGeo = new THREE.TorusGeometry(0.06, 0.014, 6, 14, Math.PI);
  const mouths = {
    smile: new THREE.Mesh(mouthGeo, ink),
    frown: new THREE.Mesh(mouthGeo, ink),
    flat: new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.02, 0.02), ink),
    open: new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), ink),
    smirk: new THREE.Mesh(mouthGeo, ink),
  };
  mouths.smile.rotation.z = Math.PI;
  mouths.smile.position.set(0, -0.17, 0.47);
  mouths.frown.position.set(0, -0.25, 0.465);
  mouths.flat.position.set(0, -0.21, 0.47);
  mouths.open.scale.y = 1.3;
  mouths.open.position.set(0, -0.21, 0.47);
  mouths.smirk.rotation.z = Math.PI + 0.35;
  mouths.smirk.position.set(0.05, -0.17, 0.47);
  mouths.soft = new THREE.Mesh(mouthGeo, ink);
  mouths.soft.rotation.z = Math.PI;
  mouths.soft.scale.set(0.7, 0.7, 1);
  mouths.soft.position.set(0, -0.19, 0.47);
  mouths.grin = new THREE.Mesh(mouthGeo, ink);
  mouths.grin.rotation.z = Math.PI;
  mouths.grin.scale.set(1.55, 1.3, 1);
  mouths.grin.position.set(0, -0.15, 0.47);
  mouths.kecil = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), ink);
  mouths.kecil.position.set(0, -0.21, 0.47);
  mouths.tawa = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 10), ink);
  mouths.tawa.scale.set(1.7, 1.15, 0.6);
  mouths.tawa.position.set(0, -0.19, 0.47);
  for (const m of Object.values(mouths)) {
    m.visible = false;
    headG.add(m);
  }
  scene.add(character);

  // ---- Ekspresi: tiap emosi = satu set angka target ----
  const BASE = {
    eye: 1, // besar mata
    lid: 1, // 1 = terbuka, kecil = setengah terpejam
    browY: 0,
    bl: 0, // alis kiri: + = marah (ujung dalam turun), - = cemas
    br: 0,
    tilt: 0, // kepala miring
    nod: 0, // + = menunduk
    blush: 0,
    bounce: 0, // lompat-lompat kecil saat diam
    shake: 0, // gemetar
    gx: 0, // arah pandang: -1 kiri .. 1 kanan
    gy: 0, // -1 bawah .. 1 atas
    mouth: "soft",
    arc: false,
  };
  const E = (o) => ({ ...BASE, ...o });
  const EXPR = {
    tenang: E({}),
    ceria: E({ browY: 0.015, tilt: 0.05, blush: 0.2, bounce: 0.03 }),
    murung: E({
      lid: 0.78,
      bl: -0.2,
      br: -0.2,
      nod: 0.1,
      tilt: -0.06,
      mouth: "flat",
      gy: -0.4,
    }),
    senang: E({
      arc: true,
      mouth: "grin",
      browY: 0.02,
      tilt: 0.08,
      nod: -0.06,
      bounce: 0.09,
      blush: 0.4,
    }),
    antusias: E({
      eye: 1.35,
      browY: 0.07,
      tilt: 0.1,
      nod: -0.1,
      bounce: 0.13,
      blush: 0.35,
      mouth: "grin",
    }),
    tertawa: E({
      arc: true,
      mouth: "tawa",
      browY: 0.03,
      tilt: 0.14,
      nod: -0.12,
      bounce: 0.15,
      blush: 0.5,
    }),
    penasaran: E({
      eye: 1.3,
      browY: 0.05,
      bl: -0.15,
      br: -0.15,
      tilt: 0.26,
      nod: -0.05,
      mouth: "kecil",
      gy: 0.5,
    }),
    berpikir: E({
      lid: 0.85,
      bl: 0.3,
      br: -0.25,
      tilt: -0.2,
      nod: -0.04,
      mouth: "flat",
      gx: -0.7,
      gy: 0.8,
    }),
    ragu: E({
      lid: 0.8,
      bl: 0.3,
      br: -0.2,
      tilt: -0.16,
      nod: 0.05,
      mouth: "smirk",
      gx: 0.8,
      gy: -0.1,
    }),
    bingung: E({
      eye: 1.1,
      browY: 0.03,
      bl: 0.35,
      br: -0.3,
      tilt: -0.24,
      mouth: "frown",
      gx: 0.5,
      gy: 0.3,
    }),
    kaget: E({
      eye: 1.55,
      browY: 0.07,
      bl: -0.1,
      br: -0.1,
      mouth: "open",
      nod: -0.14,
    }),
    takut: E({
      eye: 1.4,
      browY: 0.05,
      bl: -0.45,
      br: -0.45,
      mouth: "frown",
      nod: 0.06,
      shake: 0.02,
      gy: -0.3,
    }),
    sedih: E({
      eye: 0.95,
      lid: 0.7,
      bl: -0.4,
      br: -0.4,
      mouth: "frown",
      nod: 0.22,
      blush: 0.15,
      gy: -0.6,
    }),
    kecewa: E({
      lid: 0.75,
      bl: -0.3,
      br: -0.3,
      mouth: "frown",
      nod: 0.16,
      tilt: -0.08,
      gy: -0.5,
    }),
    marah: E({
      eye: 0.9,
      lid: 0.6,
      bl: 0.55,
      br: 0.55,
      mouth: "frown",
      nod: 0.08,
    }),
    bosan: E({ lid: 0.4, tilt: -0.13, nod: 0.1, mouth: "flat", gx: -0.5 }),
    malu: E({
      lid: 0.8,
      blush: 1,
      mouth: "soft",
      nod: 0.2,
      tilt: 0.1,
      gx: 0.6,
      gy: -0.5,
    }),
    bangga: E({
      arc: true,
      mouth: "grin",
      bl: 0.15,
      br: 0.15,
      nod: -0.18,
      bounce: 0.05,
      blush: 0.25,
    }),
    lega: E({ arc: true, mouth: "soft", nod: 0.12, tilt: 0.05, blush: 0.2 }),
    serius: E({ lid: 0.78, bl: 0.28, br: 0.28, mouth: "flat", nod: 0.05 }),
    usil: E({
      eye: 0.85,
      lid: 0.7,
      bl: 0.4,
      br: -0.15,
      mouth: "smirk",
      tilt: 0.12,
      bounce: 0.05,
    }),
  };
  // nilai rasa tiap emosi; suasana hati bergerak ke arahnya lalu perlahan meluruh
  const VAL = {
    senang: 0.6,
    antusias: 0.8,
    tertawa: 0.8,
    bangga: 0.5,
    lega: 0.4,
    ceria: 0.3,
    malu: 0.2,
    penasaran: 0.1,
    kaget: 0,
    berpikir: 0,
    bingung: -0.1,
    ragu: -0.15,
    serius: -0.05,
    bosan: -0.2,
    murung: -0.3,
    kecewa: -0.45,
    sedih: -0.5,
    takut: -0.5,
    marah: -0.6,
  };
  const mood = { v: 0 };
  const NUM_KEYS = [
    "eye",
    "lid",
    "browY",
    "bl",
    "br",
    "tilt",
    "nod",
    "blush",
    "bounce",
    "shake",
    "gx",
    "gy",
  ];
  const faceCur = { ...BASE };
  const faceTgt = { ...BASE };
  let exprName = "tenang";
  let exprUntil = 0;
  let talking = false; // mulut bergerak saat ucapan sedang mengalir
  let talkUntil = 0;
  const hop = { y: 0, v: 0 };
  const blink = { next: performance.now() + 2500, t: 0 };

  // ---- Efek simbol melayang (hati, tanda tanya, tanda seru) ----
  function glyph(draw) {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    draw(c.getContext("2d"));
    const t = new THREE.CanvasTexture(c);
    if ("colorSpace" in t) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
  const textGlyph = (ch, color) =>
    glyph((g) => {
      g.font = "bold 54px ui-monospace, Consolas, monospace";
      g.textAlign = "center";
      g.fillStyle = color;
      g.fillText(ch, 32, 50);
    });
  const FX_TEX = {
    heart: glyph((g) => {
      g.fillStyle = "#ff5d8f";
      g.beginPath();
      g.moveTo(32, 56);
      g.bezierCurveTo(0, 32, 12, 6, 32, 20);
      g.bezierCurveTo(52, 6, 64, 32, 32, 56);
      g.fill();
    }),
    ask: textGlyph("?", "#25232b"),
    bang: textGlyph("!", "#25232b"),
    anger: textGlyph("!", "#d6334a"),
    dots: textGlyph("...", "#7a7880"),
  };
  const fx = [];
  function spawnFx(kind, n = 1) {
    for (let i = 0; i < n; i++) {
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: FX_TEX[kind],
          transparent: true,
          depthTest: false,
        }),
      );
      sp.scale.setScalar(kind === "heart" ? 0.3 : 0.38);
      sp.renderOrder = 10;
      const life = rand(1.6, 2.4);
      fx.push({
        sp,
        t: -i * 0.18,
        life,
        ox: (Math.random() - 0.5) * 0.9,
        oz: (Math.random() - 0.5) * 0.3,
        vy: rand(0.35, 0.6),
      });
      sp.visible = false;
      scene.add(sp);
    }
  }
  function updateFx(dt) {
    for (let i = fx.length - 1; i >= 0; i--) {
      const f = fx[i];
      f.t += dt;
      if (f.t < 0) continue;
      f.sp.visible = true;
      f.sp.position.set(char.x + f.ox, 2.25 + f.t * f.vy, char.z + f.oz);
      f.sp.material.opacity = clamp((f.life - f.t) / (f.life * 0.4), 0, 1);
      if (f.t > f.life) {
        scene.remove(f.sp);
        f.sp.material.dispose();
        fx.splice(i, 1);
      }
    }
  }

  const FX_FOR = {
    senang: ["heart", 2],
    antusias: ["heart", 3],
    bangga: ["heart", 2],
    malu: ["heart", 1],
    penasaran: ["ask", 1],
    bingung: ["ask", 2],
    berpikir: ["dots", 1],
    ragu: ["dots", 1],
    kecewa: ["dots", 1],
    bosan: ["dots", 1],
    kaget: ["bang", 1],
    takut: ["bang", 1],
    marah: ["anger", 1],
  };
  function emote(name, secs = 3.5) {
    if (!EXPR[name]) name = "tenang";
    exprName = name;
    exprUntil = performance.now() + secs * 1000;
    Object.assign(faceTgt, EXPR[name]);
    mood.v = clamp(mood.v + ((VAL[name] ?? 0) - mood.v) * 0.35, -1, 1);
    const f = FX_FOR[name];
    if (f && secs > 0) spawnFx(f[0], f[1]);
    if (name === "kaget" || name === "takut") hop.v = 3.2;
    if (name === "tertawa" || name === "antusias") hop.v = 2.2;
  }

  function updateFace(dt, now, holding) {
    mood.v *= Math.exp(-dt / 25);
    // tanpa emosi eksplisit, wajah dasar mengikuti suasana hati (tidak pernah benar-benar datar)
    if (now > exprUntil) {
      const b = mood.v > 0.3 ? "ceria" : mood.v < -0.3 ? "murung" : "tenang";
      if (exprName !== b) {
        exprName = b;
        Object.assign(faceTgt, EXPR[b]);
      }
    }
    const k = 1 - Math.exp(-dt * 14);
    for (const key of NUM_KEYS)
      faceCur[key] += (faceTgt[key] - faceCur[key]) * k;

    if (now > blink.next) {
      blink.t = 0.13;
      blink.next = now + rand(2200, 5200);
    }
    if (blink.t > 0) blink.t -= dt;
    const bl = blink.t > 0 ? 0.1 : 1;

    // mata dan kepala bergerak halus saat diam
    const idle = now > exprUntil ? 1 : 0.35;
    const gx = faceCur.gx + Math.sin(now / 1700) * 0.35 * idle;
    const gy = faceCur.gy + Math.sin(now / 2300 + 1) * 0.2 * idle;

    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? -1 : 1;
      eyes[i].visible = !faceTgt.arc;
      arcEyes[i].visible = faceTgt.arc;
      eyes[i].scale.set(
        faceCur.eye,
        faceCur.eye * faceCur.lid * bl,
        faceCur.eye,
      );
      eyes[i].position.x = s * 0.17 + gx * 0.028;
      eyes[i].position.y = -0.07 + gy * 0.024;
      brows[i].position.y = 0.07 + faceCur.browY;
      blushes[i].material.opacity = clamp(faceCur.blush, 0, 1) * 0.65;
    }
    brows[0].rotation.z = -faceCur.bl; // kiri: marah = ujung dalam turun
    brows[1].rotation.z = faceCur.br;

    // bicara: mulut membuka dan menutup
    let m = faceTgt.mouth;
    if (talking) {
      const cyc =
        m === "frown"
          ? ["kecil", "frown", "open"]
          : ["open", "kecil", m, "open"];
      m = cyc[Math.floor(now / 110) % cyc.length];
    }
    for (const [name, mesh] of Object.entries(mouths))
      mesh.visible = name === m;

    headG.rotation.z = faceCur.tilt + Math.sin(now / 3100) * 0.03 * idle;
    headG.rotation.x = faceCur.nod + (talking ? Math.sin(now / 150) * 0.03 : 0);
    headG.rotation.y = Math.sin(now / 2600) * 0.07 * idle + gx * 0.05;

    // tangan terangkat saat membawa benda
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? -1 : 1;
      const tx = holding ? s * 0.3 : s * 0.4;
      const ty = holding ? 0.78 : 0.62;
      const tz = holding ? 0.55 : 0.18;
      hands[i].position.x += (tx - hands[i].position.x) * k;
      hands[i].position.y += (ty - hands[i].position.y) * k;
      hands[i].position.z += (tz - hands[i].position.z) * k;
    }

    if (hop.y > 0 || hop.v !== 0) {
      hop.v -= 14 * dt;
      hop.y += hop.v * dt;
      if (hop.y <= 0) {
        hop.y = 0;
        hop.v = 0;
      }
    }
  }

  // ---- Karakter: keadaan dan benda kinematik ----
  const char = { x: 0, z: 0, yaw: 0, moving: false, held: null, heldSince: 0 };
  const SPEED = 3.4;
  const TURN = 8;

  const charBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, 0, 0),
  );
  world.createCollider(
    RAPIER.ColliderDesc.cylinder(0.9, 0.5).setTranslation(0, 0.9, 0),
    charBody,
  );

  function turnToward(targetYaw, maxDelta) {
    const diff = normAngle(targetYaw - char.yaw);
    char.yaw = normAngle(
      char.yaw + Math.max(-maxDelta, Math.min(maxDelta, diff)),
    );
    return Math.abs(diff);
  }

  // ---- Registri objek ----
  const TYPE_INFO = {
    bola: {
      pick: true,
      push: true,
      power: 5,
      stop: 0.95,
      holdY: 0.75,
      lift: 0.9,
    },
    kubus: {
      pick: true,
      push: true,
      power: 3.6,
      stop: 0.95,
      holdY: 0.8,
      lift: 0.8,
    },
    kotakpos: {
      pick: false,
      push: false,
      power: 0,
      stop: 1.05,
      holdY: 0,
      lift: 0.5,
    },
    bunga: {
      pick: false,
      push: false,
      power: 0,
      stop: 0.9,
      holdY: 0,
      lift: 0.5,
    },
  };

  const pose = { crouch: 0, reach: 0, reachUntil: 0, c: 0, r: 0 };
  const objects = [];
  const counters = { bola: 0, kubus: 0, kotakpos: 0, bunga: 0 };
  const findObject = (id) => objects.find((o) => o.id === id);
  const infoEl = $("info");
  const ui = { mode: null }; // null | "tanam" | "hapus"

  function refreshInfo() {
    const mode =
      ui.mode === "tanam"
        ? "MODE TANAM: klik tanah di mana saja"
        : ui.mode === "hapus"
          ? "MODE HAPUS: klik benda untuk menghilangkannya"
          : "seret benda untuk memindahkannya";
    infoEl.textContent = `Objek: ${objects.length}  |  ${mode}`;
  }

  function register(type, mesh, body, extra = {}) {
    counters[type] += 1;
    const id = `${type}_${counters[type]}`;
    scene.add(mesh);
    const o = { id, type, mesh, body, held: false, ...extra };
    mesh.userData.obj = o;
    objects.push(o);
    refreshInfo();
    onObjectPlaced(o);
    return id;
  }

  function randomSpawn() {
    const a = rand(0, Math.PI * 2);
    const d = rand(2, 9);
    return { x: Math.cos(a) * d, y: 4, z: Math.sin(a) * d };
  }

  const CUBE = 0.5;
  function spawnKubus() {
    const p = randomSpawn();
    const mesh = makeMesh(
      new THREE.BoxGeometry(CUBE, CUBE, CUBE),
      0xc9c5b8,
      0.06,
    );
    const b = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(p.x, p.y, p.z)
        .setLinearDamping(0.6)
        .setAngularDamping(1.5),
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(CUBE / 2, CUBE / 2, CUBE / 2)
        .setRestitution(0.05)
        .setFriction(0.9),
      b,
    );
    return register("kubus", mesh, b);
  }

  function spawnBola() {
    const r = 0.25;
    const p = randomSpawn();
    const mesh = makeMesh(new THREE.SphereGeometry(r, 24, 18), 0xffffff, 0.08);
    const b = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(p.x, p.y, p.z)
        .setLinearDamping(0.8)
        .setAngularDamping(2.0),
    );
    world.createCollider(
      RAPIER.ColliderDesc.ball(r).setRestitution(0.65).setFriction(0.5),
      b,
    );
    return register("bola", mesh, b);
  }

  function spawnKotakPos() {
    const p = randomSpawn();
    const group = new THREE.Group();
    const base = makeMesh(
      new THREE.CylinderGeometry(0.28, 0.28, 0.06, 20),
      0x8a8a86,
      0.1,
    );
    base.position.y = 0.03;
    const post = makeMesh(new THREE.BoxGeometry(0.1, 1.2, 0.1), 0x8a8a86, 0.12);
    post.position.y = 0.66;
    const box = makeMesh(new THREE.BoxGeometry(0.5, 0.3, 0.32), 0xc9c9c4, 0.07);
    box.position.y = 1.41;
    group.add(base, post, box);

    const b = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(p.x, p.y, p.z)
        .setLinearDamping(0.5)
        .setAngularDamping(1.0),
    );
    world.createCollider(
      RAPIER.ColliderDesc.cylinder(0.03, 0.28)
        .setTranslation(0, 0.03, 0)
        .setFriction(0.8),
      b,
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.05, 0.6, 0.05).setTranslation(0, 0.66, 0),
      b,
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.25, 0.15, 0.16).setTranslation(0, 1.41, 0),
      b,
    );
    return register("kotakpos", group, b);
  }

  // Bunga tidak berfisika: body tiruan hanya melaporkan posisinya.
  const PETAL = [0xf29bb5, 0xf6d36b, 0xb9a6e8, 0xffffff, 0xf4a07a];
  const GROW_MS = 30000;
  function spawnBunga(x, z) {
    const g = new THREE.Group();
    const sg = new THREE.CylinderGeometry(0.025, 0.035, 1, 6);
    sg.translate(0, 0.5, 0);
    const batang = makeMesh(sg, 0x6e9a62, 0.12);
    const kepala = new THREE.Group();
    kepala.add(makeMesh(new THREE.SphereGeometry(0.07, 12, 10), 0xf2c94c, 0.1));
    const warna = pick(PETAL);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const p = makeMesh(new THREE.SphereGeometry(0.09, 10, 8), warna, 0.1);
      p.scale.set(1, 0.5, 1);
      p.position.set(Math.cos(a) * 0.13, 0, Math.sin(a) * 0.13);
      kepala.add(p);
    }
    const daun = [-1, 1].map((s) => {
      const l = makeMesh(new THREE.SphereGeometry(0.08, 10, 8), 0x7fae6f, 0.1);
      l.scale.set(1.6, 0.35, 0.8);
      l.position.x = s * 0.1;
      l.rotation.z = s * 0.5;
      return l;
    });
    const hit = new THREE.Mesh(
      new THREE.CylinderGeometry(0.3, 0.3, 0.9, 8),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hit.position.y = 0.45;
    const alas = new THREE.Mesh(
      new THREE.CircleGeometry(0.2, 16),
      toon(0x8a7a62),
    );
    alas.rotation.x = -Math.PI / 2;
    alas.position.y = 0.025;
    alas.receiveShadow = true;
    g.add(alas, batang, kepala, ...daun, hit);
    const body = {
      isStub: true,
      translation: () => ({ x, y: 0, z }),
      rotation: () => ({ x: 0, y: 0, z: 0, w: 1 }),
      numColliders: () => 0,
    };
    return register("bunga", g, body, {
      fixed: true,
      t0: performance.now(),
      tahap: "tunas",
      batang,
      kepala,
      daun,
      fase: Math.random() * 6.28,
      tinggiMax: rand(0.75, 1.05),
    });
  }

  // ===============================================================
  // BAGIAN A3. SERET BENDA: Pencipta memindahkan benda dengan mouse/sentuh
  // ===============================================================
  const drag = {
    o: null,
    pos: new THREE.Vector3(),
    tx: 0,
    ty: 0,
    tz: 0,
    lift: 1,
    hist: [],
  };
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const planeHit = new THREE.Vector3();
  const dom = renderer.domElement;

  function setRay(e) {
    const r = dom.getBoundingClientRect();
    ndc.set(
      ((e.clientX - r.left) / r.width) * 2 - 1,
      -((e.clientY - r.top) / r.height) * 2 + 1,
    );
    ray.setFromCamera(ndc, camera);
  }
  function objectAt(e) {
    setRay(e);
    const hit = ray.intersectObjects(
      objects.map((o) => o.mesh),
      true,
    )[0];
    if (!hit) return null;
    let n = hit.object;
    while (n && !n.userData.obj) n = n.parent;
    return n ? n.userData.obj : null;
  }

  dom.addEventListener(
    "pointerdown",
    (e) => {
      if (e.button !== 0 || ui.mode) return;
      const o = objectAt(e);
      if (!o || o.fixed) return;
      controls.enabled = false; // cegah kamera ikut berputar
      dom.setPointerCapture(e.pointerId);
      abortPlay();
      if (char.held === o) release({ x: 0, y: 0, z: 0 });
      const t = o.body.translation();
      o.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      o.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      o.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true); // berdiri tegak
      setSensor(o.body, true);
      o.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
      drag.o = o;
      drag.lift = TYPE_INFO[o.type].lift;
      drag.pos.set(t.x, Math.max(t.y, drag.lift), t.z);
      drag.tx = drag.pos.x;
      drag.ty = drag.lift;
      drag.tz = drag.pos.z;
      drag.hist = [];
      dragPlane.constant = -drag.lift;
      dom.style.cursor = "grabbing";
      touchInteract();
    },
    { capture: true },
  );

  dom.addEventListener("pointermove", (e) => {
    if (!drag.o) {
      if (e.buttons === 0) {
        const h = objectAt(e);
        dom.style.cursor =
          ui.mode === "tanam"
            ? "crosshair"
            : ui.mode === "hapus"
              ? h
                ? "not-allowed"
                : ""
              : h && !h.fixed
                ? "grab"
                : "";
      }
      return;
    }
    setRay(e);
    if (!ray.ray.intersectPlane(dragPlane, planeHit)) return;
    const p = clampToArena({ x: planeHit.x, z: planeHit.z }, 0.5);
    drag.tx = p.x;
    drag.tz = p.z;
    const now = performance.now();
    drag.hist.push({ t: now, x: p.x, z: p.z });
    while (drag.hist.length > 2 && now - drag.hist[0].t > 120)
      drag.hist.shift();
    touchInteract();
  });

  function endDrag() {
    const o = drag.o;
    if (!o) return;
    drag.o = null;
    controls.enabled = true;
    dom.style.cursor = "";
    let vx = 0;
    let vz = 0;
    const h = drag.hist;
    if (h.length >= 2) {
      const dt = (h[h.length - 1].t - h[0].t) / 1000;
      if (dt > 0.02) {
        vx = (h[h.length - 1].x - h[0].x) / dt;
        vz = (h[h.length - 1].z - h[0].z) / dt;
        const sp = Math.hypot(vx, vz);
        if (sp > 8) {
          vx *= 8 / sp;
          vz *= 8 / sp;
        }
      }
    }
    setSensor(o.body, false);
    o.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    o.body.setLinvel({ x: vx, y: 0, z: vz }, true);
    onObjectMoved(o, Math.hypot(vx, vz));
  }
  dom.addEventListener("pointerup", endDrag);
  dom.addEventListener("pointercancel", endDrag);

  // ===============================================================
  // BAGIAN B. EKSEKUTOR AKSI
  // ===============================================================
  // Benda yang dipegang atau diseret dijadikan "sensor": tetap terlihat dan ikut bergerak,
  // tetapi tidak mendorong benda lain (akar bug "berjalan tanpa henti" yang lalu).
  function setSensor(body, on) {
    for (let i = 0; i < body.numColliders(); i++)
      body.collider(i).setSensor(on);
  }

  function resolveTarget(target) {
    if (typeof target === "string") {
      const o = findObject(target);
      if (!o || o.held) return null;
      const t = o.body.translation();
      return { x: t.x, z: t.z, stop: TYPE_INFO[o.type].stop };
    }
    if (
      target &&
      typeof target.x === "number" &&
      typeof target.z === "number"
    ) {
      return {
        ...avoidRocks(clampToArena(target)),
        stop: target.stop ?? 0.05,
      };
    }
    return null;
  }

  // Arah jalan yang menghindari batu: bila garis lurus ke tujuan menembus batu, belok ke sisi batu.
  function steerAround(hx, hz, dist, sides, pos) {
    let hit = null;
    for (const k of rocks) {
      const R = k.r * 0.95 + 0.42 + 0.25;
      if (Math.hypot(k.x - pos.x, k.z - pos.z) < R - 0.3) continue; // tujuannya batu itu sendiri
      const rx = k.x - char.x;
      const rz = k.z - char.z;
      const proj = rx * hx + rz * hz;
      if (proj <= 0 || proj > 3 || proj - R > dist) continue;
      const lat = -rx * hz + rz * hx;
      if (Math.abs(lat) >= R) continue;
      if (!hit || proj < hit.proj) hit = { k, R, proj, lat };
    }
    if (!hit) return { hx, hz };
    const { k, R, lat } = hit;
    let s = sides.get(k);
    if (s === undefined) {
      s = lat > 0 ? -1 : 1;
      sides.set(k, s);
    }
    const ax = k.x - hz * s * (R + 0.1) - char.x;
    const az = k.z + hx * s * (R + 0.1) - char.z;
    const L = Math.hypot(ax, az);
    return L < 0.05 ? { hx, hz } : { hx: ax / L, hz: az / L };
  }

  function taskMove(target) {
    let elapsed = 0;
    let best = Infinity;
    let stuckFor = 0;
    let blockedFor = 0;
    const sides = new Map();
    return (dt) => {
      const pos = resolveTarget(target);
      if (!pos) return { ok: false, reason: "target tidak ditemukan" };
      elapsed += dt;
      if (elapsed > 16) {
        char.moving = false;
        return { ok: false, reason: "waktu habis" };
      }
      const dx = pos.x - char.x;
      const dz = pos.z - char.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= pos.stop + 0.02) {
        char.moving = false;
        return { ok: true };
      }
      if (dist < best - 0.05) {
        best = dist;
        stuckFor = 0;
      } else stuckFor += dt;
      if (stuckFor > 2) {
        char.moving = false;
        return { ok: false, reason: "terhalang" };
      }
      const { hx, hz } = steerAround(dx / dist, dz / dist, dist, sides, pos);
      turnToward(Math.atan2(hx, hz), TURN * dt);
      const step = Math.min(SPEED * dt, dist - pos.stop);
      const next = avoidRocks(
        clampToArena({ x: char.x + hx * step, z: char.z + hz * step }),
      );
      const real = Math.hypot(next.x - char.x, next.z - char.z);
      char.x = next.x;
      char.z = next.z;
      if (real < step * 0.4) {
        // menabrak: berhenti berjalan, lalu selesai bila sudah cukup dekat, gagal bila tidak
        blockedFor += dt;
        char.moving = false;
        if (blockedFor > 0.6)
          return dist <= pos.stop + 0.9
            ? { ok: true }
            : { ok: false, reason: "terhalang" };
      } else {
        blockedFor = 0;
        char.moving = true;
      }
      return null;
    };
  }

  function taskLook(target) {
    let elapsed = 0;
    return (dt) => {
      const pos = resolveTarget(target);
      if (!pos) return { ok: false, reason: "target tidak ditemukan" };
      elapsed += dt;
      const remaining = turnToward(
        Math.atan2(pos.x - char.x, pos.z - char.z),
        TURN * dt,
      );
      if (remaining < 0.03 || elapsed > 3) return { ok: true };
      return null;
    };
  }

  function taskWait(seconds) {
    let t = 0;
    return (dt) => {
      t += dt;
      return t >= seconds ? { ok: true } : null;
    };
  }

  function taskPickUp(id) {
    const o = typeof id === "string" ? findObject(id) : null;
    if (!o || o.held)
      return () => ({ ok: false, reason: "target tidak ditemukan" });
    if (!TYPE_INFO[o.type].pick)
      return () => ({
        ok: false,
        reason: "terlalu besar dan berat untuk diangkat",
      });
    if (char.held) return () => ({ ok: false, reason: "tangan sudah penuh" });

    const move = taskMove(id);
    let approaching = true;
    return (dt) => {
      if (approaching) {
        const r = move(dt);
        if (!r) return null;
        if (!r.ok) return r;
        approaching = false;
      }
      const pos = resolveTarget(id);
      if (!pos) return { ok: false, reason: "target tidak ditemukan" };
      if (drag.o === o)
        return { ok: false, reason: "sedang dipegang Pencipta" };
      if (
        turnToward(Math.atan2(pos.x - char.x, pos.z - char.z), TURN * dt) > 0.1
      )
        return null;

      o.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      o.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      setSensor(o.body, true);
      o.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
      o.held = true;
      char.held = o;
      char.heldSince = performance.now();
      return { ok: true };
    };
  }

  function release(velocity) {
    const o = char.held;
    if (!o) return;
    setSensor(o.body, false);
    o.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    o.body.setLinvel(velocity, true);
    o.held = false;
    char.held = null;
  }

  function taskDrop() {
    return () => {
      if (!char.held)
        return { ok: false, reason: "tidak sedang memegang apa pun" };
      release({ x: 0, y: 0, z: 0 });
      return { ok: true };
    };
  }

  function taskThrow() {
    return () => {
      if (!char.held)
        return { ok: false, reason: "tidak sedang memegang apa pun" };
      release({
        x: Math.sin(char.yaw) * 4.5,
        y: 3.5,
        z: Math.cos(char.yaw) * 4.5,
      });
      return { ok: true };
    };
  }

  // Menendang atau mendorong benda: berdiri di belakang benda, menghadap arah dorongan, lalu memberi laju.
  function taskKick(id, dir, power) {
    const o = typeof id === "string" ? findObject(id) : null;
    if (!o || o.held)
      return () => ({ ok: false, reason: "target tidak ditemukan" });
    const info = TYPE_INFO[o.type];
    if (!info.push)
      return () => ({ ok: false, reason: "terlalu berat untuk didorong" });
    const t0 = o.body.translation();
    let ux = dir.x - t0.x;
    let uz = dir.z - t0.z;
    const len = Math.hypot(ux, uz) || 1;
    ux /= len;
    uz /= len;
    const stand = avoidRocks({ x: t0.x - ux * 0.95, z: t0.z - uz * 0.95 });

    // jalur lurus ke posisi tendang tidak boleh menembus benda: bila terhalang, mampir ke titik samping
    const sx = char.x;
    const sz = char.z;
    const vx = stand.x - sx;
    const vz = stand.z - sz;
    const k = clamp(
      ((t0.x - sx) * vx + (t0.z - sz) * vz) / (vx * vx + vz * vz || 1),
      0,
      1,
    );
    const blocked =
      Math.hypot(t0.x - (sx + vx * k), t0.z - (sz + vz * k)) < 0.8;
    const legsPts = [];
    if (blocked) {
      const side = (sx - t0.x) * -uz + (sz - t0.z) * ux >= 0 ? 1 : -1;
      legsPts.push({ x: t0.x - uz * side * 1.6, z: t0.z + ux * side * 1.6 });
    }
    legsPts.push(stand);
    const legs = legsPts.map((p) => taskMove({ ...p, stop: 0.05 }));
    let leg = 0;
    let elapsed = 0;

    return (dt) => {
      elapsed += dt;
      if (elapsed > 14) return { ok: false, reason: "waktu habis" };
      if (!objects.includes(o))
        return { ok: false, reason: "target tidak ditemukan" };
      if (leg < legs.length) {
        const r = legs[leg](dt);
        if (!r) return null;
        if (!r.ok) return r;
        leg++;
        return null;
      }
      const t = o.body.translation();
      if (Math.hypot(t.x - char.x, t.z - char.z) > 1.7)
        return { ok: false, reason: "bendanya sudah menjauh" };
      if (turnToward(Math.atan2(ux, uz), TURN * dt) > 0.12) return null;
      const p = power ?? info.power;
      o.body.setLinvel({ x: ux * p, y: p >= 2 ? 0.8 : 0.3, z: uz * p }, true);
      if (p >= 2) hop.v = 2.4;
      else pose.reachUntil = performance.now() + 500; // sodokan pelan: tangan terulur
      return { ok: true };
    };
  }

  // Puncak tumpukan kubus di atas suatu kubus, dan jumlah kubus yang bertumpuk di suatu titik.
  function puncak(o) {
    const p = o.body.translation();
    let top = o;
    let ty = p.y;
    for (const x of objects) {
      if (x.type !== "kubus" || x.held) continue;
      const t = x.body.translation();
      if (Math.hypot(t.x - p.x, t.z - p.z) < 0.25 && t.y > ty) {
        top = x;
        ty = t.y;
      }
    }
    return top;
  }
  const tinggiDi = (p) =>
    objects.filter((x) => {
      if (x.type !== "kubus" || x.held) return false;
      const t = x.body.translation();
      return Math.hypot(t.x - p.x, t.z - p.z) < 0.25;
    }).length;

  // Menyentuh sesuatu: mendekat, menghadap, berjongkok, lalu mengulurkan tangan.
  function taskTouch(target, dur = 1.5, low = false) {
    const move = taskMove(target);
    let phase = 0;
    let t = 0;
    return (dt) => {
      const pos = resolveTarget(target);
      if (!pos) {
        pose.crouch = 0;
        pose.reach = 0;
        return { ok: false, reason: "target tidak ditemukan" };
      }
      if (phase === 0) {
        const r = move(dt);
        if (!r) return null;
        if (!r.ok) return r;
        phase = 1;
      }
      if (phase === 1) {
        if (
          turnToward(Math.atan2(pos.x - char.x, pos.z - char.z), TURN * dt) >
          0.1
        )
          return null;
        phase = 2;
      }
      t += dt;
      pose.reach = 1;
      pose.crouch = low ? 1 : 0.5;
      if (t < dur) return null;
      pose.reach = 0;
      pose.crouch = 0;
      return { ok: true };
    };
  }

  // Menaruh kubus yang dipegang di puncak tumpukan (menyusun).
  function taskPlace(id) {
    const base = typeof id === "string" ? findObject(id) : null;
    const held = char.held;
    if (!base || !held || base === held)
      return () => ({ ok: false, reason: "tidak ada yang bisa disusun" });
    const move = taskMove(pointNear(puncak(base), 0.95));
    let moved = false;
    return (dt) => {
      if (
        !objects.includes(base) ||
        !objects.includes(held) ||
        char.held !== held
      )
        return { ok: false, reason: "target tidak ditemukan" };
      if (!moved) {
        const r = move(dt);
        if (!r) return null;
        if (!r.ok) return r;
        moved = true;
      }
      const top = puncak(base);
      const bt = top.body.translation();
      if (
        turnToward(Math.atan2(bt.x - char.x, bt.z - char.z), TURN * dt) > 0.12
      )
        return null;
      const q = top.body.rotation();
      if (Math.abs(q.x) > 0.08 || Math.abs(q.z) > 0.08)
        return { ok: false, reason: "dasarnya miring" };
      held.body.setTranslation(
        { x: bt.x, y: bt.y + CUBE + 0.02, z: bt.z },
        true,
      );
      held.body.setRotation(q, true);
      release({ x: 0, y: 0, z: 0 });
      return { ok: true };
    };
  }

  function createTask(a) {
    switch (a.action) {
      case "move_to":
        return taskMove(a.target);
      case "look_at":
        return taskLook(a.target);
      case "pick_up":
        return taskPickUp(a.target);
      case "drop":
        return taskDrop();
      case "throw":
        return taskThrow();
      case "kick":
        return taskKick(a.target, a.dir, a.power);
      case "touch":
        return taskTouch(a.target, a.dur ?? 1.5, a.low ?? false);
      case "place":
        return taskPlace(a.target);
      case "wait":
        return taskWait(a.seconds ?? 1);
      case "say":
        speak(String(a.text ?? ""));
        return () => ({ ok: true });
      default:
        return () => ({ ok: false, reason: `aksi tidak dikenal: ${a.action}` });
    }
  }

  const queue = [];
  let current = null;

  function jalankan(action) {
    return new Promise((resolve) => queue.push({ action, resolve }));
  }

  function cancelActions(reason = "dibatalkan") {
    if (current) current.resolve({ ok: false, reason });
    current = null;
    for (const q of queue) q.resolve({ ok: false, reason });
    queue.length = 0;
    char.moving = false;
    pose.crouch = 0;
    pose.reach = 0;
  }

  function tickActions(dt) {
    if (!current && queue.length) {
      const next = queue.shift();
      current = { ...next, task: createTask(next.action) };
    }
    if (!current) return;
    const result = current.task(dt);
    if (result) {
      const done = current;
      current = null;
      char.moving = false;
      done.resolve(result);
    }
  }

  // ===============================================================
  // BAGIAN C. UCAPAN, TRANSKRIP, DAN DEBUG
  // ===============================================================
  const bubbleEl = $("bubble");
  const chatEl = $("chat");
  const pikiranEl = $("pikiran");
  // live = teks sedang mengalir dari LLM (ditampilkan seketika, tanpa efek mesin ketik)
  let speech = { text: "", t: 0, dur: 0, live: false };
  const said = [];

  function addChat(who, text) {
    const line = document.createElement("div");
    line.textContent = `${who}: ${text}`;
    chatEl.appendChild(line);
    while (chatEl.children.length > 8) chatEl.removeChild(chatEl.firstChild);
  }

  function logSaid(t) {
    addChat("Karakter", t);
    said.push(t);
    if (said.length > 4) said.shift();
  }

  function speak(text) {
    const t = text.trim();
    if (!t) return;
    speech = { text: t, t: 0, dur: 2.5 + t.length * 0.07, live: false };
    logSaid(t);
  }
  function liveSay(text) {
    speech = { text, t: 0, dur: 999, live: true };
  }
  function endSay(text) {
    const t = (text ?? "").trim();
    if (!t) {
      speech = { text: "", t: 0, dur: 0, live: false };
      return;
    }
    const typed = t.length / 30;
    speech = {
      text: t,
      t: typed,
      dur: typed + 2 + t.length * 0.05,
      live: false,
    };
    logSaid(t);
  }

  const debug = (text) => {
    pikiranEl.textContent = text;
  };

  // ===============================================================
  // BAGIAN D. PENGETAHUAN KARAKTER
  //   tahu[jenis]    = { nama, fakta[] }  nama benda, diajarkan Pencipta
  //   bisa[jenis]    = ["angkat","lempar","dorong","tumpuk","berat"]  dari ajaran Pencipta atau percobaan sendiri
  //   obs[jenis]     = pengamatan fisik karakter sendiri (maksimal 3)
  //   ditanya[kunci] = waktu sebuah pertanyaan terakhir diajukan (agar tidak diulang)
  //   jawaban[kunci] = jawaban Pencipta atas pertanyaan karakter
  // ===============================================================
  const STORE_KEY = "karakter-ai-pikiran-v2";
  const TERMS = {
    bola: /\bbola\b/i,
    kubus: /\b(kubus|balok|blok|dadu)\b/i,
    kotakpos: /\b(kotak pos|kotak surat|bak surat|mailbox)\b/i,
    bunga: /\b(bunga|kembang)\b/i,
  };
  const LOOKS = {
    bola: "benda bulat putih",
    kubus: "benda kotak kecil berwarna krem",
    kotakpos: "tiang tinggi dengan kotak di atasnya",
    bunga: "sesuatu kecil bertangkai yang tumbuh dari tanah",
  };
  const DESK = {
    tunas: "masih berupa tunas hijau yang kecil",
    kuncup: "tangkainya lebih tinggi dengan kuncup tertutup di ujungnya",
    mekar: "tangkainya tinggi dengan kelopak berwarna yang terbuka",
  };
  const SKILL_TERMS = {
    angkat: /(angkat|ambil|pegang|gendong|bawa(?!h))/i,
    lempar: /(lempar|lontar|buang)/i,
    dorong: /(dorong|tendang|sepak(?!at)|giring|gelinding)/i,
    tumpuk: /(susun|tumpuk|tumpang|menara)/i,
  };
  const SKILL_LABEL = {
    angkat: "diangkat",
    lempar: "dilempar",
    dorong: "ditendang atau didorong",
    tumpuk: "ditumpuk atau disusun",
  };
  const CAN = {
    bola: ["angkat", "lempar", "dorong"],
    kubus: ["angkat", "lempar", "dorong", "tumpuk"],
    kotakpos: [],
    bunga: [],
  };
  // yang dicoba karakter sendiri (kotak pos dicoba diangkat agar tahu bahwa ia terlalu berat)
  const TRIES = {
    bola: ["angkat", "lempar", "dorong"],
    kubus: ["angkat", "lempar", "dorong"],
    kotakpos: ["angkat"],
    bunga: [],
  };

  const freshMind = () => ({
    tahu: {},
    catatan: {},
    minat: {},
    bisa: {},
    obs: {},
    ditanya: {},
    jawaban: {},
    relasi: 0, // kedekatan dengan lawan bicara: -1 .. 1
    akrab: 0, // jumlah obrolan
    kebiasaan: {}, // seberapa sering tiap aktivitas dilakukan
    kenangan: [], // peristiwa berkesan { t, v, at }
  });
  function loadMind() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) return { ...freshMind(), ...JSON.parse(raw) };
    } catch {
      /* penyimpanan tidak tersedia */
    }
    return freshMind();
  }
  function saveMind() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(mind));
    } catch {
      /* abaikan */
    }
  }
  let mind = loadMind();
  const asked = {}; // jenis -> waktu bertanya nama (sesi ini)
  const askedUse = {}; // jenis -> waktu bertanya cara memainkan (sesi ini)
  const skillAt = {}; // jenis+skill -> waktu baru dipelajari (sesi ini)
  const recent = (k) =>
    !!mind.ditanya[k] && Date.now() - mind.ditanya[k] < 600000;

  const hasSkill = (t, s) => (mind.bisa[t] ?? []).includes(s);
  const hasAnySkill = (t) => (mind.bisa[t] ?? []).length > 0;
  function learnSkill(t, s) {
    mind.bisa[t] = mind.bisa[t] ?? [];
    if (mind.bisa[t].includes(s)) return false;
    mind.bisa[t].push(s);
    skillAt[t + s] = performance.now();
    saveMind();
    return true;
  }
  const unexplored = (t) =>
    (TRIES[t].includes("angkat") &&
      !hasSkill(t, "angkat") &&
      !hasSkill(t, "berat")) ||
    (TRIES[t].includes("dorong") && !hasSkill(t, "dorong")) ||
    (TRIES[t].includes("lempar") &&
      hasSkill(t, "angkat") &&
      !hasSkill(t, "lempar"));
  function addObs(t, s) {
    mind.obs[t] = [...(mind.obs[t] ?? []).filter((x) => x !== s), s].slice(-3);
    saveMind();
  }

  const isKnown = (o) => !!mind.tahu[o.type]?.nama;
  // Benda yang belum diajarkan hanya dideskripsikan bentuknya: kata seperti "kotak pos"
  // di prompt membuat LLM langsung tahu fungsinya.
  const labelOf = (o) =>
    isKnown(o) ? mind.tahu[o.type].nama : `benda asing (${LOOKS[o.type]})`;
  const nameOfType = (t) => mind.tahu[t]?.nama ?? LOOKS[t];
  const like = (o, d) => {
    mind.minat[o.type] = clamp((mind.minat[o.type] ?? 0) + d, -1, 1);
    saveMind();
  };

  function learnFromCreator(text) {
    const hasil = { names: [], skills: [] };
    const now = performance.now();
    const types = [];
    for (const [type, re] of Object.entries(TERMS)) {
      const m = text.match(re);
      if (!m || !objects.some((o) => o.type === type)) continue;
      types.push(type);
      const first = !mind.tahu[type];
      const entry = mind.tahu[type] ?? { nama: m[0].toLowerCase(), fakta: [] };
      entry.fakta = [...entry.fakta, text.slice(0, 140)].slice(-2);
      mind.tahu[type] = entry;
      delete mind.catatan[type];
      hasil.names.push({ type, nama: entry.nama, first });
    }

    // jenis yang dimaksud: yang disebut, atau yang baru ditanyakan, atau yang terakhir diperhatikan
    let target = types;
    if (!target.length) {
      const rec = {};
      for (const src of [asked, askedUse])
        for (const [t, v] of Object.entries(src))
          rec[t] = Math.max(rec[t] ?? 0, v);
      const t = Object.entries(rec)
        .filter(
          ([ty, v]) => now - v < 120000 && objects.some((o) => o.type === ty),
        )
        .sort((a, b) => b[1] - a[1])[0]?.[0];
      if (t) target = [t];
      else if (
        brain.focusType &&
        objects.some((o) => o.type === brain.focusType)
      )
        target = [brain.focusType];
    }
    for (const [skill, re] of Object.entries(SKILL_TERMS)) {
      if (!re.test(text)) continue;
      for (const type of target) {
        if (!CAN[type].includes(skill)) continue;
        hasil.skills.push({ type, skill, baru: learnSkill(type, skill) });
      }
    }

    if (!hasil.names.length && !hasil.skills.length) {
      const t = Object.entries(asked)
        .filter(
          ([ty, v]) =>
            now - v < 120000 &&
            !mind.tahu[ty] &&
            objects.some((o) => o.type === ty),
        )
        .sort((a, b) => b[1] - a[1])[0]?.[0];
      if (t) mind.catatan[t] = text.slice(0, 140);
    }
    saveMind();
    return hasil;
  }

  // ===============================================================
  // BAGIAN E. UCAPAN: kode menentukan MAKSUD dan FAKTA, LLM hanya menulis kalimatnya.
  // Karakter tidak berkomentar spontan; ia hanya bertanya (berdasarkan pengamatannya)
  // atau menjawab Pencipta.
  // ===============================================================
  const SYSTEM = `Kamu sosok yang baru "terbangun" di dunia 3D kecil berisi batu, rumput, dan benda-benda yang ditaruh seseorang di sini. Kamu bukan anak kecil: cara berpikirmu sudah lumayan dewasa, tapi hampir semua hal di dunia ini masih baru buatmu, jadi kamu belajar sambil ngobrol dan mencoba-coba sendiri. Satu-satunya lawan bicaramu adalah orang yang menaruh benda-benda itu, dan kamu belum punya nama untuknya.
Tugasmu menyampaikan ucapan pendek dari dirimu sendiri sesuai maksud yang diberikan.
Aturan:
- Pakai bahasa Indonesia lisan sehari-hari yang santai dan hidup, bukan bahasa buku. Pakai "aku" dan "kamu". Boleh "nggak", "udah", "kok", "sih", "deh", "dong", "banget", "gimana", "kenapa" secukupnya. Hindari kata kaku seperti "apakah", "mengapa", "sebaiknya", "dapat", "telah", "merupakan".
- Jangan menyebut atau menyapa lawan bicara dengan nama atau gelar apa pun, dan jangan membuka kalimat dengan sapaan. Kalau bertanya, langsung tanyakan saja.
- Tanpa seruan pembuka seperti "eh", "wah", "hmm", "yey", "aduh".
- Pertanyaan: satu kalimat, maksimal 14 kata, akhiri dengan tanda tanya. Menjawab: maksimal dua kalimat pendek, total maksimal 22 kata.
- Bertanyalah seperti orang yang belum paham: nama sesuatu, cara melakukannya, atau boleh tidaknya. Jangan mencari sebab-akibat, tujuan, perbandingan, atau definisi, dan jangan pakai istilah ilmiah atau teknis.
- Sesuaikan nada dengan perasaan, suasana hati, dan sikap yang diberikan: kalau lagi senang boleh agak jahil, kalau lagi kesal atau sedih bicara singkat dan dingin.
- Contoh nada (jangan disalin): "Ini namanya apa sih?" / "Aku salah cara ngangkatnya ya?" / "Boleh nggak aku bawa ini?"
- Jangan meminta benda. Jangan menilai keindahan, tekstur, atau suhu apa pun.
- Hanya bicara tentang fakta dan kejadian yang disebutkan; jangan mengarang.
- Benda "asing" belum kamu kenal: gambarkan bentuknya, jangan menebak nama atau fungsinya.
- Jangan mengulang kalimat sebelumnya. Tulis ucapannya saja, tanpa tanda kutip.`;

  const BANNED =
    /\b(pencipta|pak|bu|bapak|ibu|om|tante|kak|kakak|mas|mbak|tuan|nyonya|sayang|mama|papa|ayah|bunda)\b/i;
  const NILAI = /\b(dingin|halus|indah|cantik|bagus|lembut|hangat|kasar)\b/i;
  const PINTA = /\b(berikan|beri|kasih|bawakan)\s+(aku|saya)\b/i;
  // Istilah teknis atau analitis yang tidak cocok dengan sosok yang baru belajar dari nol.
  const TEKNIS =
    /\b(gaya|massa|gravitasi|energi|tekanan|momentum|inersia|fisika|hukum|prinsip|mekanisme|konsep|faktor|penyebab|perbedaan|membedakan|struktur|komposisi|material|logis|alasan|tujuan|fungsi)\b|apa yang membuat/i;
  const bersihkan = (t) =>
    t
      .split("\n")[0]
      .replace(/^[\s"'“”‘’*_-]+|[\s"'“”‘’*_]+$/g, "")
      .replace(/^(eh|wah|hmm+|oh|yey|hah|aduh|lho)[,!?.\s]+/i, "")
      .replace(/\s+/g, " ")
      .slice(0, 140);

  // Kata baku diganti bentuk lisan secara pasti, apa pun keluaran model.
  const KASUAL = [
    [/\bapakah\b\s*/gi, ""],
    [/\bmengapa\b/gi, "kenapa"],
    [/\bbagaimana\b/gi, "gimana"],
    [/\btidak\b/gi, "nggak"],
    [/\bsudah\b/gi, "udah"],
    [/\btelah\b/gi, "udah"],
    [/\bsaja\b/gi, "aja"],
    [/\bsangat\b/gi, "banget"],
    [/\bsedang\b/gi, "lagi"],
    [/\bingin\b/gi, "pengen"],
    [/\bhanya\b/gi, "cuma"],
    [/\bnamun\b/gi, "tapi"],
    [/\bseperti\b/gi, "kayak"],
    [/\bdapat\b/gi, "bisa"],
    [/\bmerupakan\b/gi, "itu"],
    [/\bsebuah\b/gi, "satu"],
    [/\bsebaiknya\b/gi, "mending"],
  ];
  const kasual = (t) => {
    let s = t;
    for (const [re, to] of KASUAL) s = s.replace(re, to);
    s = s.replace(/\s{2,}/g, " ").trim();
    return s.charAt(0).toUpperCase() + s.slice(1);
  };

  // Emosi wajah mengikuti isi kalimat bila emosi awalnya netral.
  const NETRAL = new Set(["tenang", "penasaran", "ceria"]);
  function emosiDariTeks(t, dasar) {
    const s = t.toLowerCase();
    if (/(haha|hehe|wkwk|lucu)/.test(s)) return "tertawa";
    if (
      /(maaf|belum nangkep|belum paham|nggak tahu|nggak ngerti|bingung)/.test(s)
    )
      return "bingung";
    if (/(hilang|lenyap|ke mana|kemana)/.test(s)) return "bingung";
    if (/(takut|bahaya|serem)/.test(s)) return "takut";
    if (/(sedih|kecewa|yah)/.test(s)) return "kecewa";
    if (/(makasih|terima kasih|syukur|lega)/.test(s)) return "lega";
    if (/(asyik|seru|senang|suka|keren|mantap)/.test(s))
      return t.includes("!") ? "antusias" : "senang";
    if (/\?\s*$/.test(t))
      return /(salah|boleh|bener|benar|harus)/.test(s) ? "ragu" : "penasaran";
    if (t.includes("!")) return "antusias";
    return dasar;
  }

  // Penilaian kasar atas ucapan lawan bicara: pujian atau hinaan memengaruhi rasa dan kedekatan.
  function nilaiUcapan(t) {
    if (/\b(bodoh|bego|jelek|payah|berisik|nakal|menyebalkan|diam)\b/i.test(t))
      return -0.8;
    if (/\b(salah|bukan|jangan|nggak boleh|tidak boleh)\b/i.test(t))
      return -0.3;
    if (
      /\b(pintar|pinter|hebat|keren|mantap|bagus|makasih|terima kasih|lucu|suka|sayang)\b/i.test(
        t,
      )
    )
      return 0.7;
    if (/\b(betul|benar|pas|oke|iya|nah)\b/i.test(t)) return 0.25;
    return 0;
  }

  // Dorongan: rasa ingin tahu (benda asing, pertanyaan tertunda) dan bosan (mengulang yang sama).
  const drive = { ingin: 0.5, bosan: 0 };
  function ubahRelasi(d) {
    mind.relasi = clamp((mind.relasi ?? 0) + d, -1, 1);
    saveMind();
  }
  function catatKenangan(t, v) {
    mind.kenangan = [...(mind.kenangan ?? []), { t, v, at: Date.now() }].slice(
      -5,
    );
    saveMind();
  }
  function kecewa(t, d) {
    ubahRelasi(d);
    catatKenangan(t, d * 4);
    emote("kecewa", 5);
  }
  const sikap = () =>
    mind.relasi > 0.45
      ? "Kamu sudah akrab dan nyaman dengan lawan bicaramu, jadi bicaramu santai dan sesekali jahil."
      : mind.relasi > 0.1
        ? "Kamu mulai nyaman dengan lawan bicaramu."
        : mind.relasi < -0.3
          ? "Kamu lagi kesal dan waspada pada lawan bicaramu, jadi bicaramu singkat dan dingin."
          : "Kamu masih agak canggung dan hati-hati pada lawan bicaramu.";

  // Nama "Pencipta" tidak pernah sampai ke model.
  const tanpaNama = (s) =>
    s
      .replace(/ kepada Pencipta/g, "")
      .replace(/\bPencipta\b/g, "lawan bicaramu");

  function promptUcapan(maksud, emosi, extra = []) {
    const lines = [...extra];
    if (char.held) lines.push(`Kamu sedang memegang ${labelOf(char.held)}.`);
    lines.push(`Perasaanmu: ${emosi}.`);
    if (mood.v > 0.3) lines.push("Suasana hatimu lagi bagus.");
    else if (mood.v < -0.3) lines.push("Suasana hatimu lagi kurang enak.");
    lines.push(sikap());
    const kn = mind.kenangan.at(-1);
    if (kn && Date.now() - kn.at < 1200000 && Math.abs(kn.v) >= 0.3)
      lines.push(`Kamu masih ingat: ${kn.t}.`);
    lines.push(`Maksud ucapanmu: ${maksud}.`);
    if (said.length)
      lines.push(
        `Jangan mirip dengan ucapanmu sebelumnya: ${said
          .slice(-2)
          .map((s) => `"${s}"`)
          .join(" | ")}`,
      );
    return tanpaNama(lines.join("\n"));
  }

  // ===============================================================
  // BAGIAN F. OTAK: LLM lokal lewat Ollama (teks biasa, streaming)
  // ===============================================================
  const OLLAMA_URL = "/ollama/api/chat";
  const cfg = {
    model: "gemma3:4b",
    temperature: 0.85,
    maxTokens: 36,
    ctx: 1024,
    TIMEOUT: 25000,
    IDLE_PLAY_AFTER: 3000, // ms tanpa interaksi Pencipta sebelum bergerak sendiri
    COMMENT_GAP: 9000,
    CHAT_WINDOW: 15000, // lama mode percakapan setelah Pencipta mengetik
    ASK_GAP: 30000, // jeda minimum antar pertanyaan spontan
  };
  const brain = {
    job: null, // { kind: 'komentar' | 'reaksi' | 'event', valid, abort, cancelled }
    lastInteract: performance.now(),
    lastCommentAt: 0,
    lastAskAt: 0,
    focusType: null,
    chatUntil: 0,
    chatSeq: 0,
    dialog: [], // { w: "Pencipta" | "Kamu", t }
    topik: [], // pertanyaan yang tertunda (menunggu giliran)
    hilang: [], // benda yang dihilangkan Pencipta
    menunggu: null, // pertanyaan yang sedang menunggu jawaban { kunci, at, depth }
  };
  const PRIO = { komentar: 1, reaksi: 2, event: 3 };
  const touchInteract = () => {
    brain.lastInteract = performance.now();
  };

  function startJob(kind, valid = null) {
    const job = { kind, valid, abort: new AbortController(), cancelled: false };
    brain.job = job;
    return job;
  }
  function abortJob() {
    const j = brain.job;
    if (!j) return;
    j.cancelled = true;
    j.abort.abort();
    brain.job = null;
    if (speech.live) speech = { text: "", t: 0, dur: 0, live: false };
  }

  // Benda yang dibicarakan masih dekat (atau sedang dipegang)?
  function dekat(f, r = 4) {
    if (!f) return true;
    if (f.body) {
      if (f.gone) return false;
      if (char.held === f) return true;
      const t = f.body.translation();
      return Math.hypot(t.x - char.x, t.z - char.z) < r;
    }
    return Math.hypot(f.x - char.x, f.z - char.z) < r;
  }

  async function askLLM(userMsg, job) {
    const timer = setTimeout(() => job.abort.abort(), cfg.TIMEOUT);
    let text = "";
    try {
      const res = await fetch(OLLAMA_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: job.abort.signal,
        body: JSON.stringify({
          model: cfg.model,
          stream: true,
          keep_alive: "30m",
          options: {
            temperature: cfg.temperature,
            top_p: 0.9,
            top_k: 40,
            repeat_penalty: 1.15,
            num_predict: job.kind === "event" ? 60 : cfg.maxTokens,
            num_ctx: cfg.ctx,
            stop: ["\n"],
          },
          messages: [
            { role: "system", content: SYSTEM },
            { role: "user", content: userMsg },
          ],
        }),
      });
      if (!res.ok) throw new Error(`Ollama membalas HTTP ${res.status}`);
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let line = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        line += dec.decode(value, { stream: true });
        let nl;
        while ((nl = line.indexOf("\n")) >= 0) {
          const s = line.slice(0, nl).trim();
          line = line.slice(nl + 1);
          if (!s) continue;
          let msg;
          try {
            msg = JSON.parse(s);
          } catch {
            continue;
          }
          if (msg.error) throw new Error(msg.error);
          const piece = msg.message?.content ?? "";
          if (piece && !job.t1) {
            job.t1 = performance.now();
            if (!job.cancelled) emote(job.emosi ?? "tenang", 6); // wajah ikut begitu mulai bicara
          }
          text += piece;
          if (job.cancelled) continue;
          if (job.valid && !job.valid()) {
            job.abort.abort();
            return { text: "", bad: false, stale: true };
          }
          const clean = kasual(bersihkan(text));
          if (
            BANNED.test(clean) ||
            (job.kind !== "event" &&
              (NILAI.test(clean) || PINTA.test(clean) || TEKNIS.test(clean)))
          ) {
            job.abort.abort();
            return { text: "", bad: true };
          }
          if (clean) liveSay(clean);
        }
      }
      return { text, bad: false };
    } finally {
      clearTimeout(timer);
    }
  }

  async function ucapkan(
    maksud,
    emosi = "tenang",
    { kind = "komentar", extra = [], valid = null, tanya = false } = {},
  ) {
    const now = performance.now();
    if (
      kind === "komentar" &&
      (now - brain.lastCommentAt < cfg.COMMENT_GAP || now < brain.chatUntil)
    )
      return;
    if (valid && !valid()) return;
    if (brain.job) {
      const lama = PRIO[brain.job.kind];
      const baru = PRIO[kind];
      if (baru < lama || (baru === lama && kind !== "event")) return;
      abortJob();
    }
    brain.lastCommentAt = now;
    let job = startJob(kind, valid);
    job.emosi = emosi;
    if (kind === "event") emote("berpikir", 6); // wajah berpikir selagi jawaban disusun
    const f = (v) => ((v - now) / 1000).toFixed(1);
    try {
      let out = await askLLM(promptUcapan(maksud, emosi, extra), job);
      // melanggar aturan (sapaan, istilah teknis, penilaian): ulangi sekali dengan pengingat
      if (out.bad && !job.cancelled) {
        if (speech.live) speech = { text: "", t: 0, dur: 0, live: false };
        job = startJob(kind, valid);
        job.emosi = emosi;
        out = await askLLM(
          promptUcapan(maksud, emosi, [
            ...extra,
            "Ucapan sebelumnya melanggar aturan (sapaan, istilah teknis, atau penilaian). Ucapkan lagi dengan kata sehari-hari, tanpa menyapa siapa pun.",
          ]),
          job,
        );
      }
      if (job.cancelled) return;
      if (out.stale || (valid && !valid())) {
        if (speech.live) speech = { text: "", t: 0, dur: 0, live: false };
        debug(
          `(ucapan dibuang: sudah tidak relevan) [${f(performance.now())} dtk]`,
        );
        return;
      }
      let teks = kasual(bersihkan(out.text));
      const ulang = said.some((s) => s.toLowerCase() === teks.toLowerCase());
      if (out.bad || !teks || ulang) {
        if (kind !== "event") {
          if (speech.live) speech = { text: "", t: 0, dur: 0, live: false };
          debug("(ucapan ditolak: tidak sesuai aturan)");
          return;
        }
        teks = "Maksudnya gimana tadi? Aku belum nangkep.";
      }
      endSay(teks);
      if (kind === "event") speech.dur += 3; // balasan ditampilkan lebih lama
      if (kind === "event" || tanya) {
        brain.dialog.push({ w: "Kamu", t: teks });
        while (brain.dialog.length > 8) brain.dialog.shift();
      }
      // wajah bertahan sepanjang ucapan; emosi netral disesuaikan dengan isi kalimat
      emote(
        NETRAL.has(emosi) ? emosiDariTeks(teks, emosi) : emosi,
        speech.dur + 2.5,
      );
      debug(
        `${emosi} | "${teks}"  [token pertama ${job.t1 ? f(job.t1) : "-"} dtk, selesai ${f(performance.now())} dtk]`,
      );
    } catch (e) {
      if (job.cancelled) return;
      speech = { text: "", t: 0, dur: 0, live: false };
      debug(
        `otak gagal: ${e.name === "AbortError" ? "waktu habis" : e.message}. Pastikan Ollama berjalan.`,
      );
    } finally {
      if (brain.job === job) brain.job = null;
    }
  }

  // Memuat model dan mengisi cache awalan prompt, agar ucapan pertama tidak menunggu pemuatan.
  function warmup() {
    const t0 = performance.now();
    debug("memanaskan model...");
    fetch(OLLAMA_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: cfg.model,
        stream: false,
        keep_alive: "30m",
        options: { num_predict: 1, num_ctx: cfg.ctx },
        messages: [
          { role: "system", content: SYSTEM },
          { role: "user", content: "Maksud ucapanmu: menyapa." },
        ],
      }),
    })
      .then(() =>
        debug(
          `model siap [${((performance.now() - t0) / 1000).toFixed(1)} dtk]`,
        ),
      )
      .catch(() =>
        debug("Ollama tidak dapat dihubungi. Pastikan Ollama berjalan."),
      );
  }
  warmup();

  // ---------------------------------------------------------------
  // Pertanyaan: karakter menghadap Pencipta, lalu bertanya berdasarkan pengamatannya.
  // ---------------------------------------------------------------
  function tambahTopik(topik) {
    if (recent(topik.kunci) || brain.topik.some((t) => t.kunci === topik.kunci))
      return;
    brain.topik.push(topik);
    if (brain.topik.length > 5) brain.topik.shift();
  }

  async function tanya(c, topik, emosi = "penasaran") {
    if (!c.alive() || recent(topik.kunci)) return false;
    await c.go({ action: "look_at", target: toCreator() });
    if (!c.alive()) return false;
    mind.ditanya[topik.kunci] = Date.now();
    saveMind();
    brain.topik = brain.topik.filter((t) => t.kunci !== topik.kunci);
    brain.lastAskAt = performance.now();
    brain.menunggu = { kunci: topik.kunci, at: performance.now(), depth: 0 };
    emote(emosi, 8);
    await c.say(topik.maksud, emosi, {
      kind: "reaksi",
      tanya: true,
      fokus: topik.fokus,
      extra: topik.fakta.length
        ? ["Yang baru kamu amati:", ...topik.fakta.map((f) => `- ${f}`)]
        : [],
    });
    return true;
  }

  // Bertanya sekarang bila jeda sudah cukup; bila belum, simpan untuk nanti.
  async function temuan(c, topik) {
    if (performance.now() - brain.lastAskAt < cfg.ASK_GAP) {
      tambahTopik(topik);
      return false;
    }
    return tanya(c, topik);
  }

  // ---------------------------------------------------------------
  // Permainan dan penjelajahan: kode memilih dan menjalankan.
  // ---------------------------------------------------------------
  const play = {
    running: false,
    token: 0,
    lastId: null,
    nextAt: performance.now() + 3000,
  };
  const ok = (r) => !!r?.ok;
  const randomPoint = (rMin = 0.5, rMax = ARENA_R - 1.6) => {
    let p;
    for (let i = 0; i < 14; i++) {
      const a = rand(0, Math.PI * 2);
      const d = Math.sqrt(rand(rMin * rMin, rMax * rMax));
      p = { x: Math.cos(a) * d, z: Math.sin(a) * d };
      if (
        rocks.every((k) => Math.hypot(k.x - p.x, k.z - p.z) > k.r * 0.95 + 1.0)
      )
        break;
    }
    return p;
  };
  const farPoint = () => randomPoint(ARENA_R - 3, ARENA_R - 1.5);
  const posOf = (o) => {
    if (o.gone) return o.last;
    const t = o.body.translation();
    return { x: t.x, z: t.z };
  };
  const jarak = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const toCreator = () => ({ x: camera.position.x, z: camera.position.z });
  function creatorSpot(d = ARENA_R - 2.6) {
    const L = Math.hypot(camera.position.x, camera.position.z) || 1;
    return {
      x: (camera.position.x / L) * d,
      z: (camera.position.z / L) * d,
    };
  }
  function pointNear(o, d) {
    const t = posOf(o);
    const dx = char.x - t.x;
    const dz = char.z - t.z;
    const L = Math.hypot(dx, dz) || 1;
    return { x: t.x + (dx / L) * d, z: t.z + (dz / L) * d, stop: 0.05 };
  }
  function pointAway(o, d = 3) {
    const t = posOf(o);
    const dx = t.x - char.x;
    const dz = t.z - char.z;
    const L = Math.hypot(dx, dz) || 1;
    return { x: t.x + (dx / L) * d, z: t.z + (dz / L) * d };
  }

  // mengangkat sambil mencatat bahwa benda itu memang bisa diangkat
  async function angkat(c, o) {
    const r = await c.go({ action: "pick_up", target: o.id });
    if (ok(r)) learnSkill(o.type, "angkat");
    return r;
  }

  // ---- Penjelajahan tanpa ucapan: berjalan, melihat sekitar, menyentuh ----
  async function playJelajah(c) {
    for (let i = 0; i < 2; i++) {
      if (!ok(await c.go({ action: "move_to", target: randomPoint() }))) return;
      for (let j = 0; j < 2 && c.alive(); j++) {
        await c.go({ action: "look_at", target: farPoint() });
        await c.wait(rand(0.5, 1.1));
      }
    }
  }

  async function playSentuhBatu(c) {
    const k = pick(rocks);
    emote("penasaran", 2);
    if (
      !ok(
        await c.go({
          action: "touch",
          target: { x: k.x, z: k.z, stop: k.r * 0.95 + 0.6 },
          dur: 1.8,
        }),
      )
    )
      return;
    if (Math.random() < 0.25)
      await temuan(c, {
        kunci: "dunia:batu",
        maksud:
          "bertanya kepada Pencipta apa nama benda besar yang baru kamu sentuh itu",
        fakta: ["Kamu baru saja menyentuh sebuah batu besar di dunia ini."],
        fokus: { x: k.x, z: k.z },
      });
  }

  async function playSentuhRumput(c) {
    if (!grassSpots.length) return;
    const g = pick(grassSpots);
    emote("penasaran", 2);
    if (
      !ok(
        await c.go({
          action: "touch",
          target: { x: g.x, z: g.z, stop: 0.75 },
          dur: 1.8,
          low: true,
        }),
      )
    )
      return;
    if (Math.random() < 0.2)
      await temuan(c, {
        kunci: "dunia:rumput",
        maksud:
          "bertanya kepada Pencipta apa nama benda tipis berwarna gelap yang tumbuh di tanah itu",
        fakta: [
          "Kamu baru saja menyentuh rumpun tipis berwarna gelap di tanah.",
        ],
        fokus: { x: g.x, z: g.z },
      });
  }

  async function playSentuhBunga(c, o) {
    emote("penasaran", 2);
    await c.go({ action: "touch", target: o.id, dur: 1.8, low: true });
  }

  async function playLihat(c, o) {
    emote("penasaran", 2);
    if (!ok(await c.go({ action: "move_to", target: pointNear(o, 2.2) })))
      return;
    await c.go({ action: "look_at", target: o.id });
    await c.wait(1);
  }

  // ---- Menyelidiki benda baru: menyentuh, menyodok pelan, bertanya sambil berinteraksi ----
  async function playSelidik(c, o) {
    const t = o.type;
    brain.focusType = t;
    emote("penasaran", 3);
    if (!ok(await c.go({ action: "move_to", target: pointNear(o, 2.4) })))
      return;
    await c.go({ action: "look_at", target: o.id });
    await c.wait(0.5);
    if (
      !ok(
        await c.go({
          action: "touch",
          target: o.id,
          dur: 1.3,
          low: !TYPE_INFO[t].pick,
        }),
      )
    )
      return;

    const fakta = [`Kamu mendekati dan menyentuh ${labelOf(o)}.`];
    if (t === "bunga") fakta.push(`Keadaannya: ${DESK[o.tahap]}.`);
    if (TYPE_INFO[t].push) {
      const p0 = posOf(o);
      const r = await c.go({
        action: "kick",
        target: o.id,
        dir: pointAway(o),
        power: 1.3,
      });
      if (ok(r)) {
        await c.wait(0.9);
        const g = jarak(p0, posOf(o));
        const s =
          g > 0.5
            ? "bergulir menjauh"
            : g > 0.12
              ? "bergeser sedikit"
              : "tidak bergerak sama sekali";
        fakta.push(`Saat kamu menyodoknya pelan, benda itu ${s}.`);
        addObs(t, `${s} saat disodok pelan`);
      }
    } else if (t === "kotakpos") {
      fakta.push(
        "Benda itu tidak bergerak sedikit pun saat kamu menyentuhnya.",
      );
      addObs(t, "diam dan kokoh saat disentuh");
    }

    let bertanya = false;
    if (!isKnown(o)) {
      asked[t] = performance.now();
      bertanya = await tanya(c, {
        kunci: `nama:${t}`,
        maksud: "bertanya kepada Pencipta apa nama benda itu",
        fakta,
        fokus: o,
      });
    } else if (CAN[t].length && !hasAnySkill(t)) {
      askedUse[t] = performance.now();
      bertanya = await tanya(c, {
        kunci: `guna:${t}`,
        maksud: `bertanya kepada Pencipta apa yang bisa dilakukan dengan ${nameOfType(t)}`,
        fakta,
        fokus: o,
      });
    }
    if (bertanya) await c.wait(5); // menunggu jawaban; jawaban Pencipta membatalkan permainan ini
    if (!c.alive()) return;

    // belum dijawab: mencoba mengangkat, lalu bertanya lagi sambil memegangnya
    if (TYPE_INFO[t].pick && !hasSkill(t, "angkat")) {
      if (ok(await angkat(c, o))) {
        addObs(t, "ringan dan bisa diangkat");
        await tanya(c, {
          kunci: `guna2:${t}`,
          maksud:
            "bertanya kepada Pencipta apakah kamu boleh membawa benda yang sedang kamu pegang itu",
          fakta: [
            `Kamu berhasil mengangkat ${labelOf(o)} dan benda itu cukup ringan.`,
          ],
          fokus: o,
        });
        await c.wait(4);
        if (c.alive() && char.held === o) await c.go({ action: "drop" });
      }
    }
  }

  // ---- Percobaan sendiri: mengangkat, melempar, mendorong; hasilnya dicatat ----
  async function playCoba(c, o) {
    const t = o.type;
    brain.focusType = t;
    emote("penasaran", 2.5);
    if (!ok(await c.go({ action: "move_to", target: pointNear(o, 1.8) })))
      return;
    await c.go({ action: "look_at", target: o.id });
    await c.wait(0.6);

    if (
      TRIES[t].includes("angkat") &&
      !hasSkill(t, "angkat") &&
      !hasSkill(t, "berat")
    ) {
      if (!ok(await c.go({ action: "move_to", target: o.id }))) return;
      const r = await angkat(c, o);
      if (ok(r)) {
        addObs(t, "ringan dan bisa diangkat");
        emote("kaget", 2);
        await c.wait(0.8);
        await temuan(c, {
          kunci: `angkat:${t}`,
          maksud: `bertanya kepada Pencipta apa yang sebaiknya kamu lakukan dengan ${labelOf(o)} yang kamu pegang`,
          fakta: [
            `Kamu mencoba mengangkat ${labelOf(o)} dan ternyata benda itu terangkat.`,
          ],
          fokus: o,
        });
      } else if (/berat|besar/.test(r.reason ?? "")) {
        learnSkill(t, "berat");
        addObs(t, "terlalu berat untuk diangkat");
        emote("bingung", 3);
        await c.wait(1.2);
        await temuan(c, {
          kunci: `berat:${t}`,
          maksud:
            "bertanya kepada Pencipta apakah kamu salah cara mengangkat benda yang tidak mau terangkat itu",
          fakta: [
            `Kamu sudah mencoba mengangkat ${labelOf(o)} sekuat tenaga, tetapi benda itu tidak terangkat.`,
          ],
          fokus: o,
        });
        return;
      } else return;
    }

    if (char.held === o) {
      if (TRIES[t].includes("lempar") && !hasSkill(t, "lempar")) {
        await c.go({ action: "look_at", target: farPoint() });
        emote("usil", 1.5);
        if (!ok(await c.go({ action: "throw" }))) return;
        learnSkill(t, "lempar");
        addObs(t, "terbang lalu jatuh saat dilempar");
        like(o, 0.1);
        emote("kaget", 2);
        await c.wait(1.2);
        return;
      }
      await c.go({ action: "drop" });
    }

    if (TRIES[t].includes("dorong") && !hasSkill(t, "dorong") && c.alive()) {
      const p0 = posOf(o);
      const r = await c.go({
        action: "kick",
        target: o.id,
        dir: randomPoint(0, ARENA_R - 3),
      });
      if (!ok(r)) return;
      await c.wait(0.9);
      const bergerak = jarak(p0, posOf(o)) > 0.3;
      if (bergerak) {
        learnSkill(t, "dorong");
        like(o, 0.1);
        emote("senang", 2.5);
      } else emote("bingung", 2.5);
      addObs(
        t,
        bergerak
          ? "bergerak menjauh saat didorong"
          : "nyaris tidak bergerak saat didorong",
      );
      await c.wait(1);
      await temuan(c, {
        kunci: `dorong:${t}`,
        maksud: bergerak
          ? `bertanya kepada Pencipta apakah kamu boleh terus mendorong ${labelOf(o)} seperti itu`
          : `bertanya kepada Pencipta apakah kamu salah cara mendorong ${labelOf(o)} yang nyaris tidak bergerak`,
        fakta: [
          `Kamu mendorong ${labelOf(o)}; ${bergerak ? "benda itu bergerak menjauh" : "benda itu nyaris tidak bergerak"}.`,
        ],
        fokus: o,
      });
    }
  }

  // ---- Permainan yang sudah diketahui caranya (tanpa komentar) ----
  async function playLempar(c, o) {
    emote("penasaran", 2);
    if (!ok(await angkat(c, o))) return;
    const p = randomPoint(0, ARENA_R - 3.5);
    if (!ok(await c.go({ action: "move_to", target: p }))) {
      await c.go({ action: "drop" });
      return;
    }
    await c.go({ action: "look_at", target: farPoint() });
    emote("usil", 2);
    if (ok(await c.go({ action: "throw" }))) {
      learnSkill(o.type, "lempar");
      like(o, 0.05);
    }
    await c.wait(0.8);
    for (let i = 0; i < 2 && c.alive(); i++) {
      if (!ok(await c.go({ action: "move_to", target: o.id }))) return;
      emote(pick(["senang", "bangga"]), 2);
      if (i === 0 && Math.random() < 0.6) {
        if (!ok(await angkat(c, o))) return;
        await c.go({ action: "look_at", target: farPoint() });
        await c.go({ action: "throw" });
        await c.wait(0.8);
      } else break;
    }
  }

  async function playBawa(c, o) {
    if (!ok(await angkat(c, o))) return;
    emote("senang", 2);
    for (let i = 0; i < 2; i++) {
      if (!ok(await c.go({ action: "move_to", target: randomPoint() }))) break;
    }
    await c.go({ action: "drop" });
    emote("tenang", 2);
    await c.wait(1);
  }

  // Menendang ke sana kemari, sekali ke arah Pencipta (mengoper), lalu mengejarnya.
  async function playTendang(c, o) {
    for (let i = 0; i < 3 && c.alive(); i++) {
      const dir = i === 1 ? toCreator() : randomPoint(0, ARENA_R - 2.5);
      if (!ok(await c.go({ action: "kick", target: o.id, dir }))) return;
      emote("usil", 1.5);
      await c.wait(1.1);
      if (!ok(await c.go({ action: "move_to", target: o.id }))) return;
      emote("senang", 1.5);
    }
    like(o, 0.05);
  }

  // Membawa benda ke dekat Pencipta lalu menaruhnya sebagai hadiah.
  async function playSerahkan(c, o) {
    if (!ok(await angkat(c, o))) return;
    emote("bangga", 2);
    if (!ok(await c.go({ action: "move_to", target: creatorSpot() }))) {
      await c.go({ action: "drop" });
      return;
    }
    await c.go({ action: "look_at", target: toCreator() });
    emote("senang", 3);
    await c.go({ action: "drop" });
    like(o, 0.1);
    await c.wait(2.5);
  }

  // ---- Kubus: menyusun dan meruntuhkan ----
  async function playCobaSusun(c, o, base) {
    brain.focusType = "kubus";
    emote("penasaran", 2);
    if (!ok(await angkat(c, o))) return;
    if (!ok(await c.go({ action: "place", target: base.id }))) {
      await c.go({ action: "drop" });
      return;
    }
    await c.wait(1.4);
    const n = tinggiDi(posOf(base));
    if (n >= 2) {
      learnSkill("kubus", "tumpuk");
      addObs("kubus", `bisa ditumpuk hingga ${n} tingkat`);
      emote("senang", 2.5);
      await temuan(c, {
        kunci: "tumpuk",
        maksud:
          "bertanya kepada Pencipta apakah menaruh benda di atas benda lain seperti ini sudah benar",
        fakta: [
          `Kamu menaruh satu ${nameOfType("kubus")} di atas yang lain, dan keduanya tetap bertumpuk tanpa jatuh.`,
        ],
        fokus: base,
      });
    } else {
      addObs("kubus", "jatuh bila ditaruh di atas kubus lain");
      emote("bingung", 2.5);
      await c.wait(1);
    }
  }

  async function playSusun(c, o, base) {
    if (!ok(await angkat(c, o))) return;
    if (!ok(await c.go({ action: "place", target: base.id }))) {
      await c.go({ action: "drop" });
      return;
    }
    await c.wait(1.2);
    let n = tinggiDi(posOf(base));
    for (let i = 0; i < 2 && n < 4 && c.alive(); i++) {
      const p = posOf(base);
      const lain = objects.find(
        (x) => x.type === "kubus" && !x.held && jarak(posOf(x), p) > 0.4,
      );
      if (!lain || !ok(await angkat(c, lain))) break;
      if (!ok(await c.go({ action: "place", target: base.id }))) {
        await c.go({ action: "drop" });
        break;
      }
      await c.wait(1.2);
      n = tinggiDi(posOf(base));
    }
    emote("bangga", 3);
    addObs("kubus", `bisa disusun hingga ${n} tingkat`);
    if (n >= 3)
      await temuan(c, {
        kunci: "menara",
        maksud:
          "bertanya kepada Pencipta apakah kamu boleh menambah tumpukan itu lebih tinggi lagi",
        fakta: [
          `Kamu berhasil menyusun ${n} benda kotak kecil menjadi satu tumpukan tinggi.`,
        ],
        fokus: base,
      });
  }

  async function playRuntuhkan(c, base) {
    const p0 = posOf(base);
    const n0 = tinggiDi(p0);
    if (n0 < 2) return;
    emote("usil", 2);
    const r = await c.go({
      action: "kick",
      target: base.id,
      dir: randomPoint(0, ARENA_R - 3),
      power: 3.2,
    });
    if (!ok(r)) return;
    await c.wait(1.8);
    const n1 = tinggiDi(p0);
    if (n1 < n0) {
      addObs("kubus", "tumpukan runtuh bila dasarnya didorong");
      emote("kaget", 2.5);
      await temuan(c, {
        kunci: "runtuh",
        maksud:
          "bertanya kepada Pencipta apakah tumpukan yang jatuh itu perlu kamu susun lagi",
        fakta: [
          `Kamu mendorong benda paling bawah dari tumpukan ${n0} tingkat, lalu seluruh tumpukan itu runtuh.`,
        ],
        fokus: { x: p0.x, z: p0.z },
      });
    }
  }

  // ---- Bunga yang tumbuh, benda yang lenyap, benda yang muncul lagi ----
  function updateFlowers(now) {
    for (const o of objects) {
      if (o.type !== "bunga") continue;
      const g = clamp((now - o.t0) / GROW_MS, 0, 1);
      const h = o.tinggiMax * (0.08 + 0.92 * Math.min(1, g / 0.7));
      o.batang.scale.y = h;
      o.kepala.position.y = h;
      o.kepala.scale.setScalar(0.15 + 0.85 * clamp((g - 0.3) / 0.7, 0, 1));
      o.kepala.rotation.z = Math.sin(now / 900 + o.fase) * 0.12;
      for (const l of o.daun) {
        l.position.y = h * 0.4;
        l.visible = g > 0.12;
      }
      const tahap = g < 0.3 ? "tunas" : g < 0.75 ? "kuncup" : "mekar";
      if (tahap !== o.tahap) {
        const lama = o.tahap;
        o.tahap = tahap;
        onFlowerStage(o, lama);
      }
    }
  }

  function onFlowerStage(o, lama) {
    addObs("bunga", `tumbuh dari ${lama} menjadi ${o.tahap}`);
    if (play.running || drag.o || performance.now() < brain.chatUntil) return;
    runPlay({
      id: "bunga-tumbuh",
      fokus: o,
      run: (c) => playBungaTumbuh(c, o, lama),
    });
  }

  async function playBungaTumbuh(c, o, lama) {
    brain.focusType = "bunga";
    emote("penasaran", 2.5);
    if (!ok(await c.go({ action: "move_to", target: pointNear(o, 1.8) })))
      return;
    await c.go({ action: "look_at", target: o.id });
    if (!ok(await c.go({ action: "touch", target: o.id, dur: 1.3, low: true })))
      return;
    await temuan(c, {
      kunci: `tumbuh:${o.tahap}`,
      maksud:
        "bertanya kepada Pencipta apakah memang biasa benda bertangkai itu berubah sendiri seperti itu",
      fakta: [
        `Beberapa saat lalu ${labelOf(o)} itu ${DESK[lama]}.`,
        `Sekarang ${DESK[o.tahap]}.`,
      ],
      fokus: o,
    });
  }

  async function playCariHilang(c, info) {
    emote("bingung", 3);
    if (!info.dipegang && jarak(info, char) > 1.6) {
      if (
        !ok(
          await c.go({
            action: "move_to",
            target: { x: info.x, z: info.z, stop: 0.8 },
          }),
        )
      )
        return;
    }
    for (let i = 0; i < 3 && c.alive(); i++) {
      await c.go({
        action: "look_at",
        target: { x: info.x + rand(-2.5, 2.5), z: info.z + rand(-2.5, 2.5) },
      });
      await c.wait(0.5);
    }
    if (!info.dipegang)
      await c.go({
        action: "touch",
        target: { x: info.x, z: info.z, stop: 0.8 },
        dur: 1.2,
        low: true,
      });
    await tanya(c, {
      kunci: `hilang:${info.type}`,
      maksud: `bertanya kepada Pencipta ke mana ${info.nama} yang tadi ada itu pergi, karena kamu sudah mencari di sekitar dan tidak menemukannya`,
      fakta: [
        info.dipegang
          ? `${info.nama} yang tadi kamu pegang tiba-tiba lenyap dari tanganmu.`
          : `Tadi ada ${info.nama} di tempat ini, lalu tiba-tiba lenyap.`,
        "Kamu sudah memeriksa sekitar dan tidak menemukannya.",
      ],
      fokus: info.dipegang ? null : { x: info.x, z: info.z },
    });
    await c.wait(5);
  }

  async function playMuncul(c, o, info) {
    const i = brain.hilang.indexOf(info);
    if (i >= 0) brain.hilang.splice(i, 1);
    emote("penasaran", 3);
    if (!ok(await c.go({ action: "move_to", target: pointNear(o, 1.8) })))
      return;
    await c.go({ action: "look_at", target: o.id });
    if (
      !ok(
        await c.go({
          action: "touch",
          target: o.id,
          dur: 1.2,
          low: !TYPE_INFO[o.type].pick,
        }),
      )
    )
      return;
    await tanya(c, {
      kunci: `muncul:${o.type}`,
      maksud: `bertanya kepada Pencipta apakah ${labelOf(o)} ini benda yang tadi lenyap`,
      fakta: [
        `Tadi ada ${info.nama} yang lenyap tiba-tiba.`,
        `Sekarang ${labelOf(o)} yang serupa muncul lagi.`,
      ],
      fokus: o,
    });
    await c.wait(5);
  }

  // ---- Pertanyaan tertunda dan perbandingan ----
  async function playAjak(c) {
    const topik = brain.topik[0];
    if (!topik) return;
    if (!ok(await c.go({ action: "move_to", target: creatorSpot() }))) return;
    await tanya(c, { ...topik, fokus: null });
    await c.wait(5);
  }

  async function playBanding(c, a, b) {
    emote("penasaran", 2);
    if (!ok(await c.go({ action: "move_to", target: creatorSpot() }))) return;
    const f = (t) => `${nameOfType(t)}: ${(mind.obs[t] ?? []).join("; ")}`;
    await tanya(c, {
      kunci: `banding:${a}:${b}`,
      maksud: `bertanya kepada Pencipta apakah ${nameOfType(b)} harus kamu perlakukan dengan cara lain daripada ${nameOfType(a)}`,
      fakta: [f(a), f(b)],
    });
    await c.wait(5);
  }

  async function playLepas(c) {
    await c.go({ action: "move_to", target: randomPoint() });
    await c.go({ action: "drop" });
  }

  // Obrolan santai yang dimulai karakter sendiri saat lama tidak diajak bicara.
  async function playSapa(c) {
    if (!ok(await c.go({ action: "move_to", target: creatorSpot() }))) return;
    await tanya(
      c,
      {
        kunci: `sapa:${Math.floor(Date.now() / 600000)}`,
        maksud:
          "membuka obrolan santai dengan menanyakan lawan bicaramu lagi apa atau lagi mikirin apa",
        fakta: [],
        fokus: null,
      },
      "ceria",
    );
    await c.wait(6);
  }

  // Dorongan, kebiasaan, suasana hati, dan kedekatan memengaruhi pilihan aktivitas.
  function modulasi(cands) {
    const now = performance.now();
    const sepi = clamp((now - brain.lastInteract) / 60000, 0, 1);
    for (const c of cands) {
      c.w *= 1 + clamp((mind.kebiasaan[c.id] ?? 0) / 12, 0, 0.8);
      if (["selidik", "coba", "banding"].includes(c.id))
        c.w *= 0.6 + drive.ingin;
      if (["jelajah", "sentuhbatu", "sentuhrumput"].includes(c.id))
        c.w *= 0.6 + drive.bosan;
      if (["lempar", "tendang", "susun", "serahkan"].includes(c.id))
        c.w *= 1 + mood.v * 0.5;
      if (c.id === "ajak") c.w *= 0.5 + sepi * 2;
      if (c.id === "ajak" && mind.relasi < -0.3) c.w *= 0.3;
    }
    if (sepi > 0.5 && mind.relasi > -0.3 && now - brain.lastAskAt > cfg.ASK_GAP)
      cands.push({ id: "sapa", w: 2 * sepi, run: playSapa });
  }

  function choosePlay() {
    if (char.held) return { id: "lepas", run: playLepas };
    const now = performance.now();
    const gapOk = now - brain.lastAskAt > cfg.ASK_GAP;
    const free = objects.filter((o) => !o.held);
    const kubus = free.filter((o) => o.type === "kubus");
    const cands = [];
    const add = (id, o, w, run) => cands.push({ id, w, fokus: o, run });

    for (const o of free) {
      const t = o.type;
      const sk = (s) => hasSkill(t, s);
      const baru = (s) => (now - (skillAt[t + s] ?? -1e9) < 90000 ? 3 : 1);
      const suka = clamp(1 + (mind.minat[t] ?? 0), 0.3, 2);
      const nameAsked = asked[t] && now - asked[t] < 90000;
      const useAsked = askedUse[t] && now - askedUse[t] < 90000;

      // belum dikenal: menyelidiki dahulu
      if (gapOk && !isKnown(o) && !nameAsked)
        add("selidik", o, 10, (c) => playSelidik(c, o));
      else if (
        gapOk &&
        isKnown(o) &&
        CAN[t].length &&
        !hasAnySkill(t) &&
        !useAsked &&
        !sk("berat")
      )
        add("selidik", o, 6, (c) => playSelidik(c, o));

      if (t === "bunga") {
        add("sentuhbunga", o, 2, (c) => playSentuhBunga(c, o));
        continue;
      }

      if (unexplored(t) && (isKnown(o) || asked[t]))
        add("coba", o, 5, (c) => playCoba(c, o));

      // permainan hanya tersedia bila caranya sudah diketahui
      if (sk("angkat") && sk("lempar"))
        add("lempar", o, 3 * suka * baru("lempar"), (c) => playLempar(c, o));
      if (sk("angkat")) {
        add("bawa", o, 1.5 * suka * baru("angkat"), (c) => playBawa(c, o));
        add("serahkan", o, 2 * suka, (c) => playSerahkan(c, o));
      }
      if (sk("dorong"))
        add("tendang", o, 3 * suka * baru("dorong"), (c) => playTendang(c, o));
      if (t === "kubus" && sk("angkat") && kubus.length >= 2) {
        const base = pick(kubus.filter((x) => x !== o));
        if (sk("tumpuk"))
          add("susun", o, 3 * suka * baru("tumpuk"), (c) =>
            playSusun(c, o, base),
          );
        else add("cobasusun", o, 5, (c) => playCobaSusun(c, o, base));
      }
    }

    const dasar = kubus.find(
      (o) => o.body.translation().y < 0.4 && tinggiDi(posOf(o)) >= 2,
    );
    if (dasar) add("runtuh", dasar, 2, (c) => playRuntuhkan(c, dasar));

    const tipe = [...new Set(free.map((o) => o.type))].filter(
      (t) => (mind.obs[t] ?? []).length,
    );
    if (gapOk && tipe.length >= 2 && !recent(`banding:${tipe[0]}:${tipe[1]}`))
      cands.push({
        id: "banding",
        w: 2,
        run: (c) => playBanding(c, tipe[0], tipe[1]),
      });
    if (gapOk && brain.topik.length)
      cands.push({ id: "ajak", w: 3, run: playAjak });

    cands.push({ id: "jelajah", run: playJelajah, w: 2 });
    cands.push({ id: "sentuhbatu", run: playSentuhBatu, w: 1.2 });
    cands.push({ id: "sentuhrumput", run: playSentuhRumput, w: 1.5 });
    modulasi(cands);
    for (const c of cands) if (c.id === play.lastId) c.w *= 0.15; // hindari mengulang
    let r = Math.random() * cands.reduce((s, c) => s + c.w, 0);
    for (const c of cands) if ((r -= c.w) <= 0) return c;
    return cands[0];
  }

  async function runPlay(forced) {
    if (play.running) return;
    const token = ++play.token;
    play.running = true;
    const alive = () => token === play.token;
    let fokus = null; // benda yang sedang dibahas; mengikuti target aksi terakhir
    const go = async (a) => {
      if (typeof a.target === "string") fokus = findObject(a.target) ?? fokus;
      const r = await jalankan(a);
      return alive() ? r : { ok: false, reason: "dibatalkan" };
    };
    const ctx = {
      go,
      alive,
      wait: (s) => go({ action: "wait", seconds: s }),
      // ucapan hanya sah selama permainannya berjalan, belum kedaluwarsa, dan bendanya masih dekat
      say: (maksud, emosi, opsi = {}) => {
        if (!alive()) return Promise.resolve();
        const f = opsi.fokus ?? fokus;
        const t0 = performance.now();
        return ucapkan(maksud, emosi, {
          ...opsi,
          valid: () => alive() && performance.now() - t0 < 12000 && dekat(f),
        });
      },
    };
    try {
      const choice = forced ?? choosePlay();
      fokus = choice.fokus ?? null;
      // mengulang aktivitas yang sama menambah rasa bosan; yang berbeda menguranginya
      drive.bosan = clamp(
        drive.bosan + (choice.id === play.lastId ? 0.2 : -0.12),
        0,
        1,
      );
      play.lastId = choice.id;
      mind.kebiasaan[choice.id] = (mind.kebiasaan[choice.id] ?? 0) + 1;
      await choice.run(ctx);
    } catch (e) {
      console.warn("permainan terhenti:", e);
    } finally {
      drive.ingin = clamp(
        0.35 +
          0.2 * objects.filter((o) => !o.gone && !isKnown(o)).length +
          0.08 * brain.topik.length,
        0,
        1.3,
      );
      saveMind();
      if (alive()) {
        play.running = false;
        play.nextAt = performance.now() + rand(1200, 3000);
      }
    }
  }
  function abortPlay() {
    if (!play.running && !current && !queue.length) return;
    play.token++;
    play.running = false;
    cancelActions("dibatalkan");
  }

  // Dipanggil setelah Pencipta mengajarkan atau memerintahkan sesuatu: langsung dipraktikkan.
  function praktik(type, skill) {
    const o = objects.find((x) => x.type === type && !x.held);
    if (!o) return;
    let run;
    if (skill === "angkat") run = (c) => playBawa(c, o);
    else if (skill === "lempar") run = (c) => playLempar(c, o);
    else if (skill === "tumpuk") {
      const b = objects.find((x) => x.type === "kubus" && x !== o && !x.held);
      if (b) run = (c) => playSusun(c, o, b);
    } else run = (c) => playTendang(c, o);
    if (run) runPlay({ id: `praktik-${skill}`, run, fokus: o });
  }

  // Penjadwal (tiap 300 ms): bila tidak ada interaksi dan tidak sedang bermain, mulai permainan.
  function tickBrain() {
    if (drag.o || play.running || current || queue.length) return;
    const now = performance.now();
    if (now < brain.chatUntil) return; // sedang bercakap dengan Pencipta
    if (now - brain.lastInteract < cfg.IDLE_PLAY_AFTER || now < play.nextAt)
      return;
    runPlay();
  }
  setInterval(tickBrain, 300);

  // Refleks: menoleh ke arah kejadian tanpa menunggu apa pun
  function reflexLook(target) {
    if (current || queue.length || play.running) return;
    jalankan({ action: "look_at", target });
  }

  function onObjectPlaced(o) {
    abortPlay();
    brain.focusType = o.type;
    touchInteract();
    const dulu = brain.hilang.find(
      (h) => h.type === o.type && performance.now() - h.at < 240000,
    );
    emote(isKnown(o) ? "penasaran" : "kaget", 3);
    reflexLook(o.id);
    // setelah benda mendarat: mendekat dan menyelidikinya
    setTimeout(
      () => {
        if (!objects.includes(o) || drag.o || play.running) return;
        const run = dulu
          ? (c) => playMuncul(c, o, dulu)
          : !isKnown(o) || (CAN[o.type].length && !hasAnySkill(o.type))
            ? (c) => playSelidik(c, o)
            : (c) => playLihat(c, o);
        runPlay({ id: "sambut", run, fokus: o });
      },
      o.type === "bunga" ? 800 : 1500,
    );
  }

  function onObjectMoved(o) {
    brain.focusType = o.type;
    emote("penasaran", 2.5);
    reflexLook(o.id);
    touchInteract();
  }

  function onObjectGone(o, p, dipegang) {
    abortPlay();
    brain.focusType = o.type;
    brain.hilang.push({
      type: o.type,
      nama: nameOfType(o.type),
      x: p.x,
      z: p.z,
      at: performance.now(),
      dipegang,
    });
    if (brain.hilang.length > 6) brain.hilang.shift();
    emote("kaget", 2.5);
    touchInteract();
    setTimeout(() => {
      if (drag.o || play.running) return;
      const info = brain.hilang[brain.hilang.length - 1];
      if (info)
        runPlay({
          id: "mencari",
          run: (c) => playCariHilang(c, info),
          fokus: { x: info.x, z: info.z },
        });
    }, 700);
  }

  // ===============================================================
  // BAGIAN G. ANTARMUKA: menaruh, menyeret, menghilangkan benda; menanam bunga; berbicara
  // ===============================================================
  function hapusBenda(o) {
    const p = posOf(o);
    const dipegang = char.held === o;
    if (dipegang) char.held = null;
    // benda yang sedang dipegang atau kesukaannya dihilangkan: kecewa, kedekatan turun, jadi kenangan
    if (dipegang || (mind.minat[o.type] ?? 0) >= 0.25)
      kecewa(
        dipegang
          ? `${nameOfType(o.type)} yang sedang kamu pegang tiba-tiba dihilangkan`
          : `${nameOfType(o.type)} kesukaanmu tiba-tiba dihilangkan`,
        -0.12,
      );
    o.gone = true;
    o.last = p;
    scene.remove(o.mesh);
    if (!o.body.isStub) world.removeRigidBody(o.body);
    objects.splice(objects.indexOf(o), 1);
    refreshInfo();
    onObjectGone(o, p, dipegang);
  }

  function tanam(x, z) {
    if (Math.hypot(x, z) > ARENA_R - 0.5)
      return debug("Di luar arena: bunga tidak bisa ditanam di sini.");
    if (rocks.some((k) => Math.hypot(k.x - x, k.z - z) < k.r * 0.95 + 0.25))
      return debug("Itu tempat batu, tanam di tempat lain.");
    if (
      objects.some(
        (o) => o.type === "bunga" && jarak(posOf(o), { x, z }) < 0.45,
      )
    )
      return debug("Terlalu dekat dengan bunga lain.");
    if (objects.filter((o) => o.type === "bunga").length >= 40)
      return debug("Bunganya sudah terlalu banyak.");
    spawnBunga(x, z);
  }

  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  let downAt = { x: 0, y: 0 };
  dom.addEventListener("pointerdown", (e) => {
    downAt = { x: e.clientX, y: e.clientY };
  });
  dom.addEventListener("click", (e) => {
    if (!ui.mode || Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 6)
      return;
    if (ui.mode === "hapus") {
      const o = objectAt(e);
      if (o) hapusBenda(o);
      return;
    }
    setRay(e);
    if (ray.ray.intersectPlane(groundPlane, planeHit))
      tanam(planeHit.x, planeHit.z);
  });

  function setMode(m) {
    ui.mode = ui.mode === m ? null : m;
    $("btn-tanam").classList.toggle("aktif", ui.mode === "tanam");
    $("btn-hapus").classList.toggle("aktif", ui.mode === "hapus");
    dom.style.cursor = "";
    refreshInfo();
  }

  function resetWorld() {
    abortJob();
    abortPlay();
    if (drag.o) {
      drag.o = null;
      controls.enabled = true;
    }
    for (const o of objects) {
      o.gone = true;
      scene.remove(o.mesh);
      if (!o.body.isStub) world.removeRigidBody(o.body);
    }
    objects.length = 0;
    for (const k of Object.keys(counters)) counters[k] = 0;
    char.held = null;
    char.x = 0;
    char.z = 0;
    char.yaw = 0;
    char.moving = false;
    speech = { text: "", t: 0, dur: 0, live: false };
    for (const store of [asked, askedUse, skillAt])
      for (const k of Object.keys(store)) delete store[k];
    brain.focusType = null;
    brain.chatUntil = 0;
    brain.lastAskAt = 0;
    brain.menunggu = null;
    brain.dialog.length = 0;
    brain.hilang.length = 0;
    brain.topik.length = 0;
    pose.crouch = 0;
    pose.reach = 0;
    cancelActions("direset");
    emote("tenang", 0);
    touchInteract();
    debug("");
    refreshInfo();
  }

  $("btn-kubus").onclick = spawnKubus;
  $("btn-bola").onclick = spawnBola;
  $("btn-kotakpos").onclick = spawnKotakPos;
  $("btn-tanam").onclick = () => setMode("tanam");
  $("btn-hapus").onclick = () => setMode("hapus");
  $("btn-reset").onclick = resetWorld;
  $("btn-lupa").onclick = () => {
    mind = freshMind();
    said.length = 0;
    saveMind();
    resetWorld();
    chatEl.innerHTML = "";
  };

  $("chat-input").addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    const text = e.target.value.trim();
    if (!text) return;
    e.target.value = "";
    addChat("Aku", text);
    const hasil = learnFromCreator(text);
    const seq = ++brain.chatSeq;
    touchInteract();
    brain.chatUntil = performance.now() + cfg.CHAT_WINDOW; // mode percakapan
    abortPlay(); // lawan bicara didahulukan
    reflexLook(toCreator());

    // pujian dan hinaan memengaruhi kedekatan dan perasaan; setiap obrolan menambah keakraban
    const nilai = nilaiUcapan(text);
    mind.akrab = (mind.akrab ?? 0) + 1;
    ubahRelasi(0.02 + nilai * 0.1);
    if (nilai <= -0.6)
      catatKenangan(
        `lawan bicaramu bilang "${text.slice(0, 40)}" kepadamu`,
        -0.6,
      );

    const extra = [];
    if (brain.dialog.length)
      extra.push(
        "Percakapan sebelumnya:",
        ...brain.dialog.slice(-4).map((d) => `${d.w}: ${d.t}`),
      );
    extra.push(`Pencipta berkata kepadamu: "${text}"`);
    for (const n of hasil.names)
      extra.push(
        n.first
          ? `Kamu baru tahu benda itu bernama "${n.nama}".`
          : `Kamu belajar hal baru tentang ${n.nama}.`,
      );
    for (const s of hasil.skills)
      extra.push(
        `${s.baru ? "Kamu baru tahu" : "Kamu diingatkan"} bahwa ${nameOfType(s.type)} bisa ${SKILL_LABEL[s.skill]}.`,
      );
    brain.dialog.push({ w: "Pencipta", t: text.slice(0, 120) });
    while (brain.dialog.length > 8) brain.dialog.shift();

    const belajar = hasil.names.length > 0 || hasil.skills.length > 0;
    const m =
      brain.menunggu && performance.now() - brain.menunggu.at < 90000
        ? brain.menunggu
        : null;
    if (belajar) ubahRelasi(0.03);
    let maksud;
    if (text.includes("?")) {
      maksud =
        "menjawab pertanyaan itu sejauh yang kamu tahu, atau jujur bilang nggak tahu";
    } else if (m) {
      ubahRelasi(0.03); // pertanyaan dijawab
      mind.jawaban[m.kunci] = text.slice(0, 140);
      saveMind();
      if (m.depth < 2) {
        m.depth++;
        m.at = performance.now();
        maksud =
          "menanggapi jawaban itu dengan singkat, lalu mengajukan satu pertanyaan lanjutan yang muncul dari jawaban itu";
      } else {
        brain.menunggu = null;
        maksud =
          "menanggapi jawaban itu dan menyebutkan satu hal yang baru kamu pahami darinya";
      }
    } else if (belajar) {
      brain.menunggu = {
        kunci: `ajaran:${Date.now()}`,
        at: performance.now(),
        depth: 1,
      };
      maksud =
        "menanggapi apa yang baru diajarkan, lalu mengajukan satu pertanyaan lanjutan yang muncul dari hal baru itu";
    } else {
      maksud =
        "menanggapi ucapan itu secara langsung dan nyambung dengan percakapan";
    }
    let emo = belajar ? "senang" : "penasaran";
    if (nilai >= 0.6) {
      emo = Math.random() < 0.5 ? "malu" : "senang";
      if (!text.includes("?"))
        maksud = "menanggapi pujian itu dengan senang atau malu-malu, singkat";
    } else if (nilai > 0) emo = "lega";
    else if (nilai <= -0.6) {
      emo = "sedih";
      if (!text.includes("?"))
        maksud =
          "menanggapi ucapan yang menyakitkan itu dengan jujur apa adanya, singkat";
    } else if (nilai < 0) emo = "ragu";

    ucapkan(maksud, emo, { kind: "event", extra }).finally(() => {
      // praktik setelah balasan selesai, agar karakter tetap menghadap lawan bicara saat menjawab
      if (seq === brain.chatSeq && hasil.skills[0])
        praktik(hasil.skills[0].type, hasil.skills[0].skill);
    });
  });

  // alat pemeriksaan lewat konsol
  window.dunia = {
    objects,
    rocks,
    kamera: camera,
    kontrol: controls,
    layar: (id) => {
      const o = findObject(id);
      if (!o) return null;
      const t = o.body.translation();
      const v = new THREE.Vector3(t.x, t.y, t.z).project(camera);
      const r = renderer.domElement.getBoundingClientRect();
      return {
        x: (v.x * 0.5 + 0.5) * r.width + r.left,
        y: (-v.y * 0.5 + 0.5) * r.height + r.top,
      };
    },
    keadaan: () =>
      objects.map((o) => {
        const t = o.body.translation();
        return {
          id: o.id,
          type: o.type,
          x: +t.x.toFixed(2),
          y: +t.y.toFixed(2),
          z: +t.z.toFixed(2),
          dipegang: o.held,
        };
      }),
  };
  window.karakter = {
    jalankan,
    emote,
    status: () => ({
      x: +char.x.toFixed(2),
      z: +char.z.toFixed(2),
      yaw: +char.yaw.toFixed(2),
      memegang: char.held?.id ?? null,
      ekspresi: exprName,
      bermain: play.running ? play.lastId : null,
      topikTertunda: brain.topik.map((t) => t.kunci),
    }),
  };
  window.otak = {
    config: cfg,
    bermain: () => runPlay(),
    prompt: () => promptUcapan("uji", "tenang"),
    pikiran: () => mind,
    watak: () => ({
      mood: +mood.v.toFixed(2),
      relasi: +mind.relasi.toFixed(2),
      ...drive,
      kenangan: mind.kenangan,
    }),
  };

  // ===============================================================
  // BAGIAN H. LOOP UTAMA
  // ===============================================================
  let last = performance.now();
  let walkT = 0;
  const headPos = new THREE.Vector3();

  function fixedUpdate(dt) {
    tickActions(dt);
    charBody.setNextKinematicTranslation({ x: char.x, y: 0, z: char.z });
    if (char.held) {
      const o = char.held;
      o.body.setNextKinematicTranslation({
        x: char.x + Math.sin(char.yaw) * 0.85,
        y: TYPE_INFO[o.type].holdY,
        z: char.z + Math.cos(char.yaw) * 0.85,
      });
      o.body.setNextKinematicRotation({
        x: 0,
        y: Math.sin(char.yaw / 2),
        z: 0,
        w: Math.cos(char.yaw / 2),
      });
    }
    if (drag.o) {
      drag.pos.x += (drag.tx - drag.pos.x) * 0.4;
      drag.pos.y += (drag.ty - drag.pos.y) * 0.4;
      drag.pos.z += (drag.tz - drag.pos.z) * 0.4;
      drag.o.body.setNextKinematicTranslation(drag.pos);
    }
    world.step();
  }

  function frame(now = performance.now()) {
    requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;

    accumulator += dt;
    while (accumulator >= STEP) {
      fixedUpdate(STEP);
      accumulator -= STEP;
    }

    for (const o of objects) {
      const t = o.body.translation();
      const r = o.body.rotation();
      o.mesh.position.set(t.x, t.y, t.z);
      o.mesh.quaternion.set(r.x, r.y, r.z, r.w);
    }

    updateFace(dt, now, !!char.held);
    updateFx(dt);
    updateFlowers(now);

    // pose berjongkok dan mengulurkan tangan (menyentuh batu, rumput, bunga)
    pose.c += (pose.crouch - pose.c) * (1 - Math.exp(-dt * 9));
    pose.r +=
      ((pose.reach || now < pose.reachUntil ? 1 : 0) - pose.r) *
      (1 - Math.exp(-dt * 12));
    character.scale.y = 1 - 0.3 * pose.c;
    headG.rotation.x += 0.45 * pose.c;
    hands[1].position.x += (0.2 - hands[1].position.x) * pose.r;
    hands[1].position.y += (0.42 - hands[1].position.y) * pose.r;
    hands[1].position.z += (0.95 - hands[1].position.z) * pose.r;

    walkT += char.moving ? dt * 10 : 0;
    const bob = char.moving ? Math.abs(Math.sin(walkT)) * 0.07 : 0;
    const bounce = char.moving
      ? 0
      : faceCur.bounce * Math.abs(Math.sin((now / 1000) * 5));
    const shake = faceCur.shake ? Math.sin(now * 0.06) * faceCur.shake : 0;
    character.position.set(char.x + shake, bob + hop.y + bounce, char.z);
    character.rotation.y = char.yaw;
    character.rotation.z = char.moving ? Math.sin(walkT) * 0.05 : 0;

    let shown = "";
    if (speech.text) {
      if (speech.live) shown = speech.text;
      else {
        speech.t += dt;
        if (speech.t > speech.dur) speech.text = "";
        else shown = speech.text.slice(0, Math.ceil(speech.t * 30));
      }
    }
    if (!shown && brain.job?.kind === "event") shown = "...";
    // mulut bergerak selama teks mengalir atau diketik
    if (
      shown &&
      shown !== "..." &&
      (speech.live || shown.length < speech.text.length)
    )
      talkUntil = now + 500;
    talking = now < talkUntil;
    if (shown) {
      headPos.set(char.x, 2.15 + bob + hop.y, char.z).project(camera);
      bubbleEl.style.display = "block";
      bubbleEl.textContent = shown;
      bubbleEl.style.left = `${(headPos.x * 0.5 + 0.5) * innerWidth}px`;
      bubbleEl.style.top = `${(-headPos.y * 0.5 + 0.5) * innerHeight}px`;
    } else {
      bubbleEl.style.display = "none";
    }

    controls.update();
    renderer.render(scene, camera);
  }
  frame();

  refreshInfo();
  addEventListener("resize", () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });
}

main();
