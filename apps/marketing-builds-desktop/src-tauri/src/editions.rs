//! Read-only Local Space feed. Never return OS errors or paths over IPC.
use base64::{engine::general_purpose::STANDARD, Engine};
use rand::{rngs::OsRng, RngCore};
use rustix::fs::{open, openat, Dir, Mode, OFlags};
use sha2::{Digest, Sha256};
use std::{
    fs::File,
    io::Read,
    os::unix::fs::MetadataExt,
    path::{Component, Path},
    process::{Command, Stdio},
    sync::Mutex,
};

type Reply<T> = Result<T, &'static str>;
const UNAVAILABLE: &str = "Edition unavailable";
const DENIED: &str = "Inactive edition session";
const ROOT: &str = ".workshop-editions-v1";
const MIB: u64 = 1 << 20;

#[derive(Default)]
struct Session(Mutex<Option<String>>);
static ACTIVE: Session = Session(Mutex::new(None));

impl Session {
    fn start(&self, label: &str) -> Reply<String> {
        if label != "main" {
            return Err(DENIED);
        }
        let mut bytes = [0; 32];
        OsRng.try_fill_bytes(&mut bytes).map_err(|_| DENIED)?;
        let token = STANDARD.encode(bytes);
        *self.0.lock().map_err(|_| DENIED)? = Some(token.clone());
        Ok(token)
    }

    fn access<T>(&self, label: &str, token: &str, read: impl FnOnce() -> Reply<T>) -> Reply<T> {
        let active = self.0.lock().map_err(|_| DENIED)?;
        if label != "main" || active.as_deref() != Some(token) {
            return Err(DENIED);
        }
        read()
    }

    fn end(&self, label: &str, token: &str) -> Reply<()> {
        if label != "main" {
            return Err(DENIED);
        }
        let mut active = self.0.lock().map_err(|_| DENIED)?;
        // A late StrictMode cleanup must never revoke a newer mount.
        if active.as_deref() == Some(token) {
            *active = None;
        }
        Ok(())
    }
}

const MEET_ERROR: &str = "Could not open Google Meet";

fn valid_meet_query(query: &str) -> bool {
    let Some((local, domain)) = query
        .strip_prefix("authuser=")
        .and_then(|value| value.split_once("%40"))
    else {
        return false;
    };
    // Match the encoded spelling directly so alternate escapes cannot slip through.
    let valid_local = local.split('.').all(|atom| {
        !atom.is_empty()
            && atom.split("%2B").all(|part| {
                part.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
            })
    });
    valid_local
        && domain.len() <= 253
        && domain
            .rsplit_once('.')
            .is_some_and(|(_, tld)| tld.len() >= 2 && tld.bytes().all(|b| b.is_ascii_alphabetic()))
        && domain.split('.').all(|label| {
            (1..=63).contains(&label.len())
                && !label.starts_with('-')
                && !label.ends_with('-')
                && label
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-')
        })
}

fn meet_command(label: &str, url: &str) -> Reply<Command> {
    let code = url
        .strip_prefix("https://meet.google.com/")
        .ok_or(MEET_ERROR)?;
    let code = match code.split_once('?') {
        None => code,
        Some((code, query)) if valid_meet_query(query) => code,
        Some(_) => return Err(MEET_ERROR),
    };
    if label != "main"
        || code.len() != 12
        || !code.bytes().enumerate().all(|(index, byte)| match index {
            3 | 8 => byte == b'-',
            _ => byte.is_ascii_lowercase(),
        })
    {
        return Err(MEET_ERROR);
    }

    let mut command = Command::new("/usr/bin/open");
    command
        .args([
            "-b",
            "com.google.Chrome.app.kjgfgldnnfoeklkmfkjfagphfepbbdan",
            url,
        ])
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    Ok(command)
}

#[tauri::command]
pub fn open_edition_meet(window: tauri::WebviewWindow, url: String) -> Reply<()> {
    let status = meet_command(window.label(), &url)?
        .status()
        .map_err(|_| MEET_ERROR)?;
    status.success().then_some(()).ok_or(MEET_ERROR)
}

const THREAD_ERROR: &str = "Could not open Codex thread";

