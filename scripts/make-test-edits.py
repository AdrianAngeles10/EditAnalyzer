#!/usr/bin/env python3
"""Makes short test edits in popular styles, with a list of what is in each one and when.

They are for testing the effect detection. All artwork is drawn here, so no footage from anyone else
is involved. The "tune" clips are for adjusting the detection and the "check" clips are for measuring
it. They use different artwork, timing and strength.

Needs Python 3 with numpy, opencv-python and cairocffi, and FFmpeg.
Usage: python3 scripts/make-test-edits.py [output folder]
"""
import json
import math
import random
import subprocess
import sys
from pathlib import Path

import cairocffi as cairo
import cv2
import numpy as np

W, H = 540, 960
ART_W, ART_H = 810, 1440
BASE = 0.76  # Shows a little less than the whole picture, so that shakes have room.
FONT = "DejaVu Sans"

PALETTES = {
    "dusk": ["#1b1035", "#5b2a86", "#e0528a", "#ffb45e", "#0d0a1f", "#ffe9c9"],
    "sea": ["#06283d", "#1363a0", "#47b5c4", "#dff6ff", "#041520", "#ffd166"],
    "fire": ["#1a0505", "#7a1414", "#e2572b", "#ffd05a", "#0c0202", "#fff1d6"],
    "forest": ["#0b1f1a", "#1f5c45", "#7bb661", "#f3e9a6", "#050f0c", "#f28f3b"],
    "night": ["#070b1c", "#1c2a5e", "#6b7fd7", "#d6e0ff", "#02040c", "#f7f3a1"],
    "candy": ["#ff9ecb", "#ffc6de", "#b8e6ff", "#fff5b8", "#c04a8b", "#ffffff"],
    "mint": ["#a8edd0", "#d9fff0", "#ffc9e3", "#fff2c2", "#3f8f83", "#ffffff"],
    "mono": ["#101010", "#3a3a3a", "#8c8c8c", "#efefef", "#000000", "#ff3b30"],
}


def rgb(color):
    return tuple(int(color[i : i + 2], 16) / 255 for i in (1, 3, 5))


# Artwork ---------------------------------------------------------------------------------------


def canvas(width, height):
    surface = cairo.ImageSurface(cairo.FORMAT_ARGB32, width, height)
    return surface, cairo.Context(surface)


def pixels(surface):
    """Premultiplied RGBA."""
    data = np.frombuffer(surface.get_data(), np.uint8).reshape(surface.get_height(), -1, 4)
    return data[:, : surface.get_width(), [2, 1, 0, 3]].copy()


def background(c, p):
    sky = cairo.LinearGradient(0, 0, 0, ART_H)
    for stop, color in ((0, p[0]), (0.45, p[1]), (0.75, p[2]), (1, p[3])):
        sky.add_color_stop_rgb(stop, *rgb(color))
    c.set_source(sky)
    c.paint()


def figure(c, rng, p, x, base, size):
    """An original hooded figure with a scarf in the wind."""
    c.save()
    c.translate(x, base)
    c.scale(size * rng.choice((-1, 1)), size)
    c.set_source_rgb(*rgb(p[4]))
    c.move_to(-95, 0)
    c.curve_to(-105, -170, -70, -260, -40, -300)
    c.curve_to(-75, -345, -60, -430, 0, -440)
    c.curve_to(60, -430, 75, -345, 40, -300)
    c.curve_to(70, -260, 105, -170, 95, 0)
    c.close_path()
    c.fill()
    c.set_source_rgb(*rgb(p[1]))
    c.arc(6, -362, 40, 0, 2 * math.pi)
    c.fill()
    c.set_source_rgb(*rgb(p[5]))
    for eye in (-9, 21):
        c.save()
        c.translate(eye, -365)
        c.scale(1, 0.5)
        c.arc(0, 0, 8, 0, 2 * math.pi)
        c.restore()
        c.fill()
    c.set_source_rgb(*rgb(p[2]))
    c.move_to(-46, -300)
    c.curve_to(0, -270, 30, -280, 48, -305)
    c.curve_to(120, -330, 190, -260, 270, -310)
    c.curve_to(200, -230, 120, -270, 60, -262)
    c.curve_to(20, -240, -30, -250, -46, -300)
    c.fill()
    c.restore()


def city(c, rng, p):
    background(c, p)
    c.set_source_rgba(*rgb(p[5]), 0.95)
    c.arc(rng.uniform(200, 610), rng.uniform(380, 560), rng.uniform(90, 160), 0, 2 * math.pi)
    c.fill()
    for layer, shade in enumerate((0.45, 0.75, 1)):
        x = -20
        while x < ART_W:
            width = rng.uniform(60, 130)
            top = ART_H - rng.uniform(420, 820) + layer * 170
            c.set_source_rgba(*rgb(p[4]), shade)
            c.rectangle(x, top, width, ART_H)
            c.fill()
            c.set_source_rgba(*rgb(p[3]), 0.25 + 0.25 * layer)
            for wy in range(int(top) + 18, ART_H - 40, 30):
                for wx in range(int(x) + 10, int(x + width) - 14, 22):
                    if rng.random() < 0.35:
                        c.rectangle(wx, wy, 9, 14)
            c.fill()
            x += width + rng.uniform(-6, 12)
    figure(c, rng, p, rng.uniform(280, 530), ART_H - 40, rng.uniform(1.4, 1.9))


