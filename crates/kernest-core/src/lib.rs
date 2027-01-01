//! Core data model and file format for the Kernest font editor.
//!
//! This crate has no UI or platform dependencies. It owns:
//! - the in-memory font model ([`Font`], [`Master`], [`Glyph`], [`Layer`], …),
//! - outline geometry helpers (bounds, sidebearings, SVG path output),
//! - basic glyph data (names and categories for Unicode code points),
//! - the `.kernest` package format: a folder with one JSON file per glyph,
//!   so fonts diff and merge cleanly in Git.

pub mod align;
pub mod anchors;
pub mod background;
pub mod badrefs;
pub mod bars;
pub mod batch;
pub mod bidi;
pub mod booleans;
pub mod cid;
pub mod clipboard;
pub mod color;
pub mod compare;
pub mod compat;
pub mod componentize;
pub mod contextual;
pub mod curves;
pub mod customdata;
pub mod decompose;
pub mod designspace;
pub mod displayparams;
pub mod edit;
pub mod error;
pub mod exportparams;
pub mod family;
pub mod fea_import;
pub mod featureedits;
pub mod featureprune;
pub mod features;
pub mod featuresnippets;
pub mod featuretokens;
pub mod filters;
pub mod fitcurve;
pub mod fontdate;
pub mod geometry;
pub mod glyphdata;
pub mod glyphprops;
pub mod glyphset;
pub mod groupsuggest;
pub mod guide;
pub mod harmonize;
pub mod hinting;
pub mod hoi;
mod indicfeatures;
pub mod interpolate;
pub mod interpolation_quality;
pub mod kerning;
pub mod layered;
pub mod layers;
pub mod linked;
pub mod linkmetrics;
pub mod masking;
pub mod measure;
pub mod metricskeys;
pub mod model;
pub mod morefilters;
pub mod order;
pub mod os2params;
pub mod overlap;
pub mod package;
pub mod parts;
pub mod pathops;
pub mod pixel;
pub mod portable;
pub mod presets;
pub mod processing;
pub mod quickcheck;
pub mod rename;
pub mod sample;
pub mod scope;
pub mod smart;
pub mod smartfilter;
pub mod stems;
pub mod stroke;
pub mod structure;
pub mod suggest;
pub mod text;
pub mod tokens;
pub mod trace;
pub mod transform;
pub mod truetype;
pub mod tthints;
pub mod ttparams;
pub mod vertical;
pub mod wizard;

pub use error::{Error, Result};
pub use geometry::Rect;
pub use model::*;
