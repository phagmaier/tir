/**
 * Where the window's room for the script ends: the status bar's top, or the
 * window's own bottom in focus mode, which fades the bar out. What opens by
 * the caret or scrolls a match into view keeps above it.
 */
export function scriptFloor(): number {
  if (document.body.classList.contains("focus")) return innerHeight;
  return document.getElementById("statusbar")?.getBoundingClientRect().top ?? innerHeight;
}
