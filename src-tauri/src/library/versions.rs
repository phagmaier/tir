use super::Library;
use super::commands::attempt;
use super::names::{self, draft_entry, project_dir};
use super::project::read_project;
use crate::error::Error;
use crate::git::Git;
use crate::git::versions::{Found, Limit, OpenDraft, Version};
use crate::sync::format::{Manifest, object};
use serde::Serialize;
use std::collections::{BTreeSet, HashSet};
use std::fs;
use std::path::Path;

#[derive(Default)]
pub(super) struct Recorded {
    listing: u64,
    versions: Vec<Version>,
}

#[derive(Serialize, Debug, PartialEq)]
pub(crate) struct Versions {
    listing: u64,
    versions: Vec<Dated>,
    limits: BTreeSet<Limit>,
}

#[derive(Serialize, Debug, PartialEq)]
struct Dated {
    date: f64,
}

impl Library {
    pub(super) fn list_versions(
        &self,
        git: &Git,
        folder: &str,
        file: &str,
    ) -> Result<Versions, Error> {
        let (root, open) = attempt(self, |root| {
            Ok((root.to_owned(), draft_on_disk(root, folder, file)?))
        })?;
        let found = git.versions(&root, &open).map_err(|error| {
            Error::Other(format!(
                "Tir could not read the library's history, so it can't look up this draft's \
                 versions. {}",
                error.sentence()
            ))
        })?;
        Ok(self.record(found))
    }

    pub(super) fn read_version(
        &self,
        git: &Git,
        listing: u64,
        index: usize,
    ) -> Result<String, Error> {
        let version = self.recorded(listing, index)?;
        let root = self.handle.checked_root()?;
        String::from_utf8(git.blob(root, &version.blob)?)
            .map_err(|_| Error::Other("That version is not UTF-8 text.".into()))
    }

    fn record(&self, found: Found) -> Versions {
        let mut recorded = crate::lock(&self.versions);
        recorded.listing += 1;
        let versions = found
            .versions
            .iter()
            .map(|version| Dated {
                date: version.authored as f64 * 1000.0,
            })
            .collect();
        recorded.versions = found.versions;
        Versions {
            listing: recorded.listing,
            versions,
            limits: found.limits,
        }
    }

    fn recorded(&self, listing: u64, index: usize) -> Result<Version, Error> {
        let recorded = crate::lock(&self.versions);
        if recorded.listing != listing {
            return Err(Error::Changed(
                "Tir has looked up this draft's versions again since this list was made. \
                 Choose from the newer list."
                    .into(),
            ));
        }
        recorded
            .versions
            .get(index)
            .cloned()
            .ok_or_else(|| Error::Refused("That version is not in the list.".into()))
    }
}

pub(crate) fn draft_on_disk(root: &Path, folder: &str, file: &str) -> Result<OpenDraft, Error> {
    let dir = project_dir(root, folder)?;
    draft_entry(file)?;
    let text = read_project(&dir)?;
    let unreadable = || {
        Error::Refused(format!(
            "Tir can't read “{folder}”'s project file, so it can't look up this draft's versions."
        ))
    };
    let data = object(text.as_bytes()).map_err(|_| unreadable())?;
    let manifest = Manifest::read(&data).map_err(|_| unreadable())?;
    let Some(identity) = manifest.drafts.get(file) else {
        return Err(Error::Refused(format!(
            "“{file}” is not listed in “{folder}”'s project file, so Tir can't look up its \
             versions."
        )));
    };
    let project = manifest.project.anchored(folder);
    let mut entries = HashSet::new();
    let mut project_elsewhere = false;
    for entry in fs::read_dir(root)? {
        let Ok(name) = entry?.file_name().into_string() else {
            continue;
        };
        let project_folder = names::is_visible_entry(&name) && !name.ends_with(".tmp");
        if name != folder && project_folder && !project_elsewhere {
            project_elsewhere = holds(&root.join(&name), &name, &project);
        }
        entries.insert(name);
    }
    Ok(OpenDraft {
        draft: identity.anchored(&names::draft_path(folder, file)),
        folder: folder.to_owned(),
        explicit: manifest.explicit(),
        project,
        project_elsewhere,
        entries,
    })
}

