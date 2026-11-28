import fs from 'node:fs';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
const source=fs.readFileSync(new URL('../vk-topic-exporter-v2.2.0.js',import.meta.url),'utf8');
const bookmark=fs.readFileSync(new URL('../bookmarklet.txt',import.meta.url),'utf8');
test('bookmarklet exact recovery and source roundtrip',()=>{assert.equal(bookmark,'javascript:'+encodeURIComponent(source));assert.equal(decodeURIComponent(bookmark.slice(11)),source);assert.equal(crypto.createHash('sha256').update(bookmark).digest('hex'),'7a0e4e3e45c299a087ef7a54c2d00586f1a2b2e6a7b3c3833115913f288615de');});
test('recovered VK v2.2.0 is valid JavaScript',()=>{assert.doesNotThrow(()=>new Function(source));assert.match(source,/VERSION="2\.2\.0"/);});
