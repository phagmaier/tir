use super::names::{copy_of, draft_entry, drafts_dir, project_dir, regular_file};
use super::project::{
    ManifestChange, may_have_published, publish_manifest, publish_project, unchanged,
};
use super::{
    Checked, DRAFT, Library, PROJECT, already_in_library, fingerprint, set_aside_and_check, taken,
};
use crate::error::Error;
use crate::files;
use serde::Serialize;
use std::fs;
use std::io::{self, Read};
use std::path::{Path, PathBuf};

impl Library {
    pub(super) fn save(
        &self,
        root: &Path,
        folder: &str,
        draft: &str,
        text: &str,
        copy: &str,
    ) -> Result<(), Error> {
        let saved = write_draft(root, folder, draft, text, copy, self.holds(folder, draft));
        if saved.is_ok() || read_draft(root, folder, draft).is_ok_and(|held| held == text) {
            self.saw(folder, draft, text);
        }
        saved
    }

    pub(super) fn reconcile_copy(
        &self,
        root: &Path,
        folder: &str,
        draft: &str,
        copy: &str,
    ) -> Result<Wrote, Error> {
        let was = self
            .holds(folder, draft)
            .ok_or_else(|| Error::Refused("Tir has not opened this draft.".into()))?;
        let gone = |error| taken_away(error, draft);
        let folders = Folders::of(root, folder).map_err(gone)?;
        let file = folders.draft(draft).map_err(gone)?;
        let copy_file = checked_copy_path(&file)?;
        if copy_matches(&copy_file, copy.as_bytes())? {
            check_draft(&file, was)?;
            files::sync_dir(&folders.drafts)?;
            return Ok(Wrote::Nothing);
        }
        files::replace_checked(&copy_file, copy.as_bytes(), || check_draft(&file, was))?;
        Ok(Wrote::Files)
    }
}

#[derive(Debug)]
pub(super) enum Wrote {
    Files,
    Nothing,
}

struct Folders {
    dir: PathBuf,
    drafts: PathBuf,
}

impl Folders {
    fn of(root: &Path, folder: &str) -> Result<Self, Error> {
        let dir = project_dir(root, folder)?;
        let drafts = drafts_dir(&dir)?;
        Ok(Folders { dir, drafts })
    }

    fn draft(&self, name: &str) -> Result<PathBuf, Error> {
        Ok(self.drafts.join(draft_entry(name)?))
    }
}

pub(super) fn create_draft(
    root: &Path,
    folder: &str,
    draft: &str,
    text: &str,
    copy: &str,
    change: ManifestChange<'_>,
) -> Result<(), Error> {
    let folders = Folders::of(root, folder)?;
    let file = folders.draft(draft)?;
    unchanged(&folders.dir, change.was)?;
    let copy_file = claim_draft(&file)?;
    if let Err(error) = claim_file(&copy_file) {
        let _ = fs::remove_file(&file);
        return Err(error);
    }
    let written = files::replace(&file, text.as_bytes())
        .and_then(|()| files::replace(&copy_file, copy.as_bytes()));
    if let Err(error) = written {
        remove_new_draft(&file, &copy_file);
        return Err(error.into());
    }
    publish_project(&folders.dir, change).inspect_err(|_| {
        if !may_have_published(&folders.dir, change) {
            remove_new_draft(&file, &copy_file);
        }
    })
}

fn remove_new_draft(file: &Path, copy: &Path) {
    let _ = fs::remove_file(copy);
    let _ = fs::remove_file(file);
}

pub(super) fn read_draft(root: &Path, folder: &str, draft: &str) -> Result<String, Error> {
    let file = Folders::of(root, folder)?.draft(draft)?;
    Ok(files::read_text(existing_draft(&file)?)?)
}

fn draft_changed(file: &Path, undone: &str) -> Error {
    let name = files::shown_name(file);
    Error::Changed(format!(
        "“{}” has changed on disk since Tir opened it, perhaps by a git pull, so Tir {undone}.",
        name.strip_suffix(DRAFT).unwrap_or(&name)
    ))
}

fn taken_away(error: Error, draft: &str) -> Error {
    if !error.is_missing() {
        return error;
    }
    Error::Changed(format!(
        "“{}” is no longer where Tir opened it, perhaps after a git pull, so Tir saved nothing.",
        draft.strip_suffix(DRAFT).unwrap_or(draft)
    ))
}

fn as_seen(seen: Option<u64>, held: &[u8]) -> bool {
    seen.is_none_or(|seen| fingerprint(held) == seen)
}

