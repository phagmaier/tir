//! The library (architecture, "Library on disk"): the folder holding the
//! writer's projects, each a folder with its `project.json` and its drafts
//! in `drafts/`, each draft with its Fountain copy beside it. The interface
//! makes every name and every file's text (`src/core/file-names.ts`,
//! `project-file.ts`, `draft-file.ts`, `fountain/write.ts`); this side
//! takes names from it, never paths, and refuses any name that is not one
//! entry of its folder, and refuses links as library entries. Each change
//! keeps every project whole if Tir stops part way: a `project.json` names
//! only drafts that are there.

use crate::files;
use crate::git::{DraftDates, Git};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs::{self, OpenOptions};
use std::hash::{DefaultHasher, Hasher};
use std::io::{self, Read};
use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::UNIX_EPOCH;

const PROJECT: &str = "project.json";
const DRAFTS: &str = "drafts";
const DRAFT: &str = ".tir";
const COPY: &str = ".fountain";
/// The words the writer adds to spell check's dictionary, one a line, in the
/// library so that they are backed up with the scripts.
const DICTIONARY: &str = "dictionary.txt";
/// The longest word, in bytes, the dictionary takes.
const LONGEST_WORD: usize = 100;

/// The library's folder, found when Tir starts, or why there is none.
pub struct Library {
    root: Result<PathBuf, String>,
    /// The folder Tir locked at launch (`instance.rs`): no command works in
    /// another found at the library's path later.
    held: OnceLock<Folder>,
    /// The library the settings file named when Tir started.
    configured: Option<String>,
    /// One command at a time, so a change checks and writes a project file
    /// that no other change is writing; backup holds it too while it
    /// records the library's changes in git.
    busy: Arc<Mutex<()>>,
    /// For each draft, by project folder and file, the fingerprint of the
    /// text Tir last wrote there or read to show: a save refuses to replace
    /// a draft that has changed since, as a `git pull` changes it.
    known: Mutex<HashMap<(String, String), u64>>,
    draft_dates: Mutex<DraftDates>,
}

impl Library {
    pub fn new(root: Option<PathBuf>, configured: Option<String>) -> Self {
        Library {
            root: root
                .ok_or_else(|| "Tir could not find the home folder, where the library is.".into()),
            held: OnceLock::new(),
            configured,
            busy: Arc::default(),
            known: Mutex::default(),
            draft_dates: Mutex::default(),
        }
    }

    /// The library's folder, or why there is none.
    pub fn root(&self) -> Result<&Path, &str> {
        self.root.as_deref().map_err(String::as_str)
    }

    /// Tir holds `folder`, locked, as its library: from now on each command
    /// refuses to work in any other folder at the library's path.
    pub fn hold(&self, folder: Folder) {
        let _ = self.held.set(folder);
    }

    /// The lock each command holds, for backup to hold while it records.
    pub fn busy(&self) -> Arc<Mutex<()>> {
        self.busy.clone()
    }

    /// The settings file's `library` when Tir started, which only the writer,
    /// editing the file, or opening a backup elsewhere changes: the page may
    /// not name another.
    pub fn configured(&self) -> Option<&str> {
        self.configured.as_deref()
    }

    /// Waits for the command running, if one is, so that Tir never exits
    /// part way through a change or a save.
    pub fn finish_commands(&self) {
        drop(self.busy.lock());
    }

    /// Gives each draft of `listing` its edit date from Git's history where
    /// a checkout made the file's own newer (`git::DraftDates`). Run with
    /// the library's lock let go: Git can take seconds, and no save need
    /// wait for a date.
    fn date(&self, root: &Path, git: &Git, listing: &mut Listing) {
        let drafts = listing.projects.iter_mut().flat_map(|project| {
            let folder = project.folder.as_str();
            project
                .edited
                .iter_mut()
                .map(move |(file, time)| (folder, file.as_str(), time))
        });
        self.draft_dates
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .prefer_committed(git, root, drafts);
    }

    fn known(&self) -> MutexGuard<'_, HashMap<(String, String), u64>> {
        self.known
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// What the draft `draft` of the project `folder` held when Tir last
    /// wrote it or read it to show, if Tir has.
    fn holds(&self, folder: &str, draft: &str) -> Option<u64> {
        self.known()
            .get(&(folder.to_owned(), draft.to_owned()))
            .copied()
    }

    /// Tir wrote `text` to the draft, or read it there to show it.
    fn saw(&self, folder: &str, draft: &str, text: &str) {
        self.known().insert(
            (folder.to_owned(), draft.to_owned()),
            fingerprint(text.as_bytes()),
        );
    }

    /// The draft has moved to the file `to` of its project.
    fn moved(&self, folder: &str, draft: &str, to: &str) {
        let mut known = self.known();
        if let Some(text) = known.remove(&(folder.to_owned(), draft.to_owned())) {
            known.insert((folder.to_owned(), to.to_owned()), text);
        }
    }

    /// The draft has gone.
    fn forget(&self, folder: &str, draft: &str) {
        self.known().remove(&(folder.to_owned(), draft.to_owned()));
    }

    /// Saves the draft (`write_draft`), refusing to replace it once it has
    /// changed since Tir saw it, and remembers what it then holds: also
    /// after a save whose draft was written but whose copy failed, so the
    /// next save is not taken for one over another program's change.
    fn save(
        &self,
        root: &Path,
        folder: &str,
        draft: &str,
        text: &str,
        copy: &str,
    ) -> io::Result<()> {
        let saved = write_draft(root, folder, draft, text, copy, self.holds(folder, draft));
        if saved.is_ok() || read_draft(root, folder, draft).is_ok_and(|held| held == text) {
            self.saw(folder, draft, text);
        }
        saved
    }

    /// Checks or repairs the generated copy of the draft just opened. The
    /// draft must still be the one used to generate `copy`; it is never written.
    fn reconcile_copy(
        &self,
        root: &Path,
        folder: &str,
        draft: &str,
        copy: &str,
    ) -> io::Result<bool> {
        let was = self
            .holds(folder, draft)
            .ok_or_else(|| refused("Tir has not opened this draft.".into()))?;
        let gone = |error| taken_away(error, draft);
        let dir = project_dir(root, folder).map_err(gone)?;
        let drafts = drafts_dir(&dir).map_err(gone)?;
        let file = drafts.join(draft_entry(draft)?);
        let copy_file = checked_copy_path(&file)?;
        if copy_matches(&copy_file, copy.as_bytes())? {
            check_draft(&file, Some(was))?;
            // A prior write may have renamed the copy but failed to sync.
            files::sync_dir(&drafts)?;
            return Ok(false);
        }
        files::replace_checked(&copy_file, copy.as_bytes(), || {
            check_draft(&file, Some(was))
        })?;
        Ok(true)
    }

    /// The project `folder` has moved to the folder `to`, or gone if `None`.
    fn moved_project(&self, folder: &str, to: Option<&str>) {
        let mut known = self.known();
        let drafts: Vec<_> = known
            .keys()
            .filter(|(project, _)| project == folder)
            .cloned()
            .collect();
        for key in drafts {
            if let Some(text) = known.remove(&key)
                && let Some(to) = to
            {
                known.insert((to.to_owned(), key.1), text);
            }
        }
    }
}

/// A fingerprint of a draft's text, enough to tell whether a file still
/// holds what Tir last saw there.
pub fn fingerprint(text: &[u8]) -> u64 {
    let mut hasher = DefaultHasher::new();
    hasher.write(text);
    hasher.finish()
}

/// A folder as the system knows it, whatever path reaches it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Folder {
    device: u64,
    inode: u64,
}

impl Folder {
    pub fn of(metadata: &fs::Metadata) -> Self {
        Folder {
            device: metadata.dev(),
            inode: metadata.ino(),
        }
    }

    pub fn inode(self) -> u64 {
        self.inode
    }
}

/// Refuses the library `root` unless its path still reaches `held`, the
/// folder Tir locked at launch. A folder put in its place, or the library
/// moved or deleted, while Tir runs is not the one Tir holds, and another
/// Tir may lock it. The refusal is `changed`: saving again cannot help.
pub fn still_held(root: &Path, held: Folder) -> io::Result<()> {
    if fs::metadata(root).is_ok_and(|now| Folder::of(&now) == held) {
        return Ok(());
    }
    Err(io::Error::other(Changed(format!(
        "The library folder {} is not the one Tir opened: it was moved, replaced or deleted \
         while Tir was open. Tir will not read or write it until you close Tir and open it again.",
        root.display()
    ))))
}

/// The library's folder: the one the settings file names, `configured`,
/// when it is a full path or starts with `~/`; otherwise `Screenplays` in
/// `sandbox` (`TIR_CONFIG_DIR`) when that is set, so that a trial run never
/// reaches the writer's library, or else in the home folder.
pub fn root(
    configured: Option<&str>,
    home: Option<&Path>,
    sandbox: Option<&Path>,
) -> Option<PathBuf> {
    let named = configured.and_then(|path| {
        let path = match path.strip_prefix('~') {
            Some("") => home?.to_path_buf(),
            Some(rest) => home?.join(rest.strip_prefix('/')?),
            None => PathBuf::from(path),
        };
        path.is_absolute().then_some(path)
    });
    named.or_else(|| Some(sandbox.or(home)?.join("Screenplays")))
}

/// `root` as the writer would type it, from `~` when it is in `home`: the
/// Projects screen shows where the library is when it is empty.
pub fn shown(root: &Path, home: Option<&Path>) -> String {
    match home.and_then(|home| root.strip_prefix(home).ok()) {
        Some(rest) if rest.as_os_str().is_empty() => "~".into(),
        Some(rest) => format!("~/{}", rest.display()),
        None => root.display().to_string(),
    }
}

/// What the library holds, for the interface to read.
#[derive(Serialize, Debug, Default, PartialEq)]
pub struct Listing {
    /// Every entry that is not hidden, folder or not, in name order: a new
    /// project's folder may be none of them.
    names: Vec<String>,
    /// Every folder that is not hidden, in name order.
    projects: Vec<Listed>,
}

/// One folder of the library.
#[derive(Serialize, Debug, PartialEq)]
pub struct Listed {
    folder: String,
    /// Its `project.json`'s text, which the interface reads; `None` when it
    /// cannot be read, as `problem` says.
    text: Option<String>,
    problem: Option<String>,
    /// The entries of its `drafts` folder, which no new draft may replace.
    files: Vec<String>,
    /// Each draft's edit date in milliseconds since 1970, informed by Git
    /// history when checkout made the file's modification time newer.
    edited: BTreeMap<String, f64>,
    /// What the folder holds as listed (`project_version`), which Delete
    /// must find unchanged; empty when it could not be read.
    version: String,
}

/// The library's projects; none when there is no library yet.
fn list(root: &Path) -> io::Result<Listing> {
    let mut listing = Listing::default();
    let entries = match fs::read_dir(root) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(listing),
        entries => entries?,
    };
    for entry in entries {
        let entry = entry?;
        // A name that is not UTF-8 is none Tir makes or could give.
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        if name.starts_with('.') {
            continue;
        }
        // Not through links: a link to a folder elsewhere is no project.
        if entry.file_type()?.is_dir() {
            listing.projects.push(listed(&entry.path(), name.clone()));
        }
        listing.names.push(name);
    }
    listing.names.sort();
    listing.projects.sort_by(|a, b| a.folder.cmp(&b.folder));
    Ok(listing)
}

fn listed(dir: &Path, folder: String) -> Listed {
    // Taken first: a change after it, to what is listed below, makes
    // Delete refuse rather than remove something the list did not show.
    let version = project_version(dir).unwrap_or_default();
    let (text, problem) = match read_project(dir) {
        Ok(text) => (Some(text), None),
        Err(error) => (
            None,
            Some(match error.kind() {
                io::ErrorKind::NotFound => "The project file is missing.".to_string(),
                io::ErrorKind::InvalidData => {
                    "The project file is damaged: it is not UTF-8 text.".to_string()
                }
                io::ErrorKind::InvalidInput => {
                    "The project file is a link or a folder, not a file.".to_string()
                }
                _ => format!("The project file could not be read ({error})."),
            }),
        ),
    };
    let drafts = drafts_dir(dir).ok();
    let files = drafts
        .as_deref()
        .and_then(|drafts| entry_names(drafts).ok())
        .unwrap_or_default();
    let edited = drafts
        .map(|drafts| draft_times(&drafts, &files))
        .unwrap_or_default();
    Listed {
        folder,
        text,
        problem,
        files,
        edited,
        version,
    }
}

/// A token for what the project folder `dir` holds: the name, kind, inode,
/// size and modification and change times of each entry, and of each entry
/// of its `drafts` folder. Writing, replacing, adding or removing anything
/// there, as a `git pull` does, changes it; moving `dir` itself does not.
fn project_version(dir: &Path) -> io::Result<String> {
    fn entries(hasher: &mut DefaultHasher, dir: &Path, drafts: bool) -> io::Result<()> {
        let mut found = fs::read_dir(dir)?
            .map(|entry| {
                let entry = entry?;
                // Not through links: the entry's own.
                Ok((entry.file_name(), entry.metadata()?))
            })
            .collect::<io::Result<Vec<_>>>()?;
        found.sort_by(|a, b| a.0.cmp(&b.0));
        for (name, metadata) in found {
            hasher.write(name.as_encoded_bytes());
            hasher.write_u8(0);
            for value in [
                i64::from(metadata.mode()),
                metadata.ino() as i64,
                metadata.size() as i64,
                metadata.mtime(),
                metadata.mtime_nsec(),
                metadata.ctime(),
                metadata.ctime_nsec(),
            ] {
                hasher.write_i64(value);
            }
            if drafts && name == DRAFTS && metadata.is_dir() {
                entries(hasher, &dir.join(DRAFTS), false)?;
            }
        }
        Ok(())
    }
    let mut hasher = DefaultHasher::new();
    entries(&mut hasher, dir, true)?;
    Ok(format!("{:016x}", hasher.finish()))
}

/// When each draft among `files` in `drafts` was last written, leaving out
/// copies, links and anything else that is no draft file.
fn draft_times(drafts: &Path, files: &[String]) -> BTreeMap<String, f64> {
    files
        .iter()
        .filter(|name| name.ends_with(DRAFT))
        .filter_map(|name| {
            let metadata = fs::symlink_metadata(drafts.join(name)).ok()?;
            if !metadata.is_file() {
                return None;
            }
            let since = metadata.modified().ok()?.duration_since(UNIX_EPOCH).ok()?;
            Some((name.clone(), since.as_nanos() as f64 / 1e6))
        })
        .collect()
}

fn entry_names(dir: &Path) -> io::Result<Vec<String>> {
    let mut names = Vec::new();
    for entry in fs::read_dir(dir)? {
        if let Ok(name) = entry?.file_name().into_string() {
            names.push(name);
        }
    }
    names.sort();
    Ok(names)
}

/// The first entry of the library, in name order, that is none of Tir's:
/// backup makes the library a repository only when it holds nothing else
/// (architecture, "Backup"), so never a folder such as the home folder.
/// Hidden entries and temporary files are Tir's or git's; a folder holding
/// a project file or a `drafts` folder is a project, readable or not.
pub fn foreign_entry(root: &Path) -> io::Result<Option<String>> {
    let mut foreign = Vec::new();
    for entry in fs::read_dir(root)? {
        let entry = entry?;
        let name = entry.file_name();
        let shown = name.to_string_lossy();
        if shown.starts_with('.') || shown.ends_with(".tmp") {
            continue;
        }
        let kind = entry.file_type()?;
        let ours = if kind.is_dir() {
            let dir = entry.path();
            fs::symlink_metadata(dir.join(PROJECT)).is_ok()
                || fs::symlink_metadata(dir.join(DRAFTS)).is_ok()
        } else {
            kind.is_file() && name == DICTIONARY
        };
        if !ours {
            foreign.push(shown.into_owned());
        }
    }
    foreign.sort();
    Ok(foreign.into_iter().next())
}

/// Makes the project `folder`, with `project` as its `project.json` and one
/// draft, `draft`, holding `text`, with `copy` as its Fountain copy. The
/// library is made too, if need be.
/// An error means no project was published; a warning means it is visible
/// but syncing the library folder failed.
pub fn create_project(
    root: &Path,
    folder: &str,
    project: &str,
    draft: &str,
    text: &str,
    copy: &str,
) -> io::Result<Option<String>> {
    create_project_with(root, folder, project, draft, text, copy, files::sync_dir)
}

fn create_project_with(
    root: &Path,
    folder: &str,
    project: &str,
    draft: &str,
    text: &str,
    copy: &str,
    sync: impl Fn(&Path) -> io::Result<()>,
) -> io::Result<Option<String>> {
    let dir = root.join(entry(folder)?);
    let draft = draft_entry(draft)?;
    make_library(root)?;
    let staged = claim_hidden_dir(root, "creating")?;
    let drafts = staged.join(DRAFTS);
    let file = drafts.join(draft);
    let made = (|| {
        fs::create_dir(&drafts)?;
        // Both files and their directory must be durable before the
        // project folder can appear in the listing.
        files::publish(&file, text.as_bytes())?;
        files::publish(&copy_of(&file), copy.as_bytes())?;
        sync(&drafts)?;
        files::publish(&staged.join(PROJECT), project.as_bytes())?;
        sync(&staged)?;
        move_project_dir(&staged, &dir)
    })();
    if let Err(error) = made {
        let _ = fs::remove_dir_all(&staged);
        return Err(error);
    }
    Ok(sync(root).err().map(|error| {
        format!(
            "The project is in folder “{folder}”, but Tir could not sync the library folder. \
             The project might not survive a system crash: {error}"
        )
    }))
}

/// Replaces the project `folder`'s `project.json`, which must still be
/// `was`, with `project`.
pub fn write_project(root: &Path, folder: &str, was: &str, project: &str) -> io::Result<()> {
    let dir = project_dir(root, folder)?;
    unchanged(&dir, was)?;
    publish_project(&dir, was, project)
}

/// The folder that reached disk and whether it holds the new manifest.
#[derive(Debug, Serialize)]
pub struct ProjectRename {
    folder: String,
    renamed: bool,
    warning: Option<String>,
}

/// Moves the project `folder` to the folder `to`, with `project` as its
/// `project.json`, which must still be `was`.
/// An error means neither the folder nor the manifest changed.
pub fn rename_project(
    root: &Path,
    folder: &str,
    to: &str,
    was: &str,
    project: &str,
) -> io::Result<ProjectRename> {
    rename_project_with(
        root,
        folder,
        to,
        was,
        project,
        move_project_dir,
        spelling_alias,
        files::sync_dir,
    )
}

#[allow(clippy::too_many_arguments)]
fn rename_project_with(
    root: &Path,
    folder: &str,
    to: &str,
    was: &str,
    project: &str,
    move_dir: impl Fn(&Path, &Path) -> io::Result<()>,
    alias: impl Fn(&Path, &Path) -> io::Result<bool>,
    sync: impl Fn(&Path) -> io::Result<()>,
) -> io::Result<ProjectRename> {
    let dir = project_dir(root, folder)?;
    let moved = root.join(entry(to)?);
    unchanged(&dir, was)?;
    if folder != to
        && let Err(error) = move_dir(&dir, &moved)
    {
        if error.kind() != io::ErrorKind::AlreadyExists || !alias(&dir, &moved)? {
            return Err(error);
        }
        // The first hop is itself a listed, openable project. If Tir
        // stops here, Rename can be retried from that row.
        let staged = stage_project(root, &dir, &move_dir)?;
        if let Err(error) = sync(root).and_then(|()| move_dir(&staged, &moved)) {
            return Ok(incomplete_project_rename(name_of(&staged), error));
        }
    }
    // Also sync when the requested folder is already in place: this may
    // be a retry after moving it but failing to sync the library.
    let named = sync(root)
        .map_err(|error| {
            io::Error::other(format!("Tir could not sync the library folder: {error}"))
        })
        .and_then(|()| publish_manifest(&moved, was, project));
    if let Err(error) = named {
        if folder == to {
            return Err(error);
        }
        return Ok(incomplete_project_rename(to.to_owned(), error));
    }
    Ok(ProjectRename {
        folder: to.to_owned(),
        renamed: true,
        warning: sync(&moved).err().map(|error| {
            format!(
                "The new name is in place, but Tir could not sync the project folder. \
                 The name might not survive a system crash: {error}"
            )
        }),
    })
}

fn incomplete_project_rename(folder: String, error: io::Error) -> ProjectRename {
    ProjectRename {
        warning: Some(format!(
            "The project moved to folder “{folder}”, but its project name is unchanged. \
             Retry Rename from that folder to finish: {error}"
        )),
        folder,
        renamed: false,
    }
}

fn stage_project(
    root: &Path,
    from: &Path,
    move_dir: impl Fn(&Path, &Path) -> io::Result<()>,
) -> io::Result<PathBuf> {
    let pid = std::process::id();
    for n in 0..=u32::MAX {
        let path = root.join(format!("Tir rename {pid}-{n}"));
        match move_dir(from, &path) {
            Ok(()) => return Ok(path),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
            Err(error) => return Err(error),
        }
    }
    Err(io::Error::new(
        io::ErrorKind::AlreadyExists,
        "no free folder name for the interrupted rename",
    ))
}

