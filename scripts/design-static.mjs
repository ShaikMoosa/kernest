// An artboard from the design canvas is plain HTML with inline styles inside <x-dc>.
// This turns one into a page that draws without the canvas's own runtime.
export function staticHtml(source, logoUrl, appCss = "") {
  const start = source.indexOf("<x-dc>");
  const end = source.lastIndexOf("</x-dc>");
  if (start < 0 || end < start) throw new Error("Not an artboard: no <x-dc> element.");
  const body = source.slice(start + "<x-dc>".length, end)
    .replace(/<\/?helmet>/g, "")
    .replace(/src="\/_blob\/[^"]*"/g, `src="${logoUrl}"`);
  // A drawing made from the app's own markup links the app's stylesheet, which lives on the canvas.
  const linked = /<link[^>]+rel="stylesheet"/.test(source.slice(0, start));
  return `<!doctype html><meta charset="utf-8">${linked ? `<style>${appCss}</style>` : ""}${body}`;
}
