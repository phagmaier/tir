const element = one("#element");
const emphasis = all("#emphasis button");
const undo = one("[data-icon=undo]");
const redo = one("[data-icon=redo]");
const historySteps = [];
const undone = [];
const search = one("#search");
const query = one("#query");
let line = one(".caret").closest(".ln");

function refresh() {
  for (const button of emphasis) button.ariaPressed = String(line.classList.contains(button.ariaLabel.toLowerCase()) || (button.dataset.icon === "dual" && !!line.closest(".el-dual")));
  undo.disabled = !historySteps.length;
  redo.disabled = !undone.length;
}
function change(lines, edit) {
  const before = lines.map(node => node.cloneNode(true));
  edit();
  historySteps.push({lines, before});
  undone.length = 0;
  refresh();
}
function restore(from, to) {
  if (!from.length) return;
  closeSearch();
  const {lines, before} = from.pop();
  to.push({lines, before: lines.map(node => node.cloneNode(true))});
  lines.forEach((node, index) => {
    node.className = before[index].className;
    node.replaceChildren(...before[index].childNodes);
  });
  clearHits();
  refresh();
}
undo.onclick = () => restore(historySteps, undone);
redo.onclick = () => restore(undone, historySteps);
function chooseElement(name) {
  element.textContent = name + " ⌄";
  element.ariaLabel = "Element, " + name;
}
function activate(node) {
  line = node;
  const type = TirProto.ORDER.find(key => line.closest(".el-" + key));
  chooseElement(TirProto.LABELS[type] || "Dialogue");
  one(".caret")?.remove();
  line.insertAdjacentHTML("beforeend", '<span class="caret"></span>');
  refresh();
}
function format(name) {
  if (name === "Dual dialogue") {
    const pair = one(".el-dual");
    pair.scrollIntoView({block:"center"});
    activate(pair.querySelector(".ln"));
    return;
  }
  change([line], () => line.classList.toggle(name.toLowerCase()));
}
for (const button of emphasis) button.onclick = () => format(button.ariaLabel);
showMenu(one("#format"), formats, format);
showMenu(element, elements, chooseElement);
refresh();

let activeHit = 0;
function clearHits() {
  for (const hit of all(".hit")) {
    const parent = hit.parentNode;
    hit.replaceWith(hit.textContent);
    parent.normalize();
  }
}
function find(index = 0) {
  clearHits();
  const re = TirProto.findRegex({open:true, q:query.value, matchCase:one("#case").ariaPressed === "true", whole:one("#word").ariaPressed === "true"});
  if (re) {
    for (const row of all(".ln")) {
      const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      for (const text of nodes) {
        const parts = [];
        let start = 0;
        for (const match of text.data.matchAll(re)) {
          const hit = document.createElement("span");
          hit.className = "hit";
          hit.textContent = match[0];
          parts.push(text.data.slice(start,match.index), hit);
          start = match.index + match[0].length;
        }
        if (parts.length) text.replaceWith(...parts, text.data.slice(start));
      }
    }
  }
  const hits = all(".hit");
  const count = hits.length;
  activeHit = count ? (index + count) % count : 0;
  one("#count").textContent = !re ? "" : count ? (activeHit+1) + " of " + count : "No matches";
  for (const button of all("#up,#down,#replace,#replace-all")) button.disabled = !count;
  if (count) {
    hits[activeHit].classList.add("cur");
    hits[activeHit].scrollIntoView({block:"center"});
    revealWhileListening();
  }
}
function openSearch() {
  if (writing.matches(".title-open,.comparing")) titlePage(false);
  if (narrow) scenes(false);
  search.hidden = false;
  query.focus();
  query.select();
  find();
}
function closeSearch() {
  search.hidden = true;
  clearHits();
}
one("#writing header [data-icon=find]").onclick = openSearch;
one("#close-search").onclick = closeSearch;
query.oninput = () => find();
one("#down").onclick = () => find(activeHit + 1);
one("#up").onclick = () => find(activeHit - 1);
for (const toggle of all("#case,#word")) toggle.onclick = () => {
  toggle.ariaPressed = String(toggle.ariaPressed !== "true");
  find();
};
one("#expand").onclick = event => {
  const row = one("#replacement").parentNode;
  row.hidden = !row.hidden;
  event.currentTarget.setAttribute("aria-expanded", String(!row.hidden));
  (row.hidden ? query : one("#replacement")).focus();
  revealWhileListening();
};
function replaceHits(every) {
  const hits = all(every ? ".hit" : ".hit.cur");
  if (!hits.length) return;
  change([...new Set(hits.map(hit => hit.closest(".ln")))], () => {
    for (const hit of hits) hit.replaceWith(one("#replacement").value);
  });
  find(every ? 0 : activeHit);
}
one("#replace").onclick = () => replaceHits(false);
one("#replace-all").onclick = () => replaceHits(true);
query.onkeydown = event => {
  if (event.key === "Enter") find(activeHit + (event.shiftKey ? -1 : 1));
};
one("#replacement").onkeydown = event => {
  if (event.key === "Enter") replaceHits(false);
};