/// Both spellings resolve to the source entry, not to separate entries
/// (which could have the same inode if one is a hard link).
fn spelling_alias(from: &Path, to: &Path) -> io::Result<bool> {
    let source = match fs::symlink_metadata(from) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(false),
        result => result?,
    };
    let target = match fs::symlink_metadata(to) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(false),
        result => result?,
    };
    if !(source.is_file() || source.is_dir())
        || (source.dev(), source.ino()) != (target.dev(), target.ino())
    {
        return Ok(false);
    }
    let parent = from.parent().expect("rename within a directory");
    let mut found_source = false;
    for entry in fs::read_dir(parent)? {
        let name = entry?.file_name();
        if Some(name.as_os_str()) == to.file_name() {
            return Ok(false);
        }
        found_source |= Some(name.as_os_str()) == from.file_name();
    }
    Ok(found_source)
}

fn rename_destination(from: &Path, to: &Path) -> io::Result<bool> {
    match fs::symlink_metadata(to) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error),
        Ok(_) if spelling_alias(from, to)? => Ok(true),
        Ok(_) => Err(taken(to, io::ErrorKind::AlreadyExists.into())),
    }
}

fn move_project_dir(from: &Path, to: &Path) -> io::Result<()> {
    match files::rename_noreplace(from, to) {
        Err(error) if files::rename_noreplace_unsupported(&error) => {
            // On older filesystems, use an empty folder we claimed.
            claim_dir(to)?;
            fs::rename(from, to).inspect_err(|_| {
                let _ = fs::remove_dir(to);
            })
        }
        result => result.map_err(|error| taken(to, error)),
    }
}

/// Deletes the project `folder` and everything in it, as listed: `version`
/// is its `project_version` then, and a folder changed since is kept. A
/// project file is required, and the folder must hold nothing Tir does not
/// make in a project (`holdings`): the confirmation names only drafts, and
/// a file of the writer's kept beside them is not backed up. Damage does
/// not make Tir's own project undeletable: one that declares no format Tir
/// can read is deleted only when its folder also holds a draft.
pub fn delete_project(root: &Path, folder: &str, version: &str) -> io::Result<()> {
    let dir = project_dir(root, folder)?;
    let changed = || {
        io::Error::other(format!(
            "“{folder}” changed after the list was shown, so Tir deleted nothing. Look at it \
             again in the list, then delete it if you still want to."
        ))
    };
    // A folder Tir cannot read is not one that changed: listing it again
    // would not help. An entry gone while it is read is a change, as a
    // pull under way makes one.
    let as_listed = |dir: &Path| match project_version(dir) {
        Ok(now) if now == version => Ok(()),
        Ok(_) => Err(changed()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Err(changed()),
        Err(error) => Err(io::Error::new(
            error.kind(),
            format!("Tir could not read “{folder}”, so it deleted nothing: {error}"),
        )),
    };
    as_listed(&dir)?;
    let manifest = dir.join(PROJECT);
    match fs::symlink_metadata(&manifest) {
        Ok(metadata) if metadata.is_file() => {}
        _ => {
            return Err(refused(format!(
                "“{folder}” is not a Tir project: it has no project file."
            )));
        }
    }
    #[derive(serde::Deserialize)]
    struct DeclaredFormat {
        format: Option<String>,
    }
    let declared = fs::File::open(&manifest)
        .ok()
        .and_then(|file| {
            serde_json::from_reader::<_, DeclaredFormat>(io::BufReader::new(file)).ok()
        })
        .and_then(|data| data.format)
        .filter(|format| !format.is_empty());
    let damaged = match declared.as_deref() {
        Some("tir-project") => false,
        Some(_) => {
            return Err(refused(format!(
                "“{folder}” is not a Tir project: its project file uses a different format."
            )));
        }
        // A damaged project file, or another program's that declares
        // nothing: only what is in the folder can tell them apart.
        None => true,
    };
    let Holdings { strays, draft } = holdings(&dir)?;
    if !strays.is_empty() {
        let what = naming(&strays);
        let them = if strays.len() == 1 { "that" } else { "those" };
        return Err(refused(if damaged {
            format!(
                "“{folder}” may not be a Tir project: its project file does not say so, and \
                 the folder holds {what}, which Tir does not make. If it is a damaged Tir \
                 project, move {them} out of its folder, then delete it again."
            )
        } else {
            format!(
                "“{folder}” also holds {what}, which Tir does not make, so Tir deleted \
                 nothing. Move {them} out of the project's folder, then delete the project \
                 again."
            )
        }));
    }
    // "project.json" alone is no sign of Tir: other programs use it.
    if damaged && !draft {
        return Err(refused(format!(
            "“{folder}” may not be a Tir project: its project file does not say so, and the \
             folder holds no draft. If it is a damaged Tir project, it has no script to keep: \
             remove its folder outside Tir."
        )));
    }
    // Out of the library at once, under a hidden name, then removed, so a
    // removal that fails part way leaves no half project.
    let trash = claim_hidden_dir(root, "deleting")?;
    files::race(&dir);
    if let Err(error) = fs::rename(&dir, &trash) {
        let _ = fs::remove_dir(&trash);
        return Err(error);
    }
    // What moved is what goes: a change since the check, such as a pull or
    // a file put beside the drafts, puts the project back.
    if let Err(why) = as_listed(&trash) {
        return match move_project_dir(&trash, &dir) {
            Ok(()) => {
                let _ = files::sync_dir(root);
                Err(why)
            }
            Err(error) => Err(io::Error::other(format!(
                "“{folder}” changed as Tir deleted it, and Tir could not put it back: it is in \
                 the library's hidden folder “{}” ({error}).",
                name_of(&trash)
            ))),
        };
    }
    // Done: the project has left the library. Failures from here must not
    // report it still there, or the page would keep it open; what a failed
    // removal leaves is a hidden `.tmp` folder, which harms nothing.
    let _ = files::sync_dir(root);
    let _ = fs::remove_dir_all(&trash);
    Ok(())
}

/// What a project folder holds, as `delete_project` judges it.
struct Holdings {
    /// Each entry Tir never makes in a project, as a path from the folder,
    /// in name order.
    strays: Vec<String>,
    /// Whether its `drafts` folder holds a draft.
    draft: bool,
}

/// What the project folder `dir` holds. Tir makes in a project only its
/// project file and its `drafts` folder of drafts and Fountain copies, and
/// the temporary file a write of one of those leaves if it stops part way
/// (`written`); links, hidden names and folders within `drafts` are never
/// Tir's.
fn holdings(dir: &Path) -> io::Result<Holdings> {
    let visible = |name: &str, kinds: &[&str]| {
        !name.starts_with('.') && kinds.iter().any(|kind| name.ends_with(kind))
    };
    let mut strays = Vec::new();
    let mut draft = false;
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let name = entry.file_name();
        // Not through links: the entry's own type.
        let kind = entry.file_type()?;
        let ours = match name.to_str() {
            Some(DRAFTS) if kind.is_dir() => {
                for file in fs::read_dir(entry.path())? {
                    let file = file?;
                    let name = file.file_name();
                    let is_file = file.file_type()?.is_file();
                    match name.to_str().filter(|_| is_file) {
                        Some(name) if visible(name, &[DRAFT]) => draft = true,
                        Some(name) if visible(written(name).unwrap_or(name), &[DRAFT, COPY]) => {}
                        _ => strays.push(format!("{DRAFTS}/{}", name.to_string_lossy())),
                    }
                }
                true
            }
            Some(name) => kind.is_file() && written(name).unwrap_or(name) == PROJECT,
            None => false,
        };
        if !ours {
            strays.push(name.to_string_lossy().into_owned());
        }
    }
    strays.sort();
    Ok(Holdings { strays, draft })
}

/// `strays`, as a refusal names them: the first three, then how many more.
fn naming(strays: &[String]) -> String {
    let shown: Vec<String> = strays
        .iter()
        .take(3)
        .map(|name| format!("“{name}”"))
        .collect();
    match (shown.as_slice(), strays.len().saturating_sub(3)) {
        ([one], _) => one.clone(),
        ([init @ .., last], 0) => format!("{} and {last}", init.join(", ")),
        (_, 1) => format!("{} and 1 other entry", shown.join(", ")),
        (_, more) => format!("{} and {more} other entries", shown.join(", ")),
    }
}

/// The file whose write left `name`, if it is such a temporary file:
/// `NAME.<pid>-<n>.tmp`, as `files` names one.
fn written(name: &str) -> Option<&str> {
    let (made, tag) = name.strip_suffix(".tmp")?.rsplit_once('.')?;
    let (pid, n) = tag.split_once('-')?;
    let number = |part: &str| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit());
    (number(pid) && number(n)).then_some(made)
}

/// Adds the draft `draft`, holding `text`, with `copy` as its Fountain
/// copy, to the project `folder`, with `project`, which names it, as its
/// `project.json`, which must still be `was`.
pub fn create_draft(
    root: &Path,
    folder: &str,
    draft: &str,
    text: &str,
    copy: &str,
    was: &str,
    project: &str,
) -> io::Result<()> {
    let dir = project_dir(root, folder)?;
    let file = drafts_dir(&dir)?.join(draft_entry(draft)?);
    unchanged(&dir, was)?;
    let copy_file = claim_draft(&file)?;
    if let Err(error) = claim_file(&copy_file) {
        let _ = fs::remove_file(&file);
        return Err(error);
    }
    let written = files::replace(&file, text.as_bytes())
        .and_then(|()| files::replace(&copy_file, copy.as_bytes()));
    if let Err(error) = written {
        // Tir claimed both names.
        let _ = fs::remove_file(&copy_file);
        let _ = fs::remove_file(&file);
        return Err(error);
    }
    // From here the draft stays, even if naming it fails: a draft the
    // project file does not name harms nothing.
    publish_project(&dir, was, project)
}

/// The text of the project `folder`'s draft `draft`.
pub fn read_draft(root: &Path, folder: &str, draft: &str) -> io::Result<String> {
    let dir = project_dir(root, folder)?;
    let file = drafts_dir(&dir)?.join(draft_entry(draft)?);
    files::read_text(existing_draft(&file)?)
}

/// A change refused because what Tir saw on disk has changed since, as a
/// `git pull` changes a draft (`write_draft`, `delete_draft`,
/// `still_held`): no retry of the same change can fix that.
#[derive(Debug)]
struct Changed(String);

impl std::fmt::Display for Changed {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for Changed {}

/// Whether `error` is a change refused because what Tir saw on disk has
/// changed since, as opposed to one that failed and may succeed later.
pub fn changed(error: &io::Error) -> bool {
    error.get_ref().is_some_and(|inner| inner.is::<Changed>())
}

/// The draft `file` has changed on disk since Tir saw it, so Tir did not
/// do what `undone` says.
fn draft_changed(file: &Path, undone: &str) -> io::Error {
    // The interface says what the writer can do about it (`saving.ts`).
    let name = name_of(file);
    io::Error::other(Changed(format!(
        "“{}” has changed on disk since Tir opened it, perhaps by a git pull, so Tir {undone}.",
        name.strip_suffix(DRAFT).unwrap_or(&name)
    )))
}

/// `error`, unless it says that a draft Tir has seen, `draft`, or a folder
/// on the way to it is not there: a pull that renames the draft or its
/// project takes it away, and saving again cannot bring it back, so that
/// is refused as changed (`changed`).
fn taken_away(error: io::Error, draft: &str) -> io::Error {
    if error.kind() != io::ErrorKind::NotFound {
        return error;
    }
    io::Error::other(Changed(format!(
        "“{}” is no longer where Tir opened it, perhaps after a git pull, so Tir saved nothing.",
        draft.strip_suffix(DRAFT).unwrap_or(draft)
    )))
}

/// Whether a draft holding `held` is the one whose fingerprint is `seen`,
/// what Tir last saw there; any is, when Tir has seen none.
fn as_seen(seen: Option<u64>, held: &[u8]) -> bool {
    seen.is_none_or(|seen| fingerprint(held) == seen)
}

/// Saves the project `folder`'s draft `draft`: `text` replaces the draft
/// file, then `copy` its Fountain copy, so the copy is never newer than
/// the draft. A save never makes a draft: the draft must be there, a file
/// of its own. A link or a folder where the copy goes is refused, as no
/// copy Tir writes is one. With `was`, the fingerprint of what Tir last
/// saw in the draft, a draft that has changed or gone since is refused
/// (`changed`), so that work brought in by a `git pull` is never saved over
/// unseen; the check is made as the new draft takes its place
/// (`files::replace_if`).
pub fn write_draft(
    root: &Path,
    folder: &str,
    draft: &str,
    text: &str,
    copy: &str,
    was: Option<u64>,
) -> io::Result<()> {
    let gone = |error| match was {
        Some(_) => taken_away(error, draft),
        None => error,
    };
    let dir = project_dir(root, folder).map_err(gone)?;
    let file = drafts_dir(&dir).map_err(gone)?.join(draft_entry(draft)?);
    existing_draft(&file).map_err(gone)?;
    let copy_file = checked_copy_path(&file)?;
    files::replace_if(
        &file,
        text.as_bytes(),
        |held| as_seen(was, held),
        || draft_changed(&file, "saved nothing over it"),
    )?;
    files::replace(&copy_file, copy.as_bytes()).map_err(|error| {
        io::Error::new(
            error.kind(),
            format!("The draft was written, but its Fountain copy could not be written: {error}"),
        )
    })
}

fn check_draft(file: &Path, was: Option<u64>) -> io::Result<()> {
    existing_draft(file).map_err(|error| match was {
        Some(_) => taken_away(error, &name_of(file)),
        None => error,
    })?;
    if let Some(was) = was
        && fingerprint(&fs::read(file)?) != was
    {
        return Err(draft_changed(file, "saved nothing over it"));
    }
    Ok(())
}

fn checked_copy_path(file: &Path) -> io::Result<PathBuf> {
    let copy_file = copy_of(file);
    match fs::symlink_metadata(&copy_file) {
        Ok(metadata) if !metadata.is_file() => {
            return Err(refused(format!(
                "“{}” is not a Fountain copy Tir wrote.",
                name_of(&copy_file)
            )));
        }
        Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error),
        _ => {}
    }
    Ok(copy_file)
}

fn copy_matches(path: &Path, bytes: &[u8]) -> io::Result<bool> {
    let mut file = match OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
        .open(path)
    {
        Ok(file) => file,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(false),
        Err(error) => return Err(error),
    };
    let metadata = file.metadata()?;
    if !metadata.is_file() {
        return Err(refused(format!(
            "“{}” is not a Fountain copy Tir wrote.",
            name_of(path)
        )));
    }
    if metadata.len() != bytes.len() as u64 {
        return Ok(false);
    }
    let mut buffer = [0; 8192];
    for chunk in bytes.chunks(buffer.len()) {
        let buffer = &mut buffer[..chunk.len()];
        file.read_exact(buffer)?;
        if buffer != chunk {
            return Ok(false);
        }
    }
    Ok(true)
}

/// The intermediate manifest names a separate file for the same draft
/// without changing its display name.
#[derive(serde::Deserialize)]
pub struct DraftCheckpoint {
    file: String,
    project: String,
}

#[derive(Debug, Serialize)]
pub struct DraftRename {
    file: String,
    retained: Vec<String>,
    warning: Option<String>,
}

/// Renames the draft and its copy, if present. On a case-folding volume,
/// publish an intermediate manifest before freeing the old spelling.
/// Once either manifest is published, report the file it actually names.
pub fn rename_draft(
    root: &Path,
    folder: &str,
    draft: &str,
    to: &str,
    was: &str,
    project: &str,
    checkpoint: Option<DraftCheckpoint>,
) -> io::Result<DraftRename> {
    rename_draft_with(
        root,
        folder,
        draft,
        to,
        was,
        project,
        checkpoint,
        files::sync_dir,
    )
}

#[allow(clippy::too_many_arguments)]
fn rename_draft_with(
    root: &Path,
    folder: &str,
    draft: &str,
    to: &str,
    was: &str,
    project: &str,
    checkpoint: Option<DraftCheckpoint>,
    sync: impl Fn(&Path) -> io::Result<()>,
) -> io::Result<DraftRename> {
    let dir = project_dir(root, folder)?;
    let drafts = drafts_dir(&dir)?;
    let from = drafts.join(draft_entry(draft)?);
    let moved = drafts.join(draft_entry(to)?);
    unchanged(&dir, was)?;
    if draft == to {
        publish_project(&dir, was, project)?;
        return Ok(draft_rename_result(to, &from, None));
    }
    regular_file(&from)?;
    let from_copy = checked_copy_path(&from)?;
    let draft_alias = rename_destination(&from, &moved)?;
    let copy_alias = rename_destination(&from_copy, &copy_of(&moved))?;
    if !draft_alias && !copy_alias {
        let cleanup = publish_draft_rename(&dir, &drafts, &from, &moved, was, project, &sync)?;
        return Ok(draft_rename_result(
            to,
            &from,
            cleanup.map(draft_cleanup_warning),
        ));
    }

    let checkpoint =
        checkpoint.ok_or_else(|| refused("The rename needs an intermediate draft.".into()))?;
    let staged = drafts.join(draft_entry(&checkpoint.file)?);
    // The first publication leaves the draft openable independently of
    // either spelling, including if syncing or deleting the old files fails.
    let cleanup = publish_draft_rename(
        &dir,
        &drafts,
        &from,
        &staged,
        was,
        &checkpoint.project,
        &sync,
    )?;
    let finish = match cleanup {
        None => publish_draft_rename(
            &dir,
            &drafts,
            &staged,
            &moved,
            &checkpoint.project,
            project,
            &sync,
        ),
        Some(error) => Err(error),
    };
    match finish {
        Ok(cleanup) => Ok(draft_rename_result(
            to,
            &staged,
            cleanup.map(draft_cleanup_warning),
        )),
        Err(error) => Ok(draft_rename_result(
            &checkpoint.file,
            &from,
            Some(format!(
                "The draft can still be opened and saved under its existing name. \
                 Retry Rename to finish: {error}"
            )),
        )),
    }
}

fn draft_cleanup_warning(error: io::Error) -> String {
    format!("The renamed draft is in place, but Tir could not finish writing the rename: {error}")
}

fn draft_rename_result(file: &str, previous: &Path, warning: Option<String>) -> DraftRename {
    let retained = if warning.is_some() {
        [previous.to_path_buf(), copy_of(previous)]
            .into_iter()
            .filter(|path| path.exists())
            .map(|path| name_of(&path))
            .collect()
    } else {
        Vec::new()
    };
    DraftRename {
        file: file.to_owned(),
        retained,
        warning,
    }
}

/// An outer error leaves the previous manifest, `was`, in place. A cleanup
/// error comes after publication, so the saver must follow the new manifest;
/// so does one that left Tir's manifest in place while another program's
/// change to it could not be put back.
fn publish_draft_rename(
    dir: &Path,
    drafts: &Path,
    from: &Path,
    to: &Path,
    was: &str,
    project: &str,
    sync: impl Fn(&Path) -> io::Result<()>,
) -> io::Result<Option<io::Error>> {
    let from_copy = copy_of(from);
    let mut source = fs::File::open(regular_file(from)?)?;
    let mut source_copy = match regular_file(&from_copy) {
        Ok(path) => Some(fs::File::open(path)?),
        Err(error) if error.kind() == io::ErrorKind::NotFound => None,
        Err(error) => return Err(error),
    };
    let moved_copy = claim_draft(to)?;
    let mut claimed_copy = false;
    let published = (|| {
        if source_copy.is_some() {
            claim_file(&moved_copy)?;
            claimed_copy = true;
        }
        publish_copy(&mut source, to)?;
        if let Some(copy) = &mut source_copy {
            publish_copy(copy, &moved_copy)?;
        }
        // The manifest must not name the draft until both new files are durable.
        sync(drafts)?;
        publish_manifest(dir, was, project)
    })();
    if let Err(error) = published {
        // Tir's manifest can stay in place, naming `to`, when another
        // program's change to it could not be put back (`files::publish_if`):
        // the rename is published. When that is unknown, the new files stay.
        match files::held(&dir.join(PROJECT), |held| held == project.as_bytes()) {
            Ok(true) => return Ok(Some(error)),
            Ok(false) => {}
            Err(_) => return Err(error),
        }
        let _ = fs::remove_file(to);
        if claimed_copy {
            let _ = fs::remove_file(&moved_copy);
        }
        let _ = sync(drafts);
        return Err(error);
    }
    let cleanup = (|| {
        sync(dir)?;
        // The old draft goes only as it was copied: one another program
        // put there since stays, and the rename says so.
        let copied = fs::read(to)?;
        if !remove_unchanged(from, |held| held == copied)? {
            return Err(io::Error::other(format!(
                "“{}” changed on disk during the rename, so Tir kept it",
                name_of(from)
            )));
        }
        if claimed_copy {
            fs::remove_file(&from_copy)?;
        }
        sync(drafts)
    })();
    Ok(cleanup.err())
}

