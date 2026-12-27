use super::*;
use crate::files::Identity;
use crate::git::ignore::IGNORE;
use crate::git::transfer::NETWORK;
use crate::git::transfer::Pushed;
use crate::git::{BRANCH, REMOTE};
use crate::sync::moves::Move;
use crate::test_support::{
    TempDir, after_each_write, anonymous, draft_fixture, edit, elsewhere, entries_starting_with,
    failing_at, failing_once, failing_while, github_with, laptop, library_in, manifest_by_id,
    manifest_by_path, missing, names_in, on_another_drive, project_fixture, push_files, recorded,
    recorded_in, sandboxed, setup, snapshot_where, stopping_after_write, wait_until, wrapped,
};
use std::ffi::OsStr;
use std::fs;

const BACKUP_URL: &str = "https://github.com/mara/screenplays.git";
const OFFLINE: &str = "echo 'ssh: Could not resolve hostname github.com' >&2; exit 1; :";

fn timing(quiet: Duration) -> Timing {
    Timing {
        quiet,
        check_every: Duration::from_secs(3600),
        first_retry: Duration::from_millis(100),
        longest_retry: Duration::from_millis(200),
        network_limit: Duration::from_secs(20),
        glance_after: Duration::from_millis(300),
        closing_limit: Duration::from_secs(20),
    }
}

fn receive_pack(dir: &TempDir, command: Option<&str>) {
    transport(dir, "remote.origin.receivepack", command);
}

fn upload_pack(dir: &TempDir, command: &str) {
    transport(dir, "remote.origin.uploadpack", Some(command));
}

fn transport(dir: &TempDir, key: &str, command: Option<&str>) {
    let file = dir.0.join("gitconfig");
    let mut args = vec!["config", "--file", file.to_str().unwrap()];
    if command.is_none() {
        args.push("--unset");
    }
    args.push(key);
    args.extend(command);
    elsewhere(dir, &dir.0, &args);
}

#[test]
fn connects_a_private_empty_repository_and_backs_up_to_it() {
    let dir = TempDir::new();
    github_with(&dir, &[("screenplays", false)]);
    let (git, root) = recorded(&dir);
    let (_, backup, _) = start(&dir, git.clone(), TIMING);
    assert_eq!(backup.status().state, State::Off);
    assert_eq!(
        backup.connect("  https://github.com/mara/screenplays\n"),
        Checked::Connected
    );
    assert_eq!(
        git.remote(&root).unwrap().as_deref(),
        Some("https://github.com/mara/screenplays.git")
    );
    let bare = dir.0.join("remotes/mara/screenplays.git");
    wait_until("the first backup", || on_github(&dir, &bare) == 1);
    wait_until("the status", || backup.status().state == State::BackedUp);
    assert!(backup.status().private);
    backup.finish(|| {});
}

#[test]
fn connects_a_library_not_yet_a_repository() {
    let dir = TempDir::new();
    github_with(&dir, &[("screenplays", false)]);
    let (root, backup, _) = start(&dir, sandboxed(&dir), TIMING);
    assert!(!root.join(".git").exists());
    assert_eq!(
        backup.connect("git@github.com:mara/screenplays.git"),
        Checked::Connected
    );
    assert_eq!(
        fs::read_to_string(root.join(".gitignore")).unwrap(),
        git::ignore::IGNORE
    );
    let bare = dir.0.join("remotes/mara/screenplays.git");
    wait_until("the first backup", || on_github(&dir, &bare) == 1);
    wait_until("the status", || backup.status().state == State::BackedUp);
    backup.finish(|| {});
}

#[test]
fn warns_of_a_public_repository_and_connects_nothing() {
    let dir = TempDir::new();
    github_with(&dir, &[("screenplays", true)]);
    let (git, root) = recorded(&dir);
    let (_, backup, _) = start(&dir, git.clone(), TIMING);
    assert_eq!(
        backup.connect("git@github.com:mara/screenplays.git"),
        Checked::Public
    );
    assert_eq!(git.remote(&root).unwrap(), None);
    assert_eq!(backup.status().state, State::Off);
    backup.finish(|| {});
}

#[test]
fn never_pushes_to_a_public_or_redirected_origin() {
    let dir = TempDir::new();
    let (git, root, bare) = connected(&dir);
    let public = dir.0.join("public/mara/screenplays.git");
    std::os::unix::fs::symlink(&bare, &public).unwrap();
    let (_, backup, _) = start(&dir, git.clone(), TIMING);
    wait_until("the private repository warning", || {
        backup.status().state == State::Failing
    });
    let status = backup.now().unwrap();
    assert!(status.reason.unwrap().contains("public"));
    assert_eq!(on_github(&dir, &bare), 0);
    fs::remove_file(public).unwrap();

    let other = crate::test_support::github(&dir);
    git.set_push_url(&root, other.to_str().unwrap());
    assert_eq!(backup.now().unwrap().state, State::Failing);
    assert_eq!(on_github(&dir, &other), 0);
    git.unset_push_url(&root);
    assert_eq!(backup.now().unwrap().state, State::BackedUp);
    assert_eq!(on_github(&dir, &bare), 1);
    backup.finish(|| {});
}

#[test]
fn refuses_a_missing_repository_and_no_github_address() {
    let dir = TempDir::new();
    github_with(&dir, &[]);
    let (git, root) = recorded(&dir);
    let (_, backup, _) = start(&dir, git.clone(), TIMING);
    let Checked::Unreachable { reason } = backup.connect("git@github.com:mara/missing.git") else {
        panic!("a missing repository was reached");
    };
    assert!(
        reason.contains("does not appear to be a git repository"),
        "{reason}"
    );
    assert_eq!(
        backup.connect("/home/mara/screenplays.git"),
        Checked::NotGitHub
    );
    assert_eq!(backup.connect(""), Checked::NotGitHub);
    assert_eq!(git.remote(&root).unwrap(), None);
    backup.finish(|| {});
}

#[test]
fn refuses_a_repository_holding_work_the_library_lacks() {
    let dir = TempDir::new();
    github_with(&dir, &[("screenplays", false)]);
    let bare = dir.0.join("remotes/mara/screenplays.git");
    add_a_readme(&dir, &bare);
    let (git, root) = recorded(&dir);
    let (_, backup, _) = start(&dir, git.clone(), TIMING);
    assert_eq!(
        backup.connect("git@github.com:mara/screenplays.git"),
        Checked::Holds
    );
    assert_eq!(git.remote(&root).unwrap(), None);
    backup.finish(|| {});
}

fn add_a_readme(dir: &TempDir, bare: &Path) {
    push_files(
        dir,
        &laptop(dir, bare),
        &[("README.md", Some("# screenplays\n"))],
    );
}

#[test]
fn a_history_git_cannot_read_is_a_problem_not_work_the_library_lacks() {
    let dir = TempDir::new();
    github_with(&dir, &[("screenplays", false)]);
    let (_, root) = recorded(&dir);
    let bare = dir.0.join("remotes/mara/screenplays.git");
    elsewhere(&dir, &root, &["push", "-q", bare.to_str().unwrap(), BRANCH]);
    let git = wrapped(
        &dir,
        "for arg; do\n\
         \tif [ \"$arg\" = merge-base ]; then echo 'fatal: unreadable history' >&2; exit 128; fi\n\
         done",
    );
    let (_, backup, _) = start(&dir, git.clone(), TIMING);
    assert_eq!(
        backup.connect("git@github.com:mara/screenplays.git"),
        Checked::Problem {
            reason: "Tir could not read the library's git repository. Unreadable history.".into()
        }
    );
    assert_eq!(git.remote(&root).unwrap(), None);
    backup.finish(|| {});
}

#[test]
fn a_refused_connect_leaves_an_empty_library_to_clone_into() {
    let dir = TempDir::new();
    github_with(&dir, &[("screenplays", false), ("open", true)]);
    let bare = dir.0.join("remotes/mara/screenplays.git");
    add_a_readme(&dir, &bare);
    let root = dir.0.join("Screenplays");
    fs::create_dir(&root).unwrap();
    let (_, backup, _) = start(&dir, sandboxed(&dir), TIMING);
    assert_eq!(
        backup.connect("git@github.com:mara/screenplays.git"),
        Checked::Holds
    );
    assert_eq!(
        backup.connect("git@github.com:mara/open.git"),
        Checked::Public
    );
    backup.finish(|| {});
    assert_eq!(fs::read_dir(&root).unwrap().count(), 0);
    elsewhere(
        &dir,
        &dir.0,
        &["clone", "-q", bare.to_str().unwrap(), "Screenplays"],
    );
    assert!(root.join("README.md").exists());
}

#[test]
fn opening_backup_reuses_unused_library_without_uploading() {
    let dir = TempDir::new();
    let (git, bare, tip) = populated_backup(&dir, false);
    elsewhere(&dir, &bare, &["branch", "-m", BRANCH, "feature"]);
    let root = dir.0.join("Screenplays");
    fs::create_dir(&root).unwrap();
    fs::write(root.join(".gitignore"), IGNORE).unwrap();
    let (_, backup, _) = start(&dir, git.clone(), TIMING);
    assert_eq!(backup.connect(BACKUP_URL), Checked::Holds);
    assert!(
        !backup
            .open_existing(
                &dir.0,
                BACKUP_URL,
                || panic!("picker"),
                |path, url| {
                    assert_eq!(path, root);
                    assert_eq!(url, BACKUP_URL);
                    false
                }
            )
            .unwrap()
    );
    assert_eq!(fs::read_dir(&root).unwrap().count(), 1);
    assert!(!staging_left(&dir));
    assert!(
        backup
            .open_existing(&dir.0, BACKUP_URL, || panic!("picker"), |_, _| true)
            .unwrap()
    );
    backup.finish(|| {});
    assert_eq!(git.head(&root).unwrap().as_deref(), Some(tip.as_str()));
    assert_eq!(
        git.repository(&root).unwrap(),
        Repository::Branch("feature".into())
    );
    assert_eq!(git.remote(&root).unwrap().as_deref(), Some(BACKUP_URL));
    assert_eq!(on_github(&dir, &bare), 1);
    assert!(root.join("Salt Line/drafts/First Draft.tir").is_file());
    assert!(!staging_left(&dir));

    fs::write(root.join("dictionary.txt"), "estuary\n").unwrap();
    let (_, reopened, _) = start(&dir, git, TIMING);
    assert_eq!(reopened.now().unwrap().state, State::BackedUp);
    assert_eq!(on_github(&dir, &bare), 2);
    assert_eq!(
        elsewhere(&dir, &bare, &["rev-list", "--count", "feature"]),
        "2"
    );
    reopened.finish(|| {});
}

#[test]
fn the_published_clone_stays_locked_through_close() {
    let dir = TempDir::new();
    let (git, _, tip) = populated_backup(&dir, false);
    let current = dir.0.join("source/Screenplays");
    git.add_remote(&current, BACKUP_URL);
    let settings = dir.0.join("settings");
    let first = instance::claim(&settings, Some(&current)).unwrap();
    let destination = dir.0.join("opened");
    fs::create_dir(&destination).unwrap();

    let Stopped {
        backup, release, ..
    } = stopped_in_first_check(&dir, git.clone(), current, first.library());
    assert!(
        backup
            .open_existing(
                &settings,
                BACKUP_URL,
                || Ok(Some(destination.clone())),
                |_, _| true,
            )
            .unwrap()
    );
    assert_eq!(git.head_id(&destination), tip);

    let next_settings = dir.0.join("next-settings");
    let claim = || instance::claim(&next_settings, Some(&destination));
    assert!(
        matches!(claim(), Err(instance::Refused::LibraryOpen(_))),
        "the published clone must be locked after handover"
    );

    thread::scope(|threads| {
        let closing = threads.spawn(|| backup.finish(|| first.release()));
        let waiting_until = Instant::now() + Duration::from_millis(300);
        while Instant::now() < waiting_until {
            assert!(
                matches!(claim(), Err(instance::Refused::LibraryOpen(_))),
                "the published clone must be locked while close waits"
            );
            thread::sleep(Duration::from_millis(20));
        }
        drop(release);
        closing.join().unwrap();
    });

    let _second = claim().expect("shutdown released the published clone");
}

#[test]
fn a_push_skipped_for_the_opened_backup_is_never_reported_backed_up() {
    let dir = TempDir::new();
    let (git, bare, _) = populated_backup(&dir, false);
    let current = dir.0.join("source/Screenplays");
    git.add_remote(&current, BACKUP_URL);
    edit(&current, &draft_fixture("Not on GitHub yet", 1));
    git.commit(&current).unwrap();
    let settings = dir.0.join("settings");
    fs::create_dir(&settings).unwrap();
    let destination = dir.0.join("opened");
    fs::create_dir(&destination).unwrap();

    let Stopped {
        backup,
        heard,
        release,
    } = stopped_in_first_check(&dir, git, current, None);
    assert!(
        backup
            .open_existing(
                &settings,
                BACKUP_URL,
                || Ok(Some(destination.clone())),
                |_, _| true,
            )
            .unwrap()
    );
    let switched = lock(&heard).len();
    drop(release);
    backup.finish(|| {});

    assert_eq!(on_github(&dir, &bare), 1);
    let after = lock(&heard)[switched..].to_vec();
    assert!(!after.iter().any(fully_backed_up), "{after:?}");
    assert_eq!(backup.status().waiting, 1, "{:?}", backup.status());
}

fn rename_library(
    backup: &Backup,
    dir: &TempDir,
    git: &Git,
    name: &str,
    waiting: impl FnOnce(),
) -> Result<Outcome, String> {
    move_library(backup, dir, git, None, name, waiting)
}

fn move_library(
    backup: &Backup,
    dir: &TempDir,
    git: &Git,
    location: Option<&Path>,
    name: &str,
    waiting: impl FnOnce(),
) -> Result<Outcome, String> {
    let paths = crate::paths::Paths::trial(dir);
    let resolved = || paths.resolved_library();
    let shown = |path: &Path| path.display().to_string();
    let mover = Mover {
        settings: &dir.0,
        git,
        resolved: &resolved,
        shown: &shown,
    };
    backup.move_library(&mover, location, name, waiting)
}

#[test]
fn a_move_refused_before_backup_stops_leaves_the_library_and_backup_as_they_were() {
    let dir = TempDir::new();
    let (git, root, bare) = connected(&dir);
    let (_, backup, _) = start(&dir, git.clone(), timing(Duration::from_secs(3600)));
    wait_until("the first backup", || on_github(&dir, &bare) == 1);
    fs::create_dir(dir.0.join("Scripts")).unwrap();
    let journal = root.join(".git/tir-forward.json");
    for (name, journalled, refusal) in [
        (
            "Scripts",
            false,
            "Something in that folder is already called “Scripts”.",
        ),
        (
            "Drafts",
            true,
            "Tir is still bringing in work from GitHub. Try again once it has finished.",
        ),
    ] {
        if journalled {
            fs::write(&journal, "{}").unwrap();
        }
        let refused = rename_library(&backup, &dir, &git, name, || panic!("waited"));
        assert_eq!(refused, Err(refusal.into()));
        let _ = fs::remove_file(&journal);
        assert!(root.is_dir());
        assert!(!dir.0.join("library-move.json").exists());
        backup.write_settings(&dir.0, "{}\n").unwrap();
    }
    let away = TempDir::new();
    let on_a_stick = away.0.clone();
    let refused = on_another_drive(
        move |path| path == on_a_stick,
        || {
            move_library(&backup, &dir, &git, Some(&away.0), "Scripts", || {
                panic!("waited")
            })
        },
    );
    assert!(
        refused
            .as_ref()
            .is_err_and(|reason| reason.starts_with("That location is on another drive")),
        "{refused:?}"
    );
    assert!(root.is_dir());
    assert_eq!(away.names(), Vec::<String>::new());
    assert!(!dir.0.join("library-move.json").exists());
    edit(&root, &draft_fixture("Saved after the refusals", 1));
    backup.changed();
    assert_eq!(backup.now().unwrap().state, State::BackedUp);
    assert_eq!(on_github(&dir, &bare), 2);
    backup.finish(|| {});
    assert_eq!(
        rename_library(&backup, &dir, &git, "Drafts", || panic!("waited")),
        Err(CLOSING.into())
    );
    assert!(root.is_dir());
}

#[test]
fn a_move_waits_for_a_backup_being_opened_and_is_refused_once_it_opens() {
    let dir = TempDir::new();
    let (git, _, _) = populated_backup(&dir, false);
    let root = dir.0.join("Screenplays");
    fs::create_dir(&root).unwrap();
    fs::write(root.join(".gitignore"), IGNORE).unwrap();
    let (_, backup, _) = start(&dir, git.clone(), TIMING);
    assert_eq!(backup.connect(BACKUP_URL), Checked::Holds);
    let (asked, asking) = mpsc::channel();
    let (answer, answering) = mpsc::channel();
    thread::scope(|threads| {
        let opening = threads.spawn(|| {
            backup.open_existing(
                &dir.0,
                BACKUP_URL,
                || panic!("picker"),
                move |_, _| {
                    asked.send(()).unwrap();
                    answering.recv().unwrap()
                },
            )
        });
        asking.recv().unwrap();
        let moving =
            threads.spawn(|| rename_library(&backup, &dir, &git, "Scripts", || panic!("waited")));
        thread::sleep(Duration::from_millis(300));
        assert!(
            !moving.is_finished(),
            "the move must wait for the backup to open"
        );
        answer.send(true).unwrap();
        assert!(opening.join().unwrap().unwrap());
        assert_eq!(
            moving.join().unwrap(),
            Err("Tir is opening another library.".into())
        );
    });
    backup.finish(|| {});
    assert!(root.join("Salt Line/project.json").is_file());
    assert!(!dir.0.join("Scripts").exists());
    assert!(!dir.0.join("library-move.json").exists());
}

