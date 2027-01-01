#!/usr/bin/env python3
"""Draws the preview clip of every effect in backend/catalog/effects.json.

Each one shows the effect itself, on scenes that are drawn here, so no footage from anyone else is
involved.

Needs Python 3 with numpy, opencv-python and cairocffi, FFmpeg and the font Inter.
Usage: python3 scripts/make-effect-clips.py [slug ...]
"""
import importlib.util
import json
import math
import random
import subprocess
import sys
from functools import lru_cache
from pathlib import Path

import cairocffi as cairo
import cv2
import numpy as np

HERE = Path(__file__).parent
spec = importlib.util.spec_from_file_location("edits", HERE / "make-test-edits.py")
edits = importlib.util.module_from_spec(spec)
spec.loader.exec_module(edits)

CATALOG = HERE.parent / "backend" / "catalog" / "effects.json"
OUT = HERE.parent / "frontend" / "public" / "media" / "catalog"
W, H, FPS, COUNT = 480, 600, 30, 90
ART_W, ART_H = 760, 900
GY, GX = np.mgrid[0:H, 0:W].astype(np.float32)
CX, CY = W / 2, H / 2
PI = math.pi

# Scenes ----------------------------------------------------------------------------------------

# Sky from top to bottom, far shapes, near shapes, light, figure, scarf. Muted, like the site.
LOOKS = {
    "violet": (["#12101f", "#2c2648", "#7a5f8f", "#d9a78f"], "#3b3358", "#17132a", "#f2dcc0", "#0b0915", "#b98a9c"),
    "rose": (["#1d1016", "#54303b", "#b06f6c", "#edc5a0"], "#6b4049", "#26131a", "#fbe8cf", "#12080c", "#8fb0b5"),
    "teal": (["#07151a", "#1a3f48", "#5b8f8e", "#dcdcb8"], "#2b5760", "#0c2228", "#f4eecb", "#050f12", "#d39a80"),
    "slate": (["#0d1118", "#2a3546", "#66788f", "#cfd3d6"], "#3a475a", "#141a24", "#eef0ee", "#080b10", "#c0a06f"),
}


def rgb(color):
    return tuple(int(color[i : i + 2], 16) / 255 for i in (1, 3, 5))


def layer(draw):
    surface, c = edits.canvas(ART_W, ART_H)
    draw(c)
    return edits.pixels(surface).astype(np.float32)


class Scene:
    """Layers at different distances, so that the camera can move through them."""

    def __init__(self, look, kind, seed, at, size):
        rng = random.Random(seed)
        sky, far, near, light, dark, scarf = LOOKS[look]
        moon = rng.uniform(250, 510), rng.uniform(270, 350), rng.uniform(62, 100)

        def back(c):
            fill = cairo.LinearGradient(0, 100, 0, 800)
            for stop, color in zip((0, 0.35, 0.7, 1), sky):
                fill.add_color_stop_rgb(stop, *rgb(color))
            c.set_source(fill)
            c.paint()
            c.set_source_rgba(*rgb(light), 0.75)
            for _ in range(70):
                c.arc(rng.uniform(0, ART_W), rng.uniform(0, 430), rng.uniform(0.6, 1.9), 0, 2 * PI)
                c.fill()
            c.set_source_rgb(*rgb(light))
            c.arc(*moon, 0, 2 * PI)
            c.fill()

        def shapes(c, color, base, height, step):
            c.set_source_rgb(*rgb(color))
            if kind == "city":
                x = -10
                while x < ART_W:
                    width, top = rng.uniform(*step), base - rng.uniform(height * 0.3, height)
                    c.rectangle(x, top, width, ART_H)
                    c.fill()
                    c.set_source_rgba(*rgb(light), 0.5)
                    for wy in range(int(top) + 14, 790, 21):
                        for wx in range(int(x) + 8, int(x + width) - 9, 15):
                            if rng.random() < 0.26:
                                c.rectangle(wx, wy, 5, 8)
                    c.fill()
                    c.set_source_rgb(*rgb(color))
                    x += width + rng.uniform(-3, 9)
            else:
                c.move_to(0, ART_H)
                c.line_to(0, base)
                x = 0
                while x < ART_W:
                    x += rng.uniform(*step)
                    c.line_to(x, base - rng.uniform(0, height * 0.7))
                c.line_to(ART_W, ART_H)
                c.fill()

        palette = ["", far, scarf, "", dark, light]
        self.figure = layer(lambda c: edits.figure(c, rng, palette, 380 + at, 810, size))
        self.layers = [
            (layer(back), 0.25),
            (layer(lambda c: shapes(c, far, 640, 300, (44, 90))), 0.5),
            (layer(lambda c: shapes(c, near, 740, 250, (60, 120))), 0.8),
            (self.figure, 1.1),
        ]
        self.light = np.float32(rgb(light)) * 255
        self.embers = [
            (rng.uniform(0, W), rng.uniform(0, H), rng.uniform(1, 2.6), rng.uniform(14, 46), rng.uniform(0, 6))
            for _ in range(20)
        ]

    def place(self, art, depth, x, y, scale, angle, lift=0.0):
        by = 1 + (scale - 1) * (0.35 + 0.65 * depth)
        cos, sin = by * math.cos(angle), by * math.sin(angle)
        tx, ty = CX + x * depth, CY + y * depth + lift
        return np.float32(
            [
                [cos, -sin, tx - cos * ART_W / 2 + sin * ART_H / 2],
                [sin, cos, ty - sin * ART_W / 2 - cos * ART_H / 2],
            ]
        )

    def draw(self, t, x=0.0, y=0.0, scale=1.0, angle=0.0, only=None, spread=1.0):
        """t is the time in seconds. only="figure" gives the figure alone with its transparency."""
        picture = None
        for n, (art, depth) in enumerate(self.layers):
            if only == "figure" and n < 3:
                continue
            depth = 1 + (depth - 1) * spread
            lift = 3 * math.sin(t * 2.2) if n == 3 else 0
            edge = cv2.BORDER_REFLECT_101 if n == 0 else cv2.BORDER_CONSTANT
            now = cv2.warpAffine(art, self.place(art, depth, x, y, scale, angle, lift), (W, H), flags=cv2.INTER_LINEAR, borderMode=edge)
            if only == "figure":
                return now
            if picture is None:
                picture = now[:, :, :3]
            else:
                picture = picture * (1 - now[:, :, 3:] / 255) + now[:, :, :3]
        for ex, ey, size, speed, phase in self.embers:
            at = ((ex + 14 * math.sin(t + phase) + x * 1.5) % W, (ey - t * speed + y * 1.5) % H)
            cv2.circle(picture, (int(at[0] * 8), int(at[1] * 8)), int(size * 8), self.light.tolist(), -1, cv2.LINE_AA, 3)
        return np.clip(picture, 0, 255)


@lru_cache(None)
def scene(n):
    return Scene(*[("violet", "city", 5, -50, 1.0), ("rose", "hills", 8, 40, 0.82), ("teal", "city", 21, 10, 1.24), ("slate", "hills", 3, -30, 0.66)][n % 4])


@lru_cache(600)
def still(n, f):
    """A shot with nothing but a slow drift."""
    t = f / FPS
    return scene(n).draw(t, 7 * math.sin(t * 0.9 + n), 4 * math.sin(t * 1.2), 1.03)


