export function isCrazyGamesBuild(): boolean {
  return import.meta.env.VITE_PLATFORM === "crazygames";
}