fn thread_command(label: &str, url: &str) -> Reply<Command> {
    const PREFIX: &str = "codex://threads/";
    if label != "main" || url.len() != PREFIX.len() + 36 {
        return Err(THREAD_ERROR);
    }
    let canonical = url.to_ascii_lowercase();
    let id = canonical.strip_prefix(PREFIX).ok_or(THREAD_ERROR)?;
    if !id.bytes().enumerate().all(|(index, byte)| match index {
        8 | 13 | 18 | 23 => byte == b'-',
        _ => byte.is_ascii_hexdigit(),
    }) {
        return Err(THREAD_ERROR);
    }

    let mut command = Command::new("/usr/bin/open");
    command
        .args(["-b", "com.openai.codex", &canonical])
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    Ok(command)
}

#[tauri::command]
pub fn open_edition_thread(window: tauri::WebviewWindow, url: String) -> Reply<()> {
    let status = thread_command(window.label(), &url)?
        .status()
        .map_err(|_| THREAD_ERROR)?;
    status.success().then_some(()).ok_or(THREAD_ERROR)
}

#[tauri::command]
pub fn open_edition_session(window: tauri::WebviewWindow) -> Reply<String> {
    ACTIVE.start(window.label())
}

#[tauri::command]
pub fn close_edition_session(window: tauri::WebviewWindow, token: String) -> Reply<()> {
    ACTIVE.end(window.label(), &token)
}

fn authorized<T>(
    window: tauri::WebviewWindow,
    token: String,
    read: impl FnOnce(&Feed) -> Reply<T>,
) -> Reply<T> {
    ACTIVE.access(window.label(), &token, || read(&Feed::current()?))
}

#[tauri::command]
pub fn list_editions(window: tauri::WebviewWindow, token: String) -> Reply<Vec<String>> {
    authorized(window, token, Feed::list)
}

#[tauri::command]
pub fn read_edition(window: tauri::WebviewWindow, token: String, name: String) -> Reply<String> {
    authorized(window, token, |feed| feed.issue(&name))
}

#[tauri::command]
pub fn read_edition_art(
    window: tauri::WebviewWindow,
    token: String,
    name: String,
) -> Reply<String> {
    authorized(window, token, |feed| feed.art(&name))
}

#[tauri::command]
pub fn read_edition_family(window: tauri::WebviewWindow, token: String) -> Reply<String> {
    authorized(window, token, Feed::family)
}

// Bind the filename to exact bytes here. Calendar and timestamp consistency
// with the document are checked by the reader.
fn proof(name: &str) -> Option<&str> {
    let mut parts = name.strip_suffix(".json")?.split('_');
    let date = parts.next()?;
    let instant = parts.next()?;
    let phase = parts.next()?;
    let digest = parts.next()?;
    (parts.next().is_none()
        && date.len() == 10
        && date.bytes().enumerate().all(|(i, b)| {
            if matches!(i, 4 | 7) {
                b == b'-'
            } else {
                b.is_ascii_digit()
            }
        })
        && instant.len() == 13
        && instant.bytes().all(|b| b.is_ascii_digit())
        && matches!(phase, "preflight" | "checkin" | "delivery")
        && digest.len() == 64
        && digest
            .bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase()))
    .then_some(digest)
}

struct Feed(File);

impl Feed {
    fn current() -> Reply<Self> {
        Self::at(&std::env::home_dir().ok_or(UNAVAILABLE)?)
    }

    fn at(home: &Path) -> Reply<Self> {
        let flags = OFlags::RDONLY
            | OFlags::CLOEXEC
            | OFlags::NOFOLLOW
            | OFlags::NONBLOCK
            | OFlags::DIRECTORY;
        let mut path = home.components();
        if path.next() != Some(Component::RootDir) {
            return Err(UNAVAILABLE);
        }
        let mut dir = open("/", flags, Mode::empty()).map_err(|_| UNAVAILABLE)?;
        for component in path.chain([Component::Normal(ROOT.as_ref())]) {
            let Component::Normal(name) = component else {
                return Err(UNAVAILABLE);
            };
            dir = openat(&dir, name, flags, Mode::empty()).map_err(|_| UNAVAILABLE)?;
        }
        let feed = Self(dir.into());
        feed.check()?;
        Ok(feed)
    }

