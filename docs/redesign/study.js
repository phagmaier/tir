const cloud = '<path d="M4.6 12.6h6.7a2.9 2.9 0 0 0 .3-5.8 4 4 0 0 0-7.7.9 2.5 2.5 0 0 0 .7 4.9Z"/>';
const icons = {
  dual: '<path d="M3.2 3h2.6M1.8 5.8h5.4M1.8 8.4h5.4M1.8 11h3.6M10.2 3h2.6M8.8 5.8h5.4M8.8 8.4h5.4M8.8 11h3.6"/>',
  cloudoff: cloud + '<path d="m2.5 2.5 11 11"/>',
  clock: '<circle cx="8" cy="8" r="5.6"/><path d="M8 4.8V8l2.2 1.4"/>',
  pending: cloud + '<path d="M8 7v2l1.5.7"/>',
  cloudok: cloud + '<path d="m6.4 9.7 1.2 1.2 2.3-2.5"/>',
  incoming: cloud + '<path d="M8 7.2v3.4M6.6 9.3 8 10.7l1.4-1.4"/>',
  unsaved: '<circle cx="8" cy="8" r="5.8"/><path d="M8 4.9v3.6M8 10.9v.1"/>',
  findings: '<path d="M2.5 4h7.5M2.5 8h5M2.5 12h7.5"/><circle cx="12.6" cy="8" r="1.3" fill="currentColor"/>',
  import: '<path d="M8 2.5v7.5M5 7l3 3 3-3M3 11.5v2h10v-2"/>',
  export: '<path d="M8 10V2.5M5 5.5l3-3 3 3M3 11.5v2h10v-2"/>',
  plus: '<path d="M8 3.5v9M3.5 8h9"/>',
  dots: '<circle cx="3.5" cy="8" r=".9" fill="currentColor"/><circle cx="8" cy="8" r=".9" fill="currentColor"/><circle cx="12.5" cy="8" r=".9" fill="currentColor"/>',
  branch: '<circle cx="4.5" cy="3.5" r="1.4"/><circle cx="4.5" cy="12.5" r="1.4"/><circle cx="11.5" cy="5" r="1.4"/><path d="M4.5 4.9v6.2M11.5 6.4c0 2.6-2.2 3.1-4.2 3.5-1.6.3-2.8 1-2.8 1.2"/>',
  undo: '<path d="M5.8 3.5 2.8 6.5l3 3"/><path d="M2.8 6.5h6.7a3.5 3.5 0 0 1 0 7H7.5"/>',
  redo: '<path d="m10.2 3.5 3 3-3 3"/><path d="M13.2 6.5H6.5a3.5 3.5 0 0 0 0 7h2"/>',
  sidebar: '<rect x="1.8" y="2.6" width="12.4" height="10.8" rx="2"/><path d="M6.2 2.6v10.8"/>',
  find: '<circle cx="7" cy="7" r="4.3"/><path d="m10.3 10.3 3.4 3.4"/>',
  focus: '<path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/>',
  reading: '<path d="M8 4.5C6.6 3.4 4.6 3 2 3v9.5c2.6 0 4.6.4 6 1.5 1.4-1.1 3.4-1.5 6-1.5V3c-2.6 0-4.6.4-6 1.5Z"/><path d="M8 4.5V14"/>',
  keyboard: '<rect x="1.5" y="3.8" width="13" height="8.6" rx="1.6"/><path d="M4.3 6.6h.1M6.8 6.6h.1M9.2 6.6h.1M11.7 6.6h.1M4.3 9.4h.1M11.7 9.4h.1M6.4 9.4h3.2"/>',
  file: '<path d="M4 2h5l3 3v9H4Z"/><path d="M9 2v3h3"/>',
  minus: '<path d="M3.5 8h9"/>',
  alert: '<path d="M8 2.3 14.2 13H1.8L8 2.3Z"/><path d="M8 6.4v3M8 11.2v.1"/>',
  left: '<path d="M9.5 4.5 6 8l3.5 3.5"/>',
  right: '<path d="M6.5 4.5 10 8l-3.5 3.5"/>',
  sun: '<circle cx="8" cy="8" r="2.8"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1"/>',
  moon: '<path d="M13 9.6A5.4 5.4 0 0 1 6.4 3 5.4 5.4 0 1 0 13 9.6Z"/>',
  bookmark: '<path d="M4.5 2.5h7v11L8 10.7l-3.5 2.8Z"/>',
  speaker: '<path d="M2.5 6.2h2.3l3.5-2.9v9.4L4.8 9.8H2.5Z"/><path d="M10.6 6a2.8 2.8 0 0 1 0 4M12.4 4.2a5.4 5.4 0 0 1 0 7.6"/>',
  close: '<path d="m4.5 4.5 7 7M11.5 4.5l-7 7"/>'
};

