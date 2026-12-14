const EOCD_SIG = 0x06054b50;
const CENTRAL_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;
const MAX_DOCX_XML_BYTES = 32 * 1024 * 1024;

function findEndOfCentralDirectory(view) {
  const min = Math.max(0, view.byteLength - 22 - 65535);
  for (let i = view.byteLength - 22; i >= min; i--) {
    if (view.getUint32(i, true) === EOCD_SIG) return i;
  }
  throw new Error('File không phải định dạng DOCX (ZIP) hợp lệ');
}

function findDocumentEntry(view) {
  const eocd = findEndOfCentralDirectory(view);
  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);

  for (let i = 0; i < count; i++) {
    if (view.getUint32(offset, true) !== CENTRAL_SIG) break;
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = new TextDecoder('utf-8').decode(
      new Uint8Array(view.buffer, view.byteOffset + offset + 46, nameLength),
    );
    if (name === 'word/document.xml') {
      return {
        method,
        compressedSize,
        uncompressedSize: view.getUint32(offset + 24, true),
        localOffset,
      };
    }
    offset += 46 + nameLength + extraLength + commentLength;
  }
  throw new Error('File DOCX thiếu word/document.xml');
}

async function readEntryData(view, entry) {
  const local = entry.localOffset;
  if (view.getUint32(local, true) !== LOCAL_SIG) {
    throw new Error('Cấu trúc file DOCX bị lỗi');
  }
  const nameLength = view.getUint16(local + 26, true);
  const extraLength = view.getUint16(local + 28, true);
  const start = local + 30 + nameLength + extraLength;
  const data = new Uint8Array(view.buffer, view.byteOffset + start, entry.compressedSize);

  if (entry.method === 0) return data;
  if (entry.method === 8) {
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const reader = stream.getReader();
    const chunks = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > MAX_DOCX_XML_BYTES) {
        await reader.cancel();
        throw new Error('Nội dung DOCX quá lớn (tối đa 32 MB XML)');
      }
      chunks.push(value);
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.length;
    }
    return out;
  }
  throw new Error('DOCX dùng phương thức nén không hỗ trợ: ' + entry.method);
}

function paragraphText(paragraph, doc) {
  let out = '';
  const walker = doc.createTreeWalker(paragraph, NodeFilter.SHOW_ELEMENT);
  let node = walker.currentNode;
  while (node) {
    const local = node.localName;
    if (local === 't') out += node.textContent;
    else if (local === 'tab') out += '\t';
    else if (local === 'br' || local === 'cr') out += '\n';
    node = walker.nextNode();
  }
  return out;
}

export async function extractDocxText(buffer) {
  const view = new DataView(buffer);
  const entry = findDocumentEntry(view);
  if (entry.uncompressedSize > MAX_DOCX_XML_BYTES) {
    throw new Error('Nội dung DOCX quá lớn (tối đa 32 MB XML)');
  }
  const xmlBytes = await readEntryData(view, entry);
  const xml = new TextDecoder('utf-8').decode(xmlBytes);
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) {
    throw new Error('Không đọc được nội dung word/document.xml');
  }

  const lines = [];
  const paragraphs = doc.getElementsByTagNameNS('*', 'p');
  for (let i = 0; i < paragraphs.length; i++) {
    const text = paragraphText(paragraphs[i], doc).replace(/\s+$/g, '');
    lines.push(text);
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
