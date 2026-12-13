/* The ordered dither of DESIGN.md's Motion rule: a 4 px Bayer grid, eleven posterised steps. */

const BAYER = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

/** A 4×4 grey tile, each cell its threshold; encoded for `feImage`. */
function bayerTile(): string {
  const cells = BAYER.flatMap((row, y) =>
    row.map((value, x) => {
      const level = Math.round(((value + 0.5) / 16) * 255)
        .toString(16)
        .padStart(2, '0');
      return `<rect x="${x}" y="${y}" width="1" height="1" fill="#${level}${level}${level}"/>`;
    }),
  ).join('');
  return `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4" shape-rendering="crispEdges">${cells}</svg>`)}`;
}

const STEPS = Array.from({ length: 11 }, (_, index) => (index / 10).toFixed(1));
const TABLE = STEPS.join(' ');

/** Declared once per page; images opt in with `filter: url(#dither)`. */
export function DitherFilter() {
  return (
    <svg width="0" height="0" aria-hidden="true" focusable="false" style={{ position: 'absolute' }}>
      <filter id="dither" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
        <feImage href={bayerTile()} result="tile" x="0" y="0" width="4" height="4" preserveAspectRatio="none" />
        <feTile in="tile" result="bayer" />
        <feColorMatrix in="SourceGraphic" type="matrix" values="0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0 0 0 0 1 0" result="lum" />
        <feComposite in="lum" in2="bayer" operator="arithmetic" k1="0" k2="1" k3="1" k4="-0.5" result="mixed" />
        <feComponentTransfer in="mixed" result="poster">
          <feFuncR type="discrete" tableValues={TABLE} />
          <feFuncG type="discrete" tableValues={TABLE} />
          <feFuncB type="discrete" tableValues={TABLE} />
        </feComponentTransfer>
        <feComposite in="poster" in2="SourceAlpha" operator="in" />
      </filter>
    </svg>
  );
}