def hills(c, rng, p):
    background(c, p)
    c.set_source_rgba(*rgb(p[5]), 0.8)
    for _ in range(120):
        c.arc(rng.uniform(0, ART_W), rng.uniform(0, 700), rng.uniform(1, 3.5), 0, 2 * math.pi)
        c.fill()
    for layer in range(5):
        y = 620 + layer * 150
        c.set_source_rgba(*rgb(p[4] if layer > 2 else p[1]), 0.35 + layer * 0.16)
        c.move_to(0, ART_H)
        c.line_to(0, y)
        x = 0
        while x < ART_W:
            x += rng.uniform(40, 110)
            c.line_to(x, y + rng.uniform(-110, 70))
        c.line_to(ART_W, ART_H)
        c.fill()
    c.set_source_rgb(*rgb(p[4]))
    for _ in range(26):
        x, y, s = rng.uniform(0, ART_W), rng.uniform(1100, ART_H), rng.uniform(50, 120)
        for k in range(3):
            c.move_to(x - s * 0.4, y - k * s * 0.35)
            c.line_to(x + s * 0.4, y - k * s * 0.35)
            c.line_to(x, y - s * 0.75 - k * s * 0.35)
            c.fill()
    figure(c, rng, p, rng.uniform(260, 550), ART_H - 120, rng.uniform(1.1, 1.6))


def shapes(c, rng, p):
    c.set_source_rgb(*rgb(p[0]))
    c.paint()
    c.set_source_rgba(*rgb(p[2]), 0.55)
    for y in range(20, ART_H, 45):
        for x in range(20, ART_W, 45):
            c.arc(x, y, 5, 0, 2 * math.pi)
            c.fill()
    for _ in range(16):
        c.save()
        c.translate(rng.uniform(0, ART_W), rng.uniform(0, ART_H))
        c.rotate(rng.uniform(0, math.pi))
        c.set_source_rgb(*rgb(rng.choice(p[1:4])))
        size = rng.uniform(60, 190)
        kind = rng.randrange(4)
        if kind == 0:
            c.arc(0, 0, size * 0.6, 0, 2 * math.pi)
            c.fill()
        elif kind == 1:
            c.rectangle(-size / 2, -size / 2, size, size)
            c.fill()
        elif kind == 2:
            c.set_line_width(18)
            c.arc(0, 0, size * 0.6, 0, 2 * math.pi)
            c.stroke()
        else:
            c.set_line_width(14)
            for k in range(4):
                c.move_to(-size, k * 32)
                c.line_to(size, k * 32)
            c.stroke()
        c.restore()
    figure(c, rng, p, ART_W / 2, ART_H - 160, 1.9)


def make_art(rng, palette, kinds=(city, hills)):
    surface, c = canvas(ART_W, ART_H)
    rng.choice(kinds)(c, rng, PALETTES[palette])
    return pixels(surface)[:, :, :3]


def make_text(word, color, size, outline=None):
    surface, c = canvas(ART_W, 300)
    c.select_font_face(FONT, cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)
    c.set_font_size(size)
    left, top, width, height = c.text_extents(word)[:4]
    if width > W * 0.88:
        c.set_font_size(size * W * 0.88 / width)
        left, top, width, height = c.text_extents(word)[:4]
    c.move_to(ART_W / 2 - left - width / 2, 150 - top - height / 2)
    c.text_path(word)
    if outline:
        c.set_source_rgb(*rgb(outline))
        c.set_line_width(14)
        c.set_line_join(cairo.LINE_JOIN_ROUND)
        c.stroke_preserve()
    c.set_source_rgb(*rgb(color))
    c.fill()
    return pixels(surface)


def make_sticker(kind, color, size=90):
    surface, c = canvas(size, size)
    c.translate(size / 2, size / 2)
    c.scale(size / 100, size / 100)
    if kind == "heart":
        c.move_to(0, 38)
        c.curve_to(-62, -8, -34, -50, 0, -20)
        c.curve_to(34, -50, 62, -8, 0, 38)
    else:
        for k in range(8):
            radius = 42 if k % 2 == 0 else 12
            angle = k * math.pi / 4
            c.line_to(radius * math.sin(angle), -radius * math.cos(angle))
        c.close_path()
    c.set_source_rgb(1, 1, 1)
    c.set_line_width(8)
    c.set_line_join(cairo.LINE_JOIN_ROUND)
    c.stroke_preserve()
    c.set_source_rgb(*rgb(color))
    c.fill()
    return pixels(surface)


# Drawing a frame -------------------------------------------------------------------------------


def matrix(width, height, x, y, scale, angle):
    cos, sin = scale * math.cos(angle), scale * math.sin(angle)
    return np.float32(
        [
            [cos, -sin, x - cos * width / 2 + sin * height / 2],
            [sin, cos, y - sin * width / 2 - cos * height / 2],
        ]
    )


def view(art, move):
    x, y, scale, angle = move
    place = matrix(ART_W, ART_H, W / 2 + x, H / 2 + y, BASE * scale, angle)
    return cv2.warpAffine(art, place, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT_101)