function suggest(anchor, heading, items, choose) {
  anchor.scrollIntoView({block:"center"});
  panel.className = "suggestions";
  panel.innerHTML = `<small>${heading}</small><div></div><small>↑ ↓ Choose　Enter Accept　Esc Close</small>`;
  const list = one("#panel div");
  for (const item of items) {
    const button = document.createElement("button");
    button.textContent = item;
    button.onclick = () => {
      panel.hidePopover();
      choose(item);
    };
    list.append(button);
  }
  place(panel, anchor.querySelector(".caret") ?? anchor);
  list.firstChild.focus({preventScroll:true});
}
function spelling() {
  const word = one(".sp");
  if (!word) return toast("No spelling findings");
  suggest(word,"Spelling", ["receive","receiver","Add to dictionary"], value => {
    change([word.closest(".ln")], () => word.replaceWith(value === "Add to dictionary" ? word.textContent : value));
  });
}
function complete() {
  const last = all(".el-scene .ln").at(-1);
  activate(last);
  const ghost = node("span", "ghost", "NIGHT");
  last.append(ghost);
  panel.onbeforetoggle = event => {
    if (event.newState === "closed") ghost.remove();
  };
  suggest(last,"Time of day", ["NIGHT","DAY","CONTINUOUS","LATER","MORNING","EVENING"], value => {
    change([last], () => last.textContent = last.textContent.replace(/ - [^-]*$/, " - " + value));
    activate(last);
  });
}
pages.onclick = event => {
  const row = event.target.closest(".ln");
  if (!row) return;
  activate(row);
  if (event.target.closest(".sp")) spelling();
  else if (row === all(".el-scene .ln").at(-1)) complete();
};
let issue = 0;
function nextFinding() {
  const marks = all(".mark");
  const mark = marks[issue++ % marks.length];
  mark?.scrollIntoView({block:"center"});
  mark?.focus({preventScroll:true});
}
one("#issues").hidden = !sample.findings.length;
one("#issues").onclick = nextFinding;

function askForNumber(label, count, start, chosen) {
  const field = document.createElement("input");
  field.type = "number";
  field.ariaLabel = label;
  field.min = 1;
  field.max = count;
  field.value = start;
  const readout = one("#page");
  readout.hidden = true;
  readout.after(field);
  field.onblur = () => {
    readout.hidden = false;
    field.remove();
  };
  field.onkeydown = event => {
    if (event.key === "Enter" && field.value && field.checkValidity()) {
      chosen(field.value - 1);
      field.blur();
    }
    if (event.key === "Escape") {
      event.stopPropagation();
      field.blur();
    }
  };
  field.select();
}
one("#page").onclick = () => askForNumber("Go to page", sheets.length, current + 1, go);
function goToScene() {
  const shown = sceneRows.indexOf(one("nav [aria-current]")) + 1;
  askForNumber("Go to scene", sceneRows.length, Math.max(shown, 1), index => sceneRows[index].click());
}

