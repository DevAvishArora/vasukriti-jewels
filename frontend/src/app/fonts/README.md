# Fonts

`inter-latin.woff2` and `inter-rupee.woff2` are Inter (variable, weights 100 to 900) by Rasmus
Andersson, from Google Fonts, under the SIL Open Font License 1.1 (https://openfontlicense.org).

- `inter-latin.woff2`: Google Fonts' Latin subset of Inter, unchanged.
- `inter-rupee.woff2`: only the rupee sign (U+20B9), cut from Google Fonts' Latin Extended subset:
  `pyftsubset <latin-ext>.woff2 --unicodes=U+20B9 --flavor=woff2 --layout-features='*'`.

`app/layout.tsx` explains why they are served this way.
