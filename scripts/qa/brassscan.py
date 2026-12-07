#!/usr/bin/env python3
"""Brass has three jobs (rule 65). Every brass use carries a trailing tag naming its job.

  python3 scripts/qa/brassscan.py                # scan app/styles, app/core, app/components, app/surfaces
  python3 scripts/qa/brassscan.py --list         # also list every tagged use, grouped by job
  python3 scripts/qa/brassscan.py shots/r7       # pixel pass over a shot folder: where brass shows on each PNG

The code pass lists every use of the brass tokens (var(--brass), var(--brass-text), var(--brass-side),
var(--brass-wash), var(--brass-on-field), var(--field-brass), var(--mark-brass)) and every brass colour value
(the hex and rgba values tokens.css gives them, light and dark), in CSS and in JS strings, and fails (exit 1) on
any line without a trailing tag naming its job on the same line:

  /* brass: pulse */    Rice and King's pulse in the roll call
  /* brass: result */   the 27-6 result: its head, its tile and its row
  /* brass: new */      the one new feed row

The pixel pass is a reading aid, not a gate: for each PNG it prints the share of brass pixels and the boxes
(in CSS px at the shot's scale) where they cluster, so a reviewer can check each against the three jobs.
"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DIRS = ["app/styles", "app/core", "app/components", "app/surfaces"]
JOBS = ("pulse", "result", "new")
TOKENS = re.compile(r"var\(\s*--(?:brass(?:-text|-side|-wash|-on-field)?|field-brass|mark-brass)\b")
COLOURS = [
    "#D9A23C", "#8E5F0C", "#7F540A", "#E0AE4E", "#EDC774", "#DDA944", "#CF9530",
]
RGBA = re.compile(r"rgba?\(\s*(?:217\s*,\s*162\s*,\s*60|224\s*,\s*174\s*,\s*78|142\s*,\s*95\s*,\s*12|127\s*,\s*84\s*,\s*10)\b")
HEX = re.compile(r"(?i)(?:" + "|".join(re.escape(c) for c in COLOURS) + r")\b")
TAG = re.compile(r"/\*\s*brass:\s*(" + "|".join(JOBS) + r")\s*\*/")
ANY_TAG = re.compile(r"/\*\s*brass:\s*([a-z-]+)\s*\*/")


def code_pass(listing):
    bad, tagged = [], {j: [] for j in JOBS}
    for d in DIRS:
        base = os.path.join(ROOT, d)
        for dirpath, _, files in os.walk(base):
            for f in sorted(files):
                if not f.endswith((".css", ".js")):
                    continue
                path = os.path.join(dirpath, f)
                rel = os.path.relpath(path, ROOT)
                with open(path, encoding="utf-8") as fh:
                    for n, line in enumerate(fh, 1):
                        uses = TOKENS.findall(line) + HEX.findall(line) + RGBA.findall(line)
                        if not uses:
                            continue
                        code = line.split("/*")[0] if rel.endswith(".css") else line
                        if rel.endswith(".css") and not (TOKENS.search(code) or HEX.search(code) or RGBA.search(code)):
                            continue  # the brass name sits only inside a comment
                        m = TAG.search(line)
                        if m:
                            tagged[m.group(1)].append(f"{rel}:{n}")
                            continue
                        other = ANY_TAG.search(line)
                        why = f"unknown job '{other.group(1)}'" if other else "no /* brass: <job> */ tag"
                        bad.append(f"{rel}:{n}: {why}: {line.strip()[:160]}")
    total = sum(len(v) for v in tagged.values())
    print(f"brassscan: {total + len(bad)} brass uses, {total} tagged, {len(bad)} untagged")
    for j in JOBS:
        print(f"  {j:<7} {len(tagged[j])}")
        if listing:
            for x in tagged[j]:
                print(f"    {x}")
    for b in bad:
        print("  UNTAGGED " + b)
    return 1 if bad else 0


def pixel_pass(folder):
    try:
        from PIL import Image
    except ImportError:
        print("brassscan: the pixel pass needs Pillow")
        return 2
    # brass in light and dark: the hues of #D9A23C, #8E5F0C, #E0AE4E and the brass field, saturated and warm
    def brassy(r, g, b):
        mx, mn = max(r, g, b), min(r, g, b)
        if mx < 90 or mx - mn < 70 or not (r >= g > b):
            return False
        h = (g - b) / (mx - mn) * 60 if mx == r else 0
        return 28 <= h <= 48
    pngs = []
    for dirpath, _, files in os.walk(folder):
        if "/sheets" in dirpath or "/motion" in dirpath:
            continue
        pngs += [os.path.join(dirpath, f) for f in sorted(files) if f.endswith(".png")]
    for p in pngs:
        im = Image.open(p).convert("RGB")
        w, h = im.size
        m = re.search(r"@(\d+)", os.path.basename(p))
        css_w = int(m.group(1)) if m else w
        scale = w / css_w if css_w else 1
        cell = max(4, int(8 * scale))
        px = im.load()
        hot = set()
        count = 0
        for y in range(0, h, 2):
            for x in range(0, w, 2):
                if brassy(*px[x, y]):
                    count += 1
                    hot.add((x // cell, y // cell))
        if not hot:
            continue
        # group touching cells into boxes
        seen, boxes = set(), []
        for c in sorted(hot):
            if c in seen:
                continue
            stack, xs, ys = [c], [], []
            seen.add(c)
            while stack:
                cx, cy = stack.pop()
                xs.append(cx); ys.append(cy)
                for dx in (-1, 0, 1):
                    for dy in (-1, 0, 1):
                        nb = (cx + dx, cy + dy)
                        if nb in hot and nb not in seen:
                            seen.add(nb); stack.append(nb)
            if len(xs) < 2:
                continue
            boxes.append((min(xs) * cell / scale, min(ys) * cell / scale, (max(xs) + 1) * cell / scale, (max(ys) + 1) * cell / scale))
        if boxes:
            share = count / ((w // 2) * (h // 2)) * 100
            print(f"{os.path.relpath(p, folder)}: {share:.2f}% brass, {len(boxes)} places")
            for b in boxes[:12]:
                print("   x %d-%d y %d-%d" % (b[0], b[2], b[1], b[3]))
    return 0


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if args:
        return pixel_pass(args[0] if os.path.isabs(args[0]) else os.path.join(ROOT, args[0]))
    return code_pass("--list" in sys.argv)


if __name__ == "__main__":
    sys.exit(main())
