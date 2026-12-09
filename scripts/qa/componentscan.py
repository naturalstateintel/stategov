#!/usr/bin/env python3
"""Component gate: keep every visual value in tokens and every component in one place.

A change to a token in app/styles/tokens.css, or to a component in app/core/ui.js and
app/styles/components.css, must reach every screen. That only holds when nothing outside
those files hard-codes a colour, a font, an easing or a duration, and when no surface
restyles a shared component in its own stylesheet. This scan enforces both.

  python3 scripts/qa/componentscan.py           # scan app/, exit 1 on any FAIL
  python3 scripts/qa/componentscan.py --verbose # also print every WARN

FAIL
  raw-colour   hex, rgb(), hsl(), oklch() or a named colour outside tokens.css
               (CSS, inline <style> and style="" in app/*.html, and strings in app JS)
  raw-font     a font-family that is not var(...) or inherit, outside tokens.css and fonts.css
  raw-easing   cubic-bezier() or steps() outside tokens.css (CSS and JS)
  raw-duration a non-zero literal duration in transition or animation outside tokens.css
  fork         a surface stylesheet restyles a shared component class (colour, background,
               border, radius, shadow, font): make it a variant in components.css instead
WARN
  js-duration  a literal duration in Web Animations options in JS (read a motion token instead)
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(next((a.split("=", 1)[1] for a in sys.argv if a.startswith("--root=")), "") or Path(__file__).resolve().parents[2]).resolve()
APP = ROOT / "app"
STYLES = APP / "styles"
SHARED_CSS = {"tokens.css", "base.css", "components.css", "shell.css"}
NAMED = ("white|black|red|green|blue|gray|grey|silver|orange|yellow|purple|pink|navy|maroon|olive|"
         "lime|aqua|fuchsia|brown|beige|ivory|tan|gold|crimson|coral|salmon|indigo|violet|cyan|magenta")
HEX = re.compile(r"(?<![\w&/-])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b")
FUNC = re.compile(r"\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb)\(", re.I)
NAMED_RE = re.compile(rf"(?<![\w-])(?:{NAMED})(?![\w-])", re.I)
EASING = re.compile(r"\b(?:cubic-bezier|steps)\(", re.I)
DURATION = re.compile(r"(?<![\w.-])(?:\d*\.\d+|\d+)m?s\b")
VISUAL = re.compile(r"^(?:color|background(?:-color|-image)?|border(?:-[a-z]+)*|outline(?:-color)?|"
                    r"box-shadow|text-shadow|font(?:-[a-z]+)*|letter-spacing|fill|stroke)$")
COLOUR_PROPS = re.compile(r"^(?:color|background.*|border.*|outline.*|box-shadow|text-shadow|fill|stroke|"
                          r"caret-color|accent-color|column-rule.*|text-decoration.*|--[\w-]+)$")

fails: list[tuple[str, str, str]] = []
warns: list[tuple[str, str, str]] = []


def rel(p: Path) -> str:
    return p.relative_to(ROOT).as_posix()


def strip_css_comments(s: str) -> str:
    return re.sub(r"/\*.*?\*/", lambda m: "\n" * m.group(0).count("\n"), s, flags=re.S)


def neutral(value: str, strip_quotes: bool = True) -> str:
    """Remove var(...), url(...) and (in CSS) quoted strings so their insides are not read as colours."""
    v = re.sub(r"url\([^)]*\)", "", value)
    if strip_quotes:
        v = re.sub(r"\"[^\"]*\"|'[^']*'", "", v)
    prev = None
    while prev != v:  # nested var(--a, var(--b))
        prev = v
        v = re.sub(r"var\([^()]*\)", "", v)
    return v


def declarations(css: str):
    """Yield (line, selector, prop, value) for each declaration, at any nesting depth."""
    css = strip_css_comments(css)
    stack: list[str] = []
    buf = ""
    line = 1
    buf_line = 1
    for ch in css:
        if ch == "\n":
            line += 1
        if ch == "{":
            stack.append(buf.strip())
            buf, buf_line = "", line
        elif ch == "}":
            if buf.strip():
                yield from split_decls(buf, stack, buf_line)
            buf, buf_line = "", line
            if stack:
                stack.pop()
        elif ch == ";":
            if stack:
                yield from split_decls(buf, stack, buf_line)
                buf, buf_line = "", line
            else:
                buf, buf_line = "", line  # @import or @charset
        else:
            if not buf.strip():
                buf_line = line
            buf += ch


def split_decls(buf: str, stack: list[str], line: int):
    if ":" not in buf:
        return
    prop, value = buf.split(":", 1)
    prop = prop.strip().lower()
    if not prop or " " in prop or prop.startswith("@"):
        return
    selector = next((s for s in reversed(stack) if not s.startswith("@")), "")
    yield line, selector, prop, value.strip()


def check_value(where: str, prop: str, value: str, allow_tokens: bool) -> None:
    if allow_tokens:
        return
    v = neutral(value)
    if HEX.search(v) or FUNC.search(v):
        fails.append(("raw-colour", where, f"{prop}: {value[:80]}"))
    elif COLOUR_PROPS.match(prop) and NAMED_RE.search(v):
        fails.append(("raw-colour", where, f"{prop}: {value[:80]}"))
    if prop == "font-family" and not re.fullmatch(r"\s*(?:var\(.*\)|inherit|initial|unset)\s*", value):
        fails.append(("raw-font", where, f"{prop}: {value[:80]}"))
    if prop == "font" and re.search(r"[A-Za-z]{3,}", v) and not re.fullmatch(r"\s*(?:inherit|initial|unset)\s*", v):
        fails.append(("raw-font", where, f"{prop}: {value[:80]}"))
    if EASING.search(v):
        fails.append(("raw-easing", where, f"{prop}: {value[:80]}"))
    if re.match(r"^(?:transition|animation)(?:-duration|-delay)?$", prop):
        for d in DURATION.findall(v):
            if float(re.sub(r"m?s$", "", d) or 0) != 0:
                fails.append(("raw-duration", where, f"{prop}: {value[:80]}"))
                break


def shared_classes() -> set[str]:
    names: set[str] = set()
    for f in ("components.css", "shell.css"):
        p = STYLES / f
        if not p.exists():
            continue
        css = strip_css_comments(p.read_text(encoding="utf-8"))
        for sel in re.findall(r"([^{}]+)\{", css):
            if sel.strip().startswith("@"):
                continue
            names.update(re.findall(r"\.([A-Za-z][\w-]*)", sel))
    return names


def scan_css(path: Path, shared: set[str]) -> None:
    name = path.name
    allow = name == "tokens.css"
    is_surface = name not in SHARED_CSS and name != "fonts.css"
    for line, selector, prop, value in declarations(path.read_text(encoding="utf-8")):
        where = f"{rel(path)}:{line}"
        if name == "fonts.css":
            continue
        check_value(where, prop, value, allow)
        if is_surface and VISUAL.match(prop):
            used = set(re.findall(r"\.([A-Za-z][\w-]*)", selector)) & shared
            # a surface may lay out a shared component but not restyle it
            if used and not re.search(r"--", prop):
                fails.append(("fork", where, f"{selector[:60]} {{ {prop}: {value[:40]} }}  restyles .{sorted(used)[0]}"))


def scan_html(path: Path) -> None:
    text = path.read_text(encoding="utf-8")
    for m in re.finditer(r"<style[^>]*>(.*?)</style>", text, flags=re.S | re.I):
        base_line = text[: m.start(1)].count("\n")
        for line, _sel, prop, value in declarations(m.group(1)):
            check_value(f"{rel(path)}:{base_line + line}", prop, value, False)
    for m in re.finditer(r"style=\"([^\"]*)\"", text):
        line = text[: m.start()].count("\n") + 1
        for decl in m.group(1).split(";"):
            if ":" in decl:
                prop, value = decl.split(":", 1)
                check_value(f"{rel(path)}:{line}", prop.strip().lower(), value.strip(), False)


def scan_js(path: Path) -> None:
    text = path.read_text(encoding="utf-8")
    code = re.sub(r"/\*.*?\*/", lambda m: "\n" * m.group(0).count("\n"), text, flags=re.S)
    for i, raw in enumerate(code.splitlines(), 1):
        line = re.sub(r"(^|[^:\\])//.*$", r"\1", raw)  # drop line comments, keep URLs
        where = f"{rel(path)}:{i}"
        strings = re.findall(r"`[^`]*`|\"(?:[^\"\\]|\\.)*\"|'(?:[^'\\]|\\.)*'", line)
        for s in strings:
            v = neutral(s[1:-1], strip_quotes=False) if len(s) > 1 else s
            if HEX.search(v) or FUNC.search(v):
                fails.append(("raw-colour", where, s[:90]))
            if re.search(r"font-family\s*:", v) and not re.search(r"font-family\s*:\s*(?:var\(|inherit)", s[1:-1]):
                fails.append(("raw-font", where, s[:90]))
            if EASING.search(v):
                fails.append(("raw-easing", where, s[:90]))
            m = re.search(r"(?:transition|animation)\s*:\s*([^;\"'`]+)", v)
            if m and any(float(re.sub(r"m?s$", "", d) or 0) for d in DURATION.findall(m.group(1))):
                fails.append(("raw-duration", where, s[:90]))
        if re.search(r"\bduration\s*:\s*\d", line) or re.search(r"easing\s*:\s*['\"]cubic", line):
            warns.append(("js-duration", where, line.strip()[:90]))


def main(argv: list[str]) -> int:
    if not APP.exists():
        print("componentscan: no app/ folder")
        return 1
    shared = shared_classes()
    for p in sorted(STYLES.glob("*.css")) + sorted((APP / "operator").glob("*.css")):
        scan_css(p, shared)
    for p in sorted(APP.glob("*.html")):
        scan_html(p)
    for folder in ("core", "surfaces", "components", "operator"):
        for p in sorted((APP / folder).glob("*.js")) if (APP / folder).exists() else []:
            scan_js(p)
    by_rule: dict[str, int] = {}
    for rule, where, what in fails:
        by_rule[rule] = by_rule.get(rule, 0) + 1
        print(f"FAIL {rule:12} {where:42} {what}")
    if "--verbose" in argv:
        for rule, where, what in warns:
            print(f"warn {rule:12} {where:42} {what}")
    summary = ", ".join(f"{k} {v}" for k, v in sorted(by_rule.items())) or "clean"
    print(f"componentscan: {len(fails)} fails ({summary}), {len(warns)} warns")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
