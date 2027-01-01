// An artboard from the design canvas is plain HTML with inline styles inside <x-dc>.
// This turns one into a page that draws without the canvas's own runtime.
export function staticHtml(source, logoUrl) {
  const start = source.indexOf("<x-dc>");
  const end = source.lastIndexOf("</x-dc>");
  if (start < 0 || end < start) throw new Error("Not an artboard: no <x-dc> element.");
  const body = source.slice(start + "<x-dc>".length, end)
    .replace(/<\/?helmet>/g, "")
    .replace(/src="\/_blob\/[^"]*"/g, `src="${logoUrl}"`);
  return `<!doctype html><meta charset="utf-8">${body}`;
}
