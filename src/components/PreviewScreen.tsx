// The one preview (SMO-536): in a tab of the main window and in the preview window.
import { useEffect, useMemo, useRef, useState } from "react";
import { backend, type FeaturesView, type FontInfo, type Location } from "../lib/backend";
import { instancePreviewText } from "../lib/displayGrid";
import { t } from "../lib/i18n";
import { useFace } from "../lib/useFace";
import { useShownVersion } from "../lib/useShownVersion";
import { PREVIEW_BLURS, PREVIEW_SIZES } from "../lib/previewPane";
import { DEFAULT_SCREEN, TEXT_KEY, WATERFALL, loadLongText, loadScreenSettings, saveLongText, saveScreenSettings, type PreviewDirection, type PreviewLayout, type ScreenSettings } from "../lib/previewScreen";
import type { PreviewSource } from "../lib/previewEvents";
import { loadGroups, onSamplesChanged, sampleText } from "../lib/samples";
import { FindBar } from "./FindBar";
import { useZoomKeys, ZOOM_FACTOR, type ZoomStep } from "../lib/useZoomKeys";
import { PreviewLine } from "./PreviewPane";
import { languagesIn } from "./TextView";
import { Segmented } from "./ui/Segmented";
import { Switch } from "./ui/Switch";

const featureName = (tag: string) => ({ liga: t("Ligatures"), smcp: t("Small capitals"), salt: t("Alternates") })[tag] ?? tag;

interface Target { key: string; label?: string; masterId: string; location?: Location; text?: string }

interface BlockProps {
  target: Target;
  settings: ScreenSettings;
  version: number;
  text: string;
  style: React.CSSProperties;
  lang?: string;
  center?: string;
  onOpenGlyph?: (name: string) => void;
  onError: (e: string) => void;
}

/** One style's lines: every size of the waterfall, or one. */
function Block({ target, settings, version, text, style, lang, center, onOpenGlyph, onError, scale }: BlockProps & { scale: number }) {
  const family = useFace(target.masterId, target.location, version, settings.shaping, onError);
  const sizes = settings.layout === "waterfall" ? WATERFALL.map((s) => Math.round(s * scale)) : [settings.size];
  const shown = target.text ?? text;
  return (
    <section className="preview-block" aria-label={target.label ?? t("Preview")}>
      {target.label && <h3 className="k-caption muted">{target.label}</h3>}
      {sizes.map((size) => (
        <div key={size} className="preview-row">
          {settings.layout === "waterfall" && <span className="k-caption muted preview-row-size">{size}</span>}
          {settings.shaping
            ? <div className="preview-row-text" dir={settings.direction === "rtl" ? "rtl" : "ltr"} lang={lang} style={{ ...style, fontFamily: family ? `"${family}"` : undefined, fontSize: size, opacity: family ? 1 : 0 }}>{shown}</div>
            : <div className="preview-row-text" style={style}><PreviewLine text={shown} master={target.masterId} location={target.location} version={version} size={size} onOpenGlyph={onOpenGlyph} center={center} /></div>}
        </div>
      ))}
    </section>
  );
}

/** The long text, editable, set in one style. */
function Paragraph({ target, settings, version, text, onText, area, style, lang, onError }: Omit<BlockProps, "center" | "onOpenGlyph"> & { onText: (text: string) => void; area: React.RefObject<HTMLTextAreaElement | null> }) {
  const family = useFace(target.masterId, target.location, version, true, onError);
  return (
    <textarea ref={area} className={`preview-paragraph${settings.direction === "ttb" ? " is-vertical" : ""}`} value={text} dir={settings.direction === "rtl" ? "rtl" : "ltr"} lang={lang} spellCheck={false}
      aria-label={t("Preview text")} placeholder={t("Type or paste text")} onChange={(e) => onText(e.target.value)}
      style={{ ...style, fontFamily: family ? `"${family}"` : undefined, fontSize: settings.paragraphSize }} />
  );
}