/// Deletes the project `folder`'s draft `draft` and its Fountain copy, with
/// `project`, which no longer names it, as its `project.json`, which must
/// still be `was`. With `seen`, the fingerprint of what Tir last saw in the
/// draft, one that has changed since is kept (`changed`): refused before
/// anything changes or, if it changes in the moment it goes, put back and
/// named in the project again. A warning says what was left once the
/// project no longer names the draft.
pub fn delete_draft(
    root: &Path,
    folder: &str,
    draft: &str,
    seen: Option<u64>,
    was: &str,
    project: &str,
) -> io::Result<Option<String>> {
    let dir = project_dir(root, folder)?;
    let drafts = drafts_dir(&dir)?;
    let file = drafts.join(draft_entry(draft)?);
    unchanged(&dir, was)?;
    // A draft already gone has nothing to keep.
    let there = match fs::symlink_metadata(&file) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => false,
        _ => {
            regular_file(&file)?;
            true
        }
    };
    if there && !files::held(&file, |held| as_seen(seen, held))? {
        return Err(draft_changed(&file, "deleted nothing"));
    }
    // Commit by publishing the project file, then remove the old files
    // only once it is durable. Cleanup errors cannot undo the deletion.
    publish_manifest(&dir, was, project)?;
    if let Err(error) = files::sync_dir(&dir) {
        return Ok(there.then(|| {
            format!(
                "The draft is no longer in the project, but Tir kept its file, as it could not \
                 sync the project's folder: {error}"
            )
        }));
    }
    match remove_unchanged(&file, |held| as_seen(seen, held)) {
        Ok(true) => {
            let _ = fs::remove_file(copy_of(&file));
            let _ = files::sync_dir(&drafts);
        }
        Ok(false) => {
            // It changed as it went and is back: the project names it again.
            publish_project(&dir, project, was).map_err(|error| {
                io::Error::other(format!(
                    "“{draft}” changed on disk as Tir deleted it, so Tir kept the file, but \
                     could not name it in the project again: {error}"
                ))
            })?;
            return Err(draft_changed(&file, "deleted nothing"));
        }
        // Not removed, or kept under the name the error gives: neither
        // undoes the deletion, but the writer may want what was kept.
        Err(error) => {
            return Ok(Some(format!(
                "The draft is no longer in the project, but Tir could not remove its file: {error}"
            )));
        }
    }
    Ok(None)
}

/// Removes `file` only if it holds what `check` accepts. It is moved aside
/// first, to a free temporary name beside it, then checked there and
/// removed, so what is checked is what goes; a file another program put in
/// its place before the move is put back, `false`. A file already gone
/// counts as removed. An error means it is where it was or, as the error
/// says, kept under the temporary name.
fn remove_unchanged(file: &Path, check: impl Fn(&[u8]) -> bool) -> io::Result<bool> {
    files::race(file);
    let aside = match set_aside(file) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(true),
        aside => aside?,
    };
    if files::held(&aside, &check).unwrap_or(false) {
        let _ = fs::remove_file(&aside);
        return Ok(true);
    }
    move_noreplace(&aside, file).map_err(|error| {
        io::Error::other(format!(
            "“{}” changed on disk as Tir removed it, and Tir could not put it back: it is kept \
             as “{}” ({error})",
            name_of(file),
            name_of(&aside)
        ))
    })?;
    Ok(false)
}

/// Moves `file` to the first free `NAME.<pid>-<n>.tmp` beside it, the name
/// a write's temporary file has (`written`).
fn set_aside(file: &Path) -> io::Result<PathBuf> {
    let pid = std::process::id();
    for n in 0..=u32::MAX {
        let aside = file.with_file_name(format!("{}.{pid}-{n}.tmp", name_of(file)));
        match move_noreplace(file, &aside) {
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
            result => return result.map(|()| aside),
        }
    }
    Err(io::Error::new(
        io::ErrorKind::AlreadyExists,
        "no free temporary file name",
    ))
}

/// Renames `from` to `to`, never over anything there. Where the volume
/// cannot refuse that in the rename itself, `to` is checked just before.
fn move_noreplace(from: &Path, to: &Path) -> io::Result<()> {
    match files::rename_noreplace(from, to) {
        Err(error) if files::rename_noreplace_unsupported(&error) => {
            match fs::symlink_metadata(to) {
                Err(error) if error.kind() == io::ErrorKind::NotFound => fs::rename(from, to),
                Ok(_) => Err(io::ErrorKind::AlreadyExists.into()),
                Err(error) => Err(error),
            }
        }
        result => result,
    }
}

/// The writer's dictionary's text: nothing before the first word is added.
pub fn read_dictionary(root: &Path) -> io::Result<String> {
    let file = root.join(DICTIONARY);
    match fs::symlink_metadata(&file) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(String::new()),
        _ => files::read_text(regular_file(&file)?),
    }
}

/// Adds `word` to the writer's dictionary, on a line of its own after the
/// lines already there, unless a line holds it already. The library is
/// made if need be: a word may come before the first project. A dictionary
/// changed since it was read here, as in an editor, is refused, not
/// written over.
pub fn add_word(root: &Path, word: &str) -> io::Result<()> {
    let one = !word.is_empty()
        && word.len() <= LONGEST_WORD
        && !word.chars().any(|c| c.is_whitespace() || c.is_control());
    if !one {
        return Err(refused(format!(
            "“{word}” is not a word Tir adds to the dictionary."
        )));
    }
    let file = root.join(DICTIONARY);
    let there = fs::symlink_metadata(&file).is_ok();
    let was = read_dictionary(root)?;
    if was.lines().any(|line| line.trim() == word) {
        return Ok(());
    }
    let mut text = was.clone();
    if !text.is_empty() && !text.ends_with('\n') {
        text.push('\n');
    }
    text.push_str(word);
    text.push('\n');
    make_library(root)?;
    if !there {
        return files::replace(&file, text.as_bytes());
    }
    files::replace_if(
        &file,
        text.as_bytes(),
        |held| held == was.as_bytes(),
        || {
            io::Error::other(format!(
                "{DICTIONARY} changed on disk while Tir was adding “{word}”, so Tir left it as \
                 it is. Add the word again."
            ))
        },
    )
}

/// One file of a sync's change (`sync.rs`): the library path `path` holds
/// `was`, or nothing when `None`, and is to hold `bytes`, or go when `None`.
pub struct Write {
    pub path: String,
    pub was: Option<Vec<u8>>,
    pub bytes: Option<Vec<u8>>,
}

/// The incoming names that resolve to an old entry on this volume. This
/// is decided before the first write, not rediscovered from a half-written
/// tree. The old entry must be among the planned removals.
#[derive(Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Application {
    aliases: BTreeMap<String, String>,
}

enum DiskSpelling {
    Missing,
    Exact(PathBuf),
    Alias { requested: String, stored: String },
}

/// Resolve existing names without mistaking an alternate spelling for
/// the actual entry. Cache directory listings during one read-only pass.
struct DiskNames<'a> {
    root: &'a Path,
    names: HashMap<PathBuf, HashSet<std::ffi::OsString>>,
}

impl<'a> DiskNames<'a> {
    fn new(root: &'a Path) -> Self {
        Self {
            root,
            names: HashMap::new(),
        }
    }

    fn locate(&mut self, path: &str) -> io::Result<DiskSpelling> {
        let mut parent = self.root.to_owned();
        let mut parts = path.split('/').peekable();
        while let Some(part) = parts.next() {
            let wanted = parent.join(part);
            let metadata = match fs::symlink_metadata(&wanted) {
                Ok(metadata) => metadata,
                Err(error) if error.kind() == io::ErrorKind::NotFound => {
                    return Ok(DiskSpelling::Missing);
                }
                Err(error) => return Err(error),
            };
            if !self.names.contains_key(&parent) {
                let names = fs::read_dir(&parent)?
                    .map(|entry| entry.map(|entry| entry.file_name()))
                    .collect::<io::Result<_>>()?;
                self.names.insert(parent.clone(), names);
            }
            let names = &self.names[&parent];
            if !names.contains(std::ffi::OsStr::new(part)) {
                let identity = (metadata.dev(), metadata.ino());
                let mut found = None;
                for name in names {
                    let other = parent.join(name);
                    let meta = fs::symlink_metadata(&other)?;
                    if (meta.dev(), meta.ino()) == identity && found.replace(other).is_some() {
                        return Err(taken(&wanted, io::ErrorKind::AlreadyExists.into()));
                    }
                }
                let relative = |file: &Path| {
                    file.strip_prefix(self.root)
                        .ok()
                        .and_then(Path::to_str)
                        .map(str::to_owned)
                        .ok_or_else(|| taken(&wanted, io::ErrorKind::AlreadyExists.into()))
                };
                return Ok(DiskSpelling::Alias {
                    requested: relative(&wanted)?,
                    stored: relative(
                        &found
                            .ok_or_else(|| taken(&wanted, io::ErrorKind::AlreadyExists.into()))?,
                    )?,
                });
            }
            if parts.peek().is_some() && !metadata.is_dir() {
                return Err(taken(&wanted, io::ErrorKind::AlreadyExists.into()));
            }
            parent = wanted;
        }
        Ok(DiskSpelling::Exact(parent))
    }

    fn exact(&mut self, path: &str, application: &Application) -> io::Result<Option<PathBuf>> {
        match self.locate(path)? {
            DiskSpelling::Exact(file) => Ok(Some(file)),
            DiskSpelling::Missing => Ok(None),
            DiskSpelling::Alias { requested, stored }
                if application.aliases.get(&requested) == Some(&stored)
                    || application.aliases.get(&stored) == Some(&requested) =>
            {
                Ok(None)
            }
            DiskSpelling::Alias { requested, .. } => Err(taken(
                &self.root.join(requested),
                io::ErrorKind::AlreadyExists.into(),
            )),
        }
    }
}

fn incoming_paths(writes: &[Write]) -> io::Result<BTreeMap<&str, (usize, &Write)>> {
    let mut paths = BTreeMap::new();
    for (n, write) in writes.iter().enumerate() {
        if write.path != ".gitignore" && !is_backup_path(&write.path) {
            return Err(refused(format!("“{}” is not a Tir file.", write.path)));
        }
        if paths.insert(write.path.as_str(), (n, write)).is_some() {
            return Err(refused(format!(
                "“{}” is written more than once.",
                write.path
            )));
        }
    }
    Ok(paths)
}

/// Fails before any mutation if a tracked file changed or a destination
/// is occupied, even by an ignored file that has the intended bytes.
pub(crate) fn prepare_application(root: &Path, writes: &[Write]) -> io::Result<Application> {
    let paths = incoming_paths(writes)?;
    let mut disk = DiskNames::new(root);
    let mut application = Application::default();
    for write in writes {
        if write.was.is_none()
            && write.bytes.is_some()
            && let DiskSpelling::Alias { requested, stored } = disk.locate(&write.path)?
            && let Some(other) = application.aliases.insert(stored, requested.clone())
            && other != requested
        {
            return Err(taken(
                &root.join(requested),
                io::ErrorKind::AlreadyExists.into(),
            ));
        }
    }
    check_application(&mut disk, writes, &paths, &application, true)?;
    Ok(application)
}

/// A deleted file is moved aside before checking the exact entry that
/// was removed. Use a name derived from the persisted writes so a stopped
/// deletion can be recognized and completed, never mistaken for a new file.
fn retiring_name(n: usize) -> String {
    format!(".tir-inbound-{n}.tmp")
}

fn retiring_path(path: &str, n: usize) -> String {
    match path.rsplit_once('/') {
        Some((dir, _)) => format!("{dir}/{}", retiring_name(n)),
        None => retiring_name(n),
    }
}

fn project_write(path: &str) -> bool {
    path.ends_with("/project.json")
}

fn alias_removal(application: &Application, path: &str) -> bool {
    application.aliases.contains_key(path)
        || path
            .split_once('/')
            .is_some_and(|(project, _)| application.aliases.contains_key(project))
}

fn check_application(
    disk: &mut DiskNames<'_>,
    writes: &[Write],
    paths: &BTreeMap<&str, (usize, &Write)>,
    application: &Application,
    fresh: bool,
) -> io::Result<Vec<bool>> {
    for (from, to) in &application.aliases {
        let project = !from.contains('/') && !to.contains('/');
        let draft = from
            .rsplit_once('/')
            .zip(to.rsplit_once('/'))
            .is_some_and(|((a, _), (b, _))| a == b && a.ends_with("/drafts"));
        let from_file = if project {
            format!("{from}/{PROJECT}")
        } else {
            from.clone()
        };
        let to_file = if project {
            format!("{to}/{PROJECT}")
        } else {
            to.clone()
        };
        let deletion = |path: &str| {
            paths
                .get(path)
                .is_some_and(|(_, write)| write.was.is_some() && write.bytes.is_none())
        };
        if from == to
            || !(project || draft)
            || !deletion(&from_file)
            || !paths
                .get(to_file.as_str())
                .is_some_and(|(_, write)| write.was.is_none() && write.bytes.is_some())
        {
            return Err(taken(
                &disk.root.join(to),
                io::ErrorKind::AlreadyExists.into(),
            ));
        }
        if project && let Some(folder) = disk.exact(from, application)? {
            // A case alias cannot use a second project directory until
            // the old spelling is gone. Never move or remove unrelated
            // entries just to make the directory empty.
            let mut dirs = vec![folder];
            while let Some(dir) = dirs.pop() {
                for item in fs::read_dir(dir)? {
                    let item = item?;
                    let path = item.path();
                    let name = item.file_name();
                    if name == DRAFTS
                        && path.parent() == Some(disk.root.join(from).as_path())
                        && item.file_type()?.is_dir()
                    {
                        dirs.push(path);
                        continue;
                    }
                    let relative = path.strip_prefix(disk.root).ok().and_then(Path::to_str);
                    let planned = relative.is_some_and(deletion);
                    let retiring = !fresh
                        && name.to_str().is_some_and(|name| {
                            name.strip_prefix(".tir-inbound-")
                                .and_then(|n| n.strip_suffix(".tmp"))
                                .and_then(|n| n.parse::<usize>().ok())
                                .and_then(|n| writes.get(n).map(|write| (n, write)))
                                .is_some_and(|(n, write)| {
                                    deletion(&write.path)
                                        && relative == Some(retiring_path(&write.path, n).as_str())
                                })
                        });
                    if !planned && !retiring {
                        return Err(taken(&path, io::ErrorKind::AlreadyExists.into()));
                    }
                }
            }
        }
    }
    let mut pending = Vec::with_capacity(writes.len());
    for (n, write) in writes.iter().enumerate() {
        let read = |path: Option<PathBuf>| -> io::Result<Option<Vec<u8>>> {
            path.map(|file| fs::read(regular_file(&file)?)).transpose()
        };
        let current = read(disk.exact(&write.path, application)?)?;
        let mut needed = current != write.bytes;
        if (fresh || needed) && current != write.was {
            if write.was.is_none() {
                return Err(taken(
                    &disk.root.join(&write.path),
                    io::ErrorKind::AlreadyExists.into(),
                ));
            }
            return Err(changed_on_disk(&write.path));
        }
        if write.bytes.is_none() && write.was.is_some() {
            let aside = retiring_path(&write.path, n);
            if let Some(file) = disk.exact(&aside, application)? {
                if fresh || current.is_some() || read(Some(file.clone()))? != write.was {
                    return Err(taken(&file, io::ErrorKind::AlreadyExists.into()));
                }
                needed = true;
            }
        }
        pending.push(needed);
    }
    Ok(pending)
}

/// Replay the original writes. A path must hold exactly its before or after
/// state, checked again before mutation. Clear only proved aliases before
/// creating files; otherwise write drafts before manifests and remove last.
pub(crate) fn apply_application(
    root: &Path,
    writes: &[Write],
    application: &Application,
    mut after: impl FnMut(usize) -> io::Result<()>,
) -> io::Result<()> {
    let paths = incoming_paths(writes)?;
    let mut disk = DiskNames::new(root);
    let pending = check_application(&mut disk, writes, &paths, application, false)?;
    let mut phase = [
        Vec::new(),
        Vec::new(),
        Vec::new(),
        Vec::new(),
        Vec::new(),
        Vec::new(),
        Vec::new(),
    ];
    let mut emptied = Vec::new();
    for (n, write) in writes.iter().enumerate() {
        let project = project_write(&write.path);
        let file = root.join(&write.path);
        if let Some(parent) = file.parent()
            && !alias_removal(application, &write.path)
        {
            if write.bytes.is_none() {
                emptied.push(parent.to_owned());
            }
            if !pending[n] && disk.exact(&write.path, application)?.is_some() {
                // A previous write may have completed its rename but not
                // its directory sync.
                files::sync_dir(parent)?;
            }
        }
        if !pending[n] {
            continue;
        }
        let order = match (&write.bytes, &write.was) {
            (None, _) if alias_removal(application, &write.path) => usize::from(!project),
            (Some(_), _) if project => 4,
            (Some(_), None) => 2,
            (Some(_), Some(_)) => 3,
            (None, _) if !project => 5,
            (None, _) => 6,
        };
        phase[order].push(n);
    }
    let mut done = 0;
    for (order, phase) in phase.into_iter().enumerate() {
        if order == 2 {
            let mut disk = DiskNames::new(root);
            for from in application
                .aliases
                .keys()
                .filter(|from| !from.contains('/'))
            {
                if let Some(folder) = disk.exact(from, application)? {
                    match fs::remove_dir(folder.join(DRAFTS)) {
                        Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                        result => result?,
                    }
                    files::sync_dir(&folder)?;
                    fs::remove_dir(folder)?;
                }
                files::sync_dir(root)?;
            }
        }
        for n in phase {
            let write = &writes[n];
            match (&write.bytes, &write.was) {
                (Some(bytes), None) => {
                    let file = place(root, &write.path)?;
                    files::create_new(&file, bytes).map_err(|error| taken(&file, error))?;
                }
                (Some(bytes), Some(was)) => {
                    let file = place(root, &write.path)?;
                    files::replace_if(
                        regular_file(&file)?,
                        bytes,
                        |held| held == was.as_slice(),
                        || changed_on_disk(&write.path),
                    )?;
                }
                (None, Some(was)) => retire(root, &write.path, n, was)?,
                (None, None) => continue,
            }
            done += 1;
            after(done)?;
        }
    }
    // Leave a writer's other files alone; only empty directories go.
    emptied.sort_unstable();
    emptied.dedup();
    for dir in emptied.iter().rev() {
        let mut dir = dir.as_path();
        while dir != root {
            match fs::remove_dir(dir) {
                Ok(()) => {}
                Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                Err(error)
                    if matches!(
                        error.kind(),
                        io::ErrorKind::DirectoryNotEmpty | io::ErrorKind::AlreadyExists
                    ) =>
                {
                    break;
                }
                Err(error) => return Err(error),
            }
            let Some(parent) = dir.parent() else { break };
            if parent.is_dir() {
                files::sync_dir(parent)?;
            }
            dir = parent;
        }
    }
    Ok(())
}

fn retire(root: &Path, path: &str, n: usize, was: &[u8]) -> io::Result<()> {
    let file = root.join(path);
    let aside = file.with_file_name(retiring_name(n));
    let parent = file.parent().unwrap_or(root);
    match fs::symlink_metadata(&aside) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => {
            move_noreplace(&file, &aside)?;
            files::sync_dir(parent)?;
        }
        Err(error) => return Err(error),
        Ok(_) => {}
    }
    if !files::held(&aside, |bytes| bytes == was)? {
        // An external process replaced the original just before the move.
        // Never delete it, even if we cannot restore its old name.
        move_noreplace(&aside, &file)?;
        files::sync_dir(parent)?;
        return Err(changed_on_disk(path));
    }
    fs::remove_file(&aside)?;
    files::sync_dir(parent)
}

/// The file at the library path `path`, its project's folder and `drafts`
/// made if need be, each a real folder of the library's.
fn place(root: &Path, path: &str) -> io::Result<PathBuf> {
    let mut dir = root.to_owned();
    let mut parts: Vec<&str> = path.split('/').collect();
    let name = parts.pop().unwrap_or_default();
    for part in parts {
        dir.push(entry(part)?);
        match fs::create_dir(&dir) {
            Ok(()) => files::sync_dir(dir.parent().unwrap_or(root))?,
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {
                real_dir(dir.clone())?;
            }
            Err(error) => return Err(error),
        }
    }
    Ok(dir.join(name))
}

fn changed_on_disk(path: &str) -> io::Error {
    io::Error::other(Changed(format!(
        "“{path}” changed on disk while Tir was bringing in changes, so Tir stopped there."
    )))
}

/// `name`, refused unless it is one entry of a folder and not hidden: never
/// `..`, a path, or `.git`. The interface's names are such
/// (`isSafeName` in `src/core/file-names.ts`).
fn entry(name: &str) -> io::Result<&str> {
    let one = !name.is_empty()
        && !name.starts_with('.')
        && !name.contains(['/', '\\', '\0'])
        && name.len() <= 255;
    if one {
        Ok(name)
    } else {
        Err(refused(format!(
            "“{name}” is not a name Tir gives anything in the library."
        )))
    }
}

