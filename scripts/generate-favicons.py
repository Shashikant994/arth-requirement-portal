"""Regenerate checked-in browser icons from the existing अर्थ wordmark.

Optional developer tools (not production/runtime dependencies):
  pip install 'fonttools[woff]' uharfbuzz resvg-py pillow
  python scripts/generate-favicons.py

HarfBuzz shapes the Devanagari text before fontTools converts it to SVG paths.
The browser favicon needs no installed font or external resource. The original
Noto Sans Devanagari font is licensed under public/fonts/OFL.txt.
"""
from io import BytesIO
from pathlib import Path

import resvg_py
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from PIL import Image
import uharfbuzz as hb

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "icons"
OUT.mkdir(parents=True, exist_ok=True)
font = TTFont(ROOT / "public/fonts/noto-sans-devanagari-400.woff2")
font.flavor = None
font_bytes = BytesIO()
font.save(font_bytes)
shaper = hb.Font(hb.Face(font_bytes.getvalue()))
hb.ot_font_set_funcs(shaper)
buffer = hb.Buffer()
buffer.add_str("अर्थ")
buffer.guess_segment_properties()
hb.shape(shaper, buffer)
glyphs = font.getGlyphSet()
path = SVGPathPen(glyphs)
bounds = BoundsPen(glyphs)
x = y = 0
for info, position in zip(buffer.glyph_infos, buffer.glyph_positions):
    glyph = glyphs[font.getGlyphName(info.codepoint)]
    transform = (1, 0, 0, 1, x + position.x_offset, y + position.y_offset)
    glyph.draw(TransformPen(path, transform))
    glyph.draw(TransformPen(bounds, transform))
    x += position.x_advance
    y += position.y_advance
left, bottom, right, top = bounds.bounds
scale = min(44 / (right - left), 31 / (top - bottom))
tx = 32 - scale * (left + right) / 2
ty = 32 + scale * (bottom + top) / 2
svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
  <title>Arth Info Solutions</title>
  <defs>
    <radialGradient id="indigo" cx="30%" cy="25%" r="80%">
      <stop stop-color="#5b21b6"/><stop offset="1" stop-color="#2e1065"/>
    </radialGradient>
  </defs>
  <circle cx="32" cy="32" r="30.5" fill="url(#indigo)" stroke="#e5a97e" stroke-width="2"/>
  <circle cx="32" cy="32" r="26.5" fill="none" stroke="#f3c69f" stroke-opacity=".4" stroke-width=".65"/>
  <path fill="#f3c69f" transform="translate({tx:.5f} {ty:.5f}) scale({scale:.7f} {-scale:.7f})" d="{path.getCommands()}"/>
</svg>
'''
(OUT / "favicon.svg").write_text(svg, encoding="utf-8")
# Render large and downsample for smooth curves even in tiny tab icons.
raster = Image.open(BytesIO(resvg_py.svg_to_bytes(svg_string=svg, width=512, height=512, skip_system_fonts=True))).convert("RGBA")
for size in (16, 32):
    raster.resize((size, size), Image.Resampling.LANCZOS).save(OUT / f"favicon-{size}x{size}.png")
raster.save(OUT / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
# An opaque home-screen icon avoids platform-dependent transparent backgrounds.
touch = Image.new("RGBA", (180, 180), "#faf9f6")
logo = raster.resize((164, 164), Image.Resampling.LANCZOS)
touch.alpha_composite(logo, (8, 8))
touch.convert("RGB").save(OUT / "apple-touch-icon.png")
print("Generated SVG, ICO, PNG and Apple touch icons in public/icons/")
