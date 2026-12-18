const dialog = one("dialog");
const panel = one("#panel");
const notice = one("#notice");
let noticeTimer;
function toast(message) {
  clearTimeout(noticeTimer);
  notice.textContent = message;
  notice.hidden = false;
  noticeTimer = setTimeout(() => notice.hidden = true, 3200);
}

function modal(title, body, action, confirm, kind = "") {
  dialog.className = kind;
  dialog.innerHTML = `<form method="dialog">
    <h2 id="dialog-heading"></h2>${body}
    <div class="dialog-actions"><button type="button">${action ? "Cancel" : "Close"}</button>
    ${action ? '<button class="primary"></button>' : ""}</div></form>`;
  one("#dialog-heading").textContent = title;
  one(".dialog-actions button").onclick = () => dialog.close();
  if (action) one("dialog .primary").textContent = action;
  one("dialog form").onsubmit = event => {
    event.preventDefault();
    const data = new FormData(event.target);
    dialog.close();
    confirm?.(data);
  };
  dialog.showModal();
}

const formats = [["Bold","Ctrl+B"],["Italic","Ctrl+I"],["Underline","Ctrl+U"],["Dual dialogue","Ctrl+Alt+D"]];
const elements = TirProto.ORDER.map(key => [TirProto.LABELS[key], "Ctrl+" + TirProto.KEYS[key]]);
const bindings = {
  Elements: [...elements, ["New element","Enter"],["Change empty element","Tab"]],
  Format: [...formats, ["Centre","Ctrl+E"],["Page break","Ctrl+Enter"]],
  Editing: [["Undo","Ctrl+Z"],["Redo","Ctrl+Shift+Z / Ctrl+Y"],["Cut, copy, paste","Ctrl+X / Ctrl+C / Ctrl+V"],
    ["Select all","Ctrl+A"],["Accept suggestion","Enter / Tab"],["Dismiss suggestion","Esc"]],
  "Reading aloud": [["Read aloud, pause, resume","Ctrl+Shift+L"],["Stop reading aloud","Esc"]],
  Finding: [["Find and replace","Ctrl+F"],["Next, previous","Enter / Shift+Enter"],["Replace this match","Enter"],["Go to page","Ctrl+G"],["Go to scene","Ctrl+Shift+G"],["Previous, next scene","Alt+↑ / Alt+↓"],["Move a scene in Scenes","Shift+F10"],["Go back","Alt+←"],
    ["Bookmark the word or selection","Ctrl+Shift+B"],["Add or edit a note","Ctrl+Shift+M"],
    ["Next spelling","F7"],["Next formatting issue","F8"]],
  Window: [["Projects","Ctrl+O"],["Save now","Ctrl+S"],["Zoom in, out","Ctrl+= / Ctrl+−"],
    ["Focus mode","Ctrl+Shift+F"],["Reading mode","Ctrl+Shift+R"],["Typewriter scrolling","Ctrl+Shift+T"],["Cycle regions","F6 / Shift+F6"],["Back to script","Esc"],["Keyboard shortcuts","Ctrl+/"]]
};

function shortcuts() {
  const group = name => `<h3>${name}</h3>` + bindings[name].map(([label, keys]) =>
    `<div class="binding"><span>${label}</span><kbd>${keys}</kbd></div>`).join("");
  modal("Keyboard shortcuts", `<div class="columns">
    <div>${group("Elements")}</div><div>${group("Format")}${group("Editing")}${group("Reading aloud")}</div>
    <div>${group("Finding")}${group("Window")}</div></div>`, null, null, "shortcuts");
}
one('[data-icon="keyboard"]').onclick = shortcuts;