interface Props {
  /** The editor's current text, followed until other text is typed. */
  source: PreviewSource | null;
  masterId: string;
  version: number;
  /** The glyph last edited, for /Placeholder. */
  glyph: string | null;
  /** Opens on the long text (Window › Text Preview). */
  paragraph?: { seq: number };
  /** Text to start with instead of following, such as one glyph's window. */
  startText?: string;
  onOpenGlyph?: (name: string) => void;
  /** A style (instance) was chosen to look at. */
  onStyleShown?: () => void;
  /** Not given inside the preview window itself. */
  onOpenWindow?: () => void;
  /** Extra controls at the end of the bar (the window's pin button). */
  extra?: React.ReactNode;
  /** False while its tab is behind another: it then waits to redraw. */
  visible?: boolean;
}

export function PreviewScreen({ source, masterId, version: latest, glyph, paragraph, startText, onOpenGlyph, onOpenWindow, extra, visible = true, onStyleShown }: Props) {
  // Building the font after every edit is only worth it while the preview is on screen.
  const version = useShownVersion(latest, visible);
  const [settings, setSettings] = useState<ScreenSettings>(() => ({ ...loadScreenSettings(), ...(startText === undefined ? {} : { layout: "one" as const, size: 192, shaping: false }) }));
  const update = (patch: Partial<ScreenSettings>) => setSettings((s) => { const next = { ...s, ...patch }; if (startText === undefined) saveScreenSettings(next); return next; });
  const [asked, setAsked] = useState(0);
  // The waterfall keeps its steps and grows or shrinks as a whole.
  const [scale, setScale] = useState(1);
  if (paragraph && paragraph.seq !== asked) {
    setAsked(paragraph.seq);
    setSettings((s) => ({ ...s, layout: "paragraph" }));
  }

  const [own, setOwn] = useState<string | null>(startText ?? null);
  const [long, setLong] = useState(loadLongText);
  // The tab and the preview window share one long text: each takes the other's changes.
  useEffect(() => {
    const changed = (e: StorageEvent) => { if (e.key === TEXT_KEY) setLong(loadLongText()); };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, []);
  const writeLong = (next: string) => { setLong(next); saveLongText(next); };
  const [searching, setSearching] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);

  const [groups, setGroups] = useState(loadGroups);
  useEffect(() => onSamplesChanged(() => setGroups(loadGroups())), []);
  const [info, setInfo] = useState<FontInfo | null>(null);
  const [features, setFeatures] = useState<FeaturesView | null>(null);
  const [chars, setChars] = useState<ReadonlyMap<string, string>>(new Map());
  const [names, setNames] = useState<ReadonlySet<string>>(new Set());
  const [skipped, setSkipped] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    backend.fontInfo().then((x) => { if (live) setInfo(x); }, () => { if (live) setInfo(null); });
    backend.features().then((x) => { if (live) setFeatures(x); }, () => { if (live) setFeatures(null); });
    backend.fontView(masterId || undefined).then((v) => { if (!live) return; setChars(new Map(v.glyphs.flatMap((g) => (g.character ? [[g.name, g.character] as const] : [])))); setNames(new Set(v.glyphs.map((g) => g.name))); }, () => {});
    return () => { live = false; };
  }, [masterId, version]);

  // "" the master being edited, "m:<id>" a master, "i:<name>" an instance, "all" every instance.
  const [styleId, setStyleId] = useState("");
  const [language, setLanguage] = useState("");
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const [error, setError] = useState("");
  const [sent, setSent] = useState("");
  // Instances left out of "All instances".
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [centered, setCentered] = useState(false);
  // What is being typed in the size field, which may not be a size yet.
  const [sizeDraft, setSizeDraft] = useState<string | null>(null);

  const long_ = settings.layout === "paragraph";
  const zoomRef = useZoomKeys((step: ZoomStep) => {
    setSizeDraft(null);
    if (settings.layout === "waterfall") return setScale((s) => (step ? Math.min(4, Math.max(0.5, s * ZOOM_FACTOR ** step)) : 1));
    const key = long_ ? "paragraphSize" : "size";
    update({ [key]: step ? Math.round(Math.min(400, Math.max(6, settings[key] * ZOOM_FACTOR ** step))) : DEFAULT_SCREEN[key] });
  }, { enabled: visible });
  const tags = useMemo(() => (features ? [...new Set([...features.available, ...features.handwritten])].filter((tag) => tag !== "kern").sort() : []), [features]);
  const featureOn = (tag: string) => overrides[tag] ?? (tag !== "aalt" && !!(features?.automatic.includes(tag) || features?.handwritten.includes(tag)));

  const edited = masterId || info?.masters[0]?.id || "";
  const instances = info?.instances ?? [];
  const master = styleId.startsWith("m:") ? info?.masters.find((m) => m.id === styleId.slice(2))?.id : undefined;
  const instance = styleId.startsWith("i:") ? instances.find((i) => i.name === styleId.slice(2)) : undefined;
  const one: Target = { key: "one", masterId: master ?? edited, location: instance?.location };
  const targets: Target[] = styleId === "all" && instances.length
    ? instances.filter((i) => !hidden.has(i.name)).map((i, n) => ({ key: `${n}:${i.name}`, label: i.name, masterId: edited, location: i.location, text: instancePreviewText(i.customParameters) ?? undefined }))
    : [one];

  const raw = own ?? (source?.text.trim() ? source.text : groups[0]?.strings[0] ?? "");
  const named = raw.replace(/\/Placeholder(?![\w.-])/g, glyph ? `/${glyph} ` : "");
  // Glyphs that no character types, such as a small capital: real shaping can't show them.
  const untypable = (line: string) => [...new Set([...line.matchAll(/\/([A-Za-z0-9_.-]+)/g)].map((m) => m[1]))].filter((n) => names.has(n) && !chars.has(n));
  const drawnOnly = long_ ? [] : untypable(named);
  const shaping = long_ || (settings.shaping && !drawnOnly.length);
  // Real shaping reads characters; drawing glyphs reads /names.
  const shown = shaping ? sampleText(raw, chars, glyph) : named.replaceAll("\\n", "\n");
  const style: React.CSSProperties = shaping ? {
    fontKerning: settings.kerning ? "normal" : "none",
    fontFeatureSettings: [`"kern" ${settings.kerning ? 1 : 0}`, ...Object.entries(overrides).map(([tag, on]) => `"${tag}" ${on ? 1 : 0}`)].join(", "),
    letterSpacing: `${settings.spacing / 1000}em`,
    writingMode: settings.direction === "ttb" ? "vertical-rl" : undefined,
  } : {};
  const stage: React.CSSProperties = { transform: settings.flip ? "scaleX(-1)" : undefined, filter: settings.blur ? `blur(${settings.blur}px)` : undefined };

  const addSample = (value: string) => {
    if (!long_) return setOwn(value);
    const [g, s] = value.startsWith("group:") ? [groups[Number(value.slice(6))], null] : [null, value];
    const picked = g ? g.strings : [s!];
    setSkipped(untypable(picked.join(" ")));
    const lines = picked.map((x) => sampleText(x, chars, glyph)).join("\n");
    writeLong(long ? `${long}\n${lines}` : lines);
  };

  return (
    <div className="preview-screen" ref={zoomRef} role="presentation" onKeyDown={(e) => {
      if (long_ && e.ctrlKey && !e.altKey && e.key.toLowerCase() === "f") { e.preventDefault(); e.stopPropagation(); setSearching(true); }
      if (e.key === "Escape" && searching) setSearching(false);
    }}>
      <div className="preview-bar">
        {!long_ && (
          <label className="preview-text">
            <span className="k-caption muted">{t("Text")}</span>
            <input className="text-input" list="preview-texts" value={raw.replaceAll("\n", "\\n")} dir="auto" spellCheck={false} aria-label={t("Preview text")} placeholder={t("Type text, or /glyphname")} onChange={(e) => setOwn(e.target.value)} />
          </label>
        )}
        {!long_ && own !== null && startText === undefined && <button type="button" className="link-btn" onClick={() => setOwn(null)}>{t("Follow the editor")}</button>}
        <select className="select is-button" aria-label={t("Insert sample strings")} value="" onChange={(e) => e.target.value && addSample(e.target.value)}>
          <option value="">{t("Samples…")}</option>
          {groups.map((g, i) => (
            <optgroup key={i} label={g.name}>
              {long_ && <option value={`group:${i}`}>{t("All of {name}", { name: g.name })}</option>}
              {g.strings.map((s, n) => <option key={n} value={s}>{s}</option>)}
            </optgroup>
          ))}
        </select>
        <Segmented<PreviewLayout> label={t("Preview layout")} value={settings.layout} onChange={(layout) => update({ layout })}
          options={[{ value: "waterfall", label: t("Waterfall") }, { value: "one", label: t("One size") }, { value: "paragraph", label: t("Paragraph") }]} />
        {settings.layout !== "waterfall" && (
          <input className="metric-input preview-size" type="number" min={6} max={400} list="preview-sizes" aria-label={t("Preview size")}
            value={sizeDraft ?? (long_ ? settings.paragraphSize : settings.size)} onBlur={() => setSizeDraft(null)}
            onChange={(e) => {
              setSizeDraft(e.target.value);
              const n = Number(e.target.value);
              if (n >= 6 && n <= 400) update(long_ ? { paragraphSize: n } : { size: n });
            }} />
        )}
        <datalist id="preview-texts">{groups.flatMap((g) => g.strings).slice(0, 40).map((sample, i) => <option key={i} value={sample}>{sample}</option>)}</datalist>
        <datalist id="preview-sizes">{[12, 14, 18, ...PREVIEW_SIZES].map((n) => <option key={n} value={n}>{n}</option>)}</datalist>
        {long_ && <button type="button" className={`btn btn-secondary btn-sm${searching ? " is-on" : ""}`} aria-pressed={searching} aria-keyshortcuts="Control+F" onClick={() => setSearching(!searching)}>{t("Find")}</button>}
        <span className="spacer" />
        <Switch label={t("Kerning")} checked={settings.kerning} disabled={!shaping} onChange={(kerning) => update({ kerning })} />
        <Switch label={t("Dark")} checked={settings.dark} onChange={(dark) => update({ dark })} />
        <button type="button" className={`btn btn-secondary btn-sm${settings.flip ? " is-on" : ""}`} aria-pressed={settings.flip} title={t("Mirror the preview left to right")} onClick={() => update({ flip: !settings.flip })}>{t("Flip")}</button>
        <button type="button" className={`btn btn-secondary btn-sm${settings.blur ? " is-on" : ""}`} aria-pressed={settings.blur > 0} onClick={() => update({ blur: settings.blur ? 0 : 2 })}>{t("Blur")}</button>
        {settings.blur > 0 && (
          <select className="select" aria-label={t("Blur strength")} value={settings.blur} onChange={(e) => update({ blur: Number(e.target.value) })}>
            {PREVIEW_BLURS.filter((b) => b > 0).map((b) => <option key={b} value={b}>{t("Blur {n} px", { n: b })}</option>)}
          </select>
        )}
        {onOpenWindow && <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenWindow} title={t("Show the preview in its own window, for example on a second display")}>{t("Open in Window")}</button>}
        {extra}
      </div>
      {long_ && searching && <FindBar text={long} onText={writeLong} area={area} />}
      {drawnOnly.length > 0 && <output className="notice k-caption">{t("Shown as drawn: no character types {names}.", { names: drawnOnly.join(", ") })}</output>}
      {long_ && skipped.length > 0 && <output className="notice k-caption">{t("Left out of the text: no character types {names}.", { names: skipped.join(", ") })}</output>}
      <div className="preview-columns">
        <div className={`preview-stage${settings.dark ? " is-inverted" : ""}`}>
          {error && <p className="k-caption proof-error" role="alert">{error}</p>}
          {!info ? <p className="k-caption muted">{t("Open a font in the main window to preview text in it.")}</p> : long_ ? (
            <Paragraph target={one} settings={settings} version={version} text={long} onText={writeLong} area={area} style={{ ...style, ...stage }} lang={language || undefined} onError={setError} />
          ) : (
            <div style={stage}>
              {targets.map((target) => <Block key={target.key} target={target} settings={{ ...settings, shaping }} version={version} text={shown} style={style} lang={language || undefined} center={centered ? glyph ?? undefined : undefined} onOpenGlyph={onOpenGlyph} onError={setError} scale={scale} />)}
            </div>
          )}
        </div>
        <aside className="preview-options" aria-label={t("Preview options")}>
          <section>
            <h3 className="k-body-strong">{t("Style")}</h3>
            <select className="select" aria-label={t("Style")} value={styleId} onChange={(e) => { setStyleId(e.target.value); if (e.target.value === "all" || e.target.value.startsWith("i:")) onStyleShown?.(); }}>
              <option value="">{t("Master being edited")}</option>
              <optgroup label={t("Masters")}>{info?.masters.map((m) => <option key={m.id} value={`m:${m.id}`}>{m.name}</option>)}</optgroup>
              {instances.length > 0 && <optgroup label={t("Instances")}>{instances.map((i) => <option key={i.name} value={`i:${i.name}`}>{i.name}</option>)}</optgroup>}
              {instances.length > 0 && !long_ && <option value="all">{t("All instances")}</option>}
            </select>
            {styleId === "all" && !long_ && instances.map((i) => (
              <Switch key={i.name} label={i.name} checked={!hidden.has(i.name)} onChange={() => setHidden((h) => { const next = new Set(h); if (!next.delete(i.name)) next.add(i.name); return next; })} />
            ))}
          </section>
          <section>
            <h3 className="k-body-strong">{t("OpenType features")}</h3>
            {tags.length === 0 && <p className="k-caption muted">{t("No features in this font yet. Add them in Font settings.")}</p>}
            {tags.map((tag) => <Switch key={tag} label={featureName(tag)} checked={featureOn(tag)} disabled={!shaping} onChange={(on) => setOverrides((o) => ({ ...o, [tag]: on }))} />)}
          </section>
          <section>
            <h3 className="k-body-strong">{t("Text")}</h3>
            {features && languagesIn(features).length > 0 && (
              <label className="info-field">
                <span className="k-caption muted">{t("Language")}</span>
                <select className="select" aria-label={t("Language")} value={language} disabled={!shaping} onChange={(e) => setLanguage(e.target.value)}>
                  <option value="">{t("Default")}</option>
                  {languagesIn(features).map((tag) => <option key={tag} value={tag}>{tag}</option>)}
                </select>
              </label>
            )}
            <Segmented<PreviewDirection> label={t("Direction")} value={settings.direction} disabled={!shaping} onChange={(direction) => update({ direction })}
              options={[{ value: "ltr", label: "→", title: t("Left to right") }, { value: "rtl", label: "←", title: t("Right to left") }, { value: "ttb", label: "↓", title: t("Vertical") }]} />
            <label className="info-field">
              <span className="k-caption muted">{t("Letter spacing")}</span>
              <input className="metric-input" type="number" step={10} min={-1000} max={1000} value={settings.spacing} disabled={!shaping} onChange={(e) => update({ spacing: Math.max(-1000, Math.min(1000, Number(e.target.value) || 0)) })} />
            </label>
          </section>
          <section>
            <h3 className="k-body-strong">{t("Shape preview")}</h3>
            <p className="k-caption muted">{t("See accents and Arabic joining as apps do.")}</p>
            <Switch label={t("Use real shaping")} checked={shaping} disabled={long_ || drawnOnly.length > 0} onChange={(on) => update({ shaping: on })} />
            {!shaping && <p className="k-caption muted">{t("The glyphs as drawn. Double-click one to open it.")}</p>}
            {!shaping && glyph && <Switch label={t("Center glyph")} checked={centered} onChange={setCentered} hint={t("Keep the glyph being edited in the middle")} />}
          </section>
          <section>
            <h3 className="k-body-strong">{t("Try in another app")}</h3>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => backend.testInstall().then((r) => setSent(t("Loaded for this session: {styles}", { styles: r.installed.join(", ") })), (e) => setSent(String(e)))}>{t("Send to Figma or Office…")}</button>
            {sent && <output className="k-caption muted">{sent}</output>}
          </section>
        </aside>
      </div>
    </div>
  );
}