#[test]
fn a_backup_under_way_finishes_before_the_library_moves_and_none_starts_after() {
    let dir = TempDir::new();
    let (git, root, bare) = connected(&dir);
    let attempts = dir.0.join("pushes");
    let release = dir.0.join("release");
    receive_pack(
        &dir,
        Some(
            "echo push >> ../pushes; while [ ! -e ../release ]; do sleep 0.02; done; \
             exec git-receive-pack",
        ),
    );
    let (_, backup, _) = start(&dir, git.clone(), timing(Duration::from_secs(3600)));
    wait_until("the push under way", || attempts.exists());
    edit(
        &root,
        &draft_fixture("Saved while the push was under way", 1),
    );
    backup.changed();
    let waited = Mutex::new(false);
    thread::scope(|threads| {
        let moving = threads
            .spawn(|| rename_library(&backup, &dir, &git, "Scripts", || *lock(&waited) = true));
        wait_until("the dialog to wait for the backup", || *lock(&waited));
        assert!(root.is_dir());
        assert!(!dir.0.join("library-move.json").exists());
        fs::write(&release, "").unwrap();
        assert_eq!(moving.join().unwrap(), Ok(Outcome::Moved));
    });
    let moved = dir.0.join("Scripts");
    assert!(!root.exists());
    assert_eq!(on_github(&dir, &bare), 1);
    assert_eq!(git.subjects(&moved).len(), 1);
    assert_eq!(git.remote(&moved).unwrap().as_deref(), Some(BACKUP_URL));
    assert_eq!(
        backup.write_settings(&dir.0, "{}\n"),
        Err("Tir is moving the library.".into())
    );
    backup.finish(|| {});
    assert_eq!(fs::read_to_string(&attempts).unwrap().lines().count(), 1);
    assert!(!dir.0.join("library-move.json").exists());
}

#[test]
fn a_check_still_fetching_when_the_move_starts_pushes_nothing() {
    let dir = TempDir::new();
    let (git, root, bare) = connected(&dir);
    let fetching = dir.0.join("fetching");
    let release = dir.0.join("release");
    upload_pack(
        &dir,
        "touch ../fetching; while [ ! -e ../release ]; do sleep 0.02; done; exec git-upload-pack",
    );
    let (_, backup, _) = start(&dir, git.clone(), timing(Duration::from_secs(3600)));
    wait_until("the fetch under way", || fetching.exists());
    let waited = Mutex::new(false);
    thread::scope(|threads| {
        let moving = threads
            .spawn(|| rename_library(&backup, &dir, &git, "Scripts", || *lock(&waited) = true));
        wait_until("the dialog to wait for the backup", || *lock(&waited));
        fs::write(&release, "").unwrap();
        assert_eq!(moving.join().unwrap(), Ok(Outcome::Moved));
    });
    assert!(!root.exists());
    assert_eq!(on_github(&dir, &bare), 0);
    backup.finish(|| {});
    assert_eq!(on_github(&dir, &bare), 0);
}

struct Stopped {
    backup: Backup,
    heard: Heard,
    release: Sender<()>,
}

fn stopped_in_first_check(
    dir: &TempDir,
    git: Git,
    root: PathBuf,
    held: Option<Identity>,
) -> Stopped {
    let (worker_stopped, stopped) = mpsc::channel();
    let (release, worker_release) = mpsc::channel::<()>();
    let worker_release = Mutex::new(Some(worker_release));
    let heard = Arc::new(Mutex::new(Vec::new()));
    let published = heard.clone();
    let backup = Backup::start(
        Setup {
            library: library::Handle::new(Some(root), held),
            ..setup(dir, git)
        },
        anonymous(dir),
        move |status| {
            lock(&published).push(status.clone());
            if status.private
                && let Some(release) = lock(&worker_release).take()
                && worker_stopped.send(()).is_ok()
            {
                let _ = release.recv();
            }
        },
    );
    stopped
        .recv_timeout(Duration::from_secs(10))
        .expect("backup worker stopped");
    Stopped {
        backup,
        heard,
        release,
    }
}

#[test]
fn opening_backup_preserves_local_work_and_refuses_unsafe_folders() {
    let dir = TempDir::new();
    let (git, bare, _) = populated_backup(&dir, false);
    let root = library_in(&dir.0);
    let unrelated = root.join(".notes");
    fs::write(&unrelated, "keep this").unwrap();
    git.init(&root).unwrap();
    let destination = dir.0.join("From GitHub");
    fs::create_dir(&destination).unwrap();
    let (_, backup, _) = start(&dir, git.clone(), TIMING);
    assert_eq!(backup.connect(BACKUP_URL), Checked::Holds);
    let draft = root.join("Salt Line/drafts/First Draft.tir");
    let original = fs::read(&draft).unwrap();
    let inside = root.join("Salt Line");
    let occupied = dir.0.join("Occupied");
    fs::create_dir(&occupied).unwrap();
    fs::write(occupied.join("notes.txt"), "keep this").unwrap();
    let link = dir.0.join("Link");
    std::os::unix::fs::symlink(&destination, &link).unwrap();
    for refused in [&root, &inside, &dir.0, &occupied, &link] {
        assert!(
            backup
                .open_existing(
                    &dir.0,
                    BACKUP_URL,
                    || Ok(Some(refused.clone())),
                    |_, _| { panic!("confirmed an unsafe location") }
                )
                .is_err()
        );
    }
    assert!(
        !backup
            .open_existing(
                &dir.0,
                BACKUP_URL,
                || Ok(None),
                |_, _| panic!("confirmed after cancel")
            )
            .unwrap()
    );
    let came_late = destination.join(".notes");
    assert!(
        backup
            .open_existing(
                &dir.0,
                BACKUP_URL,
                || Ok(Some(destination.clone())),
                |_, _| {
                    fs::write(&came_late, "also keep this").unwrap();
                    true
                }
            )
            .is_err()
    );
    assert_eq!(fs::read_to_string(&came_late).unwrap(), "also keep this");
    fs::remove_file(came_late).unwrap();
    let settings_file = dir.0.join("settings.json");
    fs::create_dir(&settings_file).unwrap();
    assert!(
        backup
            .open_existing(
                &dir.0,
                BACKUP_URL,
                || Ok(Some(destination.clone())),
                |_, _| true
            )
            .is_err()
    );
    assert_eq!(fs::read_dir(&destination).unwrap().count(), 0);
    fs::remove_dir(&settings_file).unwrap();
    crate::settings::write(
        &dir.0,
        "{\"format\": \"tir-settings\", \"version\": 1, \"zoom\": 2, \"project\": \"Salt Line\"}\n",
    )
    .unwrap();
    assert!(
        backup
            .open_existing(
                &dir.0,
                BACKUP_URL,
                || Ok(Some(destination.clone())),
                |path, _| {
                    assert_eq!(path, destination);
                    true
                }
            )
            .unwrap()
    );
    assert!(
        backup
            .write_settings(&dir.0, "{\"format\": \"tir-settings\", \"version\": 1}\n")
            .is_err()
    );
    backup.finish(|| {});
    assert_eq!(fs::read_to_string(unrelated).unwrap(), "keep this");
    assert_eq!(fs::read(draft).unwrap(), original);
    assert_eq!(git.remote(&root).unwrap(), None);
    assert_eq!(
        git.remote(&destination).unwrap().as_deref(),
        Some(BACKUP_URL)
    );
    assert_eq!(
        crate::settings::configured_library(&dir.0).as_deref(),
        destination.to_str()
    );
    let text = crate::settings::read(&dir.0).unwrap().unwrap();
    let settings: serde_json::Value = serde_json::from_str(&text).unwrap();
    assert_eq!(settings["zoom"], 2);
    assert_eq!(settings.get("project"), None);
    assert_eq!(on_github(&dir, &bare), 1);
    assert_eq!(
        fs::read_to_string(occupied.join("notes.txt")).unwrap(),
        "keep this"
    );
    assert!(!staging_left(&dir));
}

#[test]
fn opening_backup_rejects_public_unreadable_and_failed_downloads() {
    let dir = TempDir::new();
    let (git, bare, _) = populated_backup(&dir, true);
    let root = dir.0.join("Screenplays");
    fs::create_dir(&root).unwrap();
    let (_, backup, _) = start(&dir, git.clone(), TIMING);
    let attempt = || {
        backup.open_existing(
            &dir.0,
            BACKUP_URL,
            || panic!("picker"),
            |_, _| panic!("confirmed a backup that cannot be opened"),
        )
    };
    assert!(attempt().unwrap_err().contains("public"));
    fs::remove_file(dir.0.join("public/mara/screenplays.git")).unwrap();
    let config = dir.0.join("gitconfig");
    let original = fs::read_to_string(&config).unwrap();
    fs::write(
        &config,
        format!("{original}\n[remote \"origin\"]\n    uploadpack = false\n"),
    )
    .unwrap();
    assert!(attempt().is_err());
    fs::write(config, original).unwrap();
    let other = laptop(&dir, &bare);
    push_files(&dir, &other, &[(FIRST, Some("not a draft"))]);
    assert!(attempt().unwrap_err().contains("damaged"));
    push_files(
        &dir,
        &other,
        &[(FIRST, Some(&draft_fixture("INT.", 1))), (SALT_JSON, None)],
    );
    assert!(
        attempt()
            .unwrap_err()
            .contains("missing the project record")
    );
    assert_eq!(fs::read_dir(root).unwrap().count(), 0);
    assert_eq!(on_github(&dir, &bare), 3);
    assert!(!staging_left(&dir));
    backup.finish(|| {});
}

const QUITTING: &str = "TIR_TEST_QUITTING";
const QUIT_AT: &str = "TIR_TEST_QUIT_AT";

#[test]
fn the_next_open_keeps_foreign_content_inside_an_abandoned_checkout() {
    if let Some(dir) = std::env::var_os(QUITTING) {
        quit_while_opening(PathBuf::from(dir));
    }
    for during_download in [false, true] {
        let dir = TempDir::new();
        populated_backup(&dir, false);
        let root = dir.0.join("Screenplays");
        fs::create_dir(&root).unwrap();
        if during_download {
            let config = dir.0.join("gitconfig");
            let mut text = fs::read_to_string(&config).unwrap();
            text.push_str(&format!(
                "[remote \"origin\"]\n\tuploadpack = \"for notes in '{}'/.tir-open-backup-*/library/.git; do if [ -d \\\"$notes\\\" ]; then echo keep this > \\\"$notes/notes.txt\\\"; fi; done; git-upload-pack\"\n",
                dir.0.display()
            ));
            fs::write(config, text).unwrap();
        }
        quit_at(
            &dir,
            "confirmation",
            "the_next_open_keeps_foreign_content_inside_an_abandoned_checkout",
        );
        let stages = staged_folders(&dir);
        assert_eq!(stages.len(), 1);
        let checkout = stages[0].join("library");
        let notes = checkout.join(".git/notes.txt");
        let draft = checkout.join("Salt Line/drafts/First Draft.tir");
        let original = fs::read(&draft).unwrap();
        if !during_download {
            fs::write(&notes, "keep this\n").unwrap();
        }
        assert_eq!(fs::read_to_string(&notes).unwrap(), "keep this\n");

        let destination = Destination::choose(&root, &dir.0, || panic!("picker"))
            .unwrap()
            .unwrap();
        drop(Staged::new(&destination).unwrap());

        assert_eq!(fs::read_to_string(notes).unwrap(), "keep this\n");
        assert_eq!(fs::read(draft).unwrap(), original);
    }
}

#[test]
fn the_next_open_removes_what_an_open_left_when_tir_quit() {
    if let Some(dir) = std::env::var_os(QUITTING) {
        quit_while_opening(PathBuf::from(dir));
    }
    for held in ["ls-remote", "fetch"] {
        let dir = TempDir::new();
        populated_backup(&dir, false);
        let root = dir.0.join("Screenplays");
        fs::create_dir(&root).unwrap();
        let (started, release) = (dir.0.join("started"), dir.0.join("release"));
        let (git_process, helper) = (dir.0.join("git-process"), dir.0.join("helper"));
        let config = dir.0.join("gitconfig");
        let mut slow_github = fs::read_to_string(&config).unwrap();
        slow_github.push_str(&format!(
            "[remote \"origin\"]\n\tuploadpack = \"if grep -qxzF {held} /proc/$PPID/cmdline; then echo $$ > '{helper}'; echo $PPID > '{git_process}'; touch '{started}'; until [ -e '{release}' ] || [ ! -d '{dir}' ]; do sleep 0.05; done; fi; git-upload-pack\"\n",
            helper = helper.display(),
            git_process = git_process.display(),
            started = started.display(),
            release = release.display(),
            dir = dir.0.display()
        ));
        fs::write(&config, slow_github).unwrap();
        fs::write(&release, "").unwrap();
        let test = "the_next_open_removes_what_an_open_left_when_tir_quit";
        quit_at(&dir, "confirmation", test);
        let confirming = staged_folders(&dir);
        fs::remove_file(&release).unwrap();
        fs::remove_file(&started).unwrap();
        quit_at(&dir, "download", test);
        let downloading: Vec<_> = staged_folders(&dir)
            .into_iter()
            .filter(|folder| !confirming.contains(folder))
            .collect();
        assert_eq!((confirming.len(), downloading.len()), (1, 1));
        let git_process = fs::read_to_string(&git_process).unwrap();
        let deadline = Instant::now() + Duration::from_secs(5);
        while running(git_process.trim()) {
            assert!(
                Instant::now() < deadline,
                "Git outlived the Tir that started it"
            );
            thread::sleep(Duration::from_millis(20));
        }
        let helper = fs::read_to_string(&helper).unwrap();
        assert!(
            running(helper.trim()),
            "the {held} helper left the barrier before its release"
        );

        let destination = Destination::choose(&root, &dir.0, || panic!("picker"))
            .unwrap()
            .unwrap();
        drop(Staged::new(&destination).unwrap());
        assert_eq!(staged_folders(&dir), downloading);
        fs::write(&release, "").unwrap();
        let deadline = Instant::now() + Duration::from_secs(10);
        while running(helper.trim()) {
            assert!(
                Instant::now() < deadline,
                "the {held} helper outlived its release"
            );
            thread::sleep(Duration::from_millis(20));
        }
        drop(Staged::new(&destination).unwrap());
        assert!(
            !staging_left(&dir),
            "the next open kept the download Tir left during {held}"
        );
        assert_eq!(fs::read_dir(&root).unwrap().count(), 0);
    }
}

fn quit_at(dir: &TempDir, at: &str, test: &str) {
    let quitting = std::process::Command::new(std::env::current_exe().unwrap())
        .args(["--exact", &format!("backup::tests::{test}"), "--quiet"])
        .env(QUITTING, &dir.0)
        .env(QUIT_AT, at)
        .output()
        .unwrap();
    assert!(
        quitting.status.success(),
        "the Tir quitting at the {at} failed: {}",
        String::from_utf8_lossy(&quitting.stdout)
    );
}

fn running(process: &str) -> bool {
    fs::read_to_string(format!("/proc/{process}/stat")).is_ok_and(|stat| {
        stat.rsplit_once(") ")
            .is_some_and(|(_, state)| !state.starts_with(['Z', 'X']))
    })
}

fn quit_while_opening(dir: PathBuf) -> ! {
    let dir = std::mem::ManuallyDrop::new(TempDir(dir));
    let at = std::env::var(QUIT_AT).unwrap();
    let (_, backup, _) = start(&dir, sandboxed(&dir), TIMING);
    if at == "download" {
        let started = dir.0.join("started");
        thread::spawn(move || {
            while !started.exists() {
                thread::sleep(Duration::from_millis(10));
            }
            std::process::exit(0)
        });
    }
    let opened = backup.open_existing(
        &dir.0,
        BACKUP_URL,
        || panic!("picker"),
        |_, _| {
            assert_eq!(at, "confirmation");
            std::process::exit(0)
        },
    );
    panic!("the open ended before Tir quit: {opened:?}")
}

fn staging_left(dir: &TempDir) -> bool {
    !staged_folders(dir).is_empty()
}

fn staged_folders(dir: &TempDir) -> Vec<PathBuf> {
    entries_starting_with(&dir.0, ".tir-open-backup-")
}

fn populated_backup(dir: &TempDir, public: bool) -> (Git, PathBuf, String) {
    github_with(dir, &[("screenplays", public)]);
    let (git, source) = recorded_in(dir, &dir.0.join("source"));
    let bare = dir.0.join("remotes/mara/screenplays.git");
    elsewhere(
        dir,
        &source,
        &["push", "-q", bare.to_str().unwrap(), BRANCH],
    );
    let tip = git.head(&source).unwrap().unwrap();
    (git, bare, tip)
}

#[test]
fn connects_the_repository_a_library_was_cloned_from() {
    let dir = TempDir::new();
    github_with(&dir, &[("screenplays", false)]);
    let (git, root) = recorded(&dir);
    let (_, backup, _) = start(&dir, git.clone(), TIMING);
    assert_eq!(
        backup.connect("git@github.com:mara/screenplays.git"),
        Checked::Connected
    );
    let bare = dir.0.join("remotes/mara/screenplays.git");
    wait_until("the first backup", || on_github(&dir, &bare) == 1);
    assert_eq!(
        backup.connect("git@github.com:mara/screenplays.git"),
        Checked::Connected
    );
    assert_eq!(
        git.remote(&root).unwrap().as_deref(),
        Some("git@github.com:mara/screenplays.git")
    );
    backup.finish(|| {});
}

#[test]
fn tells_why_a_library_cannot_reconnect_its_own_backup() {
    let dir = TempDir::new();
    github_with(&dir, &[("screenplays", false)]);
    let (git, root) = recorded(&dir);
    let (_, backup, _) = start(&dir, git, TIMING);
    assert_eq!(backup.connect(BACKUP_URL), Checked::Connected);
    let bare = dir.0.join("remotes/mara/screenplays.git");
    wait_until("the first backup", || on_github(&dir, &bare) == 1);
    fs::write(root.join("notes.txt"), "keep this").unwrap();
    assert!(matches!(
        backup.connect(BACKUP_URL),
        Checked::Problem { reason } if reason.contains("“notes.txt”")
    ));
    backup.finish(|| {});
}

