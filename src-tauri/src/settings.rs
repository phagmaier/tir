use crate::error::Error;
use crate::files;
use serde_json::{Value, json};
use std::fs;
use std::io;
use std::path::Path;

const FILE: &str = "settings.json";
const FORMAT: &str = "tir-settings";
const VERSION: u32 = 1;

pub(crate) fn read(dir: &Path) -> io::Result<Option<String>> {
    match fs::read(dir.join(FILE)) {
        Ok(bytes) => Ok(Some(String::from_utf8_lossy(&bytes).into_owned())),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

pub(crate) fn write(dir: &Path, text: &str) -> io::Result<()> {
    fs::create_dir_all(dir)?;
    files::replace(&dir.join(FILE), text.as_bytes())
}

pub(crate) fn open_library(dir: &Path, path: &str) -> io::Result<()> {
    let mut file = settings_or_fresh(dir)?;
    file["library"] = path.into();
    let fields = file.as_object_mut().expect("Tir settings are an object");
    fields.remove("project");
    fields.remove("places");
    publish(dir, &file)?;
    if let Err(error) = files::sync_dir(dir) {
        eprintln!("Tir could not confirm the new library setting on disk: {error}");
    }
    Ok(())
}

pub(crate) fn move_library(dir: &Path, to: &str) -> io::Result<()> {
    let mut file = settings_or_fresh(dir)?;
    let from = file
        .get("library")
        .and_then(Value::as_str)
        .map(str::to_owned);
    if from.as_deref() != Some(to) {
        file["library"] = to.into();
        if let Some(places) = file.get_mut("places").and_then(Value::as_array_mut) {
            places.retain(|place| kept_for(place) != Some(Some(to)));
            for place in places {
                if kept_for(place) == Some(from.as_deref()) {
                    place["library"] = to.into();
                }
            }
        }
        publish(dir, &file)?;
    }
    files::sync_dir(dir)
}

pub(crate) fn record_library(dir: &Path, path: &str) -> io::Result<()> {
    match read(dir)? {
        Some(text) if tir_settings(&text).is_none() => Ok(()),
        _ => move_library(dir, path),
    }
}

fn kept_for(place: &Value) -> Option<Option<&str>> {
    match place.as_object()?.get("library") {
        None | Some(Value::Null) => Some(None),
        Some(Value::String(library)) => Some(Some(library)),
        Some(_) => None,
    }
}

fn settings_or_fresh(dir: &Path) -> io::Result<Value> {
    Ok(read(dir)?
        .as_deref()
        .and_then(tir_settings)
        .unwrap_or_else(|| json!({"format": FORMAT, "version": VERSION})))
}

fn publish(dir: &Path, file: &Value) -> io::Result<()> {
    let mut text = serde_json::to_vec_pretty(file)?;
    text.push(b'\n');
    files::publish(&dir.join(FILE), &text)
}

fn library(text: &str) -> Option<String> {
    tir_settings(text)?
        .get("library")?
        .as_str()
        .map(str::to_owned)
}

pub(crate) fn keeps_library(text: &str, configured: Option<&str>) -> Result<(), Error> {
    if library(text).as_deref() == configured {
        Ok(())
    } else {
        Err(Error::Refused(
            "The settings may not move the library.".into(),
        ))
    }
}

pub(crate) fn configured_library(dir: &Path) -> Option<String> {
    read(dir).ok().flatten().as_deref().and_then(library)
}

fn tir_settings(text: &str) -> Option<Value> {
    let value: Value = serde_json::from_str(text).ok()?;
    (value.get("format").and_then(Value::as_str) == Some(FORMAT)).then_some(value)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::TempDir;

    const TEXT: &str = "{\n  \"format\": \"tir-settings\",\n  \"zoom\": 1.25\n}\n";
    const NAMED: &str = "{\n  \"format\": \"tir-settings\",\n  \"version\": 1,\n  \"zoom\": 1,\n  \"library\": \"~/Scripts\"\n}\n";

    #[test]
    fn reads_back_what_it_wrote_and_leaves_no_temporary_file() {
        let dir = TempDir::new();
        write(&dir.0, TEXT).unwrap();
        assert_eq!(read(&dir.0).unwrap().as_deref(), Some(TEXT));
        write(&dir.0, "{}\n").unwrap();
        assert_eq!(read(&dir.0).unwrap().as_deref(), Some("{}\n"));
        assert_eq!(dir.names(), ["settings.json"]);
    }

    #[test]
    fn makes_the_directory_it_writes_in() {
        let dir = TempDir::new();
        let config = dir.0.join("config").join("dev.tir.desktop");
        write(&config, TEXT).unwrap();
        assert_eq!(read(&config).unwrap().as_deref(), Some(TEXT));
    }

    #[test]
    fn reads_no_file_as_none() {
        let dir = TempDir::new();
        assert_eq!(read(&dir.0).unwrap(), None);
        assert_eq!(read(&dir.0.join("missing")).unwrap(), None);
    }

    #[test]
    fn reads_a_damaged_file_as_text_and_replaces_it() {
        let dir = TempDir::new();
        fs::write(dir.0.join(FILE), b"{\"zoom\": \xff\xfe").unwrap();
        assert_eq!(
            read(&dir.0).unwrap().as_deref(),
            Some("{\"zoom\": \u{fffd}\u{fffd}")
        );
        write(&dir.0, TEXT).unwrap();
        assert_eq!(read(&dir.0).unwrap().as_deref(), Some(TEXT));
    }

    #[test]
    fn takes_the_library_from_a_settings_file() {
        assert_eq!(library(NAMED).as_deref(), Some("~/Scripts"));
        for text in [
            TEXT,
            "{\"format\": \"tir-settings\", \"library\": 42}",
            "{\"format\": \"tir-draft\", \"library\": \"/srv/scripts\"}",
            "{\"library\": \"/srv/scripts\"}",
            "[\"library\"]",
            "{\"format\": \"tir-settings\", \"library\": \"/srv",
            "",
        ] {
            assert_eq!(library(text), None, "{text}");
        }
    }

    #[test]
    fn settings_from_the_page_may_not_move_the_library() {
        assert!(keeps_library(NAMED, Some("~/Scripts")).is_ok());
        assert!(keeps_library(TEXT, None).is_ok());
        for (text, configured) in [
            (NAMED, None),
            (TEXT, Some("~/Scripts")),
            (NAMED, Some("/srv/scripts")),
        ] {
            let refused = keeps_library(text, configured).unwrap_err();
            assert!(matches!(refused, Error::Refused(_)), "{text}");
            assert_eq!(
                refused.to_string(),
                "The settings may not move the library."
            );
        }
    }

    #[test]
    fn a_settings_file_tir_cannot_read_names_no_library() {
        let dir = TempDir::new();
        write(&dir.0, NAMED).unwrap();
        assert_eq!(configured_library(&dir.0).as_deref(), Some("~/Scripts"));
        let file_for_folder = dir.0.join("blocked");
        fs::write(&file_for_folder, "").unwrap();
        assert_eq!(configured_library(&file_for_folder), None);
        assert_eq!(configured_library(&dir.0.join("missing")), None);
    }

    #[test]
    fn a_new_library_setting_keeps_the_other_settings_but_not_the_last_project_or_places() {
        let dir = TempDir::new();
        let fresh = "{\n  \"format\": \"tir-settings\",\n  \"library\": \"/srv/scripts\",\n  \"version\": 1\n}\n";
        open_library(&dir.0, "/srv/scripts").unwrap();
        assert_eq!(read(&dir.0).unwrap().as_deref(), Some(fresh));

        write(
            &dir.0,
            "{\"zoom\": 1.25, \"project\": \"Salt Line\", \"places\": [{\"element\": 3}], \"format\": \"tir-settings\", \"version\": 1, \"library\": \"~/Old\"}\n",
        )
        .unwrap();
        open_library(&dir.0, "/srv/scripts").unwrap();
        assert_eq!(
            read(&dir.0).unwrap().as_deref(),
            Some(
                "{\n  \"format\": \"tir-settings\",\n  \"library\": \"/srv/scripts\",\n  \"version\": 1,\n  \"zoom\": 1.25\n}\n"
            )
        );

        for foreign in [
            "{\"format\": \"tir-draft\", \"zoom\": 2}\n",
            "{\"format\": \"tir-settings\", \"zoom\": ",
        ] {
            write(&dir.0, foreign).unwrap();
            open_library(&dir.0, "/srv/scripts").unwrap();
            assert_eq!(read(&dir.0).unwrap().as_deref(), Some(fresh), "{foreign}");
        }
        assert_eq!(dir.names(), ["settings.json"]);
    }

    #[test]
    fn a_moved_library_takes_the_places_kept_under_the_old_setting_and_keeps_the_rest() {
        let dir = TempDir::new();
        write(
            &dir.0,
            "{\"format\": \"tir-settings\", \"version\": 1, \"library\": \"~/Screenplays\", \
             \"project\": \"Salt Line\", \"typewriter\": true, \"places\": [\
             {\"library\": \"/srv/Scripts\", \"draft\": \"a\"}, \
             {\"library\": \"~/Screenplays\", \"draft\": \"b\"}, \
             {\"draft\": \"c\"}, \
             {\"library\": null, \"draft\": \"d\"}, \
             {\"library\": 42, \"draft\": \"e\"}, \
             \"f\", \
             {\"library\": \"~/Screenplays\", \"draft\": \"g\"}]}\n",
        )
        .unwrap();
        move_library(&dir.0, "/srv/Scripts").unwrap();
        let moved: Value = serde_json::from_str(&read(&dir.0).unwrap().unwrap()).unwrap();
        assert_eq!(
            moved,
            json!({
                "format": "tir-settings",
                "version": 1,
                "library": "/srv/Scripts",
                "project": "Salt Line",
                "typewriter": true,
                "places": [
                    {"library": "/srv/Scripts", "draft": "b"},
                    {"draft": "c"},
                    {"library": null, "draft": "d"},
                    {"library": 42, "draft": "e"},
                    "f",
                    {"library": "/srv/Scripts", "draft": "g"},
                ],
            })
        );
        let settled = read(&dir.0).unwrap();
        move_library(&dir.0, "/srv/Scripts").unwrap();
        assert_eq!(read(&dir.0).unwrap(), settled);
    }

    #[test]
    fn a_moved_library_replaces_settings_tir_cannot_read() {
        let dir = TempDir::new();
        for unreadable in [None, Some("{\"format\": \"tir-settings\", \"zoom\": ")] {
            if let Some(text) = unreadable {
                write(&dir.0, text).unwrap();
            }
            move_library(&dir.0, "/srv/Scripts").unwrap();
            assert_eq!(
                read(&dir.0).unwrap().as_deref(),
                Some(
                    "{\n  \"format\": \"tir-settings\",\n  \"library\": \"/srv/Scripts\",\n  \"version\": 1\n}\n"
                )
            );
        }
        assert_eq!(dir.names(), ["settings.json"]);
    }

    #[test]
    fn reports_a_directory_it_cannot_write_in() {
        let dir = TempDir::new();
        let file_for_folder = dir.0.join("blocked");
        fs::write(&file_for_folder, "").unwrap();
        assert!(write(&file_for_folder, TEXT).is_err());
        assert!(read(&file_for_folder).is_err());
    }
}