    fn check(&self) -> Reply<()> {
        let m = self.0.metadata().map_err(|_| UNAVAILABLE)?;
        if m.uid() != rustix::process::geteuid().as_raw() || m.mode() & 0o7777 != 0o700 {
            return Err(UNAVAILABLE);
        }
        Ok(())
    }

    fn list(&self) -> Reply<Vec<String>> {
        self.check()?;
        let mut names = vec![];
        for entry in Dir::read_from(&self.0).map_err(|_| UNAVAILABLE)? {
            let entry = entry.map_err(|_| UNAVAILABLE)?;
            if let Ok(name) = entry.file_name().to_str() {
                if proof(name).is_some() {
                    names.push(name.to_owned());
                }
            }
        }
        Ok(names)
    }

    fn bytes(&self, name: &str, limit: u64) -> Reply<Vec<u8>> {
        self.check()?;
        let flags =
            OFlags::RDONLY | OFlags::CLOEXEC | OFlags::NOFOLLOW | OFlags::NONBLOCK | OFlags::NOCTTY;
        let file =
            File::from(openat(&self.0, name, flags, Mode::empty()).map_err(|_| UNAVAILABLE)?);
        let validate = || {
            let m = file.metadata().map_err(|_| UNAVAILABLE)?;
            if !m.is_file()
                || m.nlink() != 1
                || m.uid() != rustix::process::geteuid().as_raw()
                || m.mode() & 0o7777 != 0o600
                || !(1..=limit).contains(&m.len())
            {
                return Err(UNAVAILABLE);
            }
            Ok(m.len())
        };
        let len = validate()?;
        let mut bytes = Vec::with_capacity(len as usize);
        (&file)
            .take(limit + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| UNAVAILABLE)?;
        if bytes.len() as u64 != len || validate()? != len {
            return Err(UNAVAILABLE);
        }
        self.check()?;
        Ok(bytes)
    }

    fn issue(&self, name: &str) -> Reply<String> {
        let expected = proof(name).ok_or(UNAVAILABLE)?;
        let bytes = self.bytes(name, 4 * MIB)?;
        if format!("{:x}", Sha256::digest(&bytes)) != expected {
            return Err(UNAVAILABLE);
        }
        String::from_utf8(bytes).map_err(|_| UNAVAILABLE)
    }

    fn family(&self) -> Reply<String> {
        let value = String::from_utf8(self.bytes("family.txt", 128)?).map_err(|_| UNAVAILABLE)?;
        let name = value.trim();
        if name.is_empty()
            || name.chars().any(char::is_control)
            || name.split_whitespace().count() != 1
        {
            return Err(UNAVAILABLE);
        }
        Ok(name.to_owned())
    }

    fn art(&self, name: &str) -> Reply<String> {
        if !matches!(name, "edition-art.webp" | "blue-spinel.jpg") {
            return Err(UNAVAILABLE);
        }
        let bytes = self.bytes(name, MIB)?;
        let valid = if name == "edition-art.webp" {
            bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP")
        } else {
            bytes.starts_with(&[0xff, 0xd8, 0xff])
        };
        if !valid {
            return Err(UNAVAILABLE);
        }
        Ok(STANDARD.encode(bytes))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        fs,
        os::unix::fs::{symlink, PermissionsExt},
        path::PathBuf,
    };

    #[test]
    fn thread_targets_only_codex_from_main() {
        let url = "codex://threads/01234567-89ab-cdef-0123-456789abcdef";
        for input in [url.to_owned(), url.to_uppercase()] {
            let command = thread_command("main", &input).unwrap();
            assert_eq!(command.get_program(), "/usr/bin/open");
            assert!(command.get_args().eq(["-b", "com.openai.codex", url]));
            assert_eq!(thread_command("preview", &input).err(), Some(THREAD_ERROR));
        }
    }

    #[test]
    fn thread_rejects_nonliteral_urls_and_malformed_ids() {
        let url = "codex://threads/01234567-89ab-cdef-0123-456789abcdef";
        for input in [
            format!(" {url}"),
            format!("{url}\n"),
            format!("{url}/"),
            format!("{url}?x"),
            format!("{url}#x"),
            url.replace("codex", "https"),
            url.replace("threads", "threadx"),
            url.replace("threads", "user@threads"),
            url.replace("threads/", "threads/../"),
            url.replace("89ab", "%39b"),
            url.replace("89ab", "89ag"),
            url.replace("89ab", "89é"),
            url.replace("89ab", "89a\0"),
            url.replace("89ab", "89a"),
            url.replace("89ab", "89abc"),
            url.replace("-8", "8-"),
            url.replace('-', ""),
        ] {
            assert_eq!(thread_command("main", &input).err(), Some(THREAD_ERROR));
        }
    }

