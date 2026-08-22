import { describe, it, expect } from '../harness.js';
import { renderMarkdown, escapeHtml, sanitizeUrl, slugify } from '../../src/lib/markdown.js';

const html = (source) => renderMarkdown(source).html;

describe('markdown/blocks', () => {
  it('renders headings with anchor ids', () => {
    const result = renderMarkdown('# Getting started\n\n## API reference');
    expect(result.html).toMatch('<h1 id="getting-started">Getting started</h1>');
    expect(result.html).toMatch('<h2 id="api-reference">API reference</h2>');
    expect(result.headings).toEqual([
      { level: 1, text: 'Getting started', id: 'getting-started' },
      { level: 2, text: 'API reference', id: 'api-reference' },
    ]);
  });

  it('de-duplicates repeated heading ids', () => {
    const result = renderMarkdown('# Notes\n\n# Notes');
    expect(result.headings.map((h) => h.id)).toEqual(['notes', 'notes-1']);
  });

  it('renders setext headings', () => {
    expect(html('Title\n=====')).toMatch('<h1 id="title">Title</h1>');
    expect(html('Sub\n---')).toMatch('<h2 id="sub">Sub</h2>');
  });

  it('renders paragraphs and horizontal rules', () => {
    expect(html('one\n\ntwo')).toBe('<p>one</p>\n<p>two</p>');
    expect(html('---')).toBe('<hr>');
    expect(html('***')).toBe('<hr>');
  });

  it('renders fenced code without touching its contents', () => {
    const result = html('```js\nconst a = 1 < 2 && "x";\n```');
    expect(result).toMatch('language-js');
    expect(result).toMatch('const a = 1 &lt; 2 &amp;&amp; &quot;x&quot;;');
    expect(result).not.toMatch('<strong>');
  });

  it('keeps markdown syntax inert inside code fences', () => {
    expect(html('```\n**not bold**\n```')).toMatch('**not bold**');
  });

  it('renders blockquotes, including nested ones', () => {
    expect(html('> quoted')).toMatch('<blockquote><p>quoted</p></blockquote>');
    expect(html('> > deep')).toMatch('<blockquote><blockquote><p>deep</p></blockquote></blockquote>');
  });

  it('renders unordered and ordered lists', () => {
    expect(html('- a\n- b')).toBe('<ul>\n<li>a</li>\n<li>b</li>\n</ul>');
    expect(html('1. a\n2. b')).toMatch('<ol>\n<li>a</li>\n<li>b</li>\n</ol>');
    expect(html('3. c')).toMatch('<ol start="3">');
  });

  it('renders nested lists', () => {
    const result = html('- a\n  - b\n- c');
    expect(result).toMatch('<ul>');
    expect(result).toMatch('b');
    expect((result.match(/<ul>/g) || []).length).toBe(2);
  });

  it('renders task lists as disabled checkboxes', () => {
    const result = html('- [x] done\n- [ ] todo');
    expect(result).toMatch('<input type="checkbox" disabled checked>');
    expect(result).toMatch('<input type="checkbox" disabled>');
  });

  it('renders tables with alignment', () => {
    const result = html('| a | b |\n| :- | --: |\n| 1 | 2 |');
    expect(result).toMatch('<table>');
    expect(result).toMatch('<th style="text-align:left">a</th>');
    expect(result).toMatch('<th style="text-align:right">b</th>');
    expect(result).toMatch('<td style="text-align:left">1</td>');
  });
});