def paste(frame, layer, x, y, scale=1.0, angle=0.0, alpha=1.0):
    h, w = layer.shape[:2]
    warped = cv2.warpAffine(layer, matrix(w, h, x, y, scale, angle), (W, H), flags=cv2.INTER_LINEAR)
    if alpha < 1:
        warped = cv2.convertScaleAbs(warped, alpha=alpha)
    keep = cv2.cvtColor(cv2.bitwise_not(warped[:, :, 3]), cv2.COLOR_GRAY2RGB)
    return cv2.add(cv2.multiply(frame, keep, scale=1 / 255), warped[:, :, :3])


def screen(frame, light):
    return cv2.bitwise_not(cv2.multiply(cv2.bitwise_not(frame), cv2.bitwise_not(light), scale=1 / 255))


def ease_out(t):
    return 1 - (1 - min(max(t, 0), 1)) ** 3


def ease_both(t):
    t = min(max(t, 0), 1)
    return t * t * t * (t * (6 * t - 15) + 10)


# Edits -----------------------------------------------------------------------------------------


class Edit:
    """Shots on a timeline. Every effect that is added also writes down when it happens."""

    def __init__(self, name, fps, seconds, rng):
        self.name, self.fps, self.rng = name, fps, rng
        self.count = round(fps * seconds)
        self.shots, self.moves, self.layers = [], [], []
        self.full, self.white, self.labels = {}, {}, []

    def label(self, kind, start, end):
        self.labels.append(
            {
                "type": kind,
                "startMs": math.floor(start * 1000 / self.fps),
                "endMs": math.floor(min(end, self.count) * 1000 / self.fps),
            }
        )

    def frames(self, seconds):
        return max(1, round(seconds * self.fps))

    def shot(self, start, art, cut=True):
        self.shots.append((start, art))
        if cut and start > 0:
            self.label("CUT", start, start + 1)

    def move(self, start, end, change):
        """change gets the frame and returns what to add to x, y and angle, and to multiply scale by."""
        self.moves.append((start, end, change))

    def shake(self, start, length, strength):
        rng, end = self.rng, min(start + length, self.count)
        step = max(1, round(self.fps / 30))
        side = rng.choice((-1, 1))
        jumps = {}
        for k in range(length // step + 2):
            fade = 1 - 0.7 * k * step / length
            side = -side
            jumps[k] = (
                side * strength * fade * rng.uniform(0.7, 1.1),
                rng.uniform(-1, 1) * strength * fade * 0.9,
                rng.uniform(-1, 1) * 0.012,
            )
        self.move(start, end, lambda f: (*jumps[(f - start) // step][:2], 1, jumps[(f - start) // step][2]))
        self.label("SHAKE", start, end)

    def zoom(self, start, length, begin, finish, ease=ease_out):
        end = min(start + length, self.count)
        self.move(start, end, lambda f: (0, 0, begin + (finish - begin) * ease((f - start) / length), 0))
        self.label("ZOOM", start, end)

    def one_framer(self, frame, art):
        if frame >= self.count - 1:
            return
        self.full[frame] = art
        self.label("ONE_FRAMER", frame, frame + 1)

    def flash(self, start, length, peak=1.0):
        for k in range(length):
            if start + k < self.count:
                self.white[start + k] = peak * (1 - k / length)
        self.label("FLASH", start, min(start + length, self.count))

    def layer(self, draw):
        self.layers.append(draw)

    def where(self, f):
        x = y = angle = 0.0
        scale = 1.0
        for start, end, change in self.moves:
            if start <= f < end:
                dx, dy, by, turn = change(f)
                x, y, scale, angle = x + dx, y + dy, scale * by, angle + turn
        return x, y, scale, angle

    def frame(self, f):
        if f in self.full:
            picture = cv2.resize(self.full[f], (W, H), interpolation=cv2.INTER_AREA)
        else:
            art = [art for start, art in self.shots if start <= f][-1]
            picture = view(art, self.where(f))
        for draw in self.layers:
            picture = draw(picture, f)
        if f in self.white:
            white = np.full_like(picture, 255)
            picture = cv2.addWeighted(white, self.white[f], picture, 1 - self.white[f], 0)
        return picture

    def truth(self):
        """Where the picture really is in each frame, as parts of the width, to check the measuring."""
        return {
            "motion": [
                [round(x / W, 5), round(y / W, 5), round(scale, 5), round(angle, 5)]
                for x, y, scale, angle in map(self.where, range(self.count))
            ]
        }

    def save(self, folder):
        path = folder / f"{self.name}.mp4"
        height, width = self.frame(0).shape[:2]
        command = (
            f"ffmpeg -v error -y -f rawvideo -pix_fmt rgb24 -s {width}x{height} -r {self.fps} -i - "
            "-c:v libx264 -preset veryfast -crf 26 -pix_fmt yuv420p -movflags +faststart"
        ).split()
        writer = subprocess.Popen([*command, str(path)], stdin=subprocess.PIPE)
        for f in range(self.count):
            writer.stdin.write(self.frame(f).tobytes())
        writer.stdin.close()
        if writer.wait() != 0:
            raise SystemExit(f"FFmpeg could not write {path}")
        self.labels.sort(key=lambda item: (item["startMs"], item["type"]))
        return {"file": path.name, "effects": self.labels, **self.truth()}


def spin(edit, start, length, turn):
    edit.move(start, start + length, lambda f: (0, 0, 1, turn * (1 - ease_out((f - start) / length))))
    edit.label("SPIN", start, start + length)


def slide(edit, start, length, dx, dy, next_art):
    """One smooth push across two pictures, with the cut hidden in the fastest moment."""
    middle = start + length // 2

    def change(f):
        part = ease_both((f - start) / length)
        part = part if f < middle else part - 1
        return dx * part, dy * part, 1, 0

    edit.move(start, start + length, change)
    edit.shot(middle, next_art)
    edit.label("SLIDE", start, start + length)


def jugg(name, rng):
    edit = Edit(name, 30, 7, rng)
    palettes = rng.sample(["dusk", "fire", "night", "sea"], 3)
    beat = edit.frames(rng.uniform(0.55, 0.75))
    start = 0
    while start < edit.count - 8:
        edit.shot(start, make_art(rng, rng.choice(palettes)))
        kind = rng.choice(("shake", "zoom", "both", "flash"))
        if kind in ("shake", "both"):
            edit.shake(start + (0 if kind == "shake" else 6), rng.randint(9, 13), rng.uniform(16, 34))
        if kind in ("zoom", "both"):
            edit.zoom(start, 6 if kind == "both" else 9, rng.uniform(1.25, 1.5), 1)
        if kind == "flash":
            edit.flash(start, rng.randint(3, 5))
        if rng.random() < 0.6 and beat > 16:
            edit.one_framer(start + rng.randint(14, beat - 2), make_art(rng, "mono", (shapes, city)))
        start += beat
    return edit


def flow(name, rng):
    edit = Edit(name, 60, 7, rng)
    palettes = ["sea", "night", "dusk", "forest"]
    edit.shot(0, make_art(rng, rng.choice(palettes)))
    start = edit.frames(0.6)
    while start < edit.count - 80:
        length = edit.frames(rng.uniform(0.6, 0.9))
        kind = rng.choice(("slide", "slide", "zoom", "spin"))
        if kind == "slide":
            dx, dy = rng.choice(((W, 0), (-W, 0), (0, H * 0.7), (0, -H * 0.7)))
            slide(edit, start, length, dx, dy, make_art(rng, rng.choice(palettes)))
        elif kind == "zoom":
            edit.zoom(start, length, 1, rng.uniform(1.3, 1.6), lambda t: math.sin(math.pi * ease_both(t)))
        else:
            edit.shot(start, make_art(rng, rng.choice(palettes)))
            spin(edit, start, length, rng.choice((-1, 1)) * rng.uniform(0.5, 0.9))
        start += length + edit.frames(rng.uniform(0.3, 0.6))
    return edit


def mograph(name, rng):
    edit = Edit(name, 30, 7, rng)
    beat = edit.frames(rng.uniform(0.9, 1.2))
    for start in range(0, edit.count - 10, beat):
        palette = rng.choice(["mono", "candy", "sea", "fire"])
        edit.shot(start, make_art(rng, palette, (shapes,)))
        if rng.random() < 0.6:
            edit.zoom(start, rng.randint(9, 14), rng.uniform(1.25, 1.45), 1)
        color = tuple(int(v * 255) for v in rgb(PALETTES[palette][5]))
        x, y = rng.randint(120, W - 120), rng.randint(250, H - 250)

        def rings(frame, f, start=start, color=color, x=x, y=y):
            part = (f - start - 8) / 14
            if 0 <= part < 1:
                for k in range(2):
                    size = int(280 * ease_out(part) * (1 - 0.3 * k))
                    cv2.circle(frame, (x, y), size, color, max(1, int(26 * (1 - part))), cv2.LINE_AA)
            return frame

        edit.layer(rings)
    return edit


def typography(name, rng):
    edit = Edit(name, 30, 7, rng)
    words = "MOVE FAST THEN SLOW DOWN AND BREATHE KEEP GOING UNTIL IT FEELS RIGHT".split()
    first = rng.randrange(4)
    beat = edit.frames(rng.uniform(0.38, 0.5))
    edit.shot(0, make_art(rng, "mono"))
    half = beat * (edit.count // beat // 2)
    edit.shot(half, make_art(rng, rng.choice(["fire", "night"])))
    for n, start in enumerate(range(0, edit.count, beat)):
        text = make_text(words[(first + n) % len(words)], rng.choice(["#ffffff", "#ffd05a", "#ff3b30"]), 150)
        y, tilt = H / 2 + rng.uniform(-150, 150), rng.uniform(-0.08, 0.08)

        def show(frame, f, start=start, text=text, y=y, tilt=tilt):
            if not start <= f < start + beat:
                return frame
            return paste(frame, text, W / 2, y, 1 + 0.5 * (1 - ease_out((f - start) / 6)), tilt)

        edit.layer(show)
    return edit


def candy(name, rng):
    edit = Edit(name, 30, 7, rng)
    beat = edit.frames(rng.uniform(0.85, 1.1))
    stickers = [make_sticker(k, c) for k in ("heart", "star") for c in ("#ff5fa2", "#7ac8ff", "#ffd84d")]
    spots = [
        (rng.choice(stickers), rng.uniform(0, W), rng.uniform(0, H), rng.uniform(0.4, 1), rng.uniform(0, 6))
        for _ in range(16)
    ]
    for start in range(0, edit.count - 10, beat):
        edit.shot(start, make_art(rng, rng.choice(["candy", "mint"]), (shapes, hills, city)))
        if rng.random() < 0.65:
            edit.zoom(start + 4, 12, 1, rng.uniform(1.14, 1.25), lambda t: math.sin(math.pi * t))

    def sprinkle(frame, f):
        for sticker, x, y, size, phase in spots:
            beating = 0.75 + 0.25 * math.sin(f / edit.fps * 5 + phase)
            rise = (y - f * 1.6) % (H + 100) - 50
            frame = paste(frame, sticker, x + 12 * math.sin(f / 14 + phase), rise, size * beating, phase / 9)
        return frame

    edit.layer(sprinkle)
    word = make_text(rng.choice(["so sweet", "cutie", "sugar rush"]), "#ff5fa2", 90, "#ffffff")
    edit.layer(lambda frame, f: paste(frame, word, W / 2, H * 0.82 + 8 * math.sin(f / 5)))
    edit.label("OVERLAY", 0, edit.count)
    return edit


def overlay(name, rng):
    edit = Edit(name, 30, 7, rng)
    beat = edit.frames(rng.uniform(1.2, 1.6))
    for start in range(0, edit.count - 10, beat):
        edit.shot(start, make_art(rng, rng.choice(["dusk", "forest", "night"])))
        if start and rng.random() < 0.5:
            edit.flash(start, rng.randint(4, 7), 0.9)
    noise = np.random.default_rng(rng.randrange(10**6))
    grain = [noise.integers(0, 30, (H, W), np.uint8) for _ in range(8)]
    ys, xs = np.mgrid[0:H, 0:W].astype(np.float32)
    leak = np.exp(-(((xs - W * 0.5) / 105) ** 2 + ((ys - H * 0.4) / 420) ** 2))
    leak = (leak[:, :, None] * np.float32([255, 120, 50])).astype(np.uint8)

    def texture(frame, f):
        drift = np.float32([[1, 0, W * 0.6 * math.sin(f / 40)], [0, 1, 0]])
        frame = screen(frame, cv2.warpAffine(leak, drift, (W, H)))
        frame = cv2.add(frame, cv2.cvtColor(grain[f % 8], cv2.COLOR_GRAY2RGB))
        x = (f * 37) % W
        cv2.line(frame, (x, 0), (x + 3, H), (235, 230, 220), 1, cv2.LINE_AA)
        return frame

    edit.layer(texture)
    edit.label("OVERLAY", 0, edit.count)
    for _ in range(2):
        edit.one_framer(rng.randint(6, edit.count - 6), make_art(rng, "mono", (shapes,)))
    return edit


def plain(name, rng):
    """No effects at all: a slightly unsteady camera and someone walking past. Nothing should be found."""
    edit = Edit(name, 30, 6, rng)
    edit.shot(0, make_art(rng, rng.choice(["forest", "sea"])))
    a, b = rng.uniform(1.1, 1.7), rng.uniform(0.7, 1.3)
    edit.move(0, edit.count, lambda f: (5 * math.sin(f / 30 * a * 2), 4 * math.sin(f / 30 * b * 2), 1, 0))
    surface, c = canvas(400, 480)
    figure(c, rng, PALETTES["fire"], 200, 470, 0.9)
    person = pixels(surface)
    edit.layer(lambda frame, f: paste(frame, person, -100 + f * 4, H * 0.7 + 5 * abs(math.sin(f / 5))))
    return edit


CARD_W, CARD_H = 960, 840


class CardEdit(Edit):
    """Pictures that hang in the dark like cards and turn in 3D, as After Effects does with 3D layers."""

    def __init__(self, name, fps, seconds, rng):
        super().__init__(name, fps, seconds, rng)
        self.cards, self.black = [], set()

    def corners(self, card, f):
        x, y, scale, rx, ry, rz = card["pose"](f)
        (sa, ca), (sb, cb), (sc, cc) = [(math.sin(v), math.cos(v)) for v in (rx, ry, rz)]
        turn = (
            np.array([[1, 0, 0], [0, ca, -sa], [0, sa, ca]])
            @ np.array([[cb, 0, sb], [0, 1, 0], [-sb, 0, cb]])
            @ np.array([[cc, -sc, 0], [sc, cc, 0], [0, 0, 1]])
        )
        zoom = CARD_W * 50 / 36  # The default camera of After Effects.
        width, height = scale * CARD_W, scale * CARD_W * card["shape"]
        points = []
        for u, v in ((-0.5, -0.5), (0.5, -0.5), (0.5, 0.5), (-0.5, 0.5)):
            px, py, pz = turn @ (u * width, v * height, 0) + (x, y, 0)
            points.append((zoom * px / (zoom + pz), zoom * py / (zoom + pz)))
        return points

    def visible(self, f):
        return [] if f in self.black else [card for card in self.cards if card["start"] <= f < card["end"]]

    def frame(self, f):
        picture = np.zeros((CARD_H, CARD_W, 3), np.uint8)
        for card in self.visible(f):
            art = card["art"]
            h, w = art.shape[:2]
            total = np.zeros((CARD_H, CARD_W, 4), np.float32)
            layer = np.dstack([art, np.full((h, w), 255, np.uint8)])
            for part in (-0.25, 0, 0.25):  # A little motion blur.
                to = np.float32(self.corners(card, max(card["start"], f + part))) + (CARD_W / 2, CARD_H / 2)
                place = cv2.getPerspectiveTransform(np.float32([(0, 0), (w, 0), (w, h), (0, h)]), np.float32(to))
                total += cv2.warpPerspective(layer, place, (CARD_W, CARD_H), flags=cv2.INTER_AREA) / 3
            cover = total[:, :, 3:] / 255
            picture = np.uint8(np.clip(picture * (1 - cover) + total[:, :, :3], 0, 255))
        return picture

    def truth(self):
        return {
            "cards": [
                [
                    {
                        "corners": [round(v / CARD_W, 5) for point in self.corners(card, f) for v in point],
                        "turn": [round(math.degrees(v), 3) for v in card["pose"](f)[3:]],
                    }
                    for card in self.visible(f)
                ]
                for f in range(self.count)
            ]
        }


def cards(name, rng):
    edit = CardEdit(name, 30, 9, rng)
    start = 0

    def add(start, end, x, y, scale, shape, enter, leave, zoom):
        art = make_art(rng, rng.choice(["dusk", "fire", "night", "sea", "forest"]), (shapes, city, hills))
        cut = int(ART_W * shape)
        art = art[ART_H - cut : ART_H] if cut < ART_H else art
        light = rng.uniform(0.12, 0.8)
        art = np.uint8(np.minimum(art * light + rng.uniform(3, 6), 255))
        rest = [math.radians(rng.uniform(-a, a)) for a in (6, 14, 14)]
        drift = [math.radians(rng.uniform(-0.12, 0.12)) for _ in range(3)]
        long = rng.randint(5, 8)

        def pose(f):
            into = 1 - ease_out((f - start) / long)
            out = max(0, (f - (end - long)) / long) ** 2 if leave else 0
            rx, ry, rz = [r + d * (f - start) for r, d in zip(rest, drift)]
            return x, y, scale * (1 - zoom * into), rx, ry + enter * into + leave * out, rz

        edit.cards.append({"start": start, "end": end, "art": art, "shape": shape, "pose": pose})
        if zoom:
            edit.label("ZOOM", start, start + long)
        if enter:
            edit.label("TURN", start, start + long)
        if leave:
            edit.label("TURN", end - long, end)

    while start < edit.count - 20:
        end = min(edit.count, start + rng.randint(26, 40))
        swing = lambda: math.radians(rng.choice((-1, 1)) * rng.uniform(45, 75))
        kind = rng.choice(("one", "one", "side", "stack"))
        if start > 0:
            edit.label("CUT", start, start + 1)
        if kind == "one":
            leave = swing() if rng.random() < 0.5 else 0
            zoom = rng.uniform(0.25, 0.4) if rng.random() < 0.4 else 0
            enter = 0 if zoom else swing()
            add(start, end, rng.uniform(-60, 60), rng.uniform(-40, 40), rng.uniform(0.4, 0.7), rng.uniform(0.8, 1.0), enter, leave, zoom)
        else:
            gap, both = rng.uniform(0, 24), []
            for side in (-1, 1):
                size = rng.uniform(0.24, 0.28) if kind == "side" else 0.42
                shape = rng.uniform(1.4, 1.7) if kind == "side" else 0.85
                away = side * ((size * CARD_W if kind == "side" else size * CARD_W * shape) / 2 + gap / 2 + 14)
                both.append((away, 0, size, shape) if kind == "side" else (0, away, size, shape))
            enter = swing() if rng.random() < 0.6 else 0
            mark = len(edit.labels)
            for x, y, size, shape in both:
                add(start, end, x, y, size, shape, enter, 0, 0)
            if enter:
                edit.labels.pop(mark)  # Both turn together, so it counts once.
            edit.label("PAIR", start, end)
        if rng.random() < 0.5:
            at = start + rng.randint(13, end - start - 9)
            length = rng.randint(1, 2)
            edit.black.update(range(at, at + length))
            edit.label("BLACK", at, at + length)
        start = end
        if rng.random() < 0.5 and start < edit.count - 25:
            length = rng.randint(1, 3)
            edit.black.update(range(start, start + length))
            edit.label("BLACK", start, start + length)
            start += length
    if start < edit.count:
        edit.count = start
    return edit


# Effects that change how the picture looks -------------------------------------------------------


def directional(picture, length, angle):
    size = max(3, int(length)) | 1
    line = np.zeros((size, size), np.float32)
    middle = size // 2
    dx, dy = math.cos(angle) * middle, math.sin(angle) * middle
    cv2.line(line, (round(middle - dx), round(middle - dy)), (round(middle + dx), round(middle + dy)), 1)
    return cv2.filter2D(picture, -1, line / line.sum(), borderType=cv2.BORDER_REFLECT_101)


def average(picture, moves):
    total = np.zeros(picture.shape, np.float32)
    for scale, angle in moves:
        place = matrix(W, H, W / 2, H / 2, scale, angle)
        total += cv2.warpAffine(picture, place, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT_101)
    return np.uint8(total / len(moves))


GRID_Y, GRID_X = np.mgrid[0:H, 0:W].astype(np.float32)


def bulge(picture, amount):
    """Like Optics Compensation: straight lines bend, more so towards the edges."""
    x, y = (GRID_X - W / 2) / (W / 2), (GRID_Y - H / 2) / (W / 2)
    by = 1 + amount * (x * x + y * y)
    return cv2.remap(picture, x * by * W / 2 + W / 2, y * by * W / 2 + H / 2, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT_101)


def luma(picture):
    return cv2.cvtColor(picture, cv2.COLOR_RGB2GRAY).astype(np.float32)


def cover(top, below, amount):
    return np.uint8(top * amount[:, :, None] + below * (1 - amount[:, :, None]))


def hue_turn(picture, turn):
    hsv = cv2.cvtColor(picture, cv2.COLOR_RGB2HSV)
    hsv[:, :, 0] = np.uint8((hsv[:, :, 0].astype(int) + int(turn * 180)) % 180)
    return cv2.cvtColor(hsv, cv2.COLOR_HSV2RGB)


class LookEdit(Edit):
    """Shots that drift slowly, with an effect on top of some of them."""

    def __init__(self, name, fps, seconds, rng):
        super().__init__(name, fps, seconds, rng)
        self.looks = []

    def frame(self, f):
        picture = super().frame(f)
        for start, end, change in self.looks:
            if start <= f < end:
                picture = change(picture, f, (f - start) / max(1, end - start - 1))
        return picture

    def look(self, kind, start, length, change):
        end = min(start + length, self.count)
        self.looks.append((start, end, change))
        self.label(kind, start, end)

    def next_art(self, f, frame):
        """The coming shot, as it looks on its first frame."""
        return view([art for start, art in self.shots if start > frame][0], self.where(f))


def looks(name, rng, fps, kinds):
    """One effect in each shot. Transitions end at the cut."""
    edit = LookEdit(name, fps, 9, rng)
    phase = rng.uniform(0, 6)
    edit.move(0, edit.count, lambda f: (6 * math.sin(f / fps * 1.1 + phase), 4 * math.sin(f / fps * 1.4), 1.02, 0))
    names, order = ["dusk", "sea", "fire", "forest", "night", "candy"], []
    while len(order) < 8:
        order += rng.sample(kinds, len(kinds))
    start, before = 0, None
    for kind in order:
        if start > edit.count - edit.frames(1.0):
            break
        palette = rng.choice([p for p in names if p != before])
        before = palette
        # Only in a picture of many colors can one color be told from one brightness.
        edit.shot(start, make_art(rng, palette, (shapes,) if kind == "COLOR_KEY" else (city, hills)))
        length = edit.frames(rng.uniform(0.95, 1.25))
        add_look(edit, kind, start + edit.frames(rng.uniform(0.3, 0.4)), start + length, rng)
        start += length
    if start < edit.count:
        edit.shot(start, make_art(rng, rng.choice(names)))
    return edit


def add_look(edit, kind, start, cut, rng):
    """cut is the first frame of the next shot."""
    short = edit.frames(rng.uniform(0.25, 0.45))
    pulse = lambda part: math.sin(math.pi * (0.12 + 0.76 * part))
    if kind == "BLUR":
        size = rng.uniform(5, 12)
        edit.look(kind, start, short, lambda p, f, t: cv2.GaussianBlur(p, (0, 0), size * pulse(t)))
    elif kind == "DIRECTIONAL_BLUR":
        size, angle = rng.uniform(45, 100), rng.choice((0, 0, math.pi / 2, rng.uniform(0, math.pi)))
        edit.look(kind, start, short, lambda p, f, t: directional(p, size * pulse(t), angle))
    elif kind == "RADIAL_BLUR":
        size = rng.uniform(0.18, 0.4)
        edit.look(kind, start, short, lambda p, f, t: average(p, [(1 + size * pulse(t) * k / 24, 0) for k in range(25)]))
    elif kind == "SPIN_BLUR":
        size = rng.uniform(0.16, 0.4)
        edit.look(kind, start, short, lambda p, f, t: average(p, [(1, size * pulse(t) * (k / 24 - 0.5)) for k in range(25)]))
    elif kind == "WARP":
        size = rng.choice((-0.16, -0.12, 0.15, 0.3))
        edit.look(kind, start, short, lambda p, f, t: bulge(p, size * math.sin(math.pi * t)))
    elif kind in ("LUMA_KEY", "COLOR_KEY"):
        # The dark parts, or one color, disappear first and the rest follows.
        onto_next = rng.random() < 0.5 and cut < edit.count - 2
        begin = cut - short
        color = rng.uniform(0, math.pi)

        def key(p, f, t):
            below = edit.next_art(f, f) if onto_next else np.zeros_like(p)
            if kind == "LUMA_KEY":
                value, limit = luma(p), 20 + 215 * t
            else:
                parts = p.astype(np.float32)
                value = 128 + math.cos(color) * (parts[:, :, 0] - parts[:, :, 1]) + math.sin(color) * (parts[:, :, 2] - parts[:, :, 1])
                limit = value.min() + (value.max() - value.min()) * (0.03 + 0.94 * t)
            return cover(p, below, np.clip((value - limit) / 8 + 0.5, 0, 1))

        edit.look(kind, begin, cut - begin, key)
    elif kind == "DISSOLVE":
        begin = cut - short
        if cut < edit.count - 2:
            edit.look(kind, begin, short, lambda p, f, t: cv2.addWeighted(p, 1 - (t * 0.9 + 0.05), edit.next_art(f, f), t * 0.9 + 0.05, 0))
    elif kind == "DISPLACE":
        begin = cut - edit.frames(rng.uniform(0.1, 0.17))
        if cut < edit.count - 2:
            noise = np.random.default_rng(rng.randrange(10**6))
            field = [cv2.resize(noise.random((24, 14), np.float32), (W, H), interpolation=cv2.INTER_CUBIC) for _ in range(3)]
            size = rng.uniform(250, 420)

            def displace(p, f, t):
                part = 0.2 + 0.6 * t
                strength = size * (1 - abs(2 * part - 1) * 0.5) * np.clip((0.35 - np.abs(field[2] - part)) * 5, 0, 1)
                at = GRID_X + (field[0] - 0.5) * strength, GRID_Y + (field[1] - 0.5) * strength
                bent = [cv2.remap(q, *at, cv2.INTER_NEAREST, borderMode=cv2.BORDER_REFLECT_101) for q in (p, edit.next_art(f, f))]
                return cover(bent[0], bent[1], np.float32(field[2] > part))

            edit.look(kind, begin, cut - begin, displace)
    elif kind == "RECOLOR":
        turn = rng.choice((-1, 1)) * rng.uniform(0.35, 0.8)
        edit.look(kind, start, cut - start, lambda p, f, t: hue_turn(p, turn * t))
    elif kind == "BLACK_WHITE":
        edit.look(kind, start, short, lambda p, f, t: cv2.cvtColor(cv2.cvtColor(p, cv2.COLOR_RGB2GRAY), cv2.COLOR_GRAY2RGB))
    elif kind == "INVERT":
        edit.look(kind, start, rng.randint(2, 6), lambda p, f, t: 255 - p)
    elif kind == "MOSAIC":
        size = rng.randint(14, 34)

        def blocks(p, f, t):
            small = cv2.resize(p, (max(4, W // size), max(4, H // size)), interpolation=cv2.INTER_AREA)
            return cv2.resize(small, (W, H), interpolation=cv2.INTER_NEAREST)

        edit.look(kind, start, short, blocks)
    elif kind == "RGB_SPLIT":
        dx, dy = rng.choice(((10, 0), (16, 0), (22, 0), (9, 9), (0, 14)))
        edit.look(kind, start, short, lambda p, f, t: np.dstack([np.roll(p[:, :, k], ((k - 1) * dy, (k - 1) * dx), (0, 1)) for k in range(3)]))
    elif kind == "BORDER":
        color = [rng.randint(20, 220) for _ in range(3)]
        sides, size = rng.choice(((1, 0), (0, 1), (1, 1))), rng.uniform(0.08, 0.2)

        def close(p, f, t):
            x, y = (int(side * size * ease_out(t * 2) * W) for side in sides)
            framed = np.full_like(p, color, np.uint8)
            framed[y : H - y, x : W - x] = p[y : H - y, x : W - x]
            return framed

        edit.look(kind, start, cut - start, close)


BLURS = ["BLUR", "DIRECTIONAL_BLUR", "RADIAL_BLUR", "SPIN_BLUR"]
KEYS = ["LUMA_KEY", "COLOR_KEY", "DISSOLVE", "DISPLACE"]
COLORS = ["RECOLOR", "BLACK_WHITE", "INVERT", "RGB_SPLIT"]
SHAPES = ["WARP", "BORDER", "MOSAIC"]


def blurs(name, rng):
    return looks(name, rng, 30, BLURS)


def keys(name, rng):
    return looks(name, rng, 24, KEYS)


def colors(name, rng):
    return looks(name, rng, 30, COLORS)


def frames(name, rng):
    return looks(name, rng, 30, SHAPES)


def mixed(name, rng):
    return looks(name, rng, 60, BLURS + KEYS + COLORS + SHAPES)


STYLES = [jugg, flow, mograph, typography, candy, overlay, plain, cards, blurs, keys, colors, frames, mixed]


def main():
    out = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).parent.parent / "test-edits")
    for group, seeds in (("tune", (11, 12, 13)), ("check", (71, 72, 73))):
        folder = out / group
        folder.mkdir(parents=True, exist_ok=True)
        clips = []
        for style in STYLES:
            for n, seed in enumerate(seeds, 1):
                clips.append(style(f"{style.__name__}-{n}", random.Random(f"{style.__name__} {seed}")).save(folder))
        (folder / "effects.json").write_text(json.dumps(clips) + "\n")
        print(f"{folder}: {len(clips)} clips")


if __name__ == "__main__":
    main()
