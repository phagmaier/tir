use crate::library::{self, names};
use serde_json::{Map, Value};
use std::collections::{BTreeMap, BTreeSet};

pub(crate) const DRAFT_VERSION: u64 = 2;
const DRAFT_WITH_ANNOTATIONS: u64 = 2;
pub(crate) const PROJECT_VERSION: u64 = 3;
const PROJECT_WITH_IDS: u64 = 2;
const PROJECT_WITH_COVER: u64 = 3;

pub(crate) const NEWER: &str = "Your other computer saved this library with a newer Tir. Update Tir on \
     this computer to keep syncing.";

pub(crate) enum Unreadable {
    Damaged,
    Newer,
}

impl Unreadable {
    pub(super) fn reason(self, damaged: impl FnOnce() -> String) -> String {
        match self {
            Self::Damaged => damaged(),
            Self::Newer => NEWER.into(),
        }
    }
}

struct Format {
    name: &'static str,
    newest: u64,
}

const DRAFT_FORMAT: Format = Format {
    name: "tir-draft",
    newest: DRAFT_VERSION,
};

const PROJECT_FORMAT: Format = Format {
    name: library::PROJECT_FORMAT_NAME,
    newest: PROJECT_VERSION,
};

impl Format {
    fn version(&self, data: &Map<String, Value>) -> Result<u64, Unreadable> {
        let Some(version) = data.get("version").and_then(Value::as_f64) else {
            return Err(Unreadable::Damaged);
        };
        if data.get("format").and_then(Value::as_str) != Some(self.name)
            || version < 1.0
            || version.fract() != 0.0
        {
            return Err(Unreadable::Damaged);
        }
        if version > self.newest as f64 {
            return Err(Unreadable::Newer);
        }
        Ok(version as u64)
    }
}

pub(crate) fn object(bytes: &[u8]) -> Result<Map<String, Value>, Unreadable> {
    match serde_json::from_slice(bytes) {
        Ok(Value::Object(data)) => Ok(data),
        _ => Err(Unreadable::Damaged),
    }
}

pub(super) fn check_draft(data: &Map<String, Value>) -> Result<(), Unreadable> {
    let version = DRAFT_FORMAT.version(data)?;
    if valid_draft(data, version) {
        Ok(())
    } else {
        Err(Unreadable::Damaged)
    }
}

pub(crate) const LEGACY: &str = "legacy:";

#[derive(Clone, Copy)]
pub(crate) enum Identity<'a> {
    Path,
    Id(&'a str),
}

impl Identity<'_> {
    pub(crate) fn anchored(self, path: &str) -> String {
        match self {
            Self::Path => format!("{LEGACY}{path}"),
            Self::Id(id) => id.to_owned(),
        }
    }
}

pub(crate) struct Manifest<'a> {
    pub(crate) project: Identity<'a>,
    pub(crate) drafts: BTreeMap<&'a str, Identity<'a>>,
}

#[derive(Clone, Copy)]
enum Identities {
    ByPath,
    ById,
}

impl Identities {
    fn held_in(version: u64) -> Self {
        if version < PROJECT_WITH_IDS {
            Self::ByPath
        } else {
            Self::ById
        }
    }

    fn draft_keys(self) -> &'static [&'static str] {
        match self {
            Self::ByPath => &["name", "file"],
            Self::ById => &["name", "file", "id"],
        }
    }

    fn of(self, data: &Map<String, Value>) -> Option<Identity<'_>> {
        match self {
            Self::ByPath => Some(Identity::Path),
            Self::ById => data
                .get("id")?
                .as_str()
                .filter(|id| !id.is_empty())
                .map(Identity::Id),
        }
    }
}

impl<'a> Manifest<'a> {
    pub(crate) fn read(data: &'a Map<String, Value>) -> Result<Self, Unreadable> {
        let version = PROJECT_FORMAT.version(data)?;
        Self::shaped(data, version).ok_or(Unreadable::Damaged)
    }