const one = selector => document.querySelector(selector);
const all = selector => [...document.querySelectorAll(selector)];
const options = new URLSearchParams(location.search);
const writing = one("#writing");
const pages = one("#pages");
const menu = one("#menu");
const sampleElements = TirProto.parse(TirProto.SAMPLE);
const sample = TirProto.layout(sampleElements);
TirProto.renderPages(pages, sample, {cur: 1});
one("#total").textContent = sample.scenes.length;
one("#issues").ariaLabel = sample.findings.length + " formatting findings";

function icon(name) {
  return `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
}
for (const button of all("[data-icon]")) {
  button.insertAdjacentHTML("afterbegin", icon(button.dataset.icon));
  if (button.ariaLabel && !button.title) button.title = button.ariaLabel;
}
one("#issues").append(sample.findings.length);

function theme(light) {
  document.documentElement.classList.toggle("light", light);
  for (const button of all(".theme")) {
    button.innerHTML = icon(light ? "moon" : "sun");
    button.title = button.ariaLabel = "Switch to " + (light ? "dark" : "light") + " theme";
    button.onclick = () => theme(!light);
  }
}
theme(false);

const COVERS = ["road", "lighthouse", "cinema", "desert", "bridge", "mountain", "fairground", "forest"];
function coverScore(cover, id) {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(cover + "\n" + id)) hash = Math.imul(hash ^ byte, 0x01000193);
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  return (hash ^ (hash >>> 16)) >>> 0;
}
function coverFor(id) {
  return COVERS.reduce((best, cover) => coverScore(cover, id) > coverScore(best, id) ? cover : best);
}

const shelf = [
  {id: "legacy:Salt Line", name: "Salt Line", draft: options.get("status") === "incoming" ? "THE WATERFRONT AT MIDNIGHT — NOVEMBER REWRITE, WORKING DRAFT" : "Rewrite", pages: sample.pages.length, drafts: 2, edited: "Edited today"},
  {id: "33358e2bc04f4524355f01db4b0f1270", name: "Low Tide", draft: "Second draft", pages: 12, drafts: 3, edited: "Yesterday"},
  {id: "4c3ca30488fc41b9479aad2d132785d0", name: "Afterimage", draft: "First draft", pages: 24, drafts: 1, edited: "Nov 19"},
  {id: "eaf36c98b91893b7f79bd5184a23d377", name: "Солярис: возвращение", draft: "First draft", pages: 96, drafts: 1, edited: "Nov 14"},
  {id: "52aa40118ce83370129386fcc80a2d57", name: "The Unbearable Lightness of Being a Night Ferry Captain", draft: "Polish", pages: 108, drafts: 4, edited: "Nov 9"},
  {id: "911af7aa209e00b49f3d6fd2afa92564", name: "Untitled Screenplay", draft: "First draft", pages: 1, drafts: 1, edited: "Nov 2", folder: "Untitled Screenplay"},
  {id: "09aacd172903c37654d533b94ebcb2b8", name: "Untitled Screenplay", draft: "First draft", drafts: 1, edited: "Oct 30", folder: "Untitled Screenplay 2"},
  {id: "8b9bda71368928332d9e910b5795a6a7", name: "Harbor", draft: "Table read", pages: 101, drafts: 2, edited: "Oct 21"},
  {id: "48ddbd63d8eef947148656033b145cc2", name: "Κάθαρσις", draft: "First draft", pages: 44, drafts: 1, edited: "Oct 3"},
  {id: "e526372ce84fd06c83719a7abf49a05d", name: "Last Light", draft: "Second draft", pages: 117, drafts: 2, edited: "Sep 18"},
  {id: "d61c3c0eba537efb8bd9c2fb66e1d82c", name: "Winterreise", draft: "First draft", pages: 9, drafts: 1, edited: "Aug 30"},
  {id: "24db11216549ee55172c33cf3def2f3f", name: "Nine", draft: "Shooting", pages: 92, drafts: 6, edited: "Jul 7"},
  {name: "Old Notes", problem: "Tir can’t open it. Its project file is damaged: draft 2 has no name."}
];
const libraries = {
  many: {projects: shelf, open: 0},
  closed: {projects: shelf.slice(0, 7), open: -1},
  single: {projects: shelf.slice(0, 1), open: 0},
  empty: {projects: [], open: -1},
  failed: {projects: [], open: -1, error: "The folder ~/Screenplays could not be read: permission denied."}
};
const library = libraries[options.get("library")] ?? {projects: shelf.slice(0, 3), open: 0};
const opened = () => library.projects[library.open];

const probe = document.createElement("canvas").getContext("2d");
function lettered(text) {
  return [...text].every(character => {
    probe.font = "32px Newsreader, monospace";
    const first = probe.measureText(character).width;
    probe.font = "32px Newsreader, sans-serif";
    return first === probe.measureText(character).width;
  });
}
function fitTitle() {
  const lettering = one(".featured .cover span");
  if (!lettering) return;
  const cover = lettering.parentElement;
  lettering.hidden = !lettered(lettering.textContent);
  if (lettering.hidden) return;
  for (const size of [10, 8, 7, 6]) {
    lettering.style.fontSize = size + "cqw";
    if (lettering.offsetHeight <= cover.offsetHeight * .22) return;
  }
  lettering.hidden = true;
}

function node(tag, className, text) {
  const made = document.createElement(tag);
  if (className) made.className = className;
  if (text !== undefined) made.textContent = text;
  return made;
}
function details(project) {
  const lines = [];
  if (project.problem) return lines;
  lines.push(project.draft + (project.pages ? " · " + project.pages + (project.pages === 1 ? " page" : " pages") : ""));
  lines.push(project.drafts + (project.drafts === 1 ? " draft" : " drafts") + " · " + project.edited);
  if (project.folder) lines.push("Folder “" + project.folder + "”");
  return lines;
}
function moreButton(project) {
  const more = node("button", "more");
  more.project = project;
  more.innerHTML = icon("dots");
  more.title = more.ariaLabel = "More for " + project.name + (project.folder ? ", folder “" + project.folder + "”" : "");
  return more;
}
function feature(project) {
  const article = node("article", "featured");
  const cover = node("div", "cover " + coverFor(project.id));
  const lettering = node("span", "", project.name);
  lettering.ariaHidden = "true";
  cover.append(lettering);
  const description = node("div", "description");
  const resume = node("a");
  resume.href = "#writing";
  resume.innerHTML = 'Resume writing <span aria-hidden="true">→</span>';
  description.append(node("span", "", "Open now"), node("h2", "", project.name),
    ...details(project).map(line => node("div", "", line)), resume);
  article.append(cover, description, moreButton(project));
  return article;
}
function row(project) {
  const article = node("article", project.problem ? "unreadable" : "");
  const text = node("div");
  const heading = node("h3");
  if (project.problem) {
    const cover = node("div", "cover");
    cover.innerHTML = icon("file");
    heading.textContent = project.name;
    const problem = node("div", "problem");
    problem.innerHTML = icon("alert");
    problem.append(node("span", "", project.problem));
    text.append(heading, problem);
    article.append(cover, text, moreButton(project));
    return article;
  }
  const open = node("button", "open", project.name);
  open.onclick = () => toast("Preview only · Only " + (opened()?.name ?? "the featured project") + " opens");
  heading.append(open);
  text.append(heading);
  for (const line of details(project)) text.append(node("div", "", line));
  article.append(node("div", "cover " + coverFor(project.id)), text, moreButton(project));
  return article;
}
const coverWatch = new ResizeObserver(fitTitle);
const projectFilter = one("#project-filter");
const clearProjectFilter = one("#clear-project-filter");
const projectKey = text => text.normalize("NFD").replace(/\p{M}/gu, "").replaceAll("’", "'").toLowerCase().toUpperCase();
projectFilter.oninput = renderProjects;
clearProjectFilter.onpointerdown = event => event.preventDefault();
clearProjectFilter.onclick = () => {
  projectFilter.value = "";
  renderProjects();
  projectFilter.focus();
};
one(".collection").onkeydown = event => {
  if (event.key !== "Escape" || event.isComposing || !projectFilter.value || one(":popover-open")) return;
  event.preventDefault();
  const focused = document.activeElement;
  const project = focused.closest("article")?.querySelector(".more").project;
  projectFilter.value = "";
  renderProjects();
  const more = all(".books .more").find(button => button.project === project);
  if (more) (focused.matches(".more") ? more : more.closest("article").querySelector(".open, a")).focus();
};
function renderProjects() {
  const books = one(".books");
  const {error} = library;
  const listed = library.projects.filter(project => !project.problem).length;
  projectFilter.parentElement.hidden = !listed;
  clearProjectFilter.hidden = !projectFilter.value;
  const words = projectKey(projectFilter.value).split(/\s+/).filter(Boolean);
  const projects = library.projects.filter(project => project.problem || words.every(word => projectKey(project.name).includes(word)));
  const open = projects.indexOf(opened());
  const matches = projects.filter(project => !project.problem).length;
  const total = listed ? listed + (listed === 1 ? " project" : " projects") : "";
  one("#tally").textContent = words.length ? matches + " of " + total : total;
  one("#no-project-matches").hidden = !words.length || matches > 0;
  const rest = projects.filter((_, index) => index !== open);
  books.className = "books" + (open < 0 ? " plain" : rest.length > 3 ? " below" : "");
  books.replaceChildren();
  coverWatch.disconnect();
  if (error || !library.projects.length) {
    const notice = node("div", "notice" + (error ? " failed" : ""));
    const heading = node("h2", "", error ? "Tir could not read the library" : "No projects yet");
    if (error) heading.insertAdjacentHTML("afterbegin", icon("alert"));
    notice.append(heading, node("p", "", error ?? "Start a new script, or bring one in from a Fountain or Final Draft file."));
    if (!error) notice.insertAdjacentHTML("beforeend", "<p>Your library lives in <code>~/Screenplays</code>.</p>");
    books.append(notice);
    return;
  }
  if (open >= 0) books.append(feature(projects[open]));
  if (rest.length) {
    const others = node("section", "others");
    if (open >= 0) others.append(node("h2", "", "Other projects"));
    others.append(...rest.map(row));
    books.append(others);
  }
  if (open >= 0) {
    one("#writing header strong").textContent = projects[open].name;
    coverWatch.observe(one(".featured .cover"));
    fitTitle();
  }
}
document.fonts.ready.then(fitTitle);

function place(popup, trigger) {
  popup.showPopover();
  const box = trigger.getBoundingClientRect();
  const x = Math.min(box.left, innerWidth - popup.offsetWidth - 8);
  const above = box.bottom + popup.offsetHeight + 12 > innerHeight;
  popup.style.left = Math.max(8, x) + "px";
  popup.style.top = Math.max(8, above ? box.top - popup.offsetHeight - 6 : box.bottom + 6) + "px";
}

function openMenu(trigger, labels, choose) {
  menu.replaceChildren();
  for (const entry of typeof labels === "function" ? labels() : labels) {
    if (entry === "-") {
      menu.append(node("hr"));
      continue;
    }
    if (entry instanceof Node) {
      menu.append(entry);
      continue;
    }
    const [label, hint] = Array.isArray(entry) ? entry : [entry];
    const item = node("button", label.startsWith("Delete") ? "danger" : "", label);
    if (hint) item.append(node("small", "", hint));
    item.onclick = () => {
      menu.hidePopover();
      choose?.(label);
    };
    menu.append(item);
  }
  place(menu, trigger);
}
function showMenu(trigger, labels, choose) {
  trigger.onclick = () => openMenu(trigger, labels, choose);
}

const sidebar = one("aside");
const edge = one(".sidebar-handle");
let sceneWidth = 280;
let docked = true;
let narrow;
let drag;
function scenes(open) {
  if (!narrow) docked = open;
  sidebar.hidden = !open;
  one("#scenes").setAttribute("aria-expanded", String(open));
}
function sizeScenes(width) {
  sceneWidth = Math.max(220, Math.min(width, 480, innerWidth - 860));
  writing.style.setProperty("--side-w", sceneWidth + "px");
  edge.setAttribute("aria-valuenow", sceneWidth);
}
function finishResize(cancel) {
  if (!drag) return;
  if (cancel) sizeScenes(drag.width);
  drag = null;
  edge.classList.remove("dragging");
}
function layoutScenes() {
  if (drag) {
    const {width} = drag;
    finishResize(false);
    sceneWidth = width;
  }
  const overlay = innerWidth < sceneWidth + 860;
  writing.style.setProperty("--side-w", sceneWidth + "px");
  if (overlay !== narrow) {
    narrow = overlay;
    if (narrow && sidebar.contains(document.activeElement)) pages.focus({preventScroll:true});
    sidebar.classList.toggle("overlay", narrow);
    edge.hidden = narrow;
    scenes(!narrow && docked);
  }
  if (!narrow) {
    edge.setAttribute("aria-valuemax", Math.min(480, innerWidth - 860));
    edge.setAttribute("aria-valuenow", sceneWidth);
  }
}
one("#scenes").onclick = () => scenes(sidebar.hidden);
addEventListener("resize", layoutScenes);
layoutScenes();
edge.onkeydown = event => {
  if (drag || event.altKey || event.ctrlKey || event.shiftKey || event.metaKey) return;
  const widths = {Home:220, End:480, ArrowLeft:sceneWidth - 16, ArrowRight:sceneWidth + 16, Enter:280};
  if (!Object.hasOwn(widths, event.key)) return;
  event.preventDefault();
  sizeScenes(widths[event.key]);
};
edge.ondblclick = () => sizeScenes(280);
edge.onpointerdown = event => {
  if (event.button || drag) return;
  event.preventDefault();
  edge.setPointerCapture(event.pointerId);
  drag = {id:event.pointerId, width:sceneWidth, x:event.clientX};
  edge.classList.add("dragging");
};
edge.onpointermove = event => {
  if (event.pointerId === drag?.id) sizeScenes(Math.round(drag.width + event.clientX - drag.x));
};
edge.onpointerup = event => {
  if (event.pointerId === drag?.id) finishResize(false);
};
edge.onlostpointercapture = event => {
  if (event.pointerId === drag?.id) finishResize(true);
};
addEventListener("keydown", event => {
  if (!drag || event.key !== "Escape") return;
  event.preventDefault();
  event.stopPropagation();
  finishResize(true);
}, true);

function moveScene(scene) {
  if (writing.matches(".reading,.title-open,.comparing")) return;
  const current = scene.n + 1;
  const choices = sample.scenes.filter(s => s !== scene).map(s =>
    `<label><input type="radio" name="before" value="${s.n}"><span>Before scene ${s.n}<small>${s.heading || "Empty heading"}</small></span></label>`);
  choices.push(`<label><input type="radio" name="before" value="${sample.scenes.length + 1}">End of script</label>`);
  modal(`Move scene ${scene.n}`, `<p>${scene.heading || "Empty heading"}</p><div class="choices" role="radiogroup" aria-label="Destination">${choices.join("")}</div>`,
    "Move", () => toast("Preview only · Sample script stays in order"), "move-scene");
  const confirm = one(".move-scene .primary");
  const selected = one(`.move-scene input[value="${current}"]`);
  selected.checked = true;
  selected.focus();
  confirm.disabled = true;
  one(".move-scene .choices").onchange = event => confirm.disabled = Number(event.target.value) === current;
}

const sceneRows = [];
for (const scene of sample.scenes) {
  const link = document.createElement("button");
  sceneRows.push(link);
  const heading = scene.heading.replace(/ - ([^-]+)$/, " <em>- $1</em>");
  link.innerHTML = `<span>${scene.n}</span><span class="slug">${heading}</span><span>p.\u00a0${scene.page}</span>`;
  link.title = scene.heading;
  link.oncontextmenu = event => {
    event.preventDefault();
    link.focus();
    moveScene(scene);
  };
  link.onkeydown = event => {
    if (event.key === "F10" && event.shiftKey) link.oncontextmenu(event);
  };
  link.onclick = () => {
    titlePage(false);
    one("nav [aria-current]")?.removeAttribute("aria-current");
    link.setAttribute("aria-current", "location");
    one(`[data-i="${scene.i}"]`).scrollIntoView({block: "center"});
    if (narrow) scenes(false);
  };
  one("nav").append(link);
}
one("nav button").setAttribute("aria-current", "location");

const sceneFilter = one("#scene-filter");
const clearFilter = one("#clear-filter");
function filterScenes() {
  const words = sceneFilter.value.toLowerCase().split(/\s+/).filter(Boolean);
  let shown = 0;
  for (const row of all("nav button")) {
    row.hidden = !words.every(word => row.title.toLowerCase().includes(word));
    if (!row.hidden) shown++;
  }
  one("#total").textContent = words.length ? `${shown} of ${sample.scenes.length}` : sample.scenes.length;
  one("#no-scenes").hidden = !words.length || shown > 0;
  clearFilter.hidden = !words.length;
}
function clearScenes() {
  sceneFilter.value = "";
  filterScenes();
}
sceneFilter.oninput = filterScenes;
sceneFilter.onkeydown = event => {
  if (event.key !== "Escape" || !sceneFilter.value) return;
  event.stopPropagation();
  clearScenes();
};
clearFilter.onpointerdown = event => event.preventDefault();
clearFilter.onclick = clearScenes;

function showPane(pane) {
  for (const name of ["scenes", "dialogue", "bookmarks"]) one(`#show-${name}`).setAttribute("aria-pressed", String(name === pane));
  one("#scene-browser").hidden = one("#total").hidden = pane !== "scenes";
  one("#dialogue").hidden = pane !== "dialogue";
  one("#bookmarks").hidden = pane !== "bookmarks";
}
one("#show-scenes").onclick = () => showPane("scenes");
one("#show-dialogue").onclick = () => showPane("dialogue");
one("#show-bookmarks").onclick = () => showPane("bookmarks");

