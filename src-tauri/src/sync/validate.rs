use super::format::{Manifest, Unreadable, check_draft, object};
use crate::git::tree::Change;
use crate::git::{self, Git};
use crate::library::apply::Write;
use crate::library::dictionary::DICTIONARY;
use crate::library::names;
use std::borrow::Cow;
use std::collections::BTreeMap;
use std::path::Path;

pub(super) fn backup_path(path: &str) -> bool {
    path == ".gitignore" || names::is_backup_path(path)
}

fn not_tirs(path: &str) -> String {
    format!(
        "GitHub’s copy of the library holds “{path}”, which isn’t a Tir file, so Tir \
         brings nothing in. Remove it from the repository to keep syncing."
    )
}

pub(super) fn unreadable(path: &str) -> String {
    format!(
        "GitHub’s copy of “{path}” is damaged, so Tir brings nothing in. Open the library on your \
         other computer and save it again."
    )
}

fn foreign_path(changes: &[Change]) -> Option<String> {
    changes
        .iter()
        .map(|change| change.path.as_str())
        .find(|path| !backup_path(path))
        .map(not_tirs)
}

pub(crate) fn incoming_changes(
    git: &Git,
    root: &Path,
    base: Option<&str>,
    tip: &str,
) -> Result<Result<Vec<Change>, String>, git::Error> {
    let changes = match git.changes_since(root, base, tip) {
        Ok(changes) => changes,
        Err(git::Error::Refused(reason)) => return Ok(Err(reason)),
        Err(error) => return Err(error),
    };
    if let Some(reason) = foreign_path(&changes) {
        return Ok(Err(reason));
    }
    Ok(match tree_refusal(git, root, tip)? {
        Some(reason) => Err(reason),
        None => Ok(changes),
    })
}

pub fn tree_refusal(git: &Git, root: &Path, tip: &str) -> Result<Option<String>, git::Error> {
    let entries = match git.tree_changes(root, tip) {
        Ok(entries) => entries,
        Err(git::Error::Refused(reason)) => return Ok(Some(reason)),
        Err(error) => return Err(error),
    };
    snapshot_refusal(git, root, &snapshot(&entries), unreadable)
}