/// `file`, a draft that must be there, refused unless it is a file of its
/// own (`regular_file`).
fn existing_draft(file: &Path) -> io::Result<&Path> {
    match fs::symlink_metadata(file) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Err(io::Error::new(
            io::ErrorKind::NotFound,
            format!("The draft file “{}” is missing.", name_of(file)),
        )),
        _ => regular_file(file),
    }
}

/// `name` as a draft's file.
fn draft_entry(name: &str) -> io::Result<&str> {
    if entry(name)?.ends_with(DRAFT) {
        Ok(name)
    } else {
        Err(refused(format!("“{name}” is not a draft's file.")))
    }
}

/// Library paths Git may record, independent of any ignore rules.
pub fn is_backup_path(path: &str) -> bool {
    if path == DICTIONARY {
        return true;
    }
    let Some((folder, file)) = path.split_once('/') else {
        return false;
    };
    if entry(folder).is_err() || folder.ends_with(".tmp") {
        return false;
    }
    if file == PROJECT {
        return true;
    }
    file.split_once('/').is_some_and(|(dir, name)| {
        dir == DRAFTS && entry(name).is_ok() && (name.ends_with(DRAFT) || name.ends_with(COPY))
    })
}

/// The project folder `folder`, which must be in the library.
fn project_dir(root: &Path, folder: &str) -> io::Result<PathBuf> {
    real_dir(root.join(entry(folder)?))
}

/// The `drafts` folder of the project in `dir`.
fn drafts_dir(dir: &Path) -> io::Result<PathBuf> {
    real_dir(dir.join(DRAFTS))
}

/// `dir`, refused unless it is a folder of its own: through a link to a
/// folder elsewhere, a write would land outside the library.
fn real_dir(dir: PathBuf) -> io::Result<PathBuf> {
    if fs::symlink_metadata(&dir)?.is_dir() {
        Ok(dir)
    } else {
        Err(refused(format!(
            "“{}” is not a folder in the library.",
            name_of(&dir)
        )))
    }
}

/// `file`, refused unless it is a file of its own: through a link, a read
/// would bring a file from outside the library into it.
fn regular_file(file: &Path) -> io::Result<&Path> {
    if fs::symlink_metadata(file)?.is_file() {
        Ok(file)
    } else {
        Err(refused(format!(
            "“{}” is not a file in the library.",
            name_of(file)
        )))
    }
}

/// The text of the project file in `dir`.
fn read_project(dir: &Path) -> io::Result<String> {
    files::read_text(regular_file(&dir.join(PROJECT))?)
}

/// Refuses a change when the project file in `dir` is no longer `was`, the
/// text the interface made the change from, so that a change made from an
/// older reading never undoes a newer one.
fn unchanged(dir: &Path, was: &str) -> io::Result<()> {
    if fs::read(regular_file(&dir.join(PROJECT))?)? == was.as_bytes() {
        Ok(())
    } else {
        Err(project_changed(dir))
    }
}

fn project_changed(dir: &Path) -> io::Error {
    io::Error::other(format!(
        "“{}” changed since Tir last read it.",
        name_of(dir)
    ))
}

/// Puts `project` in place as the project file in `dir` while that file
/// still holds `was` (`unchanged`), checked as it is replaced
/// (`files::publish_if`); the folder's sync is the caller's.
fn publish_manifest(dir: &Path, was: &str, project: &str) -> io::Result<()> {
    files::publish_if(
        &dir.join(PROJECT),
        project.as_bytes(),
        |held| held == was.as_bytes(),
        || project_changed(dir),
    )
}

/// Replaces the project file in `dir`, which must still be `was`, with
/// `project`. The change is done once the file is in place: a failure to
/// sync the folder after must not report it undone, or the page would keep
/// a reading the file no longer holds and every later change would be
/// refused.
fn publish_project(dir: &Path, was: &str, project: &str) -> io::Result<()> {
    publish_manifest(dir, was, project)?;
    let _ = files::sync_dir(dir);
    Ok(())
}

/// Makes the library's folder, and any folder above it that is missing, so
/// that each stays after a crash.
pub fn make_library(root: &Path) -> io::Result<()> {
    let mut missing = Vec::new();
    let mut dir = root;
    while fs::symlink_metadata(dir).is_err() {
        missing.push(dir);
        match dir.parent() {
            Some(parent) => dir = parent,
            None => break,
        }
    }
    fs::create_dir_all(root)?;
    for dir in missing.into_iter().rev() {
        if let Some(parent) = dir.parent() {
            files::sync_dir(parent)?;
        }
    }
    Ok(())
}

/// Makes the folder `dir`, refusing when anything has its name.
fn claim_dir(dir: &Path) -> io::Result<()> {
    fs::create_dir(dir).map_err(|error| taken(dir, error))
}

/// Makes the empty file `file` for a draft and returns its Fountain copy's
/// path, refusing when either name is taken.
fn claim_draft(file: &Path) -> io::Result<PathBuf> {
    let copy = copy_of(file);
    if fs::symlink_metadata(&copy).is_ok() {
        return Err(taken(&copy, io::ErrorKind::AlreadyExists.into()));
    }
    claim_file(file)?;
    Ok(copy)
}

fn claim_file(file: &Path) -> io::Result<()> {
    OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(file)
        .map(drop)
        .map_err(|error| taken(file, error))
}

/// Copies bytes and the last-save time, leaving the directory sync to the caller.
fn publish_copy(source: &mut fs::File, path: &Path) -> io::Result<()> {
    let modified = source.metadata()?.modified()?;
    files::publish_with(path, |file| {
        io::copy(source, file)?;
        file.set_modified(modified)
    })
}

/// A new, empty, hidden folder in `root`, `.<operation>.<pid>-<n>.tmp`
/// with the first `n` free.
fn claim_hidden_dir(root: &Path, operation: &str) -> io::Result<PathBuf> {
    let pid = std::process::id();
    for n in 0..=u32::MAX {
        let dir = root.join(format!(".{operation}.{pid}-{n}.tmp"));
        match fs::create_dir(&dir) {
            Ok(()) => return Ok(dir),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
            Err(error) => return Err(error),
        }
    }
    Err(io::Error::new(
        io::ErrorKind::AlreadyExists,
        "no free temporary folder name",
    ))
}

/// The Fountain copy beside the draft `file`.
fn copy_of(file: &Path) -> PathBuf {
    let name = name_of(file);
    file.with_file_name(format!(
        "{}{COPY}",
        name.strip_suffix(DRAFT).unwrap_or(&name)
    ))
}

fn name_of(path: &Path) -> String {
    path.file_name()
        .unwrap_or(path.as_os_str())
        .to_string_lossy()
        .into_owned()
}

fn refused(message: String) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidInput, message)
}

fn taken(path: &Path, error: io::Error) -> io::Error {
    if error.kind() != io::ErrorKind::AlreadyExists {
        return error;
    }
    io::Error::new(
        io::ErrorKind::AlreadyExists,
        format!("“{}” is already in the library.", name_of(path)),
    )
}

/// The library's commands. Each takes names, checked as above, and the
/// texts to write; a change to a project also takes `was`, the project
/// file's text it was made from. An error comes back as its message. Each
/// command that may change the library tells backup, which records the
/// changes once the library has been quiet for a while.
pub mod commands {
    use super::Library;
    use crate::backup::Backup;
    use crate::git::Git;
    use std::io;
    use std::path::Path;
    use tauri::{AppHandle, Manager, State};

    /// Runs `command` in the library, one command at a time, once the
    /// library's path still reaches the folder Tir holds (`still_held`).
    fn attempt<T>(
        library: &Library,
        command: impl FnOnce(&Path) -> io::Result<T>,
    ) -> io::Result<T> {
        let _one_at_a_time = library
            .busy
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let root = library
            .root
            .as_deref()
            .map_err(|problem| io::Error::other(problem.clone()))?;
        if let Some(&held) = library.held.get() {
            super::still_held(root, held)?;
        }
        if crate::sync::forwarding(root) || crate::sync::combining(root) {
            return Err(io::Error::other(
                "Tir must finish bringing in changes before opening or editing this library.",
            ));
        }
        command(root)
    }

    fn run<T>(
        library: &Library,
        command: impl FnOnce(&Path) -> io::Result<T>,
    ) -> Result<T, String> {
        attempt(library, command).map_err(|error| error.to_string())
    }

    /// `run` for a command that changes the library, even when it fails
    /// part way.
    fn change<T>(
        library: &Library,
        backup: &Backup,
        command: impl FnOnce(&Path) -> io::Result<T>,
    ) -> Result<T, String> {
        let result = run(library, command);
        backup.changed();
        result
    }

    #[tauri::command(async)]
    pub fn list_library(
        library: State<'_, Library>,
        git: State<'_, Git>,
    ) -> Result<super::Listing, String> {
        let (root, mut listing) = run(&library, |root| Ok((root.to_owned(), super::list(root)?)))?;
        library.date(&root, &git, &mut listing);
        Ok(listing)
    }

    /// The library's folder as the writer would type it, for the Projects
    /// screen to show when the library is empty. The page only shows it: no
    /// command takes a path.
    #[tauri::command(async)]
    pub fn library_place(app: AppHandle, library: State<'_, Library>) -> Result<String, String> {
        let root = library.root.as_deref().map_err(Clone::clone)?;
        Ok(super::shown(root, app.path().home_dir().ok().as_deref()))
    }

    #[tauri::command(async)]
    pub fn create_project(
        library: State<'_, Library>,
        backup: State<'_, Backup>,
        folder: String,
        project: String,
        draft: String,
        text: String,
        copy: String,
    ) -> Result<Option<String>, String> {
        change(&library, &backup, |root| {
            let warning = super::create_project(root, &folder, &project, &draft, &text, &copy)?;
            library.saw(&folder, &draft, &text);
            Ok(warning)
        })
    }

    #[tauri::command(async)]
    pub fn write_project(
        library: State<'_, Library>,
        backup: State<'_, Backup>,
        folder: String,
        was: String,
        project: String,
    ) -> Result<(), String> {
        change(&library, &backup, |root| {
            super::write_project(root, &folder, &was, &project)
        })
    }

    #[tauri::command(async)]
    pub fn rename_project(
        library: State<'_, Library>,
        backup: State<'_, Backup>,
        folder: String,
        to: String,
        was: String,
        project: String,
    ) -> Result<super::ProjectRename, String> {
        change(&library, &backup, |root| {
            let renamed = super::rename_project(root, &folder, &to, &was, &project)?;
            if folder != renamed.folder {
                library.moved_project(&folder, Some(&renamed.folder));
            }
            Ok(renamed)
        })
    }

    /// Deletes the project `folder` if it is still as listed (`version`).
    #[tauri::command(async)]
    pub fn delete_project(
        library: State<'_, Library>,
        backup: State<'_, Backup>,
        folder: String,
        version: String,
    ) -> Result<(), String> {
        change(&library, &backup, |root| {
            super::delete_project(root, &folder, &version)?;
            library.moved_project(&folder, None);
            Ok(())
        })
    }

    // The page names each argument; a struct would change what it sends.
    #[allow(clippy::too_many_arguments)]
    #[tauri::command(async)]
    pub fn create_draft(
        library: State<'_, Library>,
        backup: State<'_, Backup>,
        folder: String,
        draft: String,
        text: String,
        copy: String,
        was: String,
        project: String,
    ) -> Result<(), String> {
        change(&library, &backup, |root| {
            super::create_draft(root, &folder, &draft, &text, &copy, &was, &project)?;
            library.saw(&folder, &draft, &text);
            Ok(())
        })
    }

    /// The draft's text; with `shown`, the text the page shows and edits,
    /// which saves may then replace.
    #[tauri::command(async)]
    pub fn read_draft(
        library: State<'_, Library>,
        folder: String,
        draft: String,
        shown: bool,
    ) -> Result<String, String> {
        run(&library, |root| {
            let text = super::read_draft(root, &folder, &draft)?;
            if shown {
                library.saw(&folder, &draft, &text);
            }
            Ok(text)
        })
    }

    /// Why a save failed, as the page hears it: `changed` when what Tir saw
    /// on disk has changed since (`super::changed`).
    #[derive(serde::Serialize)]
    pub struct SaveFailed {
        message: String,
        changed: bool,
    }

    /// Without `text`, reconciles only the copy of the draft the page opened.
    #[tauri::command(async)]
    pub fn write_draft(
        library: State<'_, Library>,
        backup: State<'_, Backup>,
        folder: String,
        draft: String,
        text: Option<String>,
        copy: String,
    ) -> Result<(), SaveFailed> {
        let result = attempt(&library, |root| match text {
            Some(text) => library
                .save(root, &folder, &draft, &text, &copy)
                .map(|()| true),
            None => library.reconcile_copy(root, &folder, &draft, &copy),
        });
        // A refused save wrote nothing: it must not put backup off again,
        // as each retry would.
        if !matches!(result, Ok(false)) && !result.as_ref().is_err_and(super::changed) {
            backup.changed();
        }
        result.map(drop).map_err(|error| SaveFailed {
            message: error.to_string(),
            changed: super::changed(&error),
        })
    }

    // The page names each argument; a struct would change what it sends.
    #[allow(clippy::too_many_arguments)]
    #[tauri::command(async)]
    pub fn rename_draft(
        library: State<'_, Library>,
        backup: State<'_, Backup>,
        folder: String,
        draft: String,
        to: String,
        was: String,
        project: String,
        checkpoint: super::DraftCheckpoint,
    ) -> Result<super::DraftRename, String> {
        change(&library, &backup, |root| {
            let renamed =
                super::rename_draft(root, &folder, &draft, &to, &was, &project, Some(checkpoint))?;
            library.moved(&folder, &draft, &renamed.file);
            Ok(renamed)
        })
    }

    /// Deletes the draft on screen, as Tir last saw it.
    #[tauri::command(async)]
    pub fn delete_draft(
        library: State<'_, Library>,
        backup: State<'_, Backup>,
        folder: String,
        draft: String,
        was: String,
        project: String,
    ) -> Result<Option<String>, String> {
        change(&library, &backup, |root| {
            let seen = library.holds(&folder, &draft);
            let warning = super::delete_draft(root, &folder, &draft, seen, &was, &project)?;
            library.forget(&folder, &draft);
            Ok(warning)
        })
    }

    #[tauri::command(async)]
    pub fn read_dictionary(library: State<'_, Library>) -> Result<String, String> {
        run(&library, super::read_dictionary)
    }