const bookmarkList = one(".bookmark-list");
const bookmarks = [
  {word: "thermos", anchor: "A thermos rolls"},
  {word: "logbook in the chart drawer", anchor: "Does she still", mid: true, note: "How does Mara know where to look?"},
  {word: "hammers", detached: "Rain hammers a small island harbor.", note: "Bring back the rain before the ferry leaves."}
];
for (const mark of bookmarks) if (!mark.detached) {
  mark.i = sampleElements.findIndex(el => el.text?.includes(mark.anchor));
  mark.start = mark.mid ? sampleElements[mark.i].text.indexOf(mark.anchor) : 0;
}
const samplePassage = {...bookmarks[0]};
function editNote(mark) {
  modal(mark ? "Edit note" : "Add note", `<p>${one(".bookmarks-note").textContent}</p>
    <textarea rows="5" name="note" aria-label="Private note"></textarea>`, "Save note", data => {
    if (!mark) bookmarks.unshift(mark = {...samplePassage});
    mark.note = data.get("note");
    listBookmarks();
  }, "note-dialog");
  const field = one(".note-dialog textarea");
  field.value = mark?.note ?? "";
  field.oninput = () => one(".note-dialog .primary").disabled = !field.value.trim();
  field.oninput();
  field.onkeydown = event => {
    if (event.ctrlKey && event.key === "Enter") {
      event.preventDefault();
      one(".note-dialog .primary").click();
    }
  };
  field.focus();
}
one(".passage-note").onclick = () => editNote();
function listBookmarks() {
  bookmarkList.replaceChildren();
  one("#no-bookmarks").hidden = bookmarks.length > 0;
  for (const mark of bookmarks) {
    const item = node("li");
    const text = node("div", "speech-text bookmark-text");
    let body;
    if (mark.detached) {
      body = node("div", "bookmark-detached");
      body.append(node("div", "speech-place", "Detached: its text was deleted"));
      text.textContent = mark.detached;
    } else {
      body = node("button", "speech bookmark");
      const place = node("div", "speech-place");
      place.append(node("span", "", `Scene ${sample.sceneOf[mark.i]}`), node("span", "", `p. ${sample.pageOf[mark.i]}`));
      body.append(place);
      const rest = sampleElements[mark.i].text.slice(mark.start);
      const at = rest.indexOf(mark.word);
      text.append((mark.start ? "…" : "") + rest.slice(0, at), node("strong", "", mark.word), rest.slice(at + mark.word.length));
      body.onclick = () => {
        titlePage(false);
        one(`[data-i="${mark.i}"]`).scrollIntoView({block: "center"});
        if (narrow) scenes(false);
      };
    }
    body.append(text);
    const remove = node("button", "remove-bookmark");
    remove.innerHTML = icon("close");
    remove.title = mark.note ? "Remove note" : "Remove bookmark";
    remove.ariaLabel = `${remove.title} on \u201c${mark.word}\u201d`;
    remove.onclick = () => {
      bookmarks.splice(bookmarks.indexOf(mark), 1);
      listBookmarks();
    };
    item.append(body, remove);
    if (mark.note) {
      const details = node("div", "note-details");
      const edit = node("button", "note-edit", "Edit note…");
      edit.onclick = () => editNote(mark);
      details.append(node("div", "note-text", mark.note), edit);
      if (mark.detached) {
        const attach = node("button", "note-attach", "Attach to selection");
        attach.onclick = () => {
          delete mark.detached;
          Object.assign(mark, samplePassage);
          bookmarks.splice(bookmarks.indexOf(mark), 1);
          bookmarks.unshift(mark);
          listBookmarks();
        };
        details.append(attach);
      }
      item.append(details);
    }
    bookmarkList.append(item);
  }
}
listBookmarks();