@lru_cache(300)
def person(n, f):
    t = f / FPS
    return scene(n).draw(t, 7 * math.sin(t * 0.9 + n), 4 * math.sin(t * 1.2), 1.03, only="figure")


# Tools -----------------------------------------------------------------------------------------


def clamp(v, a=0.0, b=1.0):
    return max(a, min(b, v))


def span(f, start, end):
    return clamp((f - start) / (end - start))


def out(t):
    return 1 - (1 - t) ** 3


def inout(t):
    return t * t * t * (t * (6 * t - 15) + 10)


def light_of(p):
    return p @ np.float32([0.3, 0.59, 0.11])


def gray(p):
    return np.repeat(light_of(p)[:, :, None], 3, 2)


def mix(a, b, part):
    if isinstance(part, np.ndarray) and part.ndim == 2:
        part = part[:, :, None]
    return a * (1 - part) + b * part


def warp(p, mx, my, edge=cv2.BORDER_REFLECT_101, near=False):
    return cv2.remap(p, np.float32(mx), np.float32(my), cv2.INTER_NEAREST if near else cv2.INTER_LINEAR, borderMode=edge)


def move(p, x=0.0, y=0.0, scale=1.0, angle=0.0, edge=cv2.BORDER_REFLECT_101):
    m = cv2.getRotationMatrix2D((CX, CY), -math.degrees(angle), scale)
    m[:, 2] += (x, y)
    return cv2.warpAffine(p, m, (W, H), flags=cv2.INTER_LINEAR, borderMode=edge)


def soft(p, size):
    return cv2.GaussianBlur(p, (0, 0), size) if size > 0.3 else p


def line_blur(p, length, angle=0.0):
    return np.clip(edits.directional(p, length, angle), 0, 255) if length > 2 else p


def zoom_blur(p, amount, steps=14):
    return sum(move(p, scale=1 + amount * k / steps) for k in range(steps)) / steps


def spin_blur(p, amount, steps=18):
    return sum(move(p, angle=amount * (k / steps - 0.5)) for k in range(steps)) / steps


def split(p, dx, dy=0):
    return np.dstack([move(p[:, :, 0], -dx, -dy), p[:, :, 1], move(p[:, :, 2], dx, dy)])


