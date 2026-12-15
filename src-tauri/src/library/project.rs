use super::listing::project_version;
use super::names::{copy_of, draft_entry, entry, project_dir, regular_file};
use super::{
    COPY, Checked, DRAFT, DRAFTS, PROJECT, PROJECT_FORMAT_NAME, make_library, set_aside_and_check,
    taken,
};
use crate::error::Error;
use crate::files;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

pub(super) fn create_project(
    root: &Path,
    folder: &str,
    project: &str,
    draft: &str,
    text: &str,
    copy: &str,
) -> Result<Option<String>, Error> {
    let dir = root.join(entry(folder)?);
    let draft = draft_entry(draft)?;
    make_library(root)?;
    let staged = claim_new_project_dir(root)?;
    let made = write_staged_project(&staged, project, draft, text, copy)
        .and_then(|()| files::move_new(&staged, &dir).map_err(|error| taken(&dir, error)));
    if let Err(error) = made {
        let _ = fs::remove_dir_all(&staged);
        return Err(error);
    }
    Ok(files::sync_dir(root).err().map(|error| {
        format!(
            "The project is in folder “{folder}”, but Tir could not sync the library folder. \
             The project might not survive a system crash: {error}"
        )
    }))
}

fn write_staged_project(
    staged: &Path,
    project: &str,
    draft: &str,
    text: &str,
    copy: &str,
) -> Result<(), Error> {
    let drafts = staged.join(DRAFTS);
    let file = drafts.join(draft);
    fs::create_dir(&drafts)?;
    files::publish(&file, text.as_bytes())?;
    files::publish(&copy_of(&file), copy.as_bytes())?;
    files::sync_dir(&drafts)?;
    files::publish(&staged.join(PROJECT), project.as_bytes())?;
    Ok(files::sync_dir(staged)?)
}

pub(super) fn write_project(
    root: &Path,
    folder: &str,
    change: ManifestChange<'_>,
) -> Result<(), Error> {
    let dir = project_dir(root, folder)?;
    unchanged(&dir, change.was)?;
    publish_project(&dir, change)
}

#[derive(Debug, Serialize)]
pub(crate) struct ProjectRename {
    pub(super) folder: String,
    renamed: bool,
    warning: Option<String>,
}

pub(super) fn rename_project(
    root: &Path,
    folder: &str,
    to: &str,
    change: ManifestChange<'_>,
) -> Result<ProjectRename, Error> {
    let dir = project_dir(root, folder)?;
    let moved = root.join(entry(to)?);
    unchanged(&dir, change.was)?;
    if folder != to
        && let Err(error) = files::move_new(&dir, &moved)
    {
        if error.kind() != io::ErrorKind::AlreadyExists || !files::spelling_alias(&dir, &moved)? {
            return Err(taken(&moved, error));
        }
        let staged = stage_project(root, &dir)?;
        let second_hop = files::sync_dir(root)
            .map_err(Error::from)
            .and_then(|()| files::move_new(&staged, &moved).map_err(|error| taken(&moved, error)));
        if let Err(error) = second_hop {
            return Ok(incomplete_project_rename(files::shown_name(&staged), error));
        }
    }
    let named = files::sync_dir(root)
        .map_err(|error| Error::Other(format!("Tir could not sync the library folder: {error}")))
        .and_then(|()| publish_manifest(&moved, change));
    if let Err(error) = named {
        if folder == to {
            return Err(error);
        }
        return Ok(incomplete_project_rename(to.to_owned(), error));
    }
    Ok(ProjectRename {
        folder: to.to_owned(),
        renamed: true,
        warning: files::sync_dir(&moved).err().map(|error| {
            format!(
                "The new name is in place, but Tir could not sync the project folder. \
                 The name might not survive a system crash: {error}"
            )
        }),
    })
}

fn incomplete_project_rename(folder: String, error: Error) -> ProjectRename {
    ProjectRename {
        warning: Some(format!(
            "The project moved to folder “{folder}”, but its project name is unchanged. \
             Retry Rename from that folder to finish: {error}"
        )),
        folder,
        renamed: false,
    }
}

fn stage_project(root: &Path, from: &Path) -> io::Result<PathBuf> {
    files::claim_first_free(
        |tag| root.join(format!("Tir rename {tag}")),
        |path| files::move_new(from, path),
    )
    .map(|(path, ())| path)
}

pub(super) fn delete_project(root: &Path, folder: &str, version: &str) -> Result<(), Error> {
    let dir = project_dir(root, folder)?;
    still_as_listed(&dir, folder, version)?;
    let declared = declared_format(&dir, folder)?;
    refuse_unless_only_tir_files(&dir, folder, declared)?;
    let checked = set_aside_and_check(
        &dir,
        |dir| move_to_trash(root, dir),
        |trash| Ok(still_as_listed(trash, folder, version).err()),
    )?;
    match checked {
        Checked::Unchanged(trash) => {
            let _ = files::sync_dir(root);
            let _ = fs::remove_dir_all(&trash);
            Ok(())
        }
        Checked::PutBack(why) => {
            let _ = files::sync_dir(root);
            Err(why)
        }
        Checked::NotPutBack { aside, error } => Err(Error::Other(format!(
            "“{folder}” changed as Tir deleted it, and Tir could not put it back: it is in \
             the library's hidden folder “{}” ({}).",
            files::shown_name(&aside),
            taken(&dir, error)
        ))),
    }
}

