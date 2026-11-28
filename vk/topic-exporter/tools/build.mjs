import fs from 'node:fs';
const source=fs.readFileSync(new URL('../vk-topic-exporter-v2.2.0.js',import.meta.url),'utf8');
new Function(source);
fs.writeFileSync(new URL('../bookmarklet.txt',import.meta.url),'javascript:'+encodeURIComponent(source));
console.log('bookmarklet.txt built');
