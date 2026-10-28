(()=>{"use strict";

const VERSION="2.2.0";
const RUN_FLAG="__VK_TOPIC_EXPORTER_V220_FINAL__";
const SETTINGS_KEY="vk-topic-exporter-v220-final-settings";
const encoder=new TextEncoder();

const DEFAULTS={
  scope:"mine",                 // mine | all | custom
  customAuthor:"",
  textFilter:"",
  dateFrom:"",
  dateTo:"",
  startOffset:0,
  maxPages:5,                   // 0 = все
  requestIntervalMs:1100,         // VK: не более одной однотипной страницы в секунду
  requestTimeoutMs:20000,
  retries:10,
  resume:false,
  fields:{
    post_id:true,
    author_name:true,
    author_id:true,
    author_slug:true,
    author_url:true,
    date_text:true,
    date_iso:true,
    message_url:true,
    text:true,
    likes:false,
    reply_to_post_id:false,
    mentions:false,
    links:false,
    attachments:true,
    source_offset:false,
    raw_html:false
  },
  formats:{md:true,csv:true,json:true},
  zip:true
};

const FIELD_LABELS={
  post_id:"ID сообщения",
  author_name:"Автор",
  author_id:"VK ID автора",
  author_slug:"Короткое имя автора",
  author_url:"Ссылка на автора",
  date_text:"Дата (как в VK)",
  date_iso:"Дата ISO",
  message_url:"Ссылка на сообщение",
  text:"Текст",
  likes:"Лайки",
  reply_to_post_id:"Ответ на сообщение",
  mentions:"Упоминания",
  links:"Ссылки",
  attachments:"Вложения",
  source_offset:"Offset страницы",
  raw_html:"HTML сообщения"
};

const trim=s=>String(s??"")
  .replace(/\u00a0/g," ")
  .replace(/\r\n?/g,"\n")
  .replace(/[ \t]+\n/g,"\n")
  .replace(/\n{3,}/g,"\n\n")
  .trim();

const sleep=ms=>new Promise(r=>setTimeout(r,ms));

const safeFileName=(value,fallback="VK Topic")=>{
  let s=trim(value)
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g,"_")
    .replace(/\s+/g," ")
    .replace(/[. ]+$/g,"")
    .trim();
  if(!s)s=fallback;
  if(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s))s="_"+s;
  return s.slice(0,150).replace(/[. ]+$/g,"")||fallback;
};

const absUrl=(href,base=location.href)=>{
  if(!href)return "";
  try{return new URL(href,base).href}catch{return trim(href)}
};

const todayLocal=()=>{
  const d=new Date();
  return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);
};

const csvCell=value=>{
  let s=value;
  if(Array.isArray(value)||value&&typeof value==="object")s=JSON.stringify(value);
  s=String(s??"");
  return `"${s.replace(/"/g,'""')}"`;
};

const fmtDuration=seconds=>{
  if(!Number.isFinite(seconds)||seconds<0)return "—";
  const s=Math.round(seconds);
  const h=Math.floor(s/3600),m=Math.floor((s%3600)/60),r=s%60;
  if(h)return `${h} ч ${m} мин`;
  if(m)return `${m} мин ${r} с`;
  return `${r} с`;
};

const RATE_LIMIT_RE=/(?:более одной однотипной страницы в секунду|too many.*same.*page|rate.?limit)/i;
const RESUME_SCHEMA="vkte-resume-1";
const CORE_RESUME_FIELDS=[
  "post_id","author_name","author_id","author_slug","author_url",
  "date_text","date_iso","message_url","text","source_offset","source_index"
];

function readJsonFile(file){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>{
      try{resolve(JSON.parse(String(reader.result||"")))}
      catch(e){reject(new Error("Не удалось разобрать JSON-файл: "+e.message))}
    };
    reader.onerror=()=>reject(reader.error||new Error("Ошибка чтения файла"));
    reader.readAsText(file,"utf-8");
  });
}

function normalizeNumericId(value){
  const s=trim(value);
  if(!s)return "";
  const m=s.match(/^(-?\d+)$/);
  return m?m[1]:"";
}

