// "Your font is ready" (SMO-540): what an export wrote and what to do with it, with the
// written font itself shown at real sizes.
import { useEffect, useRef, useState } from "react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { backend, errorMessage, isTauri, type ExportedFile } from "../lib/backend";
import { t, tn, translateMessage } from "../lib/i18n";
import { kb } from "../lib/useExport";
import { webCss, type WebFace } from "../lib/webCss";
import { FolderIcon } from "./Icons";

const SIZES = [12, 16, 24, 48, 72];
const PANGRAM = "The quick brown fox jumps over the lazy dog 0123456789";

/** Text the font can set: its sample text, a pangram, or failing those its letters. */
function sampleText(drawn: Set<string>, own: string): string {
  const covered = (text: string) => [...text].every((c) => c === " " || drawn.has(c));
  if (own && covered(own)) return own;
  if (covered(PANGRAM)) return PANGRAM;
  const letters = [...drawn].filter((c) => /[\p{L}\p{N}]/u.test(c));
  return (letters.length ? letters : [...drawn]).slice(0, 40).join("");
}

interface Props {
  familyName: string;
  sampleOwn: string;
  folder: string;
  /** The fonts the export wrote. */
  files: ExportedFile[];
  /** Those among them that belong to this font, when every open font was exported. */
  ownFiles: ExportedFile[];
  /** Those among them that a browser page of this font can show. */
  webFiles: ExportedFile[];
  /** How many source files were written beside them. */
  sources: number;
  masterId: string;
  busy: boolean;
  error: string | null;
  note: string | null;
  warnings: string[];
  onInstall: () => void;
  onTestInstall: () => void;
  onTestPage: () => void;
  onCheck: () => void;
  onError: (message: string) => void;
  onBack: () => void;
}

