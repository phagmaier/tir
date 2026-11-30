//! In-app sync with the writer's other computer (brief, "Saving and
//! backup"; architecture, "Backup"). The page decides when to bring in
//! what GitHub has, since only it knows whether the draft on screen has
//! edits in hand; this side decides whether it is safe. Tir never merges
//! a draft's text: when GitHub is simply ahead, its files are written into
//! the library by the library's own write rules and the branch moves on to
//! GitHub's commit, as a fast-forward would. When both machines changed
//! the library, this side describes how (`describe`), the page plans the
//! combination file by file (`src/core/combine.ts`), and this side applies
//! the plan and records one commit with both histories as parents
//! (`combine`). Anything that is not Tir's, or that this version of Tir
//! cannot read, is refused whole.

use crate::files;
use crate::git::{self, Change, Git};
use crate::library;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::borrow::Cow;
use std::collections::{BTreeMap, BTreeSet};
use std::error::Error;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

/// The newest draft and project formats this version reads: the readers'
/// `DRAFT_VERSION` in `src/core/draft-file.ts` and `PROJECT_VERSION` in
/// `src/core/project-file.ts` (`sync.test.ts` checks they agree).
pub const DRAFT_VERSION: u64 = 1;
pub const PROJECT_VERSION: u64 = 2;

/// The pause when the other computer has a newer Tir.
pub const NEWER: &str = "Your other computer saved this library with a newer Tir. Update Tir on \
     this computer to keep syncing.";

/// What came of bringing GitHub's changes in, for the page.
#[derive(Serialize, Debug, PartialEq)]
#[serde(tag = "result", rename_all = "camelCase")]
pub enum BroughtIn {
    /// This machine has everything GitHub has, as Tir last heard it.
    UpToDate,
    /// The library now holds GitHub's work: what changed, path by path.
    Updated {
        changes: Vec<Change>,
        moves: Vec<crate::sync_moves::Move>,
    },
    /// GitHub changed the draft the page asked Tir to keep as it is, the
    /// one on screen, so nothing changed.
    Held,
    /// This machine has work GitHub lacks too, so nothing was brought in.
    Diverged,
    /// Tir will not bring this in, and why: backup pauses.
    Refused { reason: String },
    /// Bringing it in failed, and why; Tir tries again later.
    Failed { reason: String },
}

/// Why Tir will not bring in `changes`, including deletions of non-Tir paths.
pub fn refusal(changes: &[Change]) -> Option<String> {
    changes
        .iter()
        .map(|change| change.path.as_str())
        .find(|path| !backup_path(path))
        .map(unexpected)
}

fn backup_path(path: &str) -> bool {
    path == ".gitignore" || library::is_backup_path(path)
}

fn unexpected(path: &str) -> String {
    format!(
        "GitHub’s copy of the library holds “{path}”, which isn’t a Tir file, so Tir \
         brings nothing in. Remove it from the repository to keep syncing."
    )
}

enum Contents<'a> {
    Blob(&'a str),
    Planned(&'a [u8]),
}

fn snapshot(entries: &[Change]) -> BTreeMap<&str, Contents<'_>> {
    entries
        .iter()
        .filter_map(|file| Some((file.path.as_str(), Contents::Blob(file.after.as_deref()?))))
        .collect()
}

/// Checks the complete snapshot, including unchanged files, and every
/// draft named by each project. Git failures aren't content refusals.
pub fn validate_tree(git: &Git, root: &Path, tip: &str) -> Result<Option<String>, git::Error> {
    let entries = match git.changes(root, None, tip) {
        Ok(entries) => entries,
        Err(git::Error::Refused(reason)) => return Ok(Some(reason)),
        Err(error) => return Err(error),
    };
    validate_snapshot(git, root, &snapshot(&entries), unreadable)
}