describe('markdown/inline', () => {
  it('renders emphasis', () => {
    expect(html('**bold**')).toMatch('<strong>bold</strong>');
    expect(html('*italic*')).toMatch('<em>italic</em>');
    expect(html('_italic_')).toMatch('<em>italic</em>');
    expect(html('***both***')).toMatch('<strong><em>both</em></strong>');
    expect(html('~~gone~~')).toMatch('<del>gone</del>');
  });

  it('leaves underscores inside words alone', () => {
    expect(html('snake_case_name')).toMatch('snake_case_name');
    expect(html('snake_case_name')).not.toMatch('<em>');
  });

  it('renders inline code', () => {
    expect(html('use `npm test` now')).toMatch('<code>npm test</code>');
    expect(html('`` a ` b ``')).toMatch('<code>a ` b</code>');
  });

  it('renders links and images', () => {
    expect(html('[docs](https://example.com)')).toMatch(
      '<a href="https://example.com" target="_blank" rel="noopener noreferrer">docs</a>',
    );
    expect(html('[rel](/local/path)')).toMatch('<a href="/local/path">rel</a>');
    expect(html('![alt text](https://example.com/a.png)')).toMatch(
      '<img src="https://example.com/a.png" alt="alt text"',
    );
    expect(html('<https://example.com>')).toMatch('href="https://example.com"');
  });

  it('honours backslash escapes', () => {
    expect(html('\\*not italic\\*')).toMatch('*not italic*');
    expect(html('\\*not italic\\*')).not.toMatch('<em>');
  });

  it('renders hard line breaks', () => {
    expect(html('a  \nb')).toMatch('<br>');
  });
});

describe('markdown/safety', () => {
  it('escapes raw html instead of rendering it', () => {
    const result = html('<script>alert(1)</script>');
    expect(result).toMatch('&lt;script&gt;');
    expect(result).not.toMatch('<script>');
  });

  it('escapes html inside every construct', () => {
    expect(html('# <img onerror=x>')).toMatch('&lt;img onerror=x&gt;');
    expect(html('- <b>x</b>')).toMatch('&lt;b&gt;');
    expect(html('> <b>x</b>')).toMatch('&lt;b&gt;');
    expect(html('| <b> |\n| - |\n| y |')).toMatch('&lt;b&gt;');
  });

  it('refuses javascript: and data: urls in links', () => {
    const result = html('[click](javascript:alert(1))');
    expect(result).not.toMatch('href="javascript');
    expect(html('[click](JaVaScRiPt:alert(1))')).not.toMatch('href="JaVa');
    expect(html('[click](vbscript:msgbox)')).not.toMatch('href="vbscript');
    expect(html('[click](data:text/html;base64,PHNjcmlwdD4=)')).not.toMatch('href="data:text/html');
  });

  it('allows inline base64 images but not html data urls', () => {
    expect(html('![a](data:image/png;base64,iVBORw0KGgo=)')).toMatch('src="data:image/png;base64,iVBORw0KGgo="');
    expect(html('![a](data:text/html;base64,PHN2Zz4=)')).not.toMatch('src="data:text/html');
  });

  it('strips control characters that could hide a scheme', () => {
    expect(sanitizeUrl('java\u0000script:alert(1)')).toBe('');
    expect(sanitizeUrl('java\tscript:alert(1)')).toBe('');
    expect(sanitizeUrl('java\nscript:alert(1)')).toBe('');
    expect(sanitizeUrl('#anchor')).toBe('#anchor');
    expect(sanitizeUrl('  https://ok.example  ')).toBe('https://ok.example');
  });

  it('escapes attribute-breaking characters in alt text', () => {
    const result = html('![" onerror="x](https://e.com/a.png "title")');
    expect(result).not.toMatch('onerror="x"');
    expect(result).toMatch('alt="&quot; onerror=&quot;x"');
    expect(result).toMatch('title="title"');
  });

  it('escapes the five html characters', () => {
    expect(escapeHtml(`<>&"'`)).toBe('&lt;&gt;&amp;&quot;&#39;');
  });
});

describe('markdown/stats', () => {
  it('counts words, characters, lines and reading time', () => {
    const result = renderMarkdown('# Title\n\nSome words here.');
    expect(result.stats.words).toBe(5);
    expect(result.stats.lines).toBe(3);
    expect(result.stats.characters).toBe('# Title\n\nSome words here.'.length);
    expect(result.stats.readingMinutes).toBe(1);
  });

  it('handles an empty document', () => {
    const result = renderMarkdown('');
    expect(result.html).toBe('');
    expect(result.stats.words).toBe(0);
    expect(result.headings).toEqual([]);
  });

  it('slugifies headings predictably', () => {
    expect(slugify('Hello, World!')).toBe('hello-world');
    expect(slugify('  spaced   out  ')).toBe('spaced-out');
    expect(slugify('`code` and *stars*')).toBe('code-and-stars');
  });
});
