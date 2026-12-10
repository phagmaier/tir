use super::dictionary::DICTIONARY;
use super::names::drafts_dir;
use super::project::read_project;
use super::{DRAFT, DRAFTS, Library, PROJECT};
use crate::error::Error;
use crate::git::Git;
use crate::git::tree::DatedDraft;
use serde::Serialize;
use std::collections::BTreeMap;
use std::fs;
use std::hash::{DefaultHasher, Hasher};
use std::io;
use std::os::unix::fs::MetadataExt;
use std::path::Path;
use std::time::UNIX_EPOCH;

#[derive(Serialize, Debug, Default, PartialEq)]
pub(crate) struct Listing {
    pub(super) names: Vec<String>,
    pub(super) projects: Vec<Listed>,
}

#[derive(Serialize, Debug, PartialEq)]
pub(super) struct Listed {
    pub(super) folder: String,
    pub(super) text: Option<String>,
    pub(super) problem: Option<String>,
    pub(super) files: Vec<String>,
    pub(super) edited: BTreeMap<String, f64>,
    pub(super) version: String,
}

impl Library {
    pub(super) fn date(&self, root: &Path, git: &Git, listing: &mut Listing) {
        let drafts = listing.projects.iter_mut().flat_map(|project| {
            let folder = project.folder.as_str();
            project
                .edited
                .iter_mut()
                .map(move |(file, edited)| DatedDraft {
                    folder,
                    file,
                    edited,
                })
        });
        self.draft_dates
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .prefer_committed(git, root, drafts);
    }
}

pub(super) fn list(root: &Path) -> io::Result<Listing> {
    let mut listing = Listing::default();
    let entries = match fs::read_dir(root) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(listing),
        entries => entries?,
    };
    for entry in entries {
        let entry = entry?;
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        if name.starts_with('.') {
            continue;
        }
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
    let version = project_version(dir).unwrap_or_default();
    let (text, problem) = match read_project(dir) {
        Ok(text) => (Some(text), None),
        Err(error) => (None, Some(project_file_problem(&error))),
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

fn project_file_problem(error: &Error) -> String {
    match error {
        Error::Refused(_) => "The project file is a link or a folder, not a file.".to_string(),
        Error::Io(cause) if cause.kind() == io::ErrorKind::NotFound => {
            "The project file is missing.".to_string()
        }
        Error::Io(cause) if cause.kind() == io::ErrorKind::InvalidData => {
            "The project file is damaged: it is not UTF-8 text.".to_string()
        }
        _ => format!("The project file could not be read ({error})."),
    }
}

pub(super) fn project_version(dir: &Path) -> io::Result<String> {
    fn entries(hasher: &mut DefaultHasher, dir: &Path, drafts: bool) -> io::Result<()> {
        let mut found = fs::read_dir(dir)?
            .map(|entry| {
                let entry = entry?;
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

pub(super) fn entry_names(dir: &Path) -> io::Result<Vec<String>> {
    let mut names = Vec::new();
    for entry in fs::read_dir(dir)? {
        if let Ok(name) = entry?.file_name().into_string() {
            names.push(name);
        }
    }
    names.sort();
    Ok(names)
}

pub(crate) fn foreign_entry(root: &Path) -> io::Result<Option<String>> {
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library::draft::write_draft;
    use crate::library::fixtures::*;
    use crate::library::project::{create_project, rename_project};
    use std::os::unix::fs::symlink;

    #[test]
    fn lists_when_each_draft_was_last_written() {
        let trial = Trial::new();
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

        let slept = std::time::Duration::from_millis(50);
        std::thread::sleep(slept);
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
        let filesystem_clock_lag = 20.0;
        assert!(
            saved - first > slept.as_secs_f64() * 1e3 - filesystem_clock_lag,
            "{first} {saved}"
        );
    }

    #[test]
    fn clone_and_pull_show_each_drafts_own_date_without_hiding_local_edits() {
        use crate::test_support::{elsewhere, github, sandboxed};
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
        elsewhere(&trial.dir, &other, &["add", "--", FIRST_PATH]);
        check_local_dates();
    }

    #[test]
    fn a_merge_pull_shows_each_pulled_drafts_own_date() {
        use crate::test_support::{elsewhere, github, sandboxed};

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
    fn lists_every_folder_and_what_is_wrong_with_one() {
        let trial = Trial::new();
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
        fs::create_dir_all(trial.root.join("Linked file")).unwrap();
        symlink(
            trial.outside.join(PROJECT),
            trial.root.join("Linked file/project.json"),
        )
        .unwrap();
        symlink(&trial.outside, trial.root.join("Linked file/drafts")).unwrap();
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
                    p.problem.as_deref(),
                    p.files.len(),
                )
            })
            .collect();
        assert_eq!(
            shown,
            [
                ("Damaged", Some("{\"format\": \"tir-pro"), None, 2),
                ("Empty", None, Some("The project file is missing."), 0),
                (
                    "Latin-1",
                    None,
                    Some("The project file is damaged: it is not UTF-8 text."),
                    0
                ),
                (
                    "Linked file",
                    None,
                    Some("The project file is a link or a folder, not a file."),
                    0
                ),
                ("Salt Line", Some(SALT), None, 2),
            ]
        );
    }

    #[test]
    fn lists_no_entry_whose_name_is_not_utf8() {
        use std::ffi::OsStr;
        use std::os::unix::ffi::OsStrExt;
        let trial = Trial::new();
        fs::create_dir(trial.root.join(OsStr::from_bytes(b"Tom\xe1s"))).unwrap();
        let listing = list(&trial.root).unwrap();
        assert_eq!(listing.names, ["Salt Line"]);
        assert_eq!(listing.projects.len(), 1);
    }

    #[test]
    fn names_the_first_entry_that_is_none_of_tirs() {
        let trial = Trial::new();
        fs::create_dir_all(trial.root.join(".git/objects")).unwrap();
        fs::write(trial.root.join(".gitignore"), "*.tmp\n").unwrap();
        fs::write(trial.root.join("dictionary.txt.42-0.tmp"), "").unwrap();
        fs::write(trial.root.join(DICTIONARY), "Okafor\n").unwrap();
        fs::create_dir_all(trial.root.join("Unreadable")).unwrap();
        fs::write(trial.root.join("Unreadable/project.json"), b"\xff").unwrap();
        fs::create_dir_all(trial.root.join("Drafts only/drafts")).unwrap();
        assert_eq!(foreign_entry(&trial.root).unwrap(), None);
        fs::create_dir(trial.root.join("Research")).unwrap();
        assert_eq!(
            foreign_entry(&trial.root).unwrap().as_deref(),
            Some("Research")
        );
        fs::write(trial.root.join("README.md"), "notes").unwrap();
        assert_eq!(
            foreign_entry(&trial.root).unwrap().as_deref(),
            Some("README.md")
        );
        symlink(&trial.outside, trial.root.join("Linked")).unwrap();
        assert_eq!(
            foreign_entry(&trial.root).unwrap().as_deref(),
            Some("Linked")
        );
    }
}
