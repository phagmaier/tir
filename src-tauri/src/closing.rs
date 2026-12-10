use crate::error::Error;
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};
use tauri::{Emitter, Runtime, State, WebviewWindow, Window};

const PATIENCE: Duration = Duration::from_secs(5);

#[derive(Default)]
pub struct Closing(Mutex<Held>);

#[derive(Default, Debug, PartialEq)]
struct Held {
    page_closes: bool,
    first_held: Option<Instant>,
}

impl Held {
    fn taken_over_by_page() -> Self {
        Held {
            page_closes: true,
            first_held: None,
        }
    }

    fn hold(&mut self, now: Instant) -> bool {
        if !self.page_closes {
            return false;
        }
        let first_held = *self.first_held.get_or_insert(now);
        now.duration_since(first_held) < PATIENCE
    }
}

impl Closing {
    fn held(&self) -> MutexGuard<'_, Held> {
        self.0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub fn hold<R: Runtime>(&self, window: &Window<R>) -> bool {
        let hold = self.held().hold(Instant::now());
        if hold {
            let _ = window.emit("tir://close", ());
        }
        hold
    }
}

#[tauri::command]
pub(crate) fn hold_close(closing: State<'_, Closing>) {
    *closing.held() = Held::taken_over_by_page();
}

#[tauri::command]
pub(crate) fn close_window(window: WebviewWindow) -> Result<(), Error> {
    window
        .destroy()
        .map_err(|error| Error::Other(error.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn before_the_page_takes_closing_over_the_window_closes_at_once() {
        let mut held = Held::default();
        assert!(!held.hold(Instant::now()));
        assert_eq!(held, Held::default());
    }

    #[test]
    fn holds_a_request_for_the_page_until_it_has_waited_long_enough() {
        let start = Instant::now();
        let mut held = Held::taken_over_by_page();
        assert!(held.hold(start));
        assert!(held.hold(start + Duration::from_millis(4_900)));
        assert!(!held.hold(start + PATIENCE));
    }

    #[test]
    fn a_page_that_takes_closing_over_again_is_waited_for_afresh() {
        let start = Instant::now();
        let mut held = Held::taken_over_by_page();
        assert!(held.hold(start));
        assert!(!held.hold(start + PATIENCE));
        let later = start + Duration::from_secs(60);
        held = Held::taken_over_by_page();
        assert!(held.hold(later));
        assert!(held.hold(later + Duration::from_secs(1)));
    }
}
