(()=>{"use strict";
const VERSION="1.0.1";
const RUN_FLAG="__UNIVERSAL_PAGE_SNAPSHOTTER_V101__";
const SETTINGS_KEY="universal-page-snapshotter-v101-settings";
const LEGACY_SETTINGS_KEYS=[
"universal-page-snapshotter-v100-settings",
"universal-page-snapshotter-v030-settings",
"universal-page-snapshotter-v020-settings"
];
const UI_ATTR="data-page-snapshotter-ui";
const encoder=new TextEncoder();
const DEFAULTS={
outputs:{html:true,png:true,text:false},
htmlDetail:"accurate",         // accurate | compact
preload:true,
scrollLimitScreens:0,          // 0 = до конца страницы
pngQuality:"native"            // native | 75 | 50
};
const INTERNAL={
scrollDelayMs:220,
hardMaxRootScrollSteps:10000,  // аварийный предохранитель; пользовательский лимит по умолчанию отсутствует
maxInnerScrollers:64,
hardMaxInnerScrollSteps:1000,
bottomSettlePasses:3,
waitImagesMs:2600,
stylesheetTimeoutMs:10000,
resourceTimeoutMs:10000,
maxEmbeddedMb:128,
pngFrameDelayMs:210,
pngMaxDimension:30000,
pngMaxPixels:55000000,
staticProbeDelayMs:140,
staticProbeRatio:0.62,
staticRectTolerance:3,
maxMotionComputedTargets:800,
motionProbeMs:260
};
const trim=s=>String(s??"")
.replace(/\u00a0/g," ")
.replace(/\r\n?/g,"\n")
.replace(/[ \t]+\n/g,"\n")
.replace(/\n{3,}/g,"\n\n")
.trim();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const todayLocal=()=>{
const d=new Date();
return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);
};
const safeFileName=(value,fallback="Page Snapshot")=>{
let s=trim(value)
.replace(/[<>:"/\\|?*\u0000-\u001f]/g,"_")
.replace(/\s+/g," ")
.replace(/[. ]+$/g,"")
.trim();
if(!s)s=fallback;
if(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s))s="_"+s;
return s.slice(0,150).replace(/[. ]+$/g,"")||fallback;
};
const absUrl=(value,base=location.href)=>{
const s=trim(value);
if(!s||/^(?:data:|blob:|javascript:|mailto:|tel:|#)/i.test(s))return s;
try{return new URL(s,base).href}catch{return s}
};
function normalizeSettings(saved={}){
let outputs={...DEFAULTS.outputs};
if(saved&&typeof saved.outputs==="object"){
outputs={
html:!!saved.outputs.html,
png:!!saved.outputs.png,
text:!!saved.outputs.text
};
}else if(saved?.output){
outputs={html:false,png:false,text:false};
if(saved.output==="html")outputs.html=true;
else if(saved.output==="png")outputs.png=true;
else if(saved.output==="both"){outputs.html=true;outputs.png=true}
}
if(!outputs.html&&!outputs.png&&!outputs.text)outputs={...DEFAULTS.outputs};
return {
...DEFAULTS,
...saved,
outputs,
htmlDetail:["accurate","compact"].includes(saved?.htmlDetail)?saved.htmlDetail:DEFAULTS.htmlDetail,
pngQuality:["native","75","50"].includes(String(saved?.pngQuality||""))?String(saved.pngQuality):DEFAULTS.pngQuality,
scrollLimitScreens:Number.isFinite(Number(saved?.scrollLimitScreens))?Math.max(0,Number(saved.scrollLimitScreens)):0,
pngTarget:typeof saved?.pngTarget==="string"?saved.pngTarget:"all",
preload:saved?.preload!==false
};
}
function loadSettings(){
try{
const raw=localStorage.getItem(SETTINGS_KEY)||LEGACY_SETTINGS_KEYS.map(k=>localStorage.getItem(k)).find(Boolean)||"{}";
const settings=normalizeSettings(JSON.parse(raw));if(settings.pngTarget.startsWith("nested:"))settings.pngTarget="all";return settings;
}catch{return normalizeSettings({})}
}
function saveSettings(s){
try{localStorage.setItem(SETTINGS_KEY,JSON.stringify(normalizeSettings(s)))}catch{}
}
function styleButton(el,primary=false,danger=false){
Object.assign(el.style,{
border:"0",borderRadius:"10px",padding:"11px 15px",cursor:"pointer",
fontWeight:"750",background:danger?"#603238":primary?"#78d5de":"#26343a",
color:primary?"#071014":"#f3f7f8",
boxShadow:primary?"0 8px 24px rgba(42,180,194,.22)":"none"
});
}
function makeShell(width="min(620px,96vw)"){
const back=document.createElement("div");
back.setAttribute(UI_ATTR,"1");
Object.assign(back.style,{
position:"fixed",inset:"0",zIndex:"2147483646",
background:"radial-gradient(circle at 20% 10%,rgba(19,150,170,.18),transparent 35%),rgba(4,7,10,.84)",
backdropFilter:"blur(8px)",display:"grid",placeItems:"center",padding:"18px",
fontFamily:'"Segoe UI Variable Text","Trebuchet MS",sans-serif'
});
const panel=document.createElement("div");
panel.setAttribute("role","dialog");
panel.setAttribute("aria-modal","true");
Object.assign(panel.style,{
width,maxWidth:"calc(100vw - 36px)",minWidth:"0",maxHeight:"92vh",overflow:"auto",
background:"linear-gradient(155deg,#111a20 0%,#0a1015 60%,#10171a 100%)",
color:"#f3f7f8",border:"1px solid rgba(121,213,222,.38)",
borderRadius:"18px",padding:"22px",
boxShadow:"0 28px 90px rgba(0,0,0,.68),inset 0 1px rgba(255,255,255,.06)",
letterSpacing:".01em"
});
const host=document.createElement("div");
host.setAttribute(UI_ATTR,"1");
host.style.cssText="all:initial!important;position:fixed!important;inset:0!important;z-index:2147483647!important;display:block!important;visibility:visible!important;opacity:1!important;";
const shadow=host.attachShadow({mode:"open"});
const reset=document.createElement("style");
reset.textContent=":host{all:initial}*{box-sizing:border-box}input[type=checkbox]{appearance:auto!important;display:inline-block!important;visibility:visible!important;opacity:1!important;width:18px!important;height:18px!important;accent-color:#78d5de;vertical-align:middle}button,input,select{font:inherit}button:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid #78d5de;outline-offset:3px}";
shadow.append(reset,back);back.append(panel);document.body.append(host);
const remove=back.remove.bind(back);back.remove=()=>{remove();host.remove()};
back.addEventListener("keydown",e=>{if(e.key==="Escape"){const cancel=[...panel.querySelectorAll("button")].find(b=>b.textContent==="Отмена");cancel?.click()}if(e.key==="Tab"){const fields=[...panel.querySelectorAll("button,input,select,a[href]")].filter(x=>!x.disabled&&x.getClientRects().length);if(!fields.length)return;const i=fields.indexOf(shadow.activeElement);if(e.shiftKey&&i<=0){e.preventDefault();fields.at(-1).focus()}else if(!e.shiftKey&&i===fields.length-1){e.preventDefault();fields[0].focus()}}});
queueMicrotask(()=>panel.querySelector("input,button,select")?.focus());
return {back,panel};
}
function outputToggle(name,key,description,checked){
const label=document.createElement("label");
Object.assign(label.style,{
display:"block",border:"1px solid #30434b",borderRadius:"12px",
padding:"12px 13px",cursor:"pointer",background:"rgba(255,255,255,.025)"
});
const input=document.createElement("input");
input.type="checkbox";input.name="snapshot-output";input.value=key;input.checked=!!checked;
const title=document.createElement("span");
title.textContent=" "+name;
title.style.fontWeight="750";
const desc=document.createElement("div");
desc.textContent=description;
desc.style.cssText="font-size:12px;color:#96a8af;line-height:1.4;margin:5px 0 0 24px";
label.append(input,title,desc);
return label;
}
async function requestCurrentTabStream(){
if(!navigator.mediaDevices?.getDisplayMedia){
throw new Error("Этот браузер не предоставляет getDisplayMedia(). PNG можно сделать в Chromium/Chrome/Edge с разрешением на захват вкладки.");
}
return navigator.mediaDevices.getDisplayMedia({
video:{frameRate:{ideal:12,max:30},displaySurface:"browser"},
audio:false,
preferCurrentTab:true,
selfBrowserSurface:"include",
surfaceSwitching:"exclude"
});
}
async function settingsDialog(){
const s=loadSettings();
return new Promise(resolve=>{
const {back,panel}=makeShell("min(660px,96vw)");
panel.innerHTML=`
<div style="color:#78d5de;font:700 11px/1.2 ui-monospace,Consolas,monospace;letter-spacing:.18em;text-transform:uppercase;margin-bottom:8px">
Responsive page archive · v${VERSION}
</div>
<h2 style="margin:0 0 7px;font:600 27px/1.08 Georgia,serif;letter-spacing:-.02em">Page Snapshotter</h2>
<div style="color:#aebbc0;margin-bottom:16px;line-height:1.45">
Выберите любые форматы. HTML остаётся адаптивным и подстраивается под размер окна, как обычная страница.
</div>
`;
const title=document.createElement("div");
title.textContent="Что сохранить";
title.style.cssText="font-weight:800;margin:0 0 8px";
panel.append(title);
const formats=document.createElement("div");
formats.style.cssText="display:grid;grid-template-columns:1fr;gap:8px;margin-bottom:14px";
formats.append(
outputToggle("HTML","html","Рабочая локальная копия страницы без JavaScript сайта.",s.outputs.html),
outputToggle("PNG","png","Длинное изображение страницы с дедупликацией fixed/sticky элементов.",s.outputs.png),
outputToggle("Только текст · Markdown","text","Текст страницы с заголовками, списками, ссылками, таблицами и базовым форматированием HTML/CSS.",s.outputs.text)
);
panel.append(formats);
const params=document.createElement("div");
params.style.cssText="border:1px solid #30434b;border-radius:12px;padding:12px 13px;margin-bottom:12px;background:rgba(255,255,255,.025)";
const makeSelect=(title,desc)=>{
const wrap=document.createElement("label");
wrap.style.cssText="display:block;margin-top:10px";
const t=document.createElement("div");t.textContent=title;t.style.fontWeight="750";
const d=document.createElement("div");d.textContent=desc;d.style.cssText="font-size:12px;color:#96a8af;line-height:1.4;margin:4px 0 7px";
const select=document.createElement("select");
select.style.cssText="width:100%;box-sizing:border-box;background:#0b1318;color:#f3f7f8;border:1px solid #31454d;border-radius:9px;padding:9px 10px";
wrap.append(t,d,select);
return {wrap,select};
};
const htmlCtl=makeSelect(
"Детализация HTML",
"Точный режим сохраняет максимум. Компактный удаляет неиспользуемые CSS-правила и лишние анимационные зависимости, сохраняя адаптивные media queries."
);
[
["accurate","Точный — максимум совпадения"],
["compact","Компактный — меньше лишнего CSS и зависимостей"]
].forEach(([value,label])=>{
const o=document.createElement("option");o.value=value;o.textContent=label;
o.selected=(s.htmlDetail||"accurate")===value;htmlCtl.select.append(o);
});
const preloadWrap=document.createElement("label");
preloadWrap.style.cssText="display:block;margin-top:12px";
const preload=document.createElement("input");
preload.type="checkbox";preload.checked=!!s.preload;
const preloadTitle=document.createElement("span");
preloadTitle.textContent=" Подгрузить содержимое прокруткой";
preloadTitle.style.fontWeight="750";
const preloadDesc=document.createElement("div");
preloadDesc.textContent="Нужно для lazy-load и бесконечных страниц. После прохода исходная позиция прокрутки восстанавливается.";
preloadDesc.style.cssText="font-size:12px;color:#96a8af;line-height:1.4;margin:5px 0 0 24px";
preloadWrap.append(preload,preloadTitle,preloadDesc);
const scrollCtl=makeSelect(
"Докуда прокручивать",
"Любое число экранов (включая 7.5): 0 — до конца, 1 — первый экран. Лимит подгрузки и PNG; Markdown сохраняет загруженный DOM."
);
const scrollNumber=document.createElement("input");scrollNumber.type="number";scrollNumber.min="0";scrollNumber.step="any";scrollNumber.value=String(s.scrollLimitScreens);scrollNumber.setAttribute("aria-label","Число экранов");scrollNumber.style.cssText=scrollCtl.select.style.cssText;scrollCtl.select.replaceWith(scrollNumber);scrollCtl.select=scrollNumber;
const targetCtl=makeSelect("Области PNG","Страница и внутренние области сохраняются отдельными PNG без изменения макета.");
const availableTargets=getPngTargets();
const targets=[["all","Страница и все области документа"],["page","Только страница"],...availableTargets.map((el,i)=>["nested:"+i,`Область ${i+1}: ${el.tagName.toLowerCase()} ${el.id?"#"+el.id:""}`])];
for(const [value,label] of targets){const o=document.createElement("option");o.value=value;o.textContent=label;o.selected=s.pngTarget===value;targetCtl.select.append(o)}
const qualityCtl=makeSelect(
"Разрешение PNG",
"100% использует максимум деталей, который отдаёт захват текущей вкладки. 75% и 50% уменьшают итоговый файл."
);
[
["native","100% — исходное разрешение вкладки"],
["75","75% — сбалансировано"],
["50","50% — компактно"]
].forEach(([value,label])=>{
const o=document.createElement("option");o.value=value;o.textContent=label;
o.selected=(s.pngQuality||"native")===value;qualityCtl.select.append(o);
});
params.append(htmlCtl.wrap,preloadWrap,scrollCtl.wrap,qualityCtl.wrap,targetCtl.wrap);
panel.append(params);
const outputInputs=[...panel.querySelectorAll('[name="snapshot-output"]')];
const htmlInput=outputInputs.find(x=>x.value==="html");
const pngInput=outputInputs.find(x=>x.value==="png");
const syncControls=()=>{
htmlCtl.wrap.style.display=htmlInput?.checked?"block":"none";
qualityCtl.wrap.style.display=pngInput?.checked?"block":"none";
};
outputInputs.forEach(x=>x.addEventListener("change",syncControls));
syncControls();
const hint=document.createElement("div");
hint.style.cssText="font-size:12px;color:#8fa1a8;line-height:1.45;margin:0 0 16px";
hint.textContent="Если выбран PNG, браузер один раз попросит источник захвата — выберите текущую вкладку.";
panel.append(hint);
const actions=document.createElement("div");
actions.style.cssText="display:flex;justify-content:flex-end;gap:8px";
const cancel=document.createElement("button");
cancel.textContent="Отмена";styleButton(cancel);
const start=document.createElement("button");
start.textContent="Сделать снимок";styleButton(start,true);
actions.append(cancel,start);panel.append(actions);
cancel.onclick=()=>{back.remove();resolve(null)};
start.onclick=async()=>{
const outputs={
html:!!htmlInput?.checked,
png:!!pngInput?.checked,
text:!!outputInputs.find(x=>x.value==="text")?.checked
};
if(!outputs.html&&!outputs.png&&!outputs.text){
alert("Выберите хотя бы один формат: HTML, PNG или Markdown.");
return;
}
if(!scrollNumber.checkValidity()||!Number.isFinite(Number(scrollNumber.value))||scrollNumber.value.trim()===""){scrollNumber.reportValidity();return;}
const settings=normalizeSettings({
outputs,
pngTarget:targetCtl.select.value,
htmlDetail:htmlCtl.select.value||"accurate",
preload:preload.checked,
scrollLimitScreens:Number(scrollCtl.select.value||0),
pngQuality:qualityCtl.select.value||"native"
});
saveSettings(settings);
start.disabled=true;
start.textContent=outputs.png?"Выберите текущую вкладку…":"Подготовка…";
let stream=null;
if(outputs.png){
try{
stream=await requestCurrentTabStream();
}catch(e){
start.disabled=false;
start.textContent="Сделать снимок";
alert(`PNG-захват не запущен.\n\n${e?.message||e}\n\nМожно снять HTML/Markdown без разрешения на захват вкладки.`);
return;
}
}
back.remove();
resolve({settings,stream,targetElement:settings.pngTarget.startsWith("nested:")?availableTargets[Number(settings.pngTarget.split(":")[1])]:null});
};
});
}
function progressDialog(){
const {back,panel}=makeShell("min(660px,96vw)");
panel.innerHTML=`
<h2 style="margin:0 0 12px;font-size:20px">Page Snapshotter v${VERSION}</h2>
<div data-stats style="white-space:pre-line;line-height:1.55">Подготовка…</div>
<div data-stage style="margin:14px 0;color:#a1a1aa">Начинаю</div>
<button data-stop>Остановить</button>
`;
const statsEl=panel.querySelector("[data-stats]");
const stageEl=panel.querySelector("[data-stage]");
const stop=panel.querySelector("[data-stop]");
styleButton(stop,false,true);
let stopped=false;
stop.onclick=()=>{stopped=true;stop.disabled=true;stop.textContent="Остановка запрошена…"};
return {
back,
stopped:()=>stopped,
setCaptureHidden(hidden){back.style.visibility=hidden?"hidden":"visible"},
update(v={}){
if(v.stage)stageEl.textContent=v.stage;
const lines=[];
if(v.scrollStep!=null)lines.push(`Прокрутка: ${v.scrollStep}${v.scrollLimitScreens?` · лимит ${v.scrollLimitScreens} экранов`:" · до конца"}`);
if(v.innerScrollers!=null)lines.push(`Внутренних прокруток обработано: ${v.innerScrollers}`);
if(v.elements!=null)lines.push(`DOM-элементов: ${Number(v.elements).toLocaleString("ru-RU")}`);
if(v.stylesheets!=null)lines.push(`CSS встроено: ${v.stylesheetsDone||0} / ${v.stylesheets}`);
if(v.images!=null)lines.push(`Изображения: ${v.imagesDone||0} / ${v.images}`);
if(v.pngTile!=null)lines.push(`PNG-фрагменты: ${v.pngTile} / ${v.pngTiles}`);
if(v.warnings!=null)lines.push(`Предупреждений: ${v.warnings}`);
statsEl.textContent=lines.join("\n")||"Подготовка…";
},
close:()=>back.remove()
};
}
function doneDialog(files,manifest){
const {back,panel}=makeShell("min(620px,96vw)");
const h=document.createElement("h2");
h.style.marginTop="0";
h.textContent=manifest.partial?"Частичный снимок сохранён":"Снимок сохранён";
panel.append(h);
const d=document.createElement("div");
d.style.whiteSpace="pre-line";
const lines=[`Файл: ${files.join(", ")}`];
if(manifest.html)lines.push(`HTML: ${(manifest.html.bytes/1048576).toFixed(1)} МБ · ${manifest.html.elements.toLocaleString("ru-RU")} элементов · ${manifest.html.detail_mode==="compact"?"компактный":"точный"}`);
if(manifest.png)lines.push(`PNG: ${manifest.png.width} × ${manifest.png.height}px${manifest.png.scale<0.999?` · масштаб ${(manifest.png.scale*100).toFixed(0)}%`:""}`);
if(manifest.markdown)lines.push(`Markdown: ${manifest.markdown.words.toLocaleString("ru-RU")} слов · ${manifest.markdown.lines.toLocaleString("ru-RU")} строк`);
lines.push(`Предупреждений: ${manifest.warnings.length}`);
if(manifest.external_resources?.length)lines.push(`Внешних ресурсов: ${manifest.external_resources.length} (оставлены ссылками)`);
d.textContent=lines.join("\n");
panel.append(d);
if(manifest.warnings.length){
const details=document.createElement("details");
details.style.marginTop="12px";
const summary=document.createElement("summary");
summary.textContent="Показать предупреждения";
const pre=document.createElement("pre");
pre.style.cssText="white-space:pre-wrap;word-break:break-word;font-size:12px;color:#b9c6cb;max-height:260px;overflow:auto";
pre.textContent=manifest.warnings.slice(0,120).join("\n");
details.append(summary,pre);panel.append(details);
}
if(manifest.external_resources?.length){
const details=document.createElement("details");
details.style.marginTop="10px";
const summary=document.createElement("summary");
summary.textContent="Показать внешние ресурсы";
const pre=document.createElement("pre");
pre.style.cssText="white-space:pre-wrap;word-break:break-word;font-size:12px;color:#9babb1;max-height:220px;overflow:auto";
pre.textContent=manifest.external_resources.slice(0,120).join("\n");
details.append(summary,pre);panel.append(details);
}
const b=document.createElement("button");
b.textContent="Закрыть";b.style.marginTop="16px";styleButton(b,true);
b.onclick=()=>back.remove();panel.append(b);
}
function isRootScroller(el){
return el===document.scrollingElement||el===document.documentElement||el===document.body;
}
function scrollApi(el){
const root=isRootScroller(el);
return {
getX:()=>root?(window.scrollX||document.documentElement.scrollLeft||0):el.scrollLeft,
getY:()=>root?(window.scrollY||document.documentElement.scrollTop||0):el.scrollTop,
set(x,y){if(root)window.scrollTo(x,y);else{el.scrollLeft=x;el.scrollTop=y}},
maxX:()=>root?Math.max(0,(document.scrollingElement||document.documentElement).scrollWidth-document.documentElement.clientWidth):Math.max(0,el.scrollWidth-el.clientWidth),
maxY:()=>root?Math.max(0,(document.scrollingElement||document.documentElement).scrollHeight-window.innerHeight):Math.max(0,el.scrollHeight-el.clientHeight),
viewW:()=>root?Math.max(1,document.documentElement.clientWidth):Math.max(1,el.clientWidth),
viewH:()=>root?Math.max(1,window.innerHeight):Math.max(1,el.clientHeight)
};
}
function isMeaningfulScroller(el){
if(!(el instanceof HTMLElement))return false;
const cs=getComputedStyle(el);
const yr=el.scrollHeight-el.clientHeight;
const xr=el.scrollWidth-el.clientWidth;
return ((yr>80&&/(auto|scroll)/.test(cs.overflowY))||(xr>80&&/(auto|scroll)/.test(cs.overflowX)));
}
function isVisibleEnough(el){
const r=el.getBoundingClientRect();
if(r.width<80||r.height<60)return false;
const w=Math.max(0,Math.min(r.right,innerWidth)-Math.max(r.left,0));
const h=Math.max(0,Math.min(r.bottom,innerHeight)-Math.max(r.top,0));
return w*h>8000;
}
function captureScrollState(){
const items=[];
const root=document.scrollingElement||document.documentElement;
items.push({el:root,x:window.scrollX||0,y:window.scrollY||0,root:true});
const all=[...document.querySelectorAll("body *")];
for(let i=0;i<all.length;i++){
const el=all[i];
if(!(el instanceof HTMLElement))continue;
if(el.scrollTop||el.scrollLeft||isMeaningfulScroller(el))items.push({el,x:el.scrollLeft,y:el.scrollTop,root:false});
}
return items;
}
async function restoreScrollState(items){
for(const item of items){
if(!item.el?.isConnected)continue;
if(item.root)window.scrollTo(item.x,item.y);
else{item.el.scrollLeft=item.x;item.el.scrollTop=item.y}
}
await sleep(90);
}
async function sweepScroller(el,opts={}){
const api=scrollApi(el);
const originalX=api.getX(),originalY=api.getY();
const delay=opts.delay??INTERNAL.scrollDelayMs;
const hardMaxSteps=opts.hardMaxSteps??INTERNAL.hardMaxInnerScrollSteps;
const limitScreens=Math.max(0,Number(opts.limitScreens||0));
const limitY=limitScreens>0?Math.max(0,(limitScreens-1)*api.viewH()):Infinity;
let steps=0,stable=0,lastMaxY=api.maxY(),hitLimit=false,hitHardLimit=false;
api.set(0,0);
await sleep(Math.max(80,Math.min(delay,250)));
while(!opts.stopped?.()){
if(steps>=hardMaxSteps){hitHardLimit=true;break}
const dynamicMaxY=api.maxY();
const targetMaxY=Math.min(dynamicMaxY,limitY);
const y=api.getY();
if(targetMaxY<=5)break;
if(y>=targetMaxY-4){
if(limitScreens>0&&targetMaxY>=limitY-4){hitLimit=true;break}
if(Math.abs(dynamicMaxY-lastMaxY)<=5)stable++;else stable=0;
lastMaxY=dynamicMaxY;
if(stable>=INTERNAL.bottomSettlePasses)break;
await sleep(delay);
continue;
}
const next=Math.min(targetMaxY,y+Math.max(220,api.viewH()*.82));
api.set(api.getX(),next);
await sleep(delay);
steps++;
if(opts.onStep)await opts.onStep(steps,api,{limitScreens,limitY});
const after=api.getY(),afterMax=api.maxY();
if(after>=Math.min(afterMax,limitY)-4){
if(limitScreens>0&&after>=limitY-4){hitLimit=true;break}
if(Math.abs(afterMax-lastMaxY)<=5)stable++;else stable=0;
lastMaxY=afterMax;
if(stable>=INTERNAL.bottomSettlePasses)break;
}else stable=0;
}
const maxX=api.maxX();
if(maxX>80&&!opts.stopped?.()){
const stepX=Math.max(260,api.viewW()*.82);
for(let x=0,n=0;x<maxX&&n<24&&!opts.stopped?.();n++){
x=Math.min(maxX,x+stepX);
api.set(x,api.getY());
await sleep(delay);
}
}
if(!opts.keepEnd)api.set(originalX,originalY);
return {steps,hitLimit,hitHardLimit,endY:api.getY(),maxY:api.maxY()};
}
async function preloadPage(progress,warnings,settings){
const state=captureScrollState();
const root=document.scrollingElement||document.documentElement;
const visited=new WeakSet();
let innerDone=0,rootResult=null;
const sweepVisibleInner=async()=>{
if(innerDone>=INTERNAL.maxInnerScrollers||progress.stopped())return;
const all=[...document.querySelectorAll("body *")];
for(const el of all){
if(innerDone>=INTERNAL.maxInnerScrollers||progress.stopped())break;
if(visited.has(el)||!isMeaningfulScroller(el)||!isVisibleEnough(el))continue;
visited.add(el);
const result=await sweepScroller(el,{
hardMaxSteps:INTERNAL.hardMaxInnerScrollSteps,
limitScreens:settings.scrollLimitScreens,
delay:Math.min(150,INTERNAL.scrollDelayMs),
stopped:progress.stopped
});
if(result.hitHardLimit)warnings.push("Одна из внутренних прокруток достигла аварийного предела прохода.");
innerDone++;
progress.update({stage:"Подгружаю внутренние прокрутки…",innerScrollers:innerDone,warnings:warnings.length,scrollLimitScreens:settings.scrollLimitScreens});
}
};
try{
await sweepVisibleInner();
rootResult=await sweepScroller(root,{
hardMaxSteps:INTERNAL.hardMaxRootScrollSteps,
limitScreens:settings.scrollLimitScreens,
delay:INTERNAL.scrollDelayMs,
keepEnd:true,
stopped:progress.stopped,
onStep:async(step)=>{
progress.update({
stage:settings.scrollLimitScreens?`Подгружаю страницу до ${settings.scrollLimitScreens} экранов…`:"Подгружаю страницу до конца…",
scrollStep:step,
scrollLimitScreens:settings.scrollLimitScreens,
innerScrollers:innerDone,
warnings:warnings.length
});
await sweepVisibleInner();
}
});
await sweepVisibleInner();
if(rootResult?.hitHardLimit){
warnings.push(`Автопрокрутка достигла аварийного предела ${INTERNAL.hardMaxRootScrollSteps} шагов. Страница, вероятно, бесконечная.`);
}
}catch(e){
warnings.push(`Предзагрузка страницы завершилась с ошибкой: ${e?.message||e}`);
}finally{
await restoreScrollState(state);
}
if(progress.stopped())warnings.push("Предзагрузка остановлена пользователем; сохраняется уже загруженное состояние.");
return {
root_steps:rootResult?.steps||0,
root_hit_user_limit:!!rootResult?.hitLimit,
root_hit_hard_limit:!!rootResult?.hitHardLimit,
inner_scrollers:innerDone,
scroll_state_count:state.length,
limit_screens:Number(settings.scrollLimitScreens||0)
};
}
async function waitForAssets(progress){
progress.update({stage:"Жду изображения и шрифты…"});
const pending=[...document.images].filter(img=>!img.complete).map(img=>new Promise(resolve=>{
const done=()=>resolve();
img.addEventListener("load",done,{once:true});
img.addEventListener("error",done,{once:true});
}));
const fontPromise=document.fonts?.ready?Promise.resolve(document.fonts.ready).catch(()=>{}):Promise.resolve();
await Promise.race([Promise.allSettled([...pending,fontPromise]),sleep(INTERNAL.waitImagesMs)]);
}
function syncFormState(src,dst){
if(src instanceof HTMLInputElement&&dst instanceof HTMLInputElement){
if(!["file","password","hidden"].includes(src.type))dst.setAttribute("value",src.value);else dst.removeAttribute("value");
if(src.checked)dst.setAttribute("checked","");else dst.removeAttribute("checked");
if(src.indeterminate)dst.setAttribute("data-ps-indeterminate","1");
}else if(src instanceof HTMLTextAreaElement&&dst instanceof HTMLTextAreaElement){
dst.textContent=src.value;
}else if(src instanceof HTMLSelectElement&&dst instanceof HTMLSelectElement){
[...dst.options].forEach((o,i)=>{
if(src.options[i]?.selected)o.setAttribute("selected","");else o.removeAttribute("selected");
});
}else if(src instanceof HTMLDetailsElement&&dst instanceof HTMLDetailsElement){
if(src.open)dst.setAttribute("open","");else dst.removeAttribute("open");
}
}
async function collectMotionTargets(){
const targets=new Set();
try{
for(const animation of document.getAnimations?.({subtree:true})||[]){
const target=animation?.effect?.target;
if(target instanceof Element&&!target.hasAttribute?.(UI_ATTR))targets.add(target);
if(targets.size>=INTERNAL.maxMotionComputedTargets)break;
}
}catch{}
if(targets.size<INTERNAL.maxMotionComputedTargets){
const all=[...document.querySelectorAll("body *")];
for(const el of all){
if(!(el instanceof HTMLElement||el instanceof SVGElement)||el.hasAttribute?.(UI_ATTR))continue;
const cs=getComputedStyle(el);
const transitionMs=(cs.transitionDuration||"").split(",").some(v=>parseFloat(v)>0);
const willChange=(cs.willChange||"").toLowerCase();
if(
(cs.animationName&&cs.animationName!=="none")||
(transitionMs&&/(transform|opacity|filter|top|left|right|bottom|width|height|color|background)/.test(cs.transitionProperty||""))||
(willChange&&willChange!=="auto"&&willChange!=="contents"&&willChange!=="scroll-position")
)targets.add(el);
if(targets.size>=INTERNAL.maxMotionComputedTargets)break;
}
}
if(targets.size<INTERNAL.maxMotionComputedTargets&&typeof MutationObserver!=="undefined"){
const touched=new Set();
const observer=new MutationObserver(records=>{
for(const rec of records){
const el=rec.target;
if(!(el instanceof Element)||el.hasAttribute?.(UI_ATTR))continue;
touched.add(el);
if(touched.size>=INTERNAL.maxMotionComputedTargets)break;
}
});
try{
observer.observe(document.documentElement,{
subtree:true,
attributes:true,
attributeFilter:["style","class","transform","x","y","cx","cy","d","points","viewBox"]
});
await sleep(INTERNAL.motionProbeMs);
}catch{}
observer.disconnect();
for(const el of touched){
if(!el.isConnected)continue;
targets.add(el);
if(targets.size>=INTERNAL.maxMotionComputedTargets)break;
}
}
return targets;
}
const MOTION_FREEZE_PROPS=[
"transform","transform-origin","translate","rotate","scale",
"opacity","filter","backdrop-filter","clip-path","mask-position","mask-size",
"offset-path","offset-distance","offset-rotate",
"top","right","bottom","left","width","height",
"background-color","background-position","background-size",
"color","border-color","box-shadow","text-shadow",
"fill","stroke","stroke-width","font-variation-settings"
];
function freezeComputedPresentation(src,dst){
if(!(src instanceof Element)||!(dst instanceof HTMLElement||dst instanceof SVGElement))return;
const cs=getComputedStyle(src);
for(const prop of MOTION_FREEZE_PROPS){
const value=cs.getPropertyValue(prop);
if(value&&value!=="auto")try{dst.style.setProperty(prop,value,"important")}catch{}
}
try{
dst.style.setProperty("animation","none","important");
dst.style.setProperty("transition","none","important");
dst.setAttribute("data-ps-frozen-motion","1");
}catch{}
}
function tryFreezeVideoFrame(src,dst,warnings){
if(!(src instanceof HTMLVideoElement)||!(dst instanceof HTMLVideoElement))return false;
try{
if(!src.videoWidth||!src.videoHeight)return false;
const canvas=document.createElement("canvas");
canvas.width=src.videoWidth;
canvas.height=src.videoHeight;
const ctx=canvas.getContext("2d");
if(!ctx)return false;
ctx.drawImage(src,0,0,canvas.width,canvas.height);
const img=document.createElement("img");
for(const a of [...dst.attributes])img.setAttribute(a.name,a.value);
img.src=canvas.toDataURL("image/png");
img.setAttribute("data-ps-frozen-video","1");
dst.replaceWith(img);
return true;
}catch(e){
warnings.push(`Кадр видео не удалось встроить; сохранено само видео: ${e?.message||e}`);
return false;
}
}
function tryFreezeAnimatedImageFrame(src,dst){
if(!(src instanceof HTMLImageElement)||!(dst instanceof HTMLImageElement))return false;
const url=src.currentSrc||src.src||"";
if(!/\.gif(?:[?#]|$)/i.test(url))return false;
try{
const w=Math.max(1,src.naturalWidth||Math.round(src.getBoundingClientRect().width));
const h=Math.max(1,src.naturalHeight||Math.round(src.getBoundingClientRect().height));
const canvas=document.createElement("canvas");
canvas.width=w;canvas.height=h;
const ctx=canvas.getContext("2d");
if(!ctx)return false;
ctx.drawImage(src,0,0,w,h);
const img=dst.cloneNode(false);
img.removeAttribute("srcset");
img.src=canvas.toDataURL("image/png");
img.setAttribute("data-ps-frozen-animated-image","1");
dst.replaceWith(img);
return true;
}catch{return false}
}
function copyRuntimeState(src,dst,warnings,motionTargets){
syncFormState(src,dst);
if(motionTargets?.has(src)&&dst instanceof Element)freezeComputedPresentation(src,dst);
if(src instanceof HTMLElement&&dst instanceof HTMLElement){
const cs=getComputedStyle(src);
const scrollable=isMeaningfulScroller(src)||src.scrollTop||src.scrollLeft;
if(scrollable){
dst.setAttribute("data-ps-scroll-top",String(src.scrollTop||0));
dst.setAttribute("data-ps-scroll-left",String(src.scrollLeft||0));
}
if(src===document.activeElement)dst.setAttribute("data-ps-focused","1");
if(cs.visibility==="hidden")dst.setAttribute("data-ps-visibility","hidden");
}
if(src instanceof HTMLImageElement&&dst instanceof HTMLImageElement){
if(isTinyTrackingImage(src)){
dst.setAttribute("src",TRANSPARENT_PIXEL);
dst.removeAttribute("srcset");
dst.setAttribute("data-ps-tracker-neutralized","1");
}else if(!tryFreezeAnimatedImageFrame(src,dst)){
const current=src.currentSrc||src.src||src.getAttribute("src")||"";
if(current){dst.setAttribute("src",absUrl(current));dst.removeAttribute("srcset");dst.setAttribute("data-ps-image-url",absUrl(current));}
}
}
if(src instanceof HTMLVideoElement&&dst instanceof HTMLVideoElement){
if(!tryFreezeVideoFrame(src,dst,warnings)){
if(src.poster)dst.setAttribute("poster",absUrl(src.poster));
if(Number.isFinite(src.currentTime)&&src.currentTime>0)dst.setAttribute("data-ps-media-time",String(src.currentTime));
dst.setAttribute("data-ps-media-paused","1");
dst.removeAttribute("autoplay");
}
}
if(src instanceof HTMLCanvasElement&&dst instanceof HTMLCanvasElement){
try{
const img=document.createElement("img");
for(const a of [...dst.attributes])img.setAttribute(a.name,a.value);
img.src=src.toDataURL("image/png");
img.setAttribute("data-ps-frozen-canvas","1");
dst.replaceWith(img);
}catch(e){warnings.push(`Canvas не удалось заморозить: ${e?.message||e}`)}
}
}
function cloneOpenShadowRoots(srcRoot,dstRoot,warnings){
const srcEls=[srcRoot,...srcRoot.querySelectorAll("*")];
const dstEls=[dstRoot,...dstRoot.querySelectorAll("*")];
const count=Math.min(srcEls.length,dstEls.length);
for(let i=0;i<count;i++){
const src=srcEls[i],dst=dstEls[i];
if(!src?.shadowRoot||src.shadowRoot.mode!=="open")continue;
try{
const tpl=document.createElement("template");
tpl.setAttribute("shadowrootmode","open");
try{
const adopted=[...src.shadowRoot.adoptedStyleSheets||[]]
.map(sheet=>{try{return [...sheet.cssRules].map(r=>r.cssText).join("\n")}catch{return ""}})
.filter(Boolean);
if(adopted.length){
const st=document.createElement("style");
st.setAttribute("data-ps-adopted-shadow-css","1");
st.textContent=rewriteCssUrls(adopted.join("\n"),location.href);
tpl.content.append(st);
}
}catch{}
for(const node of [...src.shadowRoot.childNodes])tpl.content.append(node.cloneNode(true));
dst.prepend(tpl);
}catch(e){warnings.push(`Open Shadow DOM не сериализован: ${e?.message||e}`)}
}
}
function rewriteCssUrls(css,baseUrl){
let out=String(css||"");
out=out.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi,(m,q,url)=>{
const v=trim(url);
if(!v||/^(?:data:|blob:|#)/i.test(v))return m;
return `url("${absUrl(v,baseUrl).replace(/"/g,"%22")}")`;
});
out=out.replace(/@import\s+(['"])(.*?)\1/gi,(m,q,url)=>`@import "${absUrl(url,baseUrl).replace(/"/g,"%22")}"`);
return out;
}
async function fetchTextWithTimeout(url,timeoutMs){
const ctrl=new AbortController();
const timer=setTimeout(()=>ctrl.abort(),timeoutMs);
try{
const target=new URL(url,location.href);
const same=target.origin===location.origin;
const res=await fetch(target.href,{credentials:same?"include":"omit",mode:"cors",cache:"force-cache",signal:ctrl.signal});
if(!res.ok)throw new Error(`HTTP ${res.status}`);
return await res.text();
}finally{clearTimeout(timer)}
}
function readLiveStylesheetCss(href){
const target=absUrl(href);
try{
for(const sheet of [...document.styleSheets]){
const ownerHref=sheet.href?absUrl(sheet.href):"";
if(!ownerHref||ownerHref!==target)continue;
try{return [...sheet.cssRules].map(rule=>rule.cssText).join("\n")}
catch{return ""}
}
}catch{}
return "";
}
function isLikelyTrackingResource(url){
const s=String(url||"").toLowerCase();
return /(?:counter\.yadro\.ru|dspgate\.ru\/pixel|\/pixel(?:[/?#]|$)|\/hit(?:[/?#]|$)|analytics|metrika|doubleclick)/i.test(s);
}
function isTinyTrackingImage(img){
if(!(img instanceof HTMLImageElement))return false;
const w=Number(img.naturalWidth||img.width||img.getAttribute("width")||0);
const h=Number(img.naturalHeight||img.height||img.getAttribute("height")||0);
return (w>0&&w<=3&&h>0&&h<=3)||isLikelyTrackingResource(img.currentSrc||img.src||"");
}
const TRANSPARENT_PIXEL="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";
function createResourceEmbedder(warnings,external,progress){
const cache=new Map();
let bytes=0,embedded=0,failed=0,skippedTracking=0;
const limit=INTERNAL.maxEmbeddedMb*1048576;
const blobToDataUrl=blob=>new Promise((resolve,reject)=>{
const r=new FileReader();r.onload=()=>resolve(String(r.result||""));r.onerror=()=>reject(r.error||new Error("FileReader error"));r.readAsDataURL(blob);
});
async function fetchData(url,meta={}){
if(!url||url.startsWith("data:"))return url;
if(isLikelyTrackingResource(url)){
skippedTracking++;
return TRANSPARENT_PIXEL;
}
if(cache.has(url))return cache.get(url);
const p=(async()=>{
if(bytes>=limit)throw new Error(`достигнут лимит ${INTERNAL.maxEmbeddedMb} МБ`);
const ctrl=new AbortController();
const timer=setTimeout(()=>ctrl.abort(),INTERNAL.resourceTimeoutMs);
try{
const target=new URL(url,location.href);
const same=target.origin===location.origin;
const res=await fetch(target.href,{credentials:same?"include":"omit",mode:"cors",cache:"force-cache",signal:ctrl.signal});
if(!res.ok)throw new Error(`HTTP ${res.status}`);
const blob=await res.blob();
if(bytes+blob.size>limit)throw new Error("превышен лимит встроенных ресурсов");
const data=await blobToDataUrl(blob);
bytes+=blob.size;embedded++;
return data;
}finally{clearTimeout(timer)}
})().catch(e=>{
failed++;
external.push(`${meta.kind||"Ресурс"} оставлен внешним ${url}: ${e?.message||e}`);
return url;
});
cache.set(url,p);
return p;
}
return {fetchData,stats:()=>({bytes,embedded,failed,cached:cache.size,skipped_tracking:skippedTracking})};
}
async function replaceAsync(text,re,fn){
const matches=[...String(text).matchAll(re)];
if(!matches.length)return String(text);
let out="",last=0;
for(const m of matches){
out+=String(text).slice(last,m.index);
out+=await fn(...m);
last=m.index+m[0].length;
}
return out+String(text).slice(last);
}
async function localizeCss(css,baseUrl,embedder,external,depth=0,optimizeCss=null){
let out=String(css||"");
if(optimizeCss)out=optimizeCss(out);
if(depth<3){
out=await replaceAsync(
out,
/@import\s+(?:url\(\s*)?(['"]?)([^'")\s]+)\1\s*\)?\s*([^;]*);/gi,
async(full,q,url,media)=>{
const absolute=absUrl(url,baseUrl);
try{
const imported=await fetchTextWithTimeout(absolute,INTERNAL.stylesheetTimeoutMs);
const localized=await localizeCss(imported,absolute,embedder,external,depth+1,optimizeCss);
const m=trim(media);
return m?`@media ${m}{\n${localized}\n}`:`\n${localized}\n`;
}catch(e){
external.push(`CSS @import оставлен внешним ${absolute}: ${e?.message||e}`);
return `@import url("${absolute.replace(/"/g,"%22")}")${trim(media)?` ${trim(media)}`:""};`;
}
}
);
}
out=await replaceAsync(
out,
/url\(\s*(['"]?)(.*?)\1\s*\)/gi,
async(full,q,url)=>{
const v=trim(url);
if(!v||/^(?:data:|blob:|#)/i.test(v))return full;
const absolute=absUrl(v,baseUrl);
const data=await embedder.fetchData(absolute,{kind:"CSS-ресурс"});
return `url("${String(data).replace(/"/g,"%22")}")`;
}
);
return out;
}
function splitSelectorList(value){
const out=[];let start=0,round=0,square=0,quote="";
const s=String(value||"");
for(let i=0;i<s.length;i++){
const ch=s[i];
if(quote){if(ch===quote&&s[i-1]!=="\\")quote="";continue}
if(ch==='"'||ch==="'"){quote=ch;continue}
if(ch==="(")round++;else if(ch===")")round=Math.max(0,round-1);
else if(ch==="[")square++;else if(ch==="]")square=Math.max(0,square-1);
else if(ch===","&&!round&&!square){out.push(s.slice(start,i));start=i+1}
}
out.push(s.slice(start));
return out.map(x=>x.trim()).filter(Boolean);
}
function selectorProbeVariant(selector){
return String(selector||"")
.replace(/::[a-z-]+(?:\([^)]*\))?/gi,"")
.replace(/:(?:hover|active|focus|focus-visible|focus-within|visited|link|target|checked|indeterminate|disabled|enabled|read-only|read-write|placeholder-shown|autofill|open|modal|fullscreen|picture-in-picture)(?![a-z-])(?:\([^)]*\))?/gi,"")
.trim();
}
function selectorUsedInClone(selectorText,clone){
for(const selector of splitSelectorList(selectorText)){
const variants=[selector,selectorProbeVariant(selector)].filter((x,i,a)=>x&&a.indexOf(x)===i);
for(const probe of variants){
try{
if(clone.matches?.(probe)||clone.querySelector?.(probe))return true;
}catch{
return true;
}
}
}
return false;
}
function normalizeFontFamilyName(value){
return String(value||"").trim().replace(/^['"]|['"]$/g,"").toLowerCase();
}
async function collectUsedFontFamilies(progress){
const used=new Set();
const all=[document.documentElement,...document.querySelectorAll("body *")];
const max=Math.min(all.length,16000);
progress.update({stage:"Анализирую используемые шрифты…"});
for(let i=0;i<max;i++){
const el=all[i];
if(!(el instanceof Element)||el.hasAttribute?.(UI_ATTR))continue;
try{
const cs=getComputedStyle(el);
if(cs.display==="none")continue;
for(const f of splitSelectorList((cs.fontFamily||"").replace(/,/g,",")))used.add(normalizeFontFamilyName(f));
for(const pseudo of ["::before","::after"]){
const ps=getComputedStyle(el,pseudo);
if(ps.content&&ps.content!=="none"&&ps.content!=="normal"){
for(const f of String(ps.fontFamily||"").split(","))used.add(normalizeFontFamilyName(f));
}
}
}catch{}
if(i&&i%500===0)await sleep(0);
}
return used;
}
function optimizeCssText(css,clone,usedFonts,stats){
const text=String(css||"");
if(!text.trim())return text;
let doc,style,rules;
try{
doc=document.implementation.createHTMLDocument("Page Snapshotter CSS parser");
style=doc.createElement("style");style.textContent=text;doc.head.append(style);
rules=[...(style.sheet?.cssRules||[])];
}catch{
stats.parse_failures++;
return text;
}
const serialize=rule=>{
stats.rules_seen++;
try{
if(rule.type===CSSRule.STYLE_RULE){
if(selectorUsedInClone(rule.selectorText,clone)){stats.rules_kept++;return rule.cssText}
stats.rules_removed++;return "";
}
if(typeof CSSRule.FONT_FACE_RULE==="number"&&rule.type===CSSRule.FONT_FACE_RULE){
const family=normalizeFontFamilyName(rule.style?.getPropertyValue("font-family")||"");
if(!family||usedFonts.has(family)){stats.rules_kept++;return rule.cssText}
stats.rules_removed++;return "";
}
if(
(typeof CSSRule.KEYFRAMES_RULE==="number"&&rule.type===CSSRule.KEYFRAMES_RULE)||
(typeof CSSRule.WEBKIT_KEYFRAMES_RULE==="number"&&rule.type===CSSRule.WEBKIT_KEYFRAMES_RULE)
){
stats.rules_removed++;return "";
}
if(rule.cssRules){
const children=[...rule.cssRules].map(serialize).filter(Boolean).join("\n");
if(!children){stats.rules_removed++;return ""}
const raw=String(rule.cssText||"");
const brace=raw.indexOf("{");
const prefix=brace>=0?raw.slice(0,brace).trim():"";
if(prefix){stats.rules_kept++;return `${prefix}{\n${children}\n}`}
}
stats.rules_kept++;
return rule.cssText||"";
}catch{
stats.rules_kept++;
return rule.cssText||"";
}
};
return rules.map(serialize).filter(Boolean).join("\n");
}
async function inlineStylesheets(clone,progress,warnings,external,embedder,detailMode="accurate",usedFonts=new Set()){
const links=[...clone.querySelectorAll('link[rel~="stylesheet"][href]')];
const inlineStyles=[...clone.querySelectorAll("style")];
let done=0,inlined=0;
const optimization={rules_seen:0,rules_kept:0,rules_removed:0,parse_failures:0};
const optimizeCss=detailMode==="compact"
?css=>optimizeCssText(css,clone,usedFonts,optimization)
:null;
progress.update({stage:`Сохраняю CSS: ${links.length}`,stylesheets:links.length,stylesheetsDone:0,warnings:warnings.length});
for(const link of links){
if(progress.stopped())break;
const href=absUrl(link.getAttribute("href")||"");
if(!href){done++;continue}
try{
const css=readLiveStylesheetCss(href)||await fetchTextWithTimeout(href,INTERNAL.stylesheetTimeoutMs);
const style=document.createElement("style");
style.setAttribute("data-ps-source-stylesheet",href);
if(link.media)style.media=link.media;
style.textContent=await localizeCss(css,href,embedder,external,0,optimizeCss);
link.replaceWith(style);
inlined++;
}catch(e){
link.setAttribute("href",href);
external.push(`CSS оставлен внешней ссылкой ${href}: ${e?.message||e}`);
}
done++;
progress.update({stylesheets:links.length,stylesheetsDone:done,warnings:warnings.length});
if(done%6===0)await sleep(0);
}
let inlineDone=0;
for(const style of inlineStyles){
if(progress.stopped())break;
if(style.hasAttribute("data-ps-source-stylesheet"))continue;
try{
let css=style.textContent||"";
if(optimizeCss)css=optimizeCss(css);
style.textContent=await localizeCss(css,location.href,embedder,external,0,null);
}catch(e){
warnings.push(`Не удалось обработать один встроенный блок CSS: ${e?.message||e}`);
}
inlineDone++;
if(inlineDone%8===0)await sleep(0);
}
return {
total:links.length,
inlined,
inline_styles_processed:inlineDone,
detail_mode:detailMode,
optimization:detailMode==="compact"?optimization:null
};
}
async function embedImages(clone,progress,warnings,external,embedder){
const imgs=[...clone.querySelectorAll("img[data-ps-image-url]")];
let cursor=0,done=0;
progress.update({stage:`Встраиваю изображения: ${imgs.length}`,images:imgs.length,imagesDone:0,warnings:warnings.length});
const workers=Array.from({length:Math.min(4,imgs.length||1)},async()=>{
while(cursor<imgs.length&&!progress.stopped()){
const img=imgs[cursor++];
const url=img.getAttribute("data-ps-image-url")||"";
if(url)img.setAttribute("src",await embedder.fetchData(url,{kind:"Изображение"}));
img.removeAttribute("data-ps-image-url");
done++;progress.update({images:imgs.length,imagesDone:done,warnings:warnings.length});
}
});
await Promise.all(workers);
return embedder.stats();
}
function removeDynamicCode(clone){
clone.querySelectorAll(`[${UI_ATTR}]`).forEach(x=>x.remove());
clone.querySelectorAll("template").forEach(t=>removeDynamicCode(t.content));
clone.querySelectorAll("script,noscript,object,embed").forEach(x=>x.remove());
clone.querySelectorAll("iframe").forEach(x=>{x.removeAttribute("srcdoc");x.setAttribute("sandbox","")});
clone.querySelectorAll('input[type="password"],input[type="hidden"]').forEach(x=>x.removeAttribute("value"));
clone.querySelectorAll("meta[http-equiv]").forEach(meta=>{
const v=(meta.getAttribute("http-equiv")||"").toLowerCase();
if(["refresh","content-security-policy"].includes(v))meta.remove();
});
clone.querySelectorAll('link[rel~="preload"],link[rel~="prefetch"],link[rel~="modulepreload"]').forEach(x=>x.remove());
for(const el of clone.querySelectorAll("*")){
for(const a of [...el.attributes]){
const safeRaster=el.tagName==="IMG"&&a.name.toLowerCase()==="src"&&/^data:image\/(?:png|jpeg|gif|webp|avif);base64,[a-z0-9+/=\s]+$/i.test(a.value);
if(/^on/i.test(a.name)||(!safeRaster&&["href","src","action","formaction","xlink:href"].includes(a.name.toLowerCase())&&/^(?:javascript|vbscript|data):/i.test(a.value.replace(/[\s\u0000-\u0020]/g,""))))el.removeAttribute(a.name);
}
}
}
function removeNonVisualDependencies(clone,detailMode){
if(detailMode!=="compact")return {removed:0};
let removed=0;
const selectors=[
"template:not([shadowrootmode])",
'link[rel~="icon"]','link[rel="manifest"]','link[rel="canonical"]','link[rel="alternate"]',
'link[rel="dns-prefetch"]','link[rel="preconnect"]',
'meta[property^="og:"]','meta[name^="twitter:"]'
];
for(const el of clone.querySelectorAll(selectors.join(","))){try{el.remove();removed++}catch{}}
try{
const walker=document.createTreeWalker(clone,NodeFilter.SHOW_COMMENT);
const comments=[];let n;
while((n=walker.nextNode()))comments.push(n);
comments.forEach(n=>{try{n.remove();removed++}catch{}});
}catch{}
return {removed};
}
function addSnapshotRuntime(clone,capturedAt,viewport,rootScroll){
let head=clone.querySelector("head");
if(!head){head=document.createElement("head");clone.prepend(head)}
head.querySelectorAll("base").forEach(x=>x.remove());
head.querySelectorAll('meta[charset]').forEach((x,i)=>{if(i>0)x.remove()});
if(!head.querySelector('meta[charset]')){
const charset=document.createElement("meta");
charset.setAttribute("charset","utf-8");
head.prepend(charset);
}
if(!head.querySelector('meta[name="viewport"]')){
const responsive=document.createElement("meta");
responsive.name="viewport";
responsive.content="width=device-width,initial-scale=1";
head.prepend(responsive);
}
const base=document.createElement("base");
base.href=location.href;
head.prepend(base);
const marker=document.createElement("meta");
marker.name="generator";
marker.content=`Page Snapshotter v${VERSION}`;
head.append(marker);
const captured=document.createElement("meta");
captured.name="page-snapshot-captured-at";
captured.content=capturedAt;
head.append(captured);
const vp=document.createElement("meta");
vp.name="page-snapshot-viewport";
vp.content=`${viewport.width}x${viewport.height};client=${viewport.clientWidth}x${viewport.clientHeight};dpr=${viewport.dpr}`;
head.append(vp);
clone.setAttribute("data-ps-window-scroll-x",String(rootScroll.x));
clone.setAttribute("data-ps-window-scroll-y",String(rootScroll.y));
const style=document.createElement("style");
style.textContent=`
html{scroll-behavior:auto!important}
[${UI_ATTR}]{display:none!important}
[data-ps-frozen-motion="1"]{animation:none!important;transition:none!important}
`;
head.append(style);
const script=document.createElement("script");
script.setAttribute("data-page-snapshot-runtime","1");
script.textContent=`(()=>{const apply=()=>{document.querySelectorAll('[data-ps-scroll-top],[data-ps-scroll-left]').forEach(el=>{const y=Number(el.getAttribute('data-ps-scroll-top')||0),x=Number(el.getAttribute('data-ps-scroll-left')||0);try{el.scrollTop=y;el.scrollLeft=x}catch{}});document.querySelectorAll('[data-ps-indeterminate="1"]').forEach(el=>{try{el.indeterminate=true}catch{}});document.querySelectorAll('[data-ps-media-time]').forEach(el=>{try{el.currentTime=Number(el.getAttribute('data-ps-media-time')||0);if(el.hasAttribute('data-ps-media-paused'))el.pause()}catch{}});const f=document.querySelector('[data-ps-focused="1"]');if(f)try{f.focus({preventScroll:true})}catch{};const root=document.documentElement;const x=Number(root.getAttribute('data-ps-window-scroll-x')||0),y=Number(root.getAttribute('data-ps-window-scroll-y')||0);try{scrollTo(x,y)}catch{}};const schedule=()=>requestAnimationFrame(()=>requestAnimationFrame(apply));if(document.readyState==='loading')addEventListener('DOMContentLoaded',schedule,{once:true});else schedule();addEventListener('load',schedule,{once:true});try{document.fonts?.ready?.then(schedule).catch(()=>{})}catch{}})();`;
(clone.querySelector("body")||clone).append(script);
}
function readDocumentAdoptedCss(){
try{
return [...document.adoptedStyleSheets||[]]
.map(sheet=>{try{return [...sheet.cssRules].map(r=>r.cssText).join("\n")}catch{return ""}})
.filter(Boolean);
}catch{return []}
}
async function buildHtmlSnapshot(progress,warnings,external,motionTargets,detailMode="accurate"){
const capturedAt=new Date().toISOString();
const viewport={
width:window.innerWidth,
height:window.innerHeight,
clientWidth:document.documentElement.clientWidth,
clientHeight:document.documentElement.clientHeight,
dpr:window.devicePixelRatio||1
};
const rootScroll={x:window.scrollX||0,y:window.scrollY||0};
const sourceRoot=document.documentElement;
const clone=sourceRoot.cloneNode(true);
const srcEls=[sourceRoot,...sourceRoot.querySelectorAll("*")];
const dstEls=[clone,...clone.querySelectorAll("*")];
const count=Math.min(srcEls.length,dstEls.length);
progress.update({stage:"Фиксирую состояние DOM…",elements:count,warnings:warnings.length});
for(let i=0;i<count;i++){
if(progress.stopped()&&i>0)break;
const src=srcEls[i],dst=dstEls[i];
if(src instanceof Element&&dst instanceof Element)copyRuntimeState(src,dst,warnings,motionTargets);
if((i+1)%240===0){progress.update({elements:count,warnings:warnings.length});await sleep(0)}
}
cloneOpenShadowRoots(sourceRoot,clone,warnings);
const adopted=readDocumentAdoptedCss();
if(adopted.length){
let head=clone.querySelector("head");
if(!head){head=document.createElement("head");clone.prepend(head)}
const st=document.createElement("style");
st.setAttribute("data-ps-adopted-document-css","1");
st.textContent=adopted.join("\n");
head.append(st);
}
removeDynamicCode(clone);
const compactDom=removeNonVisualDependencies(clone,detailMode);
const embedder=createResourceEmbedder(warnings,external,progress);
const usedFonts=detailMode==="compact"?await collectUsedFontFamilies(progress):new Set();
const css=await inlineStylesheets(clone,progress,warnings,external,embedder,detailMode,usedFonts);
const resources=progress.stopped()
?embedder.stats()
:await embedImages(clone,progress,warnings,external,embedder);
addSnapshotRuntime(clone,capturedAt,viewport,rootScroll);
const doctype=document.doctype
?`<!DOCTYPE ${document.doctype.name}${document.doctype.publicId?` PUBLIC "${document.doctype.publicId}"`:""}${document.doctype.systemId?` "${document.doctype.systemId}"`:""}>`
:"<!doctype html>";
const html=`${doctype}\n${clone.outerHTML}`;
return {
html,
inner_html_bytes:encoder.encode(html).length,
viewport_locked:false,
responsive:true,
detail_mode:detailMode,
capturedAt,
elements:count,
viewport,
rootScroll,
css,
resources,
compact_dom:compactDom,
motion_targets:motionTargets?.size||0
};
}
function mdEscapeText(value){
return String(value??"")
.replace(/\\/g,"\\\\")
.replace(/([`#*_\[\]<>])/g,"\\$1")
.replace(/(^|\s)([+-]|\d+[.)])(?=\s)/g,(_,space,marker)=>space+(marker.length===1?"\\"+marker:marker.slice(0,-1)+"\\"+marker.slice(-1)));
}
function markdownInlineCode(value){
const s=String(value??"").replace(/\r\n?/g,"\n");
const runs=s.match(/`+/g)||[];
const fence="`".repeat(Math.max(1,...runs.map(x=>x.length+1)));
const pad=/^`|`$|^\s|\s$/.test(s)&&!/^[ ]*$/.test(s)?" ":"";
return `${fence}${pad}${s}${pad}${fence}`;
}
function isTextVisibleElement(el){
if(!(el instanceof Element))return true;
if(el.hasAttribute(UI_ATTR)||el.closest?.(`[${UI_ATTR}]`))return false;
if(["SCRIPT","STYLE","NOSCRIPT","TEMPLATE"].includes(el.tagName))return false;
try{
const cs=getComputedStyle(el);
if(cs.display==="none"||cs.visibility==="hidden"||cs.visibility==="collapse")return false;
if(Number.parseFloat(cs.opacity||"1")<=0.001)return false;
}catch{}
return !el.hidden;
}
function renderedChildren(node){
if(typeof HTMLSlotElement!=="undefined"&&node instanceof HTMLSlotElement){
const assigned=node.assignedNodes?.({flatten:true})||[];
return assigned.length?assigned:[...node.childNodes];
}
if(node instanceof Element&&node.shadowRoot?.mode==="open")return [...node.shadowRoot.childNodes];
return [...(node.childNodes||[])];
}
function elementBlockLike(el){
try{
const d=getComputedStyle(el).display;
return /^(?:block|flex|grid|table|flow-root|list-item)/.test(d);
}catch{return false}
}
function inferredHeadingLevel(el,baseFontSize){
const tag=el.tagName?.toLowerCase?.()||"";
const semantic=tag.match(/^h([1-6])$/);
if(semantic)return Number(semantic[1]);
if(el.getAttribute?.("role")==="heading"){
const level=Number(el.getAttribute("aria-level")||0);
if(level>=1&&level<=6)return level;
}
if(!["div","p","span","section","header"].includes(tag))return 0;
if(el.closest?.("button,a,li,td,th,label,summary,nav"))return 0;
let text="";
try{text=trim(el.innerText||"")}catch{}
if(!text||text.length>150||text.includes("\n"))return 0;
try{
const cs=getComputedStyle(el);
const size=parseFloat(cs.fontSize||"0");
const weight=parseInt(cs.fontWeight,10)||(/bold/i.test(cs.fontWeight)?700:400);
if(weight<600||!size||!baseFontSize)return 0;
const r=size/baseFontSize;
if(r>=1.9)return 1;
if(r>=1.55)return 2;
if(r>=1.32)return 3;
if(r>=1.17)return 4;
}catch{}
return 0;
}
function markdownTable(el,ctx){
const rows=[...el.querySelectorAll("tr")].filter(row=>row.closest("table")===el&&isTextVisibleElement(row));
if(!rows.length)return "";
const matrix=[];
rows.forEach((row,r)=>{matrix[r]||=[];let c=0;for(const cell of [...row.children].filter(cell=>/^(TD|TH)$/.test(cell.tagName)&&isTextVisibleElement(cell))){while(matrix[r][c]!==undefined)c++;const rs=Math.max(1,Math.min(rows.length-r,cell.rowSpan||rows.length-r)),cs=Math.max(1,Math.min(256,cell.colSpan||1));for(let y=0;y<rs;y++){matrix[r+y]||=[];for(let x=0;x<cs;x++)matrix[r+y][c+x]=""}matrix[r][c]=renderMarkdownChildren(cell,ctx).replace(/\n+/g," ").replace(/\|/g,"\\|").trim();c+=cs;}});
const cols=Math.max(0,...matrix.map(r=>r.length));
if(!cols)return "";
const norm=r=>Array.from({length:cols},(_,i)=>r[i]||"");
const first=norm(matrix[0]);
const lines=[`| ${first.join(" | ")} |`,`| ${first.map(()=>"---").join(" | ")} |`];
for(const row of matrix.slice(1))lines.push(`| ${norm(row).join(" | ")} |`);
return `\n\n${lines.join("\n")}\n\n`;
}
function markdownList(el,ctx,ordered=false){
const items=[...el.children].filter(x=>x.tagName==="LI"&&isTextVisibleElement(x));
const lines=[];
let number=el.hasAttribute("start")?Number(el.getAttribute("start")):(el.reversed?items.length:1);
items.forEach((li,index)=>{
if(li.hasAttribute("value"))number=Number(li.getAttribute("value"));
const main=[],nested=[];
for(const child of renderedChildren(li)){
if(child instanceof Element&&/^(UL|OL)$/.test(child.tagName))nested.push(child);
else main.push(renderMarkdownNode(child,{...ctx,inList:true}));
}
const prefix=ordered?`${number}. `:"- ";
number+=el.reversed?-1:1;
const indent=" ".repeat(prefix.length);
const text=main.join("").trim();
const parts=(text||"").split("\n");
lines.push(prefix+(parts.shift()||""));
for(const line of parts)lines.push(indent+line);
for(const list of nested){
const nestedMd=markdownList(list,{...ctx,listDepth:(ctx.listDepth||0)+1},list.tagName==="OL").trim();
for(const line of nestedMd.split("\n"))lines.push(indent+line);
}
});
return `\n${lines.join("\n")}\n`;
}
function applyInferredInlineFormatting(el,text){
if(!text.trim())return text;
const tag=el.tagName?.toLowerCase?.()||"";
if(!["span","small","label","abbr","cite","mark"].includes(tag))return text;
try{
const cs=getComputedStyle(el);
const weight=parseInt(cs.fontWeight,10)||(/bold/i.test(cs.fontWeight)?700:400);
const italic=/italic|oblique/i.test(cs.fontStyle||"");
const strike=(cs.textDecorationLine||"").includes("line-through");
let out=text;
if(strike&&!/^~~[\s\S]*~~$/.test(out.trim()))out=wrapMarkdown(out,"~~");
if(italic&&!/^\*[\s\S]*\*$/.test(out.trim()))out=wrapMarkdown(out,"*");
if(weight>=600&&!/^\*\*[\s\S]*\*\*$/.test(out.trim()))out=wrapMarkdown(out,"**");
return out;
}catch{return text}
}
function renderMarkdownChildren(el,ctx){
return renderedChildren(el).map(node=>renderMarkdownNode(node,ctx)).join("");
}
function renderMarkdownNode(node,ctx){
if(node.nodeType===Node.TEXT_NODE)return mdEscapeText(String(node.nodeValue||"").replace(/\s+/g," "));
if(node.nodeType!==Node.ELEMENT_NODE)return "";
const el=node;
if(!isTextVisibleElement(el))return "";
ctx.stats.elements++;
const tag=el.tagName.toLowerCase();
if(tag==="br")return "  \n";
if(tag==="hr")return "\n\n---\n\n";
if(tag==="pre"){
const raw=String(el.textContent||"").replace(/\r\n?/g,"\n");
const klass=String(el.className||"");
const lang=(klass.match(/(?:language|lang)-([a-z0-9_+-]+)/i)||[])[1]||"";
const longest=Math.max(3,...(raw.match(/`+/g)||[]).map(x=>x.length+1));
const fence="`".repeat(longest);
return `\n\n${fence}${lang}\n${raw}${raw.endsWith("\n")?"":"\n"}${fence}\n\n`;
}
if(tag==="code")return markdownInlineCode(el.textContent||"");
if(tag==="table")return markdownTable(el,ctx);
if(tag==="ul")return markdownList(el,ctx,false);
if(tag==="ol")return markdownList(el,ctx,true);
if(tag==="blockquote"){
const body=renderMarkdownChildren(el,ctx).trim().split("\n").map(x=>`> ${x}`).join("\n");
return body?`\n\n${body}\n\n`:"";
}
if(tag==="img"){
const alt=trim(el.getAttribute("alt")||el.getAttribute("aria-label")||"");
return alt?mdEscapeText(alt):"";
}
if(tag==="input"){
const input=el;
if(["password","hidden"].includes(input.type))return "";
if(["checkbox","radio"].includes(input.type))return input.checked?"[x]":"[ ]";
const value=trim(input.value||input.getAttribute("value")||"");
return value?markdownInlineCode(value):"";
}
if(tag==="textarea"){
const value=String(el.value||el.textContent||"");
return value?markdownInlineCode(value):"";
}
if(tag==="select"){
const value=[...el.selectedOptions||[]].map(o=>trim(o.textContent)).filter(Boolean).join(", ");
return value?mdEscapeText(value):"";
}
if(tag==="iframe"){
const title=trim(el.getAttribute("title")||"");
return title?mdEscapeText(title):"";
}
const heading=inferredHeadingLevel(el,ctx.baseFontSize);
if(heading){
const body=renderMarkdownChildren(el,ctx).replace(/\n+/g," ").trim();
return body?`\n\n${"#".repeat(heading)} ${body}\n\n`:"";
}
let body=renderMarkdownChildren(el,ctx);
if(!body.trim()){
const fallback=trim(el.getAttribute?.("aria-label")||el.getAttribute?.("title")||"");
if(fallback&&["button","summary"].includes(tag))body=mdEscapeText(fallback);
}
if(tag==="a"){
const label=body.trim()||mdEscapeText(trim(el.getAttribute("aria-label")||""));
const href=absUrl(el.getAttribute("href")||"");
if(label&&/^(https?:|mailto:|tel:)/i.test(href)){ctx.stats.links++;return `${body.match(/^\s*/)[0]}[${label}](<${href.replace(/[<>\s\\]/g,c=>encodeURIComponent(c))}>)${body.match(/\s*$/)[0]}`}
return body||label;
}
if(tag==="strong"||tag==="b")return wrapMarkdown(body,"**");
if(tag==="em"||tag==="i")return wrapMarkdown(body,"*");
if(tag==="s"||tag==="strike"||tag==="del")return body.trim()?`~~${body.trim()}~~`:"";
if(tag==="mark")return body.trim()?`==${body.trim()}==`:"";
if(tag==="sub")return body.trim()?`~${body.trim()}~`:"";
if(tag==="sup")return body.trim()?`^${body.trim()}^`:"";
body=applyInferredInlineFormatting(el,body);
if(["p","article","section","main","header","footer","aside","nav","figure","figcaption","details","summary","dl","dt","dd","address"].includes(tag)||elementBlockLike(el)){
return body.trim()?`\n\n${body.trim()}\n\n`:"";
}
return body;
}
function wrapMarkdown(body,marker){const m=body.match(/^(\s*)([\s\S]*?)(\s*)$/);return m[2]?m[1]+marker+m[2]+marker+m[3]:body;}
function cleanMarkdown(value){return String(value||"").replace(/\r\n?/g,"\n").replace(/^\n+|\n+$/g,"")+"\n";}
async function buildMarkdownSnapshot(progress,warnings){
progress.update({stage:"Собираю текст и форматирование Markdown…",warnings:warnings.length});
const stats={elements:0,links:0};
let baseFontSize=16;
try{baseFontSize=parseFloat(getComputedStyle(document.body||document.documentElement).fontSize)||16}catch{}
const root=document.body||document.documentElement;
const markdown=cleanMarkdown(renderMarkdownChildren(root,{stats,baseFontSize,listDepth:0,inList:false}));
const words=(markdown.match(/[\p{L}\p{N}]+(?:[-’'][\p{L}\p{N}]+)*/gu)||[]).length;
const lines=markdown?markdown.split("\n").length-1:0;
return {markdown,chars:markdown.length,words,lines,links:stats.links,elements:stats.elements};
}
function waitForVideoFrame(video,timeout=1500){
return new Promise((resolve,reject)=>{let id;const timer=setTimeout(()=>{if(id!==undefined)video.cancelVideoFrameCallback?.(id);reject(new Error("Нет свежего кадра PNG-потока."))},timeout);if(typeof video.requestVideoFrameCallback!=="function"){clearTimeout(timer);reject(new Error("Браузер не поддерживает проверку свежих кадров."));return}id=video.requestVideoFrameCallback(()=>{clearTimeout(timer);resolve()})});
}
async function videoFromStream(stream){
const video=document.createElement("video");
video.muted=true;video.playsInline=true;video.autoplay=true;video.srcObject=stream;
await new Promise((resolve,reject)=>{
const timer=setTimeout(()=>reject(new Error("Таймаут запуска видеопотока PNG-захвата.")),6000);
video.onloadedmetadata=()=>{clearTimeout(timer);resolve()};
video.onerror=()=>{clearTimeout(timer);reject(new Error("Не удалось открыть видеопоток захвата вкладки."))};
});
await video.play();
await waitForVideoFrame(video,1500);
if(!video.videoWidth||!video.videoHeight)throw new Error("Поток захвата не содержит изображения.");
return video;
}
function uniquePositions(full,view){
const max=Math.max(0,full-view);
const out=[0];
if(max<=0)return out;
let p=0;
while(p<max){
p=Math.min(max,p+view);
if(p===out[out.length-1])break;
out.push(p);
}
return out;
}
function isCaptureCandidateVisible(el){
if(!(el instanceof HTMLElement||el instanceof SVGElement)||el.hasAttribute?.(UI_ATTR))return false;
const cs=getComputedStyle(el);
if(cs.display==="none"||cs.visibility==="hidden"||Number(cs.opacity||1)<0.01)return false;
const r=el.getBoundingClientRect();
if(r.width<4||r.height<4)return false;
if(r.right<0||r.bottom<0||r.left>innerWidth||r.top>innerHeight)return false;
return true;
}
function rectIsViewportAnchored(r1,r2,dx,dy,tol=INTERNAL.staticRectTolerance){
if(!r1||!r2)return false;
const stableX=Math.abs(r2.left-r1.left)<=tol&&Math.abs(r2.right-r1.right)<=tol;
const stableY=Math.abs(r2.top-r1.top)<=tol&&Math.abs(r2.bottom-r1.bottom)<=tol;
return stableY&&(Math.abs(dx)<5||stableX)&&Math.abs(dy)>40;
}
function reduceAnchoredRoots(elements){
const set=new Set(elements);
const out=[];
for(const el of elements){
let p=el.parentElement,covered=false;
while(p){
if(set.has(p)){covered=true;break}
p=p.parentElement;
}
if(!covered)out.push(el);
}
return out;
}
async function detectViewportAnchoredElements(progress){
const root=document.scrollingElement||document.documentElement;
const maxY=Math.max(0,root.scrollHeight-document.documentElement.clientHeight);
const original={x:window.scrollX||0,y:window.scrollY||0};
const fixed=new Set();
for(const el of document.querySelectorAll("body *")){
if(!isCaptureCandidateVisible(el))continue;
const cs=getComputedStyle(el);
if(cs.position==="fixed")fixed.add(el);
}
if(maxY<80){
return {elements:reduceAnchoredRoots([...fixed]),probe:{dy:0,empirical:0,fixed:fixed.size}};
}
window.scrollTo(0,0);
await sleep(INTERNAL.staticProbeDelayMs);
const viewportArea=Math.max(1,innerWidth*innerHeight);
const first=new Map();
for(const el of document.querySelectorAll("body *")){
if(!isCaptureCandidateVisible(el))continue;
const r=el.getBoundingClientRect();
const area=r.width*r.height;
const shapeLooksLikeChrome=
area<viewportArea*.58||
r.height<innerHeight*.48||
r.width<innerWidth*.48;
if(!shapeLooksLikeChrome)continue;
first.set(el,{left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height});
}
const probeY=Math.min(maxY,Math.max(180,Math.round(innerHeight*INTERNAL.staticProbeRatio)));
window.scrollTo(0,probeY);
await sleep(INTERNAL.staticProbeDelayMs);
const actualY=window.scrollY||0;
const empirical=[];
if(actualY>40){
for(const [el,r1] of first){
if(!el.isConnected||!isCaptureCandidateVisible(el))continue;
const r=el.getBoundingClientRect();
const r2={left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height};
if(rectIsViewportAnchored(r1,r2,0,actualY))empirical.push(el);
}
}
window.scrollTo(original.x,original.y);
await sleep(80);
const all=reduceAnchoredRoots([...new Set([...fixed,...empirical])]);
progress?.update?.({stage:`Найдено закреплённых элементов: ${all.length}`});
return {elements:all,probe:{dy:actualY,empirical:empirical.length,fixed:fixed.size}};
}
function createAnchoredHider(initialElements=[]){
const saved=new Map();
const hide=el=>{
if(!(el instanceof HTMLElement||el instanceof SVGElement)||saved.has(el)||el.hasAttribute?.(UI_ATTR))return;
for(const existing of saved.keys()){
if(existing.contains?.(el))return;
}
const style=el.style;
saved.set(el,{
opacity:style.getPropertyValue("opacity"),
opacityPriority:style.getPropertyPriority("opacity"),
pointerEvents:style.getPropertyValue("pointer-events"),
pointerPriority:style.getPropertyPriority("pointer-events")
});
style.setProperty("opacity","0","important");
style.setProperty("pointer-events","none","important");
};
initialElements.forEach(hide);
const hideNewFixed=()=>{
for(const el of document.querySelectorAll("body *")){
if(!isCaptureCandidateVisible(el))continue;
const cs=getComputedStyle(el);
if(cs.position==="fixed")hide(el);
}
};
const restore=()=>{
for(const [el,st] of saved){
if(!el?.isConnected)continue;
if(st.opacity)el.style.setProperty("opacity",st.opacity,st.opacityPriority||"");
else el.style.removeProperty("opacity");
if(st.pointerEvents)el.style.setProperty("pointer-events",st.pointerEvents,st.pointerPriority||"");
else el.style.removeProperty("pointer-events");
}
saved.clear();
};
return {hide,hideNewFixed,restore,count:()=>saved.size};
}
function copyComputedStyleInline(src,dst){
try{
const cs=getComputedStyle(src);
for(const prop of cs){
const value=cs.getPropertyValue(prop);
if(value)dst.style.setProperty(prop,value,cs.getPropertyPriority(prop)||"");
}
}catch{}
}
function freezeCanvasLive(canvas){
try{
const clone=canvas.cloneNode(false);
clone.width=canvas.width;
clone.height=canvas.height;
copyComputedStyleInline(canvas,clone);
const ctx=clone.getContext("2d");
if(!ctx)return null;
ctx.drawImage(canvas,0,0);
canvas.replaceWith(clone);
return {original:canvas,frozen:clone};
}catch{return null}
}
function freezeGifLive(img){
try{
const url=img.currentSrc||img.src||"";
if(!/\.gif(?:[?#]|$)/i.test(url))return null;
const rect=img.getBoundingClientRect();
if(rect.width<2||rect.height<2)return null;
const canvas=document.createElement("canvas");
const dpr=Math.max(1,devicePixelRatio||1);
canvas.width=Math.max(1,Math.round(rect.width*dpr));
canvas.height=Math.max(1,Math.round(rect.height*dpr));
copyComputedStyleInline(img,canvas);
const ctx=canvas.getContext("2d");
if(!ctx)return null;
ctx.scale(dpr,dpr);
ctx.drawImage(img,0,0,rect.width,rect.height);
img.replaceWith(canvas);
return {original:img,frozen:canvas};
}catch{return null}
}
function freezeLiveMotion(warnings,motionTargets=new Set()){
const animations=[];
try{
for(const a of document.getAnimations?.({subtree:true})||[]){
animations.push({a,playState:a.playState,currentTime:a.currentTime,playbackRate:a.playbackRate});
try{a.pause()}catch{}
}
}catch{}
const videos=[];
for(const v of document.querySelectorAll("video")){
videos.push({v,paused:v.paused,currentTime:v.currentTime});
try{v.pause()}catch{}
}
const svgRoots=[];
for(const svg of document.querySelectorAll("svg")){
if(typeof svg.pauseAnimations==="function"){
try{svg.pauseAnimations();svgRoots.push(svg)}catch{}
}
}
const replacements=[];
for(const canvas of [...document.querySelectorAll("canvas")]){
const frozen=freezeCanvasLive(canvas);
if(frozen)replacements.push(frozen);
}
for(const img of [...document.images]){
const frozen=freezeGifLive(img);
if(frozen)replacements.push(frozen);
}
const motionAttr="data-ps-live-motion-freeze";
const motionAttrs=[];
const motionRules=[];
const props=MOTION_FREEZE_PROPS;
let motionIndex=0;
for(const el of motionTargets){
if(!(el instanceof HTMLElement||el instanceof SVGElement)||!el.isConnected||el.hasAttribute?.(UI_ATTR))continue;
const id=String(++motionIndex);
const old=el.getAttribute(motionAttr);
motionAttrs.push({el,old});
el.setAttribute(motionAttr,id);
const cs=getComputedStyle(el);
const body=[];
for(const prop of props){
const value=cs.getPropertyValue(prop);
if(value&&value!=="auto"&&value!=="none")body.push(`${prop}:${value}!important`);
}
body.push("animation-play-state:paused!important");
body.push("transition:none!important");
motionRules.push(`[${motionAttr}="${id}"]{${body.join(";")}}`);
}
const style=document.createElement("style");
style.setAttribute(UI_ATTR,"1");
style.textContent=
"html{scroll-behavior:auto!important}*,*::before,*::after{animation-play-state:paused!important;caret-color:transparent!important}"+
motionRules.join("\n");
(document.head||document.documentElement).append(style);
const restore=()=>{
try{style.remove()}catch{}
for(const item of motionAttrs){
try{
if(item.old==null)item.el.removeAttribute(motionAttr);
else item.el.setAttribute(motionAttr,item.old);
}catch{}
}
for(let i=replacements.length-1;i>=0;i--){
const r=replacements[i];
try{if(r.frozen?.isConnected)r.frozen.replaceWith(r.original)}catch{}
}
for(const svg of svgRoots){try{svg.unpauseAnimations()}catch{}}
for(const item of videos){
try{
if(Number.isFinite(item.currentTime))item.v.currentTime=item.currentTime;
if(!item.paused)item.v.play().catch(()=>{});
}catch{}
}
for(const item of animations){
try{
item.a.playbackRate=item.playbackRate;
if(item.currentTime!=null)item.a.currentTime=item.currentTime;
if(item.playState==="running")item.a.play();
else if(item.playState==="paused")item.a.pause();
}catch{}
}
};
return {
restore,
animations:animations.length,
videos:videos.length,
svg:svgRoots.length,
replacements:replacements.length,
js_motion_targets:motionIndex
};
}
function getPngTargets(){return [...document.querySelectorAll("*")].filter(el=>!el.closest(`[${UI_ATTR}]`)&&!isRootScroller(el)&&isMeaningfulScroller(el)&&isTextVisibleElement(el)&&el.getBoundingClientRect().width>=80&&el.getBoundingClientRect().height>=60);}
function suspendScrollBehavior(){
const items=[document.documentElement,document.body,...document.querySelectorAll("*")].filter(Boolean).map(el=>({el,props:["scroll-behavior","scroll-snap-type","overflow-anchor"].map(k=>[k,el.style.getPropertyValue(k),el.style.getPropertyPriority(k)])}));
for(const {el} of items){el.style.setProperty("scroll-behavior","auto","important");el.style.setProperty("scroll-snap-type","none","important");el.style.setProperty("overflow-anchor","none","important")}
return ()=>{for(const {el,props} of items)for(const [k,v,p] of props){if(v)el.style.setProperty(k,v,p);else el.style.removeProperty(k)}};
}
async function captureLongPng(stream,progress,warnings,settings,target=document.scrollingElement||document.documentElement){
const track=stream?.getVideoTracks()[0];
if(!track||track.getSettings?.().displaySurface!=="browser")throw new Error("Выберите захват текущей вкладки браузера (не окна/экрана).");
if(track.readyState!=="live")throw new Error("Захват вкладки завершён.");
const state=captureScrollState(),restoreStyles=suspendScrollBehavior();
let video=null,ended=false,hider=null;const onEnded=()=>{ended=true};track.addEventListener?.("ended",onEnded);
progress.setCaptureHidden(true);
try{
video=await videoFromStream(stream);
const sx=video.videoWidth/innerWidth,sy=video.videoHeight/innerHeight;
if(Math.abs(sx/sy-1)>.025)throw new Error("Размер потока не соответствует текущей вкладке. Выберите эту вкладку и не меняйте масштаб/размер окна.");
const root=isRootScroller(target),api=scrollApi(target);
if(!root)target.scrollIntoView({block:"center",inline:"center",behavior:"instant"});
const vw=root?Math.min(innerWidth,document.documentElement.clientWidth):target.clientWidth,vh=root?innerHeight:target.clientHeight;
const fullW=target.scrollWidth,actualFullH=target.scrollHeight,limit=settings.scrollLimitScreens||0;
const fullH=limit>0?Math.min(actualFullH,Math.max(vh,limit*vh)):actualFullH;
const native=Math.min(sx,sy),requested=native*(settings.pngQuality==="75"?.75:settings.pngQuality==="50"?.5:1);
const scale=Math.min(requested,INTERNAL.pngMaxDimension/fullW,INTERNAL.pngMaxDimension/fullH,Math.sqrt(INTERNAL.pngMaxPixels/(fullW*fullH)));
if(scale<.08)throw new Error("Область слишком велика для PNG; уменьшите число экранов.");
const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.floor(fullW*scale));canvas.height=Math.max(1,Math.floor(fullH*scale));const ctx=canvas.getContext("2d",{alpha:false});if(!ctx)throw new Error("Canvas недоступен.");ctx.fillStyle="white";ctx.fillRect(0,0,canvas.width,canvas.height);
const xs=uniquePositions(fullW,vw),ys=uniquePositions(fullH,vh);let tile=0;
const chrome=[...document.querySelectorAll("body *")].filter(el=>!el.closest(`[${UI_ATTR}]`)&&el!==target&&!el.contains(target)&&(root||target.contains(el))&&["fixed","sticky"].includes(getComputedStyle(el).position)&&!isMeaningfulScroller(el)&&![...el.querySelectorAll("*")].some(isMeaningfulScroller));
hider=createAnchoredHider();
let coveredBottom=0;
for(const y of ys){let coveredRight=0,rowBottom=coveredBottom;for(const x of xs){
if(progress.stopped())throw new Error("STOPPED");if(ended||track.readyState!=="live")throw new Error("Захват вкладки завершён.");
api.set(x,y);await sleep(INTERNAL.pngFrameDelayMs);await waitForVideoFrame(video);
if(ended||track.readyState!=="live")throw new Error("Захват вкладки завершён.");
const ax=api.getX(),ay=api.getY();let left=0,top=0;
if(!root){const r=target.getBoundingClientRect();left=r.left+target.clientLeft;top=r.top+target.clientTop;if(left<0||top<0||left+vw>innerWidth+.5||top+vh>innerHeight+.5)throw new Error("Внутренняя область не помещается в окне. Увеличьте окно или уменьшите масштаб.");for(let parent=target.parentElement;parent&&parent!==document.body;parent=parent.parentElement){const cs=getComputedStyle(parent),r=parent.getBoundingClientRect();if(/hidden|clip|auto|scroll/.test(cs.overflow+cs.overflowX+cs.overflowY)&&(left<r.left||top<r.top||left+vw>r.right+.5||top+vh>r.bottom+.5))throw new Error("Область обрезана родителем; откройте её полностью перед PNG.")}}
if(Math.abs(video.videoWidth/innerWidth-sx)>.01||Math.abs(video.videoHeight/innerHeight-sy)>.01)throw new Error("Размер вкладки изменился во время PNG.");
const w=Math.min(vw,fullW-ax),h=Math.min(vh,fullH-ay);
// Edge tiles overlap because browsers clamp scrolling. Paint only new pixels,
// retaining already captured headers and content instead of overwriting them.
const skipX=Math.max(0,coveredRight-ax),skipY=Math.max(0,coveredBottom-ay);
if(w>skipX&&h>skipY){
ctx.drawImage(video,(left+skipX)*sx,(top+skipY)*sy,(w-skipX)*sx,(h-skipY)*sy,Math.round((ax+skipX)*scale),Math.round((ay+skipY)*scale),Math.round((ax+w)*scale)-Math.round((ax+skipX)*scale),Math.round((ay+h)*scale)-Math.round((ay+skipY)*scale));
// Hide an anchored element only after its complete rectangle was captured.
// Below-fold sticky headings must remain visible until their own first tile.
for(const el of chrome){const r=el.getBoundingClientRect();if(r.width>0&&r.height>0&&r.left>=left+skipX-.5&&r.top>=top+skipY-.5&&r.right<=left+w+.5&&r.bottom<=top+h+.5)hider.hide(el)}
}
coveredRight=Math.max(coveredRight,ax+w);rowBottom=Math.max(rowBottom,ay+h);
progress.update({stage:"Собираю PNG области…",pngTile:++tile,pngTiles:xs.length*ys.length,warnings:warnings.length});
}coveredBottom=rowBottom;}
const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error("Ошибка PNG-кодирования")),"image/png"));
return {blob,width:canvas.width,height:canvas.height,scale,requested_scale:requested,native_scale:native,quality:settings.pngQuality,full_css_width:fullW,full_css_height:fullH,actual_full_css_height:actualFullH,limit_screens:limit,tiles:tile,anchored_elements:0,anchored_probe:null};
}finally{hider?.restore();if(video){video.pause();video.srcObject=null}try{await restoreScrollState(state)}finally{restoreStyles();track.removeEventListener?.("ended",onEnded);progress.setCaptureHidden(false)}}
}
const CRC_TABLE=(()=>{
const table=new Uint32Array(256);
for(let n=0;n<256;n++){
let c=n;for(let k=0;k<8;k++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;table[n]=c>>>0;
}
return table;
})();
function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=CRC_TABLE[(c^b)&0xff]^(c>>>8);return (c^0xffffffff)>>>0}
function concat(parts){const total=parts.reduce((n,p)=>n+p.length,0),out=new Uint8Array(total);let o=0;for(const p of parts){out.set(p,o);o+=p.length}return out}
function zipStore(entries){
const locals=[],centrals=[];let offset=0;
const now=new Date(),year=Math.max(1980,now.getFullYear());
const dosTime=(now.getHours()<<11)|(now.getMinutes()<<5)|Math.floor(now.getSeconds()/2);
const dosDate=((year-1980)<<9)|((now.getMonth()+1)<<5)|now.getDate();
for(const entry of entries){
const name=encoder.encode(String(entry.name).replace(/\\/g,"/"));
const data=entry.data instanceof Uint8Array?entry.data:encoder.encode(String(entry.data??""));
const crc=crc32(data);
const local=new Uint8Array(30+name.length),lv=new DataView(local.buffer);
lv.setUint32(0,0x04034b50,true);lv.setUint16(4,20,true);lv.setUint16(6,0x0800,true);lv.setUint16(8,0,true);
lv.setUint16(10,dosTime,true);lv.setUint16(12,dosDate,true);lv.setUint32(14,crc,true);lv.setUint32(18,data.length,true);lv.setUint32(22,data.length,true);lv.setUint16(26,name.length,true);local.set(name,30);locals.push(local,data);
const central=new Uint8Array(46+name.length),cv=new DataView(central.buffer);
cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint16(8,0x0800,true);cv.setUint16(10,0,true);cv.setUint16(12,dosTime,true);cv.setUint16(14,dosDate,true);cv.setUint32(16,crc,true);cv.setUint32(20,data.length,true);cv.setUint32(24,data.length,true);cv.setUint16(28,name.length,true);cv.setUint32(42,offset,true);central.set(name,46);centrals.push(central);offset+=local.length+data.length;
}
const centralData=concat(centrals),end=new Uint8Array(22),ev=new DataView(end.buffer);
ev.setUint32(0,0x06054b50,true);ev.setUint16(8,entries.length,true);ev.setUint16(10,entries.length,true);ev.setUint32(12,centralData.length,true);ev.setUint32(16,offset,true);
return concat([...locals,centralData,end]);
}
function download(name,data,type){
const blob=data instanceof Blob?data:new Blob([data],{type});
const url=URL.createObjectURL(blob),a=document.createElement("a");
a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000);
}
async function run(){
if(window[RUN_FLAG]){alert(`Page Snapshotter v${VERSION} уже запущен.`);return}
window[RUN_FLAG]=true;
let progress=null,stream=null,motionFreeze=null;
try{
const choice=await settingsDialog();
if(!choice)return;
const settings=choice.settings;
const outputs=settings.outputs;
stream=choice.stream||null;
progress=progressDialog();
const warnings=[];let pngFailed=false;
const externalResources=[];
const startedAt=new Date().toISOString();
const originalTitle=document.title||location.hostname||"Page";
const originalUrl=location.href;
let preloadInfo=null;
if(settings.preload&&!progress.stopped())preloadInfo=await preloadPage(progress,warnings,settings);
if(!progress.stopped())await waitForAssets(progress);
const motionTargets=await collectMotionTargets();
motionFreeze=freezeLiveMotion(warnings,motionTargets);
const motionInfo={
computed_targets:motionTargets.size,
paused_animations:motionFreeze.animations,
paused_videos:motionFreeze.videos,
paused_svg_roots:motionFreeze.svg,
frozen_replacements:motionFreeze.replacements,
js_motion_targets:motionFreeze.js_motion_targets
};
let htmlSnap=null,pngSnap=null,markdownSnap=null;const pngRegions=[];
if(outputs.html&&!progress.stopped()){
htmlSnap=await buildHtmlSnapshot(progress,warnings,externalResources,motionTargets,settings.htmlDetail);
}
if(outputs.text&&!progress.stopped()){
markdownSnap=await buildMarkdownSnapshot(progress,warnings);
}
if(outputs.png&&!progress.stopped()){
try{
const nested=getPngTargets();const chosen=settings.pngTarget||"all";
const targets=chosen==="page"?[document.scrollingElement]:chosen.startsWith("nested:")?[choice.targetElement]:[document.scrollingElement,...nested];
for(const [i,target] of targets.entries()){try{if(!target||!target.isConnected||(!isRootScroller(target)&&!isMeaningfulScroller(target)))throw new Error("Выбранная область исчезла или перестала прокручиваться; повторите запуск.");const snap=await captureLongPng(stream,progress,warnings,settings,target);const name=isRootScroller(target)?"snapshot.png":`region-${i+1}.png`;pngRegions.push({name,snap});if(!pngSnap)pngSnap=snap;}catch(e){pngFailed=true;warnings.push(`PNG область ${i+1} не создана: ${e?.message||e}`);if(e?.message==="STOPPED")break;}}
}catch(e){
pngFailed=true;
if(e?.message==="STOPPED")warnings.push("PNG остановлен пользователем.");
else warnings.push(`PNG не создан: ${e?.message||e}`);
if(!outputs.html&&!outputs.text&&!pngRegions.length)throw e;
}
}
motionFreeze?.restore?.();
motionFreeze=null;
const base=safeFileName(`${originalTitle} - Page Snapshot - ${todayLocal()}`);
const htmlBytes=htmlSnap?encoder.encode(htmlSnap.html):null;
const pngBytes=pngSnap?new Uint8Array(await pngSnap.blob.arrayBuffer()):null;
const markdownBytes=markdownSnap?encoder.encode(markdownSnap.markdown):null;
const manifest={
snapshotter:{
name:"Universal Page Snapshotter",
version:VERSION,
started_at:startedAt,
captured_at:new Date().toISOString(),
timezone:Intl.DateTimeFormat().resolvedOptions().timeZone||null
},
page:{
title:originalTitle,
url:originalUrl,
origin:location.origin,
hostname:location.hostname,
viewport:{
inner_width:innerWidth,
inner_height:innerHeight,
client_width:document.documentElement.clientWidth,
client_height:document.documentElement.clientHeight,
dpr:devicePixelRatio||1
}
},
options:settings,
preload:preloadInfo,
motion:motionInfo,
partial:progress.stopped()||pngFailed,
html:htmlSnap?{
bytes:htmlBytes.length,
elements:htmlSnap.elements,
detail_mode:htmlSnap.detail_mode,
responsive:htmlSnap.responsive,
stylesheets:htmlSnap.css,
resources:htmlSnap.resources,
compact_dom:htmlSnap.compact_dom,
motion_targets:htmlSnap.motion_targets,
viewport_locked:false,
viewport:htmlSnap.viewport,
scroll:{x:htmlSnap.rootScroll.x,y:htmlSnap.rootScroll.y}
}:null,
markdown:markdownSnap?{
bytes:markdownBytes.length,
chars:markdownSnap.chars,
words:markdownSnap.words,
lines:markdownSnap.lines,
links:markdownSnap.links,
processed_elements:markdownSnap.elements
}:null,
png_regions:pngRegions.map(({name,snap})=>({name,width:snap.width,height:snap.height,tiles:snap.tiles})),
png:pngSnap?{
bytes:pngBytes.length,
width:pngSnap.width,
height:pngSnap.height,
scale:pngSnap.scale,
requested_scale:pngSnap.requested_scale,
native_scale:pngSnap.native_scale,
quality:pngSnap.quality,
full_css_width:pngSnap.full_css_width,
full_css_height:pngSnap.full_css_height,
actual_full_css_height:pngSnap.actual_full_css_height,
limit_screens:pngSnap.limit_screens,
tiles:pngSnap.tiles,
anchored_elements:pngSnap.anchored_elements,
anchored_probe:pngSnap.anchored_probe
}:null,
limitations:[
"Cross-origin iframe contents cannot be copied into HTML by a normal page script.",
"Closed Shadow DOM cannot be serialized.",
"Virtualized feeds may delete old DOM nodes while scrolling; a bookmarklet cannot reconstruct nodes the site itself has discarded.",
"PNG quality presets change output resolution only; they cannot create detail above the native tab-capture resolution.",
"Some JavaScript-driven or WebGL animations can only be frozen on a best-effort basis.",
"External assets that reject CORS remain external URLs in HTML; this is reported separately from actual snapshot warnings.",
"Compact HTML removes CSS rules that appear unrelated to the captured DOM. Rare state-dependent selectors may therefore be less complete than Accurate HTML.",
"Markdown contains text available in the loaded/rendered DOM; text discarded by virtualization or hidden inside cross-origin frames is unavailable."
],
external_resources:externalResources,
warnings
};
progress.update({stage:"Сохраняю файл…",warnings:warnings.length});
const selectedCount=[outputs.html&&!!htmlBytes,outputs.png&&!!pngBytes,outputs.text&&!!markdownBytes].filter(Boolean).length;
const files=[];
if(selectedCount>1||pngRegions.length>1){
const entries=[];
if(htmlBytes)entries.push({name:"snapshot.html",data:htmlBytes});
for(const {name,snap} of pngRegions)entries.push({name,data:new Uint8Array(await snap.blob.arrayBuffer())});
if(markdownBytes)entries.push({name:"page.md",data:markdownBytes});
entries.push({name:"manifest.json",data:encoder.encode(JSON.stringify(manifest,null,2))});
const filename=`${base}.zip`;
download(filename,zipStore(entries),"application/zip");
files.push(filename);
}else if(htmlBytes){
const filename=`${base}.html`;
download(filename,htmlBytes,"text/html;charset=utf-8");
files.push(filename);
}else if(pngSnap){
const filename=`${base}.png`;
download(filename,pngSnap.blob,"image/png");
files.push(filename);
}else if(markdownBytes){
const filename=`${base}.md`;
download(filename,markdownBytes,"text/markdown;charset=utf-8");
files.push(filename);
}else{
throw new Error("Ни один выбранный формат не был создан.");
}
progress.close();progress=null;
doneDialog(files,manifest);
}finally{
try{motionFreeze?.restore?.()}catch{}
progress?.close?.();
try{stream?.getTracks?.().forEach(t=>t.stop())}catch{}
delete window[RUN_FLAG];
}
}
run().catch(e=>{
console.error("[Page Snapshotter]",e);
alert(`Page Snapshotter: снимок не создан.\n\n${e?.message||e}`);
delete window[RUN_FLAG];
});
})();