fn still_as_listed(dir: &Path, folder: &str, version: &str) -> Result<(), Error> {
    let changed = || {
        Error::Changed(format!(
            "“{folder}” changed after the list was shown, so Tir deleted nothing. Look at it \
             again in the list, then delete it if you still want to."
        ))
    };
    match project_version(dir) {
        Ok(now) if now == version => Ok(()),
        Ok(_) => Err(changed()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Err(changed()),
        Err(error) => Err(io::Error::new(
            error.kind(),
            format!("Tir could not read “{folder}”, so it deleted nothing: {error}"),
        )
        .into()),
    }
}

fn move_to_trash(root: &Path, dir: &Path) -> io::Result<PathBuf> {
    claim_hidden(root, "deleting", |trash| files::move_new(dir, trash))
}

#[derive(Clone, Copy)]
enum Declared {
    TirProject,
    NothingReadable,
}

fn refuse_unless_only_tir_files(dir: &Path, folder: &str, declared: Declared) -> Result<(), Error> {
    let Holdings {
        strays,
        holds_draft,
    } = Holdings::of(dir)?;
    if !strays.is_empty() {
        return Err(strays_refused(folder, &strays, declared));
    }
    if matches!(declared, Declared::NothingReadable) && !holds_draft {
        return Err(Error::Refused(format!(
            "“{folder}” may not be a Tir project: its project file does not say so, and the \
             folder holds no draft. If it is a damaged Tir project, it has no script to keep: \
             remove its folder outside Tir."
        )));
    }
    Ok(())
}

fn declared_format(dir: &Path, folder: &str) -> Result<Declared, Error> {
    let manifest = dir.join(PROJECT);
    if !fs::symlink_metadata(&manifest).is_ok_and(|metadata| metadata.is_file()) {
        return Err(Error::Refused(format!(
            "“{folder}” is not a Tir project: it has no project file."
        )));
    }
    match readable_format(&manifest).as_deref() {
        Some(PROJECT_FORMAT_NAME) => Ok(Declared::TirProject),
        Some(_) => Err(Error::Refused(format!(
            "“{folder}” is not a Tir project: its project file uses a different format."
        ))),
        None => Ok(Declared::NothingReadable),
    }
}

#[derive(Deserialize)]
struct DeclaredFormat {
    format: Option<String>,
}

fn readable_format(manifest: &Path) -> Option<String> {
    let file = fs::File::open(manifest).ok()?;
    let declared: DeclaredFormat = serde_json::from_reader(io::BufReader::new(file)).ok()?;
    declared.format.filter(|format| !format.is_empty())
}

fn strays_refused(folder: &str, strays: &[String], declared: Declared) -> Error {
    let what = naming(strays);
    let them = if strays.len() == 1 { "that" } else { "those" };
    Error::Refused(match declared {
        Declared::NothingReadable => format!(
            "“{folder}” may not be a Tir project: its project file does not say so, and \
             the folder holds {what}, which Tir does not make. If it is a damaged Tir \
             project, move {them} out of its folder, then delete it again."
        ),
        Declared::TirProject => format!(
            "“{folder}” also holds {what}, which Tir does not make, so Tir deleted \
             nothing. Move {them} out of the project's folder, then delete the project \
             again."
        ),
    })
}

#[derive(Default)]
struct Holdings {
    strays: Vec<String>,
    holds_draft: bool,
}

impl Holdings {
    fn of(dir: &Path) -> io::Result<Self> {
        let mut holdings = Holdings::default();
        for entry in fs::read_dir(dir)? {
            let entry = entry?;
            let name = entry.file_name();
            let kind = entry.file_type()?;
            match name.to_str() {
                Some(DRAFTS) if kind.is_dir() => holdings.take_drafts(&entry.path())?,
                Some(name)
                    if kind.is_file()
                        && files::temporary_target(name).unwrap_or(name) == PROJECT => {}
                _ => holdings.strays.push(name.to_string_lossy().into_owned()),
            }
        }
        holdings.strays.sort();
        Ok(holdings)
    }

    fn take_drafts(&mut self, drafts: &Path) -> io::Result<()> {
        for file in fs::read_dir(drafts)? {
            let file = file?;
            let name = file.file_name();
            let is_file = file.file_type()?.is_file();
            match name.to_str().filter(|_| is_file) {
                Some(name) if visible_kind(name, &[DRAFT]) => self.holds_draft = true,
                Some(name)
                    if visible_kind(
                        files::temporary_target(name).unwrap_or(name),
                        &[DRAFT, COPY],
                    ) => {}
                _ => self
                    .strays
                    .push(format!("{DRAFTS}/{}", name.to_string_lossy())),
            }
        }
        Ok(())
    }
}

fn visible_kind(name: &str, kinds: &[&str]) -> bool {
    !name.starts_with('.') && kinds.iter().any(|kind| name.ends_with(kind))
}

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

pub(super) fn read_project(dir: &Path) -> Result<String, Error> {
    Ok(files::read_text(regular_file(&dir.join(PROJECT))?)?)
}

#[derive(Clone, Copy)]
pub(super) struct ManifestChange<'a> {
    pub(super) was: &'a str,
    pub(super) now: &'a str,
}

