import { useEffect, useRef, useState } from "react";
import { backend, errorMessage, type PluginInfo, type PluginParams } from "../lib/backend";
import { t, translateMessage } from "../lib/i18n";

interface Props {
  plugins: PluginInfo[];
  glyph: string;
  masterId: string;
  /** Changes with every edit of the glyph, so a palette shows what is there now. */
  version: number;
  active: boolean;
  onApply: (name: string, params: PluginParams, glyph: string, masterId: string) => Promise<void>;
}

const defaults = (p: PluginInfo): PluginParams => Object.fromEntries(p.parameters.map((x) => [x.name, x.default]));

/** One palette plug-in: what it prints for the glyph, its settings and Apply (SMO-476). */
function Palette({ plugin, glyph, masterId, version, active, onApply }: Omit<Props, "plugins"> & { plugin: PluginInfo }) {
  const [values, setValues] = useState<PluginParams>(() => defaults(plugin));
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(true);
  const seq = useRef(0);

  useEffect(() => {
    if (!active || !open) return;
    const id = ++seq.current;
    const timer = setTimeout(() => {
      backend.palettePreview(plugin.name, glyph, masterId, { ...defaults(plugin), apply: false }).then(
        (r) => { if (id === seq.current) setText(r.error ? translateMessage(r.error) : r.output.map((l) => l.text).join("\n").trim()); },
        (e) => { if (id === seq.current) setText(translateMessage(errorMessage(e))); },
      );
    }, 300);
    return () => clearTimeout(timer);
  }, [plugin, glyph, masterId, version, active, open]);

  const apply = async () => {
    setBusy(true);
    try {
      await onApply(plugin.name, { ...values, apply: true }, glyph, masterId);
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="inspector-section plugin-palette" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="inspector-title">{plugin.name}</summary>
      {text && <output className="plugin-palette-text k-code">{text}</output>}
      {plugin.parameters.length > 0 && (
        <form onSubmit={(e) => { e.preventDefault(); void apply(); }}>
          {plugin.parameters.map((p) => p.type === "boolean" ? (
            <label key={p.name} className="check-row">
              <input type="checkbox" checked={Boolean(values[p.name])} onChange={(e) => setValues({ ...values, [p.name]: e.target.checked })} />
              <span className="k-label">{p.label || p.name}</span>
            </label>
          ) : (
            <label key={p.name} className="field">
              <span className="k-caption muted">{p.label || p.name}</span>
              <input className="text-input" type={p.type === "number" ? "number" : "text"} step="any" min={p.min} max={p.max} value={String(values[p.name] ?? "")}
                onChange={(e) => setValues({ ...values, [p.name]: p.type === "number" && e.target.value !== "" ? Number(e.target.value) : e.target.value })} />
            </label>
          ))}
          <button type="submit" className="btn btn-secondary btn-sm" disabled={busy}>{t("Apply")}</button>
        </form>
      )}
    </details>
  );
}

export function PluginPalettes({ plugins, ...rest }: Props) {
  return <>{plugins.map((p) => <Palette key={p.id} plugin={p} {...rest} />)}</>;
}
