//! The font's creation date (SMO-32, Glyphs Handbook 6.1.4): Font Info › Date, written
//! to `head.created` on export and kept in Glyphs and UFO sources.
//!
//! Stored in UTC as ISO 8601 (`2026-01-01T00:00:00Z`). Text is read in the forms the
//! sources use: ISO (`2026-01-01`, `2026-01-01T09:30`, `…Z`), UFO (`2026/01/01
//! 09:30:00`) and Glyphs (`2026-01-01 09:30:00 +0200`, converted to UTC).

/// Days since 1970-01-01 for a civil date (proleptic Gregorian).
fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// The civil date for days since 1970-01-01.
fn civil_from_days(z: i64) -> (i64, i64, i64) {
    let z = z + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (yoe + era * 400 + i64::from(m <= 2), m, d)
}

fn days_in_month(y: i64, m: i64) -> i64 {
    match m {
        4 | 6 | 9 | 11 => 30,
        2 if (y % 4 == 0 && y % 100 != 0) || y % 400 == 0 => 29,
        2 => 28,
        _ => 31,
    }
}

/// Reads a date (and optional time and UTC offset) and returns it in UTC as
/// `YYYY-MM-DDTHH:MM:SSZ`. Errors say what's wrong in plain words.
pub fn parse(text: &str) -> Result<String, String> {
    let s = text.trim();
    let bad = || {
        format!(
            "\"{value}\" isn't a date such as 2026-01-31 or 2026-01-31 14:30.",
            value = s
        )
    };
    let num = |t: &str| t.parse::<i64>().map_err(|_| bad());
    // Date part: YYYY-MM-DD or YYYY/MM/DD.
    let (date, rest) = s.split_at(s.find(['T', ' ']).unwrap_or(s.len()));
    let parts: Vec<&str> = date.split(['-', '/']).collect();
    if parts.len() != 3 || parts[0].len() != 4 {
        return Err(bad());
    }
    let (y, mo, d) = (num(parts[0])?, num(parts[1])?, num(parts[2])?);
    if !(1..=12).contains(&mo) || d < 1 || d > days_in_month(y, mo) {
        return Err(bad());
    }
    // Time part, then an offset: Z, +HHMM or +HH:MM (Glyphs puts a space before it).
    let rest = rest.trim_start_matches(['T', ' ']).trim();
    let (time, offset) = match rest.find(['Z', '+', '-']) {
        Some(i) => (rest[..i].trim(), rest[i..].trim()),
        None => (rest, ""),
    };
    let (mut h, mut mi, mut se) = (0, 0, 0);
    if !time.is_empty() {
        let t: Vec<&str> = time.split(':').collect();
        if t.len() < 2 || t.len() > 3 {
            return Err(bad());
        }
        h = num(t[0])?;
        mi = num(t[1])?;
        se = t.get(2).map(|v| num(v)).transpose()?.unwrap_or(0);
        if h > 23 || mi > 59 || se > 59 {
            return Err(bad());
        }
    }
    let off_min = match offset {
        "" | "Z" => 0,
        o => {
            let sign = if o.starts_with('-') { -1 } else { 1 };
            let digits: String = o[1..].chars().filter(|c| c.is_ascii_digit()).collect();
            if digits.len() != 4 {
                return Err(bad());
            }
            sign * (num(&digits[..2])? * 60 + num(&digits[2..])?)
        }
    };
    let secs = days_from_civil(y, mo, d) * 86_400 + h * 3600 + mi * 60 + se - off_min * 60;
    let (yy, mm, dd) = civil_from_days(secs.div_euclid(86_400));
    let rem = secs.rem_euclid(86_400);
    if yy < 1904 {
        return Err("Fonts can't store dates before 1904.".into());
    }
    if yy > 9999 {
        return Err(bad());
    }
    Ok(format!(
        "{yy:04}-{mm:02}-{dd:02}T{:02}:{:02}:{:02}Z",
        rem / 3600,
        rem % 3600 / 60,
        rem % 60
    ))
}

/// Seconds between 1904-01-01 (the OpenType epoch) and 1970-01-01.
const EPOCH_1904: i64 = 2_082_844_800;

