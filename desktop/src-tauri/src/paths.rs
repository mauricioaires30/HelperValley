//! Where the game keeps its saves on each system, and where the copy goes.
//! `HV_SOURCE_DIRS`, `HV_MIRROR_DIR` and `HV_SETTINGS_FILE` replace them, for tests on fake folders.

use crate::mirror::{apart, lowercase, resolved, MARKER};
use std::path::{Path, PathBuf};

/// The copy folder's name, wherever it is.
pub const MIRROR_NAME: &str = "HelperValley Saves";

/// The game's Saves folders that may exist on this computer (Steam, GOG and Steam Flatpak).
pub fn source_dirs() -> Vec<PathBuf> {
    if let Some(value) = std::env::var_os("HV_SOURCE_DIRS") {
        return std::env::split_paths(&value).filter(|p| !p.as_os_str().is_empty()).collect();
    }
    let mut dirs = Vec::new();
    #[cfg(windows)]
    if let Some(roaming) = dirs::config_dir() {
        dirs.push(roaming.join("StardewValley").join("Saves"));
    }
    #[cfg(not(windows))]
    if let Some(home) = dirs::home_dir() {
        dirs.push(home.join(".config").join("StardewValley").join("Saves"));
        #[cfg(target_os = "linux")]
        dirs.push(home.join(".var/app/com.valvesoftware.Steam/.config/StardewValley/Saves"));
    }
    dirs
}

/// Where the copy goes until the user picks another place: Documents/HelperValley Saves.
pub fn default_mirror_dir() -> PathBuf {
    if let Some(value) = std::env::var_os("HV_MIRROR_DIR") {
        return PathBuf::from(value);
    }
    mirror_in_documents(dirs::document_dir(), dirs::home_dir().unwrap_or_else(std::env::temp_dir))
}

/// The system may not know a Documents folder: Windows gives none when it points to a folder that doesn't
/// exist (OneDrive's, before it syncs), and Linux when it isn't set up. The one in the home folder is used
/// then, never a path relative to the app: browsers can't open the app's own folder.
fn mirror_in_documents(documents: Option<PathBuf>, home: PathBuf) -> PathBuf {
    documents.filter(|d| d.is_absolute()).unwrap_or_else(|| home.join("Documents")).join(MIRROR_NAME)
}

/// The copy folder for a place picked by the user: a "HelperValley Saves" folder inside it, so the copies never
/// mix with other files. Picking a copy folder uses it as it is.
pub fn mirror_for_choice(picked: &Path) -> PathBuf {
    let is_mirror = picked.file_name().is_some_and(|n| n.to_string_lossy().eq_ignore_ascii_case(MIRROR_NAME));
    if is_mirror || picked.join(MARKER).is_file() {
        picked.to_path_buf()
    } else {
        picked.join(MIRROR_NAME)
    }
}

/// Why a place can't hold the copy; the window shows a text for each.
#[derive(Debug, PartialEq, Eq)]
pub enum BadPlace {
    /// Inside the game's own saves folder, or around it.
    GameFolder,
    /// Browsers refuse to open folders there.
    BrowserBlocked,
}

/// Checks a place picked by the user (an existing folder).
pub fn check_choice(picked: &Path, sources: &[PathBuf]) -> Result<PathBuf, BadPlace> {
    check_place(picked, sources, &browser_blocked_dirs())
}

fn check_place(picked: &Path, sources: &[PathBuf], blocked: &[PathBuf]) -> Result<PathBuf, BadPlace> {
    let mirror = mirror_for_choice(picked);
    // The copy folder may not exist yet, so links are resolved on the picked one.
    let real = mirror_for_choice(&resolved(picked).unwrap_or_else(|| picked.to_path_buf()));
    if sources.iter().any(|s| !apart(&real, s) || inside(&real, s)) {
        return Err(BadPlace::GameFolder);
    }
    if blocked.iter().any(|b| inside(&real, b) || inside(&mirror, b)) {
        return Err(BadPlace::BrowserBlocked);
    }
    Ok(mirror)
}

/// `path` is `root` or something in it.
fn inside(path: &Path, root: &Path) -> bool {
    let root = lowercase(&resolved(root).unwrap_or_else(|| root.to_path_buf()));
    let path = lowercase(path);
    !root.is_empty() && (path == root || path.starts_with(&format!("{root}/")))
}

