const fs=require('node:fs');const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../page-snapshotter.js'),'utf8');
// URI encoding retains newlines, strings, comments and regex semantics exactly.
new Function(source);
fs.mkdirSync(path.join(__dirname,'../dist'),{recursive:true});
fs.writeFileSync(path.join(__dirname,'../dist/page-snapshotter.bookmarklet.txt'),'javascript:'+encodeURIComponent(source));
console.log('Built bookmarklet from readable source.');