/// A `head.created` value (seconds since 1904) as a stored date; `None` for 0 (unset).
pub fn from_1904_seconds(secs: i64) -> Option<String> {
    if secs <= 0 {
        return None;
    }
    let unix = secs - EPOCH_1904;
    let (y, m, d) = civil_from_days(unix.div_euclid(86_400));
    let r = unix.rem_euclid(86_400);
    (y <= 9999).then(|| {
        format!(
            "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z",
            r / 3600,
            r % 3600 / 60,
            r % 60
        )
    })
}

/// A moment as seconds since 1970-01-01 UTC, stored as `YYYY-MM-DDTHH:MM:SSZ`.
pub fn from_unix_seconds(unix: i64) -> String {
    let (y, m, d) = civil_from_days(unix.div_euclid(86_400));
    let r = unix.rem_euclid(86_400);
    format!(
        "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z",
        r / 3600,
        r % 3600 / 60,
        r % 60
    )
}

/// The current moment as a stored date (UTC, whole seconds).
pub fn now() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs() as i64);
    from_unix_seconds(secs)
}

/// The UFO `openTypeHeadCreated` form of a stored date: `YYYY/MM/DD HH:MM:SS`.
pub fn to_ufo(iso: &str) -> String {
    iso.trim_end_matches('Z')
        .replace('-', "/")
        .replace('T', " ")
}

/// The Glyphs `date` form of a stored date: `YYYY-MM-DD HH:MM:SS +0000`.
pub fn to_glyphs(iso: &str) -> String {
    format!("{} +0000", iso.trim_end_matches('Z').replace('T', " "))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unix_seconds_become_stored_dates() {
        assert_eq!(from_unix_seconds(0), "1970-01-01T00:00:00Z");
        assert_eq!(from_unix_seconds(1_700_000_000), "2023-11-14T22:13:20Z");
        let now = now();
        assert_eq!(parse(&now).unwrap(), now, "now() is a valid stored date");
    }

    #[test]
    fn dates_read_in_every_source_form() {
        assert_eq!(parse("2026-01-01").unwrap(), "2026-01-01T00:00:00Z");
        assert_eq!(parse("2026-01-01T09:30").unwrap(), "2026-01-01T09:30:00Z");
        assert_eq!(
            parse("2026/01/01 09:30:15").unwrap(),
            "2026-01-01T09:30:15Z"
        );
        assert_eq!(
            parse("2026-01-01T09:30:15Z").unwrap(),
            "2026-01-01T09:30:15Z"
        );
        // Glyphs keeps the local time and its offset; stored in UTC.
        assert_eq!(
            parse("2026-01-01 01:30:00 +0200").unwrap(),
            "2025-12-31T23:30:00Z"
        );
        assert_eq!(
            parse("2024-02-29 12:00:00 -05:00").unwrap(),
            "2024-02-29T17:00:00Z"
        );
    }

    #[test]
    fn bad_dates_are_refused() {
        for bad in [
            "",
            "yesterday",
            "2026-13-01",
            "2026-02-30",
            "2025-02-29",
            "2026-01-01 25:00",
            "26-01-01",
        ] {
            assert!(parse(bad).is_err(), "{bad}");
        }
        assert_eq!(
            parse("1903-12-31").unwrap_err(),
            "Fonts can't store dates before 1904."
        );
        assert!(parse("1904-01-01").is_ok());
    }

    #[test]
    fn stored_dates_write_in_ufo_and_glyphs_form() {
        let iso = parse("2026-01-01 09:30:15").unwrap();
        assert_eq!(to_ufo(&iso), "2026/01/01 09:30:15");
        assert_eq!(to_glyphs(&iso), "2026-01-01 09:30:15 +0000");
        assert_eq!(parse(&to_glyphs(&iso)).unwrap(), iso, "round trip");
        assert_eq!(parse(&to_ufo(&iso)).unwrap(), iso, "round trip");
        // 2026-01-01 00:00 UTC is 3_850_070_400 s after 1904-01-01.
        assert_eq!(
            from_1904_seconds(3_850_070_400).unwrap(),
            "2026-01-01T00:00:00Z"
        );
        assert_eq!(from_1904_seconds(0), None);
    }
}
