use super::committed_file;
use super::describe::{Sides, Texts};
use super::format::{Identity, Manifest, object};
use crate::git::tree::Change;
use crate::git::{self, Git};
use crate::library::names;
use serde::Serialize;
use serde_json::{Map, Value};
use std::collections::{BTreeMap, HashMap};
use std::path::Path;

#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct Move {
    pub(crate) from: String,
    pub(crate) to: String,
    pub(crate) changed: bool,
}

#[derive(Clone, Copy)]
struct End<'a> {
    path: &'a str,
    blob: &'a str,
}

#[derive(Default)]
struct Ends<'a> {
    departures: HashMap<&'a str, &'a str>,
    arrivals: HashMap<&'a str, &'a str>,
}

impl<'a> Ends<'a> {
    fn of_divergence(changes: &'a [Sides]) -> Self {
        let mut ends = Self::default();
        for side in changes {
            match (
                side.base.as_deref(),
                side.ours.as_deref(),
                side.theirs.as_deref(),
            ) {
                (Some(base), Some(ours), None) if ours == base => {
                    ends.departures.insert(&side.path, base);
                }
                (None, None, Some(theirs)) => {
                    ends.arrivals.insert(&side.path, theirs);
                }
                _ => {}
            }
        }
        ends
    }

    fn of_fast_forward(changes: &'a [Change]) -> Self {
        let mut ends = Self::default();
        for change in changes {
            match (change.before.as_deref(), change.after.as_deref()) {
                (Some(before), None) => {
                    ends.departures.insert(&change.path, before);
                }
                (None, Some(after)) => {
                    ends.arrivals.insert(&change.path, after);
                }
                _ => {}
            }
        }
        ends
    }

    fn departed(&self, path: &str) -> Option<End<'a>> {
        end(&self.departures, path)
    }

    fn arrived(&self, path: &str) -> Option<End<'a>> {
        end(&self.arrivals, path)
    }
}

fn end<'a>(ends: &HashMap<&'a str, &'a str>, path: &str) -> Option<End<'a>> {
    ends.get_key_value(path)
        .map(|(&path, &blob)| End { path, blob })
}

pub(super) fn of_divergence(texts: &BTreeMap<String, Texts>, changes: &[Sides]) -> Vec<Move> {
    identified(texts, &Ends::of_divergence(changes))
}

pub(super) fn of_fast_forward(
    git: &Git,
    root: &Path,
    before: Option<&str>,
    after: &str,
    changes: &[Change],
) -> Result<Vec<Move>, git::Error> {
    let Some(before) = before else {
        return Ok(Vec::new());
    };
    let text =
        |commit: &str, path: &str| -> Result<Option<String>, git::Error> {
            Ok(committed_file(git, root, commit, path)?
                .and_then(|bytes| String::from_utf8(bytes).ok()))
        };
    let mut texts = BTreeMap::new();
    for change in changes
        .iter()
        .filter(|change| names::is_manifest(&change.path))
    {
        texts.insert(
            change.path.clone(),
            Texts {
                base: text(before, &change.path)?,
                ours: None,
                theirs: text(after, &change.path)?,
            },
        );
    }
    Ok(identified(&texts, &Ends::of_fast_forward(changes)))
}

type Drafts<'a> = HashMap<String, Option<End<'a>>>;

fn identified(texts: &BTreeMap<String, Texts>, ends: &Ends<'_>) -> Vec<Move> {
    let mut sources: HashMap<String, Drafts> = HashMap::new();
    let mut destinations: HashMap<String, Drafts> = HashMap::new();
    for (path, texts) in texts {
        let Some(folder) = names::manifest_folder(path) else {
            continue;
        };
        if let Some(data) = parsed(&texts.base)
            && let Ok(manifest) = Manifest::read(&data)
        {
            let drafts = sources
                .entry(anchored(manifest.project, folder))
                .or_default();
            note(drafts, &manifest, folder, |path| ends.departed(path));
        }
        if let Some(data) = parsed(&texts.theirs)
            && let Ok(manifest) = Manifest::read(&data)
            && let Identity::Id(project) = manifest.project
        {
            let drafts = destinations.entry(project.to_owned()).or_default();
            note(drafts, &manifest, folder, |path| ends.arrived(path));
        }
    }
    let mut moves = Vec::new();
    for (project, drafts) in sources {
        let Some(targets) = destinations.get(&project) else {
            continue;
        };
        for (draft, departed) in drafts {
            if let (Some(from), Some(Some(to))) = (departed, targets.get(&draft)) {
                moves.push(Move {
                    from: from.path.to_owned(),
                    to: to.path.to_owned(),
                    changed: from.blob != to.blob,
                });
            }
        }
    }
    moves.sort_unstable_by(|a, b| a.from.cmp(&b.from));
    moves
}

