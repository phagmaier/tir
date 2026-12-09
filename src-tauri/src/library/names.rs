use super::dictionary::DICTIONARY;
use super::{COPY, DRAFT, DRAFTS, PROJECT};
use crate::error::Error;
use crate::files;
use std::ffi::OsStr;
use std::fs;
use std::io;
use std::os::unix::ffi::OsStrExt;
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};

fn is_entry(name: &str) -> bool {
    !name.is_empty()
        && !name.starts_with('.')
        && !name.contains(['/', '\\', '\0'])
        && name.len() <= 255
}

pub(super) fn entry(name: &str) -> Result<&str, Error> {
    if is_entry(name) {
        Ok(name)
    } else {
        Err(Error::Refused(format!(
            "“{name}” is not a name Tir gives anything in the library."
        )))
    }
}

pub(crate) fn is_draft_file(name: &str) -> bool {
    is_entry(name) && name.ends_with(DRAFT)
}

pub(super) fn draft_entry(name: &str) -> Result<&str, Error> {
    if entry(name)?.ends_with(DRAFT) {
        Ok(name)
    } else {
        Err(Error::Refused(format!("“{name}” is not a draft's file.")))
    }
}

pub(crate) fn manifest_path(folder: &str) -> String {
    format!("{folder}/{PROJECT}")
}

pub(crate) fn drafts_path(folder: &str) -> String {
    format!("{folder}/{DRAFTS}")
}

pub(crate) fn draft_path(folder: &str, file: &str) -> String {
    format!("{folder}/{DRAFTS}/{file}")
}

pub(crate) fn manifest_folder(path: &str) -> Option<&str> {
    path.rsplit_once('/')
        .filter(|(_, name)| *name == PROJECT)
        .map(|(folder, _)| folder)
}

pub(crate) fn is_manifest(path: &str) -> bool {
    manifest_folder(path).is_some()
}

pub(crate) fn is_backup_path(path: &str) -> bool {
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

pub(super) fn project_dir(root: &Path, folder: &str) -> Result<PathBuf, Error> {
    real_dir(root.join(entry(folder)?))
}

pub(super) fn drafts_dir(dir: &Path) -> Result<PathBuf, Error> {
    real_dir(dir.join(DRAFTS))
}

pub(super) fn real_dir(dir: PathBuf) -> Result<PathBuf, Error> {
    if fs::symlink_metadata(&dir)?.is_dir() {
        Ok(dir)
    } else {
        Err(Error::Refused(format!(
            "“{}” is not a folder in the library.",
            files::shown_name(&dir)
        )))
    }
}

pub(super) fn regular_file(file: &Path) -> Result<&Path, Error> {
    if fs::symlink_metadata(file)?.is_file() {
        Ok(file)
    } else {
        Err(Error::Refused(format!(
            "“{}” is not a file in the library.",
            files::shown_name(file)
        )))
    }
}

pub(super) fn copy_of(file: &Path) -> PathBuf {
    let name = file.file_name().unwrap_or(file.as_os_str());
    let stem = name
        .as_bytes()
        .strip_suffix(DRAFT.as_bytes())
        .map_or(name, OsStr::from_bytes);
    let mut copy = stem.to_os_string();
    copy.push(COPY);
    file.with_file_name(copy)
}

pub(super) fn spelling_alias(from: &Path, to: &Path) -> io::Result<bool> {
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library::draft::{
        create_draft, delete_draft, read_draft, rename_draft, write_draft,
    };
    use crate::library::fixtures::*;
    use crate::library::project::{create_project, rename_project, write_project};
    use std::os::unix::fs::symlink;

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
            let refused = |result: Result<(), Error>| {
                assert!(
                    matches!(result, Err(Error::Refused(_))),
                    "{folder:?}: {result:?}"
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
            refused(delete_as_listed(&trial.root, folder));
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
            let refused = |result: Result<(), Error>| {
                assert!(
                    matches!(result, Err(Error::Refused(_))),
                    "{draft:?}: {result:?}"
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
                    case_checkpoint(),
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
                    case_checkpoint(),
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
        create_tide_line(&trial.root);
        fs::remove_dir_all(trial.root.join("Tide Line/drafts")).unwrap();
        symlink(&trial.outside, trial.root.join("Tide Line/drafts")).unwrap();
        symlink(
            trial.outside.join(PROJECT),
            trial.root.join("Salt Line/drafts/Linked.tir"),
        )
        .unwrap();

        let refused = |result: Result<(), Error>| {
            assert!(matches!(result, Err(Error::Refused(_))), "{result:?}");
        };
        refused(write_project(&trial.root, "Linked", SALT, TIDE));
        refused(rename_project(&trial.root, "Linked", "Moved", SALT, TIDE).map(drop));
        refused(delete_as_listed(&trial.root, "Linked"));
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
                case_checkpoint(),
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
        refused(delete_as_listed(&trial.root, "Tide Line"));
        refused(delete_as_listed(&trial.root, "Salt Line"));
        trial.assert_outside_untouched();
        fs::remove_file(trial.root.join("Tide Line/drafts")).unwrap();
        fs::remove_file(trial.root.join("Salt Line/drafts/Linked.tir")).unwrap();
        delete_as_listed(&trial.root, "Tide Line").unwrap();
        delete_as_listed(&trial.root, "Salt Line").unwrap();
        assert_eq!(trial.names(""), ["Linked"]);
        trial.assert_outside_untouched();
    }

    #[test]
    fn a_hard_link_is_no_other_spelling_of_a_draft() {
        let trial = Trial::new();
        let drafts = trial.root.join("Salt Line/drafts");
        fs::hard_link(drafts.join("First Draft.tir"), drafts.join("Polish.tir")).unwrap();
        let error = rename_draft(
            &trial.root,
            "Salt Line",
            "First Draft.tir",
            "Polish.tir",
            SALT,
            TIDE,
            case_checkpoint(),
        )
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
