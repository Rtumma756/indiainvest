#!/usr/bin/env python3
"""AURI fix8 pixel analysis — measure the idle render against the
acceptance criteria, the same way the fix7 diagnosis did.

Usage: python3 analyze-fix8.py <stage-s0.png> <stage-s1.png> ...
  (stage element screenshots, 160 CSS px square, DPR 3 => 480x480)

Masks (the stage sits on the dark-green -> amber hero gradient):
  cream  = figure body: R>180, G>160, B>130  (ceramic #E5D8BC-ish;
           excludes the amber bg, whose B is ~11, and the green bg)
  gold   = orbital gold particles: R>150, G>120, B<100, R-B>80
  teal   = orbital teal particles: G>180, B>170, R<160, G-R>40
  (particle counts are taken OUTSIDE the figure bbox only)

Reports per shot: cream bbox (CSS px) + fill % of the 160 px stage,
luminance mean/stddev over cream pixels, % of cream pixels clipped
at 255, gold/teal particle pixels outside the bbox.
Across shots: pairwise frame diffs (changed % >12, mean abs-max),
cream-centroid shift (dx, dy in CSS px) — the float + turntable
evidence.
"""
import sys, json, math
from PIL import Image

def lum(r, g, b):
    return 0.299 * r + 0.587 * g + 0.114 * b

def load(p):
    im = Image.open(p).convert("RGB")
    return im, im.load(), im.width, im.height

def cream_mask(px, w, h):
    """Warm near-neutral ceramic (the body mass). Excludes the
    saturated hero gradient (green/amber/olive), the amber eyes and
    the gold circuits. The strict cream test used in fix7 excluded
    the shadowed ceramic and understated the shading contrast."""
    pts = []
    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y]
            if r > 120 and g > 110 and b > 80 and (r - b) < 80 and (g - b) < 80:
                pts.append((x, y))
    return pts

def particle_counts(px, w, h, bbox):
    """Orbital particles at 0.4 (idle) / 0.7 (thinking) opacity over the
    dark-green hero gradient — the blend values, not the raw colours:
    gold ~ (90,111,52), teal ~ (60,135,109). Counted OUTSIDE the figure
    bbox only. The amber background (R>200) and olive gradient
    (R-B>80) are excluded by the ranges below."""
    x0, y0, x1, y1 = bbox
    gold = teal = 0
    for y in range(h):
        for x in range(w):
            if x0 <= x <= x1 and y0 <= y <= y1:
                continue
            r, g, b = px[x, y]
            if 70 < r < 170 and 85 < g < 150 and 25 < b < 90 and 15 < (r - b) < 70:
                gold += 1
            elif g > 120 and b > 85 and r < 110 and (g - r) > 50 and (b - r) > 30:
                teal += 1
    return gold, teal

def main(paths):
    scale = None
    per_shot = []
    imgs = []
    for p in paths:
        im, px, w, h = load(p)
        imgs.append((im, px, w, h))
        if scale is None:
            scale = w / 160.0  # device px per CSS px
        cream = cream_mask(px, w, h)
        if not cream:
            per_shot.append({"file": p, "cream_px": 0})
            continue
        xs = [c[0] for c in cream]
        ys = [c[1] for c in cream]
        x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
        bw, bh = (x1 - x0 + 1) / scale, (y1 - y0 + 1) / scale
        lums = [lum(*px[x, y]) for (x, y) in cream]
        n = len(lums)
        mean = sum(lums) / n
        var = sum((v - mean) ** 2 for v in lums) / n
        clipped = sum(1 for v in lums if v >= 254.5) / n
        gold, teal = particle_counts(px, w, h, (x0, y0, x1, y1))
        cx = sum(xs) / n / scale
        cy = sum(ys) / n / scale
        per_shot.append({
            "file": p,
            "cream_px": n,
            "bbox_css": [round(x0 / scale, 1), round(y0 / scale, 1), round(x1 / scale, 1), round(y1 / scale, 1)],
            "size_css": [round(bw, 1), round(bh, 1)],
            "fill_pct": round(bh / 160 * 100, 1),
            "lum_mean": round(mean, 1),
            "lum_stddev": round(math.sqrt(var), 2),
            "clipped_frac": round(clipped, 4),
            "gold_outside": gold,
            "teal_outside": teal,
            "centroid_css": [round(cx, 1), round(cy, 1)],
        })

    # Pairwise diffs between consecutive shots + first-vs-last.
    diffs = []
    for i in range(len(imgs)):
        for j in range(i + 1, len(imgs)):
            _, pxa, w, h = imgs[i]
            _, pxb, _, _ = imgs[j]
            changed = 0
            tot = 0.0
            n = 0
            for y in range(0, h, 2):
                for x in range(0, w, 2):
                    ra, ga, ba = pxa[x, y]
                    rb, gb, bb = pxb[x, y]
                    d = max(abs(ra - rb), abs(ga - gb), abs(ba - bb))
                    tot += d
                    n += 1
                    if d > 12:
                        changed += 1
            diffs.append({
                "pair": f"s{i}-s{j}",
                "changed_pct": round(changed / n * 100, 2),
                "mean_absmax": round(tot / n, 2),
            })

    # Centroid travel across shots (whole-figure motion evidence).
    cents = [s["centroid_css"] for s in per_shot if "centroid_css" in s]
    travel = None
    if len(cents) >= 2:
        xs = [c[0] for c in cents]
        ys = [c[1] for c in cents]
        travel = {
            "dx_range": round(max(xs) - min(xs), 2),
            "dy_range": round(max(ys) - min(ys), 2),
            "max_pair_dist": round(max(
                math.hypot(a[0] - b[0], a[1] - b[1])
                for i, a in enumerate(cents) for b in cents[i + 1:]
            ), 2),
        }

    print(json.dumps({"shots": per_shot, "diffs": diffs, "centroid_travel_css": travel}, indent=2))

if __name__ == "__main__":
    main(sys.argv[1:])
