use crate::backup::{Setup, TIMING};
use crate::files::{Disk, Volume};
use crate::git::{BRANCH, Git, INHERITED_OVERRIDES, REMOTE};
use crate::github::Anonymous;
use crate::library::Handle;
use crate::paths::Paths;
use serde_json::{Value, json};
use std::cell::{Cell, RefCell};
use std::ffi::OsStr;
use std::fs;
use std::io;
use std::os::unix::ffi::OsStringExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const LIBRARY: &str = "Screenplays";

pub(crate) struct TempDir(pub(crate) PathBuf);

impl TempDir {
    pub(crate) fn new() -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let n = NEXT.fetch_add(1, Ordering::Relaxed);
        let dir = folder_for_tests().join(format!("tir-test-{}-{n}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        TempDir(dir)
    }

    pub(crate) fn names(&self) -> Vec<String> {
        names_in(&self.0)
    }
}

fn folder_for_tests() -> PathBuf {
    if let Some(chosen) = std::env::var_os("TIR_TEST_DIR") {
        return chosen.into();
    }
    std::env::var_os("XDG_RUNTIME_DIR")
        .map(PathBuf::from)
        .filter(|runtime| runtime.is_dir())
        .unwrap_or_else(std::env::temp_dir)
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

pub(crate) fn names_in(folder: &Path) -> Vec<String> {
    let mut names: Vec<_> = fs::read_dir(folder)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().into_string().unwrap())
        .collect();
    names.sort();
    names
}

pub(crate) fn entries_starting_with(folder: &Path, prefix: &str) -> Vec<PathBuf> {
    let mut entries: Vec<_> = fs::read_dir(folder)
        .unwrap()
        .map(|entry| entry.unwrap())
        .filter(|entry| {
            entry
                .file_name()
                .as_encoded_bytes()
                .starts_with(prefix.as_bytes())
        })
        .map(|entry| entry.path())
        .collect();
    entries.sort();
    entries
}

pub(crate) fn snapshot(dir: &Path) -> Vec<(PathBuf, Vec<u8>)> {
    snapshot_where(dir, |_| true)
}

pub(crate) fn snapshot_where(dir: &Path, kept: impl Fn(&OsStr) -> bool) -> Vec<(PathBuf, Vec<u8>)> {
    let mut found = Vec::new();
    let mut pending = vec![dir.to_path_buf()];
    while let Some(next) = pending.pop() {
        for entry in fs::read_dir(&next).unwrap() {
            let entry = entry.unwrap();
            if !kept(&entry.file_name()) {
                continue;
            }
            let path = entry.path();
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

pub(crate) fn milliseconds_now() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs_f64()
        * 1000.0
}

type OtherProgramsChange = Box<dyn FnMut(&Path)>;
type RenameRefusal = Box<dyn FnMut(&Path, &Path) -> bool>;
type SyncFailure = Box<dyn FnMut(&Path) -> bool>;
type CaseFolding = Box<dyn FnMut(&Path, &Path) -> bool>;
type AfterWrite = Box<dyn FnMut() -> io::Result<()>>;
type OtherDrive = Box<dyn FnMut(&Path) -> bool>;

thread_local! {
    static RACER: RefCell<Option<OtherProgramsChange>> = const { RefCell::new(None) };
    static UNSUPPORTED_RENAME_FLAGS: Cell<libc::c_uint> = const { Cell::new(0) };
    static REFUSES_RENAME: RefCell<Option<RenameRefusal>> = const { RefCell::new(None) };
    static LACKS_HARD_LINKS: Cell<bool> = const { Cell::new(false) };
    static FAILS_SYNC: RefCell<Option<SyncFailure>> = const { RefCell::new(None) };
    static FOLDS_CASE: RefCell<Option<CaseFolding>> = const { RefCell::new(None) };
    static AFTER_WRITE: RefCell<Option<AfterWrite>> = const { RefCell::new(None) };
    static ON_ANOTHER_DRIVE: RefCell<Option<OtherDrive>> = const { RefCell::new(None) };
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

    fn look_up(path: &Path) -> io::Result<fs::Metadata> {
        let error = match Disk::look_up(path) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => error,
            found => return found,
        };
        let parent = path.parent().expect("a name within a folder");
        for entry in fs::read_dir(parent)? {
            let entry = entry?.path();
            if Self::folds(&entry, path) {
                return Disk::look_up(&entry);
            }
        }
        Err(error)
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

    fn drive(path: &Path, metadata: &fs::Metadata) -> u64 {
        let elsewhere = ON_ANOTHER_DRIVE.with_borrow_mut(|elsewhere| {
            elsewhere.as_mut().is_some_and(|elsewhere| elsewhere(path))
        });
        let drive = Disk::drive(path, metadata);
        if elsewhere { !drive } else { drive }
    }

    fn between_writes() -> io::Result<()> {
        let Some(mut after) = AFTER_WRITE.take() else {
            return Ok(());
        };
        let result = after();
        AFTER_WRITE.set(Some(after));
        result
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

pub(crate) fn the_second_rename_to(target: PathBuf) -> impl FnMut(&Path, &Path) -> bool {
    let mut renames = 0;
    move |_, to| {
        to == target && {
            renames += 1;
            renames == 2
        }
    }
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

pub(crate) fn on_another_drive<T>(
    elsewhere: impl FnMut(&Path) -> bool + 'static,
    run: impl FnOnce() -> T,
) -> T {
    ON_ANOTHER_DRIVE.set(Some(Box::new(elsewhere)));
    let result = run();
    ON_ANOTHER_DRIVE.set(None);
    result
}

pub(crate) fn after_each_write<T>(
    after: impl FnMut() -> io::Result<()> + 'static,
    run: impl FnOnce() -> T,
) -> T {
    AFTER_WRITE.set(Some(Box::new(after)));
    let result = run();
    AFTER_WRITE.set(None);
    result
}

pub(crate) fn stopping_after_write<T>(count: usize, run: impl FnOnce() -> T) -> T {
    let mut written = 0;
    after_each_write(
        move || {
            written += 1;
            if written == count {
                return Err(io::Error::other("Tir stopped"));
            }
            Ok(())
        },
        run,
    )
}

pub(crate) fn pull(path: &Path, text: &str) {
    fs::remove_file(path).unwrap();
    fs::write(path, text).unwrap();
}

pub(crate) fn sandboxed(dir: &TempDir) -> Git {
    Paths::trial(dir).git()
}

pub(crate) fn anonymous(dir: &TempDir) -> Anonymous {
    Paths::trial(dir).anonymous()
}

pub(crate) fn missing(dir: &TempDir) -> Git {
    sandboxed(dir).with_program(dir.0.join("no-git-here"))
}

static WRAPPERS: AtomicUsize = AtomicUsize::new(0);

pub(crate) fn wrapped(dir: &TempDir, script: &str) -> Git {
    let program = dir.0.join(format!(
        "wrapped-git-{}",
        WRAPPERS.fetch_add(1, Ordering::Relaxed)
    ));
    write_executable_outside_this_process(
        &program,
        &format!("#!/bin/sh\n{script}\nexec git \"$@\"\n"),
    );
    sandboxed(dir).with_program(program)
}

fn write_executable_outside_this_process(path: &Path, text: &str) {
    let written = Command::new("sh")
        .args(["-c", "printf %s \"$2\" > \"$1\" && chmod 755 \"$1\"", "sh"])
        .arg(path)
        .arg(text)
        .status()
        .unwrap();
    assert!(written.success());
}

pub(crate) fn failing_once(dir: &TempDir, armed: &Path, argument: &str) -> Git {
    failing_when(
        dir,
        argument,
        &format!("rm '{}' 2>/dev/null", armed.display()),
    )
}

pub(crate) fn failing_while(dir: &TempDir, armed: &Path, argument: &str) -> Git {
    failing_when(dir, argument, &format!("[ -e '{}' ]", armed.display()))
}

pub(crate) fn failing_at(dir: &TempDir, armed: &Path, argument: &str, read: usize) -> Git {
    let armed = armed.display();
    failing_when(
        dir,
        argument,
        &format!(
            "[ -e '{armed}' ] && echo >> '{armed}' && [ \"$(wc -l < '{armed}')\" -eq {read} ] \
             && rm '{armed}'"
        ),
    )
}

fn failing_when(dir: &TempDir, argument: &str, condition: &str) -> Git {
    wrapped(
        dir,
        &format!(
            "for arg; do\n\
             \tcase \"$arg\" in {argument})\n\
             \t\tif {condition}; then echo 'fatal: could not read' >&2; exit 128; fi;;\n\
             \tesac\n\
             done"
        ),
    )
}

pub(crate) fn wait_until(what: &str, mut ready: impl FnMut() -> bool) -> Instant {
    let deadline = Instant::now() + Duration::from_secs(10);
    loop {
        if ready() {
            return Instant::now();
        }
        assert!(Instant::now() < deadline, "{what} never came");
        thread::sleep(Duration::from_millis(20));
    }
}

pub(crate) fn setup(dir: &TempDir, git: Git) -> Setup {
    Setup {
        git,
        library: Handle::new(Some(dir.0.join(LIBRARY)), None),
        timing: TIMING,
    }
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
    const FIRST_DRAFT: &str = "First Draft.tir";
    let mut project = if version >= 2 {
        identified(name, version, name, &[(FIRST_DRAFT, "first")])
    } else {
        manifest(name, version, vec![by_path(FIRST_DRAFT)])
    };
    if version >= 3 {
        project["cover"] = json!("forest");
    }
    format!("{project}\n")
}

pub(crate) fn manifest_by_path(files: &[&str]) -> Value {
    let drafts = files.iter().copied().map(by_path).collect();
    manifest("Salt Line", 1, drafts)
}

pub(crate) fn manifest_by_id(id: &str, drafts: &[(&str, &str)]) -> Value {
    identified("Salt Line", 2, id, drafts)
}

fn identified(name: &str, version: u64, id: &str, drafts: &[(&str, &str)]) -> Value {
    let drafts = drafts
        .iter()
        .map(|(file, draft)| json!({"name": draft_name(file), "file": file, "id": draft}))
        .collect();
    let mut manifest = manifest(name, version, drafts);
    manifest["id"] = json!(id);
    manifest
}

fn by_path(file: &str) -> Value {
    json!({"name": draft_name(file), "file": file})
}

fn manifest(name: &str, version: u64, drafts: Vec<Value>) -> Value {
    json!({
        "format": "tir-project",
        "version": version,
        "name": name,
        "activeDraft": drafts[0]["file"].clone(),
        "drafts": drafts,
    })
}

fn draft_name(file: &str) -> &str {
    file.strip_suffix(".tir").unwrap_or(file)
}

pub(crate) fn library_in(parent: &Path) -> PathBuf {
    let root = parent.join(LIBRARY);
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

pub(crate) fn edit(root: &Path, text: &str) {
    fs::write(root.join("Salt Line/drafts/First Draft.tir"), text).unwrap();
}

pub(crate) fn initialised(dir: &TempDir) -> (Git, PathBuf) {
    initialised_in(dir, &dir.0)
}

pub(crate) fn initialised_in(dir: &TempDir, parent: &Path) -> (Git, PathBuf) {
    let git = sandboxed(dir);
    let root = library_in(parent);
    git.init(&root).unwrap();
    (git, root)
}

pub(crate) fn recorded(dir: &TempDir) -> (Git, PathBuf) {
    recorded_in(dir, &dir.0)
}

pub(crate) fn recorded_in(dir: &TempDir, parent: &Path) -> (Git, PathBuf) {
    let (git, root) = initialised_in(dir, parent);
    git.commit(&root).unwrap();
    (git, root)
}

pub(crate) const JANUARY: f64 = 1_577_836_800_000.0;

pub(crate) const JANUARY_DATE: &str = "2020-01-01T00:00:00Z";

pub(crate) const FEBRUARY: f64 = 1_580_515_200_000.0;

pub(crate) const FEBRUARY_DATE: &str = "2020-02-01T00:00:00Z";

pub(crate) fn commit_dated(dir: &TempDir, root: &Path, date: &str) {
    elsewhere(dir, root, &["add", "--all"]);
    elsewhere(dir, root, &["commit", "-qm", "Drafts", "--date", date]);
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

pub(crate) fn github_with(dir: &TempDir, names: &[(&str, bool)]) {
    let remotes = dir.0.join("remotes/mara");
    let public = dir.0.join("public/mara");
    fs::create_dir_all(&remotes).unwrap();
    fs::create_dir_all(&public).unwrap();
    for (name, open) in names {
        let bare = format!("{name}.git");
        elsewhere(
            dir,
            &remotes,
            &["init", "-q", "--bare", "--initial-branch", BRANCH, &bare],
        );
        if *open {
            std::os::unix::fs::symlink(remotes.join(&bare), public.join(&bare)).unwrap();
        }
    }
    fs::write(
        dir.0.join("gitconfig"),
        format!(
            "[url \"{}/\"]\n\tinsteadOf = git@github.com:\n\tinsteadOf = https://github.com/\n",
            dir.0.join("remotes").display()
        ),
    )
    .unwrap();
    fs::write(
        dir.0.join("gitconfig-anonymous"),
        format!(
            "[url \"{}/\"]\n\tinsteadOf = https://github.com/\n",
            dir.0.join("public").display()
        ),
    )
    .unwrap();
}

pub(crate) fn laptop(dir: &TempDir, bare: &Path) -> PathBuf {
    let laptop = dir.0.join("laptop");
    if laptop.exists() {
        elsewhere(dir, &laptop, &["pull", "-q", "--ff-only", REMOTE, BRANCH]);
    } else {
        elsewhere(
            dir,
            &dir.0,
            &["clone", "-q", bare.to_str().unwrap(), "laptop"],
        );
    }
    laptop
}

pub(crate) fn push_files(dir: &TempDir, laptop: &Path, files: &[(&str, Option<&str>)]) {
    for (path, text) in files {
        let file = laptop.join(path);
        match text {
            Some(text) => {
                fs::create_dir_all(file.parent().unwrap()).unwrap();
                fs::write(&file, text).unwrap();
            }
            None => {
                elsewhere(dir, laptop, &["rm", "-q", "-r", "--", path]);
            }
        }
    }
    elsewhere(dir, laptop, &["add", "-A", "-f", "."]);
    elsewhere(dir, laptop, &["commit", "-q", "-m", "On the laptop"]);
    elsewhere(dir, laptop, &["push", "-q", REMOTE, BRANCH]);
}