def blocks(p, size):
    size = max(1, int(size))
    small = cv2.resize(p, (max(2, W // size), max(2, H // size)), interpolation=cv2.INTER_AREA)
    return cv2.resize(small, (W, H), interpolation=cv2.INTER_NEAREST)


@lru_cache(None)
def noise(seed, cells, smooth=True):
    values = np.random.default_rng(seed).random((cells * H // W + 1, cells), np.float32)
    return cv2.resize(values, (W, H), interpolation=cv2.INTER_CUBIC if smooth else cv2.INTER_NEAREST)


def edges(p):
    g = soft(light_of(p), 1)
    return np.clip(np.hypot(cv2.Sobel(g, cv2.CV_32F, 1, 0), cv2.Sobel(g, cv2.CV_32F, 0, 1)) * 1.1, 0, 255)


def hue(p, turn, more=1.0):
    hsv = cv2.cvtColor(np.uint8(p), cv2.COLOR_RGB2HSV).astype(np.float32)
    hsv[:, :, 0] = (hsv[:, :, 0] + turn * 180) % 180
    hsv[:, :, 1] = np.clip(hsv[:, :, 1] * more, 0, 255)
    return cv2.cvtColor(np.uint8(hsv), cv2.COLOR_HSV2RGB).astype(np.float32)


RAMP = np.float32([[18, 14, 40], [84, 52, 120], [196, 96, 120], [236, 178, 120], [140, 196, 180], [40, 90, 120], [18, 14, 40]])


def ramp(value):
    """Colors along a ring, for 0 to 1."""
    at = (value % 1) * 6
    low = np.int32(at) % 6
    return mix(RAMP[low], RAMP[low + 1], np.float32(at - np.floor(at)))


def dots(p, size=8, angle=0.5, ink=(20, 16, 30), paper=(236, 226, 214)):
    g = soft(light_of(p), 2) / 255
    u, v = GX * math.cos(angle) + GY * math.sin(angle), GY * math.cos(angle) - GX * math.sin(angle)
    shade = (np.cos(2 * PI * u / size) + np.cos(2 * PI * v / size)) / 4 + 0.5
    return mix(np.float32(ink), np.float32(paper), np.clip((g * 1.15 - shade) * 6 + 0.5, 0, 1)[:, :, None])


def grain(p, f, amount=14):
    # Coarse grain that changes every second frame, because fine grain makes the file ten times larger.
    small = np.random.default_rng(f // 2).normal(0, amount, (H // 4, W // 4)).astype(np.float32)
    return p + cv2.resize(small, (W, H), interpolation=cv2.INTER_LINEAR)[:, :, None]


def tape(p, f, amount=1.0):
    """Like a worn video cassette."""
    wobble = np.random.default_rng(f).normal(0, 1, H).astype(np.float32)
    shift = soft(wobble[:, None], 3)[:, 0] * 5 * amount
    band = np.exp(-(((np.arange(H) - (f * 23) % (H + 160) + 80) / 22) ** 2)) * 46 * amount
    p = warp(p, GX + (shift + band)[:, None], GY)
    color = soft(p, 6) - gray(soft(p, 6))
    p = gray(p) + move(color, 6 * amount)
    return grain(p * (0.9 + 0.1 * np.cos(GY * PI / 1.5))[:, :, None] + 8, f, 9 * amount)


def paste(p, art, x, y, scale=1.0, angle=0.0, alpha=1.0):
    h, w = art.shape[:2]
    cos, sin = scale * math.cos(angle), scale * math.sin(angle)
    m = np.float32([[cos, -sin, x - cos * w / 2 + sin * h / 2], [sin, cos, y - sin * w / 2 - cos * h / 2]])
    now = cv2.warpAffine(art, m, (W, H), flags=cv2.INTER_LINEAR) * alpha
    return p * (1 - now[:, :, 3:] / 255) + now[:, :, :3]


@lru_cache(None)
def word(text, size=96, color="#f1ece4", outline=False, heavy=True):
    surface, c = edits.canvas(900, 220)
    c.select_font_face("Inter" if heavy else "DejaVu Sans", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD if heavy else cairo.FONT_WEIGHT_NORMAL)
    c.set_font_size(size)
    left, _, width = c.text_extents(text)[:3]
    # Every word and letter sits on the same line, whatever its height.
    c.move_to(450 - left - width / 2, 110 + size * 0.3)
    c.text_path(text)
    c.set_source_rgb(*rgb(color))
    if outline:
        c.set_line_width(2.5)
        c.stroke()
    else:
        c.fill()
    return edits.pixels(surface).astype(np.float32)


def letters(text, size=96, color="#f1ece4"):
    """Every letter on its own, with where it belongs."""
    _, c = edits.canvas(10, 10)
    c.select_font_face("Inter", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)
    c.set_font_size(size)
    total = c.text_extents(text)[4]
    x, found = CX - total / 2, []
    for letter in text:
        wide = c.text_extents(letter)[4]
        found.append((word(letter, size, color) if letter.strip() else None, x + wide / 2))
        x += wide
    return found


def dark(n, f):
    return soft(still(n, f), 5) * 0.42


def turned(p, angle, axis="y", scale=1.0, x=0.0, depth=2.2):
    """A picture turned in 3D, on black."""
    c, s = math.cos(angle), math.sin(angle)
    corners = []
    for u, v in ((-CX, -CY), (CX, -CY), (CX, CY), (-CX, CY)):
        px, py, pz = (u * c, v, -u * s) if axis == "y" else (u, v * c, v * s)
        zoom = depth * W / (depth * W + pz)
        corners.append((CX + x + px * zoom * scale, CY + py * zoom * scale))
    place = cv2.getPerspectiveTransform(np.float32([(0, 0), (W, 0), (W, H), (0, H)]), np.float32(corners))
    return cv2.warpPerspective(np.dstack([p, np.full((H, W), 255, np.float32)]), place, (W, H), flags=cv2.INTER_LINEAR)


def over(below, art):
    return below * (1 - art[:, :, 3:] / 255) + art[:, :, :3]


# Effects ---------------------------------------------------------------------------------------

CLIPS = {}


def clip(slug, poster=45):
    def add(make):
        CLIPS[slug] = (make, poster)
        return make

    return add


def transition(slug, a, b, start=32, end=56, poster=None):
    """The function gets both pictures, how far it is from 0 to 1, and the frame."""

    def add(make):
        def frame(f):
            if f < start:
                return still(a, f)
            if f >= end:
                return still(b, f)
            return make(still(a, f), still(b, f), (f - start + 0.5) / (end - start), f)

        CLIPS[slug] = (frame, poster or (start + end) // 2)
        return make

    return add


def one_framer(slug, n=0, hits=(12, 27, 42, 57, 72)):
    """One changed frame on every beat. The function gets the picture, the frame and which hit it is."""

    def add(make):
        CLIPS[slug] = (lambda f: make(still(n, f), f, hits.index(f)) if f in hits else still(n, f), hits[2])
        return make

    return add


# Transitions


@transition("luma-key-transition", 0, 1, 26, 62)
def _(a, b, t, f):
    return mix(b, a, np.clip((light_of(soft(a, 1)) - 15 - 235 * t) / 10 + 0.5, 0, 1))


@transition("luma-key-reveal", 2, 2, 8, 52, 30)
def _(a, b, t, f):
    return a * np.clip((light_of(soft(a, 1)) - 235 * (1 - t)) / 9 + 0.5, 0, 1)[:, :, None]


@transition("color-key-transition", 1, 2, 26, 62)
def _(a, b, t, f):
    warm = soft(a, 1)
    value = warm[:, :, 0] - warm[:, :, 2]
    return mix(a, b, np.clip((value - 130 + 190 * t) / 10 + 0.5, 0, 1))


@transition("pixel-block-transition", 3, 1, 26, 62)
def _(a, b, t, f):
    size = 4 + 46 * math.sin(PI * t)
    return blocks(a if t < 0.5 else b, size)


@transition("pixel-dissolve", 0, 3, 28, 60)
def _(a, b, t, f):
    return mix(a, b, np.float32(noise(4, 24, False) < t))


def melt():
    """The motion of one shot is painted with the pixels of another, as when a keyframe is missing."""
    state = {}

    def frame(f):
        if f < 28:
            return still(2, f)
        if f == 28:
            state["p"] = still(2, 28).copy()
        t = span(f, 28, 82)
        flow = 7 * math.sin(f / 7)
        block = lambda field: cv2.resize(cv2.resize(field, (W // 16, H // 16), interpolation=cv2.INTER_AREA), (W, H), interpolation=cv2.INTER_NEAREST)
        shape = light_of(soft(still(1, f), 8)) / 255
        mx = GX - block((noise(7, 7) - 0.42) * 16 + flow * shape)
        my = GY - block((noise(9, 7) - 0.3) * 15 * shape + 2)
        state["p"] = warp(state["p"], mx, my)
        fresh = block(np.float32(noise(3, 9) + 0.55 * shape < t * 1.5 - 0.25))
        state["p"] = mix(state["p"], still(1, f), 0.4 * fresh * t + 0.6 * max(0, t - 0.8) * 5 * fresh)
        return state["p"] if f < 84 else mix(state["p"], still(1, f), span(f, 84, 90))

    return frame


CLIPS["datamosh-transition"] = (melt(), 52)


@transition("whip-pan", 0, 2, 36, 50)
def _(a, b, t, f):
    at = inout(t) * 2 * W
    wide = np.concatenate([a, a[:, ::-1], b], 1)
    x = np.float32(GX + at)
    return line_blur(cv2.remap(wide, x, GY, cv2.INTER_LINEAR), 130 * math.sin(PI * t))


@transition("push-slide", 1, 3, 32, 54)
def _(a, b, t, f):
    wide = np.concatenate([a, b], 0)
    return line_blur(cv2.remap(wide, GX, np.float32(GY + inout(t) * H), cv2.INTER_LINEAR), 40 * math.sin(PI * t), PI / 2)


@transition("zoom-through", 2, 1, 32, 54)
def _(a, b, t, f):
    amount = 0.5 * math.sin(PI * t)
    if t < 0.5:
        return zoom_blur(move(a, scale=1 + 9 * (t * 2) ** 3), amount)
    return zoom_blur(move(b, scale=0.35 + 0.65 * out(t * 2 - 1)), amount)


@transition("spin-transition", 3, 0, 32, 54)
def _(a, b, t, f):
    turn = inout(t) * 2 * PI
    return spin_blur(move(a if t < 0.5 else b, scale=1 + 0.5 * math.sin(PI * t), angle=turn), 1.1 * math.sin(PI * t))


@lru_cache(None)
def pieces(seed=6, count=46):
    rng = np.random.default_rng(seed)
    points = rng.random((count, 2)).astype(np.float32) * (W, H)
    far = np.stack([(GX - x) ** 2 + (GY - y) ** 2 for x, y in points])
    return points, far.argmin(0), rng.normal(0, 1, (count, 3))


@transition("glass-shatter", 0, 1, 34, 62, 46)
def _(a, b, t, f):
    points, which, throw = pieces()
    picture, go = b.copy(), max(0, t - 0.12) ** 1.6
    for k, ((x, y), (jx, jy, turn)) in enumerate(zip(points, throw)):
        piece = np.dstack([a * (1 + 0.12 * jx), np.full((H, W), 255, np.float32)]) * np.float32(which == k)[:, :, None]
        m = cv2.getRotationMatrix2D((float(x), float(y)), turn * 130 * go, max(0.05, 1 - 0.35 * go))
        m[:, 2] += ((x - CX) * 1.7 * go + jx * 90 * go, (y - CY) * 1.2 * go + jy * 60 * go + 620 * go * go)
        picture = over(picture, np.clip(cv2.warpAffine(piece, m, (W, H)), 0, 255))
    crack = np.clip(cv2.Laplacian(np.float32(which), cv2.CV_32F) ** 2, 0, 1) if t < 0.16 else 0
    return mix(picture, np.full_like(a, 235), crack) if t < 0.16 else picture


@transition("liquid-displace", 2, 3, 30, 60)
def _(a, b, t, f):
    strength = 190 * math.sin(PI * t)
    mx, my = GX + (noise(11, 6) - 0.5) * strength, GY + (noise(12, 6) - 0.5) * strength
    return mix(warp(a, mx, my), warp(b, mx, my), np.clip((t * 1.3 - noise(13, 5)) * 7, 0, 1))


@transition("torn-displace", 1, 0, 34, 54)
def _(a, b, t, f):
    strength = 420 * math.sin(PI * (0.15 + 0.7 * t))
    field = np.round(noise(14, 7) * 6) / 6
    mx, my = GX + (field - 0.5) * strength, GY + (np.round(noise(15, 9) * 5) / 5 - 0.5) * strength * 0.5
    return mix(warp(a, mx, my, near=True), warp(b, mx, my, near=True), np.float32(noise(16, 8) < t))


@transition("glitch-cut", 3, 2, 36, 52)
def _(a, b, t, f):
    rng = np.random.default_rng(f)
    p = (a if rng.random() > t else b).copy()
    for _ in range(9):
        y, h = rng.integers(0, H - 20), rng.integers(6, 74)
        p[y : y + h] = np.roll(p[y : y + h], int(rng.normal(0, 90)), 1)
    return split(p, float(rng.uniform(5, 20)))


@transition("film-burn", 0, 1, 28, 62)
def _(a, b, t, f):
    heat = soft(noise(21, 5), 10) * 0.8 + 0.5 * GX / W
    grow = np.clip((t * 2.6 - heat * 1.25) * 2.2, 0, 1) * np.clip((1 - t) * 2.6 * 1.1 - 0.15 + 0.4 * noise(22, 6), 0, 1)
    fire = np.dstack([255 * grow**0.5, 205 * grow**1.1, 120 * grow**2.4])
    return 255 - (255 - (a if t < 0.5 else b)) * (255 - np.clip(fire, 0, 255)) / 255


@transition("card-flip", 1, 2, 32, 58)
def _(a, b, t, f):
    angle = inout(t) * PI
    size = 1 - 0.28 * math.sin(PI * t)
    front = angle < PI / 2
    return over(np.zeros_like(a), turned(a if front else b, angle if front else angle - PI, scale=size))


@transition("cube-turn", 3, 0, 30, 58)
def _(a, b, t, f):
    angle, black = inout(t) * PI / 2, np.zeros_like(a)
    sides = []
    for p, base in ((a, 0), (b, PI / 2)):
        at = base - angle
        corners = []
        for u, v in ((-CX, -CY), (CX, -CY), (CX, CY), (-CX, CY)):
            px, pz = u * math.cos(at) + CX * math.sin(at), u * math.sin(at) - CX * math.cos(at) + CX
            zoom = 2 * W / (2 * W + pz)
            corners.append((CX + px * zoom, CY + v * zoom))
        place = cv2.getPerspectiveTransform(np.float32([(0, 0), (W, 0), (W, H), (0, H)]), np.float32(corners))
        shade = 0.35 + 0.65 * max(0, math.cos(at))
        sides.append((math.cos(at), cv2.warpPerspective(np.dstack([p * shade, np.full((H, W), 255, np.float32)]), place, (W, H))))
    for _, side in sorted(sides, key=lambda item: item[0]):
        black = over(black, side)
    return black


@transition("tile-flip", 2, 0, 26, 66)
def _(a, b, t, f):
    picture = np.zeros_like(a)
    size = 120
    for row in range(5):
        for column in range(4):
            part = clamp(t * 2 - (row + column) / 8)
            angle = inout(part) * PI
            source = a if angle < PI / 2 else b
            wide = max(1, int(size * abs(math.cos(angle))))
            x, y = column * size, row * size
            tile = cv2.resize(source[y : y + size, x : x + size], (wide, size), interpolation=cv2.INTER_AREA)
            left = x + (size - wide) // 2
            picture[y : y + size, left : left + wide] = tile.reshape(size, wide, 3) * (0.5 + 0.5 * abs(math.cos(angle)))
    return picture


@transition("circle-wipe", 1, 3, 32, 56)
def _(a, b, t, f):
    far = np.hypot(GX - CX, GY - CY * 0.85)
    edge = inout(t) * 420
    p = mix(a, b, np.clip(edge - far, 0, 1))
    return mix(p, np.full_like(a, 238), np.float32(abs(far - edge) < 3))


@transition("clock-wipe", 0, 2, 26, 64)
def _(a, b, t, f):
    return mix(a, b, np.float32((np.arctan2(GX - CX, CY - GY) / (2 * PI)) % 1 < inout(t)))


@transition("ink-reveal", 3, 1, 24, 66)
def _(a, b, t, f):
    far = np.hypot(GX - CX, GY - CY) / 400
    field = far * 0.8 + 0.55 * noise(31, 5) + 0.22 * noise(32, 15) + 0.1 * noise(33, 40)
    return mix(a, b, np.clip((t * 1.75 - field) * 16, 0, 1))


@transition("cross-dissolve", 1, 0, 24, 66)
def _(a, b, t, f):
    return mix(a, b, inout(t))


@transition("stretch-smear", 2, 1, 34, 54)
def _(a, b, t, f):
    p = a if t < 0.5 else b
    pull = math.sin(PI * t) ** 2
    line = CX if t < 0.5 else CX * 0.6
    mx = np.where(GX > line, line + (GX - line) * (1 - pull) ** 2, GX)
    return warp(p, mx, GY)


@transition("flash-cut", 3, 2, 36, 52, 41)
def _(a, b, t, f):
    white = t * 4 if t < 0.25 else 1 - (t - 0.25) / 0.75
    return mix(a if t < 0.25 else b, np.full_like(a, 255), clamp(white) ** 0.8)


@transition("blinds", 0, 3, 30, 58)
def _(a, b, t, f):
    return mix(a, b, np.float32((GY % 50) / 50 < inout(t)))


@transition("split-open", 1, 2, 32, 56)
def _(a, b, t, f):
    gap = inout(t) * CX
    p = b.copy()
    left = GX < CX - gap
    right = GX >= CX + gap
    moved = np.where(left[:, :, None], warp(a, GX + gap, GY), warp(a, GX - gap, GY))
    return np.where((left | right)[:, :, None], moved, p)


@transition("scanner-wipe", 2, 0, 24, 66)
def _(a, b, t, f):
    line = inout(t) * (H + 40) - 20
    p = np.where((GY < line)[:, :, None], b, a)
    glow = np.exp(-(((GY - line) / 5) ** 2)) + 0.35 * np.exp(-(((GY - line) / 34) ** 2))
    return p + glow[:, :, None] * np.float32([200, 220, 235])


@transition("swirl", 0, 1, 28, 62)
def _(a, b, t, f):
    far = np.hypot(GX - CX, GY - CY)
    turn = 6.5 * math.sin(PI * t) * np.clip(1 - far / 420, 0, 1) ** 2
    dx, dy = GX - CX, GY - CY
    mx, my = CX + dx * np.cos(turn) - dy * np.sin(turn), CY + dx * np.sin(turn) + dy * np.cos(turn)
    return mix(warp(a, mx, my), warp(b, mx, my), inout(clamp(t * 2 - 0.5)))


@transition("checkerboard", 3, 1, 28, 62)
def _(a, b, t, f):
    size = 60
    odd = (np.int32(GX // size) + np.int32(GY // size)) % 2
    return mix(a, b, np.float32((GX % size) / size < np.clip(inout(t) * 2 - odd, 0, 1)))


@transition("double-exposure", 1, 2, 14, 80)
def _(a, b, t, f):
    return mix(a, 255 - (255 - a) * (255 - b * 1.1) / 255, math.sin(PI * t) ** 0.7) if t < 0.5 else mix(b, 255 - (255 - a) * (255 - b * 1.1) / 255, math.sin(PI * t) ** 0.7)


# Camera


def camera(slug, n, poster=45, blur=0.0, spread=1.0):
    """The function gives x, y, scale and angle for a time in frames."""

    def add(make):
        def at(f):
            x, y, scale, angle = make(f)
            return scene(n).draw(f / FPS, x, y, scale, angle, spread=spread)

        def frame(f):
            if not blur:
                return at(f)
            return sum(at(f + blur * (k / 5 - 0.5)) for k in range(6)) / 6

        CLIPS[slug] = (frame, poster)
        return make

    return add


def jitter(seed, f):
    low = math.floor(f)
    values = [random.Random(f"{seed} {k}").uniform(-1, 1) for k in (low, low + 1)]
    return values[0] + (values[1] - values[0]) * (f - low)


@camera("impact-shake", 0, 32, 0.8)
def _(f):
    k = math.exp(-((f - 30) % 45) / 7) if f >= 30 else 0
    return jitter(1, f) * 62 * k, jitter(2, f) * 46 * k, 1.1 + 0.05 * k, jitter(3, f) * 0.05 * k


@camera("handheld-drift", 1)
def _(f):
    return 26 * math.sin(f / 15) + 7 * jitter(4, f / 5), 18 * math.sin(f / 11 + 1) + 7 * jitter(5, f / 4), 1.12, 0.018 * math.sin(f / 18)


@camera("punch-in-zoom", 2, 24)
def _(f):
    k = math.exp(-(f % 22) / 6) if f >= 22 else 0
    return 0, 24 * k, 1.03 + 0.62 * k, 0


@camera("slow-push-in", 3, 80)
def _(f):
    return 0, 40 * f / 90, 1 + 0.75 * inout(f / 90), 0


@camera("bounce-zoom", 1, 30)
def _(f):
    k = f % 45
    return 0, 0, 1.04 + 0.42 * math.exp(-k / 9) * math.cos(k / 2.4), 0


@camera("camera-roll", 0, 45)
def _(f):
    return 0, 0, 1.28, 0.34 * math.sin(f / 90 * 2 * PI)


@camera("barrel-roll", 2, 45, 1.2)
def _(f):
    t = inout(span(f, 26, 64))
    return 0, 0, 1.03 + 0.5 * math.sin(PI * t), 2 * PI * t


@camera("depth-parallax", 3, 20, 0, 1.9)
def _(f):
    return 66 * math.sin(f / 90 * 2 * PI), 12 * math.cos(f / 90 * 2 * PI), 1.16, 0


@camera("twitch", 2, 31)
def _(f):
    step = f // 3
    on = step % 10 in (3, 4, 5, 6) and f % 3 < 2
    return (jitter(6, step) * 70, jitter(7, step) * 50, 1.15 + 0.3 * abs(jitter(8, step)), jitter(9, step) * 0.12) if on else (0, 0, 1.06, 0)


@camera("beat-bob", 0, 8)
def _(f):
    k = abs(math.sin(f / 15 * PI / 2 * 2))
    return 0, 26 * k - 12, 1.08 + 0.05 * (1 - k), 0


def dolly(f):
    """The figure keeps its size while everything behind it grows."""
    t = 0.5 - 0.5 * math.cos(f / 90 * 2 * PI)
    time, s = f / FPS, scene(1)
    back = None
    for n, (art, _) in enumerate(s.layers[:3]):
        m = s.place(art, 1, 0, 0, 1 + (0.25 + 0.85 * n / 2 + 0.5) * t, 0)
        now = cv2.warpAffine(art, m, (W, H), borderMode=cv2.BORDER_REFLECT_101 if n == 0 else cv2.BORDER_CONSTANT)
        back = now[:, :, :3] if back is None else over(back, now)
    return over(back, s.draw(time, only="figure"))


CLIPS["dolly-zoom"] = (dolly, 45)


def ramped(f):
    """Slow, then suddenly fast."""
    return 90 * (0.16 * f / 90 + 0.84 * inout(span(f, 34, 56)))


def speed_ramp(f):
    def at(time):
        return scene(2).draw(time / 9, 170 * math.cos(time / 90 * PI), 0, 1.18, 0.06 * math.sin(time / 10))

    return sum(at(ramped(f + k / 6)) for k in range(7)) / 7


CLIPS["speed-ramp"] = (speed_ramp, 45)


def freeze(f):
    """Everything stops, the color leaves and the figure stands out."""
    if f < 34 or f >= 76:
        return scene(1).draw(f / FPS * 2, 90 * math.sin(f / 14), 0, 1.12)
    t, x = out(span(f, 34, 42)), 90 * math.sin(34 / 14)
    p = scene(1).draw(34 / FPS * 2, x, 0, 1.12)
    who = scene(1).draw(34 / FPS * 2, x, 0, 1.12, only="figure")
    light = cv2.dilate(who[:, :, 3], np.ones((9, 9), np.uint8)) / 255
    p = mix(p, gray(soft(p, 3)) * 0.55, t)
    return over(mix(p, np.full_like(p, 240), light * t), who)


CLIPS["freeze-frame"] = (freeze, 52)


# Color


@clip("gray-to-color", 52)
def _(f):
    p = still(1, f)
    return mix(gray(p), p * 1.05, inout(span(f, 22, 66)))


@clip("rgb-split", 36)
def _(f):
    k = math.exp(-((f - 30) % 30) / 8) if f >= 30 else 0
    return split(still(0, f), 30 * k, 8 * k)


@clip("color-cycle", 30)
def _(f):
    p = still(2, f)
    return mix(p, ramp(light_of(soft(p, 1)) / 255 * 1.1 + f / 90 * 2), 0.9)


@clip("hue-strobe", 20)
def _(f):
    return hue(still(3, f), (f // 15) / 6, 1.7)


@clip("threshold", 45)
def _(f):
    p = still(0, f)
    level = 92 + 46 * math.sin(f / 90 * 2 * PI)
    return np.repeat((np.clip((light_of(soft(p, 1)) - level) / 6 + 0.5, 0, 1) * 236 + 8)[:, :, None], 3, 2)


@clip("posterize", 45)
def _(f):
    p = still(1, f) * 1.15
    steps = 3 if (f // 15) % 2 else 5
    return np.round(p / 255 * steps) / steps * 255


@clip("duotone", 45)
def _(f):
    g = np.clip(light_of(still(3, f)) / 215, 0, 1)[:, :, None]
    return mix(np.float32([44, 26, 72]), np.float32([246, 176, 158]), g)


@clip("glow-pulse", 28)
def _(f):
    p = still(2, f)
    k = 0.25 + 1.15 * math.exp(-(f % 24) / 8)
    bright = np.clip(p - 105, 0, 255) * 1.7
    return p + (soft(bright, 9) + soft(bright, 30)) * k


@clip("color-isolate", 50)
def _(f):
    p = still(1, f)
    keep = soft(np.clip((p[:, :, 2] - p[:, :, 0] + 12) / 14, 0, 1), 1)
    return mix(p, mix(gray(p) * 0.8, hue(p, 0, 1.9), keep), inout(span(f, 15, 40)) * (1 - inout(span(f, 76, 89))))


@clip("light-leak", 34)
def _(f):
    x = W * (0.5 + 0.75 * math.sin(f / 90 * 2 * PI))
    leak = np.exp(-(((GX - x + GY * 0.25) / 95) ** 2)) * (0.75 + 0.25 * noise(41, 4))
    light = np.dstack([255 * leak, 138 * leak, 92 * leak])
    return 255 - (255 - still(0, f)) * (255 - light) / 255


@clip("strobe", 8)
def _(f):
    # Under three flashes a second, because faster ones can cause seizures.
    return still(3, f) if (f // 6) % 2 else still(3, f) * 0.05


@clip("night-vision", 45)
def _(f):
    g = np.clip(light_of(still(2, f)) * 1.25 + 14, 0, 255)[:, :, None] / 255
    far = np.hypot((GX - CX) / CX, (GY - CY) / CY)[:, :, None]
    p = mix(np.float32([4, 16, 8]), np.float32([176, 240, 186]), g) * np.clip(1.25 - 0.55 * far, 0, 1)
    return grain(p * (0.88 + 0.12 * np.cos(GY * PI / 1.5))[:, :, None], f, 13)


@clip("old-film", 45)
def _(f):
    rng = np.random.default_rng(f)
    p = gray(move(still(1, f), 0, float(rng.normal(0, 2))))
    p = mix(np.float32([26, 18, 12]), np.float32([240, 220, 184]), p / 255) * rng.uniform(0.86, 1.05)
    for _ in range(2):
        x = int(rng.integers(0, W))
        cv2.line(p, (x, 0), (x + int(rng.integers(-3, 3)), H), (226, 212, 184), 1, cv2.LINE_AA)
    for _ in range(4):
        cv2.circle(p, (int(rng.integers(0, W)), int(rng.integers(0, H))), int(rng.integers(1, 4)), (34, 26, 20), -1, cv2.LINE_AA)
    far = np.hypot((GX - CX) / CX, (GY - CY) / CY)[:, :, None]
    return grain(p * np.clip(1.3 - 0.5 * far, 0, 1), f, 11)


# Distortion


@clip("datamosh-bloom", 66)
def _(f, state={}):
    if f < 26 or f >= 80:
        return still(0, f)
    if f == 26:
        state["p"] = still(0, 26).copy()
    who = person(0, f)[:, :, 3] / 255
    wide = cv2.resize(cv2.resize(soft(who, 14), (W // 15, H // 15), interpolation=cv2.INTER_AREA), (W, H), interpolation=cv2.INTER_NEAREST)
    state["p"] = warp(state["p"], GX - 9 * math.sin(f / 6) * wide - 3 * (noise(51, 30, False) - 0.5), GY + 7 * wide + 3 * (noise(52, 30, False) - 0.5))
    return state["p"]


@clip("mosaic", 45)
def _(f):
    return blocks(still(1, f), [6, 12, 22, 40, 22, 12][(f // 8) % 6])


@clip("bulge", 22)
def _(f):
    k = 0.75 * math.sin(f / 45 * 2 * PI)
    dx, dy = (GX - CX) / CX, (GY - CY) / CX
    far = np.hypot(dx, dy)
    by = 1 - k * np.clip(1 - far / 1.1, 0, 1) ** 2 * (1 if k > 0 else 0.9)
    return warp(still(2, f), CX + dx * by * CX, CY + dy * by * CX)


@clip("fisheye", 45)
def _(f):
    k = 0.55 * (0.5 - 0.5 * math.cos(f / 45 * 2 * PI))
    dx, dy = (GX - CX) / CX, (GY - CY) / CX
    by = (1 + k * (dx * dx + dy * dy)) / (1 + k * 0.9)
    return warp(still(3, f), CX + dx * by * CX, CY + dy * by * CX)


@clip("ripple", 30)
def _(f):
    dx, dy = GX - CX, GY - CY
    far = np.hypot(dx, dy) + 1e-3
    edge = (f % 45) * 13
    wave = 26 * np.sin((far - edge) / 15) * np.exp(-(((far - edge) / 62) ** 2))
    return warp(still(0, f), GX + dx / far * wave, GY + dy / far * wave)


@clip("wave-warp", 40)
def _(f):
    return warp(still(1, f), GX + 21 * np.sin(GY / 31 + f / 4), GY)


@clip("heat-haze", 40)
def _(f):
    high = np.clip(GY / H, 0, 1) ** 1.2
    drift = warp(noise(61, 13), GX, (GY + f * 7) % H)
    return warp(still(1, f), GX + (drift - 0.5) * 24 * high, GY + (drift - 0.5) * 10 * high)


@clip("kaleidoscope", 45)
def _(f):
    dx, dy = GX - CX, GY - CY
    far, angle = np.hypot(dx, dy), np.arctan2(dy, dx) + f / 90 * 2 * PI / 3
    part = 2 * PI / 6
    angle = np.abs((angle % part) - part / 2)
    return warp(still(0, f), 330 + 0.8 * far * np.cos(angle + 1.9), 215 + 0.8 * far * np.sin(angle + 1.9))


@clip("mirror", 45)
def _(f):
    p = scene(3).draw(f / FPS, 95 * math.sin(f / 90 * 2 * PI) + 30, 0, 1.15)
    return np.where((GX < CX)[:, :, None], p, p[:, ::-1])


@clip("pixel-sort", 50)
def _(f):
    k = 0.5 - 0.5 * math.cos(f / 90 * 2 * PI)
    p = still(0, f).copy()
    g = light_of(p)
    limit = 250 - 205 * k
    for x in range(0, W):
        column = g[:, x]
        where = np.flatnonzero(column > limit)
        if len(where) < 8:
            continue
        for run in np.split(where, np.flatnonzero(np.diff(where) > 3) + 1):
            if len(run) > 8:
                part = p[run[0] : run[-1] + 1, x]
                p[run[0] : run[-1] + 1, x] = part[np.argsort(part @ np.float32([0.3, 0.59, 0.11]))]
    return p


@clip("slit-scan", 45)
def _(f):
    picture = np.empty((H, W, 3), np.float32)
    for band in range(0, H, 3):
        time = f - 34 * band / H
        picture[band : band + 3] = swing(round(time * 5) / 5)[band : band + 3]
    return picture


@lru_cache(260)
def swing(time):
    return np.uint8(scene(2).draw(time / FPS, 88 * math.sin(time / 90 * 4 * PI), 0, 1.16))


@clip("echo-trails", 45)
def _(f):
    def who(time):
        t = time / FPS
        return scene(3).draw(t, 105 * math.sin(time / 90 * 2 * PI), 0, 1.03, only="figure")

    p = still(3, f)
    for k in range(6, 0, -1):
        ghost = who(f - k * 4)
        ghost[:, :, :3] = ghost[:, :, :3] * 0.55 + np.float32([190, 160, 110]) * ghost[:, :, 3:] / 255 * 0.45
        p = over(p, ghost * (0.13 + 0.08 * (6 - k)))
    return over(p, who(f))


@clip("glitch-slices", 40)
def _(f):
    p = still(1, f).copy()
    rng = np.random.default_rng(f // 2)
    if (f // 2) % 7 in (2, 3, 4):
        for _ in range(8):
            y, h = int(rng.integers(0, H - 20)), int(rng.integers(8, 60))
            p[y : y + h] = np.roll(p[y : y + h], int(rng.normal(0, 60)), 1)
        p = split(p, 7)
    return p


@clip("vhs", 45)
def _(f):
    return tape(still(2, f), f)


@clip("halftone", 45)
def _(f):
    return dots(still(0, f // 3 * 3), 10)


@clip("outline-drawing", 45)
def _(f):
    line = np.clip(edges(still(1, f // 3 * 3)) * 1.5 - 14, 0, 255)[:, :, None] / 255
    return mix(np.float32([12, 11, 17]), np.float32([236, 214, 200]), line)


@clip("blur-pulse", 30)
def _(f):
    return soft(still(3, f), 17 * math.exp(-(f % 30) / 7))


@clip("directional-blur", 30)
def _(f):
    return line_blur(still(2, f), 120 * math.exp(-(f % 30) / 6), 0)


@clip("zoom-blur", 30)
def _(f):
    return zoom_blur(still(0, f), 0.62 * math.exp(-(f % 30) / 7), 20)


@clip("spin-blur", 30)
def _(f):
    return spin_blur(still(1, f), 1.0 * math.exp(-(f % 30) / 7), 26)


@clip("tile-repeat", 45)
def _(f):
    k = 1 + 2 * inout(0.5 - 0.5 * math.cos(f / 90 * 2 * PI))
    x, y = (GX - CX) * k + CX + f * 3, (GY - CY) * k + CY
    x, y = x % (2 * W), y % (2 * H)
    return warp(still(0, f), np.where(x < W, x, 2 * W - 1 - x), np.where(y < H, y, 2 * H - 1 - y))


@clip("low-frame-rate", 45)
def _(f):
    f = f // 5 * 5
    return scene(3).draw(f / FPS * 2, 74 * math.sin(f / 90 * 2 * PI), 0, 1.13)


@clip("closing-bars", 45)
def _(f):
    p = still(0, f).copy()
    k = int(112 * inout(span(f, 14, 36)) * (1 - inout(span(f, 70, 88))))
    if k:
        p[:k], p[H - k :] = 6, 6
    return p


@clip("picture-in-frame", 48)
def _(f):
    k = inout(span(f, 14, 34)) * (1 - inout(span(f, 72, 89)))
    p = still(1, f)
    size = 1 - 0.36 * k
    w, h = int(W * size), int(H * size)
    base = soft(p, 22) * (1 - 0.5 * k)
    base[(H - h) // 2 : (H - h) // 2 + h, (W - w) // 2 : (W - w) // 2 + w] = cv2.resize(p, (w, h), interpolation=cv2.INTER_AREA)
    return base


# Text


@clip("typewriter-text", 50)
def _(f):
    p, text = dark(0, f), "midnight"
    shown = int(span(f, 12, 60) * len(text) + 0.001)
    for n, (art, x) in enumerate(letters(text, 84)):
        if n < shown:
            p = paste(p, art, x, CY)
    at = letters(text, 84)[min(shown, len(text) - 1)][1] + (26 if shown == len(text) else -14)
    if (f // 8) % 2 == 0 or 12 < f < 60:
        cv2.rectangle(p, (int(at), int(CY - 40)), (int(at) + 4, int(CY + 34)), (236, 226, 214), -1)
    return p


@clip("bouncing-title", 24)
def _(f):
    k = f - 12
    size = 0 if k < 0 else 1 - math.exp(-k / 6) * math.cos(k / 2.6)
    return paste(dark(1, f), word("boom", 150), CX, CY, max(0.001, size))


@clip("letters-rise", 24)
def _(f):
    p = dark(2, f)
    for n, (art, x) in enumerate(letters("rising", 120)):
        t = out(span(f, 10 + n * 4, 26 + n * 4))
        if t > 0:
            line = paste(np.zeros_like(p), art, x, CY + 120 * (1 - t))
            keep = np.float32((GY > CY - 72) & (GY < CY + 66))
            p = paste_masked(p, art, x, CY + 120 * (1 - t), keep)
    return p


def paste_masked(p, art, x, y, keep):
    now = paste(np.dstack([np.zeros((H, W, 3), np.float32)]), art, x, y)
    cover = paste(np.zeros((H, W, 3), np.float32), np.dstack([np.repeat(art[:, :, 3:], 3, 2), art[:, :, 3:]]), x, y)[:, :, :1] / 255
    cover = cover * keep[:, :, None]
    return p * (1 - cover) + now * keep[:, :, None]


@clip("blur-in-text", 26)
def _(f):
    t = out(span(f, 10, 44)) * (1 - span(f, 78, 89))
    art = word("softly", 124)
    blurred = np.dstack([soft(art[:, :, k], 22 * (1 - t)) for k in range(4)])
    return paste(dark(3, f), blurred, CX, CY, 1.14 - 0.14 * t, alpha=t)


@clip("echo-text", 40)
def _(f):
    p = dark(0, f)
    k = 0.5 - 0.5 * math.cos(span(f, 8, 82) * 2 * PI)
    for n in range(3, 0, -1):
        for side in (-1, 1):
            p = paste(p, word("again", 128, "#d9c7dd", outline=True), CX, CY + side * n * 84 * k, alpha=1 - n * 0.22)
    return paste(p, word("again", 128), CX, CY)


@clip("glitch-text", 33)
def _(f):
    layer_ = paste(np.zeros((H, W, 3), np.float32), word("error", 138), CX, CY)
    on = (f // 2) % 8 in (1, 2, 4)
    if on:
        rng = np.random.default_rng(f // 2)
        for _ in range(7):
            y, h = int(rng.integers(220, 370)), int(rng.integers(5, 30))
            layer_[y : y + h] = np.roll(layer_[y : y + h], int(rng.normal(0, 34)), 1)
        layer_ = split(layer_, 9)
    return np.maximum(dark(1, f), layer_)


@clip("tracking-text", 50)
def _(f):
    t, p = out(span(f, 6, 80)), dark(2, f)
    for art, x in letters("wide", 92):
        p = paste(p, art, CX + (x - CX) * (0.75 + 1.05 * t), CY, alpha=clamp(span(f, 6, 24)))
    return p


@clip("wave-text", 45)
def _(f):
    p = dark(3, f)
    for n, (art, x) in enumerate(letters("floating", 88)):
        p = paste(p, art, x, CY + 30 * math.sin(f / 90 * 4 * PI - n * 0.7), 1, 0.1 * math.cos(f / 90 * 4 * PI - n * 0.7))
    return p


@clip("neon-flicker", 50)
def _(f):
    on = 1.0 if f > 40 else (0.9 if f in (12, 13, 14, 24, 25, 26, 27, 35, 36, 37) else 0.1)
    tube = paste(np.zeros((H, W, 3), np.float32), word("open", 156, "#ffd9e4", outline=True), CX, CY)
    light = soft(tube, 5) * np.float32([2.2, 1.1, 1.7]) + soft(tube, 24) * np.float32([5.5, 1.6, 3.2])
    return dark(0, f) * 0.7 + (tube * 1.2 + light) * on


@clip("masked-reveal", 30)
def _(f):
    t = inout(span(f, 10, 34)) * (1 - inout(span(f, 70, 88)))
    p = paste_masked(dark(1, f), word("reveal", 118), CX, CY + 104 * (1 - t), np.float32(GY < CY + 54))
    half = int(210 * inout(span(f, 2, 18)) * (1 - inout(span(f, 80, 89))))
    cv2.line(p, (int(CX) - half, int(CY) + 58), (int(CX) + half, int(CY) + 58), (236, 226, 214), 3, cv2.LINE_AA)
    return p


@clip("word-on-beat", 38)
def _(f):
    words = ["cut", "to", "the", "beat"]
    n = (f // 11) % 4
    k = math.exp(-(f % 11) / 3)
    light = np.full((H, W, 3), (232, 222, 214), np.float32) if n % 2 else dark(2, f) * 0.5
    return paste(light, word(words[n], 180, "#15121c" if n % 2 else "#f1ece4"), CX, CY, 1 + 0.35 * k)


@clip("picture-in-text", 50)
def _(f):
    k = 1 + 34 * inout(span(f, 50, 84)) ** 3
    cover = paste(np.zeros((H, W, 3), np.float32), word("city", 210, "#ffffff"), CX, CY, k)[:, :, :1] / 255
    cover = np.maximum(cover, span(f, 80, 87))
    return still(2, f) * 1.3 * cover + np.float32([9, 8, 12]) * (1 - cover)


@clip("outline-to-fill", 40)
def _(f):
    line = CX + 240 - 480 * (1 - inout(span(f, 18, 62)))
    p = paste(dark(3, f), word("filled", 132, outline=True), CX, CY)
    return paste_masked(p, word("filled", 132), CX, CY, np.float32(GX < line))


# One-framers


@one_framer("invert-one-framer", 0)
def _(p, f, n):
    return 255 - p


@one_framer("white-one-framer", 1)
def _(p, f, n):
    return np.full_like(p, 250)


@one_framer("black-one-framer", 3)
def _(p, f, n):
    return np.zeros_like(p)


@one_framer("threshold-one-framer", 2)
def _(p, f, n):
    return np.repeat(np.float32(light_of(soft(p, 1)) > 96)[:, :, None] * 240, 3, 2)


@one_framer("red-one-framer", 3)
def _(p, f, n):
    return mix(np.float32([26, 2, 8]), np.float32([226, 52, 62]), np.clip(light_of(p) / 205, 0, 1)[:, :, None])


@one_framer("outline-one-framer", 0)
def _(p, f, n):
    return np.repeat(np.clip(edges(p) * 1.9 - 18, 0, 255)[:, :, None], 3, 2)


@one_framer("cutout-one-framer", 1)
def _(p, f, n):
    who = person(1, f)
    color = [(214, 96, 92), (236, 226, 214), (120, 160, 168), (20, 16, 24), (220, 176, 120)][n]
    white = np.dstack([np.repeat(who[:, :, 3:], 3, 2) * (0.08 if n != 3 else 0.95), who[:, :, 3:]])
    return over(np.full_like(p, color), white)


@one_framer("mirror-one-framer", 2)
def _(p, f, n):
    return np.where((GX < CX)[:, :, None], p[:, ::-1], p) if n % 2 else np.where((GY < CY)[:, :, None], p, p[::-1])


@one_framer("wave-one-framer", 1)
def _(p, f, n):
    return split(warp(p, GX + 46 * np.sin(GY / (22 + 6 * n) + n), GY), 6)


@one_framer("zoomed-one-framer", 3)
def _(p, f, n):
    return zoom_blur(move(p, [0, 60, -70, 20, 0][n], [110, 60, 100, 170, 90][n], 2.5), 0.12)


@one_framer("mosaic-one-framer", 0)
def _(p, f, n):
    return blocks(p, [30, 48, 24, 60, 40][n])


@one_framer("rgb-one-framer", 2)
def _(p, f, n):
    return split(p, [26, -32, 20, 0, 38][n], [0, 6, 18, 30, -10][n])


@one_framer("blur-one-framer", 1)
def _(p, f, n):
    return line_blur(p, 190, [0, PI / 2, 0.6, 0, 2.3][n])


@one_framer("tape-one-framer", 3)
def _(p, f, n):
    return tape(p, f * 7, 3.4)


@one_framer("halftone-one-framer", 2)
def _(p, f, n):
    return dots(p, 11, 0.4 + n * 0.3, *[((24, 18, 34), (240, 214, 200)), ((90, 30, 44), (238, 226, 210))][n % 2])


@one_framer("displace-one-framer", 0)
def _(p, f, n):
    field = np.round(noise(70 + n, 8) * 6) / 6
    return warp(p, GX + (field - 0.5) * 360, GY + (np.round(noise(80 + n, 8) * 6) / 6 - 0.5) * 150, near=True)


@one_framer("other-shot-one-framer", 0)
def _(p, f, n):
    return hue(still(1 + n % 3, f + 20), 0, 1.3)


@one_framer("scribble-one-framer", 1)
def _(p, f, n):
    rng = random.Random(n)
    p = gray(p) * 0.35
    who = np.uint8(person(1, f)[:, :, 3] > 128)
    for k in range(3):
        for line in cv2.findContours(who, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0]:
            points = line[::7, 0, :] + np.array([[rng.uniform(-5, 5), rng.uniform(-5, 5)] for _ in line[::7]])
            cv2.polylines(p, [np.int32(points)], True, (244, 238, 228), 2, cv2.LINE_AA)
    for _ in range(7):
        x, y = rng.uniform(0, W), rng.uniform(0, H)
        cv2.line(p, (int(x), int(y)), (int(x + rng.uniform(-70, 70)), int(y + rng.uniform(-70, 70))), (226, 96, 92), 3, cv2.LINE_AA)
    return p


@one_framer("negative-space-one-framer", 3)
def _(p, f, n):
    who = person(3, f)[:, :, 3:] / 255
    return mix(np.zeros_like(p), ramp(light_of(still(1, f)) / 255 * 0.5 + 0.2), who if n % 2 == 0 else 1 - who)


# Writing ---------------------------------------------------------------------------------------


def save(slug):
    make, poster = CLIPS[slug]
    path = OUT / f"{slug}.mp4"
    # A keyframe every second. The clips are short, so stepping through frames stays quick.
    command = (
        f"ffmpeg -v error -y -f rawvideo -pix_fmt rgb24 -s {W}x{H} -r {FPS} -i - -c:v libx264 -preset veryfast "
        "-crf 31 -g 30 -bf 0 -pix_fmt yuv420p -movflags +faststart -an"
    ).split()
    writer = subprocess.Popen([*command, str(path)], stdin=subprocess.PIPE)
    for f in range(COUNT):
        picture = np.uint8(np.clip(make(f), 0, 255))
        if f == poster:
            cv2.imwrite(str(OUT / f"{slug}.jpg"), picture[:, :, ::-1], [cv2.IMWRITE_JPEG_QUALITY, 72])
        writer.stdin.write(picture.tobytes())
    writer.stdin.close()
    if writer.wait() != 0:
        raise SystemExit(f"FFmpeg could not write {path}")


def main():
    wanted = sys.argv[1:] or [effect["slug"] for effect in json.loads(CATALOG.read_text())]
    missing = [slug for slug in wanted if slug not in CLIPS]
    if missing:
        raise SystemExit(f"No drawing for {', '.join(missing)}")
    OUT.mkdir(parents=True, exist_ok=True)
    for slug in wanted:
        save(slug)
        print(slug)


if __name__ == "__main__":
    main()