fn validate_snapshot(
    git: &Git,
    root: &Path,
    files: &BTreeMap<&str, Contents<'_>>,
    damaged: impl Fn(&str) -> String,
) -> Result<Option<String>, git::Error> {
    for (&path, contents) in files {
        if !backup_path(path) {
            return Ok(Some(unexpected(path)));
        }
        let project = path.strip_suffix("/project.json");
        let draft = path.ends_with(".tir");
        if !draft && project.is_none() && path != "dictionary.txt" {
            continue;
        }
        let bytes = match contents {
            Contents::Blob(id) => Cow::Owned(git.blob(root, id)?),
            Contents::Planned(bytes) => Cow::Borrowed(*bytes),
        };
        if path == "dictionary.txt" {
            if std::str::from_utf8(&bytes).is_err() {
                return Ok(Some(damaged(path)));
            }
            continue;
        }
        let Ok(Value::Object(data)) = serde_json::from_slice::<Value>(&bytes) else {
            return Ok(Some(damaged(path)));
        };
        let (format, newest) = if draft {
            ("tir-draft", DRAFT_VERSION)
        } else {
            ("tir-project", PROJECT_VERSION)
        };
        let Some(version) = data.get("version").and_then(Value::as_f64) else {
            return Ok(Some(damaged(path)));
        };
        if data.get("format").and_then(Value::as_str) != Some(format)
            || version < 1.0
            || version.fract() != 0.0
        {
            return Ok(Some(damaged(path)));
        }
        if version > newest as f64 {
            return Ok(Some(NEWER.into()));
        }
        if let Some(folder) = project {
            let Some(drafts) = project_drafts(&data, version == 2.0) else {
                return Ok(Some(damaged(path)));
            };
            for file in drafts {
                let reference = format!("{folder}/drafts/{file}");
                if !files.contains_key(reference.as_str()) {
                    return Ok(Some(format!(
                        "“{path}” names a missing draft, “{reference}”, so Tir brings nothing in."
                    )));
                }
            }
        } else if !valid_draft(&data) {
            return Ok(Some(damaged(path)));
        }
    }
    Ok(None)
}

fn unreadable(path: &str) -> String {
    format!(
        "GitHub’s copy of “{path}” is damaged, so Tir brings nothing in. Open the library on your \
         other computer and save it again."
    )
}

// Keep these shape checks in step with the core's draft-file.ts and
// project-file.ts. Version is checked first: a newer file can hold anything.
fn keys(data: &Map<String, Value>, allowed: &[&str]) -> bool {
    data.keys().all(|key| allowed.contains(&key.as_str()))
}

fn identity(data: &Map<String, Value>) -> Option<&str> {
    data.get("id")?.as_str().filter(|id| !id.is_empty())
}

fn project_drafts(data: &Map<String, Value>, has_ids: bool) -> Option<BTreeSet<&str>> {
    let v1_project = ["format", "version", "name", "activeDraft", "drafts"];
    let v2_project = ["format", "version", "name", "activeDraft", "drafts", "id"];
    if !keys(data, if has_ids { &v2_project } else { &v1_project }) {
        return None;
    }
    if has_ids {
        identity(data)?;
    }
    data.get("name")?.as_str()?;
    let mut files = BTreeSet::new();
    let mut ids = BTreeSet::new();
    for draft in data.get("drafts")?.as_array()? {
        let draft = draft.as_object()?;
        if !keys(
            draft,
            if has_ids {
                &["name", "file", "id"]
            } else {
                &["name", "file"]
            },
        ) {
            return None;
        }
        draft.get("name")?.as_str()?;
        let file = draft.get("file")?.as_str()?;
        if !file.ends_with(".tir")
            || file.starts_with('.')
            || file.contains(['/', '\\', '\0'])
            || file.len() > 255
            || !files.insert(file)
        {
            return None;
        }
        if has_ids && !ids.insert(identity(draft)?) {
            return None;
        }
    }
    files
        .contains(data.get("activeDraft")?.as_str()?)
        .then_some(files)
}

fn valid_draft(data: &Map<String, Value>) -> bool {
    const TITLE_TEXT: &[&str] = &[
        "title",
        "credit",
        "authors",
        "source",
        "contact",
        "draftDate",
    ];
    keys(data, &["format", "version", "titlePage", "elements"])
        && data
            .get("titlePage")
            .and_then(Value::as_object)
            .is_some_and(|page| {
                page.len() == TITLE_TEXT.len() + 1
                    && TITLE_TEXT
                        .iter()
                        .all(|key| page.get(*key).is_some_and(Value::is_string))
                    && page.get("showDraftDate").is_some_and(Value::is_boolean)
            })
        && data
            .get("elements")
            .and_then(Value::as_array)
            .is_some_and(|elements| elements.iter().all(valid_element))
}

