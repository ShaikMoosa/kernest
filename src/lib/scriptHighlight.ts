// The script editor's colouring (SMO-542): enough of Python to read by.

export interface Piece {
  text: string;
  kind?: "comment" | "string" | "keyword" | "number";
}

const TOKEN = /(#.*)|("""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?)|\b(and|as|assert|async|await|break|class|continue|def|del|elif|else|except|False|finally|for|from|global|if|import|in|is|lambda|None|nonlocal|not|or|pass|raise|return|True|try|while|with|yield)\b|\b(\d+(?:\.\d+)?)\b/g;

export function highlight(code: string): Piece[] {
  const out: Piece[] = [];
  let at = 0;
  for (const m of code.matchAll(TOKEN)) {
    if (m.index > at) out.push({ text: code.slice(at, m.index) });
    out.push({ text: m[0], kind: m[1] ? "comment" : m[2] ? "string" : m[3] ? "keyword" : "number" });
    at = m.index + m[0].length;
  }
  if (at < code.length) out.push({ text: code.slice(at) });
  return out;
}