const cast = new Map();
function addSpeech(i, name, cue, lines, partner) {
  if (!cast.has(name)) cast.set(name, []);
  cast.get(name).push({i, cue, lines, partner});
}
sampleElements.forEach((el, i) => {
  if (el.t === "dual") {
    addSpeech(i, el.a.name, el.a.name, [el.a.text], el.b);
    addSpeech(i, el.b.name, el.b.name, [el.b.text], el.a);
  } else if (el.t === "character") {
    const lines = [];
    for (let j = i + 1; ["paren", "dialogue"].includes(sampleElements[j]?.t); j++) lines.push(sampleElements[j].text);
    addSpeech(i, el.text, `${el.text} ${el.ext}`.trim(), lines);
  }
});
const dialogueList = one(".dialogue-list");
const backToSpeakers = one(".back-to-speakers");
const context = one(".speech-context");
function nearby(i) {
  const el = sampleElements[i];
  if (!el || el.t === "scene") return "";
  if (el.t === "dual") return el.b.name + "\n" + el.b.text;
  if (el.t === "character") return `${el.text} ${el.ext}`.trim() + "\n" + sampleElements[i + 1].text;
  if (!["paren", "dialogue"].includes(el.t)) return el.text;
  while (["paren", "dialogue"].includes(sampleElements[i].t)) i--;
  return `${sampleElements[i].text} ${sampleElements[i].ext}`.trim() + "\n" + el.text;
}
function speechesFor(name, current = cast.get(name)[0].i) {
  dialogueList.replaceChildren();
  const showContext = context.getAttribute("aria-pressed") === "true";
  for (const {i, cue, lines, partner} of cast.get(name)) {
    const item = node("li");
    const row = node("button", "speech");
    row.dataset.cue = i;
    if (i === current) row.setAttribute("aria-current", "location");
    const place = node("div", "speech-place");
    place.append(node("span", "", `Scene ${sample.sceneOf[i]}`), node("span", "", `p. ${sample.pageOf[i]}`));
    const text = node("div", "speech-text");
    text.append(node("strong", "", cue), "\n" + lines.join("\n"));
    row.append(place);
    const before = showContext && nearby(i - 1);
    const after = showContext && nearby(i + 1 + (partner ? 0 : lines.length));
    if (before) row.append(node("div", "speech-near", before));
    row.append(text);
    if (partner) {
      row.append(node("div", "speech-dual", "dual with " + partner.name));
      if (showContext) row.append(node("div", "speech-partner", partner.text));
    }
    if (after) row.append(node("div", "speech-near", after));
    place.id = `place-${i}`;
    text.id = `speech-${i}`;
    row.setAttribute("aria-labelledby", `${place.id} ${text.id}`);
    const details = [...row.querySelectorAll(".speech-near, .speech-dual, .speech-partner")];
    details.forEach((part, n) => part.id = `context-${i}-${n}`);
    if (details.length) row.setAttribute("aria-describedby", details.map(part => part.id).join(" "));
    row.onclick = () => {
      titlePage(false);
      one(".speech[aria-current]").removeAttribute("aria-current");
      row.setAttribute("aria-current", "location");
      one(`[data-i="${i}"]`).scrollIntoView({block: "center"});
      if (narrow) scenes(false);
    };
    item.append(row);
    dialogueList.append(item);
  }
  one(".back-to-speakers span").textContent = name;
  backToSpeakers.title = backToSpeakers.ariaLabel = "Back to speakers from " + name;
  one(".speech-head").hidden = false;
  one(".speech[aria-current]").scrollIntoView({block: "nearest"});
  if (document.activeElement !== context) backToSpeakers.focus();
}
context.onclick = () => {
  context.setAttribute("aria-pressed", String(context.getAttribute("aria-pressed") !== "true"));
  speechesFor(one(".back-to-speakers span").textContent, Number(one(".speech[aria-current]").dataset.cue));
};
function listSpeakers() {
  dialogueList.replaceChildren();
  one(".speech-head").hidden = true;
  for (const [name, speeches] of [...cast].sort((a, b) => b[1].length - a[1].length)) {
    const item = node("li");
    const speaker = node("button", "speaker");
    speaker.append(node("span", "", name), node("span", "", speeches.length));
    speaker.onclick = () => speechesFor(name);
    item.append(speaker);
    dialogueList.append(item);
    if (name === one(".back-to-speakers span").textContent) speaker.focus();
  }
}
listSpeakers();
backToSpeakers.onclick = listSpeakers;
one("aside").addEventListener("keydown", event => {
  if (event.key !== "Escape" || one("#dialogue").hidden || one(".speech-head").hidden) return;
  event.stopPropagation();
  listSpeakers();
});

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

