const icons = {
  "cloudok": "<path d=\"M4.6 12.6h6.7a2.9 2.9 0 0 0 .3-5.8 4 4 0 0 0-7.7.9 2.5 2.5 0 0 0 .7 4.9Z\"/><path d=\"m6.4 9.7 1.2 1.2 2.3-2.5\"/>",
  "import": "<path d=\"M8 2.5v7.5M5 7l3 3 3-3M3 11.5v2h10v-2\"/>",
  "plus": "<path d=\"M8 3.5v9M3.5 8h9\"/>",
  "dots": "<circle cx=\"3.5\" cy=\"8\" r=\".9\" fill=\"currentColor\"/><circle cx=\"8\" cy=\"8\" r=\".9\" fill=\"currentColor\"/><circle cx=\"12.5\" cy=\"8\" r=\".9\" fill=\"currentColor\"/>",
  "branch": "<circle cx=\"4.5\" cy=\"3.5\" r=\"1.4\"/><circle cx=\"4.5\" cy=\"12.5\" r=\"1.4\"/><circle cx=\"11.5\" cy=\"5\" r=\"1.4\"/><path d=\"M4.5 4.9v6.2M11.5 6.4c0 2.6-2.2 3.1-4.2 3.5-1.6.3-2.8 1-2.8 1.2\"/>",
  "undo": "<path d=\"M5.8 3.5 2.8 6.5l3 3\"/><path d=\"M2.8 6.5h6.7a3.5 3.5 0 0 1 0 7H7.5\"/>",
  "redo": "<path d=\"m10.2 3.5 3 3-3 3\"/><path d=\"M13.2 6.5H6.5a3.5 3.5 0 0 0 0 7h2\"/>",
  "sidebar": "<rect x=\"1.8\" y=\"2.6\" width=\"12.4\" height=\"10.8\" rx=\"2\"/><path d=\"M6.2 2.6v10.8\"/>",
  "find": "<circle cx=\"7\" cy=\"7\" r=\"4.3\"/><path d=\"m10.3 10.3 3.4 3.4\"/>",
  "focus": "<path d=\"M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10\"/>",
  "keyboard": "<rect x=\"1.5\" y=\"3.8\" width=\"13\" height=\"8.6\" rx=\"1.6\"/><path d=\"M4.3 6.6h.1M6.8 6.6h.1M9.2 6.6h.1M11.7 6.6h.1M4.3 9.4h.1M11.7 9.4h.1M6.4 9.4h3.2\"/>",
  "file": "<path d=\"M4 2h5l3 3v9H4Z\"/><path d=\"M9 2v3h3\"/>",
  "minus": "<path d=\"M3.5 8h9\"/>",
  "alert": "<path d=\"M8 2.3 14.2 13H1.8L8 2.3Z\"/><path d=\"M8 6.4v3M8 11.2v.1\"/>",
  "sun": "<circle cx=\"8\" cy=\"8\" r=\"2.8\"/><path d=\"M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1\"/>",
  "moon": "<path d=\"M13 9.6A5.4 5.4 0 0 1 6.4 3 5.4 5.4 0 1 0 13 9.6Z\"/>"
};

const one = selector => document.querySelector(selector);
const all = selector => [...document.querySelectorAll(selector)];
const writing = one("#writing");
const pages = one("#pages");
const menu = one("#menu");
const sample = TirProto.layout(TirProto.parse(TirProto.SAMPLE));
TirProto.renderPages(pages, sample, {cur: 1});
one(".length").textContent = sample.pages.length + " pages";
one("#total").textContent = sample.scenes.length;
one("#issues").textContent = sample.findings.length;
one("#issues").ariaLabel = sample.findings.length + " formatting findings";