/// Folders the browsers' folder picker refuses, with everything in them (Chromium's own list,
/// chrome_file_system_access_permission_context.cc).
fn browser_blocked_dirs() -> Vec<PathBuf> {
    let mut blocked: Vec<PathBuf> = Vec::new();
    #[cfg(windows)]
    {
        blocked.extend([dirs::config_dir(), dirs::data_local_dir()].into_iter().flatten());
        for name in ["ProgramFiles", "ProgramFiles(x86)", "ProgramW6432", "ProgramData", "SystemRoot"] {
            blocked.extend(std::env::var_os(name).map(PathBuf::from));
        }
    }
    #[cfg(target_os = "macos")]
    blocked.extend(["/System/Volumes", "/Applications", "/dev"].map(PathBuf::from));
    #[cfg(target_os = "linux")]
    blocked.extend(["/dev", "/proc", "/sys", "/boot", "/etc", "/run"].map(PathBuf::from));
    if let Some(home) = dirs::home_dir() {
        blocked.extend([".config", ".cache", ".ssh", ".gnupg"].map(|d| home.join(d)));
        #[cfg(target_os = "macos")]
        blocked.extend(["Applications", "Library/Application Support", "Library/Caches", "Library/Preferences"].map(|d| home.join(d)));
        #[cfg(target_os = "linux")]
        blocked.push(home.join(".local/share"));
    }
    blocked
}

/// The app's own settings (copy on or off, the chosen folder).
pub fn settings_file() -> Option<PathBuf> {
    if let Some(value) = std::env::var_os("HV_SETTINGS_FILE") {
        return Some(PathBuf::from(value));
    }
    dirs::config_dir().map(|d| d.join("HelperValley").join("settings.json"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn without_a_documents_folder_the_copy_goes_to_the_home_one() {
        let home = std::env::temp_dir();
        assert_eq!(mirror_in_documents(None, home.clone()), home.join("Documents").join(MIRROR_NAME));
        assert_eq!(mirror_in_documents(Some(PathBuf::from("Documents")), home.clone()), home.join("Documents").join(MIRROR_NAME));
        assert_eq!(mirror_in_documents(Some(home.join("Docs")), home.clone()), home.join("Docs").join(MIRROR_NAME));
        assert!(default_mirror_dir().is_absolute());
    }

    #[test]
    fn a_picked_place_gets_its_own_folder() {
        let tmp = tempfile::tempdir().unwrap();
        assert_eq!(mirror_for_choice(tmp.path()), tmp.path().join(MIRROR_NAME));
        // The copy folder itself, by name or by its marker, is used as it is.
        assert_eq!(mirror_for_choice(&tmp.path().join(MIRROR_NAME)), tmp.path().join(MIRROR_NAME));
        fs::write(tmp.path().join(MARKER), "").unwrap();
        assert_eq!(mirror_for_choice(tmp.path()), tmp.path());
    }

    #[test]
    fn refuses_the_game_folder_and_places_browsers_cannot_open() {
        let tmp = tempfile::tempdir().unwrap();
        let (game, blocked, fine) = (tmp.path().join("StardewValley/Saves"), tmp.path().join("AppData"), tmp.path().join("AppData2"));
        for dir in [&game.join("Farm_1"), &blocked.join("Local"), &fine] {
            fs::create_dir_all(dir).unwrap();
        }
        let check = |picked: &Path| check_place(picked, &[game.clone()], &[blocked.clone()]);
        assert_eq!(check(&game), Err(BadPlace::GameFolder));
        assert_eq!(check(&game.join("Farm_1")), Err(BadPlace::GameFolder));
        assert_eq!(check(&blocked), Err(BadPlace::BrowserBlocked));
        assert_eq!(check(&blocked.join("Local")), Err(BadPlace::BrowserBlocked));
        assert_eq!(check(&fine), Ok(fine.join(MIRROR_NAME)));
        // Next to the game's folder is a different folder.
        assert_eq!(check(&tmp.path().join("StardewValley")), Ok(tmp.path().join("StardewValley").join(MIRROR_NAME)));
    }

    #[test]
    fn refuses_a_link_into_a_blocked_place() {
        let tmp = tempfile::tempdir().unwrap();
        let (blocked, linked) = (tmp.path().join("AppData"), tmp.path().join("linked"));
        fs::create_dir_all(&blocked).unwrap();
        #[cfg(windows)]
        junction::create(&blocked, &linked).unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(&blocked, &linked).unwrap();
        assert_eq!(check_place(&linked, &[], &[blocked]), Err(BadPlace::BrowserBlocked));
    }
}