fn valid_element(value: &Value) -> bool {
    let Some(element) = value.as_object() else {
        return false;
    };
    let (Some(kind), Some(text)) = (
        element.get("type").and_then(Value::as_str),
        element.get("text").and_then(Value::as_str),
    ) else {
        return false;
    };
    if !matches!(
        kind,
        "sceneHeading"
            | "action"
            | "character"
            | "parenthetical"
            | "dialogue"
            | "transition"
            | "shot"
            | "general"
    ) {
        return false;
    }
    let mut length = None;
    element.iter().all(|(key, value)| match key.as_str() {
        "type" | "text" => true,
        "centred" | "pageBreakBefore" => value.as_bool() == Some(true),
        "dual" => kind == "character" && value.as_bool() == Some(true),
        "bold" | "italic" | "underline" => {
            let length = *length.get_or_insert_with(|| text.encode_utf16().count() as f64);
            value.as_array().is_some_and(|spans| {
                spans.iter().all(|span| {
                    let Some([start, end]) = span.as_array().map(Vec::as_slice) else {
                        return false;
                    };
                    let (Some(start), Some(end)) = (start.as_f64(), end.as_f64()) else {
                        return false;
                    };
                    start.fract() == 0.0
                        && end.fract() == 0.0
                        && start >= 0.0
                        && start < end
                        && end <= length
                })
            })
        }
        _ => false,
    })
}

/// Brings in what GitHub's `branch` has, as Tir last heard it, when this
/// branch is behind it and nothing more: the caller holds the library's
/// lock and has recorded the library's changes. `keep` names a draft that
/// must not change, as `folder/drafts/file.tir`, unless GitHub deleted it
/// and the page lets it go (`may_delete`).
pub fn fast_forward(
    git: &Git,
    root: &Path,
    branch: &str,
    keep: Option<&str>,
    may_delete: bool,
) -> BroughtIn {
    fast_forward_with(git, root, branch, keep, may_delete, |_| Ok(()))
}

pub(crate) fn fast_forward_with(
    git: &Git,
    root: &Path,
    branch: &str,
    keep: Option<&str>,
    may_delete: bool,
    after: impl FnMut(usize) -> io::Result<()>,
) -> BroughtIn {
    if let Some(brought) = recover_forward(git, root) {
        return brought;
    }
    match forward(git, root, branch, keep, may_delete, after) {
        Ok(brought) => brought,
        Err(error) => BroughtIn::Failed {
            reason: error.to_string(),
        },
    }
}

fn forward(
    git: &Git,
    root: &Path,
    branch: &str,
    keep: Option<&str>,
    may_delete: bool,
    after: impl FnMut(usize) -> io::Result<()>,
) -> Result<BroughtIn, Box<dyn Error>> {
    let Some(theirs) = git.heard(root, branch)? else {
        return Ok(BroughtIn::UpToDate);
    };
    let head = git.head(root)?;
    if let Some(head) = &head {
        if *head == theirs {
            return Ok(BroughtIn::UpToDate);
        }
        match git.merge_base(root, head, &theirs)? {
            // GitHub has nothing this branch lacks.
            Some(base) if base == theirs => return Ok(BroughtIn::UpToDate),
            Some(base) if base == *head => {}
            _ => return Ok(BroughtIn::Diverged),
        }
    }
    if git.changed(root)? {
        return Ok(BroughtIn::Diverged);
    }
    let changes = match git.changes(root, head.as_deref(), &theirs) {
        Ok(changes) => changes,
        Err(git::Error::Refused(reason)) => return Ok(BroughtIn::Refused { reason }),
        Err(error) => return Err(error.into()),
    };
    if let Some(reason) = forward_refusal(git, root, &changes, &theirs)? {
        return Ok(BroughtIn::Refused { reason });
    }
    let moves = crate::sync_moves::between(git, root, head.as_deref(), &theirs, &changes)?;
    if keep.is_some_and(|keep| {
        changes
            .iter()
            .any(|change| change.path == keep && (change.after.is_some() || !may_delete))
            || moves
                .iter()
                .any(|moved| moved.from == keep && moved.changed)
    }) {
        return Ok(BroughtIn::Held);
    }
    let writes = forward_writes(git, root, &changes)?;
    let application = library::prepare_application(root, &writes)?;
    git.forward_position(root, branch, head.as_deref(), &theirs)?;
    let plan = ForwardPlan {
        branch: branch.to_owned(),
        from: head,
        to: theirs,
        application,
    };
    files::create_new(&forward_journal(root), &serde_json::to_vec(&plan)?)?;
    apply_forward(git, root, &plan, &writes, after)?;
    Ok(BroughtIn::Updated { changes, moves })
}