    #[tauri::command(async)]
    pub fn add_to_dictionary(
        library: State<'_, Library>,
        backup: State<'_, Backup>,
        word: String,
    ) -> Result<(), String> {
        change(&library, &backup, |root| super::add_word(root, &word))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::files::tests::TempDir;
    use std::os::unix::fs::symlink;

    // The texts are the interface's to make and this side's only to write,
    // so any text will do; these look like what the interface writes.
    const SALT: &str = "{\"format\": \"tir-project\", \"name\": \"Salt Line\"}\n";
    const TIDE: &str = "{\"format\": \"tir-project\", \"name\": \"Tide Line\"}\n";
    const LOW: &str = "{\"format\": \"tir-project\", \"name\": \"Low Tide\"}\n";
    const FIRST: &str = "{\"format\": \"tir-draft\", \"elements\": [\"first\"]}\n";
    const REWRITE: &str = "{\"format\": \"tir-draft\", \"elements\": [\"rewrite\"]}\n";
    const FIRST_COPY: &str = "INT. FIRST - NIGHT\n";
    const REWRITE_COPY: &str = "INT. REWRITE - NIGHT\n";

    /// A library, `root`, in a temporary folder beside `outside`, a folder a
    /// name or link that escaped the library would reach.
    struct Trial {
        dir: TempDir,
        root: PathBuf,
        outside: PathBuf,
    }

    impl Trial {
        /// The library holding "Salt Line", its project file `SALT` and its
        /// one draft "First Draft.tir", `FIRST`, with its copy, `FIRST_COPY`.
        fn new() -> Self {
            let dir = TempDir::new();
            let root = dir.0.join("Screenplays");
            let outside = dir.0.join("outside");
            fs::create_dir(&outside).unwrap();
            fs::write(outside.join(PROJECT), SALT).unwrap();
            create_project(
                &root,
                "Salt Line",
                SALT,
                "First Draft.tir",
                FIRST,
                FIRST_COPY,
            )
            .unwrap();
            Trial { dir, root, outside }
        }

        fn read(&self, path: &str) -> String {
            fs::read_to_string(self.root.join(path)).unwrap()
        }

        fn names(&self, path: &str) -> Vec<String> {
            entry_names(&self.root.join(path)).unwrap()
        }

        /// "Salt Line" as `Trial::new` made it.
        fn assert_salt_line_untouched(&self) {
            assert_eq!(self.names("Salt Line"), ["drafts", PROJECT]);
            assert_eq!(
                self.names("Salt Line/drafts"),
                ["First Draft.fountain", "First Draft.tir"]
            );
            assert_eq!(self.read("Salt Line/project.json"), SALT);
            assert_eq!(self.read("Salt Line/drafts/First Draft.tir"), FIRST);
            assert_eq!(
                self.read("Salt Line/drafts/First Draft.fountain"),
                FIRST_COPY
            );
        }

        /// Only `outside` and the library, and `outside` as it was made.
        fn assert_outside_untouched(&self) {
            assert_eq!(self.dir.names(), ["Screenplays", "outside"]);
            assert_eq!(entry_names(&self.outside).unwrap(), [PROJECT]);
            assert_eq!(
                fs::read_to_string(self.outside.join(PROJECT)).unwrap(),
                SALT
            );
        }
    }

    /// Deletes the project `folder` as it is now listed, as the Projects
    /// screen does.
    fn delete(root: &Path, folder: &str) -> io::Result<()> {
        let version = project_version(&root.join(folder)).unwrap_or_default();
        delete_project(root, folder, &version)
    }

    #[test]
    fn finds_the_library() {
        let home = Path::new("/home/you");
        let sandbox = Path::new("/tmp/tir-trial");
        assert_eq!(
            root(None, Some(home), None),
            Some(PathBuf::from("/home/you/Screenplays"))
        );
        // A trial run's library is never the writer's.
        assert_eq!(
            root(None, Some(home), Some(sandbox)),
            Some(PathBuf::from("/tmp/tir-trial/Screenplays"))
        );
        assert_eq!(
            root(Some("/srv/scripts"), Some(home), Some(sandbox)),
            Some(PathBuf::from("/srv/scripts"))
        );
        assert_eq!(
            root(Some("~/Scripts/Tir"), Some(home), None),
            Some(PathBuf::from("/home/you/Scripts/Tir"))
        );
        assert_eq!(
            root(Some("~"), Some(home), None),
            Some(PathBuf::from("/home/you"))
        );
        // A folder it cannot place gives the default.
        for configured in ["Scripts", "", "~other/Scripts", "./Scripts"] {
            assert_eq!(
                root(Some(configured), Some(home), None),
                Some(PathBuf::from("/home/you/Screenplays")),
                "{configured}"
            );
        }
        assert_eq!(
            root(Some("~/Scripts"), None, Some(sandbox)),
            Some(PathBuf::from("/tmp/tir-trial/Screenplays"))
        );
        assert_eq!(root(None, None, None), None);
    }

    #[test]
    fn shows_the_library_from_the_home_folder() {
        let home = Path::new("/home/you");
        let shown_in = |root: &str, home| shown(Path::new(root), home);
        assert_eq!(
            shown_in("/home/you/Screenplays", Some(home)),
            "~/Screenplays"
        );
        assert_eq!(
            shown_in("/home/you/Scripts/Tir", Some(home)),
            "~/Scripts/Tir"
        );
        assert_eq!(shown_in("/home/you", Some(home)), "~");
        assert_eq!(
            shown_in("/home/young/Screenplays", Some(home)),
            "/home/young/Screenplays"
        );
        assert_eq!(
            shown_in("/tmp/tir-trial/Screenplays", Some(home)),
            "/tmp/tir-trial/Screenplays"
        );
        assert_eq!(
            shown_in("/home/you/Screenplays", None),
            "/home/you/Screenplays"
        );
    }

    #[test]
    fn makes_the_library_with_its_first_project() {
        let dir = TempDir::new();
        let root = dir.0.join("Documents").join("Screenplays");
        assert_eq!(list(&root).unwrap(), Listing::default());
        create_project(
            &root,
            "Salt Line",
            SALT,
            "First Draft.tir",
            FIRST,
            FIRST_COPY,
        )
        .unwrap();
        assert_eq!(entry_names(&root).unwrap(), ["Salt Line"]);
        assert_eq!(
            entry_names(&root.join("Salt Line")).unwrap(),
            ["drafts", PROJECT]
        );
        assert_eq!(
            fs::read_to_string(root.join("Salt Line/project.json")).unwrap(),
            SALT
        );
        assert_eq!(
            fs::read_to_string(root.join("Salt Line/drafts/First Draft.tir")).unwrap(),
            FIRST
        );
        assert_eq!(
            fs::read_to_string(root.join("Salt Line/drafts/First Draft.fountain")).unwrap(),
            FIRST_COPY
        );
        let mut listing = list(&root).unwrap();
        // When the draft was written: `lists_when_each_draft_was_last_written`.
        let edited = std::mem::take(&mut listing.projects[0].edited);
        assert_eq!(edited.keys().collect::<Vec<_>>(), ["First Draft.tir"]);
        // What Delete must find: `deleting_a_project_keeps_it_if_it_changed_since_it_was_listed`.
        let version = std::mem::take(&mut listing.projects[0].version);
        assert!(!version.is_empty());
        assert_eq!(
            listing,
            Listing {
                names: vec!["Salt Line".into()],
                projects: vec![Listed {
                    folder: "Salt Line".into(),
                    text: Some(SALT.into()),
                    problem: None,
                    files: vec!["First Draft.fountain".into(), "First Draft.tir".into()],
                    edited: BTreeMap::new(),
                    version: String::new(),
                }],
            }
        );
    }

    #[test]
    fn a_staged_project_whose_directory_does_not_sync_is_not_published() {
        let trial = Trial::new();
        let result = create_project_with(
            &trial.root,
            "Tide Line",
            TIDE,
            "First Draft.tir",
            REWRITE,
            REWRITE_COPY,
            |dir| {
                if dir.parent() == Some(trial.root.as_path()) {
                    Err(io::Error::other("injected project directory sync failure"))
                } else {
                    files::sync_dir(dir)
                }
            },
        );
        assert!(result.is_err());
        assert_eq!(trial.names(""), ["Salt Line"]);
        create_project(
            &trial.root,
            "Tide Line",
            TIDE,
            "First Draft.tir",
            REWRITE,
            REWRITE_COPY,
        )
        .unwrap();
        assert_eq!(trial.names(""), ["Salt Line", "Tide Line"]);
        assert_eq!(trial.read("Tide Line/drafts/First Draft.tir"), REWRITE);
    }

    #[test]
    fn a_created_project_is_openable_after_the_library_sync_fails() {
        let trial = Trial::new();
        let warning = create_project_with(
            &trial.root,
            "Tide Line",
            TIDE,
            "First Draft.tir",
            REWRITE,
            REWRITE_COPY,
            |dir| {
                if dir == trial.root {
                    Err(io::Error::other("injected library sync failure"))
                } else {
                    files::sync_dir(dir)
                }
            },
        )
        .unwrap()
        .unwrap();
        assert!(warning.contains("injected library sync failure"));
        let listing = list(&trial.root).unwrap();
        assert_eq!(listing.names, ["Salt Line", "Tide Line"]);
        assert_eq!(listing.projects[1].text.as_deref(), Some(TIDE));
        assert_eq!(
            read_draft(&trial.root, "Tide Line", "First Draft.tir").unwrap(),
            REWRITE
        );
        assert_eq!(
            trial.read("Tide Line/drafts/First Draft.fountain"),
            REWRITE_COPY
        );
    }

    #[test]
    fn adds_the_writers_words_to_a_dictionary_in_the_library() {
        let dir = TempDir::new();
        let root = dir.0.join("Screenplays");
        assert_eq!(read_dictionary(&root).unwrap(), "");
        // A word may come before the first project: the library is made.
        add_word(&root, "Okafor").unwrap();
        add_word(&root, "Halcyon").unwrap();
        add_word(&root, "Okafor").unwrap();
        assert_eq!(read_dictionary(&root).unwrap(), "Okafor\nHalcyon\n");
        // A line the writer typed without its line break keeps its own line.
        fs::write(root.join(DICTIONARY), "Okafor\nTeo").unwrap();
        add_word(&root, "Tomás").unwrap();
        assert_eq!(read_dictionary(&root).unwrap(), "Okafor\nTeo\nTomás\n");
        // The dictionary is no project, but no project takes its name.
        let listing = list(&root).unwrap();
        assert_eq!(listing.names, [DICTIONARY]);
        assert!(listing.projects.is_empty());
    }

    #[test]
    fn refuses_what_is_no_word_and_a_dictionary_that_is_a_link() {
        let trial = Trial::new();
        for word in ["", "two words", "line\nbreak", "tab\t", &"long".repeat(26)] {
            assert_eq!(
                add_word(&trial.root, word).unwrap_err().kind(),
                io::ErrorKind::InvalidInput,
                "{word:?}"
            );
        }
        assert_eq!(trial.names(""), ["Salt Line"]);
        symlink(trial.outside.join(PROJECT), trial.root.join(DICTIONARY)).unwrap();
        assert!(read_dictionary(&trial.root).is_err());
        assert!(add_word(&trial.root, "Okafor").is_err());
        trial.assert_outside_untouched();
    }

    #[test]
    fn lists_when_each_draft_was_last_written() {
        let trial = Trial::new();
        // Neither its copy nor a link, a folder or a note is a draft.
        let drafts = trial.root.join("Salt Line/drafts");
        symlink(trial.outside.join(PROJECT), drafts.join("Linked.tir")).unwrap();
        fs::create_dir(drafts.join("Folder.tir")).unwrap();
        fs::write(drafts.join("notes.txt"), "notes").unwrap();
        let edited = |root: &Path| list(root).unwrap().projects.remove(0).edited;
        let made = edited(&trial.root);
        assert_eq!(made.keys().collect::<Vec<_>>(), ["First Draft.tir"]);
        let now = std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_secs_f64()
            * 1e3;
        let first = made["First Draft.tir"];
        assert!((now - first).abs() < 10_000.0, "{now} {first}");

        // A save is an edit, but renaming the project is not.
        std::thread::sleep(std::time::Duration::from_millis(50));
        rename_project(&trial.root, "Salt Line", "Tide Line", SALT, TIDE).unwrap();
        assert_eq!(edited(&trial.root)["First Draft.tir"], first);
        write_draft(
            &trial.root,
            "Tide Line",
            "First Draft.tir",
            REWRITE,
            REWRITE_COPY,
            None,
        )
        .unwrap();
        let saved = edited(&trial.root)["First Draft.tir"];
        // The file system's clock may lag a few milliseconds behind.
        assert!(saved - first > 30.0, "{first} {saved}");
    }

    #[test]
    fn clone_and_pull_show_each_drafts_own_date_without_hiding_local_edits() {
        use crate::git::tests::{elsewhere, github, sandboxed};
        use std::time::Duration;

        const FIRST_PATH: &str = "Salt Line/drafts/First Draft.tir";
        const OTHER_PATH: &str = "Salt Line/drafts/Révision 2.tir";
        let trial = Trial::new();
        let git = sandboxed(&trial.dir);
        let bare = github(&trial.dir);
        git.init(&trial.root).unwrap();
        fs::write(trial.root.join(OTHER_PATH), FIRST).unwrap();
        elsewhere(&trial.dir, &trial.root, &["add", "--all"]);
        elsewhere(
            &trial.dir,
            &trial.root,
            &[
                "commit",
                "-qm",
                "First drafts",
                "--date=2020-01-01T00:00:00Z",
            ],
        );
        let remote = bare.to_str().unwrap();
        elsewhere(&trial.dir, &trial.root, &["push", "-q", remote, "main"]);
        elsewhere(&trial.dir, &trial.dir.0, &["clone", "-q", remote, "other"]);
        let other = trial.dir.0.join("other");
        let library = Library::new(Some(other.clone()), None);
        let dates = || {
            let mut listing = list(&other).unwrap();
            library.date(&other, &git, &mut listing);
            listing.projects.remove(0).edited
        };
        assert_eq!(dates()["First Draft.tir"], 1_577_836_800_000.0);
        assert_eq!(dates()["Révision 2.tir"], 1_577_836_800_000.0);

        fs::write(trial.root.join(FIRST_PATH), REWRITE).unwrap();
        fs::remove_file(trial.root.join(OTHER_PATH)).unwrap();
        elsewhere(&trial.dir, &trial.root, &["add", "--all"]);
        elsewhere(
            &trial.dir,
            &trial.root,
            &["commit", "-qm", "Rewrite", "--date=2020-02-01T00:00:00Z"],
        );
        fs::write(trial.root.join(DICTIONARY), "Harbour\n").unwrap();
        elsewhere(&trial.dir, &trial.root, &["add", "--all"]);
        elsewhere(
            &trial.dir,
            &trial.root,
            &["commit", "-qm", "Dictionary", "--date=2020-03-01T00:00:00Z"],
        );
        elsewhere(&trial.dir, &trial.root, &["push", "-q", remote, "main"]);
        elsewhere(&trial.dir, &other, &["pull", "-q", "--ff-only"]);
        assert_eq!(dates()["First Draft.tir"], 1_580_515_200_000.0);

        // A new draft at a deleted path must not inherit that path's old date.
        for (path, text) in [(FIRST_PATH, FIRST), (OTHER_PATH, REWRITE)] {
            fs::write(other.join(path), text).unwrap();
            fs::File::open(other.join(path))
                .unwrap()
                .set_modified(UNIX_EPOCH + Duration::from_secs(1_700_000_000))
                .unwrap();
        }
        let check_local_dates = || {
            let edited = dates();
            assert_eq!(edited["First Draft.tir"], 1_700_000_000_000.0);
            assert_eq!(edited["Révision 2.tir"], 1_700_000_000_000.0);
        };
        check_local_dates();
        // The local edit still wins when it has been staged, but not committed.
        elsewhere(&trial.dir, &other, &["add", "--", FIRST_PATH]);
        check_local_dates();
    }

    #[test]
    fn a_merge_pull_shows_each_pulled_drafts_own_date() {
        use crate::git::tests::{elsewhere, github, sandboxed};

        const FIRST_PATH: &str = "Salt Line/drafts/First Draft.tir";
        const OTHER_PATH: &str = "Salt Line/drafts/Révision 2.tir";
        let trial = Trial::new();
        let git = sandboxed(&trial.dir);
        let bare = github(&trial.dir);
        git.init(&trial.root).unwrap();
        fs::write(trial.root.join(OTHER_PATH), FIRST).unwrap();
        let commit = |root: &Path, subject: &str, date: &str| {
            elsewhere(&trial.dir, root, &["add", "--all"]);
            elsewhere(
                &trial.dir,
                root,
                &["commit", "-qm", subject, "--date", date],
            );
        };
        commit(&trial.root, "First drafts", "2020-01-01T00:00:00Z");
        let remote = bare.to_str().unwrap();
        elsewhere(&trial.dir, &trial.root, &["push", "-q", remote, "main"]);
        elsewhere(&trial.dir, &trial.dir.0, &["clone", "-q", remote, "other"]);
        let other = trial.dir.0.join("other");
        // The first machine rewrites one draft and pushes it; the other
        // rewrites the other draft meanwhile, then pulls with a merge.
        fs::write(trial.root.join(OTHER_PATH), REWRITE).unwrap();
        commit(&trial.root, "Rewrite", "2020-02-01T00:00:00Z");
        elsewhere(&trial.dir, &trial.root, &["push", "-q", remote, "main"]);
        fs::write(other.join(FIRST_PATH), REWRITE).unwrap();
        commit(&other, "Rewrite here", "2020-03-01T00:00:00Z");
        elsewhere(
            &trial.dir,
            &other,
            &["pull", "-q", "--no-rebase", "--no-edit"],
        );
        let library = Library::new(Some(other.clone()), None);
        let mut listing = list(&other).unwrap();
        library.date(&other, &git, &mut listing);
        let edited = listing.projects.remove(0).edited;
        assert_eq!(edited["Révision 2.tir"], 1_580_515_200_000.0);
        assert_eq!(edited["First Draft.tir"], 1_583_020_800_000.0);
    }

    #[test]
    fn never_makes_a_project_over_anything_already_there() {
        let trial = Trial::new();
        fs::write(trial.root.join("README.md"), "notes").unwrap();
        for folder in ["Salt Line", "README.md"] {
            let error =
                create_project(&trial.root, folder, TIDE, "Other.tir", REWRITE, "").unwrap_err();
            assert_eq!(error.kind(), io::ErrorKind::AlreadyExists, "{folder}");
        }
        assert_eq!(trial.names(""), ["README.md", "Salt Line"]);
        assert_eq!(trial.read("README.md"), "notes");
        trial.assert_salt_line_untouched();
    }

    #[test]
    fn a_project_that_fails_to_be_made_leaves_nothing() {
        let trial = Trial::new();
        // Allowed as a name, but its temporary file's name is too long.
        let long = format!("{}.tir", "x".repeat(251));
        assert!(create_project(&trial.root, "Tide Line", TIDE, &long, FIRST, FIRST_COPY).is_err());
        assert_eq!(trial.names(""), ["Salt Line"]);
        trial.assert_salt_line_untouched();
        trial.assert_outside_untouched();
    }

    #[test]
    fn lists_every_folder_and_what_is_wrong_with_one() {
        let trial = Trial::new();
        // A damaged project file comes back as it is, for the interface to refuse.
        create_project(
            &trial.root,
            "Damaged",
            "{\"format\": \"tir-pro",
            "A.tir",
            FIRST,
            FIRST_COPY,
        )
        .unwrap();
        fs::create_dir_all(trial.root.join("Empty")).unwrap();
        fs::create_dir_all(trial.root.join("Latin-1/drafts")).unwrap();
        fs::write(
            trial.root.join("Latin-1/project.json"),
            b"{\"name\": \"Tom\xe1s\"}",
        )
        .unwrap();
        // Nothing is read through a link: not a project file, nor a drafts folder.
        fs::create_dir_all(trial.root.join("Linked file")).unwrap();
        symlink(
            trial.outside.join(PROJECT),
            trial.root.join("Linked file/project.json"),
        )
        .unwrap();
        symlink(&trial.outside, trial.root.join("Linked file/drafts")).unwrap();
        // Hidden entries, files and links are no projects.
        fs::create_dir_all(trial.root.join(".git/objects")).unwrap();
        fs::write(trial.root.join(".gitignore"), "*.tmp\n").unwrap();
        fs::write(trial.root.join("README.md"), "notes").unwrap();
        symlink(&trial.outside, trial.root.join("Linked")).unwrap();

        let listing = list(&trial.root).unwrap();
        assert_eq!(
            listing.names,
            [
                "Damaged",
                "Empty",
                "Latin-1",
                "Linked",
                "Linked file",
                "README.md",
                "Salt Line"
            ]
        );
        let shown: Vec<_> = listing
            .projects
            .iter()
            .map(|p| {
                (
                    p.folder.as_str(),
                    p.text.as_deref(),
                    p.problem.is_some(),
                    p.files.len(),
                )
            })
            .collect();
        assert_eq!(
            shown,
            [
                ("Damaged", Some("{\"format\": \"tir-pro"), false, 2),
                ("Empty", None, true, 0),
                ("Latin-1", None, true, 0),
                ("Linked file", None, true, 0),
                ("Salt Line", Some(SALT), false, 2),
            ]
        );
    }

    // These tests also run with TMPDIR on an isolated VFAT volume. Use
    // valid manifests so each checkpoint can be reopened from the listing.
    const CASE_OLD: &str = r#"{"format":"tir-project","version":1,"name":"Salt Line","activeDraft":"First Draft.tir","drafts":[{"name":"First Draft","file":"First Draft.tir"}]}"#;
    const CASE_PROJECT: &str = r#"{"format":"tir-project","version":1,"name":"salt line","activeDraft":"First Draft.tir","drafts":[{"name":"First Draft","file":"First Draft.tir"}]}"#;
    const CASE_STAGE: &str = r#"{"format":"tir-project","version":1,"name":"salt line","activeDraft":"Tir rename.tir","drafts":[{"name":"First Draft","file":"Tir rename.tir"}]}"#;
    const CASE_FINAL: &str = r#"{"format":"tir-project","version":1,"name":"salt line","activeDraft":"first draft.tir","drafts":[{"name":"first draft","file":"first draft.tir"}]}"#;

    fn sync_write(path: &str, was: Option<&str>, bytes: Option<&str>) -> Write {
        Write {
            path: path.into(),
            was: was.map(|text| text.as_bytes().to_vec()),
            bytes: bytes.map(|text| text.as_bytes().to_vec()),
        }
    }

    // Use real alias discovery when run with TMPDIR on VFAT. Otherwise
    // inject the same observed relationship, not filesystem failures.
    fn alias_application(root: &Path, writes: &[Write], pairs: &[(&str, &str)]) -> Application {
        let mut application = prepare_application(root, writes).unwrap();
        for &(from, to) in pairs {
            if root.join(to).exists() {
                assert_eq!(application.aliases.get(from).map(String::as_str), Some(to));
            } else {
                assert!(application.aliases.insert(from.into(), to.into()).is_none());
            }
        }
        application
    }

    #[test]
    fn incoming_draft_case_alias_keeps_the_new_spelling_and_edited_bytes() {
        let trial = Trial::new();
        let root = &trial.root;
        let from = "Salt Line/drafts/First Draft.tir";
        let to = "Salt Line/drafts/first draft.tir";
        let from_copy = "Salt Line/drafts/First Draft.fountain";
        let to_copy = "Salt Line/drafts/first draft.fountain";
        let writes = [
            sync_write(from, Some(FIRST), None),
            sync_write(to, None, Some(REWRITE)),
            sync_write(from_copy, Some(FIRST_COPY), None),
            sync_write(to_copy, None, Some(REWRITE_COPY)),
            sync_write("Salt Line/project.json", Some(SALT), Some(CASE_FINAL)),
        ];
        let application = alias_application(root, &writes, &[(from, to), (from_copy, to_copy)]);
        let interrupted = apply_application(root, &writes, &application, |done| {
            assert_eq!(done, 1);
            Err(io::Error::other("Stopped after retiring the old draft"))
        });
        assert!(interrupted.is_err());
        let journal = serde_json::to_vec(&application).unwrap();
        let application = serde_json::from_slice(&journal).unwrap();
        apply_application(root, &writes, &application, |_| Ok(())).unwrap();
        apply_application(root, &writes, &application, |_| Ok(())).unwrap();
        assert_eq!(
            trial.names("Salt Line/drafts"),
            ["first draft.fountain", "first draft.tir"]
        );
        assert_eq!(fs::read_to_string(root.join(to)).unwrap(), REWRITE);
        assert_eq!(
            fs::read_to_string(root.join(to_copy)).unwrap(),
            REWRITE_COPY
        );
        assert_eq!(
            fs::read_to_string(root.join("Salt Line/project.json")).unwrap(),
            CASE_FINAL
        );
    }

    #[test]
    fn incoming_project_case_alias_resumes_a_retirement_and_protects_unrelated_entries() {
        let trial = Trial::new();
        let root = &trial.root;
        let from = "Salt Line/project.json";
        let to = "salt line/project.json";
        let writes = [
            sync_write(from, Some(SALT), None),
            sync_write("Salt Line/drafts/First Draft.tir", Some(FIRST), None),
            sync_write(
                "Salt Line/drafts/First Draft.fountain",
                Some(FIRST_COPY),
                None,
            ),
            sync_write(to, None, Some(CASE_FINAL)),
            sync_write("salt line/drafts/first draft.tir", None, Some(REWRITE)),
            sync_write(
                "salt line/drafts/first draft.fountain",
                None,
                Some(REWRITE_COPY),
            ),
        ];
        let application = alias_application(root, &writes, &[("Salt Line", "salt line")]);
        let unrelated = root.join("Salt Line/drafts/notes.txt");
        fs::write(&unrelated, "The writer's notes").unwrap();
        assert_eq!(
            apply_application(root, &writes, &application, |_| Ok(()))
                .unwrap_err()
                .kind(),
            io::ErrorKind::AlreadyExists
        );
        assert_eq!(
            fs::read_to_string(&unrelated).unwrap(),
            "The writer's notes"
        );
        assert_eq!(fs::read_to_string(root.join(from)).unwrap(), SALT);
        fs::remove_file(unrelated).unwrap();
        // Interruption after the manifest was moved aside, before it
        // was removed. The plan recognizes this exact retirement path.
        fs::rename(root.join(from), root.join(retiring_path(from, 0))).unwrap();
        apply_application(root, &writes, &application, |_| Ok(())).unwrap();
        apply_application(root, &writes, &application, |_| Ok(())).unwrap();
        assert_eq!(trial.names(""), ["salt line"]);
        assert_eq!(
            trial.names("salt line/drafts"),
            ["first draft.fountain", "first draft.tir"]
        );
        assert_eq!(fs::read_to_string(root.join(to)).unwrap(), CASE_FINAL);
        assert_eq!(
            fs::read_to_string(root.join("salt line/drafts/first draft.tir")).unwrap(),
            REWRITE
        );
    }

    fn case_checkpoint() -> DraftCheckpoint {
        DraftCheckpoint {
            file: "Tir rename.tir".into(),
            project: CASE_STAGE.into(),
        }
    }

    fn reopen_listed_draft(root: &Path, project: &Listed) -> String {
        let manifest: serde_json::Value =
            serde_json::from_str(project.text.as_deref().unwrap()).unwrap();
        let file = manifest["activeDraft"].as_str().unwrap();
        assert!(project.files.iter().any(|entry| entry == file));
        read_draft(root, &project.folder, file).unwrap()
    }

    #[test]
    fn case_only_renames_store_both_spellings_and_refuse_unrelated_names() {
        let trial = Trial::new();
        write_project(&trial.root, "Salt Line", SALT, CASE_OLD).unwrap();
        let git = crate::git::tests::sandboxed(&trial.dir);
        git.init(&trial.root).unwrap();
        git.commit(&trial.root).unwrap().unwrap();
        fs::create_dir(trial.root.join("Other project")).unwrap();
        let error =
            rename_project(&trial.root, "Salt Line", "Other project", CASE_OLD, TIDE).unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::AlreadyExists);
        assert!(trial.names("Other project").is_empty());
        fs::remove_dir(trial.root.join("Other project")).unwrap();

        let renamed = rename_project(
            &trial.root,
            "Salt Line",
            "salt line",
            CASE_OLD,
            CASE_PROJECT,
        )
        .unwrap();
        assert!(renamed.renamed);
        assert_eq!(renamed.folder, "salt line");
        assert!(renamed.warning.is_none());
        let listing = list(&trial.root).unwrap();
        assert_eq!(listing.names, ["salt line"]);
        assert_eq!(
            reopen_listed_draft(&trial.root, &listing.projects[0]),
            FIRST
        );
        git.commit(&trial.root).unwrap().unwrap();
        assert_eq!(
            crate::git::tests::committed(&git, &trial.root),
            [
                ".gitignore",
                "salt line/drafts/First Draft.fountain",
                "salt line/drafts/First Draft.tir",
                "salt line/project.json",
            ]
        );

        let occupied = trial.root.join("salt line/drafts/Notes.fountain");
        fs::write(&occupied, "Keep these notes.").unwrap();
        let error = rename_draft(
            &trial.root,
            "salt line",
            "First Draft.tir",
            "Notes.tir",
            CASE_PROJECT,
            CASE_FINAL,
            Some(case_checkpoint()),
        )
        .unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::AlreadyExists);
        assert_eq!(files::read_text(&occupied).unwrap(), "Keep these notes.");
        assert_eq!(trial.read("salt line/project.json"), CASE_PROJECT);
        fs::remove_file(occupied).unwrap();

