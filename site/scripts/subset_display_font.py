"""Subset the display font (Black Han Sans, SIL OFL) to the characters the site actually uses.

The full Korean font is ~760 KB; the site only sets titles, grades, numbers and names in it, so we keep the
Hangul syllables that appear in site/src and the configs, plus printable ASCII and a few symbols (~35 KB).
Text the subset lacks falls back to the system font. Re-run after adding new Korean copy:

    uv run --no-project --with fonttools --with brotli python site/scripts/subset_display_font.py
"""

from __future__ import annotations

import re
from pathlib import Path

from fontTools import subset

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "site" / "node_modules" / "@fontsource" / "black-han-sans" / "files" / "black-han-sans-korean-400-normal.woff2"
OUT = ROOT / "site" / "public" / "fonts" / "bw-display.woff2"
TEXT_FILES = [*sorted((ROOT / "site" / "src").glob("*.ts")), ROOT / "config" / "weather.yaml", ROOT / "config" / "station_search.yaml"]
EXTRA = "".join(map(chr, range(0x20, 0x7F))) + "·→←↑↓–—×…%°№"


def main() -> None:
    text = "".join(p.read_text(encoding="utf-8") for p in TEXT_FILES)
    hangul = sorted(set(re.findall(r"[가-힣]", text)))
    opts = subset.Options()
    opts.flavor = "woff2"
    opts.layout_features = ["*"]
    font = subset.load_font(str(SRC), opts)
    sub = subset.Subsetter(opts)
    sub.populate(text="".join(hangul) + EXTRA)
    sub.subset(font)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    subset.save_font(font, str(OUT), opts)
    print(f"{OUT.relative_to(ROOT)}: {len(hangul)} syllables, {OUT.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
