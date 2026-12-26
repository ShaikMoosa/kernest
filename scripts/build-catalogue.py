"""Zips each plug-in under plugins/ and writes plugins/catalogue.json.

Run from the repository root after changing anything under plugins/src or
plugins/scripts:  python scripts/build-catalogue.py
"""
import hashlib
import io
import json
import pathlib
import zipfile

ROOT = pathlib.Path("plugins")


def pack(folder):
    """The folder's files as a zip that is the same every time it is built."""
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w", zipfile.ZIP_DEFLATED) as out:
        for path in sorted(p for p in folder.rglob("*") if p.is_file()):
            entry = zipfile.ZipInfo(path.relative_to(folder).as_posix(), (2026, 1, 1, 0, 0, 0))
            entry.compress_type = zipfile.ZIP_DEFLATED
            out.writestr(entry, path.read_bytes().replace(b"\r\n", b"\n"))
    return data.getvalue()


def add(entries, folder, **fields):
    name = fields["name"].lower().replace(" ", "-") + ".zip"
    blob = pack(folder)
    (ROOT / "packages" / name).write_bytes(blob)
    entries.append({**fields, "url": "packages/" + name, "sha256": hashlib.sha256(blob).hexdigest()})


def main():
    (ROOT / "packages").mkdir(exist_ok=True)
    entries = []
    for folder in sorted((ROOT / "src").iterdir()):
        m = json.loads((folder / "plugin.json").read_text(encoding="utf-8"))
        add(entries, folder, name=m["name"], kind="plugin", type=m["type"], version=m["version"],
            description=m["description"], minKernest=m["minKernest"])
    for folder in sorted((ROOT / "scripts").iterdir()):
        add(entries, folder, name=folder.name, kind="script", version="1.0",
            description="Prints the advance widths the font uses, and how often.", minKernest="2.25")
    entries.append({"name": "fontTools", "kind": "module", "description": "Python library for reading and writing font files."})
    entries.append({"name": "numpy", "kind": "module", "description": "Python library for fast number work, used by many scripts."})
    text = json.dumps({"plugins": entries}, indent=2) + "\n"
    (ROOT / "catalogue.json").write_text(text, encoding="utf-8", newline="\n")
    print(f"{len(entries)} entries")


main()