const FORWARD_JOURNAL: &str = "tir-forward.json";

fn forward_journal(root: &Path) -> PathBuf {
    root.join(".git").join(FORWARD_JOURNAL)
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct ForwardPlan {
    branch: String,
    from: Option<String>,
    to: String,
    application: library::Application,
}

/// A journal may exist even after HEAD moved; never infer completion from
/// the branch alone. Unexpected errors looking for it also block recording.
pub(crate) fn forwarding(root: &Path) -> bool {
    !matches!(
        fs::symlink_metadata(forward_journal(root)),
        Err(error) if matches!(error.kind(), io::ErrorKind::NotFound | io::ErrorKind::NotADirectory)
    )
}

/// Resume an already authorized transaction without recording, fetching
/// or repeating the page's decision about its visible draft.
pub(crate) fn recover_forward(git: &Git, root: &Path) -> Option<BroughtIn> {
    match recover_forward_here(git, root) {
        Ok(brought) => brought,
        Err(error) => Some(BroughtIn::Failed {
            reason: error.to_string(),
        }),
    }
}

fn recover_forward_here(git: &Git, root: &Path) -> Result<Option<BroughtIn>, Box<dyn Error>> {
    let path = forward_journal(root);
    let malformed = || {
        io::Error::other(
            "Tir cannot read the unfinished incoming changes. \
        It has kept the plan and will not record a partly changed library.",
        )
    };
    match fs::symlink_metadata(&path) {
        Err(error)
            if matches!(
                error.kind(),
                io::ErrorKind::NotFound | io::ErrorKind::NotADirectory
            ) =>
        {
            return Ok(None);
        }
        Err(error) => return Err(error.into()),
        Ok(metadata) if !metadata.is_file() => return Err(malformed().into()),
        Ok(_) => {}
    }
    let plan: ForwardPlan = serde_json::from_slice(&fs::read(&path)?).map_err(|_| malformed())?;
    let object =
        |id: &str| matches!(id.len(), 40 | 64) && id.bytes().all(|byte| byte.is_ascii_hexdigit());
    if !object(&plan.to) || plan.from.as_deref().is_some_and(|from| !object(from)) {
        return Err(malformed().into());
    }
    if combining(root) || git.repository(root)? != git::Repository::Branch(plan.branch.clone()) {
        return Err(io::Error::other(
            "Tir cannot finish bringing in changes while another git operation or branch is active.",
        ).into());
    }
    git.forward_position(root, &plan.branch, plan.from.as_deref(), &plan.to)?;
    if let Some(from) = &plan.from
        && (from == &plan.to || !git.is_ancestor(root, from, &plan.to)?)
    {
        return Err(malformed().into());
    }
    let changes = git.changes(root, plan.from.as_deref(), &plan.to)?;
    if let Some(reason) = forward_refusal(git, root, &changes, &plan.to)? {
        return Err(io::Error::other(reason).into());
    }
    let moves = crate::sync_moves::between(git, root, plan.from.as_deref(), &plan.to, &changes)?;
    let writes = forward_writes(git, root, &changes)?;
    apply_forward(git, root, &plan, &writes, |_| Ok(()))?;
    Ok(Some(BroughtIn::Updated { changes, moves }))
}

fn forward_refusal(
    git: &Git,
    root: &Path,
    changes: &[Change],
    to: &str,
) -> Result<Option<String>, git::Error> {
    if let Some(reason) = refusal(changes) {
        return Ok(Some(reason));
    }
    validate_tree(git, root, to)
}

fn apply_forward(
    git: &Git,
    root: &Path,
    plan: &ForwardPlan,
    writes: &[library::Write],
    after: impl FnMut(usize) -> io::Result<()>,
) -> Result<(), Box<dyn Error>> {
    library::apply_application(root, writes, &plan.application, after)?;
    git.move_branch(root, &plan.branch, plan.from.as_deref(), &plan.to)?;
    fs::remove_file(forward_journal(root))?;
    // The result is already durable. If a crash resurrects this journal
    // before the directory sync, replaying it is harmless.
    let _ = files::sync_dir(&root.join(".git"));
    Ok(())
}

fn forward_writes(
    git: &Git,
    root: &Path,
    changes: &[Change],
) -> Result<Vec<library::Write>, git::Error> {
    let blob = |id: &Option<String>| -> Result<Option<Vec<u8>>, git::Error> {
        id.as_deref().map(|id| git.blob(root, id)).transpose()
    };
    changes
        .iter()
        .map(|change| {
            Ok(library::Write {
                path: change.path.clone(),
                was: blob(&change.before)?,
                bytes: blob(&change.after)?,
            })
        })
        .collect()
}

/// Where an unfinished combination keeps its plan, inside the repository:
/// if Tir stops part way, the next run finishes the same plan, so the same
/// divergence never gives a second copy of a clash.
const JOURNAL: &str = "tir-combine.json";

fn journal(root: &Path) -> PathBuf {
    root.join(".git").join(JOURNAL)
}

/// Whether a combination stopped part way: backup records nothing until it
/// is finished, as its files are half this machine's and half combined.
pub fn combining(root: &Path) -> bool {
    fs::symlink_metadata(journal(root)).is_ok()
}

/// A path either side changed since they parted, with its blob at the base
/// and on each side.
#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct Sides {
    pub path: String,
    pub base: Option<String>,
    pub ours: Option<String>,
    pub theirs: Option<String>,
}