pages.onscroll = showPage;

const levels = [50, 60, 70, 80, 90, 100, 110, 125, 150, 175, 200];
const scaleButton = one("#scale");
const smaller = one('footer [data-icon="minus"]');
const larger = one('footer [data-icon="plus"]');
let percent = innerWidth < 850 ? 80 : 100;
let fitMode = "";
let interfaceText = "Standard";
function zoom(value, fit = "") {
  fitMode = fit;
  percent = Math.max(50, Math.min(200, Math.floor(value)));
  one("#scale span").textContent = percent + "%";
  scaleButton.title = scaleButton.ariaLabel = `Zoom ${percent}%${fit ? " · " + fit : ""}`;
  smaller.disabled = percent === 50;
  larger.disabled = percent === 200;
  for (const sheet of sheets) sheet.style.zoom = percent / 100;
  if (!writing.hidden) go(current);
}
function fitPaper() {
  if (!fitMode || !pages.offsetWidth) return;
  const width = (pages.offsetWidth - 44) * 100 / 816;
  const height = (pages.offsetHeight - 48) * 100 / 1056;
  zoom(fitMode === "Fit width" ? width : Math.min(width, height), fitMode);
}
smaller.onclick = () => zoom(levels.findLast(step => step < percent));
larger.onclick = () => zoom(levels.find(step => step > percent));
scaleButton.onclick = event => {
  const choices = ["100%", "Fit width", "Fit page"].map(label => {
    const row = node("button", "zoom-choice", label);
    row.setAttribute("role", "menuitemradio");
    row.setAttribute("aria-checked", String(label === (fitMode || percent + "%")));
    row.onclick = () => {
      menu.hidePopover();
      if (label === "100%") zoom(100);
      else {
        fitMode = label;
        fitPaper();
      }
    };
    return row;
  });
  const sizes = node("div", "menu-group");
  sizes.setAttribute("role", "group");
  sizes.setAttribute("aria-label", "Interface text");
  const heading = node("p", "menu-heading", "Interface text");
  heading.setAttribute("aria-hidden", "true");
  sizes.append(heading, ...["Standard", "Large", "Larger"].map(label => {
    const row = node("button", "zoom-choice", label);
    row.setAttribute("role", "menuitemradio");
    row.setAttribute("aria-checked", String(label === interfaceText));
    row.onclick = () => {
      menu.hidePopover();
      interfaceText = label;
    };
    return row;
  }));
  openMenu(scaleButton, [...choices, "-", sizes]);
  if (!event.detail) (choices.find(row => row.matches("[aria-checked=true]")) || choices[0]).focus();
};
new ResizeObserver(fitPaper).observe(pages);
zoom(percent);

function navigate() {
  one("#panel").hidePopover();
  menu.hidePopover();
  writing.hidden = location.hash !== "#writing";
  one("#projects").hidden = !writing.hidden;
  if (!writing.hidden) showPage();
  else if (projectFilter.value) {
    projectFilter.value = "";
    renderProjects();
  }
}
window.onhashchange = navigate;
navigate();
