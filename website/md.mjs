/** A small Markdown → HTML renderer for our own documents. All text is escaped; raw HTML is shown, never run. */
export const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const slug = (s) => s.toLowerCase().replace(/<[^>]+>|[`*]/g, "").replace(/&[a-z]+;/g, "").replace(/[^\p{L}\p{N}\s_-]/gu, "").trim().replace(/\s/g, "-");

export function inline(src, link = (h) => h) {
  const keep = [];
  const hold = (h) => `\u0001${keep.push(h) - 1}\u0002`;
  let s = src.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_, _t, c) => hold(`<code>${esc(c.replace(/^ (.+) $/, "$1"))}</code>`));
  s = s.replace(/\\([\\`*_{}[\]()#+.!|<>-])/g, (_, c) => hold(esc(c)));
  s = s.replace(/<br\s*\/?>/g, () => hold("<br>")).replace(/<(https?:[^>\s]+)>/g, (_, u) => hold(`<a href="${esc(u)}">${esc(u)}</a>`));
  s = esc(s);
  const href = (h) => { const u = link(h.replace(/&amp;/g, "&")); return /^(https?:|mailto:|#|\.{0,2}\/|[\w-]+[/.#]|[\w-]+$)/i.test(u) && !/^(javascript|data|vbscript):/i.test(u) ? esc(u) : "#"; };
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g, (_, a, h) => hold(/^assets\/shots\/[\w-]+\.webp$/.test(h) ? `<img class="shot" src="${h}" alt="${a}" loading="lazy">` : `<a href="${href(h)}">${a || "image"}</a>`));
  s = s.replace(/\[((?:[^[\]]|\[[^\]]*\])+)\]\(([^)\s]+)(?:\s[^)]*)?\)/g, (_, t, h) => `${hold(`<a href="${href(h)}">`)}${t}${hold("</a>")}`);
  s = s.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/(^|[^\w*])\*([^*\s][^*]*?)\*(?!\w)/g, "$1<em>$2</em>");
  while (/\u0001\d+\u0002/.test(s)) s = s.replace(/\u0001(\d+)\u0002/g, (_, i) => keep[i]);
  return s;
}

const cells = (l) => l.trim().replace(/^\||\|$/g, "").replace(/\\\|/g, "\u0003").split("|").map((c) => c.trim().replace(/\u0003/g, "\\|"));

/** Splitting on | must ignore pipes inside `code`. */
const row = (l) => cells(l.replace(/`[^`]*`/g, (c) => c.replace(/\\?\|/g, "\u0004"))).map((c) => c.replace(/\u0004/g, "|"));

export function render(md, { link } = {}) {
  const toc = [], ids = new Map();
  const id = (t) => { const b = slug(t) || "section", n = ids.get(b) ?? 0; ids.set(b, n + 1); return n ? `${b}-${n}` : b; };
  const inl = (t) => inline(t, link);
  const block = (lines) => {
    let out = "", i = 0;
    const special = (l) => /^\s*(```|~~~|#{1,6}\s|>|([-*+]|\d+[.)])\s)|^\s*([-*_]\s*){3,}$/.test(l);
    while (i < lines.length) {
      const l = lines[i];
      if (!l.trim()) { i++; continue; }
      let m;
      if ((m = l.match(/^(\s*)(```+|~~~+)\s*([\w+-]*)/))) {
        const body = []; i++;
        while (i < lines.length && !lines[i].trim().startsWith(m[2])) body.push(lines[i++].replace(new RegExp(`^\\s{0,${m[1].length}}`), ""));
        i++; out += `<pre tabindex="0"${m[3] ? ` data-lang="${esc(m[3])}"` : ""}><code>${esc(body.join("\n"))}</code></pre>\n`; continue;
      }
      if ((m = l.match(/^(#{1,6})\s+(.*?)\s*#*$/))) {
        const n = m[1].length, h = inl(m[2]), a = id(m[2].replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")); if (n === 2 || n === 3) toc.push({ n, id: a, text: h.replace(/<[^>]+>/g, "") });
        out += `<h${n} id="${a}">${h}</h${n}>\n`; i++; continue;
      }
      if (/^\s*([-*_]\s*){3,}$/.test(l)) { out += "<hr>\n"; i++; continue; }
      if (/^\s*>/.test(l)) { const q = []; while (i < lines.length && /^\s*>/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, "")); out += `<blockquote>${block(q)}</blockquote>\n`; continue; }
      if (l.includes("|") && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1] ?? "")) {
        const head = row(l); i += 2; let b = "";
        while (i < lines.length && lines[i].includes("|") && lines[i].trim()) { const c = row(lines[i++]); b += `<tr>${head.map((_, k) => `<td>${inl(c[k] ?? "")}</td>`).join("")}</tr>`; }
        const th = head.some(Boolean) ? `<thead><tr>${head.map((c) => `<th scope="col">${inl(c)}</th>`).join("")}</tr></thead>` : "";
        out += `<div class="table" tabindex="0"><table>${th}<tbody>${b}</tbody></table></div>\n`; continue;
      }
      if ((m = l.match(/^(\s*)([-*+]|\d+[.)])\s+/))) {
        const ind = m[1].length, ord = /\d/.test(m[2]), items = [];
        while (i < lines.length) {
          const k = lines[i].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
          if (!k || k[1].length !== ind || /\d/.test(k[2]) !== ord) break;
          const pad = k[0].length - k[3].length, it = [k[3]]; i++;
          while (i < lines.length) {
            const x = lines[i], lead = x.match(/^\s*/)[0].length;
            if (!x.trim()) { const nx = lines.slice(i + 1).find((y) => y.trim()); if (nx && nx.match(/^\s*/)[0].length > ind) { it.push(""); i++; continue; } break; }
            if (lead <= ind && (special(x) || !lines[i - 1].trim())) break;
            it.push(x.slice(Math.min(lead, pad))); i++;
          }
          items.push(it);
          let j = i; while (j < lines.length && !lines[j].trim()) j++;
          const nk = lines[j]?.match(/^(\s*)([-*+]|\d+[.)])\s+/); if (nk && nk[1].length === ind && /\d/.test(nk[2]) === ord) i = j;
        }
        const start = ord ? Number(m[2].replace(/\D/g, "")) : 1;
        out += `<${ord ? `ol${start !== 1 ? ` start="${start}"` : ""}` : "ul"}>${items.map((it) => `<li>${block(it).trim().replace(/^<p>([\s\S]*?)<\/p>/, "$1")}</li>`).join("")}</${ord ? "ol" : "ul"}>\n`; continue;
      }
      const p = [l.trim()]; i++;
      while (i < lines.length && lines[i].trim() && !special(lines[i]) && !(lines[i].includes("|") && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] ?? ""))) p.push(lines[i++].trim());
      out += `<p>${inl(p.join("\n"))}</p>\n`;
    }
    return out;
  };
  return { html: block(md.replace(/\r/g, "").replace(/<!--[\s\S]*?-->/g, "").split("\n")), toc };
}