    #[test]
    fn meet_targets_only_the_installed_app() {
        let url = "https://meet.google.com/abc-defg-hij";
        let command = meet_command("main", url).unwrap();
        assert_eq!(command.get_program(), "/usr/bin/open");
        assert!(command.get_args().eq([
            "-b",
            "com.google.Chrome.app.kjgfgldnnfoeklkmfkjfagphfepbbdan",
            url,
        ]));
        assert_eq!(meet_command("preview", url).err(), Some(MEET_ERROR));
    }

    #[test]
    fn meet_accepts_only_one_canonical_email() {
        let base = "https://meet.google.com/abc-defg-hij";
        for email in ["a%40example.org", "A.b_2-c%2Btag%40sub-1.example.org"] {
            let url = format!("{base}?authuser={email}");
            let command = meet_command("main", &url).unwrap();
            assert_eq!(command.get_args().last(), Some(std::ffi::OsStr::new(&url)));
            assert_eq!(meet_command("preview", &url).err(), Some(MEET_ERROR));
        }
        for value in [
            "0",
            "a@example.org",
            "a+b%40example.org",
            "a%2bb%40example.org",
            "a%0A%40example.org",
            "a\0%40example.org",
            "a%40example.org\n",
            "a%40example.org&authuser=b%40example.org",
            "a%40example.org&x=y",
            "a%40example.org?x",
            "a%40example.org#x",
            "a%40b%40example.org",
            "%40example.org",
            "a..b%40example.org",
            "é%40example.org",
            "a%40example",
            "a%40-example.org",
            "a%40example..org",
            "a%40127.0.0.1",
        ] {
            let url = format!("{base}?authuser={value}");
            assert_eq!(meet_command("main", &url).err(), Some(MEET_ERROR));
        }
    }

    #[test]
    fn meet_rejects_noncanonical_links() {
        for url in [
            "http://meet.google.com/abc-defg-hij",
            "https://meet.google.com.evil.test/abc-defg-hij",
            "https://meet.google.com@evil.test/abc-defg-hij",
            "https://meet.google.com:443/abc-defg-hij",
            "https://meet.google.com/abc-defg-hij/",
            "https://meet.google.com/abc-defg-hij?x",
            "https://meet.google.com/abc-defg-hij#x",
            "https://meet.google.com/abc-defg-hij\n",
            "https://meet.google.com/abc-defg-hiJ",
            "https://meet.google.com/abc-defg-hi1",
            "https://meet.google.com/abc-defg-hé",
            "https://meet.google.com/abcd-efg-hij",
            "https://meet.google.com/abc-defg_hij",
            "https://meet.google.com/abc-defg-hi",
        ] {
            assert_eq!(meet_command("main", url).err(), Some(MEET_ERROR));
        }
    }

    fn mode(path: &Path, bits: u32) {
        fs::set_permissions(path, fs::Permissions::from_mode(bits)).unwrap();
    }
    fn fixture() -> (tempfile::TempDir, PathBuf, Feed) {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path().canonicalize().unwrap();
        let root = home.join(ROOT);
        fs::create_dir(&root).unwrap();
        mode(&root, 0o700);
        (tmp, root, Feed::at(&home).unwrap())
    }
    fn put(path: &Path, data: &[u8]) {
        fs::write(path, data).unwrap();
        mode(path, 0o600);
    }
    fn filename(data: &[u8]) -> String {
        format!(
            "2020-01-01_1577865600000_delivery_{:x}.json",
            Sha256::digest(data)
        )
    }

    #[test]
    fn session_requires_main_and_current_token() {
        let s = Session::default();
        let read = |token: &str| s.access("main", token, || Ok(()));
        assert!(read("").is_err());
        assert!(s.start("other").is_err());
        let old = s.start("main").unwrap();
        read(&old).unwrap();
        assert!(s.access("other", &old, || Ok(())).is_err());
        let current = s.start("main").unwrap();
        assert!(read(&old).is_err());
        s.end("main", &old).unwrap();
        assert!(s.end("other", &current).is_err());
        read(&current).unwrap();
        s.end("main", &current).unwrap();
        assert!(read(&current).is_err());
    }

