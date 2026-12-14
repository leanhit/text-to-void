export const MAX_TEXT_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_TEXT_FILES_PER_BATCH = 500;
export const MAX_TOTAL_TEXT_BYTES = 100 * 1024 * 1024;

// Ước lượng trên của số byte UTF-8: BMP tối đa 3 byte/1 UTF-16 unit,
// surrogate pair 4 byte/2 unit — không cần encode thật, tiết kiệm RAM
export function utf8BytesUpperBound(text) {
  return text.length * 3;
}

export function decodeTextBytes(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(buffer);
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(buffer);
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(buffer);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    // Không phải UTF-8 hợp lệ — thử bảng mã legacy phổ biến cho tiếng Việt
  }
  for (const encoding of ['windows-1258', 'windows-1252']) {
    try {
      return new TextDecoder(encoding).decode(buffer);
    } catch {
      // Encoding không được hỗ trợ — thử cái tiếp theo
    }
  }
  return new TextDecoder('utf-8').decode(buffer);
}