/// A small file's text at the base and on each side.
#[derive(Serialize, Debug, PartialEq, Default)]
pub struct Texts {
    pub base: Option<String>,
    pub ours: Option<String>,
    pub theirs: Option<String>,
}

/// How the two sides differ, for the page to plan from (`src/core/combine.ts`).
#[derive(Serialize, Debug, PartialEq)]
pub struct Divergence {
    pub changes: Vec<Sides>,
    pub texts: BTreeMap<String, Texts>,
    pub files: BTreeMap<String, Vec<String>>,
    pub names: Vec<String>,
    pub moves: Vec<crate::sync_moves::Move>,
}

/// How the histories stand, for the page.
#[derive(Serialize, Debug)]
#[serde(tag = "result", rename_all = "camelCase")]
pub enum Described {
    UpToDate,
    /// GitHub is simply ahead: bring it in (`fast_forward`).
    Behind,
    Diverged {
        ours: String,
        theirs: String,
        host: String,
        divergence: Divergence,
    },
    /// A combination stopped part way: its plan, to apply again.
    Unfinished {
        plan: Plan,
    },
    Refused {
        reason: String,
    },
    Failed {
        reason: String,
    },
}

/// Where a combined file comes from.
#[derive(Serialize, Deserialize, Debug, PartialEq, Clone)]
#[serde(untagged)]
pub enum Source {
    /// A side's file, which may be absent when `optional`.
    Side {
        side: Side,
        path: String,
        #[serde(default)]
        optional: bool,
    },
    /// Text the page made: a combined project file or dictionary.
    Text { text: String },
}

#[derive(Serialize, Deserialize, Debug, PartialEq, Clone, Copy)]
#[serde(rename_all = "camelCase")]
pub enum Side {
    Ours,
    Theirs,
}

#[derive(Serialize, Deserialize, Debug, PartialEq, Clone)]
pub struct PlannedWrite {
    pub path: String,
    /// `None` deletes the path.
    pub source: Option<Source>,
}

/// What the page planned: the writes that turn this machine's library, at
/// commit `ours`, into the combined one with GitHub's `theirs`.
#[derive(Serialize, Deserialize, Debug, PartialEq, Clone)]
pub struct Plan {
    pub ours: String,
    pub theirs: String,
    pub writes: Vec<PlannedWrite>,
    /// What the page tells the writer once it is applied; kept unread.
    #[serde(default)]
    pub notes: serde_json::Value,
    /// Why the page will not combine, if it will not: backup pauses.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub refused: Option<String>,
}

/// What came of applying a plan, for the page.
#[derive(Serialize, Debug, PartialEq)]
#[serde(tag = "result", rename_all = "camelCase")]
pub enum Combination {
    /// The library holds both machines' work, recorded with both histories
    /// as parents: what changed from this machine's.
    Combined {
        changes: Vec<Change>,
    },
    /// The library or GitHub's history moved on since it was described.
    Stale,
    Refused {
        reason: String,
    },
    Failed {
        reason: String,
    },
}

/// This machine's name, for the copies it keeps: the kernel's hostname.
fn host() -> String {
    fs::read_to_string("/proc/sys/kernel/hostname")
        .ok()
        .map(|name| name.trim().to_owned())
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| "this computer".into())
}

