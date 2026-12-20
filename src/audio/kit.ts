// Soft to hard. Each layer is a separate performance. The mixer level
// belongs after selection so turning down a rimshot won't change its tone.
export const layers = ['t', 's', 'm', '', 'b'] as const;
export const drumKeys = [36, 38, 40, 41, 42, 45, 46, 49, 51];
export const placement: Record<number, number> = {
  41: 0.36,
  42: -0.23,
  45: -0.19,
  46: -0.23,
  49: -0.32,
  51: 0.29,
};
export const kitGain: Record<number, number> = {
  36: 0.5,
  37: 0.52,
  38: 0.6,
  40: 0.64,
  41: 0.51,
  42: 0.4,
  45: 0.5,
  46: 0.35,
  49: 0.33,
  51: 0.38,
};
export function layerIndex(level: number, previous?: number) {
  const target = Math.max(0, Math.min(4, Math.floor(level * 5)));
  // Repeated hits alternate with the nearest neighbouring dynamic.
  if (target !== previous) return target;
  return target === 4 || (target > 0 && level * 5 - target < 0.5) ? target - 1 : target + 1;
}
