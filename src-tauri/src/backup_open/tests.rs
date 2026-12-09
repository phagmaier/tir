use super::sweep::private_folder;
use super::*;
use crate::test_support::{TempDir, racing};
use std::cell::RefCell;
use std::os::unix::fs::MetadataExt;
use std::rc::Rc;
use std::time::{Duration, SystemTime};

#[test]
fn failed_preparation_keeps_unrecorded_folders() {
    for foreign in [CHECKOUT, RECORD] {
        let temp = TempDir::new();
        let root = temp.0.join("Screenplays");
        fs::create_dir(&root).unwrap();
        let destination = Destination::choose(&root, &temp.0, || panic!("picker"))
            .unwrap()
            .unwrap();

        racing(
            move |path| {
                fs::create_dir(path.join(foreign)).unwrap();
            },
            || assert!(Staged::new(&destination).is_err()),
        );

        let stage = temp
            .names()
            .into_iter()
            .find(|name| name.starts_with(".tir-open-backup-"));
        let stage = temp.0.join(stage.unwrap());
        assert!(stage.join(foreign).is_dir());
        assert!(stage.join(CHECKOUT).is_dir());
    }
}

#[test]
fn refuses_to_install_or_remove_a_replacement_checkout() {
    let temp = TempDir::new();
    let root = temp.0.join("Screenplays");
    fs::create_dir(&root).unwrap();
    let destination = Destination::choose(&root, &temp.0, || panic!("picker"))
        .unwrap()
        .unwrap();
    let stage = Staged::new(&destination).unwrap();
    let checkout = stage.library().unwrap();
    fs::rename(&checkout, checkout.with_file_name("moved")).unwrap();
    fs::create_dir(&checkout).unwrap();
    fs::write(checkout.join("keep.txt"), "keep this").unwrap();
    assert!(stage.install(&destination, &temp.0).is_err());
    assert_eq!(
        fs::read_to_string(checkout.join("keep.txt")).unwrap(),
        "keep this"
    );
    assert_eq!(fs::read_dir(root).unwrap().count(), 0);
}

#[test]
fn the_next_open_keeps_a_checkout_or_stage_replaced_after_verification() {
    for replace_checkout in [false, true] {
        let temp = TempDir::new();
        let root = temp.0.join("Screenplays");
        fs::create_dir(&root).unwrap();
        let destination = Destination::choose(&root, &temp.0, || panic!("picker"))
            .unwrap()
            .unwrap();
        let stage = left_when_tir_exited(&destination);
        let replaced = if replace_checkout {
            stage.join("library")
        } else {
            stage.clone()
        };
        let moved = temp.0.join("moved");
        racing(
            {
                let (stage, replaced, moved) = (stage.clone(), replaced.clone(), moved.clone());
                move |path| {
                    if path == stage {
                        fs::rename(&replaced, &moved).unwrap();
                        let checkout = if replace_checkout {
                            replaced.clone()
                        } else {
                            replaced.join("library")
                        };
                        fs::create_dir_all(&checkout).unwrap();
                        fs::write(checkout.join("notes.txt"), "keep replacement").unwrap();
                    }
                }
            },
            || drop(Staged::new(&destination).unwrap()),
        );
        assert!(moved.is_dir());
        assert_eq!(
            fs::read_to_string(stage.join("library/notes.txt")).unwrap(),
            "keep replacement"
        );
    }
}

#[test]
fn the_next_open_keeps_a_copied_or_edited_checkpoint() {
    for copy_before_sweep in [false, true] {
        let temp = TempDir::new();
        let root = temp.0.join("Screenplays");
        fs::create_dir(&root).unwrap();
        let destination = Destination::choose(&root, &temp.0, || panic!("picker"))
            .unwrap()
            .unwrap();
        let stage = left_when_tir_exited(&destination);
        let record = stage.join(RECORD);
        let expected = if copy_before_sweep {
            let moved = temp.0.join("original");
            fs::rename(&record, &moved).unwrap();
            fs::copy(&moved, &record).unwrap();
            drop(Staged::new(&destination).unwrap());
            fs::read(moved).unwrap()
        } else {
            racing(
                move |path| {
                    if path == stage {
                        fs::write(path.join(RECORD), "keep the edit").unwrap();
                    }
                },
                || drop(Staged::new(&destination).unwrap()),
            );
            b"keep the edit".to_vec()
        };
        assert_eq!(fs::read(&record).unwrap(), expected);
        assert!(record.with_file_name(CHECKOUT).is_dir());
    }
}