    fn shaped(data: &'a Map<String, Value>, version: u64) -> Option<Self> {
        let identities = Identities::held_in(version);
        if !keys(data, project_keys(version)) || !valid_cover(data.get("cover")) {
            return None;
        }
        let project = identities.of(data)?;
        data.get("name")?.as_str()?;
        let mut drafts = BTreeMap::new();
        let mut ids = BTreeSet::new();
        for draft in data.get("drafts")?.as_array()? {
            let draft = draft.as_object()?;
            if !keys(draft, identities.draft_keys()) {
                return None;
            }
            draft.get("name")?.as_str()?;
            let file = draft.get("file")?.as_str()?;
            let identity = identities.of(draft)?;
            if !names::is_draft_file(file) || drafts.insert(file, identity).is_some() {
                return None;
            }
            if let Identity::Id(id) = identity
                && !ids.insert(id)
            {
                return None;
            }
        }
        drafts
            .contains_key(data.get("activeDraft")?.as_str()?)
            .then_some(Self { project, drafts })
    }

    pub(super) fn files(&self) -> impl Iterator<Item = &'a str> + '_ {
        self.drafts.keys().copied()
    }

    pub(crate) fn explicit(&self) -> bool {
        matches!(self.project, Identity::Id(_))
    }

    pub(crate) fn holds(&self, folder: &str, project: &str) -> bool {
        self.project.anchored(folder) == project
    }

    pub(crate) fn file_of(&self, folder: &str, draft: &str) -> Option<&'a str> {
        self.drafts
            .iter()
            .find(|(file, identity)| identity.anchored(&names::draft_path(folder, file)) == draft)
            .map(|(file, _)| *file)
    }
}

fn project_keys(version: u64) -> &'static [&'static str] {
    match version {
        ..PROJECT_WITH_IDS => &["format", "version", "name", "activeDraft", "drafts"],
        PROJECT_WITH_IDS..PROJECT_WITH_COVER => {
            &["format", "version", "name", "activeDraft", "drafts", "id"]
        }
        PROJECT_WITH_COVER.. => &[
            "format",
            "version",
            "name",
            "activeDraft",
            "drafts",
            "id",
            "cover",
        ],
    }
}

fn valid_cover(value: Option<&Value>) -> bool {
    value.is_none_or(|cover| cover.as_str().is_some_and(|cover| !cover.is_empty()))
}

fn keys(data: &Map<String, Value>, allowed: &[&str]) -> bool {
    data.keys().all(|key| allowed.contains(&key.as_str()))
}

fn valid_draft(data: &Map<String, Value>, version: u64) -> bool {
    const TITLE_TEXT: &[&str] = &[
        "title",
        "credit",
        "authors",
        "source",
        "contact",
        "draftDate",
    ];
    let allowed: &[&str] = if version >= DRAFT_WITH_ANNOTATIONS {
        &["format", "version", "titlePage", "elements", "annotations"]
    } else {
        &["format", "version", "titlePage", "elements"]
    };
    let mut anchored = BTreeSet::new();
    keys(data, allowed)
        && data
            .get("titlePage")
            .and_then(Value::as_object)
            .is_some_and(|page| {
                page.len() == TITLE_TEXT.len() + 1
                    && TITLE_TEXT
                        .iter()
                        .all(|key| page.get(*key).is_some_and(Value::is_string))
                    && page.get("showDraftDate").is_some_and(Value::is_boolean)
            })
        && data
            .get("elements")
            .and_then(Value::as_array)
            .is_some_and(|elements| {
                elements
                    .iter()
                    .all(|element| valid_element(element, version, &mut anchored))
            })
        && valid_annotations(data.get("annotations"), &anchored)
}

fn valid_annotations(value: Option<&Value>, anchored: &BTreeSet<&str>) -> bool {
    let Some(value) = value else {
        return anchored.is_empty();
    };
    let Some(annotations) = value.as_array() else {
        return false;
    };
    let mut ids = BTreeSet::new();
    annotations.iter().all(|annotation| {
        let Some(annotation) = annotation.as_object() else {
            return false;
        };
        let Some(id) = annotation.get("id").and_then(Value::as_str) else {
            return false;
        };
        let text = annotation.get("text");
        let detached = annotation.get("detached");
        keys(annotation, &["id", "kind", "text", "detached"])
            && !id.is_empty()
            && ids.insert(id)
            && match annotation.get("kind").and_then(Value::as_str) {
                Some("note") => text.is_some_and(Value::is_string),
                Some("bookmark") => text.is_none(),
                _ => false,
            }
            && match detached {
                Some(detached) => detached.is_string() && !anchored.contains(id),
                None => anchored.contains(id),
            }
    }) && anchored.iter().all(|id| ids.contains(id))
}

