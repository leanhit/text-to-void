import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeTextBytes } from '../frontend/scripts/text-decode.js';

const utf8 = text => new TextEncoder().encode(text).buffer;

test('decodeTextBytes: UTF-8 có BOM', () => {
  const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('Xin chào')]);
  assert.equal(decodeTextBytes(bytes.buffer), 'Xin chào');
});

test('decodeTextBytes: UTF-16LE có BOM', () => {
  const bytes = new Uint8Array([0xff, 0xfe, 0x48, 0x00, 0x69, 0x00]);
  assert.equal(decodeTextBytes(bytes.buffer), 'Hi');
});

test('decodeTextBytes: UTF-16BE có BOM', () => {
  const bytes = new Uint8Array([0xfe, 0xff, 0x00, 0x48, 0x00, 0x69]);
  assert.equal(decodeTextBytes(bytes.buffer), 'Hi');
});

test('decodeTextBytes: UTF-8 thường tiếng Việt', () => {
  assert.equal(decodeTextBytes(utf8('Tiếng Việt')), 'Tiếng Việt');
});

test('decodeTextBytes: UTF-8 không hợp lệ fallback legacy', () => {
  // 'Th' + byte 0xE9 (é trong windows-1252/1258) — không phải UTF-8 hợp lệ
  const bytes = new Uint8Array([0x54, 0x68, 0xe9]);
  const text = decodeTextBytes(bytes.buffer);
  assert.equal(typeof text, 'string');
  assert.equal(text.length, 3);
});

test('decodeTextBytes: buffer rỗng', () => {
  assert.equal(decodeTextBytes(new ArrayBuffer(0)), '');
});