#[test]
fn the_next_open_keeps_a_checkout_with_an_edited_file() {
    for edit in [false, true] {
        let temp = TempDir::new();
        let root = temp.0.join("Screenplays");
        fs::create_dir(&root).unwrap();
        let destination = Destination::choose(&root, &temp.0, || panic!("picker"))
            .unwrap()
            .unwrap();
        let mut staged = Staged::new(&destination).unwrap();
        let draft = staged.library().unwrap().join("First Draft.tir");
        fs::write(&draft, "draft").unwrap();
        staged.checkpoint(Phase::CheckedOut {
            branch: "main",
            tracked: b"First Draft.tir\0",
        });
        let stage = as_tir_exited(staged);
        if edit {
            fs::write(&draft, "edits").unwrap();
            File::options()
                .write(true)
                .open(&draft)
                .unwrap()
                .set_modified(SystemTime::now() + Duration::from_secs(60))
                .unwrap();
        }

        drop(Staged::new(&destination).unwrap());

        assert_eq!(stage.exists(), edit);
        if edit {
            assert_eq!(fs::read_to_string(draft).unwrap(), "edits");
        }
    }
}

#[test]
fn the_next_open_keeps_what_tir_did_not_make_or_still_uses() {
    let temp = TempDir::new();
    let root = temp.0.join("Screenplays");
    fs::create_dir(&root).unwrap();
    let destination = Destination::choose(&root, &temp.0, || panic!("picker"))
        .unwrap()
        .unwrap();
    let kept = left_when_tir_exited(&destination).join("library");
    fs::rename(&kept, temp.0.join("installed")).unwrap();
    fs::create_dir(&kept).unwrap();
    let shared = left_when_tir_exited(&destination);
    fs::write(shared.join("notes.txt"), "keep this").unwrap();
    let running = Staged::new(&destination).unwrap();
    let unrecorded = temp.0.join(".tir-open-backup-1-1/library");
    fs::create_dir_all(&unrecorded).unwrap();
    fs::write(unrecorded.join("notes.txt"), "keep this").unwrap();
    let unrelated = temp.0.join(".tir-open-backup-notes");
    fs::create_dir(&unrelated).unwrap();

    drop(Staged::new(&destination).unwrap());
    assert!(kept.is_dir());
    assert!(!shared.join("library").exists());
    assert_eq!(
        fs::read_to_string(shared.join("notes.txt")).unwrap(),
        "keep this"
    );
    assert!(running.library().is_ok());
    assert!(unrecorded.join("notes.txt").is_file());
    assert!(unrelated.is_dir());
}

#[test]
fn the_next_open_keeps_lookalikes_without_a_matching_regular_record() {
    let temp = TempDir::new();
    let root = temp.0.join("Screenplays");
    fs::create_dir(&root).unwrap();
    let destination = Destination::choose(&root, &temp.0, || panic!("picker"))
        .unwrap()
        .unwrap();

    let empty_checkout = temp.0.join(".tir-open-backup-1-1/library");
    fs::create_dir_all(&empty_checkout).unwrap();
    let (missing_checkout, _) = private_folder(&root, STAGING).unwrap();
    fs::write(missing_checkout.join(RECORD), "incomplete").unwrap();
    let (legacy, _) = private_folder(&root, STAGING).unwrap();
    let checkout = legacy.join(CHECKOUT);
    fs::create_dir(&checkout).unwrap();
    fs::write(checkout.join("notes.txt"), "keep this").unwrap();
    let inode = fs::metadata(&checkout).unwrap().ino().to_string();
    fs::write(legacy.join("library.inode"), inode).unwrap();
    let linked_stage = left_when_tir_exited(&destination);
    let linked_record = linked_stage.join(RECORD);
    let original = temp.0.join("original-checkpoint");
    fs::rename(&linked_record, &original).unwrap();
    std::os::unix::fs::symlink(&original, &linked_record).unwrap();

    drop(Staged::new(&destination).unwrap());

    assert!(empty_checkout.is_dir());
    assert_eq!(
        fs::read_to_string(missing_checkout.join(RECORD)).unwrap(),
        "incomplete"
    );
    assert_eq!(
        fs::read_to_string(checkout.join("notes.txt")).unwrap(),
        "keep this"
    );
    assert!(linked_stage.join(CHECKOUT).is_dir());
    assert!(linked_record.is_symlink());
}

