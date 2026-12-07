export function scriptFloor(): number {
  const bar = document.body.classList.contains("focus")
    ? null
    : document.getElementById("statusbar");
  return bar?.getBoundingClientRect().top ?? document.documentElement.clientHeight;
}
