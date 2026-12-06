/** 主输入指针是否为触摸（手机/平板）。带触摸的桌面设备仍按鼠标处理。 */
export function isTouchDevice(): boolean {
  if (typeof window === "undefined") return false;
  if (typeof window.matchMedia !== "function") {
    return typeof navigator !== "undefined" && navigator.maxTouchPoints > 0;
  }
  if (window.matchMedia("(pointer: coarse)").matches) return true;
  return (
    navigator.maxTouchPoints > 0 &&
    window.matchMedia("(any-pointer: coarse)").matches &&
    !window.matchMedia("(pointer: fine)").matches
  );
}
