use crate::files::{Disk, Volume};
use crate::git::{BRANCH, Error, Git, INHERITED_OVERRIDES};
use serde_json::{Value, json};
use std::cell::{Cell, RefCell};
use std::fs;
use std::io;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicUsize, Ordering};

pub(crate) struct TempDir(pub(crate) PathBuf);

impl TempDir {
    pub(crate) fn new() -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let n = NEXT.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!("tir-test-{}-{n}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        TempDir(dir)
    }

    pub(crate) fn names(&self) -> Vec<String> {
        let mut names: Vec<_> = fs::read_dir(&self.0)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        names.sort();
        names
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

type OtherProgramsChange = Box<dyn FnMut(&Path)>;
type RenameRefusal = Box<dyn FnMut(&Path, &Path) -> bool>;
type SyncFailure = Box<dyn FnMut(&Path) -> bool>;
type CaseFolding = Box<dyn FnMut(&Path, &Path) -> bool>;

thread_local! {
    static RACER: RefCell<Option<OtherProgramsChange>> = const { RefCell::new(None) };
    static UNSUPPORTED_RENAME_FLAGS: Cell<libc::c_uint> = const { Cell::new(0) };
    static REFUSES_RENAME: RefCell<Option<RenameRefusal>> = const { RefCell::new(None) };
    static LACKS_HARD_LINKS: Cell<bool> = const { Cell::new(false) };
    static FAILS_SYNC: RefCell<Option<SyncFailure>> = const { RefCell::new(None) };
    static FOLDS_CASE: RefCell<Option<CaseFolding>> = const { RefCell::new(None) };
}

pub(crate) struct SimulatedVolume;

impl SimulatedVolume {
    fn folds(from: &Path, to: &Path) -> bool {
        FOLDS_CASE.with_borrow_mut(|folds| folds.as_mut().is_some_and(|folds| folds(from, to)))
    }
}

impl Volume for SimulatedVolume {
    fn renameat2(from: &Path, to: &Path, flags: libc::c_uint) -> io::Result<()> {
        if flags & UNSUPPORTED_RENAME_FLAGS.get() != 0 {
            return Err(io::Error::from_raw_os_error(libc::EINVAL));
        }
        let refused = REFUSES_RENAME
            .with_borrow_mut(|refuses| refuses.as_mut().is_some_and(|refuses| refuses(from, to)));
        if refused {
            return Err(io::Error::from_raw_os_error(libc::EACCES));
        }
        if flags & libc::RENAME_NOREPLACE != 0 && Self::folds(from, to) {
            return Err(io::Error::from_raw_os_error(libc::EEXIST));
        }
        Disk::renameat2(from, to, flags)
    }

    fn hard_link(from: &Path, to: &Path) -> io::Result<()> {
        if LACKS_HARD_LINKS.get() {
            return Err(io::Error::from_raw_os_error(libc::EPERM));
        }
        Disk::hard_link(from, to)
    }

    fn sync_dir(dir: &Path) -> io::Result<()> {
        let Some(mut fails) = FAILS_SYNC.take() else {
            return Disk::sync_dir(dir);
        };
        let failed = fails(dir);
        FAILS_SYNC.set(Some(fails));
        if failed {
            return Err(io::Error::from_raw_os_error(libc::EIO));
        }
        Disk::sync_dir(dir)
    }

    fn spelling_alias(from: &Path, to: &Path) -> io::Result<bool> {
        if Self::folds(from, to) {
            return Ok(true);
        }
        Disk::spelling_alias(from, to)
    }

    fn race(path: &Path) {
        let Some(mut racer) = RACER.take() else {
            return;
        };
        racer(path);
        RACER.set(Some(racer));
    }
}

pub(crate) fn racing<T>(racer: impl FnMut(&Path) + 'static, run: impl FnOnce() -> T) -> T {
    RACER.set(Some(Box::new(racer)));
    let result = run();
    RACER.set(None);
    result
}

pub(crate) fn without_exchange<T>(run: impl FnOnce() -> T) -> T {
    without_rename_flag(libc::RENAME_EXCHANGE, run)
}

pub(crate) fn without_noreplace<T>(run: impl FnOnce() -> T) -> T {
    without_rename_flag(libc::RENAME_NOREPLACE, run)
}

fn without_rename_flag<T>(flag: libc::c_uint, run: impl FnOnce() -> T) -> T {
    let before = UNSUPPORTED_RENAME_FLAGS.replace(UNSUPPORTED_RENAME_FLAGS.get() | flag);
    let result = run();
    UNSUPPORTED_RENAME_FLAGS.set(before);
    result
}

pub(crate) fn without_hard_links<T>(run: impl FnOnce() -> T) -> T {
    let before = LACKS_HARD_LINKS.replace(true);
    let result = run();
    LACKS_HARD_LINKS.set(before);
    result
}

pub(crate) fn refusing_renames<T>(
    refuses: impl FnMut(&Path, &Path) -> bool + 'static,
    run: impl FnOnce() -> T,
) -> T {
    REFUSES_RENAME.set(Some(Box::new(refuses)));
    let result = run();
    REFUSES_RENAME.set(None);
    result
}

pub(crate) fn failing_syncs<T>(
    fails: impl FnMut(&Path) -> bool + 'static,
    run: impl FnOnce() -> T,
) -> T {
    FAILS_SYNC.set(Some(Box::new(fails)));
    let result = run();
    FAILS_SYNC.set(None);
    result
}

pub(crate) fn folding_case<T>(
    aliases: impl FnMut(&Path, &Path) -> bool + 'static,
    run: impl FnOnce() -> T,
) -> T {
    FOLDS_CASE.set(Some(Box::new(aliases)));
    let result = run();
    FOLDS_CASE.set(None);
    result
}

pub(crate) fn pull(path: &Path, text: &str) {
    fs::remove_file(path).unwrap();
    fs::write(path, text).unwrap();
}

pub(crate) fn sandboxed(dir: &TempDir) -> Git {
    Git::sandboxed(dir.0.join("gitconfig"))
}

pub(crate) fn missing(dir: &TempDir) -> Git {
    sandboxed(dir).with_program(dir.0.join("no-git-here"))
}

pub(crate) fn wrapped(dir: &TempDir, script: &str) -> Git {
    let program = dir.0.join("wrapped-git");
    fs::write(&program, format!("#!/bin/sh\n{script}\nexec git \"$@\"\n")).unwrap();
    fs::set_permissions(&program, fs::Permissions::from_mode(0o755)).unwrap();
    sandboxed(dir).with_program(program)
}

pub(crate) fn subjects(git: &Git, root: &Path) -> Vec<String> {
    let no_commit_yet = Vec::new;
    match git.run(root, &["log", "--format=%s"]) {
        Ok(log) => lines(&log),
        Err(Error::Failed { .. }) => no_commit_yet(),
        Err(error) => panic!("git log: {error}"),
    }
}

pub(crate) fn committed(git: &Git, root: &Path) -> Vec<String> {
    let tree = git.run(root, &["ls-tree", "-r", "--name-only", "HEAD"]);
    lines(&tree.unwrap())
}

fn lines(output: &[u8]) -> Vec<String> {
    String::from_utf8_lossy(output)
        .trim_end()
        .lines()
        .map(str::to_owned)
        .collect()
}

pub(crate) fn draft_fixture(words: &str, version: u64) -> String {
    format!(
        "{{\"format\": \"tir-draft\", \"version\": {version}, \
         \"titlePage\": {{\"title\": \"\", \"credit\": \"\", \"authors\": \"\", \
         \"source\": \"\", \"contact\": \"\", \"draftDate\": \"\", \"showDraftDate\": false}}, \
         \"elements\": [{{\"type\": \"action\", \"text\": {}}}]}}\n",
        serde_json::Value::String(words.into())
    )
}

pub(crate) fn project_fixture(name: &str, version: u64) -> String {
    let (project_id, draft_id) = if version >= 2 {
        (
            format!(", \"id\": {}", serde_json::Value::String(name.into())),
            ", \"id\": \"first\"",
        )
    } else {
        (String::new(), "")
    };
    format!(
        "{{\"format\": \"tir-project\", \"version\": {version}, \"name\": {}{project_id}, \
         \"activeDraft\": \"First Draft.tir\", \"drafts\": [\
         {{\"name\": \"First Draft\", \"file\": \"First Draft.tir\"{draft_id}}}]}}\n",
        serde_json::Value::String(name.into())
    )
}

pub(crate) fn manifest_by_path(files: &[&str]) -> Value {
    let drafts = files
        .iter()
        .map(|file| json!({"name": draft_name(file), "file": file}))
        .collect();
    manifest(1, drafts)
}

pub(crate) fn manifest_by_id(id: &str, drafts: &[(&str, &str)]) -> Value {
    let drafts = drafts
        .iter()
        .map(|(file, draft)| json!({"name": draft_name(file), "file": file, "id": draft}))
        .collect();
    let mut manifest = manifest(2, drafts);
    manifest["id"] = json!(id);
    manifest
}

fn manifest(version: u64, drafts: Vec<Value>) -> Value {
    json!({
        "format": "tir-project",
        "version": version,
        "name": "Salt Line",
        "activeDraft": drafts[0]["file"].clone(),
        "drafts": drafts,
    })
}

fn draft_name(file: &str) -> &str {
    file.strip_suffix(".tir").unwrap_or(file)
}

pub(crate) fn library_in(parent: &Path) -> PathBuf {
    let root = parent.join("Screenplays");
    fs::create_dir_all(root.join("Salt Line/drafts")).unwrap();
    fs::write(
        root.join("Salt Line/project.json"),
        project_fixture("Salt Line", 1),
    )
    .unwrap();
    fs::write(
        root.join("Salt Line/drafts/First Draft.tir"),
        draft_fixture("INT.", 1),
    )
    .unwrap();
    fs::write(root.join("Salt Line/drafts/First Draft.fountain"), "INT.\n").unwrap();
    root
}

pub(crate) fn elsewhere(dir: &TempDir, cwd: &Path, args: &[&str]) -> String {
    elsewhere_with(dir, cwd, &[], args)
}

pub(crate) fn elsewhere_with(
    dir: &TempDir,
    cwd: &Path,
    env: &[(&str, &str)],
    args: &[&str],
) -> String {
    let mut command = Command::new("git");
    for name in INHERITED_OVERRIDES {
        command.env_remove(name);
    }
    let output = command
        .current_dir(cwd)
        .env("GIT_CONFIG_GLOBAL", dir.0.join("gitconfig"))
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .env("GIT_ALLOW_PROTOCOL", "file")
        .env("LC_ALL", "C")
        .envs(env.iter().copied())
        .args([
            "-c",
            "user.name=Other",
            "-c",
            "user.email=other@example.com",
        ])
        .args(args)
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    String::from_utf8(output.stdout)
        .unwrap()
        .trim_end()
        .to_owned()
}

pub(crate) fn github(dir: &TempDir) -> PathBuf {
    let bare = dir.0.join("github.git");
    elsewhere(
        dir,
        &dir.0,
        &[
            "init",
            "-q",
            "--bare",
            "--initial-branch",
            BRANCH,
            "github.git",
        ],
    );
    bare
}
