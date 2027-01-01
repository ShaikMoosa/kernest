import { useEffect, useMemo, useState } from "react";
import { backend, errorMessage, type CompareSide, type CompareView, type FieldDiff, type GlyphDiff, type KernDiff } from "../lib/backend";
import { CloseIcon } from "./Icons";
import { t, tn } from "../lib/i18n";

/** One value to copy to the other side (SMO-494). */
export type CompareValue =
  | { kind: "info"; field: string; value: string }
  | { kind: "metric"; master: string; field: string; value: number }
  | { kind: "width"; glyph: string; value: number }
  | { kind: "kerning"; master: string; left: string; right: string; direction?: KernDiff["direction"]; value: number | null };

interface Props {
  report: CompareView;
  /** Writes a value into the left side (this font, or the first master) or the right one. */
  onUse?: (value: CompareValue, into: "left" | "right") => void;
  currentFamily: string;
  onClose: () => void;
  /** Opens a glyph of the open font in Edit View (and closes the report). */
  onOpenGlyph?: (name: string) => void;
  /** The one section shown to begin with; all of them by default. "glyphs" starts at widths alone. */
  only?: Section;
}

const infoLabel = (key: string): string => {
  const labels: Record<string, string> = {
    familyName: t("Family name"),
    unitsPerEm: t("Units per em"),
    version: t("Version"),
    designer: t("Designer"),
    designerUrl: t("Designer URL"),
    manufacturer: t("Manufacturer"),
    manufacturerUrl: t("Manufacturer URL"),
    copyright: t("Copyright"),
    license: t("License"),
    licenseUrl: t("License URL"),
    vendorId: t("Vendor ID"),
    description: t("Description"),
    trademark: t("Trademark"),
    sampleText: t("Sample text"),
  };
  return labels[key] ?? key;
};

const metricLabel = (key: string): string => {
  const labels: Record<string, string> = {
    ascender: t("Ascender"),
    capHeight: t("Cap height"),
    xHeight: t("x-height"),
    descender: t("Descender"),
    italicAngle: t("Italic angle"),
  };
  return labels[key] ?? key;
};

/** Rows shown per section before "Show more". */
export const PAGE = 200;

export type Section = "info" | "masters" | "glyphs" | "kerning" | "features";
export type GlyphKind = "missing" | "structure" | "outline" | "width";

/** What kinds of difference a glyph row shows (a row can have several). */
export function glyphKinds(g: GlyphDiff): GlyphKind[] {
  if (g.onlyIn) return ["missing"];
  const kinds: GlyphKind[] = [];
  const differs = (p?: [number, number]) => !!p && p[0] !== p[1];
  if (differs(g.paths) || differs(g.nodes) || differs(g.components)) kinds.push("structure");
  if (g.outline) kinds.push("outline");
  if (g.width && Math.abs(g.width[0] - g.width[1]) > 0.01) kinds.push("width");
  return kinds;
}

const matches = (query: string, ...texts: (string | number | undefined)[]) => {
  const q = query.trim().toLowerCase();
  return !q || texts.some((s) => s !== undefined && String(s).toLowerCase().includes(q));
};

/** Use Left and Use Right for one row; only the sides that can be written are offered. */
function Use({ into, onUse }: { into: ("left" | "right")[]; onUse: (into: "left" | "right") => void }) {
  return (
    <td className="cmp-use">
      {into.includes("right") && <button type="button" className="btn btn-link btn-sm" onClick={(e) => { e.stopPropagation(); onUse("right"); }}>{t("Use Left")}</button>}
      {into.includes("left") && <button type="button" className="btn btn-link btn-sm" onClick={(e) => { e.stopPropagation(); onUse("left"); }}>{t("Use Right")}</button>}
    </td>
  );
}

