//! Draft identity comes from project manifests, never from equal draft blobs.

use crate::git::tree::Change;
use crate::git::{self, Git};
use crate::sync::{Sides, Texts};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use std::path::Path;

#[derive(Clone, Debug, Deserialize, PartialEq, Eq, Serialize)]
pub struct Move {
    pub from: String,
    pub to: String,
    pub changed: bool,
}

#[derive(Deserialize)]
struct Manifest {
    format: String,
    version: u64,
    id: Option<String>,
    drafts: Vec<Draft>,
}

#[derive(Deserialize)]
struct Draft {
    id: Option<String>,
    file: String,
}

fn manifest(text: Option<&str>) -> Option<Manifest> {
    let manifest: Manifest = serde_json::from_str(text?).ok()?;
    (manifest.format == "tir-project").then_some(manifest)
}

#[derive(Clone, Copy)]
struct Blobs<'a> {
    base: Option<&'a str>,
    ours: Option<&'a str>,
    theirs: Option<&'a str>,
}

pub(crate) fn manifests(texts: &BTreeMap<String, Texts>, changes: &[Sides]) -> Vec<Move> {
    verified(
        texts,
        changes.iter().map(|side| {
            (
                side.path.as_str(),
                Blobs {
                    base: side.base.as_deref(),
                    ours: side.ours.as_deref(),
                    theirs: side.theirs.as_deref(),
                },
            )
        }),
    )
}

/// The changed manifests contain both endpoints of a filesystem rename.
/// Only explicit identities in the destination can establish a move. A
/// v1 source is identified by its paths, as it is before a v2 rename.
fn verified<'a>(
    texts: &BTreeMap<String, Texts>,
    changes: impl Iterator<Item = (&'a str, Blobs<'a>)>,
) -> Vec<Move> {
    let mut sources = HashMap::new();
    let mut destinations = HashMap::new();
    let sides: HashMap<_, _> = changes.collect();
    for (path, texts) in texts {
        let Some(folder) = path.strip_suffix("/project.json") else {
            continue;
        };
        if let Some(project) = manifest(texts.base.as_deref()) {
            let drafts = sources
                .entry(project.id.unwrap_or_else(|| format!("legacy:{folder}")))
                .or_insert_with(HashMap::new);
            for draft in project.drafts {
                let path = format!("{folder}/drafts/{}", draft.file);
                let old = sides.get_key_value(path.as_str()).and_then(|(path, side)| {
                    if side.ours == side.base && side.theirs.is_none() {
                        side.base.map(|blob| (*path, blob))
                    } else {
                        None
                    }
                });
                drafts
                    .entry(draft.id.unwrap_or_else(|| format!("legacy:{path}")))
                    .and_modify(|entry| *entry = None)
                    .or_insert(old);
            }
        }
        if let Some(project) = manifest(texts.theirs.as_deref()).filter(|value| value.version == 2)
            && let Some(project_id) = project.id
        {
            let drafts = destinations.entry(project_id).or_insert_with(HashMap::new);
            for draft in project.drafts {
                let Some(draft_id) = draft.id else { continue };
                let path = format!("{folder}/drafts/{}", draft.file);
                let new = sides.get_key_value(path.as_str()).and_then(|(path, side)| {
                    if side.base.is_none() && side.ours.is_none() {
                        side.theirs.map(|blob| (*path, blob))
                    } else {
                        None
                    }
                });
                drafts
                    .entry(draft_id)
                    .and_modify(|entry| *entry = None)
                    .or_insert(new);
            }
        }
    }
    let mut moves = Vec::new();
    for (project_id, drafts) in sources {
        let Some(targets) = destinations.get(&project_id) else {
            continue;
        };
        for (draft_id, old) in drafts {
            if let (Some((from, base)), Some(Some((to, theirs)))) = (old, targets.get(&draft_id)) {
                moves.push(Move {
                    from: from.to_owned(),
                    to: (*to).to_owned(),
                    changed: base != *theirs,
                });
            }
        }
    }
    moves.sort_unstable_by(|a, b| a.from.cmp(&b.from));
    moves
}

pub(crate) fn between(
    git: &Git,
    root: &Path,
    before: Option<&str>,
    after: &str,
    changes: &[Change],
) -> Result<Vec<Move>, git::Error> {
    let Some(before) = before else {
        return Ok(Vec::new());
    };
    let mut texts = BTreeMap::new();
    let read = |commit: &str, path: &str| {
        git.entry(root, commit, path)?
            .map(|id| {
                git.blob(root, &id)
                    .map(|bytes| String::from_utf8(bytes).ok())
            })
            .transpose()
            .map(Option::flatten)
    };
    for change in changes
        .iter()
        .filter(|change| change.path.ends_with("/project.json"))
    {
        texts.insert(
            change.path.clone(),
            Texts {
                base: read(before, &change.path)?,
                ours: None,
                theirs: read(after, &change.path)?,
            },
        );
    }
    let sides = changes
        .iter()
        .filter(|change| change.path.ends_with(".tir"))
        .map(|change| {
            (
                change.path.as_str(),
                Blobs {
                    base: change.before.as_deref(),
                    ours: change.before.as_deref(),
                    theirs: change.after.as_deref(),
                },
            )
        });
    Ok(verified(&texts, sides))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn an_edited_legacy_draft_follows_its_explicit_identity_but_not_a_byte_match() {
        let first = "Salt Line/drafts/First.tir";
        let polish = "Salt Line/drafts/Polish.tir";
        let blank = "Other/drafts/First.tir";
        let text = |version, id, drafts| {
            Some(
                json!({ "format": "tir-project", "version": version, "id": id, "drafts": drafts })
                    .to_string(),
            )
        };
        let mut texts = BTreeMap::from([
            (
                "Salt Line/project.json".into(),
                Texts {
                    base: text(1, None, json!([{"file": "First.tir"}])),
                    ours: None,
                    theirs: text(
                        2,
                        Some("legacy:Salt Line"),
                        json!([{"file": "Polish.tir", "id": "legacy:Salt Line/drafts/First.tir"}]),
                    ),
                },
            ),
            (
                "Other/project.json".into(),
                Texts {
                    base: None,
                    ours: None,
                    theirs: text(
                        2,
                        Some("new-project"),
                        json!([{"file": "First.tir", "id": "new-draft"}]),
                    ),
                },
            ),
        ]);
        let sides = [
            Sides {
                path: first.into(),
                base: Some("a".into()),
                ours: Some("a".into()),
                theirs: None,
            },
            Sides {
                path: polish.into(),
                base: None,
                ours: None,
                theirs: Some("b".into()),
            },
            Sides {
                path: blank.into(),
                base: None,
                ours: None,
                theirs: Some("a".into()),
            },
        ];
        assert_eq!(
            manifests(&texts, &sides),
            vec![Move {
                from: first.into(),
                to: polish.into(),
                changed: true,
            }]
        );
        texts.get_mut("Salt Line/project.json").unwrap().theirs = None;
        assert!(manifests(&texts, &sides).is_empty());
    }
}
