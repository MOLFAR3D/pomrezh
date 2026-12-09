import { sanitizeHtml } from './sanitize';

/** Minimal, safe HTML → Markdown for TipTap output (headings, paragraphs, lists, quotes, emphasis). */
export function htmlToMarkdown(html: string): string {
  const doc = new DOMParser().parseFromString(sanitizeHtml(html), 'text/html');
  const inline = (n: Node): string => {
    if (n.nodeType === Node.TEXT_NODE) return (n.textContent ?? '').replace(/([*_`])/g, '\\$1');
    if (!(n instanceof HTMLElement)) return '';
    const inner = [...n.childNodes].map(inline).join('');
    switch (n.tagName) {
      case 'STRONG':
      case 'B':
        return `**${inner}**`;
      case 'EM':
      case 'I':
        return `*${inner}*`;
      case 'S':
        return `~~${inner}~~`;
      case 'A':
        return `[${inner}](${n.getAttribute('href') ?? ''})`;
      case 'BR':
        return '  \n';
      default:
        return inner;
    }
  };
  const block = (n: Element, depth = 0): string => {
    switch (n.tagName) {
      case 'H1':
        return `# ${inline(n)}\n\n`;
      case 'H2':
        return `## ${inline(n)}\n\n`;
      case 'H3':
      case 'H4':
        return `### ${inline(n)}\n\n`;
      case 'UL':
      case 'OL':
        return (
          [...n.children]
            .map((li, i) => `${'  '.repeat(depth)}${n.tagName === 'OL' ? `${i + 1}.` : '-'} ${[...li.childNodes].map((c) => (c instanceof HTMLElement && (c.tagName === 'UL' || c.tagName === 'OL') ? '\n' + block(c, depth + 1).trimEnd() : inline(c))).join('')}`)
            .join('\n') + '\n\n'
        );
      case 'BLOCKQUOTE':
        return [...n.children].map((c) => `> ${inline(c)}`).join('\n') + '\n\n';
      case 'HR':
        return '---\n\n';
      case 'TABLE': {
        const rows = [...n.querySelectorAll('tr')].map((tr) => [...tr.children].map((td) => inline(td).replace(/\|/g, '\\|')));
        if (!rows.length) return '';
        const head = `| ${rows[0]!.join(' | ')} |\n| ${rows[0]!.map(() => '---').join(' | ')} |\n`;
        return head + rows.slice(1).map((r) => `| ${r.join(' | ')} |`).join('\n') + '\n\n';
      }
      default:
        return `${inline(n)}\n\n`;
    }
  };
  return [...doc.body.children].map((c) => block(c)).join('').trim();
}

export interface DocSection {
  title: string;
  level: 1 | 2;
  html: string;
}

/** Builds a .docx Blob with headings and paragraphs (bold/italic preserved). */
export async function buildDocx(title: string, sections: DocSection[], bibliography: string[]): Promise<Blob> {
  const { Document, Packer, Paragraph, TextRun, HeadingLevel } = await import('docx');
  const runs = (el: Node, style: { bold?: boolean; italics?: boolean } = {}): InstanceType<typeof TextRun>[] => {
    if (el.nodeType === Node.TEXT_NODE) return [new TextRun({ text: el.textContent ?? '', ...style })];
    if (!(el instanceof HTMLElement)) return [];
    const s = { ...style };
    if (el.tagName === 'STRONG' || el.tagName === 'B') s.bold = true;
    if (el.tagName === 'EM' || el.tagName === 'I') s.italics = true;
    if (el.tagName === 'BR') return [new TextRun({ text: '', break: 1 })];
    return [...el.childNodes].flatMap((c) => runs(c, s));
  };
  const paragraphs: InstanceType<typeof Paragraph>[] = [new Paragraph({ text: title, heading: HeadingLevel.TITLE })];
  for (const sec of sections) {
    paragraphs.push(new Paragraph({ text: sec.title, heading: sec.level === 1 ? HeadingLevel.HEADING_1 : HeadingLevel.HEADING_2 }));
    const doc = new DOMParser().parseFromString(sanitizeHtml(sec.html), 'text/html');
    for (const el of [...doc.body.children]) {
      if (el.tagName === 'UL' || el.tagName === 'OL') {
        [...el.children].forEach((li) => paragraphs.push(new Paragraph({ children: runs(li), bullet: { level: 0 } })));
      } else if (/^H[1-4]$/.test(el.tagName)) {
        paragraphs.push(new Paragraph({ children: runs(el), heading: HeadingLevel.HEADING_3 }));
      } else if (el.tagName === 'TABLE') {
        [...el.querySelectorAll('tr')].forEach((tr) => paragraphs.push(new Paragraph({ text: [...tr.children].map((c) => c.textContent).join(' | ') })));
      } else {
        paragraphs.push(new Paragraph({ children: runs(el) }));
      }
    }
  }
  if (bibliography.length) {
    paragraphs.push(new Paragraph({ text: 'Список використаних джерел', heading: HeadingLevel.HEADING_1 }));
    bibliography.forEach((b, i) => paragraphs.push(new Paragraph({ text: `${i + 1}. ${b}` })));
  }
  const d = new Document({
    creator: 'ПОМРЕЖ',
    title,
    styles: { default: { document: { run: { font: 'Times New Roman', size: 28 } } } },
    sections: [{ children: paragraphs }],
  });
  return Packer.toBlob(d);
}