impl ManifestChange<'_> {
    pub(super) fn undone(self) -> Self {
        ManifestChange {
            was: self.now,
            now: self.was,
        }
    }
}

pub(super) fn unchanged(dir: &Path, was: &str) -> Result<(), Error> {
    if fs::read(regular_file(&dir.join(PROJECT))?)? == was.as_bytes() {
        Ok(())
    } else {
        Err(project_changed(dir))
    }
}

fn project_changed(dir: &Path) -> Error {
    Error::Changed(format!(
        "“{}” changed since Tir last read it.",
        files::shown_name(dir)
    ))
}

pub(super) fn publish_manifest(dir: &Path, change: ManifestChange<'_>) -> Result<(), Error> {
    files::publish_if(
        &dir.join(PROJECT),
        change.now.as_bytes(),
        |held| held == change.was.as_bytes(),
        || project_changed(dir),
    )
}

pub(super) fn publish_project(dir: &Path, change: ManifestChange<'_>) -> Result<(), Error> {
    publish_manifest(dir, change)?;
    let _ = files::sync_dir(dir);
    Ok(())
}

pub(super) fn may_have_published(dir: &Path, change: ManifestChange<'_>) -> bool {
    files::held(&dir.join(PROJECT), |held| held == change.now.as_bytes()).unwrap_or(true)
}

fn claim_new_project_dir(root: &Path) -> io::Result<PathBuf> {
    claim_hidden(root, "creating", |staged| fs::create_dir(staged))
}