#[test]
fn moves_backup_to_another_repository() {
    let dir = TempDir::new();
    github_with(&dir, &[("old", false), ("new", false)]);
    let (git, _) = recorded(&dir);
    let (_, backup, _) = start(&dir, git.clone(), TIMING);
    assert_eq!(
        backup.connect("git@github.com:mara/old.git"),
        Checked::Connected
    );
    let old = dir.0.join("remotes/mara/old.git");
    wait_until("the first backup", || on_github(&dir, &old) == 1);
    assert_eq!(
        backup.connect("git@github.com:mara/new.git"),
        Checked::Connected
    );
    let new = dir.0.join("remotes/mara/new.git");
    wait_until("the backup to the new one", || on_github(&dir, &new) == 1);
    wait_until("the status", || {
        backup.status().state == State::BackedUp && backup.status().waiting == 0
    });
    assert_eq!(
        backup.status().remote.as_deref(),
        Some("git@github.com:mara/new.git")
    );
    backup.finish(|| {});
}

#[test]
fn connects_nothing_without_git() {
    let dir = TempDir::new();
    github_with(&dir, &[("screenplays", false)]);
    let (_, backup, _) = start(&dir, missing(&dir), TIMING);
    assert_eq!(
        backup.connect("git@github.com:mara/screenplays.git"),
        Checked::Problem {
            reason: "Tir could not find git on this machine, so it cannot back up the library."
                .into()
        }
    );
    backup.finish(|| {});
}

type Heard = Arc<Mutex<Vec<Status>>>;

fn start(dir: &TempDir, git: Git, timing: Timing) -> (PathBuf, Backup, Heard) {
    let setup = Setup {
        timing,
        ..setup(dir, git)
    };
    let root = setup.library.root().unwrap().to_path_buf();
    if !root.exists() {
        library_in(&dir.0);
    }
    let heard = Arc::new(Mutex::new(Vec::new()));
    let published = heard.clone();
    let backup = Backup::start(setup, anonymous(dir), move |status| {
        lock(&published).push(status.clone())
    });
    (root, backup, heard)
}

#[test]
fn names_the_git_operation_under_way() {
    let dir = TempDir::new();
    let (git, root) = recorded(&dir);
    for (marker, sentence) in [
        ("SQUASH_MSG", "A git squash merge is under way"),
        ("rebase-apply", "A git rebase is under way"),
        ("CHERRY_PICK_HEAD", "A git cherry-pick is under way"),
        ("REVERT_HEAD", "A git revert is under way"),
    ] {
        let marker = root.join(".git").join(marker);
        fs::write(&marker, "").unwrap();
        let problem = usable(&git, &root).unwrap_err();
        assert!(problem.starts_with(sentence), "{problem}");
        fs::remove_file(&marker).unwrap();
    }
}

fn connected(dir: &TempDir) -> (Git, PathBuf, PathBuf) {
    github_with(dir, &[("screenplays", false)]);
    let (git, root) = recorded(dir);
    let bare = dir.0.join("remotes/mara/screenplays.git");
    git.add_remote(&root, BACKUP_URL);
    (git, root, bare)
}

fn on_github(dir: &TempDir, bare: &Path) -> usize {
    elsewhere(dir, bare, &["rev-list", "--count", "--all"])
        .parse()
        .unwrap()
}

fn fully_backed_up(status: &Status) -> bool {
    status.state == State::BackedUp && !status.pending && status.waiting == 0
}

#[test]
fn records_changes_once_the_library_has_been_quiet() {
    let dir = TempDir::new();
    let (git, _) = recorded(&dir);
    let quiet = Duration::from_millis(1500);
    let (root, backup, _) = start(&dir, git.clone(), timing(quiet));
    edit(&root, "{\"one\":1}\n");
    backup.changed();
    thread::sleep(Duration::from_millis(500));
    edit(&root, "{\"two\":2}\n");
    backup.changed();
    let last = Instant::now();
    thread::sleep(Duration::from_millis(500));
    assert_eq!(git.subjects(&root).len(), 1);
    let came = wait_until("the commit", || git.subjects(&root).len() == 2);
    assert!(came - last >= quiet);
    assert!(!git.changed(&root).unwrap());
    assert_eq!(backup.status().state, State::Off);
    assert_eq!(backup.status().remote, None);
    backup.finish(|| {});
}

#[test]
fn records_what_is_left_on_closing() {
    let dir = TempDir::new();
    let (git, _) = recorded(&dir);
    let (root, backup, heard) = start(&dir, git.clone(), TIMING);
    edit(&root, "{\"closing\":1}\n");
    backup.changed();
    backup.finish(|| {});
    assert_eq!(git.subjects(&root).len(), 2);
    assert!(!git.changed(&root).unwrap());
    assert!(lock(&heard).is_empty());
    backup.changed();
    let mut called = false;
    backup.finish(|| called = true);
    assert!(called);
}

#[test]
fn a_stopped_backup_lets_go_of_its_publisher() {
    let dir = TempDir::new();
    let (git, _) = recorded(&dir);
    let app = Arc::new(());
    let held_by_publisher = app.clone();
    let backup = Backup::start(setup(&dir, git), anonymous(&dir), move |_| {
        let _ = &held_by_publisher;
    });
    backup.finish(|| {});
    wait_until("the publisher's release", || Arc::strong_count(&app) == 1);
    drop(backup);
}

#[test]
fn records_at_launch_what_changed_while_tir_was_closed() {
    let dir = TempDir::new();
    let (git, root) = recorded(&dir);
    edit(&root, "{\"while closed\":1}\n");
    let (_, backup, _) = start(&dir, git.clone(), timing(Duration::from_millis(100)));
    wait_until("the commit", || git.subjects(&root).len() == 2);
    backup.finish(|| {});
}

#[test]
fn makes_the_library_a_repository() {
    let dir = TempDir::new();
    let git = sandboxed(&dir);
    let (root, backup, _) = start(&dir, git.clone(), TIMING);
    assert!(!root.join(".git").exists());
    backup.finish(|| {});
    assert_eq!(git.subjects(&root), ["Back up Salt Line"]);
    assert!(git.committed(&root).contains(&".gitignore".to_string()));
}

#[test]
fn makes_no_repository_of_a_folder_holding_more_than_tirs_files() {
    let dir = TempDir::new();
    let git = sandboxed(&dir);
    let root = library_in(&dir.0);
    fs::write(root.join("taxes.ods"), "").unwrap();
    let (_, backup, heard) = start(&dir, git, TIMING);
    backup.finish(|| {});
    assert!(!root.join(".git").exists());
    let problem = backup.status().problem.unwrap();
    assert!(problem.starts_with("Tir backs up only a library of its own, and “taxes.ods”"));
    assert_eq!(lock(&heard).len(), 1);
}

#[test]
fn makes_no_repository_of_a_library_with_nothing_in_it_yet() {
    let dir = TempDir::new();
    let git = sandboxed(&dir);
    let root = dir.0.join("Screenplays");
    fs::create_dir_all(root.join(".creating.7-0.tmp")).unwrap();
    let (_, backup, heard) = start(&dir, git.clone(), timing(Duration::from_millis(50)));
    backup.changed();
    thread::sleep(Duration::from_millis(300));
    backup.now();
    backup.finish(|| {});
    assert_eq!(names_in(&root), [".creating.7-0.tmp"]);
    assert_eq!(backup.status(), Status::default());
    assert!(lock(&heard).is_empty());
    library_in(&dir.0);
    let (_, backup, _) = start(&dir, git.clone(), TIMING);
    backup.finish(|| {});
    assert_eq!(git.subjects(&root), ["Back up Salt Line"]);
}

#[test]
fn a_library_of_hidden_entries_is_untouched_but_one_holding_a_repository_is_not() {
    let dir = TempDir::new();
    let root = dir.0.join("Screenplays");
    assert!(untouched(&root));
    fs::create_dir_all(root.join(".creating.7-0.tmp")).unwrap();
    assert!(untouched(&root));
    fs::create_dir(root.join(".git")).unwrap();
    assert!(!untouched(&root));
}

#[test]
fn reports_a_missing_git_and_carries_on() {
    let dir = TempDir::new();
    let (_, backup, heard) = start(&dir, missing(&dir), TIMING);
    backup.changed();
    backup.now();
    backup.now();
    backup.finish(|| {});
    assert_eq!(
        backup.status().problem.as_deref(),
        Some("Tir could not find git on this machine, so it cannot back up the library.")
    );
    assert_eq!(lock(&heard).len(), 1);
}

#[test]
fn reports_a_damaged_repository() {
    let dir = TempDir::new();
    let (git, root, _) = connected(&dir);
    assert_eq!(
        git.push(&root, BRANCH, git::transfer::NETWORK),
        Ok(Pushed::Done)
    );
    fs::remove_file(root.join(".git/HEAD")).unwrap();
    let (_, backup, heard) = start(&dir, git, TIMING);
    backup.finish(|| {});
    let problem = backup.status().problem.unwrap();
    assert!(
        problem
            .starts_with("Tir could not read the library's git repository. Not a git repository"),
        "{problem}"
    );
    assert_eq!(
        backup.coverage("Salt Line", Some("First Draft.tir")),
        Coverage::Unknown
    );
    assert_eq!(lock(&heard).len(), 1);
}

#[test]
fn tells_how_much_of_a_project_or_one_of_its_drafts_github_holds() {
    let dir = TempDir::new();
    let (_, root, _, backup) = backed_up(&dir);
    fs::write(root.join("Salt Line/drafts/Rewrite.tir"), "{\"new\":1}\n").unwrap();
    assert_eq!(
        [
            backup.coverage("Salt Line", None),
            backup.coverage("Salt Line", Some("First Draft.tir")),
            backup.coverage("Salt Line", Some("Rewrite.tir")),
        ],
        [Coverage::Older, Coverage::All, Coverage::None]
    );
    backup.finish(|| {});
}

#[test]
fn reads_git_for_any_one_visible_entry_and_answers_unknown_otherwise() {
    let dir = TempDir::new();
    let (git, _) = recorded(&dir);
    let (_, backup, _) = start(&dir, git, timing(Duration::from_secs(3600)));
    for (folder, draft) in [
        ("", None),
        (".git", None),
        ("Salt Line/drafts", None),
        ("Salt Line", Some("")),
        ("Salt Line", Some(".First Draft.tir")),
        ("Salt Line", Some("drafts/First Draft.tir")),
    ] {
        assert_eq!(
            backup.coverage(folder, draft),
            Coverage::Unknown,
            "{folder:?} {draft:?}"
        );
    }
    for (folder, draft) in [
        ("Salt Line", None),
        ("Salt Line", Some("First Draft.tir")),
        ("Salt\\Line", None),
        ("Salt Line", Some("First\\Draft.tir")),
    ] {
        assert_eq!(
            backup.coverage(folder, draft),
            Coverage::None,
            "{folder:?} {draft:?}"
        );
    }
    backup.finish(|| {});
}

#[test]
fn records_nothing_on_a_detached_head_or_during_a_merge_until_it_is_over() {
    let dir = TempDir::new();
    let (git, root) = recorded(&dir);
    git.detach_head(&root);
    edit(&root, "{\"detached\":1}\n");
    let (_, backup, heard) = start(&dir, git.clone(), timing(Duration::from_millis(100)));
    let problem = |part: &'static str| {
        let backup = &backup;
        move || {
            backup
                .status()
                .problem
                .is_some_and(|problem| problem.contains(part))
        }
    };
    wait_until("the detached HEAD", problem("not on a branch"));
    git.check_out_branch(&root);
    let head = git.head_id(&root);
    fs::write(root.join(".git/MERGE_HEAD"), format!("{head}\n")).unwrap();
    backup.changed();
    wait_until("the merge", problem("A git merge is under way"));
    assert_eq!(git.subjects(&root).len(), 1);
    fs::remove_file(root.join(".git/MERGE_HEAD")).unwrap();
    backup.changed();
    wait_until("the commit", || git.subjects(&root).len() == 2);
    backup.finish(|| {});
    let cleared = Status {
        version: backup.status().version,
        ..Status::default()
    };
    assert_eq!(backup.status(), cleared);
    assert_eq!(lock(&heard).last(), Some(&cleared));
}

#[test]
fn pushes_what_waited_once_a_problem_is_mended_with_no_change_after() {
    let dir = TempDir::new();
    let (git, root, bare) = connected(&dir);
    git.detach_head(&root);
    let (_, backup, _) = start(&dir, git.clone(), timing(Duration::from_millis(100)));
    wait_until("the detached HEAD", || backup.status().problem.is_some());
    assert_eq!(on_github(&dir, &bare), 0);
    git.check_out_branch(&root);
    wait_until("the push", || on_github(&dir, &bare) == 1);
    wait_until("the status", || backup.status().state == State::BackedUp);
    assert_eq!(backup.status().problem, None);
    backup.finish(|| {});
}

#[test]
fn names_a_refused_git_setting_and_backs_up_with_the_one_early_builds_left() {
    let dir = TempDir::new();
    let (git, root, bare) = connected(&dir);
    elsewhere(&dir, &root, &["config", "core.hooksPath", "/nonexistent"]);
    let (_, backup, _) = start(&dir, git.clone(), timing(Duration::from_millis(100)));
    wait_until("the refusal", || backup.status().problem.is_some());
    assert_eq!(
        backup.status().problem,
        Some(format!(
            "The library's Git configuration has a setting Tir does not allow, \
             core.hookspath. Remove it from {} to resume backup.",
            root.join(".git/config").display()
        ))
    );
    assert_eq!(on_github(&dir, &bare), 0);
    elsewhere(&dir, &root, &["config", "--unset", "core.hooksPath"]);
    elsewhere(&dir, &root, &["config", "tir.private", "true"]);
    wait_until("the push", || on_github(&dir, &bare) == 1);
    wait_until("the status", || backup.status().state == State::BackedUp);
    assert_eq!(backup.status().problem, None);
    backup.finish(|| {});
}

#[test]
fn records_nothing_of_a_repository_holding_more_than_tirs_files() {
    let dir = TempDir::new();
    let git = sandboxed(&dir);
    let root = library_in(&dir.0);
    fs::write(root.join("taxes.ods"), "").unwrap();
    elsewhere(&dir, &root, &["init", "-q"]);
    let (_, backup, _) = start(&dir, git.clone(), timing(Duration::from_millis(100)));
    wait_until("the problem", || backup.status().problem.is_some());
    backup.changed();
    backup.finish(|| {});
    assert!(git.subjects(&root).is_empty());
    assert!(!root.join(".gitignore").exists());
    assert!(
        backup
            .status()
            .problem
            .unwrap()
            .starts_with("Tir backs up only a library of its own, and “taxes.ods”")
    );
}

#[test]
fn gives_a_repository_without_one_tirs_gitignore() {
    let dir = TempDir::new();
    let git = sandboxed(&dir);
    let root = library_in(&dir.0);
    elsewhere(&dir, &root, &["init", "-q", "--initial-branch", BRANCH]);
    fs::write(root.join("Salt Line/drafts/First Draft.tir.9-0.tmp"), "{").unwrap();
    fs::write(root.join("Salt Line/research.pdf"), "%PDF").unwrap();
    let (_, backup, _) = start(&dir, git.clone(), TIMING);
    backup.finish(|| {});
    assert_eq!(
        git.committed(&root),
        [
            ".gitignore",
            "Salt Line/drafts/First Draft.fountain",
            "Salt Line/drafts/First Draft.tir",
            "Salt Line/project.json",
        ]
    );
}

#[test]
fn reports_a_library_it_cannot_find() {
    let dir = TempDir::new();
    let backup = Backup::start(
        Setup {
            library: library::Handle::new(None, None),
            ..setup(&dir, sandboxed(&dir))
        },
        anonymous(&dir),
        |_| {},
    );
    backup.now();
    backup.finish(|| {});
    assert_eq!(
        backup.status().problem.as_deref(),
        Some("Tir could not find the home folder, where the library is.")
    );
}

#[test]
fn waits_for_the_library_command_under_way() {
    let dir = TempDir::new();
    let (git, root) = recorded(&dir);
    let setup = setup(&dir, git.clone());
    let library = setup.library.clone();
    let backup = Backup::start(setup, anonymous(&dir), |_| {});
    let command = library.one_at_a_time();
    edit(&root, "{\"saving\":1}\n");
    let closing = thread::spawn(move || backup.finish(|| {}));
    thread::sleep(Duration::from_millis(300));
    assert_eq!(git.subjects(&root).len(), 1);
    drop(command);
    closing.join().unwrap();
    assert_eq!(git.subjects(&root).len(), 2);
}

#[test]
fn records_and_pushes_nothing_from_a_folder_put_in_place_of_the_library() {
    let dir = TempDir::new();
    let (git, root, bare) = connected(&dir);
    let held = Identity::of(&fs::metadata(&root).unwrap());
    let backup = Backup::start(
        Setup {
            library: library::Handle::new(Some(root.clone()), Some(held)),
            ..setup(&dir, git.clone())
        },
        anonymous(&dir),
        |_| {},
    );
    wait_until("the first backup to finish", || {
        fully_backed_up(&backup.status())
    });
    fs::rename(&root, dir.0.join("Screenplays.old")).unwrap();
    library_in(&dir.0);
    edit(&root, "{\"elsewhere\":1}\n");
    backup.changed();
    let status = backup.now().unwrap();
    assert!(
        status
            .problem
            .as_deref()
            .is_some_and(|problem| problem.contains("is not the one Tir opened")),
        "{status:?}"
    );
    assert_eq!(
        backup.connect(BACKUP_URL),
        Checked::Problem {
            reason: status.problem.unwrap()
        }
    );
    backup.finish(|| {});
    assert!(!root.join(".git").exists());
    assert_eq!(on_github(&dir, &bare), 1);
}

#[test]
fn pushes_what_waits_at_launch_and_each_commit_after() {
    let dir = TempDir::new();
    let (git, root, bare) = connected(&dir);
    let (_, backup, heard) = start(&dir, git.clone(), timing(Duration::from_millis(200)));
    wait_until("the first push", || on_github(&dir, &bare) == 1);
    wait_until("the status", || backup.status().state == State::BackedUp);
    let status = backup.status();
    assert_eq!(status.remote.as_deref(), Some(BACKUP_URL));
    assert_eq!(status.waiting, 0);
    assert!(status.backed_up.is_some());
    edit(&root, &draft_fixture("Another version", 1));
    backup.changed();
    wait_until("the second push", || on_github(&dir, &bare) == 2);
    wait_until("the status", || {
        backup.status().state == State::BackedUp && backup.status().waiting == 0
    });
    assert!(
        lock(&heard)
            .iter()
            .any(|status| status.state == State::Pushing)
    );
    backup.finish(|| {});
}

