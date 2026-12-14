import test from 'node:test';
import assert from 'node:assert/strict';

// Node không có DOMParser — stub tối thiểu parse w:p/w:t/w:tab/w:br bằng regex
// để kiểm chứng extractDocxText trích xuất đúng nội dung text.
function decodeEntities(s) {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function parseParagraphNodes(block) {
  const nodes = [];
  const re = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>|<w:cr\b[^>]*\/>/g;
  let m;
  while ((m = re.exec(block))) {
    if (m[1] !== undefined) {
      nodes.push({ localName: 't', textContent: decodeEntities(m[1]) });
    } else if (m[0].includes('tab')) {
      nodes.push({ localName: 'tab', textContent: '' });
    } else {
      nodes.push({ localName: m[0].includes('br') ? 'br' : 'cr', textContent: '' });
    }
  }
  return nodes;
}

globalThis.NodeFilter = { SHOW_ELEMENT: 1 };
globalThis.DOMParser = class {
  parseFromString(xml) {
    const paragraphs = [];
    const pRe = /<w:p\b[\s\S]*?<\/w:p>/g;
    let pm;
    while ((pm = pRe.exec(xml))) {
      paragraphs.push({ localName: 'p', nodes: parseParagraphNodes(pm[0]) });
    }
    return {
      getElementsByTagName: () => [],
      getElementsByTagNameNS: (ns, ln) => (ln === 'p' ? paragraphs : []),
      createTreeWalker: root => {
        const all = [root, ...root.nodes];
        let i = 0;
        return {
          get currentNode() { return all[i]; },
          nextNode() {
            i += 1;
            return i < all.length ? all[i] : null;
          },
        };
      },
    };
  }
};

const { extractDocxText } = await import('../frontend/scripts/docx-text.js');

// DOCX tối thiểu tạo bằng python zipfile (word/document.xml + docProps/core.xml)
// document.xml chứa 2 đoạn: "Xin chào" và "thế giới"
const DOCX_BASE64 =
  'UEsDBBQAAAAIAHVSjl2d6mWvnAAAAN0AAAARAAAAd29yZC9kb2N1bWVudC54bWxtjk0KwjAUhK8ScoC+6sJF6c813NY0JoHmvfASrZ7FjefQhQtP0pvYCCKIm28YZhim7k5+FEfN0RE2clWUsmvrqRpIHbzGJJYYYzU10qYUKoCorPZ9LChoXLI9se/TYtnARDwEJqVjdGj8COuy3IDvHco8uaPhnDVkcEZqtw6Fss8r1ZBtJr8ZfpvJzreHMG6+X9yfMnz24fu9fQFQSwMEFAAAAAgAdVKOXYMW3IwDAAAAAQAAABEAAABkb2NQcm9wcy9jb3JlLnhtbKsAAFBLAQIUAxQAAAAIAHVSjl2d6mWvnAAAAN0AAAARAAAAAAAAAAAAAACAAQAAAAB3b3JkL2RvY3VtZW50LnhtbFBLAQIUAxQAAAAIAHVSjl2DFtyMAwAAAAEAAAARAAAAAAAAAAAAAACAAcsAAABkb2NQcm9wcy9jb3JlLnhtbFBLBQYAAAAAAgACAH4AAAD9AAAAAAA=';

function docxBuffer() {
  const bytes = Buffer.from(DOCX_BASE64, 'base64');
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

test('extractDocxText: trích xuất đúng text các đoạn văn', async () => {
  const text = await extractDocxText(docxBuffer());
  assert.equal(text, 'Xin chào\nthế giới');
});

test('extractDocxText: file không phải ZIP báo lỗi', async () => {
  await assert.rejects(
    () => extractDocxText(new TextEncoder().encode('not a docx').buffer),
    /DOCX/,
  );
});