fn claim_hidden(
    root: &Path,
    operation: &str,
    claim: impl FnMut(&Path) -> io::Result<()>,
) -> io::Result<PathBuf> {
    files::claim_first_free(|tag| root.join(format!(".{operation}.{tag}.tmp")), claim)
        .map(|(path, ())| path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library::draft::{
        create_draft, delete_draft, read_draft, rename_draft, write_draft,
    };
    use crate::library::fingerprint;
    use crate::library::fixtures::*;
    use crate::library::listing::{Listing, entry_names, list};
    use crate::test_support::{
        TempDir, failing_syncs, folding_case, pull, racing, refusing_renames, snapshot,
        without_noreplace,
    };
    use std::fs::OpenOptions;
    use std::os::unix::fs::symlink;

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
        let listing = list(&root).unwrap();
        assert_eq!(listing.names, ["Salt Line"]);
        let [project] = listing.projects.as_slice() else {
            panic!("one project: {:?}", listing.projects);
        };
        assert_eq!(project.folder, "Salt Line");
        assert_eq!(project.text.as_deref(), Some(SALT));
        assert_eq!(project.problem, None);
        assert_eq!(project.files, ["First Draft.fountain", "First Draft.tir"]);
        assert_eq!(
            project.edited.keys().collect::<Vec<_>>(),
            ["First Draft.tir"]
        );
        assert!(!project.version.is_empty());
    }

    #[test]
    fn a_staged_project_whose_directory_does_not_sync_is_not_published() {
        let trial = Trial::new();
        let root = trial.root.clone();
        let result = failing_syncs(
            move |dir| dir.parent() == Some(root.as_path()),
            || {
                create_project(
                    &trial.root,
                    "Tide Line",
                    TIDE,
                    "First Draft.tir",
                    REWRITE,
                    REWRITE_COPY,
                )
            },
        );
        assert!(result.is_err());
        assert_eq!(trial.names(""), ["Salt Line"]);
        create_tide_line(&trial.root);
        assert_eq!(trial.names(""), ["Salt Line", "Tide Line"]);
        assert_eq!(trial.read("Tide Line/drafts/First Draft.tir"), REWRITE);
    }

    #[test]
    fn a_created_project_is_openable_after_the_library_sync_fails() {
        let trial = Trial::new();
        let root = trial.root.clone();
        let warning = failing_syncs(
            move |dir| dir == root,
            || {
                create_project(
                    &trial.root,
                    "Tide Line",
                    TIDE,
                    "First Draft.tir",
                    REWRITE,
                    REWRITE_COPY,
                )
            },
        )
        .unwrap()
        .unwrap();
        assert!(warning.contains("Input/output error"), "{warning}");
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
    fn never_makes_a_project_over_anything_already_there() {
        let trial = Trial::new();
        fs::write(trial.root.join("README.md"), "notes").unwrap();
        for folder in ["Salt Line", "README.md"] {
            let error =
                create_project(&trial.root, folder, TIDE, "Other.tir", REWRITE, "").unwrap_err();
            assert!(matches!(error, Error::Taken(_)), "{folder}: {error}");
        }
        assert_eq!(trial.names(""), ["README.md", "Salt Line"]);
        assert_eq!(trial.read("README.md"), "notes");
        trial.assert_salt_line_untouched();
    }

    #[test]
    fn a_project_that_fails_to_be_made_leaves_nothing() {
        let trial = Trial::new();
        let long = name_whose_temporary_file_is_too_long();
        assert!(create_project(&trial.root, "Tide Line", TIDE, &long, FIRST, FIRST_COPY).is_err());
        assert_eq!(trial.names(""), ["Salt Line"]);
        trial.assert_salt_line_untouched();
        trial.assert_outside_untouched();
    }

    #[test]
    fn case_only_renames_store_both_spellings_and_refuse_unrelated_names() {
        let trial = Trial::new();
        write_project(&trial.root, "Salt Line", SALT_TO_CASE_OLD).unwrap();
        let git = crate::test_support::sandboxed(&trial.dir);
        git.init(&trial.root).unwrap();
        git.commit(&trial.root).unwrap().unwrap();
        fs::create_dir(trial.root.join("Other project")).unwrap();
        let error = rename_project(&trial.root, "Salt Line", "Other project", CASE_OLD_TO_TIDE)
            .unwrap_err();
        assert!(matches!(error, Error::Taken(_)), "{error}");
        assert!(trial.names("Other project").is_empty());
        fs::remove_dir(trial.root.join("Other project")).unwrap();

        let renamed = rename_project(
            &trial.root,
            "Salt Line",
            "salt line",
            CASE_OLD_TO_CASE_PROJECT,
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
            git.committed(&trial.root),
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
            CASE_PROJECT_TO_CASE_FINAL,
            case_checkpoint(),
        )
        .unwrap_err();
        assert!(matches!(error, Error::Taken(_)), "{error}");
        assert_eq!(files::read_text(&occupied).unwrap(), "Keep these notes.");
        assert_eq!(trial.read("salt line/project.json"), CASE_PROJECT);
        fs::remove_file(occupied).unwrap();

        let renamed = rename_draft(
            &trial.root,
            "salt line",
            "First Draft.tir",
            "first draft.tir",
            CASE_PROJECT_TO_CASE_FINAL,
            case_checkpoint(),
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
            git.committed(&trial.root),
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
        let trial = Trial::new();
        write_project(&trial.root, "Salt Line", SALT_TO_CASE_OLD).unwrap();
        let (old, new) = (trial.root.join("Salt Line"), trial.root.join("salt line"));
        let folds = {
            let (old, new) = (old.clone(), new.clone());
            move |from: &Path, to: &Path| from == old && to == new
        };
        let second_hop_refused = move |from: &Path, to: &Path| from != old && to == new;
        let moved = folding_case(folds, || {
            refusing_renames(second_hop_refused, || {
                rename_project(
                    &trial.root,
                    "Salt Line",
                    "salt line",
                    CASE_OLD_TO_CASE_PROJECT,
                )
            })
        })
        .unwrap();
        assert!(!moved.renamed);
        assert!(moved.folder.starts_with("Tir rename "), "{}", moved.folder);
        assert!(moved.warning.unwrap().contains("Permission denied"));
        let listing = list(&trial.root).unwrap();
        assert_eq!(listing.names, [moved.folder.as_str()]);
        assert_eq!(listing.projects[0].text.as_deref(), Some(CASE_OLD));
        assert_eq!(
            reopen_listed_draft(&trial.root, &listing.projects[0]),
            FIRST
        );
        let finished = rename_project(
            &trial.root,
            &moved.folder,
            "salt line",
            CASE_OLD_TO_CASE_PROJECT,
        )
        .unwrap();
        assert!(finished.renamed);
        assert_eq!(trial.names(""), ["salt line"]);
        assert_eq!(trial.read("salt line/project.json"), CASE_PROJECT);
        assert_eq!(trial.read("salt line/drafts/First Draft.tir"), FIRST);
    }

    #[test]
    #[ignore = "requires TIR_TEST_DIR on an isolated case-insensitive volume"]
    fn case_only_rename_interruptions_reopen_at_the_published_location() {
        let trial = Trial::new();
        assert!(
            trial.root.join("salt line").is_dir(),
            "TIR_TEST_DIR must fold case"
        );
        write_project(&trial.root, "Salt Line", SALT_TO_CASE_OLD).unwrap();
        let (old, new) = (trial.root.join("Salt Line"), trial.root.join("salt line"));
        let moved = refusing_renames(
            move |from, to| from != old && to == new,
            || {
                rename_project(
                    &trial.root,
                    "Salt Line",
                    "salt line",
                    CASE_OLD_TO_CASE_PROJECT,
                )
            },
        )
        .unwrap();
        assert!(!moved.renamed);
        assert!(moved.warning.unwrap().contains("Permission denied"));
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
            CASE_OLD_TO_CASE_PROJECT,
        )
        .unwrap();

        let dir = trial.root.join("salt line");
        let old = dir.join("drafts/First Draft.tir");
        let new = dir.join("drafts/first draft.tir");
        let root = trial.root.clone();
        let moved = failing_syncs(
            move |path| {
                let listing = list(&root).unwrap();
                let project = &listing.projects[0];
                assert_eq!(reopen_listed_draft(&root, project), FIRST);
                if path == dir {
                    assert!(old.exists(), "old file stays until its manifest is durable");
                }
                path == dir.join(DRAFTS)
                    && project.text.as_deref() == Some(CASE_STAGE)
                    && new.exists()
            },
            || {
                rename_draft(
                    &trial.root,
                    "salt line",
                    "First Draft.tir",
                    "first draft.tir",
                    CASE_PROJECT_TO_CASE_FINAL,
                    case_checkpoint(),
                )
            },
        )
        .unwrap();
        let staged = case_checkpoint().file;
        assert_eq!(moved.file, staged);
        assert!(moved.warning.unwrap().contains("Input/output error"));
        let stem = staged.strip_suffix(DRAFT).unwrap();
        assert_eq!(
            trial.names("salt line/drafts"),
            [format!("{stem}{COPY}"), staged.clone()]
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
            CASE_STAGE_TO_CASE_FINAL,
            case_checkpoint(),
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
        rename_project(&trial.root, "Salt Line", "Tide Line", SALT_TO_TIDE).unwrap();
        assert_eq!(trial.names(""), ["Tide Line"]);
        assert_eq!(trial.read("Tide Line/project.json"), TIDE);
        assert_eq!(trial.read("Tide Line/drafts/First Draft.tir"), FIRST);
        rename_project(&trial.root, "Tide Line", "Tide Line", TIDE_TO_LOW).unwrap();
        assert_eq!(trial.names(""), ["Tide Line"]);
        assert_eq!(trial.read("Tide Line/project.json"), LOW);
        trial.assert_outside_untouched();
    }

    #[test]
    fn a_failed_project_move_keeps_the_original_manifest_for_retry() {
        let trial = Trial::new();
        let tide_line = trial.root.join("Tide Line");
        let error = refusing_renames(
            move |_, to| to == tide_line,
            || rename_project(&trial.root, "Salt Line", "Tide Line", SALT_TO_TIDE),
        )
        .unwrap_err();
        assert_eq!(error.to_string(), "Permission denied (os error 13)");
        assert_eq!(trial.names(""), ["Salt Line"]);
        trial.assert_salt_line_untouched();
        let result = rename_project(&trial.root, "Salt Line", "Tide Line", SALT_TO_TIDE).unwrap();
        assert!(result.renamed);
        assert_eq!(trial.names(""), ["Tide Line"]);
        assert_eq!(trial.read("Tide Line/project.json"), TIDE);
    }

    #[test]
    fn a_failed_library_sync_after_a_move_leaves_the_rename_retryable_at_its_new_path() {
        let trial = Trial::new();
        let result = failing_syncs(
            |_| true,
            || rename_project(&trial.root, "Salt Line", "Tide Line", SALT_TO_TIDE),
        )
        .unwrap();
        assert!(!result.renamed);
        assert!(result.warning.unwrap().contains("Input/output error"));
        let listing = list(&trial.root).unwrap();
        assert_eq!(listing.names, ["Tide Line"]);
        assert_eq!(listing.projects[0].text.as_deref(), Some(SALT));
        assert_eq!(
            read_draft(&trial.root, "Tide Line", "First Draft.tir").unwrap(),
            FIRST
        );

        let retry = rename_project(&trial.root, "Tide Line", "Tide Line", SALT_TO_TIDE).unwrap();
        assert!(retry.renamed);
        assert_eq!(trial.names(""), ["Tide Line"]);
        assert_eq!(trial.read("Tide Line/project.json"), TIDE);
    }

    #[test]
    fn a_failed_project_sync_after_renaming_keeps_the_new_manifest_for_follow_up() {
        let trial = Trial::new();
        let root = trial.root.clone();
        let result = failing_syncs(
            move |dir| dir != root,
            || rename_project(&trial.root, "Salt Line", "Tide Line", SALT_TO_TIDE),
        )
        .unwrap();
        assert!(result.renamed);
        assert!(result.warning.unwrap().contains("Input/output error"));
        let listing = list(&trial.root).unwrap();
        assert_eq!(listing.names, ["Tide Line"]);
        assert_eq!(listing.projects[0].text.as_deref(), Some(TIDE));
        rename_project(&trial.root, "Tide Line", "Low Tide", TIDE_TO_LOW).unwrap();
        assert_eq!(trial.names(""), ["Low Tide"]);
        assert_eq!(trial.read("Low Tide/drafts/First Draft.tir"), FIRST);
    }

    #[test]
    fn never_renames_a_project_over_another() {
        let trial = Trial::new();
        create_tide_line(&trial.root);
        let error = rename_project(&trial.root, "Salt Line", "Tide Line", SALT_TO_LOW).unwrap_err();
        assert!(matches!(error, Error::Taken(_)), "{error}");
        assert_eq!(trial.names(""), ["Salt Line", "Tide Line"]);
        assert_eq!(trial.read("Tide Line/project.json"), TIDE);
        assert_eq!(trial.read("Tide Line/drafts/First Draft.tir"), REWRITE);
        trial.assert_salt_line_untouched();
        fs::create_dir(trial.root.join("Empty")).unwrap();
        let error = rename_project(&trial.root, "Salt Line", "Empty", SALT_TO_LOW).unwrap_err();
        assert!(matches!(error, Error::Taken(_)), "{error}");
        assert!(trial.names("Empty").is_empty());
        trial.assert_salt_line_untouched();
    }

    #[test]
    fn deletes_only_the_project_named() {
        let trial = Trial::new();
        create_tide_line(&trial.root);
        fs::write(
            trial.root.join("Tide Line/project.json"),
            r#"{"name":"Tide Line"}"#,
        )
        .unwrap();
        delete_as_listed(&trial.root, "Tide Line").unwrap();
        assert_eq!(trial.names(""), ["Salt Line"]);
        trial.assert_salt_line_untouched();
        assert!(
            delete_as_listed(&trial.root, "Tide Line")
                .unwrap_err()
                .is_missing()
        );
        fs::write(trial.root.join("Salt Line/project.json"), "{\"form").unwrap();
        delete_as_listed(&trial.root, "Salt Line").unwrap();
        assert!(trial.names("").is_empty());
        trial.assert_outside_untouched();
    }

    #[test]
    fn a_project_that_left_the_library_is_deleted_even_if_its_files_stay() {
        use std::os::unix::fs::PermissionsExt;
        let trial = Trial::new();
        let drafts = trial.root.join("Salt Line/drafts");
        fs::set_permissions(&drafts, fs::Permissions::from_mode(0o555)).unwrap();
        let deleted = delete_as_listed(&trial.root, "Salt Line");
        for entry in fs::read_dir(&trial.root).unwrap() {
            let drafts = entry.unwrap().path().join(DRAFTS);
            let _ = fs::set_permissions(&drafts, fs::Permissions::from_mode(0o755));
        }
        deleted.unwrap();
        assert_eq!(list(&trial.root).unwrap(), Listing::default());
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
        let listed = list(&trial.root).unwrap().projects.remove(0).version;
        let deleted = delete_project(&trial.root, "Salt Line", &listed);
        fs::set_permissions(&drafts, fs::Permissions::from_mode(0o755)).unwrap();
        let error = deleted.unwrap_err();
        assert!(
            matches!(&error, Error::Io(error) if error.kind() == io::ErrorKind::PermissionDenied),
            "{error}"
        );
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
            let error = delete_as_listed(&trial.root, folder).unwrap_err();
            assert!(matches!(error, Error::Refused(_)), "{folder}: {error}");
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
        fs::write(foreign.join("drafts/Harbour.tir"), "Keep this.").unwrap();

        let error = delete_as_listed(&trial.root, "Other app").unwrap_err();
        assert!(matches!(error, Error::Refused(_)), "{error}");
        assert_eq!(trial.names(""), ["Other app", "Salt Line"]);
        assert_eq!(trial.read("Other app/project.json"), manifest);
        assert_eq!(trial.read("Other app/drafts/Harbour.tir"), "Keep this.");
        trial.assert_salt_line_untouched();
        trial.assert_outside_untouched();
    }

    const NO_FORMAT: [&[u8]; 5] = [
        br#"{"name":"Harbour"}"#,
        br#"{"format":"","name":"Harbour"}"#,
        br#"{"format":7}"#,
        b"{\"form",
        b"\xff\xfe{}",
    ];

    #[test]
    fn never_deletes_an_unrelated_folder_whose_project_file_declares_no_format() {
        use std::os::unix::ffi::OsStrExt;
        let trial = Trial::new();
        let dir = trial.root.join("Unrelated");
        type Add = fn(&Path, &Path);
        let strays: [(&str, Add); 10] = [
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
            for (shown, add) in strays {
                fs::create_dir_all(dir.join(DRAFTS)).unwrap();
                fs::write(dir.join(PROJECT), manifest).unwrap();
                fs::write(dir.join("drafts/Harbour.tir"), "Keep this.").unwrap();
                add(&dir, &trial.outside);
                let before = snapshot(&dir);

                let error = delete_as_listed(&trial.root, "Unrelated").unwrap_err();
                assert!(matches!(error, Error::Refused(_)), "{shown}: {error}");
                assert!(error.to_string().contains(&format!("“{shown}”")), "{error}");
                assert_eq!(snapshot(&dir), before, "{shown}");
                assert_eq!(trial.names(""), ["Salt Line", "Unrelated"]);
                fs::remove_dir_all(&dir).unwrap();
            }
        }
        trial.assert_salt_line_untouched();
        trial.assert_outside_untouched();
    }

    #[test]
    fn never_deletes_a_folder_whose_project_file_declares_no_format_and_holds_no_draft() {
        let trial = Trial::new();
        let dir = trial.root.join("Unrelated");
        for manifest in NO_FORMAT {
            for with_copy_and_temporary_file in [false, true] {
                fs::create_dir(&dir).unwrap();
                fs::write(dir.join(PROJECT), manifest).unwrap();
                if with_copy_and_temporary_file {
                    fs::create_dir(dir.join(DRAFTS)).unwrap();
                    fs::write(dir.join("drafts/Harbour.fountain"), "Keep this.").unwrap();
                    fs::write(dir.join("drafts/Harbour.tir.42-0.tmp"), "Keep this.").unwrap();
                }
                let before = snapshot(&dir);

                let error = delete_as_listed(&trial.root, "Unrelated").unwrap_err();
                assert!(matches!(error, Error::Refused(_)), "{error}");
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
            create_tide_line(&trial.root);
            fs::write(dir.join("project.json.42-0.tmp"), TIDE).unwrap();
            fs::write(dir.join("drafts/First Draft.tir.42-1.tmp"), "").unwrap();
            fs::write(dir.join("drafts/Polish.fountain.42-0.tmp"), "").unwrap();
            fs::write(dir.join("drafts/Tir rename.tir"), REWRITE).unwrap();
            fs::write(dir.join(PROJECT), manifest).unwrap();
            delete_as_listed(&trial.root, "Tide Line").unwrap();
            assert_eq!(trial.names(""), ["Salt Line"]);
        }

        fs::write(trial.root.join("Salt Line/project.json"), "{\"form").unwrap();
        fs::write(trial.root.join("Salt Line/notes.txt"), "Keep these notes.").unwrap();
        let error = delete_as_listed(&trial.root, "Salt Line").unwrap_err();
        assert!(matches!(error, Error::Refused(_)), "{error}");
        assert_eq!(trial.read("Salt Line/notes.txt"), "Keep these notes.");
        fs::remove_file(trial.root.join("Salt Line/notes.txt")).unwrap();
        delete_as_listed(&trial.root, "Salt Line").unwrap();
        assert!(trial.names("").is_empty());
        trial.assert_outside_untouched();
    }

    #[test]
    fn a_project_file_tir_cannot_open_counts_as_declaring_no_format() {
        use std::os::unix::fs::PermissionsExt;
        let trial = Trial::new();
        create_tide_line(&trial.root);
        let dir = trial.root.join("Tide Line");
        fs::set_permissions(dir.join(PROJECT), fs::Permissions::from_mode(0o000)).unwrap();
        fs::write(dir.join("notes.txt"), "Keep these notes.").unwrap();
        let error = delete_as_listed(&trial.root, "Tide Line").unwrap_err();
        assert!(
            error.to_string().starts_with(
                "“Tide Line” may not be a Tir project: its project file does not say so,"
            ),
            "{error}"
        );
        fs::remove_file(dir.join("notes.txt")).unwrap();
        delete_as_listed(&trial.root, "Tide Line").unwrap();
        assert_eq!(trial.names(""), ["Salt Line"]);
        trial.assert_salt_line_untouched();
    }

    #[test]
    fn never_deletes_a_project_folder_that_holds_the_writers_own_files() {
        let trial = Trial::new();
        let dir = trial.root.join("Salt Line");
        fs::write(dir.join("Submission.pdf"), "Keep this.").unwrap();
        let before = snapshot(&dir);
        let error = delete_as_listed(&trial.root, "Salt Line").unwrap_err();
        assert!(matches!(error, Error::Refused(_)), "{error}");
        assert_eq!(
            error.to_string(),
            "“Salt Line” also holds “Submission.pdf”, which Tir does not make, so Tir \
             deleted nothing. Move that out of the project's folder, then delete the \
             project again."
        );
        assert_eq!(snapshot(&dir), before);

        for name in ["Research", "Notes.txt", "Cover.txt"] {
            fs::write(dir.join(name), "Keep this.").unwrap();
        }
        let error = delete_as_listed(&trial.root, "Salt Line").unwrap_err();
        assert!(
            error
                .to_string()
                .contains("holds “Cover.txt”, “Notes.txt”, “Research” and 1 other entry, which"),
            "{error}"
        );
        fs::remove_file(dir.join("Submission.pdf")).unwrap();
        let error = delete_as_listed(&trial.root, "Salt Line").unwrap_err();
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

        delete_as_listed(&trial.root, "Salt Line").unwrap();
        assert!(trial.names("").is_empty());
        trial.assert_outside_untouched();
    }

    #[test]
    fn deleting_a_project_keeps_it_if_it_changed_since_it_was_listed() {
        use std::io::Write;
        let trial = Trial::new();
        let draft = trial.root.join("Salt Line/drafts/First Draft.tir");
        let kept = |error: Error, text: &str| {
            assert!(
                error.to_string().starts_with(
                    "“Salt Line” changed after the list was shown, so Tir deleted nothing."
                ),
                "{error}"
            );
            assert_eq!(trial.names(""), ["Salt Line"]);
            assert_eq!(trial.read("Salt Line/project.json"), SALT);
            assert_eq!(trial.read("Salt Line/drafts/First Draft.tir"), text);
        };
        let error = racing(
            pull_when_tir_commits(trial.root.join("Salt Line"), draft.clone(), PULLED),
            || delete_as_listed(&trial.root, "Salt Line"),
        )
        .unwrap_err();
        kept(error, PULLED);
        let listed = list(&trial.root).unwrap().projects.remove(0).version;
        pull(&draft, FIRST);
        kept(
            delete_project(&trial.root, "Salt Line", &listed).unwrap_err(),
            FIRST,
        );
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
        let listed = list(&trial.root).unwrap().projects.remove(0).version;
        delete_project(&trial.root, "Salt Line", &listed).unwrap();
        assert!(trial.names("").is_empty());
    }

    #[test]
    fn deleting_a_project_that_changed_and_cannot_be_put_back_leaves_it_in_the_hidden_folder() {
        let trial = Trial::new();
        let folder = trial.root.join("Salt Line");
        let draft = folder.join("drafts/First Draft.tir");
        let put_back = folder.clone();
        let error = refusing_renames(
            move |_, to| to == put_back,
            || {
                racing(pull_when_tir_commits(folder, draft, PULLED), || {
                    delete_as_listed(&trial.root, "Salt Line")
                })
            },
        )
        .unwrap_err();
        let hidden = format!(".deleting.{}-0.tmp", std::process::id());
        assert_eq!(
            error.to_string(),
            format!(
                "“Salt Line” changed as Tir deleted it, and Tir could not put it back: it is in \
                 the library's hidden folder “{hidden}” (Permission denied (os error 13))."
            )
        );
        assert_eq!(trial.names(""), [hidden.as_str()]);
        assert_eq!(trial.read(&format!("{hidden}/project.json")), SALT);
        assert_eq!(
            trial.read(&format!("{hidden}/drafts/First Draft.tir")),
            PULLED
        );
    }

    #[test]
    fn deleting_a_project_that_cannot_be_moved_aside_deletes_nothing() {
        let trial = Trial::new();
        let folder = trial.root.join("Salt Line");
        let error = refusing_renames(
            move |from, _| from == folder,
            || delete_as_listed(&trial.root, "Salt Line"),
        )
        .unwrap_err();
        assert_eq!(error.to_string(), "Permission denied (os error 13)");
        assert_eq!(trial.names(""), ["Salt Line"]);
        trial.assert_salt_line_untouched();
        trial.assert_outside_untouched();
    }

    #[test]
    fn a_project_file_changed_as_tir_writes_it_is_kept() {
        let trial = Trial::new();
        let manifest = trial.root.join("Salt Line/project.json");
        let error = racing(
            pull_when_tir_commits(manifest.clone(), manifest, LOW),
            || write_project(&trial.root, "Salt Line", SALT_TO_TIDE),
        )
        .unwrap_err();
        assert_eq!(
            error.to_string(),
            "“Salt Line” changed since Tir last read it."
        );
        assert_eq!(trial.read("Salt Line/project.json"), LOW);
    }

    #[test]
    fn refuses_a_change_made_from_an_older_reading() {
        let trial = Trial::with_rewrite();
        let stale = [
            write_project(&trial.root, "Salt Line", SALT_TO_LOW),
            rename_project(&trial.root, "Salt Line", "Low Tide", SALT_TO_LOW).map(drop),
            create_draft(
                &trial.root,
                "Salt Line",
                "Polish.tir",
                REWRITE,
                "",
                SALT_TO_LOW,
            ),
            rename_draft(
                &trial.root,
                "Salt Line",
                "Rewrite.tir",
                "Polish.tir",
                SALT_TO_LOW,
                case_checkpoint(),
            )
            .map(drop),
            delete_draft(&trial.root, "Salt Line", "Rewrite.tir", None, SALT_TO_LOW).map(drop),
        ];
        for result in stale {
            assert!(matches!(result, Err(Error::Changed(_))), "{result:?}");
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
    fn a_hidden_folder_is_named_for_its_operation_this_process_and_the_first_free_number() {
        let dir = TempDir::new();
        let pid = std::process::id();
        let project = dir.0.join("Salt Line");
        fs::create_dir(&project).unwrap();
        let taken = format!(".deleting.{pid}-0.tmp");
        let leftover = dir.0.join(&taken);
        fs::create_dir(&leftover).unwrap();
        fs::write(leftover.join(PROJECT), SALT).unwrap();
        let claimed = [
            claim_new_project_dir(&dir.0).unwrap(),
            claim_new_project_dir(&dir.0).unwrap(),
            move_to_trash(&dir.0, &project).unwrap(),
        ];
        let names = [
            format!(".creating.{pid}-0.tmp"),
            format!(".creating.{pid}-1.tmp"),
            format!(".deleting.{pid}-1.tmp"),
        ];
        assert_eq!(claimed, names.clone().map(|name| dir.0.join(name)));
        assert_eq!(
            dir.names(),
            [&names[0], &names[1], &taken, &names[2]].map(String::as_str)
        );
        assert_eq!(fs::read_to_string(leftover.join(PROJECT)).unwrap(), SALT);
    }

    #[test]
    fn a_project_staged_for_a_case_only_rename_takes_the_first_free_tir_rename_name() {
        let dir = TempDir::new();
        let pid = std::process::id();
        let project = dir.0.join("Salt Line");
        fs::create_dir(&project).unwrap();
        let taken = format!("Tir rename {pid}-0");
        fs::create_dir(dir.0.join(&taken)).unwrap();
        let staged = stage_project(&dir.0, &project).unwrap();
        let name = format!("Tir rename {pid}-1");
        assert_eq!(staged, dir.0.join(&name));
        assert_eq!(dir.names(), [taken, name]);
    }

    #[test]
    fn without_rename_noreplace_projects_still_move_only_to_free_names() {
        let trial = Trial::new();
        without_noreplace(|| {
            create_tide_line(&trial.root);
            let error =
                rename_project(&trial.root, "Salt Line", "Tide Line", SALT_TO_LOW).unwrap_err();
            assert_eq!(error.to_string(), "“Tide Line” is already in the library.");
            assert!(
                rename_project(&trial.root, "Salt Line", "Low Tide", SALT_TO_LOW)
                    .unwrap()
                    .renamed
            );
        });
        assert_eq!(trial.names(""), ["Low Tide", "Tide Line"]);
        assert_eq!(trial.read("Low Tide/project.json"), LOW);
        assert_eq!(trial.read("Tide Line/project.json"), TIDE);
        trial.assert_outside_untouched();
    }
}