#[test]
fn is_not_backed_up_while_githubs_snapshot_lacks_a_draft_its_project_names() {
    let dir = TempDir::new();
    let (_, root, bare, backup) = backed_up(&dir);
    leave_a_draft_out_of_backup(&root);
    backup.changed();
    let status = backup.now().unwrap();
    assert_eq!(on_github(&dir, &bare), 2);
    assert_eq!(status.state, State::Failing);
    assert_eq!(
        status.reason.as_deref(),
        Some(
            "GitHub's copy of “Salt Line” lacks its draft “Rewrite” \
             (Salt Line/drafts/Rewrite.tir), so that draft could not be restored from \
             GitHub. Make sure the library's .gitignore does not leave it out."
        )
    );
    assert_eq!(backup.now().unwrap().state, State::Failing);
    fs::write(root.join(".gitignore"), IGNORE).unwrap();
    let status = backup.now().unwrap();
    assert_eq!(status.state, State::BackedUp);
    assert_eq!(status.reason, None);
    assert_eq!(on_github(&dir, &bare), 3);
    backup.finish(|| {});
}

fn leave_a_draft_out_of_backup(root: &Path) {
    let mut project = manifest_by_path(&["First Draft.tir", "Rewrite.tir"]);
    project["activeDraft"] = "Rewrite.tir".into();
    fs::write(root.join(SALT_JSON), format!("{project}\n")).unwrap();
    fs::write(
        root.join("Salt Line/drafts/Rewrite.tir"),
        draft_fixture("Rewrite", 1),
    )
    .unwrap();
    fs::write(root.join("Salt Line/drafts/Rewrite.fountain"), "INT.\n").unwrap();
    fs::write(root.join(".gitignore"), format!("{IGNORE}Rewrite.*\n")).unwrap();
}

#[test]
fn records_again_by_itself_once_githubs_snapshot_lacked_a_draft() {
    let dir = TempDir::new();
    let BackedUp {
        root, bare, backup, ..
    } = backed_up_with(&dir, sandboxed(&dir), timing(Duration::from_millis(200)));
    leave_a_draft_out_of_backup(&root);
    assert_eq!(backup.now().unwrap().state, State::Failing);
    fs::write(root.join(".gitignore"), IGNORE).unwrap();
    wait_until("the whole backup", || {
        backup.status().state == State::BackedUp
    });
    assert_eq!(on_github(&dir, &bare), 3);
    backup.finish(|| {});
}

#[test]
fn backs_up_now_without_waiting_for_quiet() {
    let dir = TempDir::new();
    let (git, root, bare, backup) = backed_up(&dir);
    edit(&root, &draft_fixture("Saved now", 1));
    backup.changed();
    backup.now();
    wait_until("the push", || on_github(&dir, &bare) == 2);
    assert_eq!(git.subjects(&root).len(), 2);
    backup.finish(|| {});
}

#[test]
fn keeps_commits_while_github_cannot_be_reached_and_pushes_them_once_it_can() {
    let dir = TempDir::new();
    let git = sandboxed(&dir);
    let timing = Timing {
        network_limit: Duration::from_secs(1),
        ..timing(Duration::from_secs(3600))
    };
    let BackedUp {
        root, bare, backup, ..
    } = backed_up_with(&dir, git.clone(), timing);
    receive_pack(&dir, Some("sleep 5; git-receive-pack"));
    edit(&root, &draft_fixture("Saved offline", 1));
    backup.now();
    wait_until("offline", || backup.status().state == State::Offline);
    let status = backup.status();
    assert_eq!(status.waiting, 1);
    assert_eq!(
        status.reason.as_deref(),
        Some("Git took too long to answer, so Tir stopped it.")
    );
    assert_eq!(git.subjects(&root).len(), 2);
    let away = dir.0.join("away.git");
    fs::rename(&bare, &away).unwrap();
    receive_pack(&dir, None);
    wait_until("the refusal", || backup.status().state == State::Failing);
    assert!(
        backup
            .status()
            .reason
            .unwrap()
            .contains("does not appear to be a git repository")
    );
    fs::rename(&away, &bare).unwrap();
    wait_until("the push", || on_github(&dir, &bare) == 2);
    wait_until("the status", || backup.status().state == State::BackedUp);
    assert_eq!(backup.status().waiting, 0);
    assert_eq!(backup.status().reason, None);
    backup.finish(|| {});
}

fn push_from_the_laptop(dir: &TempDir, bare: &Path) {
    push_files(
        dir,
        &laptop(dir, bare),
        &[("dictionary.txt", Some("Tomás\n"))],
    );
}

fn pull_in_a_terminal(dir: &TempDir, root: &Path) {
    elsewhere(
        dir,
        root,
        &["pull", "-q", "--no-rebase", "--no-edit", REMOTE, BRANCH],
    );
}

#[test]
fn says_both_have_commits_and_merges_nothing_by_itself() {
    let dir = TempDir::new();
    let git = sandboxed(&dir);
    let BackedUp {
        root, bare, backup, ..
    } = backed_up_with(&dir, git.clone(), timing(Duration::from_millis(200)));
    push_from_the_laptop(&dir, &bare);
    edit(&root, &draft_fixture("First desktop edit", 1));
    backup.now();
    wait_until("the divergence", || {
        backup.status().state == State::Diverged
    });
    let paused_at = git.head_id(&root);
    edit(&root, &draft_fixture("Second desktop edit", 1));
    backup.changed();
    wait_until("the commit", || git.subjects(&root).len() == 3);
    backup.now();
    assert_eq!(on_github(&dir, &bare), 2);
    assert_eq!(backup.status().state, State::Diverged);
    assert!(!root.join("dictionary.txt").exists());
    assert_eq!(
        fs::read_to_string(root.join("Salt Line/drafts/First Draft.tir")).unwrap(),
        draft_fixture("Second desktop edit", 1)
    );
    assert_eq!(elsewhere(&dir, &root, &["rev-parse", "HEAD~1"]), paused_at);
    assert_eq!(git.subjects(&root).len(), 3);
    pull_in_a_terminal(&dir, &root);
    backup.now();
    wait_until("the push", || {
        elsewhere(&dir, &bare, &["rev-parse", BRANCH]) == git.head_id(&root)
    });
    wait_until("the status", || backup.status().state == State::BackedUp);
    assert_eq!(backup.status().waiting, 0);
    assert!(backup.status().incoming.is_empty());
    backup.finish(|| {});
}

#[test]
fn pauses_at_launch_when_github_has_moved_on() {
    let dir = TempDir::new();
    let (git, root, bare) = connected(&dir);
    git.push(&root, BRANCH, NETWORK).unwrap();
    push_from_the_laptop(&dir, &bare);
    let newer = draft_fixture("Newer draft on the laptop", sync::format::DRAFT_VERSION + 1);
    push_files(&dir, &laptop(&dir, &bare), &[(FIRST, Some(&newer))]);
    let (_, backup, _) = start(&dir, git.clone(), timing(Duration::from_secs(3600)));
    wait_until("the pause", || backup.status().state == State::Paused);
    assert_eq!(
        backup.status().incoming,
        ["Salt Line/drafts/First Draft.tir"]
    );
    assert_eq!(git.subjects(&root).len(), 1);
    assert!(!root.join("dictionary.txt").exists());
    backup.now();
    let away = dir.0.join("away.git");
    fs::rename(&bare, &away).unwrap();
    let status = backup.now().unwrap();
    assert_eq!(status.state, State::Paused);
    assert!(status.reason.is_some());
    fs::rename(away, &bare).unwrap();
    assert_eq!(backup.status().state, State::Paused);
    assert_eq!(on_github(&dir, &bare), 3);
    backup.finish(|| {});
}

#[test]
fn a_resume_whose_push_fails_tries_again_by_itself() {
    let dir = TempDir::new();
    let (git, root, bare, backup) = backed_up(&dir);
    push_from_the_laptop(&dir, &bare);
    edit(&root, &draft_fixture("On the desktop", 1));
    backup.now();
    wait_until("the divergence", || {
        backup.status().state == State::Diverged
    });
    pull_in_a_terminal(&dir, &root);
    receive_pack(&dir, Some(OFFLINE));
    let status = backup.now().unwrap();
    assert_eq!(status.state, State::Offline, "{status:?}");
    assert_eq!(status.waiting, 2);
    receive_pack(&dir, None);
    wait_until("the push", || {
        elsewhere(&dir, &bare, &["rev-parse", BRANCH]) == git.head_id(&root)
    });
    wait_until("the status", || backup.status().state == State::BackedUp);
    backup.finish(|| {});
}

fn backed_up(dir: &TempDir) -> (Git, PathBuf, PathBuf, Backup) {
    let git = sandboxed(dir);
    let BackedUp {
        root, bare, backup, ..
    } = backed_up_with(dir, git.clone(), timing(Duration::from_secs(3600)));
    (git, root, bare, backup)
}

struct BackedUp {
    root: PathBuf,
    bare: PathBuf,
    backup: Backup,
    heard: Heard,
}

fn backed_up_with(dir: &TempDir, git: Git, timing: Timing) -> BackedUp {
    let (_, root, bare) = connected(dir);
    let (_, backup, heard) = start(dir, git, timing);
    wait_until("the first push", || on_github(dir, &bare) == 1);
    wait_until("the status", || fully_backed_up(&backup.status()));
    BackedUp {
        root,
        bare,
        backup,
        heard,
    }
}

const FIRST: &str = "Salt Line/drafts/First Draft.tir";

#[test]
fn brings_in_what_github_has_when_it_is_simply_ahead() {
    let dir = TempDir::new();
    let (git, root, bare, backup) = backed_up(&dir);
    let laptop = laptop(&dir, &bare);
    let edited = draft_fixture("from the laptop", 1);
    let tide = project_fixture("Tide Line", sync::format::PROJECT_VERSION);
    push_files(
        &dir,
        &laptop,
        &[
            (FIRST, Some(&edited)),
            ("Tide Line/project.json", Some(&tide)),
            (
                "Tide Line/drafts/First Draft.tir",
                Some(&draft_fixture("tide", 1)),
            ),
            ("Tide Line/drafts/First Draft.fountain", Some("EXT. TIDE\n")),
            ("dictionary.txt", Some("Tomás\n")),
        ],
    );
    let status = backup.now().unwrap();
    assert_eq!(status.state, State::Behind, "{status:?}");
    assert_eq!(status.incoming, [FIRST, "Tide Line/drafts/First Draft.tir"]);
    assert_eq!(status.refused, None);
    let BroughtIn::Updated { changes, .. } = backup.bring_in(&Keep::Nothing) else {
        panic!("nothing brought in");
    };
    let paths: Vec<_> = changes.iter().map(|change| change.path.as_str()).collect();
    assert_eq!(
        paths,
        [
            FIRST,
            "Tide Line/drafts/First Draft.fountain",
            "Tide Line/drafts/First Draft.tir",
            "Tide Line/project.json",
            "dictionary.txt",
        ]
    );
    assert!(changes[0].before.is_some() && changes[0].after.is_some());
    assert!(changes[1].before.is_none() && changes[1].after.is_some());
    assert_eq!(fs::read_to_string(root.join(FIRST)).unwrap(), edited);
    assert_eq!(
        fs::read_to_string(root.join("Tide Line/project.json")).unwrap(),
        tide
    );
    assert_eq!(
        fs::read_to_string(root.join("dictionary.txt")).unwrap(),
        "Tomás\n"
    );
    assert_eq!(
        git.head_id(&root),
        elsewhere(&dir, &laptop, &["rev-parse", "HEAD"])
    );
    assert!(!git.changed(&root).unwrap());
    assert!(git.staged(&root).is_empty());
    wait_until("the status", || {
        let status = backup.status();
        status.state == State::BackedUp && status.waiting == 0 && status.incoming.is_empty()
    });
    assert_eq!(backup.bring_in(&Keep::Nothing), BroughtIn::UpToDate);
    backup.finish(|| {});
}

#[test]
fn deletes_what_github_deleted_with_the_folders_it_leaves_empty() {
    let dir = TempDir::new();
    let (_, root, bare, backup) = backed_up(&dir);
    let laptop = laptop(&dir, &bare);
    push_files(
        &dir,
        &laptop,
        &[
            ("Salt Line", None),
            (
                "Tide Line/project.json",
                Some(&project_fixture("Tide Line", 1)),
            ),
            (
                "Tide Line/drafts/First Draft.tir",
                Some(&draft_fixture("tide", 1)),
            ),
        ],
    );
    backup.now();
    assert!(matches!(
        backup.bring_in(&Keep::Nothing),
        BroughtIn::Updated { .. }
    ));
    assert!(!root.join("Salt Line").exists());
    assert!(root.join("Tide Line/drafts/First Draft.tir").is_file());
    backup.finish(|| {});
}

#[test]
fn holds_everything_back_when_github_changed_the_draft_kept_on_screen() {
    let dir = TempDir::new();
    let (git, root, bare, backup) = backed_up(&dir);
    let was = git.head_id(&root);
    let laptop = laptop(&dir, &bare);
    push_files(
        &dir,
        &laptop,
        &[
            (FIRST, Some(&draft_fixture("laptop", 1))),
            ("dictionary.txt", Some("Tomás\n")),
        ],
    );
    backup.now();
    assert_eq!(
        backup.bring_in(&Keep::Draft { path: FIRST.into() }),
        BroughtIn::Held
    );
    assert_eq!(
        fs::read_to_string(root.join(FIRST)).unwrap(),
        draft_fixture("INT.", 1)
    );
    assert!(!root.join("dictionary.txt").exists());
    assert_eq!(git.head_id(&root), was);
    assert_eq!(backup.status().state, State::Behind);
    assert!(matches!(
        backup.bring_in(&Keep::Draft {
            path: "Salt Line/drafts/Rewrite.tir".into()
        }),
        BroughtIn::Updated { .. }
    ));
    backup.finish(|| {});
}

#[test]
fn lets_the_draft_kept_on_screen_go_only_when_github_deleted_it_and_the_page_allows() {
    let dir = TempDir::new();
    let (_, root, bare, backup) = backed_up(&dir);
    let laptop = laptop(&dir, &bare);
    push_files(
        &dir,
        &laptop,
        &[
            ("Salt Line/drafts", None),
            (SALT_JSON, None),
            ("dictionary.txt", Some("Tomás\n")),
        ],
    );
    let status = backup.now().unwrap();
    assert_eq!(status.incoming, [FIRST]);
    assert_eq!(status.deleted, [FIRST]);
    assert_eq!(
        backup.bring_in(&Keep::Draft { path: FIRST.into() }),
        BroughtIn::Held
    );
    assert!(root.join(FIRST).exists());
    assert!(matches!(
        backup.bring_in(&Keep::DraftUnlessDeleted { path: FIRST.into() }),
        BroughtIn::Updated { .. }
    ));
    assert!(!root.join(FIRST).exists());
    backup.finish(|| {});

    let dir = TempDir::new();
    let (_, root, bare, backup) = backed_up(&dir);
    let laptop = self::laptop(&dir, &bare);
    push_files(&dir, &laptop, &[(FIRST, Some(&draft_fixture("laptop", 1)))]);
    let status = backup.now().unwrap();
    assert_eq!(status.deleted, Vec::<String>::new());
    assert_eq!(
        backup.bring_in(&Keep::DraftUnlessDeleted { path: FIRST.into() }),
        BroughtIn::Held
    );
    assert_eq!(
        fs::read_to_string(root.join(FIRST)).unwrap(),
        draft_fixture("INT.", 1)
    );
    backup.finish(|| {});
}

const POLISH: &str = "Salt Line/drafts/Polish.tir";

fn rename_first_on_the_laptop(dir: &TempDir, bare: &Path, text: &str) {
    let manifest = manifest_by_id(
        "legacy:Salt Line",
        &[("Polish.tir", &format!("legacy:{FIRST}"))],
    );
    push_files(
        dir,
        &laptop(dir, bare),
        &[
            ("Salt Line/drafts", None),
            (POLISH, Some(text)),
            (SALT_JSON, Some(&manifest.to_string())),
        ],
    );
}

fn first_renamed(changed: bool) -> [Move; 1] {
    [Move {
        from: FIRST.into(),
        to: POLISH.into(),
        changed,
    }]
}

#[test]
fn follows_a_draft_github_renamed_while_it_is_kept_on_screen() {
    let dir = TempDir::new();
    let (_, root, bare, backup) = backed_up(&dir);
    rename_first_on_the_laptop(&dir, &bare, &draft_fixture("INT.", 1));
    backup.now();
    let brought = backup.bring_in(&Keep::DraftUnlessDeleted { path: FIRST.into() });
    let BroughtIn::Updated { moves, .. } = brought else {
        panic!("the renamed draft was held back: {brought:?}");
    };
    assert_eq!(moves, first_renamed(false));
    assert!(!root.join(FIRST).exists());
    assert!(root.join(POLISH).is_file());
    backup.finish(|| {});
}

#[test]
fn holds_back_a_draft_github_renamed_and_changed_while_it_is_kept_on_screen() {
    let dir = TempDir::new();
    let (_, root, bare, backup) = backed_up(&dir);
    rename_first_on_the_laptop(&dir, &bare, &draft_fixture("laptop", 1));
    backup.now();
    assert_eq!(
        backup.bring_in(&Keep::DraftUnlessDeleted { path: FIRST.into() }),
        BroughtIn::Held
    );
    assert!(root.join(FIRST).exists());
    let BroughtIn::Updated { moves, .. } = backup.bring_in(&Keep::Nothing) else {
        panic!("nothing brought in");
    };
    assert_eq!(moves, first_renamed(true));
    backup.finish(|| {});
}