/// Describes how this branch and GitHub's `branch`, as Tir last heard it,
/// differ since they parted, for the page to plan the combination; or the
/// plan of one that stopped part way. The caller holds the library's lock
/// and has recorded the library's changes, unless one stopped part way.
pub fn describe(git: &Git, root: &Path, branch: &str) -> Described {
    match describe_here(git, root, branch) {
        Ok(described) => described,
        Err(error) => Described::Failed {
            reason: error.to_string(),
        },
    }
}

fn describe_here(git: &Git, root: &Path, branch: &str) -> Result<Described, Box<dyn Error>> {
    if let Some(stopped) = unfinished(git, root)? {
        if git.head(root)?.as_deref() != Some(stopped.plan.ours.as_str()) {
            return Err(stopped_combination().into());
        }
        return Ok(Described::Unfinished { plan: stopped.plan });
    }
    let Some(theirs) = git.heard(root, branch)? else {
        return Ok(Described::UpToDate);
    };
    let Some(ours) = git.head(root)? else {
        return Ok(Described::Behind);
    };
    if ours == theirs {
        return Ok(Described::UpToDate);
    }
    let Some(base) = git.merge_base(root, &ours, &theirs)? else {
        return Ok(Described::Refused {
            reason: "GitHub’s history and this library’s don’t share a beginning, so Tir brings \
                     nothing in. Connect an empty repository, or clone this one as the library."
                .into(),
        });
    };
    if base == theirs {
        return Ok(Described::UpToDate);
    }
    if base == ours {
        return Ok(Described::Behind);
    }
    let mine = match git.changes(root, Some(&base), &ours) {
        Ok(changes) => changes,
        Err(git::Error::Refused(reason)) => return Ok(Described::Refused { reason }),
        Err(error) => return Err(error.into()),
    };
    if let Some(change) = mine
        .iter()
        .find(|change| change.path != ".gitignore" && !library::is_backup_path(&change.path))
    {
        return Ok(Described::Refused {
            reason: format!(
                "This library’s history holds “{}”, which isn’t a Tir file, so Tir brings nothing \
                 in.",
                change.path
            ),
        });
    }
    let theirs_changes = match git.changes(root, Some(&base), &theirs) {
        Ok(changes) => changes,
        Err(git::Error::Refused(reason)) => return Ok(Described::Refused { reason }),
        Err(error) => return Err(error.into()),
    };
    let remote_refusal = match refusal(&theirs_changes) {
        Some(reason) => Some(reason),
        None => validate_tree(git, root, &theirs)?,
    };
    if let Some(reason) = remote_refusal {
        return Ok(Described::Refused { reason });
    }
    let mut sides: BTreeMap<String, Sides> = BTreeMap::new();
    for change in mine {
        sides.insert(
            change.path.clone(),
            Sides {
                path: change.path,
                base: change.before.clone(),
                ours: change.after,
                theirs: change.before,
            },
        );
    }
    for change in theirs_changes {
        let entry = sides.entry(change.path.clone()).or_insert_with(|| Sides {
            path: change.path.clone(),
            base: change.before.clone(),
            ours: change.before.clone(),
            theirs: None,
        });
        entry.theirs = change.after;
    }
    let text = |commit: &str, path: &str| -> Result<Option<String>, Box<dyn Error>> {
        let Some(id) = git.entry(root, commit, path)? else {
            return Ok(None);
        };
        String::from_utf8(git.blob(root, &id)?)
            .map(Some)
            .map_err(|_| unreadable(path).into())
    };
    let texts_of = |path: &str| -> Result<Texts, Box<dyn Error>> {
        Ok(Texts {
            base: text(&base, path)?,
            ours: text(&ours, path)?,
            theirs: text(&theirs, path)?,
        })
    };
    let mut texts = BTreeMap::new();
    let mut files = BTreeMap::new();
    let folders: BTreeSet<&str> = sides
        .keys()
        .filter_map(|path| path.split_once('/').map(|(folder, _)| folder))
        .collect();
    for folder in folders {
        let project = format!("{folder}/project.json");
        texts.insert(project.clone(), texts_of(&project)?);
        let drafts = format!("{folder}/drafts");
        let mut names = git.names(root, &ours, Some(&drafts))?;
        names.extend(git.names(root, &theirs, Some(&drafts))?);
        names.extend(on_disk(&root.join(&drafts)));
        names.sort();
        names.dedup();
        files.insert(folder.to_owned(), names);
    }
    if let Some(dictionary) = sides.get("dictionary.txt")
        && dictionary.ours != dictionary.base
        && dictionary.theirs != dictionary.base
    {
        texts.insert("dictionary.txt".into(), texts_of("dictionary.txt")?);
    }
    // Hidden entries, such as `.gitignore`, are never a project's folder.
    let mut names = git.names(root, &ours, None)?;
    names.extend(git.names(root, &theirs, None)?);
    names.extend(on_disk(root));
    names.retain(|name| !name.starts_with('.'));
    names.sort();
    names.dedup();
    let changes: Vec<_> = sides.into_values().collect();
    let moves = crate::sync_moves::manifests(&texts, &changes);
    Ok(Described::Diverged {
        ours,
        theirs,
        host: host(),
        divergence: Divergence {
            changes,
            texts,
            files,
            names,
            moves,
        },
    })
}