const states = {
  saved: ["cloudok", "Saved", "Backed up", "All changes have reached GitHub."],
  saving: ["clock", "Saving…", "Saving locally", "Backup follows after a few quiet minutes."],
  pending: ["pending", "Saved", "Backup pending", "Two local changes are waiting to be backed up."],
  sending: ["pending", "Saved", "Backing up…", "Sending your changes to GitHub."],
  offline: ["cloudoff", "Offline", "Saved locally", "Two changes are waiting. Tir will retry when GitHub is reachable."],
  paused: ["alert", "Backup paused", "Backup paused", "Move the unrecognised file out of your library before resuming."],
  failed: ["alert", "Backup failed", "Backup failed", "GitHub rejected the connection. Your local copy is saved."],
  unsaved: ["unsaved", "Not saved", "Changes are not saved", "The draft changed on disk. Export Final Draft to preserve your work, then import it as a new draft."],
  incoming: ["incoming", "Update waiting", "Update waiting", "Load the changes from your other computer when you’re ready."],
  off: ["cloudoff", "Saved locally", "No backup connected", "Your work is saved on this machine only."]
};
let status;
function setStatus(value) {
  status = Object.hasOwn(states, value) ? value : "saved";
  const [mark, label, heading, detail] = states[status];
  for (const button of all(".backup")) {
    button.innerHTML = icon(mark) + label;
    button.dataset.state = status;
    button.title = heading + ". " + detail;
    button.ariaLabel = label + ". " + button.title;
    button.onclick = () => backup(button);
  }
  one("#incoming").hidden = status !== "incoming";
}
setStatus(options.get("status"));
const loadChanges = one("#incoming button");
const incomingMessage = one("#incoming p");
loadChanges.onclick = () => {
  stopReadingAloud();
  setStatus("saved");
};
function fitIncomingMessage() {
  if (incomingMessage.scrollHeight > incomingMessage.clientHeight) incomingMessage.tabIndex = 0;
  else {
    if (document.activeElement === incomingMessage) loadChanges.focus();
    incomingMessage.removeAttribute("tabindex");
  }
}
new ResizeObserver(fitIncomingMessage).observe(incomingMessage);
incomingMessage.onkeydown = event => {
  const half = incomingMessage.clientHeight / 2;
  const step = {ArrowDown:40, ArrowUp:-40, PageDown:half, PageUp:-half};
  if (event.key === "Home") incomingMessage.scrollTop = 0;
  else if (event.key === "End") incomingMessage.scrollTop = incomingMessage.scrollHeight;
  else if (Object.hasOwn(step, event.key)) incomingMessage.scrollTop += step[event.key];
  else return;
  event.preventDefault();
};

function backup(button) {
  const [mark, label, heading, detail] = states[status];
  const action = {off: "Connect a repository…", paused: "Resume backup", unsaved: "Export Final Draft",
    incoming: "Load", sending: "Backing up…", saving: "Saving…"}[status] || "Back up now";
  panel.className = "backup-details";
  panel.dataset.state = status;
  panel.innerHTML = `<h2>${icon(mark)} ${heading}</h2><p>${detail}</p>
    <dl><dt>On this machine</dt><dd>${["unsaved","saving"].includes(status) ? label : "Saved"}</dd>
    ${status === "off" ? "" : '<dt>Last backup</dt><dd>2 minutes ago</dd><dt>Repository</dt><dd>writer/screenplays · private</dd>'}
    <dt>Library</dt><dd>~/Screenplays</dd></dl>
    <div class="dialog-actions">${status === "off" ? "" : '<button id="change">Change repository…</button>'}
    <button class="primary">${action}</button></div>`;
  const run = one("#panel .primary");
  run.disabled = ["sending","saving"].includes(status);
  if (one("#change")) one("#change").onclick = connect;
  run.onclick = () => {
    panel.hidePopover();
    if (status === "off") connect();
    else if (status === "unsaved") exportSample("fdx");
    else if (status === "offline") toast("Offline. Tir will retry automatically.");
    else {
      setStatus("saved");
      toast("Preview only · No remote contacted");
    }
  };
  place(panel, button);
}
function connect() {
  panel.hidePopover();
  modal("Connect a repository", '<p>Use a private GitHub repository. This preview uses sample data only.</p><label>Repository<input readonly value="github.com/writer/screenplays"></label>',
    "Review backup…", () => modal("Open backup?", "<p>Open writer/screenplays in a separate empty folder and restart Tir. The current library will stay intact.</p><p>~/Screenplays copy</p>",
      "Open backup", () => toast("Preview only · No files downloaded")));
}

function nameDialog(title, label, value, submit, done) {
  modal(title, '<label id="name-field"><span></span><input name="name" required pattern=".*\\S.*"></label>', submit, data => done(data.get("name").trim()));
  one("#name-field span").textContent = label;
  const input = one("#name-field input");
  input.value = value;
  input.select();
}