#[test]
fn records_first_and_brings_nothing_in_over_this_machines_own_changes() {
    let dir = TempDir::new();
    let (git, root, bare, backup) = backed_up(&dir);
    push_from_the_laptop(&dir, &bare);
    backup.now();
    assert_eq!(backup.status().state, State::Behind);
    edit(&root, &draft_fixture("desktop", 1));
    assert_eq!(backup.bring_in(&Keep::Nothing), BroughtIn::Diverged);
    assert_eq!(backup.status().state, State::Diverged);
    assert_eq!(
        fs::read_to_string(root.join(FIRST)).unwrap(),
        draft_fixture("desktop", 1)
    );
    assert!(!root.join("dictionary.txt").exists());
    assert_eq!(git.subjects(&root).len(), 2);
    assert!(!git.changed(&root).unwrap());
    assert_eq!(backup.status().refused, None);
    assert_eq!(on_github(&dir, &bare), 2);
    backup.finish(|| {});
}

#[test]
fn refuses_files_that_are_not_tirs() {
    let dir = TempDir::new();
    let (git, root, bare, backup) = backed_up(&dir);
    let was = git.head_id(&root);
    let laptop = laptop(&dir, &bare);
    push_files(&dir, &laptop, &[("Salt Line/research.pdf", Some("%PDF"))]);
    let status = backup.now().unwrap();
    assert_eq!(status.state, State::Paused);
    let refused = status.refused.unwrap();
    assert!(
        refused.contains("“Salt Line/research.pdf”, which isn’t a Tir file"),
        "{refused}"
    );
    assert!(
        matches!(backup.bring_in(&Keep::Nothing), BroughtIn::Refused { reason } if reason == refused)
    );
    assert!(!root.join("Salt Line/research.pdf").exists());
    assert_eq!(git.head_id(&root), was);
    push_files(&dir, &laptop, &[("Salt Line/research.pdf", None)]);
    assert_eq!(backup.now().unwrap().state, State::Behind);
    backup.finish(|| {});
}

#[test]
fn keeps_asking_github_while_paused_and_hears_the_refusal_mended() {
    let dir = TempDir::new();
    let timing = Timing {
        check_every: Duration::from_millis(200),
        ..timing(Duration::from_secs(3600))
    };
    let BackedUp { bare, backup, .. } = backed_up_with(&dir, sandboxed(&dir), timing);
    let laptop = laptop(&dir, &bare);
    push_files(&dir, &laptop, &[("Salt Line/research.pdf", Some("%PDF"))]);
    wait_until("the pause", || backup.status().state == State::Paused);
    push_files(&dir, &laptop, &[("Salt Line/research.pdf", None)]);
    wait_until("the mended history", || {
        backup.status().state == State::Behind
    });
    backup.finish(|| {});
}

#[test]
fn refuses_a_link_or_an_executable_where_github_should_have_a_file() {
    for executable in [false, true] {
        let dir = TempDir::new();
        let (_, root, bare, backup) = backed_up(&dir);
        let laptop = laptop(&dir, &bare);
        let rewrite = laptop.join("Salt Line/drafts/Rewrite.tir");
        if executable {
            fs::write(&rewrite, draft_fixture("laptop", 1)).unwrap();
            fs::set_permissions(
                &rewrite,
                std::os::unix::fs::PermissionsExt::from_mode(0o755),
            )
            .unwrap();
        } else {
            std::os::unix::fs::symlink("/etc/passwd", &rewrite).unwrap();
        }
        push_files(&dir, &laptop, &[]);
        let status = backup.now().unwrap();
        assert_eq!(status.state, State::Paused);
        assert!(status.refused.unwrap().contains("is not a plain file"));
        assert!(matches!(
            backup.bring_in(&Keep::Nothing),
            BroughtIn::Refused { .. }
        ));
        assert!(fs::symlink_metadata(root.join("Salt Line/drafts/Rewrite.tir")).is_err());
        backup.finish(|| {});
    }
}

#[test]
fn refuses_a_draft_or_project_saved_by_a_newer_tir() {
    for (path, text) in [
        (
            FIRST,
            draft_fixture("newer", sync::format::DRAFT_VERSION + 1),
        ),
        (
            SALT_JSON,
            project_fixture("Salt Line", sync::format::PROJECT_VERSION + 1),
        ),
    ] {
        let dir = TempDir::new();
        let (_, root, bare, backup) = backed_up(&dir);
        let laptop = laptop(&dir, &bare);
        push_files(
            &dir,
            &laptop,
            &[(path, Some(&text)), ("dictionary.txt", Some("x\n"))],
        );
        let status = backup.now().unwrap();
        assert_eq!(status.state, State::Paused);
        assert_eq!(status.refused.as_deref(), Some(sync::format::NEWER));
        assert_eq!(
            backup.bring_in(&Keep::Nothing),
            BroughtIn::Refused {
                reason: sync::format::NEWER.into()
            }
        );
        assert!(!root.join("dictionary.txt").exists());
        assert_ne!(fs::read_to_string(root.join(path)).unwrap(), text);
        backup.finish(|| {});
    }
}

#[test]
fn refuses_malformed_current_format_drafts_and_projects() {
    let draft = draft_fixture("Rip", sync::format::DRAFT_VERSION)
        .replace("\"text\": \"Rip\"", "\"text\": \"Rip\", \"bold\": [[0, 4]]");
    let mut project: serde_json::Value =
        serde_json::from_str(&project_fixture("Salt Line", sync::format::PROJECT_VERSION)).unwrap();
    project["drafts"][0]["id"] = "".into();
    let project = format!("{project}\n");
    for (path, text) in [(FIRST, draft), (SALT_JSON, project)] {
        let dir = TempDir::new();
        let (git, root, bare, backup) = backed_up(&dir);
        let before = git.head_id(&root);
        let original = fs::read(root.join(path)).unwrap();
        let laptop = laptop(&dir, &bare);
        push_files(
            &dir,
            &laptop,
            &[(path, Some(&text)), ("dictionary.txt", Some("Salt\n"))],
        );
        let status = backup.now().unwrap();
        assert_eq!(status.state, State::Paused, "{status:?}");
        let reason = status.refused.unwrap();
        assert!(
            reason.contains(path) && reason.contains("damaged"),
            "{reason}"
        );
        assert_eq!(
            backup.bring_in(&Keep::Nothing),
            BroughtIn::Refused { reason }
        );
        assert_eq!(git.head_id(&root), before);
        assert_eq!(fs::read(root.join(path)).unwrap(), original);
        assert!(!root.join("dictionary.txt").exists());
        backup.finish(|| {});
    }
}

#[test]
fn refuses_an_incoming_snapshot_with_a_draft_missing_from_an_unchanged_project() {
    let dir = TempDir::new();
    let (git, root, bare, backup) = backed_up(&dir);
    let before = git.head_id(&root);
    let laptop = laptop(&dir, &bare);
    push_files(
        &dir,
        &laptop,
        &[(FIRST, None), ("dictionary.txt", Some("Salt\n"))],
    );
    let status = backup.now().unwrap();
    assert_eq!(status.state, State::Paused, "{status:?}");
    let reason = status.refused.unwrap();
    assert!(
        reason.contains(FIRST) && reason.contains("missing draft"),
        "{reason}"
    );
    assert_eq!(
        backup.bring_in(&Keep::Nothing),
        BroughtIn::Refused { reason }
    );
    assert_eq!(git.head_id(&root), before);
    assert!(root.join(FIRST).is_file());
    assert!(!root.join("dictionary.txt").exists());
    backup.finish(|| {});
}

#[test]
fn never_writes_over_a_file_git_was_told_to_leave_out() {
    let dir = TempDir::new();
    let (git, root, bare, backup) = backed_up(&dir);
    fs::write(root.join(".gitignore"), format!("{IGNORE}Rewrite.*\n")).unwrap();
    backup.changed();
    backup.now();
    fs::write(root.join("Salt Line/drafts/Rewrite.tir"), "mine\n").unwrap();
    let was = git.head_id(&root);
    let laptop = laptop(&dir, &bare);
    push_files(
        &dir,
        &laptop,
        &[(
            "Salt Line/drafts/Rewrite.tir",
            Some(&draft_fixture("laptop", 1)),
        )],
    );
    assert_eq!(backup.now().unwrap().state, State::Behind);
    let brought = backup.bring_in(&Keep::Nothing);
    let BroughtIn::Failed { reason } = brought else {
        panic!("a file was written over: {brought:?}");
    };
    assert!(reason.contains("already in the library"), "{reason}");
    assert_eq!(
        fs::read_to_string(root.join("Salt Line/drafts/Rewrite.tir")).unwrap(),
        "mine\n"
    );
    assert_eq!(git.head_id(&root), was);
    backup.finish(|| {});
}

fn github_asks(dir: &TempDir) -> impl Fn() -> usize {
    let log = dir.0.join("github-asks");
    upload_pack(
        dir,
        &format!("echo >> '{}'; git-upload-pack", log.display()),
    );
    move || fs::read_to_string(&log).unwrap_or_default().lines().count()
}

#[test]
fn does_not_ask_github_when_the_window_regains_focus_a_moment_after_it_did() {
    let dir = TempDir::new();
    let hour = Duration::from_secs(3600);
    let timing = Timing {
        glance_after: hour,
        ..timing(hour)
    };
    let BackedUp { backup, .. } = backed_up_with(&dir, sandboxed(&dir), timing);
    let asks = github_asks(&dir);
    backup.glance();
    backup.now();
    assert_eq!(asks(), 1);
    backup.finish(|| {});
}

#[test]
fn asks_github_when_the_window_regains_focus_a_while_after_it_last_did() {
    let dir = TempDir::new();
    let timing = timing(Duration::from_secs(3600));
    let BackedUp {
        root, bare, backup, ..
    } = backed_up_with(&dir, sandboxed(&dir), timing);
    push_from_the_laptop(&dir, &bare);
    thread::sleep(timing.glance_after);
    backup.glance();
    wait_until("the check", || backup.status().state == State::Behind);
    assert!(!root.join("dictionary.txt").exists());
    backup.finish(|| {});
}

fn hold_fetches(dir: &TempDir, answer: &str) {
    for marker in ["asked", "release"] {
        let _ = fs::remove_file(dir.0.join(marker));
    }
    upload_pack(
        dir,
        &format!(
            "touch ../asked; while [ -e ../asked ] && [ ! -e ../release ]; do sleep 0.02; done; \
             {answer}"
        ),
    );
}

fn wait_for_a_held_fetch(dir: &TempDir) {
    wait_until("the fetch", || dir.0.join("asked").exists());
}

fn let_fetches_go(dir: &TempDir) {
    fs::write(dir.0.join("release"), "").unwrap();
}

#[test]
fn says_it_is_checking_at_launch_until_github_answers_or_the_check_fails() {
    let dir = TempDir::new();
    let (git, root, bare) = connected(&dir);
    git.push(&root, BRANCH, NETWORK).unwrap();
    for (answer, change, state) in [
        ("exec git-upload-pack", false, State::BackedUp),
        (OFFLINE, false, State::Offline),
        ("exec git-upload-pack", true, State::Behind),
    ] {
        if change {
            push_from_the_laptop(&dir, &bare);
        }
        hold_fetches(&dir, answer);
        let (_, backup, heard) = start(&dir, git.clone(), timing(Duration::from_secs(3600)));
        wait_for_a_held_fetch(&dir);
        assert!(backup.status().checking);
        assert_eq!(backup.status().state, State::BackedUp);
        assert_eq!(
            backup.recover_inbound(),
            None,
            "a check under way must not hold the library"
        );
        let_fetches_go(&dir);
        wait_until("the answer", || !backup.status().checking);
        assert_eq!(backup.status().state, state);
        let answered = lock(&heard).len();
        backup.now();
        let later = lock(&heard)[answered..].to_vec();
        assert!(!later.iter().any(|status| status.checking), "{later:?}");
        backup.finish(|| {});
    }
}

#[test]
fn never_says_it_is_checking_without_a_repository_to_check() {
    let dir = TempDir::new();
    let (git, _) = recorded(&dir);
    let (_, backup, heard) = start(&dir, git, TIMING);
    backup.now();
    assert!(!lock(&heard).iter().any(|status| status.checking));
    assert!(!backup.status().checking);
    backup.finish(|| {});
}

#[test]
fn closing_during_the_check_at_launch_records_the_last_save_and_pushes_it() {
    let dir = TempDir::new();
    let (git, root, bare) = connected(&dir);
    git.push(&root, BRANCH, NETWORK).unwrap();
    hold_fetches(&dir, "exec git-upload-pack");
    let (_, backup, _) = start(&dir, git.clone(), timing(Duration::from_secs(3600)));
    wait_for_a_held_fetch(&dir);
    let draft = draft_fixture("Typed while Tir was checking", 1);
    edit(&root, &draft);
    backup.changed();
    thread::scope(|threads| {
        let closing = threads.spawn(|| backup.finish(|| {}));
        wait_until("the close request", || backup.shutdown.get().is_some());
        let_fetches_go(&dir);
        closing.join().unwrap();
    });
    assert!(!git.changed(&root).unwrap());
    let path = "HEAD:Salt Line/drafts/First Draft.tir";
    assert_eq!(elsewhere(&dir, &bare, &["show", path]), draft.trim_end());
}

fn checks_github_saying_so(dir: &TempDir, backup: &Backup) {
    wait_for_a_held_fetch(dir);
    let status = backup.status();
    assert!(status.checking, "{status:?}");
    let_fetches_go(dir);
    wait_until("the answer", || {
        let status = backup.status();
        !status.checking && fully_backed_up(&status)
    });
}

#[test]
fn checks_github_at_launch_after_finishing_an_interrupted_fast_forward() {
    let dir = TempDir::new();
    let (git, root, bare, backup) = backed_up(&dir);
    let before = git.head_id(&root);
    push_from_the_laptop(&dir, &bare);
    assert_eq!(backup.now().unwrap().state, State::Behind);
    let target = git.heard(&root, BRANCH).unwrap().unwrap();
    backup.finish(|| {});
    let journal = forward_journal(&before, &target);
    fs::write(root.join(".git/tir-forward.json"), journal).unwrap();
    hold_fetches(&dir, "exec git-upload-pack");
    let (_, backup, _) = start(&dir, git, timing(Duration::from_secs(3600)));
    wait_until("the look at launch", || {
        backup.status().state == State::Behind
    });
    assert!(matches!(
        backup.recover_inbound(),
        Some(BroughtIn::Updated { .. })
    ));
    checks_github_saying_so(&dir, &backup);
    backup.finish(|| {});
}

#[test]
fn checks_github_at_launch_after_a_combination_that_stopped_before_or_after_its_commit() {
    for committed in [false, true] {
        let dir = TempDir::new();
        let (git, root, _, backup) = diverged(&dir);
        let (ours, theirs, _) = described(&backup);
        let plan = clash_plan(&ours, &theirs);
        if committed {
            assert!(matches!(
                backup.combine(plan),
                sync::combine::Combination::Combined { .. }
            ));
        } else {
            let _library = backup.library.one_at_a_time();
            stopping_after_write(2, || sync::combine::combine(&git, &root, BRANCH, &plan));
        }
        backup.finish(|| {});
        if committed {
            let journal = format!(
                r#"{{"plan":{},"application":{{"aliases":{{}}}},"commit":"{}"}}"#,
                clash_plan_text(&ours, &theirs),
                git.head_id(&root)
            );
            fs::write(root.join(".git/tir-combine.json"), journal).unwrap();
        }
        hold_fetches(&dir, "exec git-upload-pack");
        let (_, backup, _) = start(&dir, git, timing(Duration::from_secs(3600)));
        wait_until("the look at launch", || {
            backup.status().state == State::Diverged
        });
        match backup.describe() {
            sync::describe::Described::Unfinished { plan } if !committed => assert!(matches!(
                backup.combine(plan),
                sync::combine::Combination::Combined { .. }
            )),
            sync::describe::Described::UpToDate if committed => {}
            described => panic!("{described:?}"),
        }
        assert!(!sync::combine::combining(&root));
        checks_github_saying_so(&dir, &backup);
        backup.finish(|| {});
    }
}

#[test]
fn keeps_checking_and_says_why_while_git_cannot_read_the_repository_address() {
    let dir = TempDir::new();
    let (_, _, bare) = connected(&dir);
    let unreadable = dir.0.join("unreadable");
    let git = failing_while(&dir, &unreadable, &format!("remote.{REMOTE}.url"));
    fs::write(&unreadable, "").unwrap();
    let (_, backup, heard) = start(&dir, git, timing(Duration::from_secs(3600)));
    wait_until("the failure", || backup.status().state == State::Failing);
    assert_eq!(backup.status().reason.as_deref(), Some("Could not read."));
    fs::remove_file(&unreadable).unwrap();
    wait_until("the first push", || on_github(&dir, &bare) == 1);
    wait_until("the status", || fully_backed_up(&backup.status()));
    assert!(lock(&heard).iter().all(|status| status.state != State::Off));
    backup.finish(|| {});
}

#[test]
fn a_repository_address_git_could_not_read_is_not_taken_for_none() {
    let dir = TempDir::new();
    let unreadable = dir.0.join("unreadable");
    let git = failing_once(&dir, &unreadable, &format!("remote.{REMOTE}.url"));
    let timing = timing(Duration::from_secs(3600));
    let BackedUp {
        bare,
        backup,
        heard,
        ..
    } = backed_up_with(&dir, git, timing);
    push_from_the_laptop(&dir, &bare);
    fs::write(&unreadable, "").unwrap();
    thread::sleep(timing.glance_after);
    backup.glance();
    wait_until("the check", || backup.status().state == State::Behind);
    assert!(!unreadable.exists());
    assert!(lock(&heard).iter().all(|status| status.remote.is_some()));
    backup.finish(|| {});
}

#[test]
fn a_standing_git_could_not_read_is_not_taken_for_both_having_changes() {
    let dir = TempDir::new();
    let armed = dir.0.join("armed");
    let git = failing_at(&dir, &armed, "-g", 5);
    let BackedUp {
        bare,
        backup,
        heard,
        ..
    } = backed_up_with(&dir, git, timing(Duration::from_secs(3600)));
    push_from_the_laptop(&dir, &bare);
    fs::write(&armed, "").unwrap();
    assert_eq!(backup.now().unwrap().state, State::Failing);
    wait_until("the check", || backup.status().state == State::Behind);
    assert!(!armed.exists());
    assert!(
        lock(&heard)
            .iter()
            .all(|status| status.state != State::Diverged)
    );
    backup.finish(|| {});
}

