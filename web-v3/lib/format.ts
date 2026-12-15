const NBSP = '\u00a0';

function group(value: number): string {
  const rounded = Math.round(value).toString();
  return rounded.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
}

export function ariary(value: number): string {
  return `${group(value)}${NBSP}Ar`;
}

export function compactAriary(value: number): string {
  if (value >= 1000) {
    const thousands = value / 1000;
    const rounded = Number.isInteger(thousands) ? thousands : Math.round(thousands);
    return `${rounded}${NBSP}k${NBSP}Ar`;
  }
  return `${group(value)}${NBSP}Ar`;
}

export function number(value: number): string {
  return group(value);
}
