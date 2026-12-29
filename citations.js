/* Plain-text exports for the public catalogue. No DOM, storage or network access. */
(() => {
  'use strict';

  const entities = { amp:'&', lt:'<', gt:'>', quot:'"', apos:"'", nbsp:' ', ndash:'–', mdash:'—', mu:'μ', Delta:'Δ', Sigma:'Σ' };
  function clean(input) {
    let s = String(input ?? '');
    // Some venue names in the source were HTML-encoded twice.
    for (let i = 0; i < 2 && s.includes('&'); i++) {
      s = s.replace(/&(#x[\da-fA-F]+|#\d+|\w+);/g, (literal, name) => {
        if (name[0] !== '#') return Object.hasOwn(entities, name) ? entities[name] : literal;
        const cp = name[1] === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
        return cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : '';
      });
    }
    // Keep numerical inequalities, flatten imported markup and prevent forged RIS lines.
    return s.replace(/<\/?[a-zA-Z][\w:-]*(?:\s+[^<>]*)?\s*\/?>/g, '')
      .replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, ' ').trim();
  }

  const escapes = {
    '\\':'\\textbackslash{}', '{':'\\textbraceleft{}', '}':'\\textbraceright{}', '%':'\\%', '&':'\\&', '$':'\\$', '_':'\\_', '#':'\\#',
    '~':'\\textasciitilde{}', '^':'\\textasciicircum{}', '<':'\\textless{}', '>':'\\textgreater{}'
  };
  const tex = value => value.replace(/[\\{}%&$_#~^<>]/g, c => escapes[c]);
  const han = /\p{Script=Han}/u;
  const firstLabel = s => clean(s).split(/ · | \/ /)[0];

  function authorName(name) {
    // Single-token names, Chinese names and collective authors belong together.
    if (han.test(name) || !/[\s,]/.test(name) || /\b(group|committee|team|society|consortium)\b/i.test(name)) {
      return { bib:'{' + tex(name) + '}', ris:name, short:name };
    }
    const suffix = name.match(/\s+(Jr\.?|Sr\.?|III|IV)$/i)?.[1] || '';
    const base = suffix ? name.slice(0, -suffix.length).trim().replace(/,$/, '') : name;
    let [family, given] = base.split(/\s*,\s*/, 2);
    if (!given) {
      const parts = base.split(/\s+/);
      family = parts.pop();
      while (parts.length > 1 && /^(da|de|del|di|du|la|le|van|von|der|den|al|el)$/i.test(parts.at(-1))) {
        family = parts.pop() + ' ' + family;
      }
      given = parts.join(' ');
    }
    const initials = given.split(/\s+/).map(word => word.split('-').map(part =>
      part.split('.').map(t => t.match(/\p{L}/u)?.[0] || '').filter(Boolean).join(' ')
    ).join('-').trim()).filter(Boolean).join(' ').toUpperCase();
    const join = (parts, sep) => parts.filter(Boolean).join(sep);
    return {
      bib:tex(join([family, suffix, given], ', ')),
      ris:join([family, given, suffix], ', '),
      short:join([family.toUpperCase(), initials, suffix], ' ')
    };
  }

  function authors(row) {
    // who contains search aliases (sometimes bilingual). Prefer the original byline.
    const source = row.authors;
    let names;
    if (Array.isArray(source)) names = source.map(clean);
    else if (clean(source)) {
      const byline = clean(source);
      names = /[;；]/.test(byline) ? byline.split(/[;；]/) :
        byline.split(/,?\s+and\s+|,\s*(?!\s*(?:Jr\.?|Sr\.?|III|IV)(?:,|$))|[，、]/i);
    } else names = Array.isArray(row.who) ? row.who.map(firstLabel) : [];
    return names.map(n => n.trim()).filter(Boolean).map(authorName);
  }

  function pagination(row) {
    const raw = clean(row.page);
    const vol = raw.match(/\s+vol\.?\s*(\d+)$/i);
    const volume = clean(row.volume) || vol?.[1] || '';
    const page = (vol ? raw.slice(0, vol.index) : raw).replace(/,+$/, '').replace(/\s*(?:–|—|--)\s*/g, '-');
    // Page numbers may carry their own prefix, e.g. I-825-I-828 or C76-C77.
    const range = page.match(/^((?:[IVXLCDM]+-)?[a-z]*\d[\d./_]*[a-z]?|[ivxlcdm]+)\s*-\s*((?:[IVXLCDM]+-)?[a-z]*\d[\d./_]*[a-z]?|[ivxlcdm]+)(,.*)?$/i);
    const start = range ? range[1] : page;
    const end = range && start !== range[2] ? range[2] : '';
    const extra = range?.[3] || '';
    return { volume, start, end, extra, pages:start + (end ? '-' + end : '') + extra };
  }

  function kind(row, container) {
    if (row.v === '博士论文') return 'D';
    if (/^(?:JSSC|TCAS(?:-I{1,2})?|TVLSI)$/.test(row.v) ||
      /\b(?:Journal|Transactions|Letters|Magazine|IEEE Access)\b/i.test(container)) return 'J';
    return 'C';
  }

  function keyFor(row, doi, title) {
    const id = clean(row.art);
    if (/^[A-Za-z0-9]+$/.test(id)) return 'ADC' + id;
    // Older imports may lack a catalogue ID. Use the same key regardless of selection order.
    let hash = 2166136261;
    const identity = id || doi.toLowerCase() || JSON.stringify([title, row.authors, row.y, row.container]);
    for (let i = 0; i < identity.length; i++) hash = Math.imul(hash ^ identity.charCodeAt(i), 16777619);
    return 'ADC_' + (hash >>> 0).toString(16).padStart(8, '0');
  }

  function records(rows) {
    const unique = new Map();
    for (const row of rows) {
      if (!row) continue;
      const title = clean(row.t);
      const rawDoi = clean(row.doi).replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '');
      const doi = /^10\.\d{4,9}\/[^\s<>]+$/.test(rawDoi) ? rawDoi : '';
      const key = keyFor(row, doi, title);
      if (unique.has(key)) continue;
      const rawUrl = clean(row.url);
      const url = /^https?:\/\/[^\s<>]+$/i.test(rawUrl) ? rawUrl : '';
      const rawContainer = clean(row.container);
      const type = kind(row, rawContainer);
      const container = rawContainer || (type === 'D' ? firstLabel(row.org?.[0]) :
        row.v === '其他 IEEE 文献' ? '' : clean(row.v));
      const year = /^\d{4}$/.test(clean(row.y)) ? clean(row.y) : '';
      const month = /^(?:0?[1-9]|1[0-2])$/.test(clean(row.m)) ? clean(row.m).padStart(2, '0') : '';
      unique.set(key, { key, title, doi, url, year, month, type, container, authors:authors(row),
        issue:clean(row.issue), ...pagination(row) });
    }
    return [...unique.values()];
  }

  const bibTypes = { J:'article', C:'inproceedings', D:'phdthesis' };
  const bibVenues = { J:'journal', C:'booktitle', D:'school' };
  function bib(rows) {
    return records(rows).map(r => {
      const fields = [];
      function field(name, value) {
        if (value) fields.push('  ' + name + ' = {' + value + '}');
      }
      field('author', r.authors.map(a => a.bib).join(' and '));
      field('title', r.title && '{' + tex(r.title) + '}');
      field(bibVenues[r.type], tex(r.container));
      field('year', r.year);
      field('month', r.month);
      field('volume', tex(r.volume));
      field('number', tex(r.issue));
      field('pages', tex(r.start + (r.end ? '--' + r.end : '') + r.extra));
      field('doi', tex(r.doi));
      field('url', tex(r.url));
      return '@' + bibTypes[r.type] + '{' + r.key + ',\n' + fields.join(',\n') + '\n}';
    }).join('\n\n');
  }

  function text(rows) {
    return records(rows).map((r, i) => {
      let byline = r.authors.slice(0, 3).map(a => a.short).join(', ');
      if (r.authors.length > 3) byline += han.test(byline) ? ', 等' : ', et al';
      const source = [r.container, r.year, r.volume + (r.issue ? '(' + r.issue + ')' : '')].filter(Boolean).join(', ');
      let line = '[' + (i + 1) + '] ' + (byline ? byline + '. ' : '') + r.title + '[' + r.type + ']';
      if (source) line += (r.type === 'C' ? '//' : '. ') + source;
      if (r.pages) line += ': ' + r.pages;
      if (!line.endsWith('.')) line += '.';
      if (r.doi) line += ' DOI: ' + r.doi + '.';
      return line;
    }).join('\n');
  }

  const risTypes = { J:'JOUR', C:'CPAPER', D:'THES' };
  function ris(rows) {
    return records(rows).map(r => {
      const lines = [];
      function tag(name, value) {
        if (value) lines.push(name + '  - ' + value);
      }
      tag('TY', risTypes[r.type]);
      tag('TI', r.title);
      r.authors.forEach(a => tag('AU', a.ris));
      tag(r.type === 'D' ? 'PB' : 'T2', r.container);
      if (r.type === 'D') tag('M3', '博士学位论文');
      tag('PY', r.year);
      if (r.year && r.month) tag('DA', r.year + '/' + r.month + '//');
      tag('VL', r.volume);
      tag('IS', r.issue);
      tag('SP', r.extra ? r.pages : r.start);
      if (!r.extra) tag('EP', r.end);
      tag('DO', r.doi);
      tag('UR', r.url);
      return lines.join('\r\n') + '\r\nER  - \r\n';
    }).join('\r\n');
  }

  window.ADCCitations = Object.freeze({ bib, text, ris });
})();
