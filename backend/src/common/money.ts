/** Cedis → pesewas. Rounds to the nearest pesewa so floating-point input can't drift. */
export const toMinor = (cedis: number): number => Math.round(cedis * 100);

/** Pesewas → cedis for API responses. */
export const fromMinor = (minor: number): number => minor / 100;

export const formatCedis = (minor: number): string =>
  `GH₵${(minor / 100).toLocaleString('en-GH', { minimumFractionDigits: minor % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