function remove(kind, name) {
  modal("Delete " + name + "?", "<p>This removes the " + kind + " from this machine. You can’t undo this in Tir.</p><p>A matching backup was found on GitHub.</p>",
    "Delete " + kind, () => toast("Preview only · Nothing deleted"), "destructive");
}
one(".books").onclick = event => {
  const more = event.target.closest(".more");
  if (!more) return;
  const project = more.project;
  openMenu(more, project.problem ? ["Delete folder…"] : ["Rename…", "-", "Delete project…"], choice => {
    if (choice === "Rename…") nameDialog("Rename project", "Project name", project.name, "Rename", value => {
      project.name = value;
      renderProjects();
    });
    else remove(project.problem ? "folder" : "project", project.name);
  });
};
renderProjects();
one(".actions [data-icon=plus]").onclick = () =>
  nameDialog("New project","Project name","Untitled Screenplay","Create", name => toast("Preview only · " + name));
one(".actions [data-icon=import]").onclick = () =>
  modal("Import screenplay", `<p>Sample file · Harbor.fdx</p>
    <label><input type="radio" name="where" checked> New project</label>
    <label><input type="radio" name="where"> Add a draft to the open project</label>`,
    "Import", () => modal("Import report", "<p>Harbor.fdx · Sample import</p><p>Page 3 · Unsupported text colour was removed. The original file is unchanged.</p>"));

const draftName = one("#draft .label");
function exportSample(extension) {
  toast("Preview only · Downloads/" + (opened()?.name ?? "Salt Line").replaceAll(" ", "-") + "." + extension);
}
function nameDraft(name) {
  draftName.textContent = name;
  one("#draft").title = one("#draft").ariaLabel = "Drafts, " + name;
  one("#belongs").textContent = name;
  for (const label of all("#comparison [data-current]")) label.textContent = name;
  if (status === "incoming") {
    incomingMessage.textContent = `“${name}” was changed on your other computer. Load it to continue from there.`;
    fitIncomingMessage();
  }
}
nameDraft(opened()?.draft ?? draftName.textContent);
function titlePageWarnings(choice) {
  const [title, credit, authors] = ["title", "credit", "authors"].map(name => fields.elements[name].value.trim());
  const warnings = [];
  if (choice !== "none" && !title) warnings.push("Title is blank. The “TITLE” in the preview is a placeholder and does not print.");
  if (choice === "standard" && credit && !authors) warnings.push(`Author(s) is blank, so no name prints under “${credit}”.`);
  return warnings;
}
function formattingWarnings() {
  const count = sample.findings.length;
  return count ? [`The script has ${count} formatting finding${count === 1 ? "" : "s"}, including any hidden where you are writing.`] : [];
}
function exportPdf() {
  modal("Export PDF", `<p>Print the active draft on white paper.</p>
    <label><input type="radio" name="title-page" value="standard" checked> Standard<small>The full title page, as its preview shows it.</small></label>
    <label><input type="radio" name="title-page" value="titleOnly"> Title only<small>The title in its usual place, and nothing else.</small></label>
    <label><input type="radio" name="title-page" value="none"> No title page<small>Opens on page 1 of the script.</small></label>
    <div class="warnings" role="status"></div>
    <p>Title only and No title page leave the writers’ details out of the title page and the PDF’s properties, but not out of the script, its scene bookmarks or the file name.</p>`,
    "Export PDF", () => exportSample("pdf"));
  const warn = choice => one("dialog .warnings").replaceChildren(...[...titlePageWarnings(choice), ...formattingWarnings()].map(text => {
    const warning = document.createElement("button");
    warning.type = "button";
    warning.innerHTML = icon("alert") + "<span></span>" + icon("right");
    warning.querySelector("span").textContent = text;
    warning.onclick = () => {
      dialog.close();
      toast("Preview only · Goes to the field or finding");
    };
    return warning;
  }));
  warn("standard");
  one("dialog form").onchange = event => warn(event.target.value);
}
showMenu(one("#export"), ["Export PDF…", "Export Final Draft", "Export Fountain"], name => {
  if (name === "Export PDF…") exportPdf();
  else if (name === "Export Final Draft") exportSample("fdx");
  else modal("Export Fountain?", "<p>Some formatting in this sample may change. Use Final Draft to keep editable formatting.</p>", "Export Fountain", () => exportSample("fountain"));
});
const recorded = ["Dec 15, 9:41 AM", "Dec 14, 6:02 PM", "Dec 14, 11:05 AM", "Dec 12, 4:47 PM", "Dec 12, 10:20 AM",
  "Dec 9, 8:15 PM", "Dec 3, 2:31 PM", "Nov 28, 9:58 AM", "Nov 21, 7:12 PM"];
