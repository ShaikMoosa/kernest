//! What the custom parameters change in a compiled font (SMO-501): name table
//! records, the WWS bit, and tables to leave out. It runs last, after colour, STAT
//! and hinting, on every file written.

use kernest_core::exportparams::{NameSlot, Overrides};
use write_fonts::read::{FontRef, TableProvider};
use write_fonts::tables::name::{Name, NameRecord};
use write_fonts::types::{NameId, Tag};
use write_fonts::{dump_table, FontBuilder};

struct Record {
    platform: u16,
    encoding: u16,
    language: u16,
    id: u16,
    value: String,
}

/// The font as the parameters in `over` leave it. `variable`: it is a variable font.
pub fn apply(bytes: Vec<u8>, over: &Overrides, variable: bool) -> Result<Vec<u8>, String> {
    let names =
        !over.names.is_empty() || !over.prevent_names.is_empty() || over.mac_names.is_some();
    let mut drop: Vec<Tag> = Vec::new();
    if over.vmtx == Some(false) {
        drop.extend([b"vhea", b"vmtx", b"VVAR", b"VORG"].map(Tag::new));
    }
    if over.svg_table == Some(false) {
        drop.push(Tag::new(b"SVG "));
    }
    if !names && drop.is_empty() && over.wws != Some(true) {
        return Ok(bytes);
    }
    let font = FontRef::new(&bytes).map_err(|e| format!("not a valid font: {e}"))?;
    let name = if names {
        Some(name_table(&font, over, variable)?)
    } else {
        None
    };
    let mut builder = FontBuilder::new();
    for record in font.table_directory.table_records() {
        let tag = record.tag();
        if drop.contains(&tag) || (name.is_some() && tag == Tag::new(b"name")) {
            continue;
        }
        let Some(data) = font.table_data(tag) else {
            continue;
        };
        let mut data = data.as_bytes().to_vec();
        // fsSelection bit 8: the names already follow the WWS model.
        if tag == Tag::new(b"OS/2") && over.wws == Some(true) && data.len() >= 64 {
            data[62] |= 0x01;
        }
        builder.add_raw(tag, data);
    }
    if let Some(name) = name {
        builder.add_raw(Tag::new(b"name"), name);
    }
    Ok(builder.build())
}

fn name_table(font: &FontRef, over: &Overrides, variable: bool) -> Result<Vec<u8>, String> {
    let name = font
        .name()
        .map_err(|e| format!("the compiled font has no name table: {e}"))?;
    let mut records: Vec<Record> = name
        .name_record()
        .iter()
        .map(|r| Record {
            platform: r.platform_id(),
            encoding: r.encoding_id(),
            language: r.language_id(),
            id: u16::from_be_bytes(r.name_id().to_be_bytes()),
            value: r
                .string(name.string_data())
                .map(|s| s.to_string())
                .unwrap_or_default(),
        })
        .collect();
    // The style's own name is ID 17 where the font has one, else ID 2.
    let style = if records.iter().any(|r| r.id == 17) {
        17
    } else {
        2
    };
    for (slot, value) in &over.names {
        let id = match slot {
            NameSlot::Id(id) => *id,
            NameSlot::Style => style,
            NameSlot::VariableStyle if variable => style,
            NameSlot::VariablePostScript if variable => 6,
            NameSlot::VariationsPrefix if variable => 25,
            NameSlot::VariableStyle | NameSlot::VariablePostScript | NameSlot::VariationsPrefix => {
                continue
            }
        };
        // Mac records follow; other languages keep their own text.
        let mut english = false;
        for r in records.iter_mut().filter(|r| r.id == id) {
            if r.platform == 1 {
                r.value = value.clone();
            } else if r.platform == 3 && r.language == 0x0409 {
                r.value = value.clone();
                english = true;
            }
        }
        if !english {
            records.push(Record {
                platform: 3,
                encoding: 1,
                language: 0x0409,
                id,
                value: value.clone(),
            });
        }
    }
    match over.mac_names {
        Some(false) => records.retain(|r| r.platform != 1),
        Some(true) => {
            // Mac Roman copies of the English records; ASCII is the same in both.
            let copies: Vec<Record> = records
                .iter()
                .filter(|r| r.platform == 3 && r.language == 0x0409 && r.value.is_ascii())
                .filter(|r| !records.iter().any(|m| m.platform == 1 && m.id == r.id))
                .map(|r| Record {
                    platform: 1,
                    encoding: 0,
                    language: 0,
                    id: r.id,
                    value: r.value.clone(),
                })
                .collect();
            records.extend(copies);
        }
        None => {}
    }
    records.retain(|r| !over.prevent_names.contains(&r.id));
    records.sort_by_key(|r| (r.platform, r.encoding, r.language, r.id));
    let records: Vec<NameRecord> = records
        .into_iter()
        .map(|r| {
            NameRecord::new(
                r.platform,
                r.encoding,
                r.language,
                NameId::new(r.id),
                r.value.into(),
            )
        })
        .collect();
    dump_table(&Name::new(records)).map_err(|e| format!("could not write the name table: {e}"))
}