fn parsed(text: &Option<String>) -> Option<Map<String, Value>> {
    object(text.as_deref()?.as_bytes()).ok()
}

fn note<'a>(
    drafts: &mut Drafts<'a>,
    manifest: &Manifest<'_>,
    folder: &str,
    end: impl Fn(&str) -> Option<End<'a>>,
) {
    for (file, identity) in &manifest.drafts {
        let path = names::draft_path(folder, file);
        drafts
            .entry(anchored(*identity, &path))
            .and_modify(|entry| *entry = None)
            .or_insert(end(&path));
    }
}

fn anchored(identity: Identity<'_>, path: &str) -> String {
    match identity {
        Identity::Path => format!("legacy:{path}"),
        Identity::Id(id) => id.to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::{manifest_by_id, manifest_by_path};
    use serde_json::Value;

    const FIRST: &str = "Salt Line/drafts/First.tir";
    const POLISH: &str = "Salt Line/drafts/Polish.tir";

    fn text(manifest: Value) -> Option<String> {
        Some(manifest.to_string())
    }

    fn salt_line(base: Option<String>, theirs: Option<String>) -> (String, Texts) {
        let ours = base.clone();
        let texts = Texts { base, ours, theirs };
        ("Salt Line/project.json".into(), texts)
    }

    fn renamed(was: &str, ours: &str, now: &str) -> Vec<Sides> {
        vec![
            Sides {
                path: FIRST.into(),
                base: Some(was.into()),
                ours: Some(ours.into()),
                theirs: None,
            },
            Sides {
                path: POLISH.into(),
                base: None,
                ours: None,
                theirs: Some(now.into()),
            },
        ]
    }

    fn moved(changed: bool) -> Vec<Move> {
        vec![Move {
            from: FIRST.into(),
            to: POLISH.into(),
            changed,
        }]
    }

    #[test]
    fn an_edited_legacy_draft_follows_its_explicit_identity_but_not_a_byte_match() {
        let mut texts = BTreeMap::from([
            salt_line(
                text(manifest_by_path(&["First.tir"])),
                text(manifest_by_id(
                    "legacy:Salt Line",
                    &[("Polish.tir", "legacy:Salt Line/drafts/First.tir")],
                )),
            ),
            (
                "Other/project.json".into(),
                Texts {
                    base: None,
                    ours: None,
                    theirs: text(manifest_by_id("new-project", &[("First.tir", "new-draft")])),
                },
            ),
        ]);
        let mut sides = renamed("a", "a", "b");
        sides.push(Sides {
            path: "Other/drafts/First.tir".into(),
            base: None,
            ours: None,
            theirs: Some("a".into()),
        });
        assert_eq!(of_divergence(&texts, &sides), moved(true));
        texts.get_mut("Salt Line/project.json").unwrap().theirs = None;
        assert!(of_divergence(&texts, &sides).is_empty());
    }

    #[test]
    fn a_draft_renamed_in_a_v2_manifest_follows_its_identity_unless_edited_here() {
        let texts = BTreeMap::from([salt_line(
            text(manifest_by_id("salt", &[("First.tir", "first")])),
            text(manifest_by_id("salt", &[("Polish.tir", "first")])),
        )]);
        assert_eq!(of_divergence(&texts, &renamed("a", "a", "a")), moved(false));
        assert!(of_divergence(&texts, &renamed("a", "b", "a")).is_empty());
        let another = BTreeMap::from([salt_line(
            text(manifest_by_id("salt", &[("First.tir", "first")])),
            text(manifest_by_id("salt", &[("Polish.tir", "polish")])),
        )]);
        assert!(of_divergence(&another, &renamed("a", "a", "a")).is_empty());
    }
}