function FieldTable({ rows, label, left, right, use }: {
  rows: FieldDiff[]; label: (key: string) => string; left: string; right: string;
  use?: (d: FieldDiff) => React.ReactNode;
}) {
  return (
    <table className="fi-table cmp-table">
      <thead>
        <tr><th>{t("Field")}</th><th>{left}</th><th>{right}</th>{use && <th>{t("Copy")}</th>}</tr>
      </thead>
      <tbody>
        {rows.map((d) => (
          <tr key={d.field}>
            <td className="k-label">{label(d.field)}</td>
            <td>{d.current || "—"}</td>
            <td>{d.other || "—"}</td>
            {use?.(d)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Empty({ filtered }: { filtered?: boolean }) {
  return <p className="k-caption muted cmp-empty">{filtered ? t("Nothing matches the filters.") : t("No differences.")}</p>;
}

function More({ shown, total, onMore }: { shown: number; total: number; onMore: () => void }) {
  if (shown >= total) return null;
  const next = Math.min(PAGE, total - shown);
  return (
    <button type="button" className="btn btn-secondary btn-sm cmp-more" onClick={onMore}>
      {tn(next, "Show {n} more", "Show {n} more")} · {t("{shown} of {total}", { shown, total })}
    </button>
  );
}

/** One side of a glyph, drawn at the height of its own font's ascender to descender. */
function GlyphBox({ side, label }: { side: CompareSide | null; label: string }) {
  return (
    <figure className="cmp-glyph">
      {side ? (() => {
        const h = side.ascender - side.descender;
        const pad = h * 0.08;
        const w = Math.max(side.width, h * 0.3);
        return (
          <svg viewBox={`${-pad} ${-side.ascender - pad} ${w + 2 * pad} ${h + 2 * pad}`}>
            <title>{label}</title>
            <rect x={0} y={-side.ascender} width={side.width} height={h} className="cmp-glyph-box" />
            <line x1={-pad} x2={w + pad} y1={0} y2={0} className="cmp-glyph-base" />
            <path d={side.svg} transform="scale(1,-1)" className="cmp-glyph-ink" />
          </svg>
        );
      })() : <div className="cmp-glyph-none k-caption muted">{t("Not in {side}", { side: label })}</div>}
      <figcaption className="k-caption muted">{label}{side ? ` · ${t("width {w}", { w: Math.round(side.width * 100) / 100 })}` : ""}</figcaption>
    </figure>
  );
}

/**
 * S42 / SMO-64 · The compare report: what differs between the open font and another one,
 * or between two of its masters — Font Info, master metrics, glyphs, kerning per master
 * and feature code. Values, widths and kerning can be copied across. Filters narrow it down, long sections page, and a glyph
 * opens side by side.
 */
export function CompareDialog({ report, currentFamily, onClose, onOpenGlyph, onUse, only }: Props) {
  const [query, setQuery] = useState("");
  const [sections, setSections] = useState<Set<Section>>(new Set(only ? [only] : ["info", "masters", "glyphs", "kerning", "features"]));
  const [kinds, setKinds] = useState<Set<GlyphKind>>(new Set(only === "glyphs" ? ["width"] : ["missing", "structure", "outline", "width"]));
  const [limit, setLimit] = useState<Record<"glyphs" | "kerning", number>>({ glyphs: PAGE, kerning: PAGE });
  const [picked, setPicked] = useState<string | null>(null);
  const [pair, setPair] = useState<{ current: CompareSide | null; other: CompareSide | null } | null>(null);
  const [pairError, setPairError] = useState<string | null>(null);
  const [openFeature, setOpenFeature] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // The picked glyph from both sides.
  useEffect(() => {
    if (!picked) return;
    let live = true;
    backend.compareGlyph(picked).then(
      (p) => { if (live) { setPair({ current: p.current ?? null, other: p.other ?? null }); setPairError(null); } },
      (e) => { if (live) { setPair(null); setPairError(errorMessage(e)); } },
    );
    return () => { live = false; };
  }, [picked]);

  const fonts = report.mode !== "masters";
  const left = fonts ? t("This font") : report.currentLabel;
  const right = fonts ? t("Other font") : report.otherLabel;
  // Another font is only read, so its values can come here but not go there.
  const into: ("left" | "right")[] = fonts ? ["left"] : ["left", "right"];
  // The value taken: the one on the side that isn't written.
  const taken = <T,>(to: "left" | "right", a: T, b: T) => (to === "left" ? b : a);
  const onlyIn = (side?: "current" | "other") =>
    side === "current" ? (fonts ? t("Only in this font") : t("Only in {name}", { name: left }))
      : side === "other" ? (fonts ? t("Only in the other font") : t("Only in {name}", { name: right })) : "";

  const info = report.info.filter((d) => matches(query, d.field, infoLabel(d.field), d.current, d.other));
  const masters = report.masters.filter((m) => matches(query, m.name));
  const glyphs = useMemo(
    () => report.glyphs.filter((g) => matches(query, g.name) && glyphKinds(g).some((k) => kinds.has(k))),
    [report.glyphs, query, kinds],
  );
  const kerning = report.kerning.filter((k) => matches(query, k.left, k.right, k.master));
  const features = (report.features ?? []).filter((f) => matches(query, f.name));
  const kernMasters = new Set(report.kerning.map((k) => k.master)).size > 1;
  const filtered = query.trim() !== "" || kinds.size < 4;

  const toggle = <T,>(set: Set<T>, value: T, update: (s: Set<T>) => void) => {
    const next = new Set(set);
    if (next.has(value)) next.delete(value); else next.add(value);
    update(next);
  };
  const sectionChips: [Section, string, number][] = [
    ["info", t("Font settings"), report.info.length],
    ["masters", t("Masters"), report.masters.length],
    ["glyphs", t("Glyphs"), report.glyphs.length],
    ["kerning", t("Kerning"), report.kerning.length],
    ["features", t("Features"), (report.features ?? []).length],
  ];
  const kindChips: [GlyphKind, string][] = [
    ["missing", t("On one side only")],
    ["structure", t("Paths, points or components")],
    ["outline", t("Outline moved")],
    ["width", t("Width")],
  ];
  const count = (shown: number, total: number) => (shown === total ? `${total}` : `${shown} / ${total}`);

  return (
    <div className="scrim" role="presentation">
      <div className="dialog compare-dialog" role="dialog" aria-modal="true" aria-labelledby="compare-title">
        <header className="dialog-header">
          <h2 id="compare-title" className="k-subtitle">{fonts ? t("Compare Fonts") : t("Compare Masters")}</h2>
          <button type="button" className="icon-btn" aria-label={t("Close")} onClick={onClose}><CloseIcon /></button>
        </header>
        <div className="dialog-body">
          <p className="k-caption muted">
            {fonts
              ? <>{t("Compared with {name}", { name: currentFamily })} · {report.fileName}{report.familyName ? ` (${report.familyName})` : ""}</>
              : t("{a} compared with {b} in {family}", { a: left, b: right, family: report.familyName })}
          </p>
          {report.scale !== undefined && (
            <p className="notice k-caption">{t("The other font has a different units per em: its metrics, widths, outlines and kerning are scaled by {scale} to compare them at this font's size.", { scale: Math.round(report.scale * 10000) / 10000 })}</p>
          )}

          <div className="cmp-filters">
            <label className="search cmp-search">
              <input placeholder={t("Filter by glyph, pair or field")} aria-label={t("Filter by glyph, pair or field")} value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            <fieldset className="row cmp-chips" aria-label={t("Sections")}>
              {sectionChips.map(([key, label, n]) => (
                <button key={key} type="button" className={`chip${sections.has(key) ? " is-on" : ""}`} aria-pressed={sections.has(key)}
                  onClick={() => toggle(sections, key, setSections)}>{label} <span className="muted">{n}</span></button>
              ))}
            </fieldset>
            {sections.has("glyphs") && (
              <fieldset className="row cmp-chips" aria-label={t("Glyph differences")}>
                {kindChips.map(([key, label]) => (
                  <button key={key} type="button" className={`chip${kinds.has(key) ? " is-on" : ""}`} aria-pressed={kinds.has(key)}
                    onClick={() => toggle(kinds, key, setKinds)}>{label}</button>
                ))}
              </fieldset>
            )}
          </div>

          {sections.has("info") && fonts && (
            <section className="cmp-section" aria-labelledby="cmp-info">
              <h3 id="cmp-info" className="k-label">{t("Font settings")} <span className="muted">({count(info.length, report.info.length)})</span></h3>
              {info.length ? <FieldTable rows={info} label={infoLabel} left={left} right={right}
                use={onUse && ((d) => d.field === "unitsPerEm" ? <td>—</td> : <Use into={into} onUse={(to) => onUse({ kind: "info", field: d.field, value: taken(to, d.current, d.other) }, to)} />)} /> : <Empty filtered={report.info.length > 0} />}
            </section>
          )}

          {sections.has("masters") && (
            <section className="cmp-section" aria-labelledby="cmp-masters">
              <h3 id="cmp-masters" className="k-label">{t("Masters")} <span className="muted">({count(masters.length, report.masters.length)})</span></h3>
              {masters.length === 0 && <Empty filtered={report.masters.length > 0} />}
              {masters.map((m) => (
                <div key={m.name} className="cmp-master">
                  <span className="k-label cmp-master-name">{m.name}</span>
                  {m.onlyIn ? <span className="pill pill-group">{onlyIn(m.onlyIn)}</span>
                    : m.metrics.length ? <FieldTable rows={m.metrics} label={metricLabel} left={left} right={right}
                      use={onUse && ((d) => <Use into={into} onUse={(to) => onUse({ kind: "metric", master: m.name, field: d.field, value: Number(taken(to, d.current, d.other)) }, to)} />)} /> : <Empty />}
                </div>
              ))}
            </section>
          )}

          {sections.has("glyphs") && (
            <section className="cmp-section" aria-labelledby="cmp-glyphs">
              <h3 id="cmp-glyphs" className="k-label">{t("Glyphs")} <span className="muted">({count(glyphs.length, report.glyphs.length)})</span></h3>
              {picked && (
                <div className="cmp-pair" aria-live="polite">
                  <div className="row">
                    <span className="k-label">{picked}</span>
                    <span className="spacer" />
                    {onOpenGlyph && pair?.current && (
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => { onOpenGlyph(picked); onClose(); }}>{t("Open glyph")}</button>
                    )}
                    <button type="button" className="icon-btn" aria-label={t("Close")} onClick={() => { setPicked(null); setPair(null); }}><CloseIcon size={14} /></button>
                  </div>
                  {pairError ? <p className="notice notice-danger k-caption">{pairError}</p> : pair && (
                    <div className="cmp-pair-boxes">
                      <GlyphBox side={pair.current} label={left} />
                      <GlyphBox side={pair.other} label={right} />
                    </div>
                  )}
                </div>
              )}
              {glyphs.length === 0 ? <Empty filtered={filtered && report.glyphs.length > 0} /> : (
                <table className="fi-table cmp-table">
                  <thead>
                    <tr>
                      <th rowSpan={2}>{t("Glyph")}</th>
                      <th colSpan={4}>{left}</th>
                      <th colSpan={4}>{right}</th>
                      {onUse && <th rowSpan={2}>{t("Width")}</th>}
                    </tr>
                    <tr>
                      <th className="num">{t("Paths")}</th><th className="num">{t("Points")}</th><th className="num">{t("Components")}</th><th className="num">{t("Width")}</th>
                      <th className="num">{t("Paths")}</th><th className="num">{t("Points")}</th><th className="num">{t("Components")}</th><th className="num">{t("Width")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {glyphs.slice(0, limit.glyphs).map((g) => (
                      <tr key={g.name} className={`cmp-row${picked === g.name ? " is-picked" : ""}`} onClick={() => setPicked(g.name)}
                        title={t("Show side by side")}>
                        <td className="k-label cmp-side">
                          <button type="button" className="link-btn cmp-glyph-link" onClick={(e) => { e.stopPropagation(); setPicked(g.name); }}>{g.name}</button>
                          {g.outline && <span className="pill pill-group cmp-tag">{t("outline")}</span>}
                        </td>
                        {g.onlyIn === "other" ? <td colSpan={4} className="muted">{onlyIn("other")}</td> : (
                          <>
                            <td className="num">{g.paths?.[0]}</td><td className="num">{g.nodes?.[0]}</td><td className="num">{g.components?.[0]}</td><td className="num">{g.width?.[0]}</td>
                          </>
                        )}
                        {g.onlyIn === "current" ? <td colSpan={4} className="muted">{onlyIn("current")}</td> : (
                          <>
                            <td className="num">{g.paths?.[1]}</td><td className="num">{g.nodes?.[1]}</td><td className="num">{g.components?.[1]}</td><td className="num">{g.width?.[1]}</td>
                          </>
                        )}
                        {onUse && (g.width && g.width[0] !== g.width[1]
                          ? <Use into={into} onUse={(to) => onUse({ kind: "width", glyph: g.name, value: taken(to, g.width![0], g.width![1]) }, to)} />
                          : <td>—</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <More shown={Math.min(limit.glyphs, glyphs.length)} total={glyphs.length} onMore={() => setLimit({ ...limit, glyphs: limit.glyphs + PAGE })} />
            </section>
          )}

          {sections.has("kerning") && (
            <section className="cmp-section" aria-labelledby="cmp-kerning">
              <h3 id="cmp-kerning" className="k-label">{t("Kerning")} <span className="muted">({count(kerning.length, report.kerning.length)})</span></h3>
              {kerning.length === 0 ? <Empty filtered={report.kerning.length > 0} /> : (
                <table className="fi-table cmp-table">
                  <thead>
                    <tr>
                      {kernMasters && <th>{t("Master")}</th>}
                      <th>{t("Left")}</th><th>{t("Right")}</th><th className="num">{left}</th><th className="num">{right}</th>{onUse && <th>{t("Copy")}</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {kerning.slice(0, limit.kerning).map((k) => (
                      <tr key={`${k.master}|${k.left}|${k.right}`}>
                        {kernMasters && <td>{k.master}</td>}
                        <td className="cmp-side">{k.left}</td>
                        <td className="cmp-side">{k.right}</td>
                        <td className="num">{k.current ?? "—"}</td>
                        <td className="num">{k.other ?? "—"}</td>
                        {onUse && <Use into={into} onUse={(to) => onUse({ kind: "kerning", master: k.master, left: k.left, right: k.right, direction: k.direction, value: taken(to, k.current, k.other) ?? null }, to)} />}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <More shown={Math.min(limit.kerning, kerning.length)} total={kerning.length} onMore={() => setLimit({ ...limit, kerning: limit.kerning + PAGE })} />
            </section>
          )}

          {sections.has("features") && fonts && (
            <section className="cmp-section" aria-labelledby="cmp-features">
              <h3 id="cmp-features" className="k-label">{t("Features")} <span className="muted">({count(features.length, (report.features ?? []).length)})</span></h3>
              {features.length === 0 ? <Empty filtered={(report.features ?? []).length > 0} /> : features.map((f) => (
                <div key={f.name} className="cmp-master">
                  <button type="button" className="link-btn cmp-feature-head" aria-expanded={openFeature === f.name} onClick={() => setOpenFeature(openFeature === f.name ? null : f.name)}>
                    <span className="cmp-side">{f.name === "prefix" ? t("Prefix (classes and language systems)") : f.name}</span>
                    <span className="k-caption muted">{f.onlyIn ? onlyIn(f.onlyIn) : t("changed")}</span>
                  </button>
                  {openFeature === f.name && (
                    <div className="cmp-code">
                      <div><p className="k-caption muted">{left}</p><pre>{f.current ?? "—"}</pre></div>
                      <div><p className="k-caption muted">{right}</p><pre>{f.other ?? "—"}</pre></div>
                    </div>
                  )}
                </div>
              ))}
            </section>
          )}
        </div>
        <footer className="dialog-footer">
          <span className="spacer" />
          <button type="button" className="btn btn-secondary" onClick={onClose}>{t("Close")}</button>
        </footer>
      </div>
    </div>
  );
}

/** File › Compare Masters…: picks the two masters of the open font to compare. */
export function CompareMastersDialog({ masters, onCompare, onClose }: {
  masters: { id: string; name: string }[];
  onCompare: (a: string, b: string) => void;
  onClose: () => void;
}) {
  const [a, setA] = useState(masters[0]?.id ?? "");
  const [b, setB] = useState(masters[1]?.id ?? masters[0]?.id ?? "");
  return (
    <div className="scrim" role="presentation">
      <dialog open className="dialog dialog-sm dialog-native" aria-modal="true" aria-labelledby="cmpm-title">
      <form onSubmit={(e) => { e.preventDefault(); if (a && b && a !== b) onCompare(a, b); }}>
        <header className="dialog-header">
          <h2 id="cmpm-title" className="k-subtitle">{t("Compare Masters")}</h2>
          <button type="button" className="icon-btn" aria-label={t("Close")} onClick={onClose}><CloseIcon /></button>
        </header>
        <div className="dialog-body">
          <p className="k-caption muted">{t("Lists the glyphs, metrics and kerning that differ between two masters of this font.")}</p>
          <div className="fi-row">
            {([[a, setA, t("Master")], [b, setB, t("Compared with")]] as const).map(([value, set, label]) => (
              <label key={label} className="info-field">
                <span className="k-caption muted">{label}</span>
                <select className="select" value={value} aria-label={label} onChange={(e) => set(e.target.value)}>
                  {masters.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </label>
            ))}
          </div>
          {a === b && <p className="notice notice-danger k-caption">{t("Pick two different masters.")}</p>}
        </div>
        <footer className="dialog-footer">
          <span className="spacer" />
          <button type="button" className="btn btn-secondary" onClick={onClose}>{t("Cancel")}</button>
          <button type="submit" className="btn btn-primary" disabled={!a || a === b}>{t("Compare")}</button>
        </footer>
      </form>
      </dialog>
    </div>
  );
}