function focusMode() {
  if (reading) return;
  writing.classList.toggle("focus");
  writing.classList.remove("reveal");
}
one("#focus").onclick = focusMode;
let reading = false;
let focusBeforeReading = false;
function readingMode(on = !reading) {
  if (on === reading) return;
  if (on && writing.classList.contains("comparing")) titlePage(false);
  reading = on;
  if (on) focusBeforeReading = writing.classList.contains("focus");
  writing.classList.toggle("focus", !on && focusBeforeReading);
  writing.classList.remove("reveal");
  writing.classList.toggle("reading", on);
  one("#leave-reading").hidden = !on;
  one("#read").setAttribute("aria-pressed", String(on));
  one("#focus").setAttribute("aria-disabled", String(on));
}
one("#read").onclick = () => readingMode();
one("#leave-reading").onclick = () => readingMode(false);
const listening = one("#listening");
const listenPause = one("#listen-pause");
function revealWhileListening() {
  const match = one(".hit.cur");
  if (!match || listening.hidden) return;
  const top = one("#incoming").hidden ? search : one("#incoming");
  const middle = (top.getBoundingClientRect().bottom + listening.getBoundingClientRect().top) / 2;
  const box = match.getBoundingClientRect();
  pages.scrollTop += (box.top + box.bottom) / 2 - middle;
}
new ResizeObserver(revealWhileListening).observe(listening);
function readAloud() {
  const paused = !listening.hidden && listenPause.textContent === "Pause";
  listening.hidden = false;
  listening.querySelector("p").textContent = paused ? "Paused" : "Reading aloud";
  listenPause.textContent = paused ? "Resume" : "Pause";
  listenPause.title = listenPause.textContent + " · Ctrl+Shift+L";
  revealWhileListening();
}
function stopReadingAloud() {
  const hadFocus = listening.contains(document.activeElement);
  listening.hidden = true;
  if (hadFocus) pages.focus({preventScroll:true});
}
for (const control of listening.querySelectorAll("button")) control.onmousedown = event => event.preventDefault();
listenPause.onclick = readAloud;
one("#listen-stop").onclick = stopReadingAloud;
let typewriter = false;
function typewriterScrolling() {
  typewriter = !typewriter;
  toast(typewriter ? "Typewriter scrolling is on · Ctrl+Shift+T turns it off" : "Typewriter scrolling is off");
}
writing.onmousemove = event => {
  if (!writing.classList.contains("focus") || event.buttons) return;
  if (event.clientY < 5) writing.classList.add("reveal");
  if (event.clientY > one("#writing header").offsetHeight && !one(":popover-open")) writing.classList.remove("reveal");
};
document.addEventListener("keydown", event => {
  if (dialog.open || writing.hidden) return;
  const popup = one(":popover-open");
  if (popup) {
    const buttons = [...popup.querySelectorAll("button:enabled")];
    if (["ArrowUp","ArrowDown"].includes(event.key) && buttons.length) {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      buttons[(buttons.indexOf(document.activeElement) + step + buttons.length) % buttons.length].focus();
    }
    return;
  }
  const title = writing.matches(".title-open,.comparing");
  if (event.ctrlKey && event.shiftKey && event.key === "M" && !reading && !title) {
    event.preventDefault();
    editNote(bookmarks.find(mark => mark.note && !mark.detached));
    return;
  }
  if (event.key === "F6" && !event.shiftKey && !one("#incoming").hidden && event.target.closest("header, #search")) {
    event.preventDefault();
    loadChanges.focus();
    return;
  }
  if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === "l") {
    event.preventDefault();
    readAloud();
    return;
  }
  if (event.key === "Escape") {
    if (!listening.hidden && !event.target.closest("#search, #incoming, #sidebar, header, input, textarea")) stopReadingAloud();
    else if (event.target.closest("#incoming")) (title ? fields.elements.title : pages).focus({preventScroll:true});
    else if (!search.hidden) closeSearch();
    else if (title) titlePage(false);
    else if (reading) readingMode(false);
    else if (writing.classList.contains("focus")) focusMode();
    else if (narrow) scenes(false);
    return;
  }
  if (event.ctrlKey && event.key === "/") {
    event.preventDefault();
    shortcuts();
    return;
  }
  if (event.ctrlKey && ["-", "=", "+"].includes(event.key)) {
    event.preventDefault();
    (event.key === "-" ? smaller : larger).click();
    return;
  }
  if ((event.target.matches("input,textarea") && event.target.offsetWidth) || title) return;
  const key = event.key.toLowerCase();
  const commands = {f:openSearch, g:() => one("#page").click(), b:() => format("Bold"), i:() => format("Italic"),
    u:() => format("Underline"), z:() => (event.shiftKey ? redo : undo).click(), y:() => redo.click(),
    o:() => location.hash = "projects", s:() => toast("Preview only · No files written")};
  let command = event.ctrlKey && Object.hasOwn(commands, key) ? commands[key] : null;
  if (event.ctrlKey && event.shiftKey && key === "f") command = focusMode;
  if (event.ctrlKey && event.shiftKey && key === "t") command = typewriterScrolling;
  if (event.ctrlKey && event.shiftKey && key === "r") command = () => readingMode();
  if (event.ctrlKey && event.shiftKey && key === "g") command = goToScene;
  if (event.ctrlKey && event.altKey && key === "d") command = () => format("Dual dialogue");
  if (key === "f7") command = spelling;
  if (key === "f8") command = nextFinding;
  if (command) {
    event.preventDefault();
    command();
  }
});

function marks() {
  query.value = "the";
  openSearch();
  const word = one(".sp");
  const rows = all(".ln").filter(row => row.textContent.trim());
  const at = rows.indexOf(word.closest(".ln"));
  for (const row of rows.slice(Math.max(0, at - 4), Math.max(2, at - 2))) {
    const chosen = node("span", "sel");
    chosen.append(...row.childNodes);
    row.append(chosen);
  }
  word.scrollIntoView({block: "center"});
}

function forcedBreak() {
  const mark = one(".brk");
  mark.classList.add("cur");
  mark.scrollIntoView({block: "center"});
}

if (options.get("theme") === "light") theme(true);
const views = {
  dialogue:() => { scenes(true); showPane("dialogue"); speechesFor("MARA"); },
  bookmarks:() => { scenes(true); showPane("bookmarks"); },
  note:() => { scenes(true); showPane("bookmarks"); one(".note-edit").click(); },
  move:() => { scenes(true); moveScene(sample.scenes[0]); },
  keys:shortcuts, title:() => titlePage(true), spelling, complete, issue:nextFinding, marks, break:forcedBreak,
  listen:readAloud,
  "listen-find":() => { readAloud(); query.value = "Mara"; openSearch(); one("#expand").click(); },
  export:() => one("#export").click(),
  backup:() => backup(one("main:not([hidden]) .backup")),
  find:() => { query.value = "Mara"; openSearch(); },
  draft:() => one("#draft").click(),
  versions:() => openDrafts(true),
  compare:() => openDrafts(false, true),
  comparison:compareDrafts,
  import:() => one(".actions [data-icon=import]").click()
};
const view = options.get("view");
if (Object.hasOwn(views,view)) window.addEventListener("load", () => requestAnimationFrame(views[view]));