#[test]
fn drafts_git_could_not_list_are_not_taken_for_none_coming_in() {
    for listing in ["HEAD...*", "--diff-filter=D"] {
        let dir = TempDir::new();
        let unreadable = dir.0.join("unreadable");
        let git = failing_once(&dir, &unreadable, listing);
        let BackedUp {
            bare,
            backup,
            heard,
            ..
        } = backed_up_with(&dir, git, timing(Duration::from_secs(3600)));
        push_files(
            &dir,
            &laptop(&dir, &bare),
            &[("Salt Line/drafts", None), (SALT_JSON, None)],
        );
        fs::write(&unreadable, "").unwrap();
        backup.now();
        wait_until("the check", || backup.status().state == State::Behind);
        assert!(!unreadable.exists(), "{listing}");
        assert!(
            lock(&heard)
                .iter()
                .filter(|status| status.state == State::Behind)
                .all(|status| status.incoming == [FIRST] && status.deleted == [FIRST]),
            "{listing}"
        );
        backup.finish(|| {});
    }
}

#[test]
fn a_check_that_fails_while_paused_keeps_the_pause_and_says_why() {
    let dir = TempDir::new();
    let unreadable = dir.0.join("unreadable");
    let git = failing_once(&dir, &unreadable, "--diff-filter=D");
    let BackedUp {
        bare,
        backup,
        heard,
        ..
    } = backed_up_with(&dir, git, timing(Duration::from_secs(3600)));
    let newer = draft_fixture("Newer draft on the laptop", sync::format::DRAFT_VERSION + 1);
    push_files(&dir, &laptop(&dir, &bare), &[(FIRST, Some(&newer))]);
    assert_eq!(backup.now().unwrap().state, State::Paused);
    let paused = lock(&heard).len();
    fs::write(&unreadable, "").unwrap();
    let status = backup.now().unwrap();
    assert!(!unreadable.exists());
    assert_eq!(status.reason.as_deref(), Some("Could not read."));
    assert!(
        lock(&heard)[paused..]
            .iter()
            .all(|status| status.state == State::Paused && status.refused.is_some())
    );
    backup.finish(|| {});
}

#[test]
fn shows_an_unfinished_combination_at_launch_though_git_could_not_read_the_repository_address() {
    let dir = TempDir::new();
    let (_, root, _) = connected(&dir);
    fs::write(root.join(".git/tir-combine.json"), "{}").unwrap();
    let unreadable = dir.0.join("unreadable");
    let git = failing_once(&dir, &unreadable, &format!("remote.{REMOTE}.url"));
    fs::write(&unreadable, "").unwrap();
    let (_, backup, _) = start(&dir, git, timing(Duration::from_secs(3600)));
    wait_until("the unfinished combination", || {
        backup.status().state == State::Diverged
    });
    assert!(!unreadable.exists());
    backup.finish(|| {});
}

#[test]
fn pushes_on_closing_though_git_could_not_read_what_waits() {
    for (argument, read) in [("-g", 1), ("--unmerged", 2)] {
        let dir = TempDir::new();
        let unreadable = dir.0.join("unreadable");
        let git = failing_at(&dir, &unreadable, argument, read);
        let BackedUp {
            root, bare, backup, ..
        } = backed_up_with(&dir, git, timing(Duration::from_secs(3600)));
        edit(&root, &draft_fixture("Saved at close", 1));
        backup.changed();
        fs::write(&unreadable, "").unwrap();
        backup.finish(|| {});
        assert!(!unreadable.exists(), "{argument}");
        assert_eq!(on_github(&dir, &bare), 2, "{argument}");
    }
}

#[test]
fn pushes_what_it_records_once_quiet_though_git_could_not_read_what_waits() {
    let dir = TempDir::new();
    let unreadable = dir.0.join("unreadable");
    let git = failing_once(&dir, &unreadable, "-g");
    let BackedUp {
        root, bare, backup, ..
    } = backed_up_with(&dir, git, timing(Duration::from_millis(200)));
    fs::write(&unreadable, "").unwrap();
    edit(&root, &draft_fixture("Saved while quiet", 1));
    backup.changed();
    wait_until("the push", || on_github(&dir, &bare) == 2);
    assert!(!unreadable.exists());
    backup.finish(|| {});
}

#[test]
fn shows_what_waits_and_when_it_last_backed_up_though_git_could_not_read_them_again() {
    let dir = TempDir::new();
    let unreadable = dir.0.join("unreadable");
    let git = failing_once(&dir, &unreadable, "-g");
    let timing = Timing {
        first_retry: Duration::from_secs(3600),
        longest_retry: Duration::from_secs(3600),
        ..timing(Duration::from_secs(3600))
    };
    let BackedUp {
        root,
        backup,
        heard,
        ..
    } = backed_up_with(&dir, git, timing);
    receive_pack(&dir, Some(OFFLINE));
    edit(&root, &draft_fixture("Offline", 1));
    assert_eq!(backup.now().unwrap().waiting, 1);
    let shown = lock(&heard).len();
    fs::write(&unreadable, "").unwrap();
    edit(&root, &draft_fixture("Still offline", 1));
    assert_eq!(backup.now().unwrap().waiting, 2);
    assert!(!unreadable.exists());
    assert!(
        lock(&heard)[shown..]
            .iter()
            .all(|status| status.waiting > 0 && status.backed_up.is_some())
    );
    backup.finish(|| {});
}

#[test]
fn says_why_rather_than_backed_up_when_git_could_not_read_what_a_push_left() {
    let dir = TempDir::new();
    let unreadable = dir.0.join("unreadable");
    let git = failing_at(&dir, &unreadable, "-g", 4);
    let BackedUp {
        root, bare, backup, ..
    } = backed_up_with(&dir, git, timing(Duration::from_secs(3600)));
    edit(&root, &draft_fixture("Pushed", 1));
    fs::write(&unreadable, "").unwrap();
    let status = backup.now().unwrap();
    assert!(!unreadable.exists());
    assert_eq!(on_github(&dir, &bare), 2);
    assert_eq!(
        (status.state, status.reason.as_deref()),
        (State::Failing, Some("Could not read."))
    );
    wait_until("the status", || fully_backed_up(&backup.status()));
    assert!(backup.status().backed_up.is_some());
    backup.finish(|| {});
}

#[test]
fn a_read_git_cannot_make_fails_the_check_that_hears_github_moved_on() {
    let tracking = format!("refs/remotes/{REMOTE}/{BRANCH}^{{commit}}");
    for (argument, read) in [
        ("-g", 4),
        ("--unmerged", 6),
        (tracking.as_str(), 7),
        ("HEAD^{commit}", 7),
        ("merge-base", 1),
        ("diff-tree", 1),
        ("--full-tree", 1),
    ] {
        let dir = TempDir::new();
        let unreadable = dir.0.join("unreadable");
        let git = failing_at(&dir, &unreadable, argument, read);
        let BackedUp {
            bare,
            backup,
            heard,
            ..
        } = backed_up_with(&dir, git, timing(Duration::from_secs(3600)));
        let newer = draft_fixture("Newer draft on the laptop", sync::format::DRAFT_VERSION + 1);
        push_files(&dir, &laptop(&dir, &bare), &[(FIRST, Some(&newer))]);
        fs::write(&unreadable, "").unwrap();
        let status = backup.now().unwrap();
        assert!(!unreadable.exists(), "{argument}");
        assert_eq!(
            (status.state, status.reason.as_deref()),
            (State::Failing, Some("Could not read.")),
            "{argument}"
        );
        wait_until("the pause", || backup.status().state == State::Paused);
        assert!(
            lock(&heard)
                .iter()
                .all(|status| !matches!(status.state, State::Behind | State::Diverged)),
            "{argument}"
        );
        backup.finish(|| {});
    }
}

const COPY: &str = "Salt Line/drafts/First Draft (from desk, Nov 29).tir";
const COPY_FOUNTAIN: &str = "Salt Line/drafts/First Draft (from desk, Nov 29).fountain";
const FIRST_FOUNTAIN: &str = "Salt Line/drafts/First Draft.fountain";
const SALT_JSON: &str = "Salt Line/project.json";

fn diverged(dir: &TempDir) -> (Git, PathBuf, PathBuf, Backup) {
    let (git, root, bare, backup) = backed_up(dir);
    fs::write(root.join(SALT_JSON), project_fixture("Salt Line", 1)).unwrap();
    edit(&root, &draft_fixture("base", 1));
    backup.changed();
    backup.now();
    let laptop = laptop(dir, &bare);
    push_files(
        dir,
        &laptop,
        &[
            (FIRST, Some(&draft_fixture("laptop", 1))),
            (FIRST_FOUNTAIN, Some("LAPTOP\n")),
            ("dictionary.txt", Some("Aoife\n")),
        ],
    );
    edit(&root, &draft_fixture("desktop", 1));
    fs::write(root.join(FIRST_FOUNTAIN), "DESKTOP\n").unwrap();
    fs::write(root.join("dictionary.txt"), "Brann\n").unwrap();
    backup.changed();
    let status = backup.now().unwrap();
    assert_eq!(status.state, State::Diverged, "{status:?}");
    (git, root, bare, backup)
}

fn clash_plan(ours: &str, theirs: &str) -> sync::combine::Plan {
    let side = |side, path: &str, optional| {
        Some(sync::combine::Source::Side {
            side,
            path: path.into(),
            optional,
        })
    };
    let write = |path: &str, source| sync::combine::PlannedWrite {
        path: path.into(),
        source,
    };
    let manifest = clash_manifest();
    sync::combine::Plan {
        ours: ours.into(),
        theirs: theirs.into(),
        writes: vec![
            write(FIRST, side(sync::combine::Side::Theirs, FIRST, false)),
            write(
                FIRST_FOUNTAIN,
                side(sync::combine::Side::Theirs, FIRST_FOUNTAIN, true),
            ),
            write(COPY, side(sync::combine::Side::Ours, FIRST, false)),
            write(
                COPY_FOUNTAIN,
                side(sync::combine::Side::Ours, FIRST_FOUNTAIN, true),
            ),
            write(
                "dictionary.txt",
                Some(sync::combine::Source::Text {
                    text: "Brann\nAoife\n".into(),
                }),
            ),
            write(
                SALT_JSON,
                Some(sync::combine::Source::Text { text: manifest }),
            ),
        ],
        notes: serde_json::json!({ "clashes": 1 }),
        refused: None,
    }
}

fn clash_manifest() -> String {
    let mut project = manifest_by_path(&["First Draft.tir", "First Draft (from desk, Nov 29).tir"]);
    project["activeDraft"] = "First Draft (from desk, Nov 29).tir".into();
    format!("{project}\n")
}