        let renamed = rename_draft(
            &trial.root,
            "salt line",
            "First Draft.tir",
            "first draft.tir",
            CASE_PROJECT,
            CASE_FINAL,
            Some(case_checkpoint()),
        )
        .unwrap();
        assert_eq!(renamed.file, "first draft.tir");
        assert!(renamed.warning.is_none());
        assert_eq!(
            trial.names("salt line/drafts"),
            ["first draft.fountain", "first draft.tir"]
        );
        let listing = list(&trial.root).unwrap();
        git.commit(&trial.root).unwrap().unwrap();
        assert_eq!(
            crate::git::tests::committed(&git, &trial.root),
            [
                ".gitignore",
                "salt line/drafts/first draft.fountain",
                "salt line/drafts/first draft.tir",
                "salt line/project.json",
            ]
        );
        assert_eq!(
            reopen_listed_draft(&trial.root, &listing.projects[0]),
            FIRST
        );
        assert_eq!(
            trial.read("salt line/drafts/first draft.fountain"),
            FIRST_COPY
        );
    }

    #[test]
    fn a_case_only_project_rename_interrupted_between_hops_stays_openable_and_finishes() {
        // As on a volume that folds case: "salt line" is the project's own
        // folder, so the move is refused and goes by a staged folder, and
        // here Tir stops before the second hop.
        let trial = Trial::new();
        write_project(&trial.root, "Salt Line", SALT, CASE_OLD).unwrap();
        let (old, new) = (trial.root.join("Salt Line"), trial.root.join("salt line"));
        let moved = rename_project_with(
            &trial.root,
            "Salt Line",
            "salt line",
            CASE_OLD,
            CASE_PROJECT,
            |from, to| match (from == old, to == new) {
                (true, true) => Err(io::ErrorKind::AlreadyExists.into()),
                (false, true) => Err(io::Error::other("injected second hop failure")),
                _ => move_project_dir(from, to),
            },
            |from, to| Ok(from == old && to == new),
            files::sync_dir,
        )
        .unwrap();
        assert!(!moved.renamed);
        assert!(moved.folder.starts_with("Tir rename "), "{}", moved.folder);
        assert!(moved.warning.unwrap().contains("second hop failure"));
        // The staged folder is the listed project, as it was.
        let listing = list(&trial.root).unwrap();
        assert_eq!(listing.names, [moved.folder.as_str()]);
        assert_eq!(listing.projects[0].text.as_deref(), Some(CASE_OLD));
        assert_eq!(
            reopen_listed_draft(&trial.root, &listing.projects[0]),
            FIRST
        );
        // Rename from its row finishes.
        let finished = rename_project(
            &trial.root,
            &moved.folder,
            "salt line",
            CASE_OLD,
            CASE_PROJECT,
        )
        .unwrap();
        assert!(finished.renamed);
        assert_eq!(trial.names(""), ["salt line"]);
        assert_eq!(trial.read("salt line/project.json"), CASE_PROJECT);
        assert_eq!(trial.read("salt line/drafts/First Draft.tir"), FIRST);
    }

    #[test]
    #[ignore = "requires TMPDIR on an isolated case-insensitive volume"]
    fn case_only_rename_interruptions_reopen_at_the_published_location() {
        let trial = Trial::new();
        assert!(
            trial.root.join("salt line").is_dir(),
            "TMPDIR must fold case"
        );
        write_project(&trial.root, "Salt Line", SALT, CASE_OLD).unwrap();
        let moved = rename_project_with(
            &trial.root,
            "Salt Line",
            "salt line",
            CASE_OLD,
            CASE_PROJECT,
            |from, to| {
                if from != trial.root.join("Salt Line") && to == trial.root.join("salt line") {
                    return Err(io::Error::other("injected second hop failure"));
                }
                move_project_dir(from, to)
            },
            spelling_alias,
            files::sync_dir,
        )
        .unwrap();
        assert!(!moved.renamed);
        assert!(moved.warning.unwrap().contains("second hop failure"));
        let listing = list(&trial.root).unwrap();
        assert_eq!(listing.names, [moved.folder.as_str()]);
        assert_eq!(
            reopen_listed_draft(&trial.root, &listing.projects[0]),
            FIRST
        );
        rename_project(
            &trial.root,
            &moved.folder,
            "salt line",
            CASE_OLD,
            CASE_PROJECT,
        )
        .unwrap();

        let dir = trial.root.join("salt line");
        let old = dir.join("drafts/First Draft.tir");
        let new = dir.join("drafts/first draft.tir");
        let moved = rename_draft_with(
            &trial.root,
            "salt line",
            "First Draft.tir",
            "first draft.tir",
            CASE_PROJECT,
            CASE_FINAL,
            Some(case_checkpoint()),
            |path| {
                let listing = list(&trial.root)?;
                let project = &listing.projects[0];
                assert_eq!(reopen_listed_draft(&trial.root, project), FIRST);
                if path == dir {
                    assert!(old.exists(), "old file stays until its manifest is durable");
                }
                if path == dir.join(DRAFTS)
                    && project.text.as_deref() == Some(CASE_STAGE)
                    && new.exists()
                {
                    return Err(io::Error::other("injected final draft sync failure"));
                }
                files::sync_dir(path)
            },
        )
        .unwrap();
        assert_eq!(moved.file, "Tir rename.tir");
        assert!(moved.warning.unwrap().contains("final draft sync failure"));
        assert_eq!(
            trial.names("salt line/drafts"),
            ["Tir rename.fountain", "Tir rename.tir"]
        );
        let listing = list(&trial.root).unwrap();
        assert_eq!(
            reopen_listed_draft(&trial.root, &listing.projects[0]),
            FIRST
        );
        write_draft(
            &trial.root,
            "salt line",
            &moved.file,
            REWRITE,
            REWRITE_COPY,
            Some(fingerprint(FIRST.as_bytes())),
        )
        .unwrap();
        rename_draft(
            &trial.root,
            "salt line",
            &moved.file,
            "first draft.tir",
            CASE_STAGE,
            CASE_FINAL,
            None,
        )
        .unwrap();
        let listing = list(&trial.root).unwrap();
        assert_eq!(
            reopen_listed_draft(&trial.root, &listing.projects[0]),
            REWRITE
        );
        assert_eq!(
            trial.read("salt line/drafts/first draft.fountain"),
            REWRITE_COPY
        );
    }

    #[test]
    fn renames_a_project_and_its_folder() {
        let trial = Trial::new();
        rename_project(&trial.root, "Salt Line", "Tide Line", SALT, TIDE).unwrap();
        assert_eq!(trial.names(""), ["Tide Line"]);
        assert_eq!(trial.read("Tide Line/project.json"), TIDE);
        assert_eq!(trial.read("Tide Line/drafts/First Draft.tir"), FIRST);
        // A name that keeps the folder changes only the project file.
        rename_project(&trial.root, "Tide Line", "Tide Line", TIDE, LOW).unwrap();
        assert_eq!(trial.names(""), ["Tide Line"]);
        assert_eq!(trial.read("Tide Line/project.json"), LOW);
        trial.assert_outside_untouched();
    }

    #[test]
    fn a_failed_project_move_keeps_the_original_manifest_for_retry() {
        let trial = Trial::new();
        let error = rename_project_with(
            &trial.root,
            "Salt Line",
            "Tide Line",
            SALT,
            TIDE,
            |_, _| Err(io::Error::other("injected move failure")),
            spelling_alias,
            files::sync_dir,
        )
        .unwrap_err();
        assert_eq!(error.to_string(), "injected move failure");
        assert_eq!(trial.names(""), ["Salt Line"]);
        trial.assert_salt_line_untouched();
        let result = rename_project(&trial.root, "Salt Line", "Tide Line", SALT, TIDE).unwrap();
        assert!(result.renamed);
        assert_eq!(trial.names(""), ["Tide Line"]);
        assert_eq!(trial.read("Tide Line/project.json"), TIDE);
    }

    #[test]
    fn a_failed_library_sync_after_a_move_leaves_the_rename_retryable_at_its_new_path() {
        let trial = Trial::new();
        let result = rename_project_with(
            &trial.root,
            "Salt Line",
            "Tide Line",
            SALT,
            TIDE,
            move_project_dir,
            spelling_alias,
            |_| Err(io::Error::other("injected library sync failure")),
        )
        .unwrap();
        assert!(!result.renamed);
        assert!(
            result
                .warning
                .unwrap()
                .contains("injected library sync failure")
        );
        let listing = list(&trial.root).unwrap();
        assert_eq!(listing.names, ["Tide Line"]);
        assert_eq!(listing.projects[0].text.as_deref(), Some(SALT));
        assert_eq!(
            read_draft(&trial.root, "Tide Line", "First Draft.tir").unwrap(),
            FIRST
        );

        let retry = rename_project(&trial.root, "Tide Line", "Tide Line", SALT, TIDE).unwrap();
        assert!(retry.renamed);
        assert_eq!(trial.names(""), ["Tide Line"]);
        assert_eq!(trial.read("Tide Line/project.json"), TIDE);
    }

    #[test]
    fn a_failed_project_sync_after_renaming_keeps_the_new_manifest_for_follow_up() {
        let trial = Trial::new();
        let result = rename_project_with(
            &trial.root,
            "Salt Line",
            "Tide Line",
            SALT,
            TIDE,
            move_project_dir,
            spelling_alias,
            |dir| {
                if dir == trial.root {
                    files::sync_dir(dir)
                } else {
                    Err(io::Error::other("injected project directory sync failure"))
                }
            },
        )
        .unwrap();
        assert!(result.renamed);
        assert!(
            result
                .warning
                .unwrap()
                .contains("injected project directory sync failure")
        );
        let listing = list(&trial.root).unwrap();
        assert_eq!(listing.names, ["Tide Line"]);
        assert_eq!(listing.projects[0].text.as_deref(), Some(TIDE));
        rename_project(&trial.root, "Tide Line", "Low Tide", TIDE, LOW).unwrap();
        assert_eq!(trial.names(""), ["Low Tide"]);
        assert_eq!(trial.read("Low Tide/drafts/First Draft.tir"), FIRST);
    }

    #[test]
    fn never_renames_a_project_over_another() {
        let trial = Trial::new();
        create_project(
            &trial.root,
            "Tide Line",
            TIDE,
            "First Draft.tir",
            REWRITE,
            REWRITE_COPY,
        )
        .unwrap();
        let error = rename_project(&trial.root, "Salt Line", "Tide Line", SALT, LOW).unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::AlreadyExists);
        assert_eq!(trial.names(""), ["Salt Line", "Tide Line"]);
        assert_eq!(trial.read("Tide Line/project.json"), TIDE);
        assert_eq!(trial.read("Tide Line/drafts/First Draft.tir"), REWRITE);
        trial.assert_salt_line_untouched();
        fs::create_dir(trial.root.join("Empty")).unwrap();
        let error = rename_project(&trial.root, "Salt Line", "Empty", SALT, LOW).unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::AlreadyExists);
        assert!(trial.names("Empty").is_empty());
        trial.assert_salt_line_untouched();
    }

    #[test]
    fn deletes_only_the_project_named() {
        let trial = Trial::new();
        create_project(
            &trial.root,
            "Tide Line",
            TIDE,
            "First Draft.tir",
            REWRITE,
            REWRITE_COPY,
        )
        .unwrap();
        // A project with no format marker may be damaged, not foreign.
        fs::write(
            trial.root.join("Tide Line/project.json"),
            r#"{"name":"Tide Line"}"#,
        )
        .unwrap();
        delete(&trial.root, "Tide Line").unwrap();
        // Nothing left behind, hidden or not.
        assert_eq!(trial.names(""), ["Salt Line"]);
        trial.assert_salt_line_untouched();
        assert_eq!(
            delete(&trial.root, "Tide Line").unwrap_err().kind(),
            io::ErrorKind::NotFound
        );
        // A damaged project is still Tir's to delete.
        fs::write(trial.root.join("Salt Line/project.json"), "{\"form").unwrap();
        delete(&trial.root, "Salt Line").unwrap();
        assert!(trial.names("").is_empty());
        trial.assert_outside_untouched();
    }

    #[test]
    fn a_project_that_left_the_library_is_deleted_even_if_its_files_stay() {
        use std::os::unix::fs::PermissionsExt;
        let trial = Trial::new();
        // The files of a folder that cannot be written cannot be removed.
        let drafts = trial.root.join("Salt Line/drafts");
        fs::set_permissions(&drafts, fs::Permissions::from_mode(0o555)).unwrap();
        let deleted = delete(&trial.root, "Salt Line");
        // So the temporary folder can go.
        for entry in fs::read_dir(&trial.root).unwrap() {
            let drafts = entry.unwrap().path().join(DRAFTS);
            let _ = fs::set_permissions(&drafts, fs::Permissions::from_mode(0o755));
        }
        deleted.unwrap();
        assert_eq!(list(&trial.root).unwrap(), Listing::default());
        // What could not be removed is hidden, for no listing to show.
        let left = trial.names("");
        assert!(
            left.iter()
                .all(|name| name.starts_with(".deleting.") && name.ends_with(".tmp")),
            "{left:?}"
        );
        trial.assert_outside_untouched();
    }

    #[test]
    fn deleting_a_project_tir_cannot_read_says_so_and_deletes_nothing() {
        use std::os::unix::fs::PermissionsExt;
        let trial = Trial::new();
        let drafts = trial.root.join("Salt Line/drafts");
        fs::set_permissions(&drafts, fs::Permissions::from_mode(0o000)).unwrap();
        // Listed, but with no version Delete could match.
        let listed = list(&trial.root).unwrap().projects.remove(0).version;
        let deleted = delete_project(&trial.root, "Salt Line", &listed);
        fs::set_permissions(&drafts, fs::Permissions::from_mode(0o755)).unwrap();
        let error = deleted.unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::PermissionDenied);
        assert!(
            error
                .to_string()
                .starts_with("Tir could not read “Salt Line”, so it deleted nothing:"),
            "{error}"
        );
        trial.assert_salt_line_untouched();
    }

    #[test]
    fn never_deletes_a_folder_that_is_not_a_project() {
        let trial = Trial::new();
        fs::create_dir_all(trial.root.join("References/drafts")).unwrap();
        fs::write(trial.root.join("References/drafts/notes.tir"), "notes").unwrap();
        fs::create_dir_all(trial.root.join("Linked file")).unwrap();
        symlink(
            trial.outside.join(PROJECT),
            trial.root.join("Linked file/project.json"),
        )
        .unwrap();
        for folder in ["References", "Linked file"] {
            let error = delete(&trial.root, folder).unwrap_err();
            assert_eq!(error.kind(), io::ErrorKind::InvalidInput, "{folder}");
        }
        assert_eq!(trial.names(""), ["Linked file", "References", "Salt Line"]);
        assert_eq!(trial.read("References/drafts/notes.tir"), "notes");
        trial.assert_salt_line_untouched();
        assert_eq!(entry_names(&trial.outside).unwrap(), [PROJECT]);
    }

    #[test]
    fn never_deletes_a_project_file_with_an_explicit_foreign_format() {
        let trial = Trial::new();
        let foreign = trial.root.join("Other app");
        fs::create_dir_all(foreign.join(DRAFTS)).unwrap();
        let manifest = r#"{"format":"other-app-project","name":"Harbour","version":1}"#;
        fs::write(foreign.join(PROJECT), manifest).unwrap();
        // Shaped like a Tir project, but the declaration says otherwise.
        fs::write(foreign.join("drafts/Harbour.tir"), "Keep this.").unwrap();

        let error = delete(&trial.root, "Other app").unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::InvalidInput);
        assert_eq!(trial.names(""), ["Other app", "Salt Line"]);
        assert_eq!(trial.read("Other app/project.json"), manifest);
        assert_eq!(trial.read("Other app/drafts/Harbour.tir"), "Keep this.");
        trial.assert_salt_line_untouched();
        trial.assert_outside_untouched();
    }

    /// Project files that declare no format Tir can read.
    const NO_FORMAT: [&[u8]; 5] = [
        br#"{"name":"Harbour"}"#,
        br#"{"format":"","name":"Harbour"}"#,
        br#"{"format":7}"#,
        b"{\"form",
        b"\xff\xfe{}",
    ];

    /// Every path under `dir`, with each file's bytes and each link's target.
    fn snapshot(dir: &Path) -> Vec<(PathBuf, Vec<u8>)> {
        use std::os::unix::ffi::OsStringExt;
        let mut found = Vec::new();
        let mut pending = vec![dir.to_path_buf()];
        while let Some(next) = pending.pop() {
            for entry in fs::read_dir(&next).unwrap() {
                let path = entry.unwrap().path();
                let kind = fs::symlink_metadata(&path).unwrap().file_type();
                let held = if kind.is_symlink() {
                    fs::read_link(&path).unwrap().into_os_string().into_vec()
                } else if kind.is_dir() {
                    pending.push(path.clone());
                    Vec::new()
                } else {
                    fs::read(&path).unwrap()
                };
                found.push((path, held));
            }
        }
        found.sort();
        found
    }

    #[test]
    fn never_deletes_an_unrelated_folder_whose_project_file_declares_no_format() {
        use std::os::unix::ffi::OsStrExt;
        let trial = Trial::new();
        let dir = trial.root.join("Unrelated");
        // Each beside a project file and a draft, something Tir never makes
        // in a project, named as the refusal names it; given the folder and
        // `outside`, each puts it there.
        type Add = fn(&Path, &Path);
        let others: [(&str, Add); 10] = [
            ("notes.txt", |dir, _| {
                fs::write(dir.join("notes.txt"), "Keep these notes.").unwrap()
            }),
            ("src", |dir, _| fs::create_dir(dir.join("src")).unwrap()),
            (".git", |dir, _| fs::create_dir(dir.join(".git")).unwrap()),
            ("notes.txt.42-0.tmp", |dir, _| {
                fs::write(dir.join("notes.txt.42-0.tmp"), "Half the notes.").unwrap()
            }),
            ("drafts/notes.txt", |dir, _| {
                fs::write(dir.join("drafts/notes.txt"), "Keep these notes.").unwrap()
            }),
            ("drafts/old", |dir, _| {
                fs::create_dir(dir.join("drafts/old")).unwrap()
            }),
            ("drafts/.Hidden.tir", |dir, _| {
                fs::write(dir.join("drafts/.Hidden.tir"), "Keep this.").unwrap()
            }),
            ("drafts/caf\u{FFFD}.tir", |dir, _| {
                let name = std::ffi::OsStr::from_bytes(b"caf\xe9.tir");
                fs::write(dir.join(DRAFTS).join(name), "Keep this.").unwrap()
            }),
            ("drafts/Linked.tir", |dir, outside| {
                symlink(outside.join(PROJECT), dir.join("drafts/Linked.tir")).unwrap()
            }),
            ("drafts", |dir, outside| {
                fs::remove_dir_all(dir.join(DRAFTS)).unwrap();
                symlink(outside, dir.join(DRAFTS)).unwrap()
            }),
        ];
        for manifest in NO_FORMAT {
            for (shown, add) in others {
                fs::create_dir_all(dir.join(DRAFTS)).unwrap();
                fs::write(dir.join(PROJECT), manifest).unwrap();
                fs::write(dir.join("drafts/Harbour.tir"), "Keep this.").unwrap();
                add(&dir, &trial.outside);
                let before = snapshot(&dir);

                let error = delete(&trial.root, "Unrelated").unwrap_err();
                assert_eq!(error.kind(), io::ErrorKind::InvalidInput, "{shown}");
                assert!(error.to_string().contains(&format!("“{shown}”")), "{error}");
                assert_eq!(snapshot(&dir), before, "{shown}");
                assert_eq!(trial.names(""), ["Salt Line", "Unrelated"]);
                fs::remove_dir_all(&dir).unwrap();
            }
            // Nor one without a draft: other programs keep a "project.json"
            // too, and a copy or a write's temporary file is no draft.
            for drafts in [false, true] {
                fs::create_dir(&dir).unwrap();
                fs::write(dir.join(PROJECT), manifest).unwrap();
                if drafts {
                    fs::create_dir(dir.join(DRAFTS)).unwrap();
                    fs::write(dir.join("drafts/Harbour.fountain"), "Keep this.").unwrap();
                    fs::write(dir.join("drafts/Harbour.tir.42-0.tmp"), "Keep this.").unwrap();
                }
                let before = snapshot(&dir);

                let error = delete(&trial.root, "Unrelated").unwrap_err();
                assert_eq!(error.kind(), io::ErrorKind::InvalidInput);
                assert_eq!(snapshot(&dir), before);
                fs::remove_dir_all(&dir).unwrap();
            }
        }
        trial.assert_salt_line_untouched();
        trial.assert_outside_untouched();
    }

    #[test]
    fn deletes_a_damaged_project_that_holds_only_what_tir_makes() {
        let trial = Trial::new();
        let dir = trial.root.join("Tide Line");
        for manifest in NO_FORMAT {
            create_project(
                &trial.root,
                "Tide Line",
                TIDE,
                "First Draft.tir",
                REWRITE,
                REWRITE_COPY,
            )
            .unwrap();
            // What interrupted writes and renames leave.
            fs::write(dir.join("project.json.42-0.tmp"), TIDE).unwrap();
            fs::write(dir.join("drafts/First Draft.tir.42-1.tmp"), "").unwrap();
            fs::write(dir.join("drafts/Polish.fountain.42-0.tmp"), "").unwrap();
            fs::write(dir.join("drafts/Tir rename.tir"), REWRITE).unwrap();
            fs::write(dir.join(PROJECT), manifest).unwrap();
            delete(&trial.root, "Tide Line").unwrap();
            assert_eq!(trial.names(""), ["Salt Line"]);
        }

        // A file of the writer's stops it until they move the file out.
        fs::write(trial.root.join("Salt Line/project.json"), "{\"form").unwrap();
        fs::write(trial.root.join("Salt Line/notes.txt"), "Keep these notes.").unwrap();
        let error = delete(&trial.root, "Salt Line").unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::InvalidInput);
        assert_eq!(trial.read("Salt Line/notes.txt"), "Keep these notes.");
        fs::remove_file(trial.root.join("Salt Line/notes.txt")).unwrap();
        delete(&trial.root, "Salt Line").unwrap();
        assert!(trial.names("").is_empty());
        trial.assert_outside_untouched();
    }

    #[test]
    fn never_deletes_a_project_folder_that_holds_the_writers_own_files() {
        let trial = Trial::new();
        let dir = trial.root.join("Salt Line");
        fs::write(dir.join("Submission.pdf"), "Keep this.").unwrap();
        let before = snapshot(&dir);
        let error = delete(&trial.root, "Salt Line").unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::InvalidInput);
        assert_eq!(
            error.to_string(),
            "“Salt Line” also holds “Submission.pdf”, which Tir does not make, so Tir \
             deleted nothing. Move that out of the project's folder, then delete the \
             project again."
        );
        assert_eq!(snapshot(&dir), before);

        // Every entry to move is named, up to three, then counted.
        for name in ["Research", "Notes.txt", "Cover.txt"] {
            fs::write(dir.join(name), "Keep this.").unwrap();
        }
        let error = delete(&trial.root, "Salt Line").unwrap_err();
        assert!(
            error
                .to_string()
                .contains("holds “Cover.txt”, “Notes.txt”, “Research” and 1 other entry, which"),
            "{error}"
        );
        fs::remove_file(dir.join("Submission.pdf")).unwrap();
        let error = delete(&trial.root, "Salt Line").unwrap_err();
        assert!(
            error
                .to_string()
                .contains("holds “Cover.txt”, “Notes.txt” and “Research”, which"),
            "{error}"
        );
        for name in ["Research", "Notes.txt", "Cover.txt"] {
            fs::remove_file(dir.join(name)).unwrap();
        }
        trial.assert_salt_line_untouched();

        // Once they are out, the project goes.
        delete(&trial.root, "Salt Line").unwrap();
        assert!(trial.names("").is_empty());
        trial.assert_outside_untouched();
    }

    #[test]
    fn adds_renames_and_deletes_drafts_with_their_copies() {
        let trial = Trial::new();
        create_draft(
            &trial.root,
            "Salt Line",
            "Rewrite.tir",
            REWRITE,
            REWRITE_COPY,
            SALT,
            TIDE,
        )
        .unwrap();
        assert_eq!(trial.read("Salt Line/drafts/Rewrite.tir"), REWRITE);
        assert_eq!(
            trial.read("Salt Line/drafts/Rewrite.fountain"),
            REWRITE_COPY
        );
        assert_eq!(trial.read("Salt Line/project.json"), TIDE);
        OpenOptions::new()
            .write(true)
            .open(trial.root.join("Salt Line/drafts/Rewrite.tir"))
            .unwrap()
            .set_modified(UNIX_EPOCH + std::time::Duration::from_secs(1_700_000_000))
            .unwrap();

        rename_draft(
            &trial.root,
            "Salt Line",
            "Rewrite.tir",
            "Polish.tir",
            TIDE,
            LOW,
            None,
        )
        .unwrap();
        assert_eq!(
            trial.names("Salt Line/drafts"),
            [
                "First Draft.fountain",
                "First Draft.tir",
                "Polish.fountain",
                "Polish.tir"
            ]
        );
        assert_eq!(trial.read("Salt Line/drafts/Polish.tir"), REWRITE);
        assert_eq!(trial.read("Salt Line/drafts/Polish.fountain"), REWRITE_COPY);
        assert_eq!(trial.read("Salt Line/project.json"), LOW);
        assert_eq!(
            list(&trial.root).unwrap().projects[0].edited["Polish.tir"],
            1_700_000_000_000.0
        );
        // A name that keeps the file changes only the project file.
        rename_draft(
            &trial.root,
            "Salt Line",
            "Polish.tir",
            "Polish.tir",
            LOW,
            TIDE,
            None,
        )
        .unwrap();
        assert_eq!(trial.read("Salt Line/project.json"), TIDE);

        delete_draft(&trial.root, "Salt Line", "Polish.tir", None, TIDE, SALT).unwrap();
        trial.assert_salt_line_untouched();
        trial.assert_outside_untouched();
    }

    #[test]
    fn renames_a_draft_if_its_copy_is_missing_but_not_if_it_is_invalid() {
        let trial = Trial::new();
        let target = trial.outside.join(PROJECT);
        let copy = trial.root.join("Salt Line/drafts/First Draft.fountain");
        fs::remove_file(&copy).unwrap();
        symlink(&target, &copy).unwrap();

        let rename = || {
            rename_draft(
                &trial.root,
                "Salt Line",
                "First Draft.tir",
                "Polish.tir",
                SALT,
                TIDE,
                None,
            )
        };
        assert_eq!(rename().unwrap_err().kind(), io::ErrorKind::InvalidInput);
        assert_eq!(fs::read_link(&copy).unwrap(), target);
        assert_eq!(
            trial.names("Salt Line/drafts"),
            ["First Draft.fountain", "First Draft.tir"]
        );
        assert_eq!(trial.read("Salt Line/drafts/First Draft.tir"), FIRST);
        assert_eq!(trial.read("Salt Line/project.json"), SALT);

        fs::remove_file(copy).unwrap();
        rename().unwrap();
        assert_eq!(trial.names("Salt Line/drafts"), ["Polish.tir"]);
        assert_eq!(trial.read("Salt Line/drafts/Polish.tir"), FIRST);
        assert_eq!(trial.read("Salt Line/project.json"), TIDE);
        trial.assert_outside_untouched();
    }

    #[test]
    fn a_draft_is_deleted_even_if_its_copy_cannot_be_removed() {
        let trial = Trial::new();
        create_draft(
            &trial.root,
            "Salt Line",
            "Rewrite.tir",
            REWRITE,
            REWRITE_COPY,
            SALT,
            TIDE,
        )
        .unwrap();
        let copy = trial.root.join("Salt Line/drafts/Rewrite.fountain");
        fs::remove_file(&copy).unwrap();
        fs::create_dir(&copy).unwrap();

        delete_draft(&trial.root, "Salt Line", "Rewrite.tir", None, TIDE, SALT).unwrap();
        assert_eq!(trial.read("Salt Line/project.json"), SALT);
        assert!(!trial.root.join("Salt Line/drafts/Rewrite.tir").exists());
        assert!(copy.is_dir());
    }

    #[test]
    fn reads_and_saves_a_draft_with_its_copy() {
        let trial = Trial::new();
        assert_eq!(
            read_draft(&trial.root, "Salt Line", "First Draft.tir").unwrap(),
            FIRST
        );
        write_draft(
            &trial.root,
            "Salt Line",
            "First Draft.tir",
            REWRITE,
            REWRITE_COPY,
            None,
        )
        .unwrap();
        assert_eq!(trial.read("Salt Line/drafts/First Draft.tir"), REWRITE);
        assert_eq!(
            trial.read("Salt Line/drafts/First Draft.fountain"),
            REWRITE_COPY
        );
        // A missing copy is written afresh.
        fs::remove_file(trial.root.join("Salt Line/drafts/First Draft.fountain")).unwrap();
        write_draft(
            &trial.root,
            "Salt Line",
            "First Draft.tir",
            FIRST,
            FIRST_COPY,
            None,
        )
        .unwrap();
        // Nothing else changed, and no temporary file is left.
        trial.assert_salt_line_untouched();
        trial.assert_outside_untouched();
    }

    /// What the other machine's draft holds once pulled.
    const PULLED: &str = "{\"format\": \"tir-draft\", \"elements\": [\"laptop\"]}\n";

    #[test]
    fn a_save_never_writes_over_a_draft_changed_since_tir_saw_it() {
        let trial = Trial::new();
        let saw = Some(fingerprint(FIRST.as_bytes()));
        // What Tir saw is still there: the save writes.
        write_draft(
            &trial.root,
            "Salt Line",
            "First Draft.tir",
            REWRITE,
            REWRITE_COPY,
            saw,
        )
        .unwrap();
        assert_eq!(trial.read("Salt Line/drafts/First Draft.tir"), REWRITE);
        // A pull brings the other machine's draft, written in place.
        fs::write(trial.root.join("Salt Line/drafts/First Draft.tir"), PULLED).unwrap();
        let saw = Some(fingerprint(REWRITE.as_bytes()));
        let error = write_draft(
            &trial.root,
            "Salt Line",
            "First Draft.tir",
            FIRST,
            FIRST_COPY,
            saw,
        )
        .unwrap_err();
        assert_eq!(
            error.to_string(),
            "“First Draft” has changed on disk since Tir opened it, perhaps by a git pull, so \
             Tir saved nothing over it."
        );
        assert!(changed(&error));
        // Neither the draft nor its copy was written.
        assert_eq!(trial.read("Salt Line/drafts/First Draft.tir"), PULLED);
        assert_eq!(
            trial.read("Salt Line/drafts/First Draft.fountain"),
            REWRITE_COPY
        );
    }

    /// Puts `text` at `path` as `git pull` does: a new file in place of the old.
    fn pull(path: &Path, text: &str) {
        fs::remove_file(path).unwrap();
        fs::write(path, text).unwrap();
    }

    /// Pulls `text` over `file` the first time Tir is about to commit a
    /// change to `at` (`files::race`).
    fn pull_at(at: PathBuf, file: PathBuf, text: &'static str) -> impl FnMut(&Path) {
        let mut pulled = false;
        move |path| {
            if path == at && !pulled {
                pulled = true;
                pull(&file, text);
            }
        }
    }

    #[test]
    fn a_save_never_writes_over_a_draft_pulled_while_it_saves() {
        let trial = Trial::new();
        let draft = trial.root.join("Salt Line/drafts/First Draft.tir");
        let saw = Some(fingerprint(FIRST.as_bytes()));
        let error = files::tests::racing(pull_at(draft.clone(), draft, PULLED), || {
            write_draft(
                &trial.root,
                "Salt Line",
                "First Draft.tir",
                REWRITE,
                REWRITE_COPY,
                saw,
            )
        })
        .unwrap_err();
        assert!(changed(&error), "{error}");
        assert_eq!(trial.read("Salt Line/drafts/First Draft.tir"), PULLED);
        assert_eq!(
            trial.read("Salt Line/drafts/First Draft.fountain"),
            FIRST_COPY
        );
        assert_eq!(
            trial.names("Salt Line/drafts"),
            ["First Draft.fountain", "First Draft.tir"]
        );
    }

    #[test]
    fn a_save_refuses_as_changed_a_draft_a_pull_took_away() {
        // The other machine renamed the draft, then its project: a pull
        // takes away the file, then the folder, Tir has open.
        let trial = Trial::new();
        let library = Library::new(Some(trial.root.clone()), None);
        library.saw("Salt Line", "First Draft.tir", FIRST);
        let drafts = trial.root.join("Salt Line/drafts");
        let (from, to) = (
            drafts.join("First Draft.tir"),
            drafts.join("Second Draft.tir"),
        );
        let save = || {
            library.save(
                &trial.root,
                "Salt Line",
                "First Draft.tir",
                REWRITE,
                REWRITE_COPY,
            )
        };
        // Taken away in the moment Tir saves it, then before Tir tries again.
        let pulled = move |path: &Path| {
            if path == from {
                fs::rename(&from, &to).unwrap();
            }
        };
        let error = files::tests::racing(pulled, save).unwrap_err();
        assert!(changed(&error), "{error}");
        let error = save().unwrap_err();
        assert!(changed(&error), "{error}");
        assert_eq!(
            error.to_string(),
            "“First Draft” is no longer where Tir opened it, perhaps after a git pull, so \
             Tir saved nothing."
        );
        // Repairing the copy as the draft opens refuses the same way, the
        // draft gone and then its project.
        let repair =
            || library.reconcile_copy(&trial.root, "Salt Line", "First Draft.tir", REWRITE_COPY);
        let error = repair().unwrap_err();
        assert!(changed(&error), "{error}");
        fs::rename(trial.root.join("Salt Line"), trial.root.join("Tide Line")).unwrap();
        assert!(changed(&save().unwrap_err()));
        let error = repair().unwrap_err();
        assert!(changed(&error), "{error}");
        // Nothing was made in place of either.
        assert_eq!(trial.names(""), ["Tide Line"]);
        assert_eq!(
            trial.names("Tide Line/drafts"),
            ["First Draft.fountain", "Second Draft.tir"]
        );
        assert_eq!(trial.read("Tide Line/drafts/Second Draft.tir"), FIRST);
    }

    #[test]
    fn deleting_a_draft_keeps_one_changed_since_tir_saw_it() {
        let trial = Trial::new();
        create_draft(
            &trial.root,
            "Salt Line",
            "Rewrite.tir",
            REWRITE,
            REWRITE_COPY,
            SALT,
            TIDE,
        )
        .unwrap();
        let draft = trial.root.join("Salt Line/drafts/Rewrite.tir");
        let seen = Some(fingerprint(REWRITE.as_bytes()));
        let kept = |trial: &Trial, text: &str| {
            // The project names the draft, and both files stay.
            assert_eq!(trial.read("Salt Line/project.json"), TIDE);
            assert_eq!(trial.read("Salt Line/drafts/Rewrite.tir"), text);
            assert_eq!(
                trial.read("Salt Line/drafts/Rewrite.fountain"),
                REWRITE_COPY
            );
            assert_eq!(
                trial.names("Salt Line/drafts"),
                [
                    "First Draft.fountain",
                    "First Draft.tir",
                    "Rewrite.fountain",
                    "Rewrite.tir"
                ]
            );
        };
        // Pulled as it goes, after Tir checked it: put back, named again.
        let error = files::tests::racing(pull_at(draft.clone(), draft.clone(), PULLED), || {
            delete_draft(&trial.root, "Salt Line", "Rewrite.tir", seen, TIDE, SALT)
        })
        .unwrap_err();
        assert!(changed(&error), "{error}");
        assert_eq!(
            error.to_string(),
            "“Rewrite” has changed on disk since Tir opened it, perhaps by a git pull, so Tir \
             deleted nothing."
        );
        kept(&trial, PULLED);
        // Pulled before: refused before anything changes.
        let error =
            delete_draft(&trial.root, "Salt Line", "Rewrite.tir", seen, TIDE, SALT).unwrap_err();
        assert!(changed(&error), "{error}");
        kept(&trial, PULLED);
        // As Tir saw it: deleted.
        pull(&draft, REWRITE);
        delete_draft(&trial.root, "Salt Line", "Rewrite.tir", seen, TIDE, SALT).unwrap();
        trial.assert_salt_line_untouched();
    }

    #[test]
    fn deleting_a_project_keeps_it_if_it_changed_since_it_was_listed() {
        use std::io::Write;
        let trial = Trial::new();
        let draft = trial.root.join("Salt Line/drafts/First Draft.tir");
        let kept = |error: io::Error, text: &str| {
            assert!(
                error.to_string().starts_with(
                    "“Salt Line” changed after the list was shown, so Tir deleted nothing."
                ),
                "{error}"
            );
            // Whole and in place, with nothing left hidden.
            assert_eq!(trial.names(""), ["Salt Line"]);
            assert_eq!(trial.read("Salt Line/project.json"), SALT);
            assert_eq!(trial.read("Salt Line/drafts/First Draft.tir"), text);
        };
        // Pulled as it goes, after Tir checked it: put back.
        let error = files::tests::racing(
            pull_at(trial.root.join("Salt Line"), draft.clone(), PULLED),
            || delete(&trial.root, "Salt Line"),
        )
        .unwrap_err();
        kept(error, PULLED);
        // Pulled after the list was shown: refused before anything moves.
        let listed = list(&trial.root).unwrap().projects.remove(0).version;
        pull(&draft, FIRST);
        kept(
            delete_project(&trial.root, "Salt Line", &listed).unwrap_err(),
            FIRST,
        );
        // So is a file added beside the drafts, or one written in place.
        let listed = list(&trial.root).unwrap().projects.remove(0).version;
        fs::write(trial.root.join("Salt Line/drafts/Notes.fountain"), "").unwrap();
        assert!(delete_project(&trial.root, "Salt Line", &listed).is_err());
        let listed = list(&trial.root).unwrap().projects.remove(0).version;
        OpenOptions::new()
            .append(true)
            .open(&draft)
            .unwrap()
            .write_all(b" ")
            .unwrap();
        assert!(delete_project(&trial.root, "Salt Line", &listed).is_err());
        // As listed: deleted.
        let listed = list(&trial.root).unwrap().projects.remove(0).version;
        delete_project(&trial.root, "Salt Line", &listed).unwrap();
        assert!(trial.names("").is_empty());
    }

    #[test]
    fn renaming_a_draft_keeps_the_old_file_if_it_changes_as_it_goes() {
        let trial = Trial::new();
        let draft = trial.root.join("Salt Line/drafts/First Draft.tir");
        let renamed = files::tests::racing(pull_at(draft.clone(), draft, PULLED), || {
            rename_draft(
                &trial.root,
                "Salt Line",
                "First Draft.tir",
                "Polish.tir",
                SALT,
                TIDE,
                None,
            )
        })
        .unwrap();
        // The rename stands, with what Tir copied; the pulled file stays.
        assert_eq!(renamed.file, "Polish.tir");
        assert_eq!(
            renamed.retained,
            ["First Draft.tir", "First Draft.fountain"]
        );
        assert!(
            renamed
                .warning
                .unwrap()
                .ends_with("“First Draft.tir” changed on disk during the rename, so Tir kept it"),
        );
        assert_eq!(trial.read("Salt Line/project.json"), TIDE);
        assert_eq!(trial.read("Salt Line/drafts/Polish.tir"), FIRST);
        assert_eq!(trial.read("Salt Line/drafts/First Draft.tir"), PULLED);
        assert_eq!(
            trial.names("Salt Line/drafts"),
            [
                "First Draft.fountain",
                "First Draft.tir",
                "Polish.fountain",
                "Polish.tir"
            ]
        );
    }

    #[test]
    fn a_project_file_or_dictionary_changed_as_tir_writes_it_is_kept() {
        let trial = Trial::new();
        let manifest = trial.root.join("Salt Line/project.json");
        let error = files::tests::racing(pull_at(manifest.clone(), manifest, LOW), || {
            write_project(&trial.root, "Salt Line", SALT, TIDE)
        })
        .unwrap_err();
        assert_eq!(
            error.to_string(),
            "“Salt Line” changed since Tir last read it."
        );
        assert_eq!(trial.read("Salt Line/project.json"), LOW);

        add_word(&trial.root, "Okafor").unwrap();
        let words = trial.root.join(DICTIONARY);
        let error =
            files::tests::racing(pull_at(words.clone(), words, "Okafor\nHalcyon\n"), || {
                add_word(&trial.root, "Tomás")
            })
            .unwrap_err();
        assert!(
            error
                .to_string()
                .starts_with("dictionary.txt changed on disk")
        );
        assert_eq!(trial.read(DICTIONARY), "Okafor\nHalcyon\n");
        add_word(&trial.root, "Tomás").unwrap();
        assert_eq!(trial.read(DICTIONARY), "Okafor\nHalcyon\nTomás\n");
        assert_eq!(trial.names(""), ["Salt Line", DICTIONARY]);
    }

    #[test]
    fn refuses_a_library_folder_put_in_place_of_the_one_tir_holds() {
        let trial = Trial::new();
        let held = Folder::of(&fs::metadata(&trial.root).unwrap());
        still_held(&trial.root, held).unwrap();
        // Moved aside and a clone put in its place.
        let aside = trial.dir.0.join("Screenplays.old");
        fs::rename(&trial.root, &aside).unwrap();
        fs::create_dir(&trial.root).unwrap();
        let error = still_held(&trial.root, held).unwrap_err();
        assert!(changed(&error), "{error}");
        // Gone altogether.
        fs::remove_dir(&trial.root).unwrap();
        assert!(changed(&still_held(&trial.root, held).unwrap_err()));
        // Reached through a link, it is the same folder.
        symlink(&aside, &trial.root).unwrap();
        still_held(&trial.root, held).unwrap();
    }

    #[test]
    fn remembers_what_each_draft_held_as_drafts_and_projects_move() {
        let library = Library::new(None, None);
        library.saw("Salt Line", "First Draft.tir", FIRST);
        library.saw("Salt Line", "Rewrite.tir", REWRITE);
        library.saw("Low Tide", "First Draft.tir", REWRITE);
        let first = Some(fingerprint(FIRST.as_bytes()));
        let rewrite = Some(fingerprint(REWRITE.as_bytes()));
        assert_eq!(library.holds("Salt Line", "First Draft.tir"), first);
        assert_eq!(library.holds("Salt Line", "Gone.tir"), None);
        library.moved("Salt Line", "Rewrite.tir", "Second.tir");
        assert_eq!(library.holds("Salt Line", "Rewrite.tir"), None);
        assert_eq!(library.holds("Salt Line", "Second.tir"), rewrite);
        library.moved_project("Salt Line", Some("Salt"));
        assert_eq!(library.holds("Salt Line", "First Draft.tir"), None);
        assert_eq!(library.holds("Salt", "First Draft.tir"), first);
        assert_eq!(library.holds("Salt", "Second.tir"), rewrite);
        assert_eq!(library.holds("Low Tide", "First Draft.tir"), rewrite);
        library.forget("Salt", "Second.tir");
        assert_eq!(library.holds("Salt", "Second.tir"), None);
        library.moved_project("Salt", None);
        assert_eq!(library.holds("Salt", "First Draft.tir"), None);
        assert_eq!(library.holds("Low Tide", "First Draft.tir"), rewrite);
    }

    #[test]
    fn a_save_never_makes_a_draft() {
        let trial = Trial::new();
        let error = write_draft(
            &trial.root,
            "Salt Line",
            "Gone.tir",
            REWRITE,
            REWRITE_COPY,
            None,
        )
        .unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::NotFound);
        assert_eq!(error.to_string(), "The draft file “Gone.tir” is missing.");
        let error = read_draft(&trial.root, "Salt Line", "Gone.tir").unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::NotFound);
        assert_eq!(
            write_draft(
                &trial.root,
                "Tide Line",
                "First Draft.tir",
                REWRITE,
                "",
                None
            )
            .unwrap_err()
            .kind(),
            io::ErrorKind::NotFound
        );
        assert_eq!(trial.names(""), ["Salt Line"]);
        trial.assert_salt_line_untouched();
    }

    #[test]
    fn a_save_never_writes_over_a_link_or_a_folder_where_the_copy_goes() {
        let trial = Trial::new();
        let copy = trial.root.join("Salt Line/drafts/First Draft.fountain");
        fs::remove_file(&copy).unwrap();
        symlink(trial.outside.join(PROJECT), &copy).unwrap();
        let error = write_draft(
            &trial.root,
            "Salt Line",
            "First Draft.tir",
            REWRITE,
            "",
            None,
        )
        .unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::InvalidInput);
        assert!(copy.is_symlink());
        fs::remove_file(&copy).unwrap();
        fs::create_dir(&copy).unwrap();
        let error = write_draft(
            &trial.root,
            "Salt Line",
            "First Draft.tir",
            REWRITE,
            "",
            None,
        )
        .unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::InvalidInput);
        assert!(copy.is_dir());
        // Refused before anything was written.
        assert_eq!(trial.read("Salt Line/drafts/First Draft.tir"), FIRST);
        trial.assert_outside_untouched();
    }

    #[test]
    fn a_copy_that_cannot_be_written_is_reported_after_the_draft() {
        let trial = Trial::new();
        // The longest draft name whose temporary file fits in 255 bytes:
        // its copy's name is five bytes longer, so its copy's temporary
        // file cannot be made.
        let suffix = format!(".{}-0.tmp", std::process::id()).len();
        let long = format!("{}.tir", "x".repeat(255 - DRAFT.len() - suffix));

        // A new draft or project is made with its copy or not at all.
        assert!(create_draft(&trial.root, "Salt Line", &long, REWRITE, "", SALT, TIDE).is_err());
        trial.assert_salt_line_untouched();
        assert!(create_project(&trial.root, "Tide Line", TIDE, &long, FIRST, "").is_err());
        assert_eq!(trial.names(""), ["Salt Line"]);

        // A save writes the draft first: when its copy fails, the draft
        // holds the new text, the copy is not newer, and the save fails.
        fs::write(trial.root.join("Salt Line/drafts").join(&long), FIRST).unwrap();
        assert!(write_draft(&trial.root, "Salt Line", &long, REWRITE, REWRITE_COPY, None).is_err());
        assert_eq!(trial.read(&format!("Salt Line/drafts/{long}")), REWRITE);
        assert_eq!(
            trial.names("Salt Line/drafts"),
            ["First Draft.fountain", "First Draft.tir", long.as_str()]
        );
    }

    #[test]
    fn saves_again_after_a_copy_failed_and_never_over_a_pull() {
        let trial = Trial::new();
        let library = Library::new(Some(trial.root.clone()), None);
        let suffix = format!(".{}-0.tmp", std::process::id()).len();
        let long = format!("{}.tir", "x".repeat(255 - DRAFT.len() - suffix));
        fs::write(trial.root.join("Salt Line/drafts").join(&long), FIRST).unwrap();
        library.saw("Salt Line", &long, FIRST);
        // The draft is written and its copy fails: the next save is no
        // save over another program's change.
        assert!(
            library
                .save(&trial.root, "Salt Line", &long, REWRITE, "")
                .is_err()
        );
        let error = library
            .save(&trial.root, "Salt Line", &long, FIRST, "")
            .unwrap_err();
        assert!(!changed(&error), "{error}");
        assert_eq!(trial.read(&format!("Salt Line/drafts/{long}")), FIRST);
        // A pull changes the draft: nothing is saved over it, until the
        // draft is read again to be shown.
        library.saw("Salt Line", "First Draft.tir", FIRST);
        let pulled = "{\"format\": \"tir-draft\", \"elements\": [\"laptop\"]}\n";
        fs::write(trial.root.join("Salt Line/drafts/First Draft.tir"), pulled).unwrap();
        let save = |text| library.save(&trial.root, "Salt Line", "First Draft.tir", text, "");
        assert!(changed(&save(REWRITE).unwrap_err()));
        assert!(save(REWRITE).is_err());
        assert_eq!(trial.read("Salt Line/drafts/First Draft.tir"), pulled);
        library.saw("Salt Line", "First Draft.tir", pulled);
        save(REWRITE).unwrap();
        assert_eq!(trial.read("Salt Line/drafts/First Draft.tir"), REWRITE);
    }

    #[test]
    fn reopens_and_repairs_an_interrupted_save_without_replacing_the_draft() {
        use std::os::unix::fs::MetadataExt;

        let trial = Trial::new();
        let draft = "First Draft.tir";
        let folder = "Salt Line";
        let drafts = trial.root.join(folder).join(DRAFTS);
        let file = drafts.join(draft);
        let copy = copy_of(&file);
        // Disk state after the draft replacement reached disk but Tir
        // stopped before it could publish the copy.
        files::replace(&file, REWRITE.as_bytes()).unwrap();
        assert_eq!(files::read_text(&copy).unwrap(), FIRST_COPY);
        let inode = fs::metadata(&file).unwrap().ino();

        let reopened = Library::new(Some(trial.root.clone()), None);
        let text = read_draft(&trial.root, folder, draft).unwrap();
        assert_eq!(text, REWRITE);
        reopened.saw(folder, draft, &text);
        assert!(
            reopened
                .reconcile_copy(&trial.root, folder, draft, REWRITE_COPY)
                .unwrap()
        );
        assert_eq!(files::read_text(&copy).unwrap(), REWRITE_COPY);
        assert_eq!(files::read_text(&file).unwrap(), REWRITE);
        assert_eq!(fs::metadata(&file).unwrap().ino(), inode);

        let copy_inode = fs::metadata(&copy).unwrap().ino();
        assert!(
            !reopened
                .reconcile_copy(&trial.root, folder, draft, REWRITE_COPY)
                .unwrap()
        );
        assert_eq!(fs::metadata(&copy).unwrap().ino(), copy_inode);

        fs::remove_file(&copy).unwrap();
        assert!(
            reopened
                .reconcile_copy(&trial.root, folder, draft, REWRITE_COPY)
                .unwrap()
        );
        assert_eq!(files::read_text(&copy).unwrap(), REWRITE_COPY);
    }

    #[test]
    fn does_not_publish_a_copy_for_a_draft_that_changed_after_opening() {
        let trial = Trial::new();
        let folder = "Salt Line";
        let draft = "First Draft.tir";
        let file = trial.root.join(folder).join(DRAFTS).join(draft);
        let library = Library::new(Some(trial.root.clone()), None);
        library.saw(folder, draft, FIRST);
        files::replace(&file, REWRITE.as_bytes()).unwrap();
        let copy = copy_of(&file);
        fs::remove_file(&copy).unwrap();

        let error = library
            .reconcile_copy(&trial.root, folder, draft, FIRST_COPY)
            .unwrap_err();
        assert!(changed(&error), "{error}");
        assert!(!copy.exists());
        assert_eq!(files::read_text(&file).unwrap(), REWRITE);
    }

    #[test]
    fn never_puts_a_draft_over_a_file_or_its_copy() {
        let trial = Trial::new();
        create_draft(
            &trial.root,
            "Salt Line",
            "Polish.tir",
            REWRITE,
            REWRITE_COPY,
            SALT,
            TIDE,
        )
        .unwrap();
        fs::write(trial.root.join("Salt Line/drafts/Notes.fountain"), "notes").unwrap();
        for draft in ["Polish.tir", "Notes.tir"] {
            let error =
                create_draft(&trial.root, "Salt Line", draft, REWRITE, "", TIDE, LOW).unwrap_err();
            assert_eq!(error.kind(), io::ErrorKind::AlreadyExists, "{draft}");
            let error = rename_draft(
                &trial.root,
                "Salt Line",
                "First Draft.tir",
                draft,
                TIDE,
                LOW,
                None,
            )
            .unwrap_err();
            assert_eq!(error.kind(), io::ErrorKind::AlreadyExists, "{draft}");
        }
        assert_eq!(
            trial.names("Salt Line/drafts"),
            [
                "First Draft.fountain",
                "First Draft.tir",
                "Notes.fountain",
                "Polish.fountain",
                "Polish.tir"
            ]
        );
        assert_eq!(trial.read("Salt Line/drafts/First Draft.tir"), FIRST);
        assert_eq!(trial.read("Salt Line/drafts/Polish.tir"), REWRITE);
        assert_eq!(trial.read("Salt Line/drafts/Notes.fountain"), "notes");
        assert_eq!(trial.read("Salt Line/project.json"), TIDE);
    }

    #[test]
    fn a_draft_that_fails_to_be_made_or_moved_leaves_the_project_as_it_was() {
        let trial = Trial::new();
        // Allowed as a name, but its temporary file's name is too long.
        let long = format!("{}.tir", "x".repeat(251));
        assert!(create_draft(&trial.root, "Salt Line", &long, REWRITE, "", SALT, TIDE).is_err());
        assert!(
            rename_draft(
                &trial.root,
                "Salt Line",
                "First Draft.tir",
                &long,
                SALT,
                TIDE,
                None,
            )
            .is_err()
        );
        trial.assert_salt_line_untouched();
    }

    #[test]
    fn a_failed_copy_publication_rolls_back_a_draft_rename() {
        let trial = Trial::new();
        // Both final names and the draft's temporary name fit; the longer
        // Fountain copy's temporary name does not.
        let suffix = format!(".{}-0.tmp", std::process::id());
        let to = format!("{}{DRAFT}", "x".repeat(255 - DRAFT.len() - suffix.len()));
        assert!(
            rename_draft(
                &trial.root,
                "Salt Line",
                "First Draft.tir",
                &to,
                SALT,
                TIDE,
                None
            )
            .is_err()
        );
        trial.assert_salt_line_untouched();
        trial.assert_outside_untouched();
    }

    #[test]
    fn refuses_a_change_made_from_an_older_reading() {
        let trial = Trial::new();
        // Two changes made from the same reading, SALT: the second would
        // name a draft the first removed.
        create_draft(
            &trial.root,
            "Salt Line",
            "Rewrite.tir",
            REWRITE,
            REWRITE_COPY,
            SALT,
            TIDE,
        )
        .unwrap();
        let stale = [
            write_project(&trial.root, "Salt Line", SALT, LOW),
            rename_project(&trial.root, "Salt Line", "Low Tide", SALT, LOW).map(drop),
            create_draft(
                &trial.root,
                "Salt Line",
                "Polish.tir",
                REWRITE,
                "",
                SALT,
                LOW,
            ),
            rename_draft(
                &trial.root,
                "Salt Line",
                "Rewrite.tir",
                "Polish.tir",
                SALT,
                LOW,
                None,
            )
            .map(drop),
            delete_draft(&trial.root, "Salt Line", "Rewrite.tir", None, SALT, LOW).map(drop),
        ];
        for result in stale {
            assert_eq!(result.unwrap_err().kind(), io::ErrorKind::Other);
        }
        assert_eq!(trial.names(""), ["Salt Line"]);
        assert_eq!(
            trial.names("Salt Line/drafts"),
            [
                "First Draft.fountain",
                "First Draft.tir",
                "Rewrite.fountain",
                "Rewrite.tir"
            ]
        );
        assert_eq!(trial.read("Salt Line/project.json"), TIDE);
    }

    #[test]
    fn refuses_names_that_reach_outside_the_library() {
        let trial = Trial::new();
        let long = "x".repeat(256);
        let folders = [
            "",
            ".",
            "..",
            "../outside",
            "/tmp",
            "a/b",
            "a\\b",
            "a\0b",
            ".git",
            &long,
        ];
        for folder in folders {
            let refused = |result: io::Result<()>| {
                assert_eq!(
                    result.unwrap_err().kind(),
                    io::ErrorKind::InvalidInput,
                    "{folder:?}"
                );
            };
            refused(
                create_project(
                    &trial.root,
                    folder,
                    SALT,
                    "First Draft.tir",
                    FIRST,
                    FIRST_COPY,
                )
                .map(drop),
            );
            refused(write_project(&trial.root, folder, SALT, TIDE));
            refused(rename_project(&trial.root, folder, "Tide Line", SALT, TIDE).map(drop));
            refused(rename_project(&trial.root, "Salt Line", folder, SALT, TIDE).map(drop));
            refused(delete(&trial.root, folder));
            refused(create_draft(
                &trial.root,
                folder,
                "Rewrite.tir",
                REWRITE,
                REWRITE_COPY,
                SALT,
                TIDE,
            ));
            refused(read_draft(&trial.root, folder, "First Draft.tir").map(drop));
            refused(write_draft(
                &trial.root,
                folder,
                "First Draft.tir",
                REWRITE,
                REWRITE_COPY,
                None,
            ));
        }
        let drafts = [
            "../project.json",
            "../../outside/x.tir",
            ".tir",
            "x.fountain",
            PROJECT,
            "x",
        ];
        for draft in drafts {
            let refused = |result: io::Result<()>| {
                assert_eq!(
                    result.unwrap_err().kind(),
                    io::ErrorKind::InvalidInput,
                    "{draft:?}"
                );
            };
            refused(
                create_project(&trial.root, "Tide Line", TIDE, draft, FIRST, FIRST_COPY).map(drop),
            );
            refused(create_draft(
                &trial.root,
                "Salt Line",
                draft,
                REWRITE,
                REWRITE_COPY,
                SALT,
                TIDE,
            ));
            refused(read_draft(&trial.root, "Salt Line", draft).map(drop));
            refused(write_draft(
                &trial.root,
                "Salt Line",
                draft,
                REWRITE,
                REWRITE_COPY,
                None,
            ));
            refused(
                rename_draft(
                    &trial.root,
                    "Salt Line",
                    "First Draft.tir",
                    draft,
                    SALT,
                    TIDE,
                    None,
                )
                .map(drop),
            );
            refused(
                rename_draft(
                    &trial.root,
                    "Salt Line",
                    draft,
                    "Polish.tir",
                    SALT,
                    TIDE,
                    None,
                )
                .map(drop),
            );
            refused(delete_draft(&trial.root, "Salt Line", draft, None, SALT, TIDE).map(drop));
        }
        assert_eq!(trial.names(""), ["Salt Line"]);
        trial.assert_salt_line_untouched();
        trial.assert_outside_untouched();
    }

    #[test]
    fn refuses_links_out_of_the_library() {
        let trial = Trial::new();
        symlink(&trial.outside, trial.root.join("Linked")).unwrap();
        create_project(
            &trial.root,
            "Tide Line",
            TIDE,
            "First Draft.tir",
            FIRST,
            FIRST_COPY,
        )
        .unwrap();
        fs::remove_dir_all(trial.root.join("Tide Line/drafts")).unwrap();
        symlink(&trial.outside, trial.root.join("Tide Line/drafts")).unwrap();
        // A draft that is a link to a file outside is never copied in.
        symlink(
            trial.outside.join(PROJECT),
            trial.root.join("Salt Line/drafts/Linked.tir"),
        )
        .unwrap();

        let refused = |result: io::Result<()>| {
            assert_eq!(result.unwrap_err().kind(), io::ErrorKind::InvalidInput);
        };
        refused(write_project(&trial.root, "Linked", SALT, TIDE));
        refused(rename_project(&trial.root, "Linked", "Moved", SALT, TIDE).map(drop));
        refused(delete(&trial.root, "Linked"));
        refused(create_draft(
            &trial.root,
            "Linked",
            "Rewrite.tir",
            REWRITE,
            REWRITE_COPY,
            SALT,
            TIDE,
        ));
        refused(create_draft(
            &trial.root,
            "Tide Line",
            "Rewrite.tir",
            REWRITE,
            REWRITE_COPY,
            TIDE,
            SALT,
        ));
        // Nor is a draft read or saved through a link.
        for (folder, draft) in [
            ("Linked", "First Draft.tir"),
            ("Tide Line", "First Draft.tir"),
            ("Salt Line", "Linked.tir"),
        ] {
            refused(read_draft(&trial.root, folder, draft).map(drop));
            refused(write_draft(
                &trial.root,
                folder,
                draft,
                REWRITE,
                REWRITE_COPY,
                None,
            ));
        }
        refused(
            delete_draft(
                &trial.root,
                "Tide Line",
                "First Draft.tir",
                None,
                TIDE,
                SALT,
            )
            .map(drop),
        );
        refused(
            rename_draft(
                &trial.root,
                "Salt Line",
                "Linked.tir",
                "Polish.tir",
                SALT,
                TIDE,
                None,
            )
            .map(drop),
        );
        assert_eq!(trial.read("Tide Line/project.json"), TIDE);
        assert_eq!(trial.names(""), ["Linked", "Salt Line", "Tide Line"]);
        assert_eq!(
            trial.names("Salt Line/drafts"),
            ["First Draft.fountain", "First Draft.tir", "Linked.tir"]
        );
        assert_eq!(trial.read("Salt Line/project.json"), SALT);
        trial.assert_outside_untouched();
        // Nor is a project deleted while it holds a link, which Tir never
        // makes; what a link reaches stays either way.
        refused(delete(&trial.root, "Tide Line"));
        refused(delete(&trial.root, "Salt Line"));
        trial.assert_outside_untouched();
        fs::remove_file(trial.root.join("Tide Line/drafts")).unwrap();
        fs::remove_file(trial.root.join("Salt Line/drafts/Linked.tir")).unwrap();
        delete(&trial.root, "Tide Line").unwrap();
        delete(&trial.root, "Salt Line").unwrap();
        assert_eq!(trial.names(""), ["Linked"]);
        trial.assert_outside_untouched();
    }
}