pub(super) fn combination_refusal(
    git: &Git,
    root: &Path,
    ours: &str,
    writes: &[Write],
) -> Result<Option<String>, git::Error> {
    let entries = git.tree_changes(root, ours)?;
    let mut combined = snapshot(&entries);
    for write in writes {
        match write.bytes() {
            Some(bytes) => {
                combined.insert(&write.path, Contents::Planned(bytes));
            }
            None => {
                combined.remove(write.path.as_str());
            }
        }
    }
    snapshot_refusal(git, root, &combined, |path| {
        format!("“{path}” in Tir’s plan is damaged, so it combined nothing.")
    })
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

enum Checked<'a> {
    Dictionary,
    Draft,
    Manifest { folder: &'a str },
}

impl<'a> Checked<'a> {
    fn of(path: &'a str) -> Option<Self> {
        if path == DICTIONARY {
            Some(Self::Dictionary)
        } else if let Some(folder) = names::manifest_folder(path) {
            Some(Self::Manifest { folder })
        } else if path.ends_with(".tir") {
            Some(Self::Draft)
        } else {
            None
        }
    }
}

fn snapshot_refusal(
    git: &Git,
    root: &Path,
    files: &BTreeMap<&str, Contents<'_>>,
    damaged: impl Fn(&str) -> String,
) -> Result<Option<String>, git::Error> {
    for (&path, contents) in files {
        if !backup_path(path) {
            return Ok(Some(not_tirs(path)));
        }
        let Some(checked) = Checked::of(path) else {
            continue;
        };
        let bytes = match contents {
            Contents::Blob(id) => Cow::Owned(git.blob(root, id)?),
            Contents::Planned(bytes) => Cow::Borrowed(*bytes),
        };
        let refusal = match checked {
            Checked::Dictionary => std::str::from_utf8(&bytes).is_err().then(|| damaged(path)),
            Checked::Draft => object(&bytes)
                .and_then(|data| check_draft(&data))
                .err()
                .map(|unreadable| unreadable.reason(|| damaged(path))),
            Checked::Manifest { folder } => missing_draft(path, folder, &bytes, files)
                .unwrap_or_else(|unreadable| Some(unreadable.reason(|| damaged(path)))),
        };
        if refusal.is_some() {
            return Ok(refusal);
        }
    }
    Ok(None)
}

fn missing_draft(
    path: &str,
    folder: &str,
    bytes: &[u8],
    files: &BTreeMap<&str, Contents<'_>>,
) -> Result<Option<String>, Unreadable> {
    let data = object(bytes)?;
    let manifest = Manifest::read(&data)?;
    Ok(manifest
        .files()
        .map(|file| names::draft_path(folder, file))
        .find(|reference| !files.contains_key(reference.as_str()))
        .map(|reference| {
            format!("“{path}” names a missing draft, “{reference}”, so Tir brings nothing in.")
        }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sync::format::{DRAFT_VERSION, NEWER, PROJECT_VERSION};
    use crate::test_support::{draft_fixture, manifest_by_id, manifest_by_path};
    use serde_json::{Map, Value, json};

    const MANIFEST: &str = "Salt Line/project.json";

    fn identified() -> Value {
        manifest_by_id(
            "salt",
            &[("Rewrite.tir", "rewrite"), ("First Draft.tir", "first")],
        )
    }

    fn by_path() -> Value {
        manifest_by_path(&["Rewrite.tir", "First Draft.tir"])
    }

    fn edited(mut manifest: Value, edit: impl FnOnce(&mut Map<String, Value>)) -> Value {
        edit(manifest.as_object_mut().unwrap());
        manifest
    }

    fn refusal(manifest: &Value, drafts: &[&str]) -> Option<String> {
        let manifest = manifest.to_string();
        let draft = draft_fixture("INT.", DRAFT_VERSION);
        let paths: Vec<_> = drafts
            .iter()
            .map(|file| names::draft_path("Salt Line", file))
            .collect();
        let mut files = BTreeMap::from([(MANIFEST, Contents::Planned(manifest.as_bytes()))]);
        for path in &paths {
            files.insert(path, Contents::Planned(draft.as_bytes()));
        }
        let unused = Path::new("unused");
        let git = Git::sandboxed(unused.into());
        snapshot_refusal(&git, unused, &files, |path| format!("{path} is damaged")).unwrap()
    }

    fn draft(n: usize, key: &'static str, value: Value) -> impl FnOnce(&mut Map<String, Value>) {
        move |manifest| manifest["drafts"][n][key] = value
    }

    #[test]
    fn accepts_only_manifests_in_the_shape_tir_writes() {
        let both = ["First Draft.tir", "Rewrite.tir"];
        assert_eq!(refusal(&by_path(), &both), None);
        assert_eq!(refusal(&identified(), &both), None);
        let damaged = [
            edited(by_path(), |manifest| {
                manifest.insert("id".into(), json!("salt"));
            }),
            edited(by_path(), draft(0, "id", json!("rewrite"))),
            edited(identified(), |manifest| {
                manifest.remove("id");
            }),
            edited(identified(), |manifest| manifest["id"] = json!("")),
            edited(identified(), |manifest| {
                manifest["drafts"][0].as_object_mut().unwrap().remove("id");
            }),
            edited(identified(), draft(0, "id", json!("first"))),
            edited(identified(), |manifest| {
                manifest.insert("notes".into(), json!(""));
            }),
            edited(identified(), draft(0, "notes", json!(""))),
            edited(identified(), |manifest| manifest["name"] = json!(1)),
            edited(identified(), draft(0, "name", Value::Null)),
            edited(identified(), |manifest| {
                manifest["activeDraft"] = json!("Other.tir")
            }),
            edited(identified(), draft(0, "file", json!("Rewrite.fountain"))),
            edited(identified(), draft(0, "file", json!(".Rewrite.tir"))),
            edited(identified(), draft(0, "file", json!("Old/Rewrite.tir"))),
            edited(
                identified(),
                draft(0, "file", json!(format!("{}.tir", "R".repeat(252)))),
            ),
            edited(identified(), draft(0, "file", json!("First Draft.tir"))),
            edited(identified(), |manifest| {
                manifest["format"] = json!("tir-draft")
            }),
            edited(identified(), |manifest| manifest["version"] = json!(0)),
            edited(identified(), |manifest| manifest["version"] = json!(1.5)),
            edited(identified(), |manifest| manifest["version"] = json!("2")),
        ];
        for manifest in damaged {
            assert_eq!(
                refusal(&manifest, &both),
                Some(format!("{MANIFEST} is damaged")),
                "{manifest}"
            );
        }
    }

    #[test]
    fn refuses_a_newer_manifest_as_newer_whatever_it_holds() {
        let newer = edited(identified(), |manifest| {
            manifest["version"] = json!(PROJECT_VERSION + 1);
            manifest.remove("drafts");
            manifest.insert("chapters".into(), json!({}));
        });
        assert_eq!(refusal(&newer, &[]), Some(NEWER.into()));
    }

    #[test]
    fn names_the_first_missing_draft_by_file_name() {
        assert_eq!(
            refusal(&identified(), &[]),
            Some(
                "“Salt Line/project.json” names a missing draft, “Salt Line/drafts/First \
                 Draft.tir”, so Tir brings nothing in."
                    .into()
            )
        );
    }
}