fn valid_element<'a>(value: &'a Value, version: u64, anchored: &mut BTreeSet<&'a str>) -> bool {
    let Some(element) = value.as_object() else {
        return false;
    };
    let (Some(kind), Some(text)) = (
        element.get("type").and_then(Value::as_str),
        element.get("text").and_then(Value::as_str),
    ) else {
        return false;
    };
    if !matches!(
        kind,
        "sceneHeading"
            | "action"
            | "character"
            | "parenthetical"
            | "dialogue"
            | "transition"
            | "shot"
            | "general"
    ) {
        return false;
    }
    let mut length = None;
    element.iter().all(|(key, value)| match key.as_str() {
        "type" | "text" => true,
        "centred" | "pageBreakBefore" => value.as_bool() == Some(true),
        "dual" => kind == "character" && value.as_bool() == Some(true),
        "bold" | "italic" | "underline" => {
            let length = *length.get_or_insert_with(|| text.encode_utf16().count() as f64);
            value.as_array().is_some_and(|spans| {
                spans.iter().all(|span| {
                    let Some([start, end]) = span.as_array().map(Vec::as_slice) else {
                        return false;
                    };
                    let (Some(start), Some(end)) = (start.as_f64(), end.as_f64()) else {
                        return false;
                    };
                    start.fract() == 0.0
                        && end.fract() == 0.0
                        && start >= 0.0
                        && start < end
                        && end <= length
                })
            })
        }
        "anchors" if version >= DRAFT_WITH_ANNOTATIONS => {
            let length = *length.get_or_insert_with(|| text.encode_utf16().count() as f64);
            value.as_array().is_some_and(|anchors| {
                anchors.iter().all(|anchor| {
                    let Some([start, end, id]) = anchor.as_array().map(Vec::as_slice) else {
                        return false;
                    };
                    let (Some(start), Some(end), Some(id)) =
                        (start.as_f64(), end.as_f64(), id.as_str())
                    else {
                        return false;
                    };
                    anchored.insert(id);
                    start.fract() == 0.0
                        && end.fract() == 0.0
                        && start >= 0.0
                        && start < end
                        && end <= length
                        && !id.is_empty()
                })
            })
        }
        _ => false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_exactly_the_shared_annotated_drafts() {
        let cases: Vec<Value> = serde_json::from_str(include_str!(
            "../../../src/core/fixtures/annotated-drafts.json"
        ))
        .unwrap();
        for case in cases {
            let name = case["case"].as_str().unwrap();
            let draft = case["draft"].as_object().unwrap();
            match (case["accepted"].as_bool().unwrap(), check_draft(draft)) {
                (true, Ok(())) | (false, Err(Unreadable::Damaged)) => {}
                (true, _) => panic!("{name}: refused"),
                (false, Ok(())) => panic!("{name}: accepted"),
                (false, Err(Unreadable::Newer)) => panic!("{name}: newer"),
            }
        }
    }

    #[test]
    fn reads_the_shared_covered_projects_as_the_page_does() {
        let cases: Vec<Value> = serde_json::from_str(include_str!(
            "../../../src/core/fixtures/covered-projects.json"
        ))
        .unwrap();
        for case in cases {
            let read = match Manifest::read(case["project"].as_object().unwrap()) {
                Ok(_) => "accepted",
                Err(Unreadable::Damaged) => "damaged",
                Err(Unreadable::Newer) => "newer",
            };
            assert_eq!(case["read"], read, "{}", case["case"]);
        }
    }

    #[test]
    fn a_version_3_draft_is_newer() {
        let draft = serde_json::json!({"format": "tir-draft", "version": 3})
            .as_object()
            .unwrap()
            .clone();
        assert!(matches!(check_draft(&draft), Err(Unreadable::Newer)));
    }
}
