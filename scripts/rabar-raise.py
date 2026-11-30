"""Rabar's Kurdish and Arabic letters drawn higher, for Kurdish and Arabic pages (see src/styles/index.css).

Every glyph outline in the Arabic-script file moves up by the same amount; the line metrics stay those of
rabar-arabic-v2 and rabar-latin-v2, so the baseline is where English pages have it and Latin letters and digits
(from rabar-latin-v2) sit as they do there. Marks and joins stay in place because every glyph moves alike.

usage: python3 scripts/rabar-raise.py public/fonts/rabar-arabic-v2.woff2 public/fonts/rabar-arabic-ckb-v2.woff2 0.10
       python3 scripts/rabar-raise.py public/fonts/rabar-arabic-v2.woff2 public/fonts/rabar-arabic-ar-v2.woff2 0.05
(needs fontTools and brotli)
"""
import sys

from fontTools.ttLib import TTFont

src, out, em = sys.argv[1], sys.argv[2], float(sys.argv[3])
font = TTFont(src)
dy = round(em * font['head'].unitsPerEm)
glyf = font['glyf']
for name in font.getGlyphOrder():
    glyph = glyf[name]
    # Composite glyphs are built from simple ones, so they move with them.
    if not glyph.isComposite() and glyph.numberOfContours > 0:
        glyph.coordinates.translate((0, dy))
        glyph.recalcBounds(glyf)
for name in font.getGlyphOrder():
    if glyf[name].isComposite():
        glyf[name].recalcBounds(glyf)
font.flavor = 'woff2'
font.save(out)
print(f'{out}: letters {dy:+d} units ({dy / font["head"].unitsPerEm:+.4f} em)')
