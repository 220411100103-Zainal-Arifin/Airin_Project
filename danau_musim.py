#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
DANAU MUSIM - pemandangan pixel-art prosedural (numpy + pygame)

Seluruh gambar dihitung dari rumus (tanpa aset gambar): pohon willow,
ayunan, danau berkilau, rumput, sinar matahari, dan siklus 4 musim.
Hasil akhir ditampilkan lewat filter "dot-matrix".

Pasang   : pip install numpy pygame
Jalankan : python danau_musim.py

Kontrol  : SPASI / panah kanan = ganti musim     klik mouse = dorong ayunan
           P = jeda     D = dot on/off     S = simpan screenshot     ESC = keluar
Opsi     : --cell 3 (ukuran dot, makin kecil makin ringan)   --no-dots
           --shot 2,11,20 (simpan PNG pada detik tertentu lalu keluar)
"""
import argparse
import math
import os
import sys

import numpy as np

# --------------------------------------------------------------------------
# Konstanta
# --------------------------------------------------------------------------
W, H = 120, 214                 # resolusi internal (piksel "logis")
Y_H = int(0.40 * H)             # garis cakrawala
Y_SHORE = int(0.735 * H)        # tepi danau / awal rumput
Y_PLANK = 0.69 * H              # tinggi dudukan ayunan saat diam
SEASON_LEN = 9.0                # detik per musim
CHANGE = 2.6                    # detik transisi antar musim
NAMES = ["musim panas", "musim gugur", "musim dingin", "musim semi"]


def rgb(r, g, b):
    return np.array([r, g, b], np.float32) / 255.0


# Palet: urutan = panas, gugur, dingin, semi
PAL = {
    "sky_top":    [rgb(105, 170, 168), rgb(185, 148, 120), rgb(140, 156, 182), rgb(150, 190, 212)],
    "sky_low":    [rgb(165, 212, 188), rgb(225, 180, 125), rgb(200, 212, 228), rgb(205, 224, 205)],
    "water_far":  [rgb(45, 160, 170),  rgb(75, 145, 155),  rgb(95, 120, 148),  rgb(75, 158, 178)],
    "water_near": [rgb(8, 92, 125),    rgb(28, 88, 110),   rgb(42, 68, 100),   rgb(24, 100, 132)],
    "grass_a":    [rgb(62, 140, 28),   rgb(165, 135, 40),  rgb(205, 218, 238), rgb(100, 160, 55)],
    "grass_b":    [rgb(135, 195, 42),  rgb(220, 178, 62),  rgb(238, 244, 252), rgb(165, 208, 95)],
    "leaf_a":     [rgb(48, 118, 18),   rgb(190, 62, 12),   rgb(105, 92, 82),   rgb(110, 172, 62)],
    "leaf_b":     [rgb(178, 214, 44),  rgb(252, 172, 42),  rgb(150, 132, 112), rgb(245, 185, 205)],
    "sun":        [rgb(255, 246, 200), rgb(255, 200, 120), rgb(225, 238, 255), rgb(255, 240, 220)],
}
SCAL = {
    "leafiness": [1.00, 0.88, 0.00, 0.80],
    "sun_gain":  [1.00, 0.90, 0.45, 0.85],
    "snow":      [0.00, 0.00, 1.00, 0.00],
}
BARK_DARK = rgb(34, 24, 18)
BARK_LIGHT = rgb(96, 66, 42)
WHIP = rgb(82, 64, 46)
SNOW_WHITE = rgb(240, 246, 255)
ROPE = rgb(222, 200, 150)
WOOD = rgb(150, 100, 56)
WOOD_TOP = rgb(205, 150, 88)


def smooth(x):
    x = np.clip(x, 0.0, 1.0)
    return x * x * (3.0 - 2.0 * x)


def mix(a, b, m):
    return a + (b - a) * m


def mix3(a, b, m2d):
    return a + (b - a) * m2d[..., None]


def paint(img, mask, color):
    np.copyto(img, np.broadcast_to(color, img.shape), where=mask[..., None])


def season_params(t, season_len):
    p = (t / season_len) % 4.0
    i = int(p)
    f = p - i
    ramp = CHANGE / season_len
    b = float(smooth((f - (1.0 - ramp)) / ramp))
    j = (i + 1) % 4
    P = {k: mix(v[i], v[j], b) for k, v in PAL.items()}
    P.update({k: mix(v[i], v[j], b) for k, v in SCAL.items()})
    w = np.zeros(4, np.float32)
    w[i] += 1 - b
    w[j] += b
    P["w"] = w
    P["name"] = NAMES[j] if b > 0.5 else NAMES[i]
    return P


# --------------------------------------------------------------------------
# Noise
# --------------------------------------------------------------------------
def vnoise(h, w, cy, cx, rng):
    gh, gw = int(h / cy) + 3, int(w / cx) + 3
    g = rng.random((gh, gw)).astype(np.float32)
    ys = np.arange(h, dtype=np.float32) / cy
    xs = np.arange(w, dtype=np.float32) / cx
    y0, x0 = ys.astype(np.int32), xs.astype(np.int32)
    fy = smooth(ys - y0)[:, None]
    fx = smooth(xs - x0)[None, :]
    a, b = g[np.ix_(y0, x0)], g[np.ix_(y0, x0 + 1)]
    c, d = g[np.ix_(y0 + 1, x0)], g[np.ix_(y0 + 1, x0 + 1)]
    top = a + (b - a) * fx
    bot = c + (d - c) * fx
    return top + (bot - top) * fy


def fbm(h, w, cy, cx, rng, octs=3):
    out, amp, tot = 0.0, 1.0, 0.0
    for o in range(octs):
        out = out + amp * vnoise(h, w, max(cy / 2 ** o, 1.0), max(cx / 2 ** o, 1.0), rng)
        tot += amp
        amp *= 0.5
    return (out / tot).astype(np.float32)


def noise1d(n, k, rng):
    a = rng.random(n + 2 * k).astype(np.float32)
    a = np.convolve(a, np.ones(k, np.float32) / k, mode="same")[k:k + n]
    return (a - a.min()) / (a.max() - a.min() + 1e-6)


def line_pts(x0, y0, x1, y1):
    n = int(max(abs(x1 - x0), abs(y1 - y0)) * 2) + 2
    s = np.linspace(0.0, 1.0, n)
    return np.rint(x0 + (x1 - x0) * s).astype(int), np.rint(y0 + (y1 - y0) * s).astype(int)


def plot(img, xs, ys, color, alpha=1.0):
    ok = (xs >= 0) & (xs < W) & (ys >= 0) & (ys < H)
    xs, ys = xs[ok], ys[ok]
    img[ys, xs] = mix(img[ys, xs], color, alpha)


# --------------------------------------------------------------------------
# Partikel: daun, salju, kelopak, kunang-kunang
# --------------------------------------------------------------------------
class Particles:
    N = 380

    def __init__(self, rng):
        n = self.N
        self.rng = rng
        self.alive = np.zeros(n, bool)
        self.kind = np.zeros(n, np.int8)       # 1 daun, 2 salju, 3 kelopak, 4 debu cahaya
        self.x = np.zeros(n, np.float32)
        self.y = np.zeros(n, np.float32)
        self.ph = np.zeros(n, np.float32)
        self.age = np.zeros(n, np.float32)
        self.life = np.zeros(n, np.float32)
        self.landy = np.zeros(n, np.float32)
        self.r = np.zeros(n, np.float32)

    def spawn(self, kind, n):
        free = np.flatnonzero(~self.alive)[:n]
        if len(free) == 0:
            return
        m, rg = len(free), self.rng
        self.alive[free] = True
        self.kind[free] = kind
        self.x[free] = rg.random(m) * (W + 10) - 5
        self.ph[free] = rg.random(m) * 6.283
        self.age[free] = 0
        self.r[free] = rg.random(m)
        self.landy[free] = Y_SHORE + 3 + rg.random(m) * (H - Y_SHORE - 6)
        self.life[free] = 99
        if kind == 1:
            self.y[free] = 8 + rg.random(m) * 0.28 * H
        elif kind == 2:
            self.y[free] = -2
        elif kind == 3:
            self.y[free] = 8 + rg.random(m) * 0.25 * H
        else:
            self.y[free] = (0.25 + rg.random(m) * 0.45) * H
            self.life[free] = 5 + rg.random(m) * 5

    def update(self, dt, w, wind):
        for kind, rate in ((1, 16 * w[1]), (2, 20 * w[2]), (3, 13 * w[3]), (4, 7 * w[0])):
            n = self.rng.poisson(rate * dt)
            if n:
                self.spawn(kind, n)
        a = self.alive
        self.age[a] += dt
        k, ph, ag, r = self.kind, self.ph, self.age, self.r
        m = a & (k == 1)
        self.x[m] += (np.sin(ph[m] + 2.0 * ag[m]) * 9 + 7 * wind) * dt
        self.y[m] += (11 + 6 * r[m]) * dt
        m = a & (k == 2)
        self.x[m] += (np.sin(ph[m] + 1.2 * ag[m]) * 3 + 5 * wind) * dt
        self.y[m] += (11 + 8 * r[m]) * dt
        m = a & (k == 3)
        self.x[m] += (np.sin(ph[m] + 1.6 * ag[m]) * 7 + 5 * wind) * dt
        self.y[m] += (7 + 3 * r[m]) * dt
        m = a & (k == 4)
        self.x[m] += (np.sin(ph[m] + 0.8 * ag[m]) * 3 + 2 * wind) * dt
        self.y[m] += np.cos(ph[m] * 1.3 + 0.9 * ag[m]) * 2.0 * dt
        dead = a & ((self.y > self.landy) | (ag > self.life) | (self.x < -8) | (self.x > W + 8))
        self.alive[dead] = False

    def draw(self, img, P):
        a = self.alive
        xi, yi = np.rint(self.x).astype(int), np.rint(self.y).astype(int)
        k = self.kind
        for kind in (1, 2, 3, 4):
            m = a & (k == kind)
            if not m.any():
                continue
            x, y, r = xi[m], yi[m], self.r[m]
            if kind == 1:
                cols = mix(P["leaf_a"][None, :], P["leaf_b"][None, :], r[:, None])
                for dx, dy in ((0, 0), (1, 0), (0, 1)):
                    self._put(img, x + dx, y + dy, cols)
            elif kind == 2:
                col = np.broadcast_to(SNOW_WHITE, (len(x), 3))
                self._put(img, x, y, col)
                big = r > 0.7
                self._put(img, x[big] + 1, y[big], col[big])
            elif kind == 3:
                col = np.broadcast_to(rgb(255, 205, 220), (len(x), 3))
                self._put(img, x, y, col)
                self._put(img, x + 1, y, col)
            else:
                b = np.sin(np.pi * np.clip(self.age[m] / self.life[m], 0, 1))
                ok = (x >= 0) & (x < W) & (y >= 0) & (y < H)
                img[y[ok], x[ok]] += rgb(255, 240, 170) * (0.7 * b[ok])[:, None]

    @staticmethod
    def _put(img, x, y, cols):
        ok = (x >= 0) & (x < W) & (y >= 0) & (y < H)
        img[y[ok], x[ok]] = cols[ok]

    def counts(self):
        a = self.alive
        return int((a & (self.kind == 1)).sum()), int((a & (self.kind == 2)).sum())


# --------------------------------------------------------------------------
# Dunia / scene
# --------------------------------------------------------------------------
class World:
    def __init__(self, seed=11, season_len=SEASON_LEN):
        rg = np.random.default_rng(seed)
        self.rng = rg
        self.season_len = season_len
        self.t = 0.0
        yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
        self.XX, self.YY = xx, yy
        self.Yi = yy.astype(np.intp)
        xs = np.arange(W, dtype=np.float32)
        self.xs = xs

        # --- cabang utama & cabang kedua (kurva per kolom)
        u = np.clip(xs / (0.84 * W), 0, 1)
        self.yb1 = 0.10 * H + 0.25 * H * u ** 4
        self.th1 = 1.2 + 3.0 * u
        self.yb2 = 0.30 * H + 0.08 * H * u ** 2
        self.th2 = 0.8 + 1.8 * u
        n1 = noise1d(W, 5, rg)
        self.edge = self.yb1 + 3 + 8 * n1 + 9 * u ** 3

        # --- batang
        yrow = np.arange(H, dtype=np.float32)
        self.tl = ((0.835 - 0.05 * yrow / H) * W + 1.6 * np.sin(yrow * 0.06 + 0.5))[:, None]
        self.trunk = xx >= self.tl

        # --- tekstur statis
        self.grain = fbm(H, W, 16, 1.6, rg, 2)
        self.grain2 = fbm(H, W, 6, 2.0, rg, 2)
        self.ctex = np.clip((fbm(H, W, 4, 4, rg, 3) - 0.5) * 2.0 + 0.5, 0, 1)
        self.clump = fbm(H, W, 14, 14, rg, 2)
        self.cblob = fbm(H, W, 9, 9, rg, 2)
        self.cpix = rg.random((H, W)).astype(np.float32)
        self.pixr = rg.random((H, W)).astype(np.float32)
        self.pixr2 = rg.random((H, W)).astype(np.float32)
        self.wn = fbm(H, W, 5, 8, rg, 2)
        self.gtex = fbm(H, W, 6, 6, rg, 3)
        self.blade = vnoise(H, W, 5.0, 1.3, rg)
        self.speck = rg.random((H, W)).astype(np.float32)
        self.dap = fbm(H, W * 2, 16, 16, rg, 2)
        self.far1 = noise1d(W, 6, rg)
        self.far2 = noise1d(W, 3, rg)
        self.shore_x = Y_SHORE + 2.5 * np.sin(xs * 0.09 + 1.0) + 4 * (noise1d(W, 4, rg) - 0.5)
        self.frames = [rg.random((H, W)).astype(np.float32) for _ in range(8)]

        # --- rumbai willow
        def uni(a):
            return (np.argsort(np.argsort(a)) / (len(a) - 1)).astype(np.float32)

        def strands(start, bottom_lo, bottom_hi, scale):
            bottom = H * (bottom_lo + (bottom_hi - bottom_lo) * uni(noise1d(W, 4, rg)))
            length = np.maximum(10.0, bottom - start) * (0.62 + 0.38 * uni(noise1d(W, 2, rg))) * scale
            return {"start": start.astype(np.float32), "length": length.astype(np.float32),
                    "rnd": uni(noise1d(W, 3, rg))}

        self.branches = [
            strands(self.edge - 2, 0.40, 0.58, 1.0),
            strands(self.yb2 + self.th2, 0.46, 0.62, 0.8),
        ]

        # --- dinamika
        self.th, self.om = 0.0, 0.0
        self.parts = Particles(rg)
        self.ripples = []
        self.fish = None
        self.next_fish = 4.0
        self.ax = (0.45 * W, 0.62 * W)
        self.ya = tuple(float(self.yb1[int(a)]) for a in self.ax)
        self.L = Y_PLANK - sum(self.ya) / 2
        self.last_stats = {}

    # ------------------------------------------------------------------
    def wind(self, t):
        return 0.5 + 0.5 * math.sin(t * 0.23) * math.sin(t * 0.71 + 1.0)

    def push(self):
        self.om += 0.55

    def skip_season(self):
        self.t = (math.floor(self.t / self.season_len) + 1) * self.season_len

    def step(self, dt):
        self.t += dt
        t = self.t
        w0, c = 2.2, 0.15
        force = 0.035 * (0.4 + self.wind(t)) * math.sin(0.97 * w0 * t)
        sub = 4
        for _ in range(sub):
            h = dt / sub
            self.om += (-(w0 ** 2) * math.sin(self.th) - c * self.om + force) * h
            self.th += self.om * h
        P = season_params(t, self.season_len)
        self.parts.update(dt, P["w"], self.wind(t))
        # ikan melompat
        if P["w"][2] < 0.5 and t >= self.next_fish and self.fish is None:
            x0 = float(self.rng.uniform(0.12, 0.62) * W)
            y0 = float(self.rng.uniform(0.50, 0.66) * H)
            self.fish = (t, x0, y0, 1 if self.rng.random() < 0.5 else -1)
            self.ripples.append((x0, y0, t))
        if self.fish and t - self.fish[0] > 1.1:
            _, x0, y0, d = self.fish
            self.ripples.append((x0 + d * 18, y0, t))
            self.fish = None
            self.next_fish = t + float(self.rng.uniform(4, 9))
        self.ripples = [r for r in self.ripples if t - r[2] < 2.2]

    # ------------------------------------------------------------------
    def render(self):
        t = self.t
        P = season_params(t, self.season_len)
        XX, YY, Yi = self.XX, self.YY, self.Yi
        lf, snow, sg = float(P["leafiness"]), float(P["snow"]), float(P["sun_gain"])
        wind = self.wind(t)
        sun = P["sun"]
        img = np.empty((H, W, 3), np.float32)

        # 1. langit + hutan jauh
        sv = np.clip(YY / Y_H, 0, 1)
        img[:] = mix3(P["sky_top"], P["sky_low"], sv ** 1.4)
        far_h = 3 + 6 * self.far1 + 2 * self.far2
        far_mask = (YY < Y_H) & (YY >= Y_H - far_h[None, :])
        far_tint = mix(P["leaf_a"], P["sky_low"], 0.62)
        paint(img, far_mask, far_tint * (0.9 + 0.2 * (YY / Y_H))[..., None])

        # 2. danau
        v = np.clip((YY - Y_H) / (Y_SHORE - Y_H), 0, 1)
        water = YY >= Y_H
        wcol = mix3(P["water_far"], P["water_near"], v ** 0.9)
        wob = np.sin(YY * 0.9 - t * 1.4 + self.wn * 7) * 0.5 + np.sin(YY * 2.1 + XX * 0.3 + t * 2.0) * 0.25
        wcol = wcol * (1 + 0.10 * wob * (0.4 + v))[..., None]
        band = np.exp(-(((YY - Y_H) / 9.0) ** 2))
        wcol = mix3(wcol, far_tint, 0.40 * band)
        dxr = XX + 2.0 * np.sin(YY * 0.35 + t * 1.2)
        tr = np.clip(1 - ((dxr - 0.90 * W) / (0.20 * W)) ** 2, 0, 1) * (1 - v * 0.6)
        wcol = mix3(wcol, P["leaf_a"] * 0.35, 0.55 * tr)
        sx = 0.38 * W
        pw = 3 + 14 * v
        path = np.exp(-(((XX + 2.5 * np.sin(YY * 0.4 + t * 1.3) - sx) / pw) ** 2))
        wcol = mix3(wcol, sun, 0.20 * path * sg)
        R = self.frames[int(t * 7) % len(self.frames)]
        spark = water & (R > 1 - 0.13 * path * sg) & (YY < Y_SHORE + 2)
        wcol = mix3(wcol, rgb(255, 255, 255), spark * 0.92)
        paint(img, water, wcol)

        # riak air & ikan
        for rx, ry, r0 in self.ripples:
            age = t - r0
            rad = 2 + age * 9
            x0, x1 = int(rx - rad) - 3, int(rx + rad) + 4
            y0, y1 = int(ry - rad * 0.35) - 3, int(ry + rad * 0.35) + 4
            x0, y0 = max(x0, 0), max(y0, Y_H)
            x1, y1 = min(x1, W), min(y1, Y_SHORE)
            if x1 <= x0 or y1 <= y0:
                continue
            gx, gy = np.meshgrid(np.arange(x0, x1), np.arange(y0, y1))
            d = np.hypot(gx - rx, (gy - ry) / 0.32)
            ring = (np.abs(d - rad) < 1.0) * (1 - age / 2.2) * 0.65
            sub = img[y0:y1, x0:x1]
            img[y0:y1, x0:x1] = mix(sub, rgb(235, 250, 255), ring[..., None])
        if self.fish:
            ft, fx0, fy0, fd = self.fish
            tau = (t - ft) / 1.1
            px = fx0 + fd * 18 * tau
            py = fy0 - 14 * math.sin(math.pi * tau)
            plot(img, np.array([round(px), round(px - fd)]), np.array([round(py), round(py)]), rgb(210, 225, 230))
            plot(img, np.array([round(px - 2 * fd)]), np.array([round(py + 1)]), rgb(70, 90, 100))

        # 3. rumput / salju
        shore = self.shore_x[None, :]
        gmask = YY >= shore
        tex = np.clip(self.gtex * 1.35 - 0.12, 0, 1)
        gcol = mix3(P["grass_a"], P["grass_b"], tex)
        gcol = gcol * (0.82 + 0.34 * self.blade)[..., None]
        off = int(t * 2.5) % W
        dap = smooth((self.dap[:, off:off + W] - 0.45) * 4)
        shade = (0.58 + 0.62 * dap) * (1 - 0.5 * np.clip((XX - 0.55 * W) / (0.45 * W), 0, 1) ** 1.5)
        gcol = gcol * shade[..., None]
        gcol = mix3(gcol, mix(P["grass_b"], sun, 0.4) * 1.1, (self.speck > 0.965) * 0.55)
        # bayangan ayunan di rumput
        seat_x = self.ax[0] + 9 + self.L * math.sin(self.th)
        sh = np.exp(-(((XX - (seat_x + 6)) / 13) ** 2 + ((YY - 0.845 * H) / 2.6) ** 2))
        gcol = gcol * (1 - 0.5 * sh)[..., None]
        paint(img, gmask, gcol)
        edge_line = gmask & (YY < shore + 1.4)
        paint(img, edge_line, mix(P["water_near"], P["grass_a"], 0.5) * 0.9)

        # 4. berkas cahaya
        th_ = np.arctan2(YY + 0.15 * H, XX - 0.34 * W)
        dist = np.hypot(XX - 0.34 * W, YY + 0.15 * H)
        shaft = (0.5 + 0.5 * np.sin(th_ * 36 + t * 0.25)) ** 3
        shaft = shaft * (0.65 + 0.35 * np.sin(th_ * 9 - t * 0.5)) * np.clip(1 - dist / (1.15 * H), 0, 1)
        img += sun * (shaft * 0.20 * sg)[..., None]

        # 5. batang & cabang
        grain = np.clip(self.grain * 1.5 - 0.25, 0, 1)
        bark = mix3(BARK_DARK, BARK_LIGHT, grain)
        rel = np.clip((XX - self.tl) / (W - self.tl), 0, 1)
        bark = bark * (1.15 - 0.75 * rel)[..., None]
        bark = bark + sun * ((XX - self.tl < 1.6) * 0.30 * sg)[..., None]
        bark = mix3(bark, SNOW_WHITE * 0.92, ((self.grain2 > 0.60) & (XX - self.tl < 6)) * snow)
        paint(img, self.trunk, bark)
        for yb, thk, cap in ((self.yb1, self.th1, 1.0), (self.yb2, self.th2, 0.8)):
            m = (np.abs(YY - yb[None, :]) < thk[None, :]) & (XX < self.tl + 3)
            bc = mix3(BARK_DARK * 1.3, BARK_LIGHT, grain) * np.where(YY < yb[None, :], 1.3, 0.85)[..., None]
            top = m & (YY < yb[None, :] - thk[None, :] + 1.3)
            bc = mix3(bc, SNOW_WHITE * 0.95, top * snow * cap)
            paint(img, m, bc)

        # 6. ayunan
        th = self.th
        seat_y = sum(self.ya) / 2 + self.L * math.cos(th)
        ends = []
        for ax, ya in zip(self.ax, self.ya):
            px = ax + self.L * math.sin(th)
            xs_, ys_ = line_pts(ax, ya, px, seat_y)
            lit = (0.75 + 0.25 * sg)
            plot(img, xs_, ys_, ROPE * lit, 0.95)
            ends.append(px)
        x_a, x_b = ends[0] - 2, ends[1] + 2
        for dy, col in ((0, WOOD_TOP), (1, WOOD), (2, WOOD * 0.7)):
            xs_, ys_ = line_pts(x_a, seat_y + dy, x_b, seat_y + dy)
            plot(img, xs_, ys_, col)

        # 7. tajuk & rumbai
        edge2 = self.edge[None, :] + 14 * (self.cblob - 0.5)
        in_can = YY < edge2
        cvis = in_can & ((0.55 * self.cpix + 0.45 * self.ctex) < lf * 0.98 - 0.02)
        tcol = np.clip(0.18 + 1.2 * (self.ctex - 0.5) + 0.55 * (self.clump - 0.4)
                       + 0.10 * np.sin(t * 0.6 + XX * 0.2 + YY * 0.15), 0, 1)
        ccol = mix3(P["leaf_a"], P["leaf_b"], tcol)
        glow = np.clip(1 - (edge2 - YY) / 6.0, 0, 1)
        ccol = mix3(ccol, P["leaf_b"] * 1.1, glow * 0.35)
        paint(img, cvis, ccol)

        for br in self.branches:
            amp = 1.5 + 4.5 * wind
            relb = np.clip((YY - br["start"][None, :]) / (0.35 * H), 0, 1.5)
            dx = amp * relb * np.sin(t * 0.9 + XX * 0.11 + YY * 0.045)
            col = np.clip(np.rint(XX - dx), 0, W - 1).astype(np.intp)
            st, ln, rd = br["start"][col], br["length"][col], br["rnd"][col]
            inreg = (YY >= st) & (YY < st + ln)
            tip = np.clip((YY - st) / np.maximum(ln, 1.0), 0, 1)
            px = self.pixr[Yi, col]
            leaf = inreg & (rd < 0.80) & (px < lf * (0.95 - 0.35 * tip))
            whip = inreg & (rd < 0.42) & ~leaf
            wc = mix3(WHIP, SNOW_WHITE, (self.pixr2[Yi, col] < 0.18) * snow)
            paint(img, whip, wc)
            lc = mix3(P["leaf_a"], P["leaf_b"],
                      np.clip(0.25 + 0.55 * tip + 0.35 * (self.ctex[Yi, col] - 0.5), 0, 1))
            paint(img, leaf, lc)

        # 8. partikel
        self.parts.draw(img, P)

        # 9. vinyet & penyesuaian akhir
        vig = 1 - 0.34 * (((XX / W - 0.5) * 1.6) ** 2 + ((YY / H - 0.5) * 1.2) ** 2)
        img *= vig[..., None]

        leaves, flakes = self.parts.counts()
        self.last_stats = {
            "name": P["name"], "sparkles": int(spark.sum()), "leaves": leaves,
            "flakes": flakes, "swing": math.degrees(self.th), "t": t,
        }
        return img


# --------------------------------------------------------------------------
# Tampilan dot-matrix
# --------------------------------------------------------------------------
_MASKS = {}


def dot_mask(cell):
    if cell not in _MASKS:
        c = (cell - 1) / 2.0
        yy, xx = np.mgrid[0:cell, 0:cell].astype(np.float32)
        d = np.hypot(xx - c, yy - c)
        m = np.clip((cell * 0.50 - d) / (cell * 0.28), 0, 1)
        _MASKS[cell] = np.tile(m, (H, W))[..., None].astype(np.float32)
    return _MASKS[cell]


def to_screen(img, cell, dots=True):
    small = np.clip(img, 0, 1)
    if not dots:
        big = np.repeat(np.repeat(small, cell, 0), cell, 1)
        return (big * 255).astype(np.uint8)
    bl = small
    for _ in range(2):
        bl = (bl + np.roll(bl, 1, 0) + np.roll(bl, -1, 0) + np.roll(bl, 1, 1) + np.roll(bl, -1, 1)) / 5
    big = np.repeat(np.repeat(small, cell, 0), cell, 1)
    bigb = np.repeat(np.repeat(bl, cell, 0), cell, 1)
    m = dot_mask(cell)
    out = big * m * 1.12 + bigb * (0.20 * (1 - m) + 0.08 * m)
    return (np.clip(out, 0, 1) * 255).astype(np.uint8)


# --------------------------------------------------------------------------
def main():
    ap = argparse.ArgumentParser(description="Danau Musim - scene pixel-art prosedural")
    ap.add_argument("--cell", type=int, default=0, help="ukuran dot di layar (0 = otomatis)")
    ap.add_argument("--no-dots", action="store_true", help="tanpa filter dot-matrix")
    ap.add_argument("--season-len", type=float, default=SEASON_LEN)
    ap.add_argument("--shot", default="", help="simpan PNG pada detik tertentu (mis. 2,11,20) lalu keluar")
    ap.add_argument("--outdir", default=".")
    ap.add_argument("--seed", type=int, default=11)
    args = ap.parse_args()

    if args.shot:
        os.environ["SDL_VIDEODRIVER"] = "dummy"
    os.environ.setdefault("PYGAME_HIDE_SUPPORT_PROMPT", "1")
    import pygame

    pygame.display.init()
    pygame.font.init()
    cell = args.cell
    if cell <= 0:
        if args.shot:
            cell = 4
        else:
            sh = pygame.display.Info().current_h
            cell = 3 if sh <= 0 else max(2, min(4, int(sh * 0.88) // H))
    dots = not args.no_dots
    screen = pygame.display.set_mode((W * cell, H * cell))
    pygame.display.set_caption("Danau Musim")
    font = pygame.font.Font(None, 12 + cell * 2)
    world = World(args.seed, args.season_len)

    def frame():
        img = world.render()
        arr = to_screen(img, cell, dots)
        pygame.surfarray.blit_array(screen, arr.swapaxes(0, 1))
        s = world.last_stats
        line = (f"{s['name']}   sparkles {s['sparkles']}   leaves {s['leaves']}   "
                f"flakes {s['flakes']}   swing {s['swing']:+.1f}\N{DEGREE SIGN}")
        for dx, col in ((1, (10, 18, 14)), (0, (205, 220, 205))):
            screen.blit(font.render(line, True, col), (8 + dx, H * cell - 18 + dx))
        screen.blit(font.render(f"t {s['t']:05.2f}s", True, (205, 220, 205)), (W * cell - 64, 6))

    if args.shot:
        targets = sorted(float(x) for x in args.shot.split(",") if x.strip())
        os.makedirs(args.outdir, exist_ok=True)
        dt = 1 / 30
        for tg in targets:
            while world.t < tg:
                world.step(dt)
            frame()
            path = os.path.join(args.outdir, f"shot_{tg:05.1f}.png")
            pygame.image.save(screen, path)
            print(path)
        return

    clock = pygame.time.Clock()
    paused, running, n_shot = False, True, 0
    while running:
        dt = min(clock.tick(30) / 1000.0, 0.05)
        for e in pygame.event.get():
            if e.type == pygame.QUIT:
                running = False
            elif e.type == pygame.KEYDOWN:
                if e.key in (pygame.K_ESCAPE, pygame.K_q):
                    running = False
                elif e.key in (pygame.K_SPACE, pygame.K_RIGHT):
                    world.skip_season()
                elif e.key == pygame.K_p:
                    paused = not paused
                elif e.key == pygame.K_d:
                    dots = not dots
                elif e.key == pygame.K_s:
                    n_shot += 1
                    pygame.image.save(screen, f"danau_{n_shot:02d}.png")
            elif e.type == pygame.MOUSEBUTTONDOWN:
                world.push()
        if not paused:
            world.step(dt)
        frame()
        pygame.display.flip()
    pygame.quit()


if __name__ == "__main__":
    main()