/// The entries of the folder `dir` on disk, none when it is not there.
fn on_disk(dir: &Path) -> impl Iterator<Item = String> {
    fs::read_dir(dir)
        .into_iter()
        .flatten()
        .filter_map(|entry| entry.ok()?.file_name().into_string().ok())
}

#[derive(Deserialize, Serialize)]
struct StoppedCombination {
    plan: Plan,
    application: Option<library::Application>,
    commit: Option<String>,
}

fn stopped_combination() -> io::Error {
    io::Error::other(
        "Tir cannot safely finish the interrupted combination. It kept the recovery file and \
         left backup paused.",
    )
}

/// Keep incomplete work private. Only a journal whose prepared commit is
/// already published can be cleared without replaying the writes.
fn unfinished(git: &Git, root: &Path) -> Result<Option<StoppedCombination>, Box<dyn Error>> {
    let path = journal(root);
    let bytes = match fs::read(&path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error.into()),
    };
    let stopped = match serde_json::from_slice::<StoppedCombination>(&bytes) {
        Ok(stopped) => stopped,
        Err(_) => StoppedCombination {
            plan: serde_json::from_slice::<Plan>(&bytes).map_err(|_| stopped_combination())?,
            application: None,
            commit: None,
        },
    };
    if let Some(commit) = &stopped.commit
        && git.head(root)?.as_ref() == Some(commit)
    {
        fs::remove_file(&path)?;
        return Ok(None);
    }
    Ok(Some(stopped))
}

/// Applies the page's `plan` (`src/core/combine.ts`) to the library while
/// it is as described: each file Tir's own, from a side's commit or a text
/// the page made, written by the library's rules, then one commit with
/// this branch's and GitHub's histories as parents, which pushes as a
/// fast-forward. The plan is kept until the commit is made, so a run that
/// stopped part way is finished by the next as it was planned. The caller
/// holds the library's lock.
pub fn combine(git: &Git, root: &Path, branch: &str, plan: &Plan) -> Combination {
    combine_with(git, root, branch, plan, |_| Ok(()))
}

/// `combine`, calling `after` once each file is written: a test stops it
/// part way there, as a crash would.
pub(crate) fn combine_with(
    git: &Git,
    root: &Path,
    branch: &str,
    plan: &Plan,
    after: impl FnMut(usize) -> io::Result<()>,
) -> Combination {
    match combine_here(git, root, branch, plan, after) {
        Ok(combined) => combined,
        Err(error) => Combination::Failed {
            reason: error.to_string(),
        },
    }
}