function normalizeSlug(value){
  let v=trim(value).toLowerCase();
  if(!v)return "";

  if(/^https?:/i.test(v)){
    try{
      v=new URL(v,location.href).pathname.replace(/^\/+/,"").split("/")[0]||"";
    }catch{}
  }

  return v.replace(/^@/,"").replace(/^\/+/,"").split(/[/?#]/)[0]||"";
}

function normalizeAuthorTarget(value){
  let v=trim(value);
  if(!v)return null;

  if(/^https?:/i.test(v)){
    try{v=new URL(v,location.href).pathname.replace(/^\/+/,"").split("/")[0]||""}
    catch{}
  }

  v=v.replace(/^@/,"").replace(/^\/+/,"").split(/[/?#]/)[0]||"";

  const id=v.match(/^(?:id)?(\d+)$/i)?.[1]||"";
  if(id)return {kind:"id",value:id};

  const slug=v.toLowerCase();
  if(!slug)throw new Error("Пустой идентификатор автора.");
  if(!/^[\p{L}\p{N}_.-]+$/u.test(slug)){
    throw new Error("Автор должен быть VK ID, username или ссылкой на профиль. Имя пользователя как идентификатор не используется.");
  }
  return {kind:"slug",value:slug};
}

function compileFilter(settings,currentUser){
  let author=null;

  if(settings.scope==="mine"){
    if(currentUser.id)author={kind:"id",value:String(currentUser.id)};
    else if(currentUser.slug)author={kind:"slug",value:normalizeSlug(currentUser.slug)};
    else throw new Error("Не удалось определить текущий VK ID или username.");
  }else if(settings.scope==="custom"){
    author=normalizeAuthorTarget(settings.customAuthor);
    if(!author)throw new Error("Укажите автора.");
  }

  const textTerms=trim(settings.textFilter)
    .split(/\n+/)
    .map(x=>trim(x).toLowerCase())
    .filter(Boolean);

  const normalized={
    scope:settings.scope,
    author:author?`${author.kind}:${author.value}`:null,
    text_terms:textTerms,
    date_from:settings.dateFrom||null,
    date_to:settings.dateTo||null
  };

  return {
    author,
    textTerms,
    dateFrom:settings.dateFrom||"",
    dateTo:settings.dateTo||"",
    normalized,
    signature:JSON.stringify(normalized)
  };
}

function isUnfilteredNormalizedFilter(f){
  return !!f && f.scope==="all" && !f.author &&
    (!Array.isArray(f.text_terms)||f.text_terms.length===0) &&
    !f.date_from && !f.date_to;
}

function legacyNormalizedFilter(payload){
  const f=payload?.filter||{};
  const scope=f.scope||"all";
  let author=null;

  if(scope==="mine")author=f.author?`legacy:${String(f.author).toLowerCase()}`:"legacy:mine";
  if(scope==="custom"&&f.author){
    try{
      const target=normalizeAuthorTarget(f.author);
      author=target?`${target.kind}:${target.value}`:null;
    }catch{
      author=`legacy:${String(f.author).toLowerCase()}`;
    }
  }

  const textTerms=trim(f.text||"")
    .split(/\n+/)
    .map(x=>trim(x).toLowerCase())
    .filter(Boolean);

  return {
    scope,
    author,
    text_terms:textTerms,
    date_from:f.date_from||null,
    date_to:f.date_to||null
  };
}

function availableMessageFields(messages){
  const set=new Set();
  for(const m of (messages||[]).slice(0,50)){
    if(!m||typeof m!=="object")continue;
    for(const k of Object.keys(m))set.add(k);
  }
  return set;
}

function repairImportedMessage(msg,currentUser){
  const out={...msg};
  out.author_slug=normalizeSlug(out.author_slug||out.author_url||"");

  if(!out.author_id && currentUser?.id && currentUser?.slug &&
     out.author_slug===normalizeSlug(currentUser.slug)){
    out.author_id=String(currentUser.id);
  }

  return out;
}

function validateAndNormalizeResumePayload(payload,topic,compiledFilter,fields,currentUser){
  if(!payload||typeof payload!=="object")throw new Error("Файл продолжения пуст.");

  if(String(payload.topic?.group_id)!==String(topic.group_id)||
     String(payload.topic?.topic_id)!==String(topic.topic_id)){
    throw new Error("Выбранный JSON относится к другому обсуждению.");
  }

  if(!Array.isArray(payload.messages))throw new Error("В JSON нет массива messages.");
  if(!Array.isArray(payload.failed_pages)){
    // Полный экспорт без ошибок всё равно можно использовать для локальной перефильтрации.
    payload={...payload,failed_pages:[]};
  }

  const isCheckpoint=payload.checkpoint?.schema===RESUME_SCHEMA;
  const previousNormalized=isCheckpoint
    ? payload.checkpoint.filter_normalized
    : legacyNormalizedFilter(payload);

  const previousSignature=JSON.stringify(previousNormalized||{});
  const sameFilter=previousSignature===compiledFilter.signature;
  const previousUnfiltered=isUnfilteredNormalizedFilter(previousNormalized);

  // Старые версии имели известный баг author_id у собственных сообщений.
  // Фильтрованный старый экспорт может уже не содержать часть нужных сообщений.
  if(!isCheckpoint && !previousUnfiltered){
    throw new Error(
      "Этот файл создан старой версией с активным фильтром. В старых версиях author_id собственных сообщений мог быть пустым, поэтому безопасно продолжать можно только из старого НЕФИЛЬТРОВАННОГО экспорта (Все сообщения, без текста/дат)."
    );
  }

  if(isCheckpoint && !sameFilter && !previousUnfiltered){
    throw new Error(
      "Фильтр отличается от предыдущего resume.json. Из фильтрованного checkpoint нельзя восстановить сообщения, которые раньше были отброшены. Используйте тот же фильтр или начните новый экспорт."
    );
  }

  const selectedFields=Object.keys(fields).filter(k=>fields[k]);
  const declaredFields=new Set(
    isCheckpoint
      ? [...(payload.checkpoint.selected_fields||[]),...CORE_RESUME_FIELDS]
      : [...availableMessageFields(payload.messages)]
  );

  const missing=selectedFields.filter(k=>!declaredFields.has(k));
  if(missing.length){
    throw new Error(
      `В файле продолжения нет выбранных сущностей: ${missing.join(", ")}. Отключите их либо начните новый экспорт.`
    );
  }

  const messages=payload.messages.map(m=>repairImportedMessage(m,currentUser));
  const failedPages=[...new Map(
    payload.failed_pages
      .map(x=>({offset:Number(x?.offset),error:String(x?.error||"")}))
      .filter(x=>Number.isFinite(x.offset))
      .map(x=>[x.offset,x])
  ).values()].sort((a,b)=>a.offset-b.offset);

  const previousScanned=Number(
    payload.stats?.scanned_messages ??
    payload.stats?.unique_messages ??
    messages.length
  )||messages.length;

  const allOffsets=Array.from(
    {length:Math.ceil(topic.total_messages/20)},
    (_,i)=>i*20
  );

  let completedOffsets=[];
  let pendingOffsets=[];

  if(isCheckpoint&&Array.isArray(payload.checkpoint.completed_offsets)){
    completedOffsets=[...new Set(
      payload.checkpoint.completed_offsets
        .map(Number)
        .filter(Number.isFinite)
    )].sort((a,b)=>a-b);
    const done=new Set(completedOffsets);
    pendingOffsets=allOffsets.filter(x=>!done.has(x));
  }else{
    const failedSet=new Set(failedPages.map(x=>x.offset));
    const oldLooksLikeFullAttempt=
      Number(payload.stats?.pages_total)===allOffsets.length &&
      Number(payload.stats?.pages_done)===allOffsets.length;

    if(oldLooksLikeFullAttempt){
      completedOffsets=allOffsets.filter(x=>!failedSet.has(x));
      pendingOffsets=allOffsets.filter(x=>failedSet.has(x));
    }else{
      // Старый частичный файл не содержит достаточно информации о всех успешных offset.
      // Безопасно ремонтируем только явно зафиксированные failed_pages.
      pendingOffsets=failedPages.map(x=>x.offset);
    }
  }

  return {
    source:payload,
    checkpoint:isCheckpoint,
    messages,
    failedPages,
    completedOffsets,
    pendingOffsets,
    previousScanned,
    previousNormalized,
    previousUnfiltered,
    sameFilter
  };
}

function getTopicInfo(){
  const u=new URL(location.href);
  const m=u.pathname.match(/topic-?(\d+)_(\d+)/i);
  if(!m)throw new Error("Откройте конкретное обсуждение VK вида /topic-123_456.");

  const total=Number(
    trim(document.querySelector("#bt_summary")?.textContent||"").replace(/\D/g,"")
  )||null;

  const title=trim(
    document.querySelector("#bt_title")?.textContent ||
    document.title.replace(/\s*[|—-]\s*(?:ВКонтакте|VK).*$/i,"")
  )||"VK Topic";

  return {
    group_id:m[1],
    topic_id:m[2],
    title,
    url:`${u.origin}${u.pathname}`,
    ajax_url:u.pathname,
    total_messages:total
  };
}

function getCurrentUser(){
  const box=document.querySelector(".submit_post_box[data-from-oid]");
  const numeric=trim(box?.getAttribute("data-from-oid")||"");

  const link=document.querySelector(
    ".post_field_user_link._post_field_author[href],a._post_field_author[href],a[href][data-from-oid]"
  );
  const href=link?.getAttribute("href")||"";
  const slug=normalizeSlug(href);

  let id="";
  if(/^\d+$/.test(numeric))id=numeric;
  else if(/^id\d+$/i.test(slug))id=slug.slice(2);

  return {
    id,
    slug,
    url:href?absUrl(href):""
  };
}

function textWithBreaks(node){
  if(!node)return "";
  const walk=n=>{
    if(n.nodeType===Node.TEXT_NODE)return n.nodeValue||"";
    if(n.nodeType!==Node.ELEMENT_NODE)return "";
    const tag=n.tagName.toLowerCase();
    if(["script","style","noscript"].includes(tag))return "";
    if(tag==="br")return "\n";
    const body=[...n.childNodes].map(walk).join("");
    if(["p","li","blockquote"].includes(tag))return `${body}\n`;
    return body;
  };
  return trim(walk(node));
}

function parseDateLocal(raw){
  const s=trim(raw).toLowerCase().replace(/,/g," ").replace(/\s+/g," ");
  if(!s)return "";

  const now=new Date();
  const pad=n=>String(n).padStart(2,"0");
  const time=s.match(/(?:\s|^)в?\s*(\d{1,2}):(\d{2})(?:\s|$)/);
  const hh=time?Number(time[1]):12;
  const mm=time?Number(time[2]):0;

  const localIso=(y,m,d)=>
    `${y}-${pad(m)}-${pad(d)}T${pad(hh)}:${pad(mm)}:00`;

  if(/^сегодня\b/.test(s)){
    return localIso(now.getFullYear(),now.getMonth()+1,now.getDate());
  }

  if(/^вчера\b/.test(s)){
    const d=new Date(now.getFullYear(),now.getMonth(),now.getDate()-1);
    return localIso(d.getFullYear(),d.getMonth()+1,d.getDate());
  }

  const months={
    "янв":1,"фев":2,"мар":3,"апр":4,"май":5,"мая":5,"июн":6,"июл":7,"авг":8,
    "сен":9,"сент":9,"окт":10,"ноя":11,"дек":12
  };

  const m=s.match(/(\d{1,2})\s+([а-яё.]+)(?:\s+(\d{4}))?/i);
  if(!m)return "";

  const mk=Object.keys(months).find(k=>m[2].replace(/\./g,"").startsWith(k));
  if(!mk)return "";

  let year=m[3]?Number(m[3]):now.getFullYear();
  const month=months[mk];
  const day=Number(m[1]);

  if(!m[3]){
    const candidate=new Date(year,month-1,day,hh,mm);
    if(candidate.getTime()>now.getTime()+36*3600*1000)year--;
  }

  return localIso(year,month,day);
}

function parseReplyOnclick(post){
  const a=post.querySelector(".bp_reply a[onclick*='Board.replyPost']");
  const raw=a?.getAttribute("onclick")||"";
  const m=raw.match(/Board\.replyPost\(\s*(\d+)\s*,\s*(-?\d+)\s*\)/);
  return m?{post_id:m[1],author_id:m[2]}:{post_id:"",author_id:""};
}

function authorSlugFromHref(href){
  if(!href)return "";
  try{
    return new URL(href,location.href).pathname.replace(/^\/+/,"").split("/")[0]||"";
  }catch{
    return href.replace(/^\/+/,"").split(/[/?#]/)[0]||"";
  }
}

function parsePostId(post){
  const id=post.id||"";
  const m=id.match(/^post-?\d+_(\d+)$/);
  if(m)return m[1];

  const d=post.querySelector(".bp_date[href*='post=']");
  if(d){
    try{return new URL(d.href,location.href).searchParams.get("post")||""}catch{}
  }
  return "";
}

function extractNumericAuthorIdFromAttrs(post){
  const attrs=["data-author-id","data-from-id","data-from-oid","data-user-id","data-uid"];

  const check=el=>{
    if(!el)return "";
    for(const attr of attrs){
      const v=trim(el.getAttribute?.(attr)||"");
      if(/^\d+$/.test(v))return v;
    }
    return "";
  };

  const direct=check(post);
  if(direct)return direct;

  const selector=attrs.map(a=>`[${a}]`).join(",");
  const nested=post.querySelector(selector);
  return check(nested);
}

function extractFastMeta(post,topic,currentUser,sourceOffset=0,sourceIndex=0){
  if(!(post instanceof Element)||!post.matches(".bp_post"))return null;

  const postId=parsePostId(post);
  if(!postId)return null;

  const authorEl=post.querySelector(".bp_author");
  if(!authorEl)return null;

  const authorHref=authorEl.getAttribute("href")||"";
  const authorSlug=normalizeSlug(authorHref);
  const authorName=trim(authorEl.textContent);

  let authorId=extractNumericAuthorIdFromAttrs(post);

  if(!authorId){
    const replyMeta=parseReplyOnclick(post);
    if(/^\d+$/.test(String(replyMeta.author_id||""))){
      authorId=String(replyMeta.author_id);
    }
  }

  if(!authorId){
    authorId=authorSlug.match(/^id(\d+)$/i)?.[1]||"";
  }

  // Ключевой фикс: у собственных сообщений кнопки «Ответить» может не быть.
  if(!authorId && currentUser?.id && currentUser?.slug &&
     authorSlug===normalizeSlug(currentUser.slug)){
    authorId=String(currentUser.id);
  }

  return {
    post_id:postId,
    author_name:authorName,
    author_id:authorId,
    author_slug:authorSlug,
    author_url:absUrl(authorHref),
    source_offset:sourceOffset,
    source_index:sourceIndex
  };
}

function fastAuthorMatches(meta,compiled){
  const target=compiled.author;
  if(!target)return true;
  if(target.kind==="id")return String(meta.author_id||"")===target.value;
  return normalizeSlug(meta.author_slug)===target.value;
}


function extractMentions(textEl){
  if(!textEl)return [];
  return [...textEl.querySelectorAll("a.mem_link")].map(a=>{
    const mention=a.getAttribute("mention")||"";
    const mentionId=a.getAttribute("mention_id")||"";
    const pm=mention.match(/bp-?\d+_(\d+)/);
    return {
      name:trim(a.textContent),
      author_ref:mentionId,
      author_url:absUrl(a.getAttribute("href")||""),
      post_id:pm?.[1]||""
    };
  });
}

function extractLinks(textEl){
  if(!textEl)return [];
  const out=[];
  for(const a of textEl.querySelectorAll("a[href]")){
    if(a.classList.contains("mem_link"))continue;
    const href=absUrl(a.getAttribute("href")||"");
    if(!href)continue;
    out.push({text:trim(a.textContent),url:href});
  }
  const seen=new Set();
  return out.filter(x=>!seen.has(x.url)&&(seen.add(x.url),true));
}

function extractAttachments(post,textEl){
  const content=post.querySelector(".bp_content");
  if(!content)return [];

  const out=[];

  for(const a of content.querySelectorAll("a")){
    if(textEl&&textEl.contains(a))continue;

    const onclick=a.getAttribute("onclick")||"";
    const href=a.getAttribute("href")||"";
    const style=a.getAttribute("style")||"";
    const photo=onclick.match(/showPhoto\(\s*['"]([^'"]+)['"]/);
    const bg=style.match(/background-image\s*:\s*url\((['"]?)(.*?)\1\)/i);

    if(photo||/page_post_thumb|photo/i.test(String(a.className||""))){
      const photoId=photo?.[1]||"";
      out.push({
        type:"photo",
        id:photoId,
        url:photoId?absUrl(`/photo${photoId}`):(href&&href!=="#"?absUrl(href):""),
        preview_url:bg?.[2]?absUrl(bg[2]):""
      });
    }else if(href&&/video|doc|audio|market/i.test(href+" "+String(a.className||""))){
      out.push({
        type:/video/i.test(href)?"video":
          /doc/i.test(href)?"document":
          /audio/i.test(href)?"audio":"link",
        id:"",
        url:absUrl(href),
        preview_url:""
      });
    }
  }

  for(const img of content.querySelectorAll("img[src]")){
    if(textEl&&textEl.contains(img))continue;
    out.push({
      type:"image",
      id:"",
      url:absUrl(img.getAttribute("src")),
      preview_url:""
    });
  }

  const seen=new Set();
  return out.filter(x=>{
    const k=`${x.type}|${x.id}|${x.url}|${x.preview_url}`;
    if(seen.has(k))return false;
    seen.add(k);
    return true;
  });
}

function extractFilteredPost(post,meta,topic,settings,compiled,stats){
  if(!fastAuthorMatches(meta,compiled)){
    stats.rejected_author++;
    return null;
  }

  const dateEl=post.querySelector(".bp_date");
  const textEl=post.querySelector(".bp_text");
  if(!dateEl||!textEl){
    stats.invalid_posts++;
    return null;
  }

  const dateText=trim(dateEl.textContent);
  const dateIso=parseDateLocal(dateText);

  if(compiled.dateFrom||compiled.dateTo){
    const d=dateIso.slice(0,10);
    if(!d){
      stats.rejected_content++;
      stats.unknown_dates++;
      return null;
    }
    if(compiled.dateFrom&&d<compiled.dateFrom){
      stats.rejected_content++;
      return null;
    }
    if(compiled.dateTo&&d>compiled.dateTo){
      stats.rejected_content++;
      return null;
    }
  }

  const text=textWithBreaks(textEl);
  if(compiled.textTerms.length){
    const lower=text.toLowerCase();
    if(!compiled.textTerms.some(term=>lower.includes(term))){
      stats.rejected_content++;
      return null;
    }
  }

  const messageHref=
    dateEl.getAttribute("href")||
    `/topic-${topic.group_id}_${topic.topic_id}?post=${meta.post_id}`;

  // Core нужен для корректного resume даже если часть сущностей выключена в выводе.
  const record={
    ...meta,
    date_text:dateText,
    date_iso:dateIso,
    message_url:absUrl(messageHref),
    text
  };

  const f=settings.fields;

  if(f.likes){
    record.likes=Number(
      post.querySelector(".like_btn[data-count]")?.getAttribute("data-count")||0
    )||0;
  }

  if(f.mentions||f.reply_to_post_id){
    const mentions=extractMentions(textEl);
    if(f.mentions)record.mentions=mentions;
    if(f.reply_to_post_id){
      record.reply_to_post_id=mentions.find(x=>x.post_id)?.post_id||"";
    }
  }

  if(f.links)record.links=extractLinks(textEl);
  if(f.attachments)record.attachments=extractAttachments(post,textEl);
  if(f.raw_html)record.raw_html=post.outerHTML;

  stats.full_extracted++;
  return record;
}

/* ---------- VK direct AJAX engine ---------- */

function collectHtmlStrings(value,out=[],seen=new Set(),depth=0){
  if(depth>10||value==null)return out;

  if(typeof value==="string"){
    if(
      value.includes("bp_post") ||
      value.includes("bp_text") ||
      value.includes("post-"+location.pathname.match(/topic-(\d+)_/)?.[1]+"_")
    ){
      out.push(value);
    }
    return out;
  }

  if(typeof value!=="object")return out;
  if(seen.has(value))return out;
  seen.add(value);

  if(Array.isArray(value)){
    for(const item of value)collectHtmlStrings(item,out,seen,depth+1);
  }else{
    for(const item of Object.values(value))collectHtmlStrings(item,out,seen,depth+1);
  }
  return out;
}

function parseAjaxArgs(args,topic,offset,settings,currentUser,compiled){
  const htmlParts=collectHtmlStrings(args);
  if(!htmlParts.length){
    throw new Error("VK AJAX ответ не содержит HTML .bp_post");
  }

  const wrapper=`<!doctype html><html><body><div id="vk-export-root">${htmlParts.join("\n")}</div></body></html>`;
  const doc=new DOMParser().parseFromString(wrapper,"text/html");
  const allNodes=[...doc.querySelectorAll(".bp_post")];

  // AJAX onDone иногда может содержать один и тот же HTML в нескольких аргументах.
  // Дедуплицируем страницу по стабильному post_id до валидации количества.
  const posts=[];
  const ids=new Set();
  for(const post of allNodes){
    const id=parsePostId(post);
    if(!id||ids.has(id))continue;
    ids.add(id);
    posts.push(post);
  }

  const pageStats={
    raw_posts:posts.length,
    invalid_posts:0,
    rejected_author:0,
    rejected_content:0,
    unknown_dates:0,
    full_extracted:0
  };

  const messages=[];
  const authors=new Set();

  posts.forEach((post,index)=>{
    const meta=extractFastMeta(post,topic,currentUser,offset,index);
    if(!meta){
      pageStats.invalid_posts++;
      return;
    }

    if(meta.author_id||meta.author_slug){
      authors.add(meta.author_id?`id:${meta.author_id}`:`slug:${meta.author_slug}`);
    }

    const record=extractFilteredPost(
      post,meta,topic,settings,compiled,pageStats
    );
    if(record)messages.push(record);
  });

  return {
    offset,
    rawCount:posts.length,
    postIds:[...ids],
    messages,
    authors:[...authors],
    pageStats
  };
}

function vkAjaxPage(topic,offset,timeoutMs,settings,currentUser,compiled){
  return new Promise((resolve,reject)=>{
    if(!window.ajax||typeof window.ajax.post!=="function"){
      reject(new Error("На странице не найден window.ajax.post"));
      return;
    }

    let settled=false;
    const finish=(fn,value)=>{
      if(settled)return;
      settled=true;
      clearTimeout(timer);
      fn(value);
    };

    const timer=setTimeout(()=>{
      finish(reject,new Error(`Таймаут AJAX offset=${offset}`));
    },timeoutMs);

    try{
      window.ajax.post(
        topic.ajax_url,
        {offset,part:1},
        {
          onDone:(...args)=>{
            try{
              finish(resolve,parseAjaxArgs(
                args,topic,offset,settings,currentUser,compiled
              ));
            }catch(e){
              finish(reject,e);
            }
          },
          onFail:(...args)=>{
            finish(
              reject,
              new Error(
                `VK AJAX onFail offset=${offset}: ${args.map(x=>trim(x)).filter(Boolean).join(" | ")||"неизвестная ошибка"}`
              )
            );
            return true;
          },
          cache:0
        }
      );
    }catch(e){
      finish(reject,e);
    }
  });
}

async function waitForRequestPermit(state){
  const now=performance.now();
  const wait=Math.max(0,state.nextAllowedAt-now);
  if(wait>0)await sleep(wait);
  if(state.stopped())throw new Error("STOPPED");

  const started=performance.now();
  state.nextAllowedAt=started+state.currentIntervalMs;
}

async function vkAjaxPageWithRetry(topic,offset,s,state,currentUser,compiled){
  let lastError=null;

  for(let attempt=0;attempt<=s.retries;attempt++){
    if(state.stopped())throw new Error("STOPPED");

    await waitForRequestPermit(state);

    try{
      const result=await vkAjaxPage(
        topic,offset,s.requestTimeoutMs,s,currentUser,compiled
      );

      const expected=Math.max(0,Math.min(20,topic.total_messages-offset));
      if(result.rawCount!==expected){
        throw new Error(
          `Неполная страница offset=${offset}: получено ${result.rawCount}, ожидалось ${expected}`
        );
      }

      state.successStreak++;

      // После серии успехов осторожно возвращаемся к базовому интервалу.
      if(state.successStreak>=40 && state.currentIntervalMs>s.requestIntervalMs){
        state.currentIntervalMs=Math.max(
          s.requestIntervalMs,
          state.currentIntervalMs-50
        );
        state.successStreak=0;
      }

      return result;
    }catch(e){
      lastError=e;
      if(e?.message==="STOPPED")throw e;

      const isRateLimit=RATE_LIMIT_RE.test(String(e?.message||e));

      if(isRateLimit){
        state.rateLimits++;
        state.successStreak=0;
        state.currentIntervalMs=Math.min(
          3000,
          Math.max(state.currentIntervalMs+150,1250)
        );
        state.nextAllowedAt=Math.max(
          state.nextAllowedAt,
          performance.now()+state.currentIntervalMs
        );
      }

      if(attempt>=s.retries)break;

      state.retriesDone++;

      const backoff=isRateLimit
        ? Math.max(2300,state.currentIntervalMs*2)
        : Math.min(10000,600*Math.pow(1.7,attempt));

      await sleep(backoff);
    }
  }

  throw lastError||new Error(`Не удалось получить offset=${offset}`);
}
/* ---------- Settings UI ---------- */

function loadSettings(){
  try{
    const saved=JSON.parse(localStorage.getItem(SETTINGS_KEY)||"{}");
    return {
      ...DEFAULTS,
      ...saved,
      fields:{...DEFAULTS.fields,...saved.fields},
      formats:{...DEFAULTS.formats,...saved.formats}
    };
  }catch{
    return JSON.parse(JSON.stringify(DEFAULTS));
  }
}

function saveSettings(s){
  try{
    const clean={...s,resume:false};
    delete clean.resumeFile;
    localStorage.setItem(SETTINGS_KEY,JSON.stringify(clean));
  }catch{}
}

function styleButton(el,primary=false){
  Object.assign(el.style,{
    border:"0",
    borderRadius:"9px",
    padding:"10px 14px",
    cursor:"pointer",
    fontWeight:"750",
    background:primary?"#78d5de":"#26343a",
    color:primary?"#071014":"#f3f7f8",
    boxShadow:primary?"0 8px 24px rgba(42,180,194,.22)":"none"
  });
}

function makeShell(width="min(800px,96vw)"){
  const back=document.createElement("div");
  Object.assign(back.style,{
    position:"fixed",
    inset:"0",
    zIndex:"2147483646",
    background:"radial-gradient(circle at 20% 10%,rgba(19,150,170,.18),transparent 35%),rgba(4,7,10,.84)",
    backdropFilter:"blur(8px)",
    display:"grid",
    placeItems:"center",
    padding:"18px",
    fontFamily:'"Segoe UI Variable Text","Trebuchet MS",sans-serif'
  });

  const panel=document.createElement("div");
  panel.setAttribute("role","dialog");
  panel.setAttribute("aria-modal","true");

  Object.assign(panel.style,{
    width,
    maxHeight:"92vh",
    overflow:"auto",
    background:"linear-gradient(155deg,#111a20 0%,#0a1015 60%,#10171a 100%)",
    color:"#f3f7f8",
    border:"1px solid rgba(121,213,222,.38)",
    borderRadius:"18px",
    padding:"22px",
    boxShadow:"0 28px 90px rgba(0,0,0,.68),inset 0 1px rgba(255,255,255,.06)",
    letterSpacing:".01em"
  });

  back.append(panel);
  document.body.append(back);
  return {back,panel};
}

function makeFieldset(title){
  const f=document.createElement("fieldset");
  Object.assign(f.style,{
    border:"1px solid #30434b",
    borderRadius:"12px",
    padding:"13px 14px",
    margin:"0 0 12px",
    background:"rgba(255,255,255,.025)"
  });

  const l=document.createElement("legend");
  l.textContent=title;
  f.append(l);
  return f;
}

function styleInput(el){
  Object.assign(el.style,{
    background:"#0b1318",
    border:"1px solid #31454d",
    color:"#f3f7f8",
    borderRadius:"8px",
    padding:"8px 9px",
    boxSizing:"border-box"
  });
  return el;
}

function checkLabel(text,input){
  const l=document.createElement("label");
  l.style.display="block";
  l.style.margin="5px 0";
  l.append(input,document.createTextNode(" "+text));
  return l;
}

async function settingsDialog(topic,currentUser){
  const s=loadSettings();

  return new Promise(resolve=>{
    const {back,panel}=makeShell();

    panel.innerHTML=`
      <div style="color:#78d5de;font:700 11px/1.2 ui-monospace,Consolas,monospace;letter-spacing:.18em;text-transform:uppercase;margin-bottom:8px">
        Final direct VK AJAX archive · v${VERSION}
      </div>
      <h2 style="margin:0 0 6px;font:600 27px/1.08 Georgia,serif;letter-spacing:-.02em">
        VK Topic Exporter
      </h2>
      <div data-topic style="color:#aebbc0;margin-bottom:12px;line-height:1.45"></div>
    `;

    panel.querySelector("[data-topic]").textContent=
      `${topic.title} · ${topic.total_messages?.toLocaleString("ru-RU")||"?"} сообщений`;

    const diag=document.createElement("div");
    Object.assign(diag.style,{
      padding:"10px 12px",
      borderRadius:"10px",
      background:window.ajax?.post?"rgba(75,180,120,.12)":"rgba(220,120,75,.12)",
      marginBottom:"12px",
      fontSize:"13px",
      lineHeight:"1.45"
    });

    diag.textContent=window.ajax?.post
      ? `Прямой AJAX доступен: window.ajax.post(). Запрос: POST ${topic.ajax_url} · offset=N · part=1. DOM страницы не используется для подгрузки.`
      : `window.ajax.post() не найден. Обновите классическую страницу обсуждения VK.`;

    panel.append(diag);

    const scope=makeFieldset("Что сохранять");
    const radios=[
      ["mine",`Только мои сообщения${currentUser.id?` (id${currentUser.id})`:""}`],
      ["all","Все сообщения"],
      ["custom","Сообщения выбранного автора"]
    ];

    for(const [v,t] of radios){
      const i=document.createElement("input");
      i.type="radio";
      i.name="scope";
      i.value=v;
      i.checked=s.scope===v;
      scope.append(checkLabel(t,i));
    }

    const custom=styleInput(document.createElement("input"));
    custom.placeholder="id123456 / username / @username / ссылка (строгое совпадение)";
    custom.value=s.customAuthor;
    custom.style.width="100%";
    custom.style.marginTop="7px";
    scope.append(custom);
    panel.append(scope);

    const filters=makeFieldset("Дополнительные фильтры");
    const grid=document.createElement("div");
    Object.assign(grid.style,{
      display:"grid",
      gridTemplateColumns:"1fr 1fr",
      gap:"8px"
    });

    const textFilter=styleInput(document.createElement("textarea"));
    textFilter.rows=2;
    textFilter.placeholder="Слова/фразы — по одной на строку";
    textFilter.value=s.textFilter;

    const dateFrom=styleInput(document.createElement("input"));
    dateFrom.type="date";
    dateFrom.value=s.dateFrom;

    const dateTo=styleInput(document.createElement("input"));
    dateTo.type="date";
    dateTo.value=s.dateTo;

    const box=(name,el)=>{
      const w=document.createElement("label");
      w.style.cssText="font-size:12px;color:#aebbc0";
      el.style.width="100%";
      w.append(document.createTextNode(name),document.createElement("br"),el);
      return w;
    };

    grid.append(
      box("Текст содержит",textFilter),
      document.createElement("div"),
      box("Дата от",dateFrom),
      box("Дата до",dateTo)
    );
    filters.append(grid);
    panel.append(filters);

    const entities=makeFieldset("Сущности в экспорте");
    const entityGrid=document.createElement("div");
    Object.assign(entityGrid.style,{
      display:"grid",
      gridTemplateColumns:"1fr 1fr",
      gap:"2px 12px"
    });

    const entityInputs={};
    for(const [key,label] of Object.entries(FIELD_LABELS)){
      const i=document.createElement("input");
      i.type="checkbox";
      i.checked=!!s.fields[key];
      entityInputs[key]=i;
      entityGrid.append(checkLabel(label,i));
    }

    entities.append(entityGrid);
    panel.append(entities);

    const engine=makeFieldset("Прямой AJAX");
    const engineGrid=document.createElement("div");
    Object.assign(engineGrid.style,{
      display:"grid",
      gridTemplateColumns:"repeat(3,1fr)",
      gap:"8px"
    });

    const startOffset=styleInput(document.createElement("input"));
    startOffset.type="number";
    startOffset.min="0";
    startOffset.step="20";
    startOffset.value=s.startOffset;

    const maxPages=styleInput(document.createElement("input"));
    maxPages.type="number";
    maxPages.min="0";
    maxPages.value=s.maxPages;

    const interval=styleInput(document.createElement("input"));
    interval.type="number";
    interval.min="1000";
    interval.max="5000";
    interval.step="50";
    interval.value=s.requestIntervalMs||1100;

    const timeout=styleInput(document.createElement("input"));
    timeout.type="number";
    timeout.min="3000";
    timeout.max="60000";
    timeout.value=s.requestTimeoutMs||20000;

    const retries=styleInput(document.createElement("select"));
    for(const n of [3,5,8,10,12,15,20]){
      const o=document.createElement("option");
      o.value=n;
      o.textContent=n;
      o.selected=Number(s.retries)===n;
      retries.append(o);
    }

    engineGrid.append(
      box("Стартовый offset",startOffset),
      box("Макс. страниц (0 = все)",maxPages),
      box("Минимальный интервал запросов, мс",interval),
      box("Таймаут запроса, мс",timeout),
      box("Повторов при ошибке",retries)
    );

    engine.append(engineGrid);

    const resumeWrap=document.createElement("div");
    resumeWrap.style.cssText="margin-top:12px;padding-top:10px;border-top:1px solid #30434b";

    const resumeCheck=document.createElement("input");
    resumeCheck.type="checkbox";
    resumeCheck.checked=false;

    const resumeLabel=checkLabel(
      "Продолжить из resume.json или старого НЕФИЛЬТРОВАННОГО topic.json",
      resumeCheck
    );

    const resumeFile=styleInput(document.createElement("input"));
    resumeFile.type="file";
    resumeFile.accept=".json,application/json";
    resumeFile.style.width="100%";
    resumeFile.style.marginTop="7px";
    resumeFile.disabled=true;

    resumeCheck.onchange=()=>{resumeFile.disabled=!resumeCheck.checked};

    resumeWrap.append(resumeLabel,resumeFile);
    engine.append(resumeWrap);

    const hint=document.createElement("div");
    hint.style.cssText="font-size:12px;color:#8fa1a8;margin-top:8px;line-height:1.4";
    hint.textContent=
      "VK ограничивает этот endpoint примерно одной однотипной страницей в секунду. " +
      "Финальная версия ставит rate gate перед КАЖДОЙ попыткой, проверяет ровно 20 сообщений на странице (кроме последней) и адаптивно замедляется при лимите. " +
      "Автор-фильтр компилируется один раз: ID сравнивается только с author_id, username — только с точным author_slug. Тяжёлые сущности извлекаются только после прохождения фильтра автора.";

    engine.append(hint);
    panel.append(engine);

    const formats=makeFieldset("Форматы");
    const fmtInputs={};

    for(const [k,label] of [
      ["md","Markdown (.md)"],
      ["csv","CSV UTF-8 BOM (.csv)"],
      ["json","JSON (.json)"]
    ]){
      const i=document.createElement("input");
      i.type="checkbox";
      i.checked=!!s.formats[k];
      fmtInputs[k]=i;
      formats.append(checkLabel(label,i));
    }

    const zip=document.createElement("input");
    zip.type="checkbox";
    zip.checked=!!s.zip;
    formats.append(checkLabel("Собрать выбранные форматы в один ZIP",zip));
    const zipHint=document.createElement("div");
    zipHint.style.cssText="font-size:12px;color:#8fa1a8;margin-top:7px";
    zipHint.textContent="Рекомендуется оставить ZIP включённым: в архив всегда добавляется resume.json для безопасного продолжения/ремонта экспорта.";
    formats.append(zipHint);
    panel.append(formats);

    const actions=document.createElement("div");
    Object.assign(actions.style,{
      display:"flex",
      justifyContent:"space-between",
      alignItems:"center",
      gap:"8px",
      marginTop:"14px"
    });

    const reset=document.createElement("button");
    reset.textContent="Сбросить настройки";
    styleButton(reset);

    const right=document.createElement("div");
    right.style.display="flex";
    right.style.gap="8px";

    const cancel=document.createElement("button");
    cancel.textContent="Отмена";
    styleButton(cancel);

    const start=document.createElement("button");
    start.textContent="Начать экспорт";
    styleButton(start,true);

    right.append(cancel,start);
    actions.append(reset,right);
    panel.append(actions);

    reset.onclick=()=>{
      localStorage.removeItem(SETTINGS_KEY);
      back.remove();
      resolve("reset");
    };

    cancel.onclick=()=>{
      back.remove();
      resolve(null);
    };

    start.onclick=()=>{
      if(!window.ajax?.post){
        alert("window.ajax.post не найден. Обновите страницу топика VK.");
        return;
      }

      const selectedFormats=
        Object.fromEntries(Object.entries(fmtInputs).map(([k,i])=>[k,i.checked]));

      if(!Object.values(selectedFormats).some(Boolean)){
        alert("Выберите хотя бы один формат.");
        return;
      }

      const selectedScope=
        panel.querySelector('[name="scope"]:checked')?.value||"mine";

      if(selectedScope==="mine"&&!currentUser.id&&!currentUser.slug){
        alert(
          "Не удалось определить ваш VK ID. " +
          "Выберите «Сообщения выбранного автора» и укажите профиль вручную."
        );
        return;
      }

      if(selectedScope==="custom"&&!trim(custom.value)){
        alert("Укажите автора.");
        return;
      }

      const out={
        scope:selectedScope,
        customAuthor:custom.value,
        textFilter:textFilter.value,
        dateFrom:dateFrom.value,
        dateTo:dateTo.value,
        startOffset:Math.max(0,Math.floor((Number(startOffset.value)||0)/20)*20),
        maxPages:Math.max(0,Number(maxPages.value)||0),
        requestIntervalMs:Math.max(1000,Number(interval.value)||1100),
        requestTimeoutMs:Math.max(3000,Number(timeout.value)||20000),
        retries:Math.max(0,Number(retries.value)||10),
        resume:resumeCheck.checked,
        resumeFile:resumeCheck.checked?(resumeFile.files?.[0]||null):null,
        fields:Object.fromEntries(
          Object.entries(entityInputs).map(([k,i])=>[k,i.checked])
        ),
        formats:selectedFormats,
        zip:zip.checked
      };

      if(out.resume&&!out.resumeFile){
        alert("Выберите предыдущий topic.json.");
        return;
      }

      saveSettings(out);
      back.remove();
      resolve(out);
    };
  });
}

function progressDialog(topic,totalPages){
  const {back,panel}=makeShell("min(680px,96vw)");

  panel.innerHTML=`
    <h2 style="margin:0 0 12px;font-size:20px">VK Topic Exporter v${VERSION}</h2>
    <div data-stats style="white-space:pre-line;line-height:1.55">Подготовка…</div>
    <div data-stage style="margin:14px 0;color:#a1a1aa">Начинаю прямой AJAX</div>
    <button data-stop>Остановить и сохранить найденное</button>
  `;

  const statsEl=panel.querySelector("[data-stats]");
  const stageEl=panel.querySelector("[data-stage]");
  const stop=panel.querySelector("[data-stop]");
  styleButton(stop);

  let stopped=false;
  stop.onclick=()=>{
    stopped=true;
    stop.disabled=true;
    stop.textContent="Останавливаю после текущих запросов…";
  };

  return {
    update(v={}){
      if(v.stage)stageEl.textContent=v.stage;

      const lines=[];
      if(v.pagesDone!=null){
        lines.push(`Страниц получено: ${v.pagesDone} / ${v.pagesTotal??totalPages}`);
      }
      if(v.loaded!=null){
        lines.push(
          `Сообщений просмотрено: ${v.loaded}`+
          `${topic.total_messages?` / ${topic.total_messages}`:""}`
        );
      }
      if(v.saved!=null)lines.push(`Сохранено после фильтров: ${v.saved}`);
      if(v.rejectedAuthor!=null)lines.push(`Быстро отброшено по автору: ${v.rejectedAuthor}`);
      if(v.fullExtracted!=null)lines.push(`Полностью разобрано сообщений: ${v.fullExtracted}`);
      if(v.intervalMs!=null)lines.push(`Интервал запросов: ${Math.round(v.intervalMs)} мс`);
      if(v.rateLimits!=null)lines.push(`Срабатываний лимита VK: ${v.rateLimits}`);
      if(v.retries!=null)lines.push(`Повторов запросов: ${v.retries}`);
      if(v.errors!=null)lines.push(`Неудачных страниц: ${v.errors}`);
      if(v.msgRate!=null)lines.push(`Текущая скорость: ${v.msgRate.toFixed(1)} сообщ./с`);
      if(v.pageRate!=null)lines.push(`Страниц в секунду: ${v.pageRate.toFixed(2)}`);
      if(v.elapsed!=null)lines.push(`Прошло: ${fmtDuration(v.elapsed)}`);
      if(v.eta!=null&&Number.isFinite(v.eta)){
        lines.push(`Примерно осталось: ${fmtDuration(v.eta)}`);
      }

      statsEl.textContent=lines.join("\n")||"Подготовка…";
    },
    stopped:()=>stopped,
    close:()=>back.remove()
  };
}

/* ---------- Direct collector ---------- */

async function collectDirect(topic,s,currentUser,compiled,progress,resumeInfo=null){
  const totalPagesAll=Math.ceil(topic.total_messages/20);

  let offsets=[];
  let importedMessages=[];
  let previousScanned=0;

  const totalOffsets=Array.from({length:totalPagesAll},(_,i)=>i*20);
  const completedOffsets=new Set(resumeInfo?.completedOffsets||[]);

  if(resumeInfo){
    importedMessages=resumeInfo.messages.slice();
    previousScanned=resumeInfo.previousScanned;
    offsets=resumeInfo.pendingOffsets.slice();
    if(s.maxPages)offsets=offsets.slice(0,s.maxPages);
  }else{
    const firstPage=Math.floor(s.startOffset/20);
    const availablePages=Math.max(0,totalPagesAll-firstPage);
    const pagesToRun=s.maxPages
      ? Math.min(s.maxPages,availablePages)
      : availablePages;

    offsets=Array.from({length:pagesToRun},(_,i)=>(firstPage+i)*20);
  }

  const state={
    pagesDone:0,
    errors:0,
    retriesDone:0,
    rateLimits:0,
    successStreak:0,
    currentIntervalMs:s.requestIntervalMs,
    nextAllowedAt:performance.now(),
    stopped:()=>progress.stopped()
  };

  const saved=[];
  const savedIds=new Set();
  const currentRunPostIds=new Set();
  const authors=new Set();
  const warnings=[];
  const failedPages=[];

  const scanStats={
    scanned_messages:previousScanned,
    rejected_author:0,
    rejected_content:0,
    invalid_posts:0,
    unknown_dates:0,
    full_extracted:0,
    duplicate_post_ids:0
  };

  // Импортируем старые результаты. Текущий строгий фильтр применяем снова.
  for(const original of importedMessages){
    const msg=repairImportedMessage(original,currentUser);
    const id=String(msg?.post_id||"");
    if(!id||savedIds.has(id))continue;

    // В unfiltered legacy/checkpoint разрешена новая локальная фильтрация.
    // В filtered checkpoint validateAndNormalizeResumePayload уже гарантировал тот же фильтр.
    let match=true;
    if(!fastAuthorMatches(msg,compiled))match=false;

    if(match&&(compiled.dateFrom||compiled.dateTo)){
      const d=String(msg.date_iso||"").slice(0,10);
      if(!d || (compiled.dateFrom&&d<compiled.dateFrom) || (compiled.dateTo&&d>compiled.dateTo)){
        match=false;
      }
    }

    if(match&&compiled.textTerms.length){
      const lower=String(msg.text||"").toLowerCase();
      if(!compiled.textTerms.some(term=>lower.includes(term)))match=false;
    }

    if(match){
      savedIds.add(id);
      saved.push(msg);
    }
  }

  const started=performance.now();
  const samples=[];

  const pushSample=()=>{
    const now=performance.now();
    samples.push({t:now,scanned:scanStats.scanned_messages,pages:state.pagesDone});
    const cutoff=now-30000;
    while(samples.length>2&&samples[0].t<cutoff)samples.shift();
  };

  const rates=()=>{
    if(samples.length<2)return {msg:0,page:0};
    const a=samples[0],b=samples[samples.length-1];
    const dt=(b.t-a.t)/1000;
    if(dt<=0)return {msg:0,page:0};
    return {
      msg:(b.scanned-a.scanned)/dt,
      page:(b.pages-a.pages)/dt
    };
  };

  const update=stage=>{
    pushSample();
    const elapsed=(performance.now()-started)/1000;
    const r=rates();
    const remaining=offsets.length-state.pagesDone;
    const eta=r.page>0?remaining/r.page:null;

    progress.update({
      stage,
      pagesDone:state.pagesDone,
      pagesTotal:offsets.length,
      loaded:scanStats.scanned_messages,
      saved:saved.length,
      intervalMs:state.currentIntervalMs,
      rateLimits:state.rateLimits,
      retries:state.retriesDone,
      errors:state.errors,
      msgRate:r.msg,
      pageRate:r.page,
      elapsed,
      eta,
      rejectedAuthor:scanStats.rejected_author,
      fullExtracted:scanStats.full_extracted
    });
  };

  const consume=result=>{
    scanStats.scanned_messages+=result.rawCount;
    scanStats.rejected_author+=result.pageStats.rejected_author;
    scanStats.rejected_content+=result.pageStats.rejected_content;
    scanStats.invalid_posts+=result.pageStats.invalid_posts;
    scanStats.unknown_dates+=result.pageStats.unknown_dates;
    scanStats.full_extracted+=result.pageStats.full_extracted;

    for(const id of result.postIds){
      if(currentRunPostIds.has(id))scanStats.duplicate_post_ids++;
      else currentRunPostIds.add(id);
    }

    for(const a of result.authors)authors.add(a);

    for(const msg of result.messages){
      const id=String(msg.post_id||"");
      if(!id||savedIds.has(id))continue;
      savedIds.add(id);
      saved.push(msg);
    }
  };

  pushSample();

  for(const offset of offsets){
    if(progress.stopped())break;

    update(`AJAX offset ${offset}`);

    try{
      const result=await vkAjaxPageWithRetry(
        topic,offset,s,state,currentUser,compiled
      );
      consume(result);
      completedOffsets.add(offset);
    }catch(e){
      if(e?.message==="STOPPED")break;

      state.errors++;
      failedPages.push({offset,error:e?.message||String(e)});
    }finally{
      state.pagesDone++;
      update(`Обработан offset ${offset}`);
    }
  }

  const failedErrorByOffset=new Map(failedPages.map(x=>[x.offset,x.error]));
  const missingOffsets=totalOffsets.filter(x=>!completedOffsets.has(x));
  const resumePages=missingOffsets.map(offset=>({
    offset,
    error:failedErrorByOffset.get(offset)||
      (progress.stopped()?"не обработано: экспорт остановлен":"не обработано в текущем диапазоне")
  }));

  if(failedPages.length){
    warnings.push(
      `Ошибок после всех повторов: ${failedPages.length}. Все недостающие offset сохранены в resume.json.`
    );
  }

  if(progress.stopped()){
    warnings.push("Экспорт остановлен пользователем; resume.json содержит все ещё не обработанные страницы.");
  }

  if(!progress.stopped() && missingOffsets.length && s.maxPages){
    warnings.push(
      `Тестовый/ограниченный диапазон завершён. До полного топика осталось страниц: ${missingOffsets.length}. Их можно продолжить через resume.json.`
    );
  }

  if(scanStats.unknown_dates){
    warnings.push(
      `У ${scanStats.unknown_dates} сообщений не удалось разобрать дату при активном фильтре дат; они были исключены.`
    );
  }

  if(scanStats.duplicate_post_ids){
    warnings.push(
      `Обнаружено ${scanStats.duplicate_post_ids} повторных post_id в разных полученных страницах.`
    );
  }

  saved.sort((a,b)=>Number(a.post_id)-Number(b.post_id));

  const elapsed=(performance.now()-started)/1000;
  const newlyScanned=Math.max(0,scanStats.scanned_messages-previousScanned);

  return {
    saved,
    authors,
    warnings,
    failedPages:resumePages,
    hardFailedPages:failedPages,
    completedOffsets:[...completedOffsets].sort((a,b)=>a-b),
    missingOffsets,
    partial:missingOffsets.length>0,
    stats:{
      pages_total:offsets.length,
      pages_done:state.pagesDone,
      completed_pages_total:completedOffsets.size,
      topic_pages_total:totalPagesAll,
      missing_pages_total:missingOffsets.length,
      scanned_messages:scanStats.scanned_messages,
      scanned_this_run:newlyScanned,
      exported:saved.length,
      unique_authors_this_run:authors.size,
      rejected_author:scanStats.rejected_author,
      rejected_content:scanStats.rejected_content,
      invalid_posts:scanStats.invalid_posts,
      full_extracted:scanStats.full_extracted,
      duplicate_post_ids:scanStats.duplicate_post_ids,
      failed_pages:failedPages.length,
      pending_pages:missingOffsets.length,
      retries:state.retriesDone,
      rate_limits:state.rateLimits,
      final_interval_ms:state.currentIntervalMs,
      elapsed_seconds:Number(elapsed.toFixed(2)),
      avg_messages_per_second:Number((newlyScanned/Math.max(elapsed,0.001)).toFixed(2)),
      resume_mode:!!resumeInfo,
      imported_messages:importedMessages.length,
      previous_scanned_messages:previousScanned
    }
  };
}
/* ---------- Export ---------- */

function projectMessage(msg,fields){
  const out={};
  for(const [k,on] of Object.entries(fields)){
    if(on)out[k]=msg[k];
  }
  return out;
}

function projectResumeMessage(msg,fields){
  const keys=new Set([
    ...CORE_RESUME_FIELDS,
    ...Object.keys(fields).filter(k=>fields[k])
  ]);
  const out={};
  for(const k of keys){
    if(Object.prototype.hasOwnProperty.call(msg,k))out[k]=msg[k];
  }
  return out;
}

function csvValue(k,v){
  if(k==="mentions"&&Array.isArray(v)){
    return v.map(
      x=>`${x.name}${x.post_id?` [post ${x.post_id}]`:""} ${x.author_url||""}`.trim()
    ).join("\n");
  }

  if(k==="links"&&Array.isArray(v)){
    return v.map(x=>`${x.text||""} ${x.url}`.trim()).join("\n");
  }

  if(k==="attachments"&&Array.isArray(v)){
    return v.map(
      x=>`${x.type}${x.id?` ${x.id}`:""} ${x.url||x.preview_url||""}`.trim()
    ).join("\n");
  }

  return v;
}

function toCsv(messages,fields){
  const cols=Object.keys(FIELD_LABELS).filter(k=>fields[k]);
  const rows=[
    cols.map(k=>csvCell(FIELD_LABELS[k])).join(";")
  ];

  for(const msg of messages){
    rows.push(
      cols.map(k=>csvCell(csvValue(k,msg[k]))).join(";")
    );
  }

  return "\ufeff"+rows.join("\r\n");
}

function toMarkdown(payload,fields){
  const t=payload.topic;

  const out=[
    `# ${t.title}`,"",
    "## Информация об экспорте","",
    `- Экспортёр: VK Topic Exporter v${VERSION}`,
    `- Двигатель: прямой VK AJAX`,
    `- URL: ${t.url}`,
    `- Всего сообщений в теме: ${t.total_messages||"не определено"}`,
    `- Страниц получено: ${payload.stats.pages_done} / ${payload.stats.pages_total}`,
    `- Сообщений просмотрено: ${payload.stats.scanned_messages}`,
    `- Сохранено после фильтров: ${payload.messages.length}`,
    `- Средняя скорость: ${payload.stats.avg_messages_per_second} сообщ./с`,
    `- Дата экспорта: ${payload.exported_at}`,
    ""
  ];

  out.push(
    "## Фильтр","",
    `- Область: ${payload.filter.scope}`,
    `- Автор: ${payload.filter.author||"—"}`,
    `- Текст: ${payload.filter.text||"—"}`,
    `- Дата: ${payload.filter.date_from||"—"} — ${payload.filter.date_to||"—"}`,
    ""
  );

  payload.messages.forEach((m,i)=>{
    out.push("---","",`## ${i+1}. Сообщение`,"");

    if(fields.author_name){
      const label=m.author_name||m.author_slug||m.author_id||"Неизвестно";
      out.push(
        `- **Автор:** ${
          fields.author_url&&m.author_url
            ? `[${label}](${m.author_url})`
            : label
        }`
      );
    }

    if(fields.author_id)out.push(`- **VK ID:** ${m.author_id||"—"}`);
    if(fields.author_slug)out.push(`- **Короткое имя:** ${m.author_slug||"—"}`);
    if(fields.date_text)out.push(`- **Дата:** ${m.date_text||"—"}`);
    if(fields.date_iso)out.push(`- **Дата ISO:** ${m.date_iso||"—"}`);
    if(fields.post_id)out.push(`- **ID сообщения:** ${m.post_id||"—"}`);
    if(fields.message_url)out.push(`- **Ссылка:** ${m.message_url||"—"}`);
    if(fields.likes)out.push(`- **Лайки:** ${m.likes??0}`);
    if(fields.reply_to_post_id&&m.reply_to_post_id){
      out.push(`- **Ответ на:** ${m.reply_to_post_id}`);
    }
    if(fields.source_offset)out.push(`- **Offset:** ${m.source_offset}`);

    out.push("");

    if(fields.text)out.push(m.text,"");

    if(fields.mentions&&m.mentions?.length){
      out.push(
        "### Упоминания","",
        ...m.mentions.map(
          x=>`- ${x.name}${x.post_id?` → post ${x.post_id}`:""}${x.author_url?` — ${x.author_url}`:""}`
        ),
        ""
      );
    }

    if(fields.links&&m.links?.length){
      out.push(
        "### Ссылки","",
        ...m.links.map(x=>`- [${x.text||x.url}](${x.url})`),
        ""
      );
    }

    if(fields.attachments&&m.attachments?.length){
      out.push(
        "### Вложения","",
        ...m.attachments.map(
          x=>`- ${x.type}${x.id?` ${x.id}`:""}: ${x.url||x.preview_url||"—"}`
        ),
        ""
      );
    }

    if(fields.raw_html){
      out.push(
        "<details><summary>HTML сообщения</summary>","",
        "```html",
        m.raw_html,
        "```","",
        "</details>",""
      );
    }
  });

  return out.join("\n").replace(/\n{4,}/g,"\n\n\n")+"\n";
}

function toJson(payload,fields){
  return JSON.stringify(
    {
      ...payload,
      messages:payload.messages.map(m=>projectMessage(m,fields))
    },
    null,
    2
  );
}

const crcTable=(()=>{
  const t=new Uint32Array(256);

  for(let i=0;i<256;i++){
    let c=i;
    for(let j=0;j<8;j++){
      c=(c&1)?0xedb88320^(c>>>1):c>>>1;
    }
    t[i]=c>>>0;
  }

  return t;
})();

const crc32=data=>{
  let c=0xffffffff;
  for(const b of data){
    c=crcTable[(c^b)&255]^(c>>>8);
  }
  return (c^0xffffffff)>>>0;
};

const concat=parts=>{
  const n=parts.reduce((a,b)=>a+b.length,0);
  const out=new Uint8Array(n);
  let p=0;

  for(const part of parts){
    out.set(part,p);
    p+=part.length;
  }

  return out;
};

function zipStore(entries){
  const locals=[];
  const centrals=[];
  let offset=0;

  const now=new Date();
  const yr=Math.max(1980,now.getFullYear());

  const dosTime=
    (now.getHours()<<11)|
    (now.getMinutes()<<5)|
    Math.floor(now.getSeconds()/2);

  const dosDate=
    ((yr-1980)<<9)|
    ((now.getMonth()+1)<<5)|
    now.getDate();

  for(const entry of entries){
    const name=encoder.encode(String(entry.name).replace(/\\/g,"/"));
    const data=
      entry.data instanceof Uint8Array
        ? entry.data
        : encoder.encode(String(entry.data??""));

    const crc=crc32(data);

    const local=new Uint8Array(30+name.length);
    const lv=new DataView(local.buffer);

    lv.setUint32(0,0x04034b50,true);
    lv.setUint16(4,20,true);
    lv.setUint16(6,2048,true);
    lv.setUint16(8,0,true);
    lv.setUint16(10,dosTime,true);
    lv.setUint16(12,dosDate,true);
    lv.setUint32(14,crc,true);
    lv.setUint32(18,data.length,true);
    lv.setUint32(22,data.length,true);
    lv.setUint16(26,name.length,true);
    local.set(name,30);

    locals.push(local,data);

    const cen=new Uint8Array(46+name.length);
    const cv=new DataView(cen.buffer);

    cv.setUint32(0,0x02014b50,true);
    cv.setUint16(4,20,true);
    cv.setUint16(6,20,true);
    cv.setUint16(8,2048,true);
    cv.setUint16(10,0,true);
    cv.setUint16(12,dosTime,true);
    cv.setUint16(14,dosDate,true);
    cv.setUint32(16,crc,true);
    cv.setUint32(20,data.length,true);
    cv.setUint32(24,data.length,true);
    cv.setUint16(28,name.length,true);
    cv.setUint32(42,offset,true);
    cen.set(name,46);

    centrals.push(cen);
    offset+=local.length+data.length;
  }

  const central=concat(centrals);
  const end=new Uint8Array(22);
  const ev=new DataView(end.buffer);

  ev.setUint32(0,0x06054b50,true);
  ev.setUint16(8,entries.length,true);
  ev.setUint16(10,entries.length,true);
  ev.setUint32(12,central.length,true);
  ev.setUint32(16,offset,true);

  return concat([...locals,central,end]);
}

function download(name,data,type){
  const blob=data instanceof Blob?data:new Blob([data],{type});
  const url=URL.createObjectURL(blob);

  const a=document.createElement("a");
  a.href=url;
  a.download=name;
  document.body.append(a);
  a.click();
  a.remove();

  setTimeout(()=>URL.revokeObjectURL(url),5000);
}

function doneDialog(filename,payload){
  const {back,panel}=makeShell("min(620px,96vw)");

  const h=document.createElement("h2");
  h.style.marginTop="0";
  h.textContent=payload.partial
    ? "Частичный экспорт сохранён"
    : "Экспорт завершён";
  panel.append(h);

  const d=document.createElement("div");
  d.style.whiteSpace="pre-line";
  d.textContent=
    `Страниц: ${payload.stats.pages_done} / ${payload.stats.pages_total}\n`+
    `Сообщений просмотрено: ${payload.stats.scanned_messages}\n`+
    `Сообщений в экспорте: ${payload.messages.length}\n`+
    `Средняя скорость: ${payload.stats.avg_messages_per_second} сообщ./с\n`+
    `Ошибок страниц: ${payload.stats.failed_pages}\n`+
    `Файл: ${filename}`;

  panel.append(d);

  if(payload.warnings.length){
    const details=document.createElement("details");
    details.style.marginTop="12px";

    const summary=document.createElement("summary");
    summary.textContent=`Предупреждения: ${payload.warnings.length}`;

    const pre=document.createElement("pre");
    pre.style.cssText=
      "white-space:pre-wrap;font-size:12px;color:#b9c6cb";

    pre.textContent=payload.warnings.join("\n");

    details.append(summary,pre);
    panel.append(details);
  }

  const b=document.createElement("button");
  b.textContent="Закрыть";
  b.style.marginTop="16px";
  styleButton(b,true);
  b.onclick=()=>back.remove();
  panel.append(b);
}

async function run(){
  if(window[RUN_FLAG]){
    alert("VK Topic Exporter FINAL уже запущен.");
    return;
  }

  window[RUN_FLAG]=true;
  let progress=null;

  try{
    const topic=getTopicInfo();
    const currentUser=getCurrentUser();

    let settings=await settingsDialog(topic,currentUser);

    if(settings==="reset"){
      delete window[RUN_FLAG];
      return run();
    }

    if(!settings)return;

    const compiled=compileFilter(settings,currentUser);

    let resumeInfo=null;
    if(settings.resume){
      const raw=await readJsonFile(settings.resumeFile);
      resumeInfo=validateAndNormalizeResumePayload(
        raw,topic,compiled,settings.fields,currentUser
      );
    }

    const totalPagesAll=Math.ceil(topic.total_messages/20);
    const firstPage=Math.floor(settings.startOffset/20);

    let totalPages;
    if(resumeInfo){
      totalPages=settings.maxPages
        ? Math.min(settings.maxPages,resumeInfo.pendingOffsets.length)
        : resumeInfo.pendingOffsets.length;
    }else{
      totalPages=settings.maxPages
        ? Math.min(settings.maxPages,totalPagesAll-firstPage)
        : totalPagesAll-firstPage;
    }

    progress=progressDialog(topic,totalPages);

    const result=await collectDirect(
      topic,settings,currentUser,compiled,progress,resumeInfo
    );

    const filterAuthor=compiled.author
      ? `${compiled.author.kind}:${compiled.author.value}`
      : "";

    const payload={
      exporter:{
        name:"VK Topic Exporter",
        version:VERSION,
        edition:"FINAL",
        engine:"vk_internal_ajax"
      },
      exported_at:new Date().toISOString(),
      timezone:Intl.DateTimeFormat().resolvedOptions().timeZone||null,
      topic,
      current_user:currentUser,
      ajax:{
        endpoint:topic.ajax_url,
        method:"POST",
        params:{
          offset:"N",
          part:1,
          al:"добавляется внутренним ajax.post VK"
        },
        rate_limit:"не более одной однотипной страницы в секунду",
        request_interval_ms:settings.requestIntervalMs,
        final_interval_ms:result.stats.final_interval_ms,
        adaptive:true
      },
      filter:{
        scope:settings.scope,
        author:filterAuthor,
        text:trim(settings.textFilter),
        date_from:settings.dateFrom||null,
        date_to:settings.dateTo||null
      },
      filter_normalized:compiled.normalized,
      stats:result.stats,
      failed_pages:result.failedPages,
      hard_failed_pages:result.hardFailedPages,
      pending_offsets:result.missingOffsets,
      partial:result.partial,
      warnings:result.warnings,
      messages:result.saved
    };

    const selectedFields=Object.keys(settings.fields).filter(k=>settings.fields[k]);
    const selectedFormats=Object.keys(settings.formats).filter(k=>settings.formats[k]);

    const resumePayload={
      checkpoint:{
        schema:RESUME_SCHEMA,
        exporter_version:VERSION,
        filter_normalized:compiled.normalized,
        filter_signature:compiled.signature,
        selected_fields:selectedFields,
        completed_offsets:result.completedOffsets,
        created_at:new Date().toISOString()
      },
      topic,
      current_user:currentUser,
      filter:payload.filter,
      stats:result.stats,
      failed_pages:result.failedPages,
      hard_failed_pages:result.hardFailedPages,
      pending_offsets:result.missingOffsets,
      partial:result.partial,
      warnings:result.warnings,
      messages:result.saved.map(m=>projectResumeMessage(m,settings.fields))
    };

    const base=safeFileName(
      `${topic.title} - VK Topic Export FINAL - ${todayLocal()}`
    );

    const entries=[];

    if(settings.formats.md){
      entries.push({
        name:"topic.md",
        data:encoder.encode(toMarkdown(payload,settings.fields))
      });
    }

    if(settings.formats.csv){
      entries.push({
        name:"topic.csv",
        data:encoder.encode(toCsv(result.saved,settings.fields))
      });
    }

    if(settings.formats.json){
      entries.push({
        name:"topic.json",
        data:encoder.encode(toJson(payload,settings.fields))
      });
    }

    // В ZIP всегда есть безопасный checkpoint для последующего ремонта/продолжения.
    entries.push({
      name:"resume.json",
      data:encoder.encode(JSON.stringify(resumePayload,null,2))
    });

    entries.push({
      name:"manifest.json",
      data:encoder.encode(
        JSON.stringify(
          {
            ...payload,
            messages:undefined,
            checkpoint_file:"resume.json",
            selected_fields:selectedFields,
            selected_formats:selectedFormats
          },
          null,
          2
        )
      )
    });

    progress.update({
      stage:"Формирую файлы…",
      pagesDone:result.stats.pages_done,
      pagesTotal:result.stats.pages_total,
      loaded:result.stats.scanned_messages,
      saved:result.saved.length,
      rejectedAuthor:result.stats.rejected_author,
      fullExtracted:result.stats.full_extracted,
      intervalMs:result.stats.final_interval_ms,
      rateLimits:result.stats.rate_limits,
      retries:result.stats.retries,
      errors:result.hardFailedPages.length,
      msgRate:0,
      pageRate:0,
      elapsed:result.stats.elapsed_seconds,
      eta:0
    });

    const fmtCount=
      Number(settings.formats.md)+
      Number(settings.formats.csv)+
      Number(settings.formats.json);

    let filename;

    if(settings.zip||fmtCount>1){
      filename=`${base}.zip`;
      download(filename,zipStore(entries),"application/zip");
    }else{
      const mainEntry=entries.find(e=>e.name.startsWith("topic."));
      if(!mainEntry)throw new Error("Не выбран основной формат экспорта.");

      const ext=mainEntry.name.split(".").pop();
      filename=`${base}.${ext}`;

      const type=
        ext==="csv"
          ? "text/csv;charset=utf-8"
          : ext==="md"
            ? "text/markdown;charset=utf-8"
            : "application/json;charset=utf-8";

      download(filename,mainEntry.data,type);

      // Без ZIP checkpoint автоматически скачать надёжно нельзя из-за блокировки
      // множественных загрузок браузером. Пользователь предупреждён в интерфейсе.
      if(result.partial){
        payload.warnings.push(
          "ZIP был отключён: resume.json не скачан. Для надёжного продолжения частичных экспортов оставляйте ZIP включённым."
        );
      }
    }

    progress.close();
    progress=null;

    doneDialog(filename,payload);

  }finally{
    progress?.close();
    delete window[RUN_FLAG];
  }
}

run().catch(e=>{
  console.error("[VK Topic Exporter FINAL v2.2.0]",e);
  alert(`Экспорт не выполнен.\n\n${e?.message||e}`);
  delete window[RUN_FLAG];
});

})();