export function ReadyScreen({ familyName, sampleOwn, folder, files, ownFiles, webFiles, sources, masterId, busy, error, note, warnings, onInstall, onTestInstall, onTestPage, onCheck, onError, onBack }: Props) {
  const [css, setCss] = useState("");
  const [copied, setCopied] = useState(false);
  const [dark, setDark] = useState(false);
  const [face, setFace] = useState("");
  const [text, setText] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);

  useEffect(() => {
    let live = true;
    const web = files.filter((f) => f.format === "woff2" || f.format === "woff");
    const root = folder.replace(/\\/g, "/").replace(/\/+$/, "");
    backend.exportedFaces(web.map((f) => f.path)).then((faces) => {
      if (!live) return;
      const list: WebFace[] = faces.map((found, i) => ({ ...found, family: found.family || familyName, file: web[i].path.replace(/\\/g, "/").slice(root.length + 1) }));
      setCss(webCss(list));
    }, (e) => { if (live) onError(errorMessage(e)); });
    return () => { live = false; };
  }, [files, folder, familyName]); // eslint-disable-line react-hooks/exhaustive-deps

  // The written file itself, not the drawing: an upright static one where there is one.
  useEffect(() => {
    if (!isTauri) return;
    let live = true;
    let added: FontFace | null = null;
    const rank = (f: ExportedFile) => (f.kind === "static" ? 0 : 4) + (/italic|oblique/i.test(f.style) ? 2 : 0) + (/^regular$/i.test(f.style) ? 0 : 1);
    // Another open font's file must not stand under this one's name.
    const file = [...ownFiles].sort((a, b) => rank(a) - rank(b))[0];
    if (!file) return;
    const name = `kernest-ready-${Date.now()}`;
    backend.readFontFile(file.path).then((bytes) => new FontFace(name, bytes).load()).then((loaded) => {
      if (!live) return;
      added = loaded;
      document.fonts.add(loaded);
      setFace(name);
    }, (e) => { if (live) onError(errorMessage(e)); });
    return () => { live = false; if (added) document.fonts.delete(added); };
  }, [ownFiles]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let live = true;
    backend.fontView(masterId || undefined).then((v) => {
      if (live) setText(sampleText(new Set(v.glyphs.flatMap((g) => (g.character && g.lsb !== null ? [g.character] : []))), sampleOwn.trim()));
    }, () => {});
    return () => { live = false; };
  }, [masterId, sampleOwn]);

  const total = files.reduce((sum, f) => sum + f.bytes, 0);
  const copy = () => navigator.clipboard.writeText(css).then(() => setCopied(true), (e) => onError(errorMessage(e)));

  return (
    <div className="export-screen rdy">
      <header className="rdy-head">
        <span className="rdy-tick" aria-hidden="true">✓</span>
        <div>
          <h2 ref={heading} tabIndex={-1} className="k-subtitle">{t("Your font is ready")}</h2>
          <p className="k-caption muted">{tn(files.length, "{n} file", "{n} files")} · <bdi>{kb(total)}</bdi>{sources > 0 && <> · {tn(sources, "{n} source file", "{n} source files")}</>} · <bdi>{folder}</bdi></p>
        </div>
        <span className="spacer" />
        <button type="button" className="btn btn-secondary" onClick={onBack}>{t("Back to Export")}</button>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={onCheck}>{t("Check font")}</button>
        <button type="button" className="btn btn-secondary" disabled={!isTauri} onClick={() => { revealItemInDir(files[0].path).catch((e) => onError(errorMessage(e))); }}><FolderIcon size={14} /> {t("Show folder")}</button>
        <button type="button" className="btn btn-primary" disabled={busy || !isTauri} onClick={onInstall}>{t("Install for me")}</button>
      </header>

      {busy && <progress className="busy-bar" aria-label={t("Working…")} />}
      {error && <p className="notice notice-danger k-label" role="alert">{error}</p>}
      {note && <output className="notice k-label">{note}</output>}
      {warnings.map((w) => <p key={w} className="notice notice-warning k-label">{translateMessage(w)}</p>)}

      <div className="rdy-cards">
        <section className="exs-card" aria-labelledby="rdy-apps">
          <h3 id="rdy-apps" className="k-body-strong">{t("Figma and Office")}</h3>
          <p className="k-body">{t("Install it, then choose {name} in the font menu.", { name: familyName })}</p>
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy || !isTauri} title={t("Builds static TTFs and loads them until Kernest quits")} onClick={onTestInstall}>{t("Install for testing")}</button>
        </section>
        <section className="exs-card" aria-labelledby="rdy-browser">
          <h3 id="rdy-browser" className="k-body-strong">{t("Browser")}</h3>
          <p className="k-body">{t("Opens a page with several sizes and your own text.")}</p>
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy || !isTauri} onClick={onTestPage}>{t("Open test page")}</button>
        </section>
        <section className="exs-card" aria-labelledby="rdy-web">
          <h3 id="rdy-web" className="k-body-strong">{t("Website code")}</h3>
          {webFiles.length || css ? (
            <>
              <textarea className="rdy-css" dir="ltr" readOnly aria-labelledby="rdy-web" value={css} spellCheck={false} />
              <button type="button" className="btn btn-secondary btn-sm" disabled={!css} onClick={copy}>{copied ? t("Copied") : t("Copy code")}</button>
            </>
          ) : (
            <p className="k-body">{t("Choose “On a website” and export again to get web fonts and their code.")}</p>
          )}
        </section>
      </div>

      <section className="exs-card rdy-sizes" aria-labelledby="rdy-sizes">
        <div className="exs-card-head">
          <h3 id="rdy-sizes" className="k-body-strong">{t("How it looks at real sizes")}</h3>
          <div className="row" role="group" aria-label={t("Background")}>
            <button type="button" className="btn btn-secondary btn-sm" aria-pressed={!dark} onClick={() => setDark(false)}>{t("Light")}</button>
            <button type="button" className="btn btn-secondary btn-sm" aria-pressed={dark} onClick={() => setDark(true)}>{t("Dark")}</button>
          </div>
        </div>
        <div className={`rdy-paper${dark ? " is-dark" : ""}`} style={{ fontFamily: face ? `"${face}"` : undefined, visibility: face ? "visible" : "hidden" }}>
          {SIZES.map((size) => (
            <div key={size} className="rdy-line">
              <span className="rdy-size" aria-hidden="true">{size}</span>
              <span dir="auto" style={{ fontSize: size }}>{text}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