fn combine_here(
    git: &Git,
    root: &Path,
    branch: &str,
    plan: &Plan,
    after: impl FnMut(usize) -> io::Result<()>,
) -> Result<Combination, Box<dyn Error>> {
    if let Some(reason) = &plan.refused {
        return Ok(Combination::Refused {
            reason: reason.clone(),
        });
    }
    let stopped = unfinished(git, root)?;
    if stopped
        .as_ref()
        .is_some_and(|stopped| stopped.plan != *plan)
        || git.head(root)?.as_deref() != Some(plan.ours.as_str())
    {
        return Ok(Combination::Stale);
    }
    // GitHub's commit as Tir heard it, or one before, with something this
    // branch lacks. Retain an interrupted journal if it cannot be finished.
    let heard = git.heard(root, branch)?;
    let current = match &heard {
        Some(heard) => git.is_ancestor(root, &plan.theirs, heard)?,
        None => false,
    };
    let Some(base) = git.merge_base(root, &plan.ours, &plan.theirs)? else {
        return Ok(Combination::Stale);
    };
    if !current || base == plan.ours || base == plan.theirs {
        return Ok(Combination::Stale);
    }
    if stopped.is_none() && git.changed(root)? {
        return Ok(Combination::Stale);
    }
    let incoming = match git.changes(root, Some(&base), &plan.theirs) {
        Ok(changes) => changes,
        Err(git::Error::Refused(reason)) => return Ok(Combination::Refused { reason }),
        Err(error) => return Err(error.into()),
    };
    let remote_refusal = match refusal(&incoming) {
        Some(reason) => Some(reason),
        None => validate_tree(git, root, &plan.theirs)?,
    };
    if let Some(reason) = remote_refusal {
        return Ok(Combination::Refused { reason });
    }
    let blob = |commit: &str, path: &str| -> Result<Option<Vec<u8>>, git::Error> {
        git.entry(root, commit, path)?
            .map(|id| git.blob(root, &id))
            .transpose()
    };
    let mut writes = Vec::new();
    let mut destinations = BTreeSet::new();
    for write in &plan.writes {
        let path = write.path.as_str();
        if !backup_path(path) {
            return Ok(refused_path(path));
        }
        if !destinations.insert(path) {
            return Ok(Combination::Refused {
                reason: format!(
                    "Tir’s plan writes “{path}” more than once, so it combined nothing."
                ),
            });
        }
        let bytes = match &write.source {
            None => None,
            Some(Source::Text { text }) => {
                if !path.ends_with("/project.json") && path != "dictionary.txt" {
                    return Ok(refused_path(path));
                }
                Some(text.clone().into_bytes())
            }
            Some(Source::Side {
                side,
                path: from,
                optional,
            }) => {
                if !backup_path(from) {
                    return Ok(refused_path(from));
                }
                let commit = match side {
                    Side::Ours => &plan.ours,
                    Side::Theirs => &plan.theirs,
                };
                match blob(commit, from)? {
                    Some(bytes) => Some(bytes),
                    None if *optional => continue,
                    None => {
                        return Ok(Combination::Failed {
                            reason: format!("“{from}” is not in the history Tir planned from."),
                        });
                    }
                }
            }
        };
        let ours = blob(&plan.ours, path)?;
        if bytes == ours {
            continue;
        }
        writes.push(library::Write {
            path: path.to_owned(),
            was: ours,
            bytes,
        });
    }
    let entries = git.changes(root, None, &plan.ours)?;
    let mut selected = snapshot(&entries);
    for write in &writes {
        if let Some(bytes) = &write.bytes {
            selected.insert(&write.path, Contents::Planned(bytes));
        } else {
            selected.remove(write.path.as_str());
        }
    }
    let damaged =
        |path: &str| format!("“{path}” in Tir’s plan is damaged, so it combined nothing.");
    if let Some(reason) = validate_snapshot(git, root, &selected, damaged)? {
        return Ok(Combination::Refused { reason });
    }

    let mut stopped = match stopped {
        Some(stopped) => stopped,
        None => {
            let application = library::prepare_application(root, &writes)?;
            if let Some(path) = git.ignored_write(root, &writes)? {
                return Ok(Combination::Refused {
                    reason: format!(
                        "Git ignores “{path}”, so Tir cannot record all the combined files. \
                         Change the ignore rules to keep syncing."
                    ),
                });
            }
            let stopped = StoppedCombination {
                plan: plan.clone(),
                application: Some(application),
                commit: None,
            };
            files::replace(&journal(root), &serde_json::to_vec(&stopped)?)?;
            stopped
        }
    };
    // Old journals held only the plan. Replay those without aliases, and
    // only if the shared preflight accepts each original or written path.
    let application = stopped.application.get_or_insert_with(Default::default);
    library::apply_application(root, &writes, application, after)?;
    let (commit, changes) = git.commit_both(root, &plan.ours, &plan.theirs, &writes)?;
    stopped.commit = Some(commit.clone());
    files::replace(&journal(root), &serde_json::to_vec(&stopped)?)?;
    git.publish_combination(root, branch, &plan.ours, &commit)?;
    let _ = fs::remove_file(journal(root));
    Ok(Combination::Combined { changes })
}

fn refused_path(path: &str) -> Combination {
    Combination::Refused {
        reason: format!("“{path}” is not a Tir file, so Tir combined nothing."),
    }
}
