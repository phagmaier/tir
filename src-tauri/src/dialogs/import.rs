use super::{FDX, FOUNTAIN, has_extension};
use crate::error::Error;
use crate::files;
use serde::Serialize;
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use tauri::{State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

const MAX_SCRIPT_BYTES: u64 = 8 * 1024 * 1024;

#[derive(Default)]
pub struct ImportFolder(Mutex<Option<PathBuf>>);

impl ImportFolder {
    fn last(&self) -> MutexGuard<'_, Option<PathBuf>> {
        self.0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

#[derive(Serialize)]
pub struct Opened {
    name: String,
    text: String,
}

#[tauri::command(async)]
pub(crate) fn open_script(
    window: WebviewWindow,
    import_folder: State<'_, ImportFolder>,
) -> Result<Option<Opened>, Error> {
    let mut dialog = window
        .dialog()
        .file()
        .set_parent(&window)
        .add_filter("Fountain or Final Draft", &[FOUNTAIN, FDX]);
    let last = import_folder.last().clone();
    if let Some(folder) = last {
        dialog = dialog.set_directory(folder);
    }
    let Some(picked) = dialog.blocking_pick_file() else {
        return Ok(None);
    };
    let path = picked
        .into_path()
        .map_err(|error| Error::Other(error.to_string()))?;
    if let Some(folder) = path.parent() {
        *import_folder.last() = Some(folder.to_path_buf());
    }
    read_script(&path).map(Some).map_err(Error::Other)
}

fn read_script(path: &Path) -> Result<Opened, String> {
    let name = files::shown_name(path);
    let fdx = has_extension(path, FDX);
    if !fdx && !has_extension(path, FOUNTAIN) {
        return Err(format!("“{name}” is not a .fountain or .fdx file."));
    }
    let mut bytes = Vec::new();
    File::open(path)
        .and_then(|file| file.take(MAX_SCRIPT_BYTES + 1).read_to_end(&mut bytes))
        .map_err(|error| format!("“{name}” could not be read ({error})."))?;
    if bytes.len() as u64 > MAX_SCRIPT_BYTES {
        return Err(format!("“{name}” is too large to import (limit: 8 MiB)."));
    }
    let text = if fdx {
        decode_fdx(bytes, &name)?
    } else {
        String::from_utf8(bytes).map_err(|_| {
            format!("“{name}” is not UTF-8 text. Save it as UTF-8, then import it again.")
        })?
    };
    Ok(Opened { name, text })
}

fn decode_fdx(bytes: Vec<u8>, name: &str) -> Result<String, String> {
    let invalid_encoding = || format!("“{name}” is not valid UTF-8 or UTF-16 text.");
    let (payload, decode) = match bytes.as_slice() {
        [0xff, 0xfe, payload @ ..] => (payload, u16::from_le_bytes as fn([u8; 2]) -> u16),
        [0xfe, 0xff, payload @ ..] => (payload, u16::from_be_bytes as fn([u8; 2]) -> u16),
        _ => return String::from_utf8(bytes).map_err(|_| invalid_encoding()),
    };
    let (words, remainder) = payload.as_chunks::<2>();
    if !remainder.is_empty() {
        return Err(invalid_encoding());
    }
    char::decode_utf16(words.iter().copied().map(decode))
        .collect::<Result<String, _>>()
        .map_err(|_| invalid_encoding())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::TempDir;
    use std::fs::{self, File, FileTimes};
    use std::time::{Duration, UNIX_EPOCH};

    #[test]
    fn reads_the_import_source_read_only_without_changing_its_bytes_or_modification_time() {
        let dir = TempDir::new();
        let source = dir.0.join("Harbour.FOUNTAIN");
        let text = "\u{feff}Title: Harbour\r\n\r\nTomás waits.\r\n";
        fs::write(&source, text).unwrap();
        File::open(&source)
            .unwrap()
            .set_times(
                FileTimes::new().set_modified(UNIX_EPOCH + Duration::from_secs(1_700_000_000)),
            )
            .unwrap();
        let mut permissions = fs::metadata(&source).unwrap().permissions();
        permissions.set_readonly(true);
        fs::set_permissions(&source, permissions).unwrap();
        let before = fs::metadata(&source).unwrap().modified().unwrap();
        let imported = read_script(&source).unwrap();
        assert_eq!(imported.text, text);
        assert_eq!(fs::read(&source).unwrap(), text.as_bytes());
        assert_eq!(fs::metadata(&source).unwrap().modified().unwrap(), before);
    }

    #[test]
    fn fountain_import_requires_utf8_and_rejects_files_over_eight_mib() {
        let dir = TempDir::new();
        let source = dir.0.join("Harbour.fountain");
        fs::write(&source, b"INT. HARBOUR - NIGHT\n\nTom\xe1s waits.\n").unwrap();
        assert!(
            read_script(&source)
                .err()
                .unwrap()
                .contains("not UTF-8 text")
        );

        let limit = 8 * 1024 * 1024;
        let file = File::create(&source).unwrap();
        file.set_len(limit).unwrap();
        assert_eq!(read_script(&source).unwrap().text.len() as u64, limit);
        file.set_len(limit + 1).unwrap();
        assert!(read_script(&source).err().unwrap().contains("too large"));
    }

    #[test]
    fn reads_utf16_fdx_and_refuses_an_oversized_fdx_before_decoding_it() {
        let dir = TempDir::new();
        let source = dir.0.join("Pump House.FDX");
        let text = "<?xml version=\"1.0\" encoding=\"UTF-16\"?><FinalDraft><Content>Renée 🐟</Content></FinalDraft>";
        let bytes: Vec<_> = [0xff, 0xfe]
            .into_iter()
            .chain(text.encode_utf16().flat_map(u16::to_le_bytes))
            .collect();
        fs::write(&source, &bytes).unwrap();
        assert_eq!(read_script(&source).unwrap().text, text);
        assert_eq!(fs::read(&source).unwrap(), bytes);

        let oversized = dir.0.join("Oversized.fdx");
        File::create(&oversized)
            .unwrap()
            .set_len(8 * 1024 * 1024 + 1)
            .unwrap();
        assert!(read_script(&oversized).err().unwrap().contains("too large"));
    }

    #[test]
    fn refuses_fdx_that_is_not_valid_utf16_rather_than_replacing_characters() {
        let dir = TempDir::new();
        let unpaired_surrogate = dir.0.join("Unpaired.fdx");
        fs::write(&unpaired_surrogate, [0xff, 0xfe, 0x00, 0xd8, b'a', 0x00]).unwrap();
        let odd_length = dir.0.join("Odd.fdx");
        fs::write(&odd_length, [0xfe, 0xff, 0x00, b'a', 0x00]).unwrap();
        for source in [unpaired_surrogate, odd_length] {
            assert!(
                read_script(&source)
                    .err()
                    .unwrap()
                    .contains("is not valid UTF-8 or UTF-16 text"),
                "{}",
                source.display()
            );
        }
    }
}