function icon(name) {
  return `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
}
for (const button of all("[data-icon]")) {
  button.insertAdjacentHTML("afterbegin", icon(button.dataset.icon));
  if (button.ariaLabel && !button.title) button.title = button.ariaLabel;
}

function theme(light) {
  document.documentElement.classList.toggle("light", light);
  for (const button of all(".theme")) {
    const label = light ? "Dark" : "Light";
    button.innerHTML = icon(light ? "moon" : "sun") + '<span class="label">' + label + '</span>';
    button.ariaLabel = "Switch to " + label.toLowerCase() + " mode";
    button.onclick = () => theme(!light);
  }
}
theme(false);

const featured = one(".featured");
const cover = one(".featured .cover");
const lettering = document.createElement("span");
lettering.ariaHidden = "true";
cover.append(lettering);

function fitTitle() {
  lettering.hidden = false;
  for (const size of [10, 8, 7, 6]) {
    lettering.style.fontSize = size + "cqw";
    if (lettering.offsetHeight <= cover.offsetHeight * .22) return;
  }
  lettering.hidden = true;
}

function rename(article, name) {
  article.querySelector("h2,h3").textContent = name;
  const more = article.querySelector(".more");
  more.title = more.ariaLabel = "More for " + name;
  if (article === featured) {
    one("header strong").textContent = name;
    lettering.textContent = name;
    fitTitle();
  }
}
rename(featured, one(".description h2").textContent);
new ResizeObserver(fitTitle).observe(cover);
document.fonts.ready.then(fitTitle);

function showMenu(trigger, labels, choose) {
  trigger.onclick = () => {
    menu.replaceChildren();
    for (const label of labels) {
      const item = document.createElement("button");
      item.textContent = label;
      if (label === "Delete…") item.className = "danger";
      item.onclick = () => {
        menu.hidePopover();
        choose?.(label);
      };
      menu.append(item);
    }
    menu.showPopover();
    const box = trigger.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(box.left, innerWidth - menu.offsetWidth - 8)) + "px";
    menu.style.top = (box.bottom + menu.offsetHeight + 8 < innerHeight
      ? box.bottom + 4 : box.top - menu.offsetHeight - 4) + "px";
  };
}
for (const article of all("article")) {
  showMenu(article.querySelector(".more"), ["Rename…", "Delete…"], label => {
    if (label !== "Rename…") return;
    const name = prompt("Project name in this preview", article.querySelector("h2,h3").textContent);
    if (name?.trim()) rename(article, name.trim());
  });
}
showMenu(one("#draft"), ["✓ Rewrite", "First draft", "Fork this draft…", "Rename…",
  "Export PDF…", "Export Fountain", "Export Final Draft", "Delete…"]);
showMenu(one("#format"), ["Bold", "Italic", "Underline", "Dual dialogue"]);
const element = one("#element");
showMenu(element, Object.values(TirProto.LABELS), name => {
  element.textContent = name + " ⌄";
  element.ariaLabel = "Element, " + name;
});

const narrow = matchMedia("(max-width: 1127px)");
function scenes(open) {
  one("aside").hidden = !open;
  one("#scenes").setAttribute("aria-expanded", String(open));
}
one("#scenes").onclick = () => scenes(one("aside").hidden);
narrow.onchange = () => scenes(!narrow.matches);
scenes(!narrow.matches);

for (const scene of sample.scenes) {
  const link = document.createElement("button");
  link.innerHTML = `<span>${scene.n}</span>${scene.heading}<span>${scene.page}</span>`;
  link.onclick = () => {
    one("[aria-current]")?.removeAttribute("aria-current");
    link.setAttribute("aria-current", "location");
    one(`[data-i="${scene.i}"]`).scrollIntoView({block: "center"});
    if (narrow.matches) scenes(false);
  };
  one("nav").append(link);
}
one("nav button").setAttribute("aria-current", "location");

const sheets = all(".sheet");
let current = 0;
function showPage() {
  const top = pages.getBoundingClientRect().top + 120;
  current = Math.max(0, sheets.findLastIndex(sheet => sheet.getBoundingClientRect().top <= top));
  one("#page").textContent = `Page ${current + 1} of ${sheets.length}`;
  one("#prev").disabled = current === 0;
  one("#next").disabled = current === sheets.length - 1;
}
function go(index) {
  sheets[index]?.scrollIntoView({block: "start"});
}
one("#prev").onclick = () => go(current - 1);
one("#next").onclick = () => go(current + 1);
one("#page").onclick = () => go(Number(prompt("Go to page", current + 1)) - 1);
pages.onscroll = showPage;

const levels = [50, 60, 70, 80, 90, 100, 110, 125, 150, 175, 200];
let level = innerWidth < 850 ? 3 : 5;
function zoom(step) {
  level += step;
  one("#scale").textContent = levels[level] + "%";
  one('[data-icon="minus"]').disabled = level === 0;
  one('[data-icon="plus"]').disabled = level === levels.length - 1;
  for (const sheet of sheets) sheet.style.zoom = levels[level] / 100;
  if (step) go(current);
}
one('[data-icon="minus"]').onclick = () => zoom(-1);
one('[data-icon="plus"]').onclick = () => zoom(1);
zoom(0);

one("#focus").onclick = () => writing.classList.add("focus");
document.addEventListener("keydown", event => {
  if (event.key !== "Escape" || menu.matches(":popover-open")) return;
  if (writing.classList.contains("focus")) writing.classList.remove("focus");
  else if (narrow.matches) scenes(false);
});

function navigate() {
  menu.hidePopover();
  writing.hidden = location.hash !== "#writing";
  one("#projects").hidden = !writing.hidden;
  if (!writing.hidden) showPage();
}
window.onhashchange = navigate;
navigate();