function versionLine(text, mark) {
  const line = node("p", mark ? "warned" : "");
  line.innerHTML = mark ? icon(mark) : "<span></span>";
  line.append(node("span", "", text));
  return line;
}
function earlierVersions() {
  const section = node("div", "versions");
  const list = node("ol");
  list.ariaLabel = "Recorded versions, newest first";
  list.append(...recorded.map((date, at) => {
    const row = node("button", "", date);
    row.tabIndex = at === 0 ? 0 : -1;
    row.onclick = () => {
      menu.hidePopover();
      toast("Preview only · Sample draft stays open");
    };
    const item = node("li");
    item.append(row);
    return item;
  }));
  section.append(versionLine(recorded.length + " recorded versions"),
    versionLine("Older history wasn’t searched. Tir searches the latest 10,000 recordings.", "alert"),
    list, versionLine("Tir records saved edits after a few quiet minutes, and when you close it."));
  return section;
}
function counterparts() {
  const section = node("div", "counterparts");
  const row = node("button", "", "First draft");
  row.onclick = () => {
    menu.hidePopover();
    compareDrafts();
  };
  section.append(row);
  return section;
}
let versionsShown = false;
let counterpartsShown = false;
const draftEntries = () => [
  ["✓ " + draftName.textContent, "Today"], ["First draft", "Nov 12"], "-",
  ["Duplicate draft…", "opens the copy"], "Rename…",
  ["Compare with", counterpartsShown ? "⌃" : "⌄"], ...(counterpartsShown ? [counterparts()] : []),
  ["Earlier versions", versionsShown ? "⌃" : "⌄"],
  ...(versionsShown ? [earlierVersions()] : []), "-", "Delete draft…"
];
function chooseDraft(name) {
  if (name === "Delete draft…") remove("draft", draftName.textContent);
  else if (name === "Rename…") nameDialog("Rename draft", "Draft name", draftName.textContent, "Rename", nameDraft);
  else if (name === "Duplicate draft…") {
    nameDialog("Duplicate draft", "Name for the new draft", "", "Duplicate", nameDraft);
    const note = node("p", "", `Tir opens a copy of “${draftName.textContent}” with its title page. Edits to one draft won’t affect the other.`);
    note.id = "draft-duplicate-note";
    one("#name-field").before(note);
    one("#name-field input").setAttribute("aria-describedby", note.id);
  } else if (name === "Compare with") openDrafts(versionsShown, !counterpartsShown);
  else if (name === "Earlier versions") openDrafts(!versionsShown, counterpartsShown);
  else if (name === "First draft") toast("Preview only · Sample draft stays open");
}
function openDrafts(withVersions, withCounterparts = false) {
  versionsShown = withVersions;
  counterpartsShown = withCounterparts;
  openMenu(one("#draft"), draftEntries, chooseDraft);
}
one("#draft").onclick = () => openDrafts(false);

const fields = one("#fields");
function updateTitle() {
  const include = fields.elements.include.checked;
  fields.elements.date.parentElement.hidden = !include;
  for (const target of all("[data-field]")) {
    const key = target.dataset.field;
    target.textContent = key === "date" && !include ? "" : fields.elements[key].value;
  }
}
fields.oninput = updateTitle;
fields.onsubmit = event => event.preventDefault();
function titlePage(open) {
  writing.classList.remove("comparing");
  one("#comparison").hidden = true;
  writing.classList.toggle("title-open", open);
  one("#title-page").hidden = !open;
  one("#return").hidden = !open;
  if (open) {
    readingMode(false);
    closeSearch();
    if (narrow) scenes(false);
    updateTitle();
    fields.elements.title.focus();
  }
}
function compareDrafts() {
  readingMode(false);
  closeSearch();
  if (narrow) scenes(false);
  titlePage(false);
  writing.classList.add("comparing");
  one("#return").hidden = false;
  const list = one("#comparison");
  list.hidden = false;
  list.scrollTop = 0;
  list.focus();
}
one("aside [data-icon=file]").onclick = () => titlePage(true);
one("#return").onclick = () => titlePage(false);