fn clash_plan_text(ours: &str, theirs: &str) -> String {
    let side = |path: &str, side: &str, from: &str, optional: bool| {
        format!(
            r#"{{"path":"{path}","source":{{"side":"{side}","path":"{from}","optional":{optional}}}}}"#
        )
    };
    let text = |path: &str, text: &str| {
        let quoted = serde_json::Value::from(text);
        format!(r#"{{"path":"{path}","source":{{"text":{quoted}}}}}"#)
    };
    let writes = [
        side(FIRST, "theirs", FIRST, false),
        side(FIRST_FOUNTAIN, "theirs", FIRST_FOUNTAIN, true),
        side(COPY, "ours", FIRST, false),
        side(COPY_FOUNTAIN, "ours", FIRST_FOUNTAIN, true),
        text("dictionary.txt", "Brann\nAoife\n"),
        text(SALT_JSON, &clash_manifest()),
    ]
    .join(",");
    format!(
        r#"{{"ours":"{ours}","theirs":"{theirs}","writes":[{writes}],"notes":{{"clashes":1}}}}"#
    )
}

fn described(backup: &Backup) -> (String, String, sync::describe::Divergence) {
    match backup.describe() {
        sync::describe::Described::Diverged {
            ours,
            theirs,
            host,
            divergence,
        } => {
            assert!(!host.is_empty());
            (ours, theirs, divergence)
        }
        other => panic!("not diverged: {other:?}"),
    }
}

fn library_files(root: &Path) -> Vec<(String, String)> {
    let visible = |name: &OsStr| !name.as_encoded_bytes().starts_with(b".");
    let mut files: Vec<_> = snapshot_where(root, visible)
        .into_iter()
        .filter(|(path, _)| path.is_file())
        .map(|(path, bytes)| {
            let relative = path.strip_prefix(root).unwrap().to_str().unwrap();
            (relative.to_owned(), String::from_utf8(bytes).unwrap())
        })
        .collect();
    files.sort();
    files
}

#[test]
fn describes_what_each_side_changed_since_they_parted() {
    let dir = TempDir::new();
    let (git, root, bare, backup) = backed_up(&dir);
    fs::write(root.join(SALT_JSON), project_fixture("Salt Line", 1)).unwrap();
    fs::create_dir_all(root.join("Low Tide/drafts")).unwrap();
    fs::write(
        root.join("Low Tide/project.json"),
        project_fixture("Low Tide", 1),
    )
    .unwrap();
    fs::write(
        root.join("Low Tide/drafts/First Draft.tir"),
        draft_fixture("low", 1),
    )
    .unwrap();
    backup.changed();
    backup.now();
    let laptop = laptop(&dir, &bare);
    push_files(
        &dir,
        &laptop,
        &[
            (
                "Low Tide/drafts/First Draft.tir",
                Some(&draft_fixture("laptop", 1)),
            ),
            (FIRST, Some(&draft_fixture("laptop", 1))),
            ("dictionary.txt", Some("Aoife\n")),
            (
                "Untitled Screenplay/project.json",
                Some(&project_fixture("Untitled Screenplay", 1)),
            ),
            (
                "Untitled Screenplay/drafts/First Draft.tir",
                Some(&draft_fixture("A new draft", 1)),
            ),
        ],
    );
    edit(&root, &draft_fixture("desktop", 1));
    fs::write(root.join("dictionary.txt"), "Aoife\n").unwrap();
    fs::create_dir_all(root.join("Untitled Screenplay/drafts")).unwrap();
    fs::write(
        root.join("Untitled Screenplay/project.json"),
        project_fixture("Untitled Screenplay", 1),
    )
    .unwrap();
    fs::write(
        root.join("Untitled Screenplay/drafts/First Draft.tir"),
        draft_fixture("A new draft", 1),
    )
    .unwrap();
    fs::write(root.join("Salt Line/drafts/Rewrite.tir.7-0.tmp"), "").unwrap();
    backup.changed();
    assert_eq!(backup.now().unwrap().state, State::Diverged);
    let (ours, theirs, divergence) = described(&backup);
    assert_eq!(ours, git.head_id(&root));
    assert_eq!(theirs, elsewhere(&dir, &laptop, &["rev-parse", "HEAD"]));
    let at = |path: &str| {
        divergence
            .changes
            .iter()
            .find(|sides| sides.path == path)
            .unwrap_or_else(|| panic!("{path} not described"))
            .clone()
    };
    let low = at("Low Tide/drafts/First Draft.tir");
    assert!(low.ours == low.base && low.theirs != low.base);
    let first = at(FIRST);
    assert!(first.ours != first.base && first.theirs != first.base && first.ours != first.theirs);
    let dictionary = at("dictionary.txt");
    assert!(dictionary.base.is_none() && dictionary.ours == dictionary.theirs);
    let untitled = at("Untitled Screenplay/project.json");
    assert!(untitled.base.is_none() && untitled.ours.is_some() && untitled.ours == untitled.theirs);
    assert_eq!(
        divergence.texts["Salt Line/project.json"],
        sync::describe::Texts {
            base: Some(project_fixture("Salt Line", 1)),
            ours: Some(project_fixture("Salt Line", 1)),
            theirs: Some(project_fixture("Salt Line", 1)),
        }
    );
    assert_eq!(
        divergence.texts["Untitled Screenplay/project.json"].base,
        None
    );
    assert!(divergence.texts.contains_key("dictionary.txt"));
    assert_eq!(
        divergence.files["Salt Line"],
        [
            "First Draft.fountain",
            "First Draft.tir",
            "Rewrite.tir.7-0.tmp"
        ]
    );
    assert_eq!(
        divergence.names,
        [
            "Low Tide",
            "Salt Line",
            "Untitled Screenplay",
            "dictionary.txt"
        ]
    );
    backup.finish(|| {});
}

#[test]
fn refuses_to_combine_what_is_not_tirs() {
    let dir = TempDir::new();
    let (_, root, bare, backup) = backed_up(&dir);
    let laptop = laptop(&dir, &bare);
    push_files(&dir, &laptop, &[("Salt Line/research.pdf", Some("%PDF"))]);
    edit(&root, &draft_fixture("desktop", 1));
    backup.changed();
    let status = backup.now().unwrap();
    assert_eq!(status.state, State::Paused);
    assert!(status.refused.is_some());
    assert!(matches!(
        backup.describe(),
        sync::describe::Described::Refused { .. }
    ));
    backup.finish(|| {});
}

#[test]
fn refuses_to_apply_a_plan_for_a_damaged_remote_tip() {
    let dir = TempDir::new();
    let (git, root, bare, backup) = diverged(&dir);
    let (ours, _, _) = described(&backup);
    let original = library_files(&root);
    let laptop = laptop(&dir, &bare);
    let damaged = draft_fixture("Tide", 1).replace("\"action\"", "\"unknown\"");
    push_files(&dir, &laptop, &[(FIRST, Some(&damaged))]);
    assert_eq!(backup.now().unwrap().state, State::Paused);
    let theirs = git.heard(&root, BRANCH).unwrap().unwrap();
    assert!(matches!(
        backup.describe(),
        sync::describe::Described::Refused { reason } if reason.contains(FIRST)
    ));
    assert!(matches!(
        backup.combine(clash_plan(&ours, &theirs)),
        sync::combine::Combination::Refused { reason } if reason.contains(FIRST)
    ));
    assert_eq!(library_files(&root), original);
    assert_eq!(git.head_id(&root), ours);
    assert!(!sync::combine::combining(&root));
    backup.finish(|| {});
}

#[test]
fn refuses_a_combination_plan_whose_project_names_an_omitted_draft() {
    let dir = TempDir::new();
    let (git, root, _, backup) = diverged(&dir);
    let (ours, theirs, _) = described(&backup);
    let original = library_files(&root);
    let mut plan = clash_plan(&ours, &theirs);
    plan.writes.retain(|write| write.path != COPY);
    let result = backup.combine(plan);
    assert!(
        matches!(&result, sync::combine::Combination::Refused { reason } if reason.contains(COPY)),
        "{result:?}"
    );
    assert_eq!(git.head_id(&root), ours);
    assert_eq!(library_files(&root), original);
    assert!(!sync::combine::combining(&root));
    backup.finish(|| {});
}

#[test]
fn refuses_an_ignored_conflict_copy_before_writing_or_publishing() {
    for remote_rules in [false, true] {
        let dir = TempDir::new();
        let (git, root, bare, backup) = diverged(&dir);
        let ignore = format!("{IGNORE}*from desk*.fountain\n");
        if remote_rules {
            let laptop = laptop(&dir, &bare);
            push_files(&dir, &laptop, &[(".gitignore", Some(&ignore))]);
        } else {
            fs::write(root.join(".gitignore"), &ignore).unwrap();
            backup.changed();
        }
        assert_eq!(backup.now().unwrap().state, State::Diverged);
        let (ours, theirs, _) = described(&backup);
        let original = library_files(&root);
        let mut plan = clash_plan(&ours, &theirs);
        if remote_rules {
            plan.writes.push(sync::combine::PlannedWrite {
                path: ".gitignore".into(),
                source: Some(sync::combine::Source::Side {
                    side: sync::combine::Side::Theirs,
                    path: ".gitignore".into(),
                    optional: false,
                }),
            });
        }
        let result = backup.combine(plan);
        assert!(
            matches!(&result, sync::combine::Combination::Refused { reason }
                if reason.contains("ignores") && reason.contains(COPY_FOUNTAIN)),
            "{result:?}"
        );
        assert_eq!(library_files(&root), original);
        assert_eq!(git.head_id(&root), ours);
        assert!(!git.changed(&root).unwrap());
        assert!(!sync::combine::combining(&root));
        assert_eq!(elsewhere(&dir, &bare, &["rev-parse", BRANCH]), theirs);
        backup.finish(|| {});
    }
}

#[test]
fn combines_by_file_and_pushes_both_histories_as_a_fast_forward() {
    let dir = TempDir::new();
    let (git, root, bare, backup) = diverged(&dir);
    let (ours, theirs, _) = described(&backup);
    let plan = clash_plan(&ours, &theirs);
    let sync::combine::Combination::Combined { changes } = backup.combine(plan) else {
        panic!("not combined");
    };
    let paths: Vec<_> = changes.iter().map(|change| change.path.as_str()).collect();
    assert_eq!(
        paths,
        [
            COPY_FOUNTAIN,
            COPY,
            FIRST_FOUNTAIN,
            FIRST,
            SALT_JSON,
            "dictionary.txt"
        ]
    );
    assert_eq!(
        fs::read_to_string(root.join(FIRST)).unwrap(),
        draft_fixture("laptop", 1)
    );
    assert_eq!(
        fs::read_to_string(root.join(COPY)).unwrap(),
        draft_fixture("desktop", 1)
    );
    assert_eq!(
        fs::read_to_string(root.join(COPY_FOUNTAIN)).unwrap(),
        "DESKTOP\n"
    );
    assert_eq!(
        fs::read_to_string(root.join(FIRST_FOUNTAIN)).unwrap(),
        "LAPTOP\n"
    );
    assert_eq!(
        fs::read_to_string(root.join("dictionary.txt")).unwrap(),
        "Brann\nAoife\n"
    );
    let parents = elsewhere(&dir, &root, &["rev-list", "--parents", "-n", "1", "HEAD"]);
    assert_eq!(parents, format!("{} {ours} {theirs}", git.head_id(&root)));
    assert!(!git.changed(&root).unwrap());
    let status = backup.now().unwrap();
    assert_eq!(status.state, State::BackedUp, "{status:?}");
    assert_eq!(
        elsewhere(&dir, &bare, &["rev-parse", BRANCH]),
        git.head_id(&root)
    );
    let laptop = laptop(&dir, &bare);
    assert_eq!(
        fs::read_to_string(laptop.join(COPY)).unwrap(),
        draft_fixture("desktop", 1)
    );
    assert_eq!(library_files(&laptop), library_files(&root));
    backup.finish(|| {});
}

#[test]
fn finishes_a_combination_that_stopped_part_way_with_no_second_copy() {
    let dir = TempDir::new();
    let (_, root, _, backup) = diverged(&dir);
    let (ours, theirs, _) = described(&backup);
    backup.combine(clash_plan(&ours, &theirs));
    let whole = library_files(&root);
    backup.finish(|| {});

    let dir = TempDir::new();
    let (git, root, _, backup) = diverged(&dir);
    let (ours, theirs, _) = described(&backup);
    let plan = clash_plan(&ours, &theirs);
    let stopped = {
        let _library = backup.library.one_at_a_time();
        stopping_after_write(2, || sync::combine::combine(&git, &root, BRANCH, &plan))
    };
    assert!(
        matches!(stopped, sync::combine::Combination::Failed { .. }),
        "{stopped:?}"
    );
    assert!(sync::combine::combining(&root));
    assert_eq!(
        fs::read_to_string(root.join(".git/tir-combine.json")).unwrap(),
        format!(
            r#"{{"plan":{},"application":{{"aliases":{{}}}},"commit":null}}"#,
            clash_plan_text(&ours, &theirs)
        )
    );
    assert!(git.changed(&root).unwrap());
    backup.changed();
    backup.now();
    assert_eq!(git.head_id(&root), ours);
    let sync::describe::Described::Unfinished { plan: again } = backup.describe() else {
        panic!("the stopped plan was lost");
    };
    assert_eq!(again, plan);
    assert!(matches!(
        backup.combine(again),
        sync::combine::Combination::Combined { .. }
    ));
    assert!(!sync::combine::combining(&root));
    assert_eq!(library_files(&root), whole);
    let copies = whole
        .iter()
        .filter(|(path, _)| path.contains("(from desk"))
        .count();
    assert_eq!(copies, 2, "the copy and its Fountain copy, once");
    assert_eq!(backup.combine(plan), sync::combine::Combination::Stale);
    assert_eq!(library_files(&root), whole);
    backup.finish(|| {});
}

#[test]
fn resumes_a_legacy_combination_journal_without_a_second_copy() {
    let dir = TempDir::new();
    let (git, root, _, backup) = diverged(&dir);
    let (ours, theirs, _) = described(&backup);
    let plan = clash_plan(&ours, &theirs);
    fs::write(root.join(COPY), fs::read(root.join(FIRST)).unwrap()).unwrap();
    fs::write(
        root.join(".git/tir-combine.json"),
        clash_plan_text(&ours, &theirs),
    )
    .unwrap();
    let sync::describe::Described::Unfinished { plan: again } = backup.describe() else {
        panic!("the legacy journal was lost");
    };
    assert_eq!(again, plan);
    let result = backup.combine(again);
    assert!(
        matches!(result, sync::combine::Combination::Combined { .. }),
        "{result:?}"
    );
    assert_eq!(
        fs::read_to_string(root.join(COPY)).unwrap(),
        draft_fixture("desktop", 1)
    );
    assert!(!sync::combine::combining(&root));
    assert!(!git.changed(&root).unwrap());
    backup.finish(|| {});
}

#[test]
fn a_plan_naming_githubs_commit_other_than_by_its_id_is_stale() {
    let dir = TempDir::new();
    let (git, root, _, backup) = diverged(&dir);
    let (ours, _, _) = described(&backup);
    let tracking = format!("{REMOTE}/{BRANCH}");
    for theirs in [tracking.as_str(), "--all"] {
        assert_eq!(
            backup.combine(clash_plan(&ours, theirs)),
            sync::combine::Combination::Stale,
            "{theirs}"
        );
    }
    assert!(!root.join(COPY).exists());
    assert!(!sync::combine::combining(&root));
    assert_eq!(git.head_id(&root), ours);
    backup.finish(|| {});
}

#[test]
fn plans_afresh_from_a_library_changed_since_it_was_described() {
    let dir = TempDir::new();
    let (git, root, _, backup) = diverged(&dir);
    let (ours, theirs, _) = described(&backup);
    edit(&root, &draft_fixture("later", 1));
    assert_eq!(
        backup.combine(clash_plan(&ours, &theirs)),
        sync::combine::Combination::Stale
    );
    assert_eq!(
        fs::read_to_string(root.join(FIRST)).unwrap(),
        draft_fixture("later", 1)
    );
    assert!(!root.join(COPY).exists());
    assert!(!sync::combine::combining(&root));
    assert_eq!(git.head_id(&root), ours);
    backup.finish(|| {});
}

#[test]
fn refuses_a_plan_that_writes_what_is_not_tirs() {
    let dir = TempDir::new();
    let (git, root, _, backup) = diverged(&dir);
    let (ours, theirs, _) = described(&backup);
    let manifest = fs::read(root.join(SALT_JSON)).unwrap();
    for (path, source) in [
        (
            "notes.txt",
            Some(sync::combine::Source::Text { text: "x".into() }),
        ),
        (
            FIRST,
            Some(sync::combine::Source::Text { text: "{}".into() }),
        ),
        (
            SALT_JSON,
            Some(sync::combine::Source::Text {
                text: project_fixture("Salt Line", sync::format::PROJECT_VERSION + 1),
            }),
        ),
        (
            FIRST,
            Some(sync::combine::Source::Side {
                side: sync::combine::Side::Theirs,
                path: ".git/config".into(),
                optional: false,
            }),
        ),
    ] {
        let plan = sync::combine::Plan {
            writes: vec![sync::combine::PlannedWrite {
                path: path.into(),
                source,
            }],
            ..clash_plan(&ours, &theirs)
        };
        let result = backup.combine(plan);
        if path == SALT_JSON {
            assert_eq!(
                result,
                sync::combine::Combination::Refused {
                    reason: sync::format::NEWER.into()
                }
            );
        } else {
            assert!(
                matches!(result, sync::combine::Combination::Refused { .. }),
                "{path}"
            );
        }
    }
    assert!(!root.join("notes.txt").exists());
    assert_eq!(fs::read(root.join(SALT_JSON)).unwrap(), manifest);
    assert_eq!(git.head_id(&root), ours);
    assert!(!sync::combine::combining(&root));
    backup.finish(|| {});
}

#[test]
fn refuses_a_combination_plan_that_writes_one_path_twice() {
    let dir = TempDir::new();
    let (git, root, _, backup) = diverged(&dir);
    let (ours, theirs, _) = described(&backup);
    let original = library_files(&root);
    let mut plan = clash_plan(&ours, &theirs);
    plan.writes.push(sync::combine::PlannedWrite {
        path: "dictionary.txt".into(),
        source: Some(sync::combine::Source::Text {
            text: "Aoife\n".into(),
        }),
    });
    assert_eq!(
        backup.combine(plan),
        sync::combine::Combination::Refused {
            reason: "Tir’s plan writes “dictionary.txt” more than once, so it combined nothing."
                .into()
        }
    );
    assert_eq!(library_files(&root), original);
    assert_eq!(git.head_id(&root), ours);
    assert!(!sync::combine::combining(&root));
    backup.finish(|| {});
}

#[test]
fn fails_a_combination_plan_that_copies_a_file_its_side_lacks() {
    let dir = TempDir::new();
    let (git, root, _, backup) = diverged(&dir);
    let (ours, theirs, _) = described(&backup);
    let original = library_files(&root);
    let lacking = "Salt Line/drafts/Rewrite.tir";
    let mut plan = clash_plan(&ours, &theirs);
    for write in plan.writes.iter_mut().filter(|write| write.path == COPY) {
        write.source = Some(sync::combine::Source::Side {
            side: sync::combine::Side::Ours,
            path: lacking.into(),
            optional: false,
        });
    }
    assert_eq!(
        backup.combine(plan),
        sync::combine::Combination::Failed {
            reason: format!("“{lacking}” is not in the history Tir planned from.")
        }
    );
    assert_eq!(library_files(&root), original);
    assert_eq!(git.head_id(&root), ours);
    assert!(!sync::combine::combining(&root));
    backup.finish(|| {});
}

#[test]
fn deletes_what_one_side_deleted_and_keeps_two_projects_made_in_one_folder() {
    let dir = TempDir::new();
    let (git, root, bare, backup) = backed_up(&dir);
    let two = format!(
        "{}\n",
        manifest_by_path(&["First Draft.tir", "Rewrite.tir"])
    );
    fs::write(root.join(SALT_JSON), two).unwrap();
    edit(&root, &draft_fixture("base", 1));
    fs::write(
        root.join("Salt Line/drafts/Rewrite.tir"),
        draft_fixture("rewrite", 1),
    )
    .unwrap();
    fs::write(root.join("Salt Line/drafts/Rewrite.fountain"), "REWRITE\n").unwrap();
    backup.changed();
    backup.now();
    let untitled = project_fixture("Untitled Screenplay", 1);
    push_files(
        &dir,
        &laptop(&dir, &bare),
        &[
            ("Salt Line/drafts/Rewrite.tir", None),
            ("Salt Line/drafts/Rewrite.fountain", None),
            (SALT_JSON, Some(&project_fixture("Salt Line", 1))),
            ("Untitled Screenplay/project.json", Some(&untitled)),
            (
                "Untitled Screenplay/drafts/First Draft.tir",
                Some(&draft_fixture("laptop", 1)),
            ),
        ],
    );
    fs::create_dir_all(root.join("Untitled Screenplay/drafts")).unwrap();
    fs::write(root.join("Untitled Screenplay/project.json"), &untitled).unwrap();
    fs::write(
        root.join("Untitled Screenplay/drafts/First Draft.tir"),
        draft_fixture("desktop", 1),
    )
    .unwrap();
    backup.changed();
    assert_eq!(backup.now().unwrap().state, State::Diverged);
    let (ours, theirs, divergence) = described(&backup);
    let rewrite = divergence
        .changes
        .iter()
        .find(|sides| sides.path == "Salt Line/drafts/Rewrite.tir")
        .unwrap();
    assert!(rewrite.ours == rewrite.base && rewrite.theirs.is_none());
    let source = |side, path: &str| {
        Some(sync::combine::Source::Side {
            side,
            path: path.into(),
            optional: false,
        })
    };
    let write = |path: &str, source| sync::combine::PlannedWrite {
        path: path.into(),
        source,
    };
    let plan = sync::combine::Plan {
        ours,
        theirs,
        writes: vec![
            write("Salt Line/drafts/Rewrite.tir", None),
            write("Salt Line/drafts/Rewrite.fountain", None),
            write(
                SALT_JSON,
                Some(sync::combine::Source::Text {
                    text: project_fixture("Salt Line", 1),
                }),
            ),
            write(
                "Untitled Screenplay 2/drafts/First Draft.tir",
                source(
                    sync::combine::Side::Ours,
                    "Untitled Screenplay/drafts/First Draft.tir",
                ),
            ),
            write(
                "Untitled Screenplay 2/project.json",
                Some(sync::combine::Source::Text {
                    text: project_fixture("Untitled Screenplay 2", 1),
                }),
            ),
            write(
                "Untitled Screenplay/drafts/First Draft.tir",
                source(
                    sync::combine::Side::Theirs,
                    "Untitled Screenplay/drafts/First Draft.tir",
                ),
            ),
        ],
        notes: serde_json::Value::Null,
        refused: None,
    };
    assert!(matches!(
        backup.combine(plan),
        sync::combine::Combination::Combined { .. }
    ));
    assert!(!root.join("Salt Line/drafts/Rewrite.tir").exists());
    assert!(!root.join("Salt Line/drafts/Rewrite.fountain").exists());
    assert_eq!(
        fs::read_to_string(root.join("Untitled Screenplay/drafts/First Draft.tir")).unwrap(),
        draft_fixture("laptop", 1)
    );
    assert_eq!(
        fs::read_to_string(root.join("Untitled Screenplay 2/drafts/First Draft.tir")).unwrap(),
        draft_fixture("desktop", 1)
    );
    assert!(!git.changed(&root).unwrap());
    assert_eq!(backup.now().unwrap().state, State::BackedUp);
    let laptop = laptop(&dir, &bare);
    assert_eq!(library_files(&laptop), library_files(&root));
    backup.finish(|| {});
}

#[test]
fn leaves_an_interrupted_combination_private_when_it_cannot_be_replayed() {
    let stop = |backup: &Backup, git: &Git, root: &Path, plan: &sync::combine::Plan| {
        let _library = backup.library.one_at_a_time();
        stopping_after_write(2, || sync::combine::combine(git, root, BRANCH, plan))
    };
    let dir = TempDir::new();
    let (git, root, _, backup) = diverged(&dir);
    let (ours, theirs, _) = described(&backup);
    let plan = clash_plan(&ours, &theirs);
    stop(&backup, &git, &root, &plan);
    fs::write(root.join("dictionary.txt"), "Brann\nCiarán\n").unwrap();
    let sync::describe::Described::Unfinished { plan: again } = backup.describe() else {
        panic!("the stopped plan was lost");
    };
    assert!(matches!(
        backup.combine(again),
        sync::combine::Combination::Failed { .. }
    ));
    assert!(sync::combine::combining(&root));
    backup.now();
    assert_eq!(git.head_id(&root), plan.ours);
    assert_eq!(
        fs::read_to_string(root.join("dictionary.txt")).unwrap(),
        "Brann\nCiarán\n"
    );
    backup.finish(|| {});

    let dir = TempDir::new();
    let (git, root, _, backup) = diverged(&dir);
    let (ours, theirs, _) = described(&backup);
    let plan = clash_plan(&ours, &theirs);
    stop(&backup, &git, &root, &plan);
    let base = elsewhere(&dir, &root, &["merge-base", &ours, &theirs]);
    elsewhere(
        &dir,
        &root,
        &["update-ref", "refs/remotes/origin/main", &base],
    );
    assert_eq!(backup.combine(plan), sync::combine::Combination::Stale);
    assert!(sync::combine::combining(&root));
    assert_eq!(git.head_id(&root), ours);
    backup.finish(|| {});
}

#[test]
fn pauses_when_githubs_history_and_this_librarys_share_no_beginning() {
    let dir = TempDir::new();
    let (_, root, bare, backup) = backed_up(&dir);
    let other = dir.0.join("other");
    elsewhere(
        &dir,
        &dir.0,
        &["init", "-q", "--initial-branch", BRANCH, "other"],
    );
    fs::write(other.join("dictionary.txt"), "Aoife\n").unwrap();
    elsewhere(&dir, &other, &["add", "dictionary.txt"]);
    elsewhere(&dir, &other, &["commit", "-q", "-m", "Elsewhere"]);
    elsewhere(
        &dir,
        &other,
        &["push", "-q", "-f", bare.to_str().unwrap(), BRANCH],
    );
    edit(&root, &draft_fixture("desktop", 1));
    backup.changed();
    assert_eq!(backup.now().unwrap().state, State::Diverged);
    assert!(matches!(
        backup.describe(),
        sync::describe::Described::Refused { .. }
    ));
    let status = backup.status();
    assert_eq!(status.state, State::Paused);
    assert!(status.refused.unwrap().contains("don’t share a beginning"));
    assert_eq!(backup.now().unwrap().state, State::Paused);
    backup.finish(|| {});
}

#[test]
fn pauses_with_the_reason_the_page_will_not_combine() {
    let dir = TempDir::new();
    let (_, root, _, backup) = diverged(&dir);
    let (ours, theirs, _) = described(&backup);
    let reason = "Both computers changed “.gitignore”.".to_owned();
    let plan = sync::combine::Plan {
        writes: Vec::new(),
        refused: Some(reason.clone()),
        ..clash_plan(&ours, &theirs)
    };
    assert_eq!(
        backup.combine(plan),
        sync::combine::Combination::Refused {
            reason: reason.clone()
        }
    );
    let status = backup.status();
    assert_eq!(status.state, State::Paused);
    assert_eq!(status.refused, Some(reason.clone()));
    assert_eq!(backup.now().unwrap().refused, Some(reason));
    edit(&root, &draft_fixture("desktop again", 1));
    backup.changed();
    let status = backup.now().unwrap();
    assert_eq!(status.state, State::Diverged);
    assert_eq!(status.refused, None);
    backup.finish(|| {});
}

#[test]
fn a_push_that_fails_once_a_pause_is_mended_is_tried_again_like_any_other() {
    let dir = TempDir::new();
    let (git, root, bare, backup) = backed_up(&dir);
    push_from_the_laptop(&dir, &bare);
    edit(&root, &draft_fixture("On the desktop", 1));
    assert_eq!(backup.now().unwrap().state, State::Diverged);
    let (ours, theirs, _) = described(&backup);
    let plan = sync::combine::Plan {
        writes: Vec::new(),
        refused: Some("Both computers changed “.gitignore”.".into()),
        ..clash_plan(&ours, &theirs)
    };
    backup.combine(plan);
    assert_eq!(backup.status().state, State::Paused);
    pull_in_a_terminal(&dir, &root);
    receive_pack(&dir, Some(OFFLINE));
    let status = backup.now().unwrap();
    assert_eq!(status.state, State::Offline, "{status:?}");
    receive_pack(&dir, None);
    wait_until("the push", || {
        elsewhere(&dir, &bare, &["rev-parse", BRANCH]) == git.head_id(&root)
    });
    wait_until("the status", || backup.status().state == State::BackedUp);
    backup.finish(|| {});
}

#[test]
fn waits_longer_after_each_failure_up_to_five_minutes() {
    let seconds = |failures| TIMING.retry_after(failures).as_secs();
    let pauses: Vec<_> = (0..6).map(seconds).collect();
    assert_eq!(pauses, [30, 60, 120, 240, 300, 300]);
    assert_eq!(seconds(u32::MAX), 300);
}

#[test]
fn a_save_while_recording_stays_pending() {
    let dir = TempDir::new();
    let started = dir.0.join("committing");
    let release = dir.0.join("release");
    let script = format!(
        "for arg; do\n\
         \tif [ \"$arg\" = commit ]; then\n\
         \t\t: > '{}'\n\
         \t\twhile [ ! -e '{}' ]; do sleep 0.02; done\n\
         \tfi\n\
         done",
        started.display(),
        release.display()
    );
    let git = wrapped(&dir, &script);
    let BackedUp { root, backup, .. } =
        backed_up_with(&dir, git, timing(Duration::from_secs(3600)));
    edit(&root, "{\"one\":1}\n");
    backup.changed();
    thread::scope(|threads| {
        let now = threads.spawn(|| backup.now().unwrap());
        wait_until("the commit", || started.exists());
        edit(&root, &draft_fixture("Saved during a commit", 1));
        backup.changed();
        fs::write(&release, "").unwrap();
        let status = now.join().unwrap();
        assert!(status.pending, "{status:?}");
    });
    assert!(backup.status().pending);
    backup.finish(|| {});
}

#[test]
fn pushes_on_closing_after_recording() {
    let dir = TempDir::new();
    let git = sandboxed(&dir);
    let BackedUp {
        root, bare, backup, ..
    } = backed_up_with(&dir, git.clone(), TIMING);
    edit(&root, &draft_fixture("Saved at close", 1));
    backup.changed();
    backup.finish(|| {
        assert_eq!(git.subjects(&root).len(), 2);
        assert_eq!(on_github(&dir, &bare), 2);
    });
}

#[test]
fn closes_behind_an_active_push_and_relaunches_with_the_latest_draft() {
    for (online, budget, final_push) in [
        (false, Duration::from_secs(20), false),
        (true, Duration::ZERO, false),
        (true, Duration::from_secs(20), true),
    ] {
        let dir = TempDir::new();
        let (git, root, bare) = connected(&dir);
        let instance = crate::instance::claim(&dir.0, Some(&root)).unwrap();
        let next_settings = dir.0.join("next-settings");
        let attempts = dir.0.join("pushes");
        let release = dir.0.join("release");
        let answer = if online {
            "exec git-receive-pack"
        } else {
            OFFLINE
        };
        let receive = format!(
            "echo push >> ../pushes; while [ ! -e ../release ]; do sleep 0.02; done; {answer}"
        );
        receive_pack(&dir, Some(&receive));
        let timing = Timing {
            closing_limit: budget,
            ..timing(Duration::from_secs(3600))
        };
        let (_, backup, heard) = start(&dir, git.clone(), timing);
        wait_until("the in-flight push", || attempts.exists());
        let draft = draft_fixture("The last save at close", 1);
        edit(&root, &draft);
        backup.changed();
        assert!(backup.status().pending, "the push predates the save");
        let late = lock(&heard).len();

        let relaunch = thread::scope(|threads| {
            let closing = threads.spawn(|| backup.finish(|| instance.release()));
            wait_until("the close request", || backup.shutdown.get().is_some());
            let relaunch = crate::instance::claim(&next_settings, Some(&root));
            fs::write(&release, "").unwrap();
            closing.join().unwrap();
            relaunch
        });
        assert!(matches!(
            relaunch,
            Err(crate::instance::Refused::LibraryOpen(_))
        ));
        let _reopened = crate::instance::claim(&next_settings, Some(&root)).unwrap();

        assert_eq!(
            fs::read_to_string(&attempts).unwrap().lines().count(),
            if final_push { 2 } else { 1 }
        );
        assert_eq!(
            on_github(&dir, &bare),
            usize::from(online) + usize::from(final_push)
        );
        let path = "HEAD:Salt Line/drafts/First Draft.tir";
        assert_eq!(elsewhere(&dir, &root, &["show", path]), draft.trim_end());
        assert!(!git.changed(&root).unwrap());
        assert_eq!(fully_backed_up(&backup.status()), final_push);
        if !final_push {
            assert!(!lock(&heard)[late..].iter().any(fully_backed_up));
        }

        receive_pack(&dir, None);
        let (_, reopened, _) = start(&dir, git, timing);
        wait_until("relaunch to push the final draft", || {
            fully_backed_up(&reopened.status())
        });
        assert_eq!(elsewhere(&dir, &bare, &["show", path]), draft.trim_end());
        reopened.finish(|| {});
    }
}

fn advance_inbound(dir: &TempDir, root: &Path, bare: &Path) -> String {
    let mut ignore = fs::read_to_string(root.join(".gitignore")).unwrap();
    ignore.push_str("\n# On the other computer\n");
    push_files(
        dir,
        &laptop(dir, bare),
        &[
            (".gitignore", Some(&ignore)),
            ("dictionary.txt", Some("Tomás\n")),
        ],
    );
    ignore
}

fn forward_journal(from: &str, to: &str) -> String {
    format!(r#"{{"branch":"main","from":"{from}","to":"{to}","application":{{"aliases":{{}}}}}}"#)
}

fn leave_forward_journal(backup: &Backup, root: &Path, journal: &str) {
    let _library = backup.library.one_at_a_time();
    fs::write(root.join(".git/tir-forward.json"), journal).unwrap();
}

#[test]
fn brings_in_the_original_changes_after_one_file_was_written() {
    let dir = TempDir::new();
    let (git, root, bare, backup) = backed_up(&dir);
    let before = git.head_id(&root);
    let ignore = advance_inbound(&dir, &root, &bare);
    assert_eq!(backup.now().unwrap().state, State::Behind);
    let target = git.heard(&root, BRANCH).unwrap().unwrap();
    let changes = git.diff_changes(&root, &before, &target).unwrap();
    let stopped = {
        let _library = backup.library.one_at_a_time();
        let journaled = root.clone();
        after_each_write(
            move || {
                assert!(sync::forward::forwarding(&journaled));
                Err(std::io::Error::other("Stopped after the first write"))
            },
            || sync::forward::fast_forward(&git, &root, BRANCH, &Keep::Nothing),
        )
    };
    assert!(matches!(stopped, BroughtIn::Failed { .. }), "{stopped:?}");
    assert_eq!(
        fs::read_to_string(root.join(".git/tir-forward.json")).unwrap(),
        forward_journal(&before, &target)
    );
    assert_eq!(
        fs::read_to_string(root.join("dictionary.txt")).unwrap(),
        "Tomás\n"
    );
    assert_ne!(fs::read_to_string(root.join(".gitignore")).unwrap(), ignore);
    assert_eq!(git.head_id(&root), before);
    assert_eq!(backup.now().unwrap().state, State::Behind);
    assert_eq!(git.head_id(&root), before);
    assert_eq!(elsewhere(&dir, &bare, &["rev-parse", BRANCH]), target);
    assert_eq!(
        backup.recover_inbound(),
        Some(BroughtIn::Updated {
            changes,
            moves: Vec::new()
        })
    );
    assert_eq!(git.head_id(&root), target);
    assert_eq!(fs::read_to_string(root.join(".gitignore")).unwrap(), ignore);
    assert!(!git.changed(&root).unwrap());
    assert!(!sync::forward::forwarding(&root));
    backup.finish(|| {});
}

#[test]
fn reconciles_a_published_branch_with_its_old_index() {
    let dir = TempDir::new();
    let (git, root, bare, backup) = backed_up(&dir);
    advance_inbound(&dir, &root, &bare);
    assert_eq!(backup.now().unwrap().state, State::Behind);
    let before = git.head_id(&root);
    let target = git.heard(&root, BRANCH).unwrap().unwrap();
    let changes = git.diff_changes(&root, &before, &target).unwrap();
    let index_lock = root.join(".git/index.lock");
    let stopped = {
        let _library = backup.library.one_at_a_time();
        fs::write(&index_lock, "").unwrap();
        sync::forward::fast_forward(&git, &root, BRANCH, &Keep::Nothing)
    };
    assert!(matches!(stopped, BroughtIn::Failed { .. }), "{stopped:?}");
    assert_eq!(git.head_id(&root), target);
    assert!(!git.staged(&root).is_empty());
    assert_eq!(backup.now().unwrap().state, State::Behind);
    assert_eq!(git.head_id(&root), target);
    fs::remove_file(index_lock).unwrap();
    assert_eq!(
        backup.recover_inbound(),
        Some(BroughtIn::Updated {
            changes,
            moves: Vec::new()
        })
    );
    assert!(git.staged(&root).is_empty());
    assert_eq!(git.head_id(&root), target);
    assert!(!git.changed(&root).unwrap());
    assert!(!sync::forward::forwarding(&root));
    backup.finish(|| {});
}

#[test]
fn an_ignored_incoming_path_obstructs_before_any_write() {
    let dir = TempDir::new();
    let (git, root, bare, backup) = backed_up(&dir);
    fs::write(
        root.join(".gitignore"),
        format!("{IGNORE}/dictionary.txt\n"),
    )
    .unwrap();
    backup.changed();
    backup.now();
    let old_ignore = fs::read(root.join(".gitignore")).unwrap();
    advance_inbound(&dir, &root, &bare);
    assert_eq!(backup.now().unwrap().state, State::Behind);
    let before = git.head_id(&root);
    fs::write(root.join("dictionary.txt"), "Tomás\n").unwrap();
    let result = backup.bring_in(&Keep::Nothing);
    assert!(matches!(result, BroughtIn::Failed { .. }), "{result:?}");
    assert_eq!(git.head_id(&root), before);
    assert_eq!(fs::read(root.join(".gitignore")).unwrap(), old_ignore);
    assert_eq!(
        fs::read_to_string(root.join("dictionary.txt")).unwrap(),
        "Tomás\n"
    );
    assert!(!git.changed(&root).unwrap());
    assert!(!sync::forward::forwarding(&root));
    backup.finish(|| {});
}

#[test]
fn keeps_an_unreadable_incoming_journal_and_does_not_commit_the_partial_tree() {
    let dir = TempDir::new();
    let (git, root, bare, backup) = backed_up(&dir);
    let old = git.head_id(&root);
    let journal = root.join(".git/tir-forward.json");
    {
        let _library = backup.library.one_at_a_time();
        fs::write(&journal, "{unreadable").unwrap();
        fs::write(root.join("dictionary.txt"), "Partial\n").unwrap();
    }
    assert!(matches!(
        backup.recover_inbound(),
        Some(BroughtIn::Failed { .. })
    ));
    assert_eq!(backup.now().unwrap().state, State::Behind);
    assert_eq!(git.head_id(&root), old);
    assert_eq!(on_github(&dir, &bare), 1);
    assert_eq!(fs::read_to_string(journal).unwrap(), "{unreadable");
    backup.finish(|| {});
}

#[test]
fn keeps_a_forward_journal_whose_start_does_not_lead_to_its_end() {
    let dir = TempDir::new();
    let (git, root, bare, backup) = backed_up(&dir);
    let before = git.head_id(&root);
    let ignore = fs::read(root.join(".gitignore")).unwrap();
    advance_inbound(&dir, &root, &bare);
    assert_eq!(backup.now().unwrap().state, State::Behind);
    let target = git.heard(&root, BRANCH).unwrap().unwrap();
    for (from, to) in [(&before, &before), (&target, &before)] {
        let journal = forward_journal(from, to);
        leave_forward_journal(&backup, &root, &journal);
        assert_eq!(
            backup.recover_inbound(),
            Some(BroughtIn::Failed {
                reason: "Tir cannot read the unfinished incoming changes. It has kept the plan \
                         and will not record a partly changed library."
                    .into()
            }),
            "{journal}"
        );
        assert_eq!(
            fs::read_to_string(root.join(".git/tir-forward.json")).unwrap(),
            journal
        );
    }
    assert_eq!(git.head_id(&root), before);
    assert_eq!(fs::read(root.join(".gitignore")).unwrap(), ignore);
    assert!(!root.join("dictionary.txt").exists());
    backup.finish(|| {});
}

#[test]
fn finishes_bringing_in_changes_only_on_their_branch_with_nothing_else_under_way() {
    let dir = TempDir::new();
    let (git, root, bare, backup) = backed_up(&dir);
    let before = git.head_id(&root);
    let ignore = advance_inbound(&dir, &root, &bare);
    assert_eq!(backup.now().unwrap().state, State::Behind);
    let target = git.heard(&root, BRANCH).unwrap().unwrap();
    let changes = git.diff_changes(&root, &before, &target).unwrap();
    leave_forward_journal(&backup, &root, &forward_journal(&before, &target));
    let refused = |under_way: &str| {
        assert_eq!(
            backup.recover_inbound(),
            Some(BroughtIn::Failed {
                reason: "Tir cannot finish bringing in changes while another git operation or \
                         branch is active."
                    .into()
            }),
            "{under_way}"
        );
    };
    for marker in ["tir-combine.json", "MERGE_HEAD"] {
        let marker = root.join(".git").join(marker);
        fs::write(&marker, "").unwrap();
        refused(&marker.display().to_string());
        fs::remove_file(marker).unwrap();
    }
    elsewhere(&dir, &root, &["checkout", "-q", "-b", "elsewhere"]);
    refused("another branch");
    elsewhere(&dir, &root, &["checkout", "-q", BRANCH]);
    assert_eq!(git.head_id(&root), before);
    assert!(!root.join("dictionary.txt").exists());
    assert_eq!(
        backup.recover_inbound(),
        Some(BroughtIn::Updated {
            changes,
            moves: Vec::new()
        })
    );
    assert_eq!(git.head_id(&root), target);
    assert_eq!(fs::read_to_string(root.join(".gitignore")).unwrap(), ignore);
    backup.finish(|| {});
}

#[test]
fn either_journal_counts_as_unfinished_when_tir_cannot_look_for_it() {
    use std::os::unix::fs::PermissionsExt;
    let dir = TempDir::new();
    let (_, root) = recorded(&dir);
    let repository = root.join(".git");
    fs::set_permissions(&repository, fs::Permissions::from_mode(0o600)).unwrap();
    let unfinished = (
        sync::forward::forwarding(&root),
        sync::combine::combining(&root),
        sync::unfinished(&root),
    );
    fs::set_permissions(&repository, fs::Permissions::from_mode(0o755)).unwrap();
    assert_eq!(unfinished, (true, true, true));
}
