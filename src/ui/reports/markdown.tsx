// V1.3.11: a tiny safe markdown renderer for the subset Round Reports use. It builds React elements only (text is
// never put in innerHTML), so report text can't inject markup. Links (note links and web links) show as plain text.
import type { ReactNode } from 'react';

const INLINE = /\*\*([^*]+)\*\*|`([^`]+)`|\[\[([^\]|]+)(?:\|([^\]]+))?\]\]|\[([^\]]+)\]\(([^)]*)\)/g;

/** Bold, inline code and links; everything else is plain text. */
export function inline(text: string, key = 'i'): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0, n = 0, m: RegExpExecArray | null;
  INLINE.lastIndex = 0;
  while ((m = INLINE.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const k = `${key}${n++}`;
    if (m[1] !== undefined) out.push(<strong key={k}>{m[1]}</strong>);
    else if (m[2] !== undefined) out.push(<code key={k} className="rp-code">{m[2]}</code>);
    else if (m[3] !== undefined) out.push(<span key={k}>{m[4] || m[3]}</span>);
    else out.push(<span key={k}>{m[5]}</span>);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
const isRule = (l: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);

/** Report markdown without its frontmatter, as React nodes. */
export function renderMarkdown(src: string): ReactNode[] {
  const lines = src.replace(/\r\n?/g, '\n').replace(/^---\n[\s\S]*?\n---\n?/, '').split('\n');
  const out: ReactNode[] = [];
  let i = 0, k = 0;
  while (i < lines.length) {
    const l = lines[i];
    const key = `b${k++}`;
    if (!l.trim()) { i++; continue; }
    if (/^```/.test(l)) {
      const buf: string[] = [];
      for (i++; i < lines.length && !/^```/.test(lines[i]); i++) buf.push(lines[i]);
      i++;
      out.push(<pre key={key} className="rp-pre">{buf.join('\n')}</pre>);
      continue;
    }
    const h = l.match(/^(#{1,6})\s+(.*)$/);
    if (h) { out.push(<div key={key} className={`rp-h rp-h${Math.min(h[1].length, 4)}`}>{inline(h[2], key)}</div>); i++; continue; }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(l)) { out.push(<hr key={key} className="rp-hr" />); i++; continue; }
    if (/^\s*\|/.test(l) && i + 1 < lines.length && isRule(lines[i + 1])) {
      const head = cells(l), rows: string[][] = [];
      for (i += 2; i < lines.length && /^\s*\|/.test(lines[i]); i++) rows.push(cells(lines[i]));
      out.push(
        <div key={key} className="rp-tablewrap"><table className="rp-table">
          <thead><tr>{head.map((c, j) => <th key={j}>{inline(c, `${key}h${j}`)}</th>)}</tr></thead>
          <tbody>{rows.map((r, a) => <tr key={a}>{r.map((c, j) => <td key={j}>{inline(c, `${key}${a}-${j}`)}</td>)}</tr>)}</tbody>
        </table></div>,
      );
      continue;
    }
    if (/^\s*>/.test(l)) {
      const buf: string[] = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) buf.push(lines[i].replace(/^\s*>\s?/, ''));
      out.push(<blockquote key={key} className="rp-quote">{inline(buf.join(' '), key)}</blockquote>);
      continue;
    }
    const li = l.match(/^(\s*)([-*]|\d+[.)])\s+(.*)$/);
    if (li) {
      const ordered = /\d/.test(li[2]);
      const items: { depth: number; text: string }[] = [];
      for (; i < lines.length; i++) {
        const m = lines[i].match(/^(\s*)([-*]|\d+[.)])\s+(.*)$/);
        if (!m) break;
        items.push({ depth: Math.min(Math.floor(m[1].replace(/\t/g, '  ').length / 2), 4), text: m[3] });
      }
      const Tag = ordered ? 'ol' : 'ul';
      out.push(
        <Tag key={key} className="rp-ul">
          {items.map((it, j) => <li key={j} style={{ marginLeft: it.depth * 16 }}>{inline(it.text.replace(/^\[[ xX]\]\s*/, ''), `${key}l${j}`)}</li>)}
        </Tag>,
      );
      continue;
    }
    const buf: string[] = [];
    for (; i < lines.length && lines[i].trim() && !/^(#{1,6}\s|```|\s*>|\s*\|)/.test(lines[i]) && !/^\s*([-*]|\d+[.)])\s/.test(lines[i]); i++) buf.push(lines[i].trim());
    if (!buf.length) { buf.push(lines[i].trim()); i++; }
    out.push(<p key={key} className="rp-p">{inline(buf.join(' '), key)}</p>);
  }
  return out;
}

/** Splits the "Your turn" section off: its bullet lines (plain text) and the markdown without it. */
export function splitYourTurn(src: string): { turn: string[]; rest: string } {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const a = lines.findIndex((l) => /^#{1,6}\s+Your turn\s*$/i.test(l));
  if (a < 0) return { turn: [], rest: src };
  let b = lines.length;
  for (let j = a + 1; j < lines.length; j++) if (/^#{1,6}\s/.test(lines[j])) { b = j; break; }
  const turn = lines.slice(a + 1, b).map((l) => l.match(/^\s*(?:[-*]|\d+[.)])\s+(?:\[[ xX]\]\s*)?(.*\S)\s*$/)).filter((m): m is RegExpMatchArray => !!m).map((m) => m[1]);
  return { turn, rest: [...lines.slice(0, a), ...lines.slice(b)].join('\n') };
}