fn holds(dir: &Path, folder: &str, project: &str) -> bool {
    let Ok(text) = read_project(dir) else {
        return false;
    };
    object(text.as_bytes()).is_ok_and(|data| {
        Manifest::read(&data).is_ok_and(|manifest| manifest.holds(folder, project))
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::{
        FEBRUARY, FEBRUARY_DATE, JANUARY, JANUARY_DATE, TempDir, commit_dated, draft_fixture, edit,
        elsewhere, failing_while, initialised, library_in, recorded, sandboxed, wait_until,
        wrapped,
    };
    use std::thread;

    const FIRST: &str = "First Draft.tir";

    #[test]
    fn names_a_version_by_listing_and_index_until_a_newer_listing_replaces_it() {
        let dir = TempDir::new();
        let (git, root) = initialised(&dir);
        commit_dated(&dir, &root, JANUARY_DATE);
        edit(&root, "{\"two\":2}\n");
        commit_dated(&dir, &root, FEBRUARY_DATE);
        let library = Library::new(Some(root), None);
        let listed = library.list_versions(&git, "Salt Line", FIRST).unwrap();
        assert_eq!(
            listed.versions,
            [Dated { date: FEBRUARY }, Dated { date: JANUARY }]
        );
        assert!(listed.limits.is_empty());
        let read = |listing, index| library.read_version(&git, listing, index);
        assert_eq!(read(listed.listing, 0).unwrap(), "{\"two\":2}\n");
        let again = library.list_versions(&git, "Salt Line", FIRST).unwrap();
        assert!(matches!(read(listed.listing, 0), Err(Error::Changed(_))));
        assert_eq!(read(again.listing, 1).unwrap(), draft_fixture("INT.", 1));
        assert!(matches!(read(again.listing, 2), Err(Error::Refused(_))));
    }

    #[test]
    fn lists_none_before_the_first_recording() {
        let dir = TempDir::new();
        let none = |root: &Path| {
            let library = Library::new(Some(root.to_owned()), None);
            let listed = library
                .list_versions(&sandboxed(&dir), "Salt Line", FIRST)
                .unwrap();
            assert!(listed.versions.is_empty() && listed.limits.is_empty());
        };
        none(&library_in(&dir.0.join("no-git")));
        let (_, root) = initialised(&dir);
        none(&root);
    }

    #[test]
    fn refuses_names_outside_the_library_and_drafts_their_project_does_not_list() {
        let dir = TempDir::new();
        let (git, root) = recorded(&dir);
        let library = Library::new(Some(root.clone()), None);
        let refused = |folder: &str, file: &str| {
            let result = library.list_versions(&git, folder, file);
            assert!(
                matches!(result, Err(Error::Refused(_))),
                "{folder:?} {file:?}: {result:?}"
            );
        };
        for folder in ["", ".", "..", "../outside", ".git", "a/b"] {
            refused(folder, FIRST);
        }
        for file in ["../project.json", "First Draft.fountain", ".tir", "a/b.tir"] {
            refused("Salt Line", file);
        }
        fs::write(root.join("Salt Line/drafts/Stray.tir"), "{}\n").unwrap();
        refused("Salt Line", "Stray.tir");
        fs::write(root.join("Salt Line/project.json"), "{").unwrap();
        refused("Salt Line", FIRST);
    }

    #[test]
    fn says_plainly_that_history_could_not_be_read() {
        let dir = TempDir::new();
        let (_, root) = recorded(&dir);
        let library = Library::new(Some(root.clone()), None);
        let armed = dir.0.join("armed");
        fs::write(&armed, "").unwrap();
        let failing = failing_while(&dir, &armed, "log");
        let could_not_read =
            "Tir could not read the library's history, so it can't look up this draft's versions.";
        assert_eq!(
            library
                .list_versions(&failing, "Salt Line", FIRST)
                .unwrap_err()
                .to_string(),
            format!("{could_not_read} Could not read.")
        );
        elsewhere(&dir, &root, &["config", "core.pager", "cat"]);
        let refused = library
            .list_versions(&sandboxed(&dir), "Salt Line", FIRST)
            .unwrap_err()
            .to_string();
        assert!(
            refused.starts_with(&format!(
                "{could_not_read} The library's Git configuration has a setting Tir does not \
                 allow, core.pager."
            )),
            "{refused}"
        );
    }

    #[test]
    fn a_save_completes_while_git_is_held_mid_listing() {
        let dir = TempDir::new();
        let (_, root) = recorded(&dir);
        let listing = dir.0.join("listing");
        let release = dir.0.join("release");
        let held = wrapped(
            &dir,
            &format!(
                "for arg; do\n\
                 \tif [ \"$arg\" = log ]; then\n\
                 \t\t: > '{}'\n\
                 \t\twhile [ ! -e '{}' ]; do sleep 0.02; done\n\
                 \tfi\n\
                 done",
                listing.display(),
                release.display()
            ),
        );
        let library = Library::new(Some(root.clone()), None);
        let saved = draft_fixture("Saved mid-listing", 1);
        thread::scope(|threads| {
            let lookup = threads.spawn(|| library.list_versions(&held, "Salt Line", FIRST));
            wait_until("the listing", || listing.exists());
            attempt(&library, |root| {
                library.save(root, "Salt Line", FIRST, &saved, "INT.\n")
            })
            .unwrap();
            fs::write(&release, "").unwrap();
            let listed = lookup.join().unwrap().unwrap();
            assert_eq!(listed.versions.len(), 1);
        });
        assert_eq!(
            fs::read_to_string(root.join("Salt Line/drafts/First Draft.tir")).unwrap(),
            saved
        );
    }
}
