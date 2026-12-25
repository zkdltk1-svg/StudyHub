/**
 * Safe lightweight Markdown renderer & textbook viewer utilities (zero external deps).
 */

export function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderInline(text) {
  let out = escapeHtml(text);
  out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  return out;
}

export function renderMarkdown(markdown) {
  const lines = String(markdown ?? "").replace(/\r\n/g, "\n").split("\n");
  const html = [];
  let inList = false;
  let inTable = false;

  const closeList = () => {
    if (inList) {
      html.push("</ul>");
      inList = false;
    }
  };
  const closeTable = () => {
    if (inTable) {
      html.push("</tbody></table>");
      inTable = false;
    }
  };

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const line = raw.trim();

    if (!line) {
      closeList();
      closeTable();
      continue;
    }

    if (line.startsWith("|") && line.endsWith("|")) {
      closeList();
      const cells = line
        .slice(1, -1)
        .split("|")
        .map((c) => c.trim());
      const isSeparator = cells.every((c) => /^:?-{2,}:?$/.test(c));
      if (isSeparator) continue;
      if (!inTable) {
        const nextLine = (lines[i + 1] || "").trim();
        const hasSep = nextLine.startsWith("|") && nextLine.includes("---");
        html.push("<table>");
        if (hasSep) {
          html.push(
            `<thead><tr>${cells.map((c) => `<th>${renderInline(c)}</th>`).join("")}</tr></thead><tbody>`
          );
          inTable = true;
          continue;
        }
        html.push("<tbody>");
        inTable = true;
      }
      html.push(`<tr>${cells.map((c) => `<td>${renderInline(c)}</td>`).join("")}</tr>`);
      continue;
    }

    closeTable();

    if (line.startsWith("### ")) {
      closeList();
      html.push(`<h3>${renderInline(line.slice(4))}</h3>`);
    } else if (line.startsWith("## ")) {
      closeList();
      html.push(`<h2>${renderInline(line.slice(3))}</h2>`);
    } else if (line.startsWith("# ")) {
      closeList();
      html.push(`<h2>${renderInline(line.slice(2))}</h2>`);
    } else if (line.startsWith("> ")) {
      closeList();
      html.push(`<blockquote>${renderInline(line.slice(2))}</blockquote>`);
    } else if (/^[-*]\s+/.test(line)) {
      if (!inList) {
        html.push("<ul>");
        inList = true;
      }
      html.push(`<li>${renderInline(line.replace(/^[-*]\s+/, ""))}</li>`);
    } else {
      closeList();
      html.push(`<p>${renderInline(line)}</p>`);
    }
  }

  closeList();
  closeTable();
  return html.join("\n");
}

export function filterTextbooks(textbooks, { subject = "ALL", query = "" } = {}) {
  const q = query.trim().toLowerCase();
  return [...textbooks]
    .filter((tb) => {
      if (subject !== "ALL" && tb.subject !== subject) return false;
      if (!q) return true;
      const haystack = `${tb.subject} ${tb.title} ${tb.content} ${(tb.tags || []).join(" ")} ${tb.notes || ""}`.toLowerCase();
      return haystack.includes(q);
    })
    .sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
}
