export interface NavigationRequest {
  current?: string;
  direction?: "previous" | "next" | "first" | "last" | "random";
  index?: number;
}
export function navigationIndex(count: number, current: number, direction: NavigationRequest["direction"] = "next", target?: number): number {
  if (!count) return -1;
  if (target !== undefined) return Number.isInteger(target) && target >= 0 && target < count ? target : -1;
  if (direction === "first") return 0;
  if (direction === "last") return count - 1;
  if (direction === "random") return Math.floor(Math.random() * count);
  if (current < 0) return direction === "previous" ? count - 1 : 0;
  const index = current + (direction === "previous" ? -1 : 1);
  return index >= 0 && index < count ? index : -1;
}