#[test]
fn an_open_elsewhere_removes_a_download_left_beside_the_library() {
    let temp = TempDir::new();
    let root = temp.0.join("Screenplays");
    fs::create_dir(&root).unwrap();
    let beside = Destination::choose(&root, &temp.0, || panic!("picker"))
        .unwrap()
        .unwrap();
    let left = left_when_tir_exited(&beside);
    drop(beside);
    fs::write(root.join("notes.txt"), "written since").unwrap();
    let elsewhere = temp.0.join("Elsewhere/From GitHub");
    fs::create_dir_all(&elsewhere).unwrap();
    let destination = Destination::choose(&root, &temp.0, || Ok(Some(elsewhere.clone())))
        .unwrap()
        .unwrap();
    drop(Staged::new(&destination).unwrap());
    assert!(!left.exists());
}

#[test]
fn the_next_open_removes_only_downloads_named_as_tir_names_them() {
    let temp = TempDir::new();
    let root = temp.0.join("Screenplays");
    fs::create_dir(&root).unwrap();
    let destination = Destination::choose(&root, &temp.0, || panic!("picker"))
        .unwrap()
        .unwrap();
    let names = [
        ".tir-open-backup-4321-0",
        ".tir-open-backup-7-12",
        ".tir-open-backup-4321",
        ".tir-open-backup-4321-",
        ".tir-open-backup--0",
        ".tir-open-backup-x-0",
        ".tir-open-backup-+4321-0",
        ".tir-open-backup-4321-0-1",
        ".tir-open-backup-4321-0.tmp",
        ".tir-cleanup-backup-4321-0",
        "tir-open-backup-4321-0",
    ];
    let waiting: Vec<_> = (0..names.len())
        .map(|n| {
            let left = left_when_tir_exited(&destination);
            assert_eq!(entries(&left), ["checkout.v1", "library"]);
            let waiting = temp.0.join(format!("waiting-{n}"));
            fs::rename(left, &waiting).unwrap();
            waiting
        })
        .collect();
    for (waiting, name) in waiting.iter().zip(names) {
        fs::rename(waiting, temp.0.join(name)).unwrap();
    }

    drop(Staged::new(&destination).unwrap());

    let (recognised, lookalikes) = names.split_at(2);
    for name in recognised {
        assert!(!temp.0.join(name).exists(), "{name} was kept");
    }
    for name in lookalikes {
        assert_eq!(
            entries(&temp.0.join(name)),
            ["checkout.v1", "library"],
            "{name} was swept"
        );
    }
}

#[test]
fn a_download_put_back_after_a_failed_install_is_removed() {
    let temp = TempDir::new();
    let root = temp.0.join("Screenplays");
    fs::create_dir(&root).unwrap();
    fs::write(root.join("notes.txt"), "in use").unwrap();
    let chosen = temp.0.join("From GitHub");
    fs::create_dir(&chosen).unwrap();
    fs::create_dir(temp.0.join("settings.json")).unwrap();
    let destination = Destination::choose(&root, &temp.0, || Ok(Some(chosen.clone())))
        .unwrap()
        .unwrap();
    let mut staged = Staged::new(&destination).unwrap();
    let draft = staged.library().unwrap().join("First Draft.tir");
    fs::write(draft, "draft").unwrap();
    staged.checkpoint(Phase::CheckedOut {
        branch: "main",
        tracked: b"First Draft.tir\0",
    });

    let Err(error) = staged.install(&destination, &temp.0) else {
        panic!("installed despite a settings folder in the way");
    };

    assert!(error.contains("could not save the new library setting"));
    assert_eq!(fs::read_dir(&chosen).unwrap().count(), 0);
    assert_eq!(
        temp.names(),
        ["From GitHub", "Screenplays", "settings.json"]
    );
}