pub(super) fn write_draft(
    root: &Path,
    folder: &str,
    draft: &str,
    text: &str,
    copy: &str,
    was: Option<u64>,
) -> Result<(), Error> {
    let gone = |error| match was {
        Some(_) => taken_away(error, draft),
        None => error,
    };
    let file = Folders::of(root, folder)
        .and_then(|folders| folders.draft(draft))
        .map_err(gone)?;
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
        .into()
    })
}

fn check_draft(file: &Path, was: u64) -> Result<(), Error> {
    existing_draft(file).map_err(|error| taken_away(error, &files::shown_name(file)))?;
    if fingerprint(&fs::read(file)?) != was {
        return Err(draft_changed(file, "saved nothing over it"));
    }
    Ok(())
}

fn not_a_copy(path: &Path) -> Error {
    Error::Refused(format!(
        "“{}” is not a Fountain copy Tir wrote.",
        files::shown_name(path)
    ))
}

fn checked_copy_path(file: &Path) -> Result<PathBuf, Error> {
    let copy_file = copy_of(file);
    match fs::symlink_metadata(&copy_file) {
        Ok(metadata) if !metadata.is_file() => return Err(not_a_copy(&copy_file)),
        Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error.into()),
        _ => {}
    }
    Ok(copy_file)
}

