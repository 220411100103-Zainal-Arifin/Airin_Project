// karakter.js
// Model karakter chibi bergaya pastel, dibangun dari banyak lapisan bentuk
// (elipsoid, kerucut, silinder, torus, tabung, bola pipih) mengikuti lembar turntable:
//   - kepala besar: wajah krem + rambut bob berlapis (poni tebal, helai samping, lobus belakang, ujung helai)
//   - ahoge berbentuk kait di puncak kepala
//   - badan kerucut gelap + alas pipih + ikon awan putih (hanya di depan)
//   - dua tangan bulat melayang di samping badan
// Semua satuan dalam unit dunia; karakter menghadap sumbu +z, kaki di y = 0.
import * as THREE from "three";

export const HEAD_Y = 1.1; // tinggi pusat kepala dari lantai

// Parameter permukaan wajah (elipsoid). Dipakai untuk menempelkan mata, alis, pipi, dan mulut
// tepat di permukaan, jadi posisi fitur selalu mengikuti lengkung wajah.
export const WAJAH = {
  cx: 0,
  cy: -0.1,
  cz: 0.3,
  rx: 0.37,
  ry: 0.3,
  rz: 0.3,
  eyeX: 0.19, // jarak mata dari tengah
  eyeY: -0.09, // tinggi mata (relatif pusat kepala)
  browY: 0.03, // tinggi garis kelopak di atas mata
  mulutY: -0.25,
};

export const WARNA = {
  kulit: 0xfdf1e8,
  kulitBayang: 0xf0d6c8,
  rambut: 0x5d5d73, // massa belakang
  rambutPoni: 0x585970,
  rambutSisi: 0x5e5f75,
  rambutLobus: 0x62637a,
  rambutUjung: 0x4c4d62,
  tinta: 0x34323f, // mata, alis, mulut
  pipi: 0xf3a6a6,
  badan: 0x514f5b,
  alas: 0x46444f,
  tepi: 0x3a3844,
  awan: 0xffffff,
};

