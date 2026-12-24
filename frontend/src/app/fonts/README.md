# Fonts

All files are from Google Fonts, under the SIL Open Font License 1.1 (https://openfontlicense.org).

Admin panel (`app/layout.tsx`, Inter):

- `inter-latin.woff2`: Inter (variable, weights 100 to 900) by Rasmus Andersson, Google Fonts' Latin
  subset, unchanged.
- `inter-rupee.woff2`: only the rupee sign (U+20B9), cut from Inter's Latin Extended subset:
  `pyftsubset <latin-ext>.woff2 --unicodes=U+20B9 --flavor=woff2 --layout-features='*'`.

Storefront (declared in `app/layout.tsx`, Emerald Darbar). Each file is cut from Google Fonts' Latin
subset to the characters the shop's text uses, basic Latin (U+0020-007E) plus typographic
punctuation, so the three faces together weigh about as much as one full Latin file:

```
pyftsubset <latin>.woff2 --flavor=woff2 \
  --unicodes="U+0020-007E,U+00A0,U+00A9,U+00AE,U+00B7,U+00D7,U+2013,U+2014,U+2018,U+2019,U+201C,U+201D,U+2022,U+2026,U+2122" \
  --layout-features='kern,liga,lnum,pnum,tnum,onum,case,calt,ccmp,locl,mark,mkmk'
```

- `playfair-latin.woff2` (24 KB): Playfair Display (variable, weights 400 to 600) by Claus Eggers
  Sørensen.
- `playfair-italic-latin.woff2` (14 KB): Playfair Display Italic 400.
- `playfair-rupee.woff2` (1 KB): only ₹, cut from Playfair Display's Latin Extended subset with the
  admin's rupee command above. Lato and Cinzel text (which have no ₹) use it too.
- `cinzel-latin.woff2` (11 KB): Cinzel (variable, weights 400 to 500) by Natanael Gama, capitals,
  figures and punctuation only (U+0020-0060, U+007B-007E and the punctuation above): the storefront
  sets Cinzel in capitals everywhere (`text-transform: uppercase`), so lowercase is never drawn.
- `lato-400-latin.woff2` (9 KB): Lato Regular by Łukasz Dziedzic.

A character outside these sets falls back to the next font in the stack.