#[test]
fn a_checkout_record_keeps_the_v1_format_the_next_open_reads() {
    let temp = TempDir::new();
    let root = temp.0.join("Screenplays");
    fs::create_dir(&root).unwrap();
    let destination = Destination::choose(&root, &temp.0, || panic!("picker"))
        .unwrap()
        .unwrap();
    let mut staged = Staged::new(&destination).unwrap();
    let checkout = staged.library().unwrap();
    let draft = checkout.join("First Draft.tir");
    fs::write(&draft, "draft").unwrap();
    staged.checkpoint(Phase::CheckedOut {
        branch: "main",
        tracked: b"First Draft.tir\0",
    });
    let stage = as_tir_exited(staged);
    let record = stage.join("checkout.v1");

    let stamp = |path: &Path, changed: bool| {
        let metadata = fs::symlink_metadata(path).unwrap();
        let changed = if changed {
            format!("[{},{}]", metadata.ctime(), metadata.ctime_nsec())
        } else {
            "null".into()
        };
        format!(
            "{{\"identity\":[{},{}],\"mode\":{},\"len\":{},\"modified\":[{},{}],\"changed\":{changed}}}",
            metadata.dev(),
            metadata.ino(),
            metadata.mode(),
            metadata.len(),
            metadata.mtime(),
            metadata.mtime_nsec(),
        )
    };
    let name: Vec<_> = "First Draft.tir"
        .bytes()
        .map(|byte| byte.to_string())
        .collect();
    let tree = format!(
        "{{\"stamp\":{},\"children\":[[{{\"Unix\":[{}]}},{{\"stamp\":{},\"children\":[]}}]]}}",
        stamp(&checkout, false),
        name.join(","),
        stamp(&draft, true),
    );
    let (folder, file) = (
        fs::metadata(&stage).unwrap(),
        fs::metadata(&record).unwrap(),
    );
    let v1 = format!(
        "[{},{},{},{},{tree}]",
        folder.dev(),
        folder.ino(),
        file.dev(),
        file.ino()
    );
    assert_eq!(fs::read_to_string(&record).unwrap(), v1);

    drop(Staged::new(&destination).unwrap());

    assert!(!stage.exists());
}

#[test]
fn a_sweep_removes_a_download_through_private_storage_beside_it() {
    let temp = TempDir::new();
    let root = temp.0.join("Screenplays");
    fs::create_dir(&root).unwrap();
    let destination = Destination::choose(&root, &temp.0, || panic!("picker"))
        .unwrap()
        .unwrap();
    let exited = left_when_tir_exited(&destination);
    let left = exited.with_file_name(".tir-open-backup-1-0");
    fs::rename(exited, &left).unwrap();
    let storage = Rc::new(RefCell::new(Vec::new()));

    racing(
        {
            let (left, storage) = (left.clone(), storage.clone());
            move |path| {
                if path == left {
                    storage
                        .borrow_mut()
                        .extend(removal_storage(left.parent().unwrap()));
                }
            }
        },
        || drop(Staged::new(&destination).unwrap()),
    );

    assert_eq!(*storage.borrow(), [true]);
    assert!(!left.exists());
    assert!(removal_storage(&temp.0).is_empty());
}

fn removal_storage(folder: &Path) -> Vec<bool> {
    fs::read_dir(folder)
        .unwrap()
        .map(|entry| entry.unwrap())
        .filter(|entry| {
            entry
                .file_name()
                .as_encoded_bytes()
                .starts_with(b".tir-cleanup-backup-")
        })
        .map(|entry| {
            let metadata = fs::symlink_metadata(entry.path()).unwrap();
            metadata.is_dir() && metadata.mode() & 0o077 == 0
        })
        .collect()
}

fn entries(folder: &Path) -> Vec<String> {
    let mut names: Vec<_> = fs::read_dir(folder)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().into_string().unwrap())
        .collect();
    names.sort();
    names
}

fn left_when_tir_exited(destination: &Destination) -> PathBuf {
    as_tir_exited(Staged::new(destination).unwrap())
}

fn as_tir_exited(mut staged: Staged) -> PathBuf {
    staged.download = None;
    staged.stage.path.clone()
}