    #[test]
    fn exact_proof_and_names() {
        let (_tmp, root, feed) = fixture();
        let name = filename(b"{}\n");
        put(&root.join(&name), b"{}\n");
        for bad in [
            name.replace("delivery", "draft"),
            name.replace("1577", "157"),
            name.replace("2020", "202x"),
            name.replace(".json", "A.json"),
            format!(".{name}"),
            "family.txt".into(),
        ] {
            put(&root.join(&bad), b"{}\n");
            assert!(feed.issue(&bad).is_err());
        }
        assert!(feed.issue(&format!("../{name}")).is_err());
        assert_eq!(feed.list().unwrap(), [name.clone()]);
        assert_eq!(feed.issue(&name).unwrap(), "{}\n");
        put(&root.join(&name), b"{} ");
        assert!(feed.issue(&name).is_err());
        let invalid = filename(&[0xff]);
        put(&root.join(&invalid), &[0xff]);
        assert!(feed.issue(&invalid).is_err());
        let big = vec![b' '; 4 * MIB as usize + 1];
        let oversized = filename(&big);
        put(&root.join(&oversized), &big);
        assert!(feed.issue(&oversized).is_err());
    }

    #[test]
    fn private_regular_single_link_only() {
        let (_tmp, root, feed) = fixture();
        let name = filename(b"{}");
        let path = root.join(&name);
        let source = root.join("source");
        put(&source, b"{}");
        symlink(&source, &path).unwrap();
        assert!(feed.issue(&name).is_err());
        fs::remove_file(&path).unwrap();
        fs::hard_link(&source, &path).unwrap();
        assert!(feed.issue(&name).is_err());
        fs::remove_file(&source).unwrap();
        mode(&path, 0o640);
        assert!(feed.issue(&name).is_err());
        mode(&path, 0o600);
        feed.issue(&name).unwrap();
        mode(&root, 0o755);
        let home = root.parent().unwrap();
        assert!(Feed::at(home).is_err());
        assert!(feed.list().is_err());
        mode(&root, 0o700);
        let moved = home.join("moved");
        fs::rename(&root, &moved).unwrap();
        symlink(&moved, &root).unwrap();
        assert!(Feed::at(home).is_err());
    }

    #[test]
    fn fixed_sidecars() {
        let (_tmp, root, feed) = fixture();
        let path = root.join("family.txt");
        assert!(feed.family().is_err());
        put(&path, b"Example\n");
        assert_eq!(feed.family().unwrap(), "Example");
        for bad in [b"one\ntwo".as_slice(), &[b'a'; 129], &[0xff], b" "] {
            put(&path, bad);
            assert!(feed.family().is_err());
        }
        let jpeg = "blue-spinel.jpg";
        put(&root.join(jpeg), &[0xff, 0xd8, 0xff]);
        assert_eq!(feed.art(jpeg).unwrap(), "/9j/");
        assert!(feed.art("./blue-spinel.jpg").is_err());
        assert!(feed.art("family.txt").is_err());
        let webp = "edition-art.webp";
        put(&root.join(webp), b"RIFF0000WEBP");
        assert!(feed.art(webp).is_ok());
        File::options()
            .write(true)
            .open(root.join(webp))
            .unwrap()
            .set_len(MIB + 1)
            .unwrap();
        assert!(feed.art(webp).is_err());
    }

    #[test]
    #[ignore = "owner only, real fixed private feed, counts only"]
    fn owner_feed_counts() -> Reply<()> {
        let feed = Feed::current()?;
        let names = feed.list()?;
        let verified = names.iter().filter(|name| feed.issue(name).is_ok()).count();
        let images = ["edition-art.webp", "blue-spinel.jpg"]
            .iter()
            .filter(|name| feed.art(name).is_ok())
            .count();
        println!(
            "listed={} verified={} images={} family={}",
            names.len(),
            verified,
            images,
            usize::from(feed.family().is_ok())
        );
        if verified == 0 || verified != names.len() {
            return Err(UNAVAILABLE);
        }
        Ok(())
    }
}