fn copy_matches(path: &Path, bytes: &[u8]) -> Result<bool, Error> {
    let mut file = match files::open_to_check(path) {
        Ok(file) => file,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(false),
        Err(error) => return Err(error.into()),
    };
    let metadata = file.metadata()?;
    if !metadata.is_file() {
        return Err(not_a_copy(path));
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

#[derive(serde::Deserialize)]
pub(crate) struct DraftCheckpoint {
    pub(super) file: String,
    pub(super) project: String,
}

#[derive(Debug, Serialize)]
pub(crate) struct DraftRename {
    pub(super) file: String,
    retained: Vec<String>,
    pub(super) warning: Option<String>,
}

pub(super) fn rename_draft(
    root: &Path,
    folder: &str,
    draft: &str,
    to: &str,
    change: ManifestChange<'_>,
    checkpoint: DraftCheckpoint,
) -> Result<DraftRename, Error> {
    let folders = Folders::of(root, folder)?;
    let from = folders.draft(draft)?;
    let moved = folders.draft(to)?;
    unchanged(&folders.dir, change.was)?;
    if draft == to {
        publish_project(&folders.dir, change)?;
        return Ok(draft_rename_result(to, &from, None));
    }
    regular_file(&from)?;
    let from_copy = checked_copy_path(&from)?;
    let draft_alias = rename_destination(&from, &moved)?;
    let copy_alias = rename_destination(&from_copy, &copy_of(&moved))?;
    if !draft_alias && !copy_alias {
        let published = publish_draft_rename(&folders, &from, &moved, change)?;
        return Ok(draft_rename_result(to, &from, published.warning()));
    }

    let staged = folders.draft(&checkpoint.file)?;
    let to_stage = ManifestChange {
        was: change.was,
        now: &checkpoint.project,
    };
    let from_stage = ManifestChange {
        was: &checkpoint.project,
        now: change.now,
    };
    let finish = match publish_draft_rename(&folders, &from, &staged, to_stage)? {
        Published::Finished => publish_draft_rename(&folders, &staged, &moved, from_stage),
        Published::Unfinished(error) => Err(error),
    };
    match finish {
        Ok(published) => Ok(draft_rename_result(to, &staged, published.warning())),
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

fn rename_destination(from: &Path, to: &Path) -> Result<bool, Error> {
    match fs::symlink_metadata(to) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error.into()),
        Ok(_) if files::spelling_alias(from, to)? => Ok(true),
        Ok(_) => Err(already_in_library(to)),
    }
}

fn draft_rename_result(file: &str, previous: &Path, warning: Option<String>) -> DraftRename {
    let retained = if warning.is_some() {
        [previous.to_path_buf(), copy_of(previous)]
            .into_iter()
            .filter(|path| path.exists())
            .map(|path| files::shown_name(&path))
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

enum Published {
    Finished,
    Unfinished(Error),
}

impl Published {
    fn warning(self) -> Option<String> {
        match self {
            Published::Finished => None,
            Published::Unfinished(error) => Some(format!(
                "The renamed draft is in place, but Tir could not finish writing the rename: \
                 {error}"
            )),
        }
    }
}

fn publish_draft_rename(
    folders: &Folders,
    from: &Path,
    to: &Path,
    change: ManifestChange<'_>,
) -> Result<Published, Error> {
    let from_copy = copy_of(from);
    let mut source = fs::File::open(regular_file(from)?)?;
    let mut source_copy = match regular_file(&from_copy) {
        Ok(path) => Some(fs::File::open(path)?),
        Err(error) if error.is_missing() => None,
        Err(error) => return Err(error),
    };
    let moved_copy = claim_draft(to)?;
    let claimed_copy = match source_copy {
        None => None,
        Some(_) => match claim_file(&moved_copy) {
            Ok(()) => Some(moved_copy),
            Err(error) => return withdraw_unless_published(folders, to, None, change, error),
        },
    };
    let published = copy_draft_files(
        &mut source,
        to,
        source_copy.as_mut().zip(claimed_copy.as_deref()),
    )
    .and_then(|()| files::sync_dir(&folders.drafts))
    .map_err(Error::from)
    .and_then(|()| publish_manifest(&folders.dir, change));
    if let Err(error) = published {
        return withdraw_unless_published(folders, to, claimed_copy.as_deref(), change, error);
    }
    let old_copy = source_copy.is_some().then_some(from_copy.as_path());
    Ok(match remove_renamed(folders, from, old_copy, to) {
        Ok(()) => Published::Finished,
        Err(error) => Published::Unfinished(error),
    })
}

fn copy_draft_files(
    source: &mut fs::File,
    to: &Path,
    copy: Option<(&mut fs::File, &Path)>,
) -> io::Result<()> {
    publish_copy(source, to)?;
    match copy {
        Some((copy, copy_to)) => publish_copy(copy, copy_to),
        None => Ok(()),
    }
}

fn withdraw_unless_published(
    folders: &Folders,
    to: &Path,
    claimed_copy: Option<&Path>,
    change: ManifestChange<'_>,
    error: Error,
) -> Result<Published, Error> {
    match files::held(&folders.dir.join(PROJECT), |held| {
        held == change.now.as_bytes()
    }) {
        Ok(true) => return Ok(Published::Unfinished(error)),
        Ok(false) => {}
        Err(_) => return Err(error),
    }
    let _ = fs::remove_file(to);
    if let Some(copy) = claimed_copy {
        let _ = fs::remove_file(copy);
    }
    let _ = files::sync_dir(&folders.drafts);
    Err(error)
}

fn remove_renamed(
    folders: &Folders,
    from: &Path,
    from_copy: Option<&Path>,
    to: &Path,
) -> Result<(), Error> {
    files::sync_dir(&folders.dir)?;
    let copied = fs::read(to)?;
    if let Removal::PutBack = remove_unchanged(from, |held| held == copied)? {
        return Err(Error::Other(format!(
            "“{}” changed on disk during the rename, so Tir kept it",
            files::shown_name(from)
        )));
    }
    if let Some(copy) = from_copy {
        fs::remove_file(copy)?;
    }
    Ok(files::sync_dir(&folders.drafts)?)
}

pub(super) fn delete_draft(
    root: &Path,
    folder: &str,
    draft: &str,
    seen: Option<u64>,
    change: ManifestChange<'_>,
) -> Result<Option<String>, Error> {
    let folders = Folders::of(root, folder)?;
    let file = folders.draft(draft)?;
    unchanged(&folders.dir, change.was)?;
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
    publish_manifest(&folders.dir, change)?;
    if let Err(error) = files::sync_dir(&folders.dir) {
        return Ok(there.then(|| {
            format!(
                "The draft is no longer in the project, but Tir kept its file, as it could not \
                 sync the project's folder: {error}"
            )
        }));
    }
    match remove_unchanged(&file, |held| as_seen(seen, held)) {
        Ok(Removal::Gone) => {
            let _ = fs::remove_file(copy_of(&file));
            let _ = files::sync_dir(&folders.drafts);
        }
        Ok(Removal::PutBack) => {
            publish_project(&folders.dir, change.undone()).map_err(|error| {
                Error::Other(format!(
                    "“{draft}” changed on disk as Tir deleted it, so Tir kept the file, but \
                     could not name it in the project again: {error}"
                ))
            })?;
            return Err(draft_changed(&file, "deleted nothing"));
        }
        Err(error) => {
            return Ok(Some(format!(
                "The draft is no longer in the project, but Tir could not remove its file: {error}"
            )));
        }
    }
    Ok(None)
}

enum Removal {
    Gone,
    PutBack,
}

fn remove_unchanged(file: &Path, check: impl Fn(&[u8]) -> bool) -> Result<Removal, Error> {
    let changed = |aside: &Path| {
        Ok(if files::known_held(aside, &check) {
            None
        } else {
            Some(())
        })
    };
    match set_aside_and_check(file, files::set_aside, changed) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(Removal::Gone),
        Err(error) => Err(error.into()),
        Ok(Checked::Unchanged(aside)) => {
            let _ = fs::remove_file(&aside);
            Ok(Removal::Gone)
        }
        Ok(Checked::PutBack(())) => Ok(Removal::PutBack),
        Ok(Checked::NotPutBack { aside, error }) => Err(Error::Other(format!(
            "“{}” changed on disk as Tir removed it, and Tir could not put it back: it is kept \
             as “{}” ({error})",
            files::shown_name(file),
            files::shown_name(&aside)
        ))),
    }
}

fn existing_draft(file: &Path) -> Result<&Path, Error> {
    match fs::symlink_metadata(file) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Err(io::Error::new(
            io::ErrorKind::NotFound,
            format!("The draft file “{}” is missing.", files::shown_name(file)),
        )
        .into()),
        _ => regular_file(file),
    }
}

fn claim_draft(file: &Path) -> Result<PathBuf, Error> {
    let copy = copy_of(file);
    if fs::symlink_metadata(&copy).is_ok() {
        return Err(already_in_library(&copy));
    }
    claim_file(file)?;
    Ok(copy)
}

fn claim_file(file: &Path) -> Result<(), Error> {
    files::create_private(file)
        .map(drop)
        .map_err(|error| taken(file, error))
}

fn publish_copy(source: &mut fs::File, path: &Path) -> io::Result<()> {
    let modified = source.metadata()?.modified()?;
    files::publish_with(path, |file| {
        io::copy(source, file)?;
        file.set_modified(modified)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library::DRAFTS;
    use crate::library::fingerprint;
    use crate::library::fixtures::*;
    use crate::library::listing::list;
    use crate::library::project::create_project;
    use crate::test_support::{
        failing_syncs, pull, racing, refusing_renames, the_second_rename_to,
    };
    use std::fs::OpenOptions;
    use std::os::unix::fs::{PermissionsExt, symlink};
    use std::time::UNIX_EPOCH;

    fn rename_in_salt_line(
        root: &Path,
        draft: &str,
        to: &str,
        change: ManifestChange<'_>,
    ) -> Result<DraftRename, Error> {
        rename_draft(root, "Salt Line", draft, to, change, case_checkpoint())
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
            SALT_TO_TIDE,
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

        rename_in_salt_line(&trial.root, "Rewrite.tir", "Polish.tir", TIDE_TO_LOW).unwrap();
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
        rename_in_salt_line(&trial.root, "Polish.tir", "Polish.tir", LOW_TO_TIDE).unwrap();
        assert_eq!(trial.read("Salt Line/project.json"), TIDE);

        delete_draft(&trial.root, "Salt Line", "Polish.tir", None, TIDE_TO_SALT).unwrap();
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

        let rename =
            || rename_in_salt_line(&trial.root, "First Draft.tir", "Polish.tir", SALT_TO_TIDE);
        assert!(matches!(rename(), Err(Error::Refused(_))));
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
        let trial = Trial::with_rewrite();
        let copy = trial.root.join("Salt Line/drafts/Rewrite.fountain");
        fs::remove_file(&copy).unwrap();
        fs::create_dir(&copy).unwrap();

        delete_draft(&trial.root, "Salt Line", "Rewrite.tir", None, TIDE_TO_SALT).unwrap();
        assert_eq!(trial.read("Salt Line/project.json"), SALT);
        assert!(!trial.root.join("Salt Line/drafts/Rewrite.tir").exists());
        assert!(copy.is_dir());
    }

    #[test]
    fn a_draft_whose_file_is_gone_is_still_deleted_from_the_project() {
        let trial = Trial::with_rewrite();
        fs::remove_file(trial.root.join("Salt Line/drafts/Rewrite.tir")).unwrap();
        let seen = Some(fingerprint(REWRITE.as_bytes()));
        let warning =
            delete_draft(&trial.root, "Salt Line", "Rewrite.tir", seen, TIDE_TO_SALT).unwrap();
        assert_eq!(warning, None);
        trial.assert_salt_line_untouched();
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
        trial.assert_salt_line_untouched();
        trial.assert_outside_untouched();
    }

    #[test]
    fn a_save_never_writes_over_a_draft_changed_since_tir_saw_it() {
        let trial = Trial::new();
        let saw = Some(fingerprint(FIRST.as_bytes()));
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
        assert!(matches!(error, Error::Changed(_)), "{error}");
        assert_eq!(trial.read("Salt Line/drafts/First Draft.tir"), PULLED);
        assert_eq!(
            trial.read("Salt Line/drafts/First Draft.fountain"),
            REWRITE_COPY
        );
    }

    #[test]
    fn a_save_never_writes_over_a_draft_pulled_while_it_saves() {
        let trial = Trial::new();
        let draft = trial.root.join("Salt Line/drafts/First Draft.tir");
        let saw = Some(fingerprint(FIRST.as_bytes()));
        let error = racing(pull_when_tir_commits(draft.clone(), draft, PULLED), || {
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
        assert!(matches!(error, Error::Changed(_)), "{error}");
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
        let pulled = move |path: &Path| {
            if path == from {
                fs::rename(&from, &to).unwrap();
            }
        };
        let error = racing(pulled, save).unwrap_err();
        assert!(matches!(error, Error::Changed(_)), "{error}");
        let error = save().unwrap_err();
        assert!(matches!(error, Error::Changed(_)), "{error}");
        assert_eq!(
            error.to_string(),
            "“First Draft” is no longer where Tir opened it, perhaps after a git pull, so \
             Tir saved nothing."
        );
        let repair =
            || library.reconcile_copy(&trial.root, "Salt Line", "First Draft.tir", REWRITE_COPY);
        let error = repair().unwrap_err();
        assert!(matches!(error, Error::Changed(_)), "{error}");
        fs::rename(trial.root.join("Salt Line"), trial.root.join("Tide Line")).unwrap();
        assert!(matches!(save(), Err(Error::Changed(_))));
        let error = repair().unwrap_err();
        assert!(matches!(error, Error::Changed(_)), "{error}");
        assert_eq!(trial.names(""), ["Tide Line"]);
        assert_eq!(
            trial.names("Tide Line/drafts"),
            ["First Draft.fountain", "Second Draft.tir"]
        );
        assert_eq!(trial.read("Tide Line/drafts/Second Draft.tir"), FIRST);
    }

    #[test]
    fn deleting_a_draft_keeps_one_changed_since_tir_saw_it() {
        let trial = Trial::with_rewrite();
        let draft = trial.root.join("Salt Line/drafts/Rewrite.tir");
        let seen = Some(fingerprint(REWRITE.as_bytes()));
        let kept = |trial: &Trial, text: &str| {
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
        let error = racing(
            pull_when_tir_commits(draft.clone(), draft.clone(), PULLED),
            || delete_draft(&trial.root, "Salt Line", "Rewrite.tir", seen, TIDE_TO_SALT),
        )
        .unwrap_err();
        assert!(matches!(error, Error::Changed(_)), "{error}");
        assert_eq!(
            error.to_string(),
            "“Rewrite” has changed on disk since Tir opened it, perhaps by a git pull, so Tir \
             deleted nothing."
        );
        kept(&trial, PULLED);
        let error =
            delete_draft(&trial.root, "Salt Line", "Rewrite.tir", seen, TIDE_TO_SALT).unwrap_err();
        assert!(matches!(error, Error::Changed(_)), "{error}");
        kept(&trial, PULLED);
        pull(&draft, REWRITE);
        delete_draft(&trial.root, "Salt Line", "Rewrite.tir", seen, TIDE_TO_SALT).unwrap();
        trial.assert_salt_line_untouched();
    }

    #[test]
    fn deleting_a_draft_that_changed_and_cannot_be_put_back_keeps_it_under_the_name_it_gives() {
        let trial = Trial::with_rewrite();
        let draft = trial.root.join("Salt Line/drafts/Rewrite.tir");
        let seen = Some(fingerprint(REWRITE.as_bytes()));
        let put_back = draft.clone();
        let warning = refusing_renames(
            move |_, to| to == put_back,
            || {
                racing(pull_when_tir_commits(draft.clone(), draft, PULLED), || {
                    delete_draft(&trial.root, "Salt Line", "Rewrite.tir", seen, TIDE_TO_SALT)
                })
            },
        )
        .unwrap();
        let kept = format!("Rewrite.tir.{}-0.tmp", std::process::id());
        assert_eq!(
            warning.unwrap(),
            format!(
                "The draft is no longer in the project, but Tir could not remove its file: \
                 “Rewrite.tir” changed on disk as Tir removed it, and Tir could not put it back: \
                 it is kept as “{kept}” (Permission denied (os error 13))"
            )
        );
        assert_eq!(trial.read(&format!("Salt Line/drafts/{kept}")), PULLED);
        assert_eq!(
            trial.names("Salt Line/drafts"),
            [
                "First Draft.fountain",
                "First Draft.tir",
                "Rewrite.fountain",
                &kept
            ]
        );
        assert_eq!(trial.read("Salt Line/project.json"), SALT);
    }

    #[test]
    fn deleting_a_draft_keeps_its_file_until_the_project_without_it_is_durable() {
        let trial = Trial::with_rewrite();
        let project = trial.root.join("Salt Line");
        let warning = failing_syncs(
            move |path| path == project,
            || delete_draft(&trial.root, "Salt Line", "Rewrite.tir", None, TIDE_TO_SALT),
        )
        .unwrap();
        assert_eq!(
            warning.as_deref(),
            Some(
                "The draft is no longer in the project, but Tir kept its file, as it could not \
                 sync the project's folder: Input/output error (os error 5)"
            )
        );
        assert_eq!(trial.read("Salt Line/project.json"), SALT);
        assert_eq!(trial.read("Salt Line/drafts/Rewrite.tir"), REWRITE);
        assert_eq!(
            trial.read("Salt Line/drafts/Rewrite.fountain"),
            REWRITE_COPY
        );
    }

    #[test]
    fn deleting_a_draft_that_changed_says_so_when_its_project_changed_too() {
        let trial = Trial::with_rewrite();
        let draft = trial.root.join("Salt Line/drafts/Rewrite.tir");
        let manifest = trial.root.join("Salt Line/project.json");
        let mut pull_draft = pull_when_tir_commits(draft.clone(), draft.clone(), PULLED);
        let mut pull_manifest = pull_when_tir_commits(draft, manifest, LOW);
        let seen = Some(fingerprint(REWRITE.as_bytes()));
        let error = racing(
            move |path| {
                pull_draft(path);
                pull_manifest(path);
            },
            || delete_draft(&trial.root, "Salt Line", "Rewrite.tir", seen, TIDE_TO_SALT),
        )
        .unwrap_err();
        assert!(matches!(error, Error::Other(_)), "{error}");
        assert_eq!(
            error.to_string(),
            "“Rewrite.tir” changed on disk as Tir deleted it, so Tir kept the file, but could \
             not name it in the project again: “Salt Line” changed since Tir last read it."
        );
        assert_eq!(trial.read("Salt Line/project.json"), LOW);
        assert_eq!(trial.read("Salt Line/drafts/Rewrite.tir"), PULLED);
        assert_eq!(
            trial.names("Salt Line/drafts"),
            [
                "First Draft.fountain",
                "First Draft.tir",
                "Rewrite.fountain",
                "Rewrite.tir"
            ]
        );
    }

    #[test]
    fn renaming_a_draft_keeps_the_old_file_if_it_changes_as_it_goes() {
        let trial = Trial::new();
        let draft = trial.root.join("Salt Line/drafts/First Draft.tir");
        let renamed = racing(pull_when_tir_commits(draft.clone(), draft, PULLED), || {
            rename_in_salt_line(&trial.root, "First Draft.tir", "Polish.tir", SALT_TO_TIDE)
        })
        .unwrap();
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
    fn a_draft_rename_publishes_its_manifest_only_once_the_renamed_files_are_durable() {
        let trial = Trial::new();
        let drafts = trial.root.join("Salt Line/drafts");
        let error = failing_syncs(
            move |path| path == drafts,
            || rename_in_salt_line(&trial.root, "First Draft.tir", "Polish.tir", SALT_TO_TIDE),
        )
        .unwrap_err();
        assert_eq!(error.to_string(), "Input/output error (os error 5)");
        trial.assert_salt_line_untouched();
    }

    #[test]
    fn a_rename_whose_manifest_write_failed_but_left_tirs_in_place_counts_as_published() {
        let trial = Trial::new();
        let manifest = trial.root.join("Salt Line/project.json");
        let renamed = refusing_renames(the_second_rename_to(manifest.clone()), || {
            racing(
                pull_when_tir_commits(manifest.clone(), manifest, LOW),
                || rename_in_salt_line(&trial.root, "First Draft.tir", "Polish.tir", SALT_TO_TIDE),
            )
        })
        .unwrap();
        let kept = format!("project.json.{}-0.tmp", std::process::id());
        assert_eq!(renamed.file, "Polish.tir");
        assert_eq!(
            renamed.warning.unwrap(),
            format!(
                "The renamed draft is in place, but Tir could not finish writing the rename: \
                 “project.json” changed on disk while Tir was writing it, and Tir could not put \
                 that version back: it is kept as “{kept}” (Permission denied (os error 13))"
            )
        );
        assert_eq!(
            renamed.retained,
            ["First Draft.tir", "First Draft.fountain"]
        );
        assert_eq!(trial.read("Salt Line/project.json"), TIDE);
        assert_eq!(trial.read(&format!("Salt Line/{kept}")), LOW);
        assert_eq!(trial.read("Salt Line/drafts/Polish.tir"), FIRST);
        assert_eq!(trial.read("Salt Line/drafts/Polish.fountain"), FIRST_COPY);
        assert_eq!(trial.read("Salt Line/drafts/First Draft.tir"), FIRST);
    }

    #[test]
    fn a_rename_keeps_the_renamed_files_when_tir_cannot_tell_which_manifest_is_in_place() {
        let trial = Trial::new();
        let manifest = trial.root.join("Salt Line/project.json");
        let unreadable = {
            let manifest = manifest.clone();
            move |path: &Path| {
                if path == manifest {
                    fs::set_permissions(&manifest, fs::Permissions::from_mode(0o000)).unwrap();
                }
            }
        };
        let error = racing(unreadable, || {
            rename_in_salt_line(&trial.root, "First Draft.tir", "Polish.tir", SALT_TO_TIDE)
        })
        .unwrap_err();
        fs::set_permissions(&manifest, fs::Permissions::from_mode(0o644)).unwrap();
        assert!(matches!(error, Error::Changed(_)), "{error}");
        assert_eq!(trial.read("Salt Line/project.json"), SALT);
        assert_eq!(
            trial.names("Salt Line/drafts"),
            [
                "First Draft.fountain",
                "First Draft.tir",
                "Polish.fountain",
                "Polish.tir"
            ]
        );
        assert_eq!(trial.read("Salt Line/drafts/Polish.tir"), FIRST);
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
        assert!(error.is_missing(), "{error}");
        assert_eq!(error.to_string(), "The draft file “Gone.tir” is missing.");
        let error = read_draft(&trial.root, "Salt Line", "Gone.tir").unwrap_err();
        assert!(error.is_missing(), "{error}");
        assert!(
            write_draft(
                &trial.root,
                "Tide Line",
                "First Draft.tir",
                REWRITE,
                "",
                None
            )
            .unwrap_err()
            .is_missing()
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
        assert!(matches!(error, Error::Refused(_)), "{error}");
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
        assert!(matches!(error, Error::Refused(_)), "{error}");
        assert!(copy.is_dir());
        assert_eq!(trial.read("Salt Line/drafts/First Draft.tir"), FIRST);
        trial.assert_outside_untouched();
    }

    #[test]
    fn a_copy_that_cannot_be_written_is_reported_after_the_draft() {
        let trial = Trial::new();
        let long = draft_whose_copys_temporary_file_is_too_long();

        assert!(create_draft(&trial.root, "Salt Line", &long, REWRITE, "", SALT_TO_TIDE).is_err());
        trial.assert_salt_line_untouched();
        assert!(create_project(&trial.root, "Tide Line", TIDE, &long, FIRST, "").is_err());
        assert_eq!(trial.names(""), ["Salt Line"]);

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
        let long = draft_whose_copys_temporary_file_is_too_long();
        fs::write(trial.root.join("Salt Line/drafts").join(&long), FIRST).unwrap();
        library.saw("Salt Line", &long, FIRST);
        assert!(
            library
                .save(&trial.root, "Salt Line", &long, REWRITE, "")
                .is_err()
        );
        let error = library
            .save(&trial.root, "Salt Line", &long, FIRST, "")
            .unwrap_err();
        assert!(!matches!(error, Error::Changed(_)), "{error}");
        assert_eq!(trial.read(&format!("Salt Line/drafts/{long}")), FIRST);
        library.saw("Salt Line", "First Draft.tir", FIRST);
        fs::write(trial.root.join("Salt Line/drafts/First Draft.tir"), PULLED).unwrap();
        let save = |text| library.save(&trial.root, "Salt Line", "First Draft.tir", text, "");
        assert!(matches!(save(REWRITE), Err(Error::Changed(_))));
        assert!(save(REWRITE).is_err());
        assert_eq!(trial.read("Salt Line/drafts/First Draft.tir"), PULLED);
        library.saw("Salt Line", "First Draft.tir", PULLED);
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
        files::replace(&file, REWRITE.as_bytes()).unwrap();
        assert_eq!(files::read_text(&copy).unwrap(), FIRST_COPY);
        let inode = fs::metadata(&file).unwrap().ino();

        let reopened = Library::new(Some(trial.root.clone()), None);
        let text = read_draft(&trial.root, folder, draft).unwrap();
        assert_eq!(text, REWRITE);
        reopened.saw(folder, draft, &text);
        let repair = || {
            reopened
                .reconcile_copy(&trial.root, folder, draft, REWRITE_COPY)
                .unwrap()
        };
        assert!(matches!(repair(), Wrote::Files));
        assert_eq!(files::read_text(&copy).unwrap(), REWRITE_COPY);
        assert_eq!(files::read_text(&file).unwrap(), REWRITE);
        assert_eq!(fs::metadata(&file).unwrap().ino(), inode);

        let copy_inode = fs::metadata(&copy).unwrap().ino();
        assert!(matches!(repair(), Wrote::Nothing));
        assert_eq!(fs::metadata(&copy).unwrap().ino(), copy_inode);

        fs::remove_file(&copy).unwrap();
        assert!(matches!(repair(), Wrote::Files));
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
        assert!(matches!(error, Error::Changed(_)), "{error}");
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
            SALT_TO_TIDE,
        )
        .unwrap();
        fs::write(trial.root.join("Salt Line/drafts/Notes.fountain"), "notes").unwrap();
        for draft in ["Polish.tir", "Notes.tir"] {
            let error = create_draft(&trial.root, "Salt Line", draft, REWRITE, "", TIDE_TO_LOW)
                .unwrap_err();
            assert!(matches!(error, Error::Taken(_)), "{draft}: {error}");
            let error = rename_in_salt_line(&trial.root, "First Draft.tir", draft, TIDE_TO_LOW)
                .unwrap_err();
            assert!(matches!(error, Error::Taken(_)), "{draft}: {error}");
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
        let long = name_whose_temporary_file_is_too_long();
        assert!(create_draft(&trial.root, "Salt Line", &long, REWRITE, "", SALT_TO_TIDE).is_err());
        assert!(rename_in_salt_line(&trial.root, "First Draft.tir", &long, SALT_TO_TIDE).is_err());
        trial.assert_salt_line_untouched();
    }

    #[test]
    fn a_new_draft_whose_project_changes_as_it_is_published_leaves_no_files() {
        let trial = Trial::new();
        let manifest = trial.root.join("Salt Line").join(PROJECT);
        let error = racing(
            pull_when_tir_commits(manifest.clone(), manifest, LOW),
            || {
                create_draft(
                    &trial.root,
                    "Salt Line",
                    "Polish.tir",
                    REWRITE,
                    REWRITE_COPY,
                    SALT_TO_TIDE,
                )
            },
        )
        .unwrap_err();
        assert!(matches!(error, Error::Changed(_)), "{error}");
        assert_eq!(
            trial.names("Salt Line/drafts"),
            ["First Draft.fountain", "First Draft.tir"]
        );
        assert_eq!(trial.read("Salt Line/project.json"), LOW);
    }

    #[test]
    fn a_new_draft_stays_when_the_project_published_for_it_names_it() {
        let trial = Trial::new();
        let manifest = trial.root.join("Salt Line").join(PROJECT);
        let error = refusing_renames(the_second_rename_to(manifest.clone()), || {
            racing(
                pull_when_tir_commits(manifest.clone(), manifest, LOW),
                || {
                    create_draft(
                        &trial.root,
                        "Salt Line",
                        "Polish.tir",
                        REWRITE,
                        REWRITE_COPY,
                        SALT_TO_TIDE,
                    )
                },
            )
        })
        .unwrap_err();
        let kept = format!("{PROJECT}.{}-0.tmp", std::process::id());
        assert!(error.to_string().contains(&kept), "{error}");
        assert_eq!(trial.read("Salt Line/project.json"), TIDE);
        assert_eq!(trial.read(&format!("Salt Line/{kept}")), LOW);
        assert_eq!(trial.read("Salt Line/drafts/Polish.tir"), REWRITE);
        assert_eq!(trial.read("Salt Line/drafts/Polish.fountain"), REWRITE_COPY);
    }

    #[test]
    fn a_failed_copy_publication_rolls_back_a_draft_rename() {
        let trial = Trial::new();
        let to = draft_whose_copys_temporary_file_is_too_long();
        assert!(rename_in_salt_line(&trial.root, "First Draft.tir", &to, SALT_TO_TIDE).is_err());
        trial.assert_salt_line_untouched();
        trial.assert_outside_untouched();
    }

    #[test]
    fn a_hard_link_is_no_other_spelling_of_a_draft() {
        let trial = Trial::new();
        let drafts = trial.root.join("Salt Line/drafts");
        fs::hard_link(drafts.join("First Draft.tir"), drafts.join("Polish.tir")).unwrap();
        let error = rename_in_salt_line(&trial.root, "First Draft.tir", "Polish.tir", SALT_TO_TIDE)
            .unwrap_err();
        assert!(matches!(error, Error::Taken(_)), "{error}");
        assert_eq!(
            trial.names("Salt Line/drafts"),
            ["First Draft.fountain", "First Draft.tir", "Polish.tir"]
        );
        assert_eq!(trial.read("Salt Line/drafts/Polish.tir"), FIRST);
        assert_eq!(trial.read("Salt Line/project.json"), SALT);
    }
}