export function buatKarakter() {
  const F = WAJAH;
  const character = new THREE.Group();

  // ---------- util ----------
  const ELL = new THREE.SphereGeometry(1, 36, 26); // elipsoid dasar: diskalakan per bagian
  const mat = (warna, kasar = 0.9) => {
    const c = new THREE.Color(warna);
    return new THREE.MeshStandardMaterial({
      color: c.clone().multiplyScalar(0.5),
      roughness: kasar,
      metalness: 0,
      emissive: c, // sebagian besar warna datang dari emissive -> tampilan pastel datar
      emissiveIntensity: 0.6,
    });
  };
  const tinta = new THREE.MeshBasicMaterial({ color: WARNA.tinta });

  const matKulit = () => mat(WARNA.kulit, 0.95);
  function tambah(induk, geo, warna, o = {}) {
    const m = new THREE.Mesh(geo, o.bahan ?? mat(warna));
    if (o.p) m.position.set(...o.p);
    if (o.r) m.rotation.set(...o.r);
    if (o.s) m.scale.set(...o.s);
    m.castShadow = o.bayang ?? true;
    m.receiveShadow = false; // tanpa bayang-diri agar tampilan bersih seperti referensi
    induk.add(m);
    return m;
  }
  const elips = (induk, warna, p, s, r) =>
    tambah(induk, ELL, warna, { p, s, r });

  const halus = (t) => t * t * (3 - 2 * t);
  const jepit = (v, a, b) => Math.max(a, Math.min(b, v));

  // ---------- permukaan wajah ----------
  const zWajah = (x, y) => {
    const u = (x - F.cx) / F.rx;
    const v = (y - F.cy) / F.ry;
    const s = Math.max(1 - u * u - v * v, 0.02);
    return F.cz + F.rz * Math.sqrt(s);
  };
  // miringkan bidang datar agar menghadap normal permukaan wajah pada titik (x, y)
  function hadapPermukaan(mesh, x, y) {
    const nx = (x - F.cx) / (F.rx * F.rx);
    const ny = (y - F.cy) / (F.ry * F.ry);
    const nz = (zWajah(x, y) - F.cz) / (F.rz * F.rz);
    const len = Math.hypot(nx, ny, nz) || 1;
    mesh.rotation.order = "YXZ";
    mesh.rotation.y = Math.atan2(nx, nz);
    mesh.rotation.x = -Math.asin(ny / len);
  }

  // =====================================================================
  // 1. BADAN: alas pipih -> tepi -> kerucut -> leher -> ikon awan -> tangan
  // =====================================================================
  const Y0 = 0.045; // dasar kerucut
  const Y1 = 0.65; // puncak kerucut
  const R0 = 0.42;
  const R1 = 0.125;
  const rKerucut = (y) => R0 - (R0 - R1) * ((y - Y0) / (Y1 - Y0));
  const sudutKerucut = Math.atan((R0 - R1) / (Y1 - Y0));

  tambah(
    character,
    new THREE.CylinderGeometry(0.43, 0.445, 0.05, 64),
    WARNA.alas,
    {
      p: [0, 0.025, 0],
    },
  );
  tambah(
    character,
    new THREE.CylinderGeometry(R1, R0, Y1 - Y0, 56, 1),
    WARNA.badan,
    {
      p: [0, (Y0 + Y1) / 2, 0],
    },
  );
  // leher (kulit) mengintip di antara kerucut dan rambut
  tambah(
    character,
    new THREE.CylinderGeometry(0.095, 0.1, 0.14, 20),
    WARNA.kulit,
    {
      p: [0, 0.69, 0],
      bahan: matKulit(),
    },
  );

  // ikon awan: bola-bola pipih, tiap bola ditempel pada permukaan kerucut
  const awan = new THREE.Group();
  character.add(awan);
  {
    const yc = 0.49;
    const matAwan = new THREE.MeshBasicMaterial({ color: WARNA.awan });
    const bola = (x, dy, r) => {
      const y = yc + dy;
      const z = Math.sqrt(Math.max(rKerucut(y) ** 2 - x * x, 0)) + 0.004;
      const m = new THREE.Mesh(ELL, matAwan);
      m.position.set(x, y, z);
      m.scale.set(r, r, r * 0.3);
      m.rotation.order = "YXZ";
      m.rotation.y = Math.atan2(x, z);
      m.rotation.x = -sudutKerucut;
      awan.add(m);
    };
    // tonjolan atas
    bola(-0.072, -0.008, 0.042);
    bola(-0.004, 0.03, 0.064);
    bola(0.066, -0.004, 0.046);
    // dasar rata membulat
    for (let i = 0; i < 7; i++) bola(-0.105 + i * 0.035, -0.044, 0.04);
  }

  // tangan melayang: bola kulit di samping badan
  const hands = [-1, 1].map((s) => {
    const h = tambah(
      character,
      new THREE.SphereGeometry(0.108, 28, 20),
      WARNA.kulit,
      {
        p: [s * 0.47, 0.5, 0.04],
        bahan: matKulit(),
      },
    );
    return h;
  });

  // =====================================================================
  // 2. KEPALA
  // =====================================================================
  const headG = new THREE.Group();
  headG.position.y = HEAD_Y;
  character.add(headG);

  // ---- 2a. wajah (kulit): elipsoid + pipi pipih agar rahang terasa membulat kotak ----
  tambah(headG, ELL, WARNA.kulit, {
    p: [F.cx, F.cy, F.cz],
    s: [F.rx, F.ry, F.rz],
    bahan: matKulit(),
  });

  // bayangan poni di dahi: pita tipis di permukaan wajah tepat di bawah poni
  {
    const cosA = (y) => jepit((y - F.cy) / F.ry, -1, 1);
    const th0 = Math.acos(cosA(0.095));
    const th1 = Math.acos(cosA(0.01));
    const pita = new THREE.Mesh(
      new THREE.SphereGeometry(
        1,
        40,
        6,
        Math.PI / 2 - 1.15,
        2.3,
        th0,
        th1 - th0,
      ),
      new THREE.MeshBasicMaterial({
        color: WARNA.kulitBayang,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    pita.position.set(F.cx, F.cy, F.cz);
    pita.scale.set(F.rx * 1.004, F.ry * 1.004, F.rz * 1.004);
    pita.renderOrder = 2;
    headG.add(pita);
  }

  // ---- 2b. rambut belakang: bel (lathe) + lobus + ujung ----
  const RZ = 0.92; // skala kedalaman rambut
  const RZ0 = -0.02; // geser kedalaman
  const rambut = new THREE.Group();
  rambut.position.z = RZ0;
  rambut.scale.z = RZ;
  headG.add(rambut);

  // profil siluet bob (r, y) dari puncak ke bawah, dihaluskan dengan spline
  const PROFIL = [
    [0, 0.66],
    [0.1, 0.655],
    [0.279, 0.601],
    [0.365, 0.547],
    [0.423, 0.493],
    [0.466, 0.439],
    [0.499, 0.385],
    [0.527, 0.331],
    [0.571, 0.223],
    [0.607, 0.115],
    [0.639, 0.007],
    [0.655, -0.101],
    [0.648, -0.155],
    [0.623, -0.209],
    [0.576, -0.263],
    [0.473, -0.317],
    [0.365, -0.371],
    [0.2, -0.405],
    [0, -0.405],
  ];
  const kurva = new THREE.SplineCurve(
    PROFIL.map(([r, y]) => new THREE.Vector2(r, y)),
  );
  const titik = kurva
    .getPoints(96)
    .map((p) => new THREE.Vector2(Math.max(p.x, 0), p.y));
  // r sebagai fungsi y (interpolasi linear pada titik)
  const rBel = (y) => {
    for (let i = 0; i < titik.length - 1; i++) {
      const a = titik[i];
      const b = titik[i + 1];
      if ((a.y - y) * (b.y - y) <= 0 && a.y !== b.y) {
        const t = (y - a.y) / (b.y - a.y);
        return a.x + (b.x - a.x) * t;
      }
    }
    return 0;
  };

  {
    const naik = [...titik].reverse(); // bawah -> atas
    const YB = 0.09; // batas bawah poni
    const GAP = 0.54; // setengah lebar celah depan (rad) tempat wajah terlihat
    const atas = [
      new THREE.Vector2(0, YB),
      new THREE.Vector2(rBel(YB), YB),
      ...naik.filter((p) => p.y > YB),
    ];
    const bawah = [
      ...naik.filter((p) => p.y < YB),
      new THREE.Vector2(rBel(YB), YB),
      new THREE.Vector2(0, YB),
    ];
    // arah bayangan dihitung dari profil utuh agar sambungan atas-bawah tidak terlihat
    const ratakan = (geo) => {
      const p = geo.attributes.position;
      const n = geo.attributes.normal;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i);
        const y = p.getY(i);
        const z = p.getZ(i);
        const r = Math.hypot(x, z);
        if (r < 0.02 || y < -0.39 || y > 0.65) continue;
        const dr = (rBel(y + 0.01) - rBel(y - 0.01)) / 0.02;
        const L = Math.hypot(1, dr);
        n.setXYZ(i, x / r / L, -dr / L, z / r / L);
      }
      n.needsUpdate = true;
      return geo;
    };
    tambah(rambut, ratakan(new THREE.LatheGeometry(atas, 64)), WARNA.rambut);
    tambah(
      rambut,
      ratakan(new THREE.LatheGeometry(bawah, 64, GAP, Math.PI * 2 - GAP * 2)),
      WARNA.rambut,
    );
    // penutup dua sisi celah, agar tepi rambut tampak padat dari depan
    const bahanTutup = mat(WARNA.rambut);
    bahanTutup.side = THREE.DoubleSide;
    for (const ph of [GAP, -GAP]) {
      const g = new THREE.ShapeGeometry(new THREE.Shape(bawah));
      g.rotateY(ph - Math.PI / 2);
      tambah(rambut, g, WARNA.rambut, { bahan: bahanTutup });
    }
  }

  // alur helai di punggung rambut: tabung tipis yang mengikuti lengkung bel (tengah + dua sisi)
  for (const lx of [0, -0.31, 0.31]) {
    const y0 = lx === 0 ? 0.32 : 0.14;
    const y1 = lx === 0 ? -0.3 : -0.27;
    const pts = [];
    for (let i = 0; i <= 12; i++) {
      const y = y0 + ((y1 - y0) * i) / 12;
      const rr = rBel(y);
      pts.push(
        new THREE.Vector3(
          lx,
          y,
          -Math.sqrt(Math.max(rr * rr - lx * lx, 0.0001)) - 0.002,
        ),
      );
    }
    const g = tambah(
      rambut,
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(pts),
        40,
        0.0075,
        6,
        false,
      ),
      WARNA.rambutUjung,
      { bayang: false },
    );
    g.scale.z = 0.6;
  }
  // lapisan tengah tipis di puncak agar kubah tidak polos
  elips(rambut, WARNA.rambutLobus, [0, 0.3, -0.12], [0.36, 0.26, 0.36]);

  // ujung helai kecil di tepi bawah bagian belakang dan samping
  for (let i = 0; i < 7; i++) {
    const ang = Math.PI - 1.1 + (i / 6) * 2.2; // bentangan belakang (z negatif)
    const r = 0.44;
    const ujung = tambah(
      rambut,
      new THREE.ConeGeometry(0.05, 0.075, 10),
      WARNA.rambutSisi,
      {
        p: [Math.sin(ang) * r, -0.37, Math.cos(ang) * r],
        s: [1, 1, 0.8],
      },
    );
    ujung.rotation.order = "YXZ";
    ujung.rotation.x = Math.PI;
    ujung.rotation.y = ang;
  }

  // ---- 2c. poni: cangkang tebal berbentuk irisan lathe dengan tepi bawah lurus ----
  {
    const yb = 0.09;
    const ya = 0.6;
    const N = 14;
    const tebal = (y) =>
      0.03 + 0.03 * halus(jepit((0.34 - y) / (0.34 - yb), 0, 1));
    const L = [];
    L.push(new THREE.Vector2(rBel(yb) - 0.03, yb));
    L.push(new THREE.Vector2(rBel(yb) + tebal(yb) - 0.016, yb));
    for (let i = 0; i <= N; i++) {
      const y = yb + 0.014 + ((ya - yb - 0.014) * i) / N;
      L.push(new THREE.Vector2(rBel(y) + tebal(y), y));
    }
    L.push(new THREE.Vector2(rBel(ya) - 0.03, ya));
    for (let i = N - 1; i >= 0; i--) {
      const y = yb + ((ya - yb) * i) / N;
      L.push(new THREE.Vector2(rBel(y) - 0.03, y));
    }
    L.push(new THREE.Vector2(rBel(yb) - 0.03, yb));
    const half = 0.85;
    tambah(
      rambut,
      new THREE.LatheGeometry(L, 56, -half, half * 2),
      WARNA.rambutPoni,
    );

    // permukaan luar poni -> z di koordinat kepala (untuk menempel helai)
    const zPoni = (x, y) => {
      const r = rBel(y) + tebal(y);
      return RZ0 + RZ * Math.sqrt(Math.max(r * r - x * x, 0));
    };

    // helai menjuntai di bawah poni (takik "V") dan garis helai tipis
    for (const s of [-1, 1]) {
      const x = s * 0.19;
      const yy = yb - 0.012;
      const c = tambah(
        headG,
        new THREE.ConeGeometry(0.036, 0.075, 10),
        WARNA.rambutPoni,
        {
          p: [x, yy - 0.01, zPoni(x, yb) - 0.02],
          r: [Math.PI, 0, 0],
          s: [1, 1, 0.55],
        },
      );
      c.rotation.order = "YXZ";
      c.rotation.y = s * 0.45;

      for (const dx of [0.345]) {
        const xx = s * dx;
        const g = tambah(
          headG,
          new THREE.CapsuleGeometry(0.006, 0.17, 4, 8),
          WARNA.rambutUjung,
          {
            p: [xx, 0.19, zPoni(xx, 0.19) + 0.001],
            s: [1, 1, 0.5],
            bayang: false,
          },
        );
        g.rotation.order = "YXZ";
        g.rotation.y = Math.atan2(xx, zPoni(xx, 0.19) + 0.06);
        g.rotation.z = -s * 0.07;
      }
    }
  }

  // ---- 2d. helai samping: elipsoid memanjang di kiri-kanan wajah, ujung melengkung ke dalam ----
  for (const s of [-1, 1]) {
    const g = new THREE.Group();
    g.position.set(s * 0.45, -0.07, 0.3);
    headG.add(g);
    elips(g, WARNA.rambutSisi, [0, 0, 0], [0.125, 0.37, 0.17]);
    // lapisan dalam lebih terang di tepi wajah supaya terasa bertumpuk
    elips(g, WARNA.rambutSisi, [-s * 0.045, -0.02, 0.04], [0.06, 0.3, 0.15]);
  }

  // ---- 2e. ahoge: tabung melengkung (kait) dengan ujung meruncing ----
  const ahoge = new THREE.Group();
  ahoge.position.set(-0.03, 0.61, -0.04);
  ahoge.rotation.y = 0.0;
  headG.add(ahoge);
  {
    const pts = [];
    const R0a = 0.09;
    for (let i = 0; i <= 22; i++) {
      const t = i / 22;
      const a = -Math.PI / 2 - t * (Math.PI * 1.2); // dari bawah, berputar ke kiri lalu ke atas dan kanan
      const R = R0a * (1 - 0.15 * t);
      pts.push(
        new THREE.Vector3(
          R * Math.cos(a),
          R0a + R * Math.sin(a),
          0.05 * Math.sin(t * Math.PI),
        ),
      );
    }
    const kv = new THREE.CatmullRomCurve3(pts);
    const TS = 44;
    const RS = 10;
    const geo = new THREE.TubeGeometry(kv, TS, 0.046, RS, false);
    const pos = geo.attributes.position;
    for (let i = 0; i <= TS; i++) {
      const c = kv.getPointAt(i / TS);
      const t = i / TS;
      // sabit: pangkal sedang, tebal di tengah lengkung, runcing di ujung
      const k =
        t < 0.4
          ? 0.6 + 0.4 * (t / 0.4)
          : 1 - 0.86 * Math.pow((t - 0.4) / 0.6, 1.2);
      for (let j = 0; j <= RS; j++) {
        const idx = i * (RS + 1) + j;
        pos.setXYZ(
          idx,
          c.x + (pos.getX(idx) - c.x) * k,
          c.y + (pos.getY(idx) - c.y) * k,
          c.z + (pos.getZ(idx) - c.z) * k,
        );
      }
    }
    geo.computeVertexNormals();
    tambah(ahoge, geo, WARNA.rambutSisi);
    // pangkal membulat agar menyatu dengan kubah
    elips(ahoge, WARNA.rambutSisi, [0, 0.005, 0], [0.034, 0.03, 0.034]);
  }

  // =====================================================================
  // 3. FITUR WAJAH (dikendalikan sistem ekspresi di main.js)
  // =====================================================================
  const eyes = [];
  const arcEyes = [];
  const brows = [];
  const blushes = [];

  const eyeGeo = new THREE.SphereGeometry(1, 24, 18);
  eyeGeo.scale(0.056, 0.098, 0.03); // oval tegak; skala animasi dikalikan di atas ini
  const arcGeo = new THREE.TorusGeometry(0.055, 0.017, 6, 16, Math.PI); // "∩" mata tertawa
  const browGeo = new THREE.CapsuleGeometry(0.017, 0.09, 4, 10);
  browGeo.rotateZ(Math.PI / 2); // garis kelopak horizontal

  // pipi: gradien radial lembut
  const texPipi = (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d");
    const gr = g.createRadialGradient(32, 32, 2, 32, 32, 30);
    const h = (n) => n.toString(16).padStart(2, "0");
    const rr = (WARNA.pipi >> 16) & 255;
    const gg = (WARNA.pipi >> 8) & 255;
    const bb = WARNA.pipi & 255;
    gr.addColorStop(0, `rgba(${rr},${gg},${bb},1)`);
    gr.addColorStop(0.55, `rgba(${rr},${gg},${bb},0.55)`);
    gr.addColorStop(1, `rgba(${rr},${gg},${bb},0)`);
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c);
    if ("colorSpace" in t) t.colorSpace = THREE.SRGBColorSpace;
    void h;
    return t;
  })();

  for (const s of [-1, 1]) {
    const ex = s * F.eyeX;
    const ey = F.eyeY;
    const eye = new THREE.Mesh(eyeGeo, tinta);
    eye.position.set(ex, ey, zWajah(ex, ey) - 0.012);
    hadapPermukaan(eye, ex, ey);
    headG.add(eye);
    eyes.push(eye);

    const arc = new THREE.Mesh(arcGeo, tinta);
    arc.position.set(ex, ey - 0.02, zWajah(ex, ey - 0.02) + 0.004);
    hadapPermukaan(arc, ex, ey - 0.02);
    arc.visible = false;
    headG.add(arc);
    arcEyes.push(arc);

    const brow = new THREE.Mesh(browGeo, tinta);
    brow.position.set(ex, F.browY, zWajah(ex, F.browY) + 0.003);
    hadapPermukaan(brow, ex, F.browY);
    headG.add(brow);
    brows.push(brow);

    {
      // tambalan elipsoid wajah dengan tekstur gradien: pipi menempel lengkung wajah
      const bx = s * 0.275;
      const by = -0.17;
      const nx = (bx - F.cx) / F.rx;
      const ny = (by - F.cy) / F.ry;
      const nz = Math.sqrt(Math.max(1 - nx * nx - ny * ny, 0.01));
      const phiC = Math.atan2(nz, -nx);
      const thC = Math.acos(ny);
      const hw = 0.36;
      const hh = 0.27;
      const blush = new THREE.Mesh(
        new THREE.SphereGeometry(
          1,
          14,
          12,
          phiC - hw,
          hw * 2,
          thC - hh,
          hh * 2,
        ),
        new THREE.MeshBasicMaterial({
          map: texPipi,
          transparent: true,
          opacity: 0.3,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -3,
          polygonOffsetUnits: -3,
        }),
      );
      blush.position.set(F.cx, F.cy, F.cz);
      blush.scale.set(F.rx * 1.004, F.ry * 1.004, F.rz * 1.004);
      blush.renderOrder = 3;
      headG.add(blush);
      blushes.push(blush);
    }
  }

  // mulut: tidak tampak saat diam (seperti referensi), hanya muncul saat berekspresi/bicara
  const mouthGeo = new THREE.TorusGeometry(0.055, 0.013, 6, 14, Math.PI);
  const MY = F.mulutY;
  const mouths = {
    smile: new THREE.Mesh(mouthGeo, tinta),
    frown: new THREE.Mesh(mouthGeo, tinta),
    flat: new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.018, 0.012), tinta),
    open: new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 10), tinta),
    smirk: new THREE.Mesh(mouthGeo, tinta),
    soft: new THREE.Mesh(mouthGeo, tinta),
    grin: new THREE.Mesh(mouthGeo, tinta),
    kecil: new THREE.Mesh(new THREE.SphereGeometry(0.02, 10, 8), tinta),
    tawa: new THREE.Mesh(new THREE.SphereGeometry(0.046, 14, 10), tinta),
  };
  const taruh = (m, x, y, off = 0.004) => {
    m.position.set(x, y, zWajah(x, y) + off);
    hadapPermukaan(m, x, y);
  };
  taruh(mouths.smile, 0, MY + 0.035);
  mouths.smile.rotation.z = Math.PI;
  taruh(mouths.frown, 0, MY - 0.035);
  taruh(mouths.flat, 0, MY);
  mouths.open.scale.y = 1.3;
  taruh(mouths.open, 0, MY, 0);
  taruh(mouths.smirk, 0.05, MY + 0.035);
  mouths.smirk.rotation.z = Math.PI + 0.35;
  taruh(mouths.soft, 0, MY + 0.015);
  mouths.soft.rotation.z = Math.PI;
  mouths.soft.scale.set(0.7, 0.7, 1);
  taruh(mouths.grin, 0, MY + 0.05);
  mouths.grin.rotation.z = Math.PI;
  mouths.grin.scale.set(1.55, 1.3, 1);
  taruh(mouths.kecil, 0, MY, 0);
  taruh(mouths.tawa, 0, MY + 0.015, 0);
  mouths.tawa.scale.set(1.7, 1.15, 0.6);
  for (const m of Object.values(mouths)) {
    m.visible = false;
    headG.add(m);
  }

  // goyangan rambut halus: panggil tiap frame (now = performance.now())
  function goyangRambut(now, bergerak = false) {
    const a = bergerak ? 0.5 : 0.3;
    ahoge.rotation.z = Math.sin(now / 650) * 0.1 * a * 2;
    ahoge.rotation.x = Math.sin(now / 900 + 1) * 0.05;
  }

  return {
    character,
    headG,
    hands,
    eyes,
    arcEyes,
    brows,
    blushes,
    mouths,
    ahoge,
    goyangRambut,
  };
}
