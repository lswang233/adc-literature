'use strict';
const el=id=>document.getElementById(id);
const root=document.querySelector('main');
const initialView=root.innerHTML;
let disposeView;
function start(db,personal=false){
 disposeView?.();
 document.body.classList.toggle('public',!personal);
 if(personal){
   root.innerHTML=initialView;
   el('baseDate').textContent='本地模式 · 当前显示导入文件中的记录';
   clearInterval(window.dayTimer);
 }
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const canon=s=>s.normalize('NFKC').toLowerCase().replace(/[‐‑–—−]/g,'-').replace(/∆/g,'δ');
const choices=(id,list)=>list.forEach(s=>el(id).add(new Option(s,s)));
choices("v",[...new Set(db.map(r=>r.v))].sort());
choices('y',[...new Set(db.map(r=>r.y))].sort((a,b)=>b-a));
choices("k",[...new Set(db.map(r=>r.kind))].sort());
choices('arch',['频率交织','时间交织','SAR','流水线','ΔΣ','Flash','噪声整形','VCO','时间域','单斜率','折叠','时序偏斜','增益','失调','电容或 DAC 失配','前台','后台','免校准']);
// A record's addition date is distinct from its publication and registration dates.
const feed=window.ADC_UPDATES||{entries:[],sources:{}};
const beijingDate=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,10);
const addedDate=r=>r.added||(r.today||'').slice(0,10);
let todayBJ=beijingDate(),dailyMode='';
const daysOld=r=>addedDate(r)?Math.round((Date.parse(todayBJ)-Date.parse(addedDate(r)))/86400000):Infinity;
function inPeriod(r,key){
 if(!key)return true;
 if(key==='candidate')return !!r.autoFocus;
 const age=daysOld(r);return age>=0&&age<(key==='today'?1:key==='week'?7:30);
}
function dailyDates(r){
 const day=addedDate(r);
 if(!day)return '';
 const labels=['首次收录 '+day];
 if(r.online)labels.push('在线发表 '+r.online);
 if(r.registered||r.today)labels.push('DOI 登记 '+(r.registered||r.today).slice(0,10));
 return '<div class="stamp">'+esc(labels.join('　·　'))+'</div>'
}
function showDaily(){
 const entries=db.filter(r=>inPeriod(r,'today')),check=(feed.checkedAt||'').slice(0,16).replace('T',' ');
 const missing=Object.keys(feed.sources||{}).filter(k=>!feed.sources[k].ok);
 el('dailySection').hidden=personal;
 if(personal)return;
 el('todayCount').textContent=entries.length.toLocaleString('en');
 el('todayDate').textContent=todayBJ+' · 北京时间';
 el('checked').textContent=check?'上次检查 '+check:'尚未完成首次检查';
 el('warn').textContent=missing.length?'未更新 '+missing.join('、')+'，已保留原数据。':'';
 el('baseDate').textContent='会议、期刊、博士论文及课程　·　每日更新';
 el('todayPreview').innerHTML=entries.length?entries.slice(0,3).map(r=>'<div class="freshLine"><strong>'+esc(r.v)+'</strong><a rel="noopener" target="_blank" href="'+esc(r.url)+'">'+esc(r.t)+'</a></div>').join(''):'<span>'+(!check||check.slice(0,10)<todayBJ?'今天尚未完成检查，可先查看最近 7 天。':'本次检查没有新收录的题录。')+'</span>';
 for(const [id,label]of [['today','查看今日'],['week','近 7 天'],['month','近 30 天'],['candidate','自动重点候选']]){
    const b=el('show-'+id);
    b.textContent=label+' · '+db.filter(r=>inPeriod(r,id)).length;
    b.setAttribute('aria-pressed',String(id===dailyMode));
    b.onclick=()=>{const key=dailyMode===id?'':id;el('reset').click();dailyMode=key;showDaily();filter();el('dailySection').scrollIntoView()}
 }
}
function refreshDay(){
 if(beijingDate()!==todayBJ){
   todayBJ=beijingDate();showDaily();if(dailyMode)filter()
 }
}


const modes=[['全部题录',r=>true],['高速线索',r=>!!r.h],['校准线索',r=>!!r.c],['高速与校准',r=>!!r.h&&!!r.c],['开放许可',r=>!!r.oa]];
let mode=0,page=0,subset=[],size=32;
db.forEach(r=>{r.query=canon([r.v,r.container,r.t,r.doi,r.art,r.authors,r.arch,r.topics,r.kind,r.why,r.alias,r.aliasdoi,r.summary,r.cue,JSON.stringify(r.am),JSON.stringify(r.cm),r.org.join(' '),r.who.join(' '),r.kw,r.tutor].join(' '));r.dt=100*r.y+(Number(r.m)||0)});
function tile(){
el('tiles').innerHTML=modes.map(([name,p],i)=>'<button data-i="'+i+'" aria-pressed="'+(i===mode)+'">'+name+'<b>'+db.filter(p).length.toLocaleString('en')+'</b></button>').join('');
}
const onDisk=r=>openFiles.has(r.art);
function localTotal(){
  el('localCount').textContent='本地 PDF　'+db.filter(onDisk).length.toLocaleString('en')+' / '+db.length.toLocaleString('en');
}
const slim=s=>canon(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[ .\-,·/]/g,'');
const dimensions=['org','who','tutor'];
const facetVals=(r,f)=>f==='tutor'?r.tutor.split(/[;；]/).filter(Boolean):r[f];
const lookups={},refreshHints={};
for(const f of dimensions){
 const counts=new Map();db.forEach(r=>facetVals(r,f).forEach(v=>counts.set(v,(counts.get(v)||0)+1)));
 const list=[...counts].sort((a,b)=>b[1]-a[1]).map(([v,n])=>({v,n,s:slim(v)}));
 lookups[f]={list,counts};
 const update=()=>{const q=slim(el(f).value);el(f+'List').innerHTML=list.filter(x=>x.s.includes(q)).slice(0,60).map(x=>'<option value="'+esc(x.v)+'">'+x.n+' 篇</option>').join('')};
 refreshHints[f]=update;update();el(f).oninput=()=>{update();filter()};el(f).onchange=filter;
}
function check(f){
 const q=el(f).value.trim();if(!q)return ()=>true;
 if(lookups[f].counts.has(q))return r=>facetVals(r,f).includes(q);
 const s=slim(q);const matches=new Set(lookups[f].list.filter(x=>x.s.includes(s)).map(x=>x.v));
 return r=>facetVals(r,f).some(x=>matches.has(x))
}
const picks=(ar,f)=>ar.map(a=>'<button class="pick" data-key="'+f+'" data-val="'+esc(a)+'">'+esc(a)+'</button>').join(' · ');
el('results').onclick=e=>{const a=e.target.closest('button.pick');if(!a)return;if(el('fold').getAttribute('aria-expanded')==='false')el('fold').click();el(a.dataset.key).value=a.dataset.val;el(a.dataset.key).oninput();el('tiles').scrollIntoView()};
const cols=[["fs","采样率","MS/s"],["bits","标称分辨率","bit"],["node","工艺","nm"],["power","功耗","mW"],["sndr","SNDR","dB"],["sfdr","SFDR","dB"],["enob","ENOB","bit"],["walden","Walden FoM","fJ/conv-step"],["schreier","Schreier FoM","dB"]], ranges={"fs":[[null,0.1,"< 100 kS/s"],[0.1,1,"100 kS/s 至 1 MS/s"],[1,10,"1 至 10 MS/s"],[10,100,"10 至 100 MS/s"],[100,500,"100 至 500 MS/s"],[500,1000,"500 MS/s 至 1 GS/s"],[1000,5000,"1 至 5 GS/s"],[5000,10000,"5 至 10 GS/s"],[10000,50000,"10 至 50 GS/s"],[50000,null,"≥ 50 GS/s"]],"bits":[[null,6,"≤ 5 bit"],[6,7,"6 bit"],[7,8,"7 bit"],[8,9,"8 bit"],[9,10,"9 bit"],[10,11,"10 bit"],[11,12,"11 bit"],[12,13,"12 bit"],[13,14,"13 bit"],[14,15,"14 bit"],[15,16,"15 bit"],[16,17,"16 bit"],[17,null,"≥ 17 bit"]]}, byKey=Object.fromEntries(cols.map(c=>[c[0],c]));
const rangesUI=['speed','resolution','hasField','origin'], presets=['fs','bits'];
const asList=r=>r.perf||[], known=(p,k)=>p&&Number.isFinite(p[k]);
const cleanVal=(p,k)=>known(p,k)&&!(k==='enob'&&p.calc&&el('reported').checked)?p[k]:null;
const sortMetric=()=>el('order').value.split(':')[0];
const fixed=x=>x===null?'—':Number(x.toPrecision(10)).toLocaleString('en-US',{maximumSignificantDigits:10,useGrouping:false});
const scales={fs:1,power:1};
function rangeScale(k){return Number(el('u'+k)?.value)||1}
function metricCell(p,k,short=false){
 const v=cleanVal(p,k);if(v===null)return '—';
 let text=fixed(v),u=byKey[k][2];
 if(short&&k==='fs'&&v>=1000){text=fixed(v/1000);u='GS/s'}
 if(short&&k==='fs'&&v<1){text=fixed(v*1000);u='kS/s'}
 if(short&&k==='power'&&v<1){text=fixed(v*1000);u='μW'}
 if(short&&k==='power'&&v<.001){text=fixed(v*1e6);u='nW'}
 if(k==='enob'&&p.calc)text='<span class="est" title="根据 SNDR 折算的 ENOB">≈'+text+'</span>';
 return text+(short?' '+u:'')
}
function labelFor(p){return [p.condition,p.source,p.note].filter(Boolean).map(esc).join('　·　')}
function paperMetrics(r){
 const pts=r.active||[];
 if(!pts.length)return '';
 return '<div class="measures">'+pts.map(p=>'<div class="point"><div class="numset">'+cols.filter(([k])=>cleanVal(p,k)!==null).map(([k,name])=>'<span class="pair"><small>'+name+'</small> <b>'+metricCell(p,k,true)+'</b></span>').join('')+'</div><small class="evidence">'+labelFor(p)+'</small></div>').join('')+'</div>'
}
let tableView=false,points=[];
function tableHTML(rows){
 const order=el('order').value;
 return '<div class="scrollme"><table class="compare"><thead><tr><th>论文 / 工作点</th>'+cols.map(([k,n,u])=>'<th><button data-sort="'+k+'" title="按'+n+'排序，再点一次切换方向">'+n+(order===k+':asc'?' ↑':order===k+':desc'?' ↓':' ↕')+'<small>'+u+'</small></button></th>').join('')+'<th>原文</th></tr></thead><tbody>'+rows.map(({r,p})=>'<tr><td><small><b>'+esc(r.v)+' · '+r.y+'</b>　'+esc(r.arch)+'</small><div>'+(r.url?'<a target="_blank" rel="noopener" href="'+esc(r.url)+'">'+esc(r.t)+'</a>':esc(r.t))+'</div><small>'+labelFor(p)+'</small><details class="mexpand"'+(el('rvOpen').checked?' open':'')+'><summary>方法与分类</summary>'+methodBlock(r)+'</details>'+desk.actions(r,p)+'</td>'+cols.map(([k])=>'<td'+(k===sortMetric()?' class="sorted"':'')+'>'+metricCell(p,k)+'</td>').join('')+'<td>' + localLink(r) + ''+(r.pdf?'<a target="_blank" rel="noopener" href="'+esc(r.pdf)+'">IEEE PDF</a>':'')+'</td></tr>').join('')+'</tbody></table></div>'
}
const posInBin=(v,field,idx)=>{
 if(idx==='')return true;
 if(idx==='na')return v===null;
 if(idx==='frac')return v!==null&&!Number.isInteger(v);
 if(field==='bits'&&!Number.isInteger(v))return false;
 const b=ranges[field][Number(idx)];
 return !!b&&v!==null&&(b[0]===null||v>=b[0])&&(b[1]===null||v<b[1])
};
function performanceFilter(){
 let errors=[],parts=[];
 const nums=cols.map(([k,label,u])=>{
  let lo=el('lo'+k),hi=el('hi'+k),s=rangeScale(k);
  if(lo.validity?.badInput||hi.validity?.badInput||lo.validity?.rangeUnderflow||hi.validity?.rangeUnderflow)errors.push(label+'请输入非负数');
  if(lo.value===''&&hi.value==='')return null;
  const a=lo.value===''?-Infinity:Number(lo.value)*s,b=hi.value===''?Infinity:Number(hi.value)*s;
  if(a>b)errors.push(label+'下限高于上限');
  parts.push(label+' '+(a===b?fixed(a):a===-Infinity?'≤ '+fixed(b):b===Infinity?'≥ '+fixed(a):fixed(a)+'–'+fixed(b))+' '+u);
  return [k,a,b]
 }).filter(Boolean);
 const speed=el('speed').value,bits=el('resolution').value,attr=el('hasField').value,source=el('origin').value;
 if(el('reported').checked)parts.push('隐藏折算 ENOB');
 el('notice').textContent=errors.length?errors.join('　'):parts.join('　·　');
 el('notice').className=errors.length?'warn':'';
 const need=!!(nums.length||speed||bits||attr||source||errors.length||tableView);
 return {need,test:p=>{
   if(errors.length||!posInBin(cleanVal(p,'fs'),'fs',speed)||!posInBin(cleanVal(p,'bits'),'bits',bits))return false;
   if(attr==='both'&&(!known(p,'fs')||!known(p,'bits')))return false;
   if(attr==='all'&&!cols.every(([k])=>cleanVal(p,k)!==null))return false;
   if(attr&&byKey[attr]&&cleanVal(p,attr)===null)return false;
   if(source&&p.group!==source)return false;
   return nums.every(([k,a,b])=>{const v=cleanVal(p,k);return v!==null&&v>=a-1e-11*Math.abs(a||0)&&v<=b+1e-11*Math.abs(b||0)})
 }}
}
function arrange(){
 const {need,test}=performanceFilter(),order=el('order').value,[k,dir]=order.split(':');
 const sort=(a,b)=>{const x=cleanVal(a,k),y=cleanVal(b,k);return x===null?(y===null?0:1):y===null?-1:(x-y)*(dir==='asc'?1:-1)};
 subset=subset.filter(r=>{r.active=asList(r).filter(test);if(dir)r.active.sort(sort);return !need||r.active.length});
 if(dir)subset.sort((r,s)=>sort(r.active[0],s.active[0]));
 else if(order==='added')subset.sort((r,s)=>addedDate(s).localeCompare(addedDate(r))||s.dt-r.dt);
 else if(order!=='f')subset.sort((r,s)=>(r.dt-s.dt)*(order==='n'?-1:1));
 points=subset.flatMap(r=>r.active.map(p=>({r,p})));
 if(dir&&tableView)points.sort((x,y)=>sort(x.p,y.p));
 el('tableMode').setAttribute?.('aria-pressed',String(tableView));el('cardMode').setAttribute?.('aria-pressed',String(!tableView));
 el('exportPerf').disabled=!points.length;
 el('matchedPerf').textContent=subset.filter(r=>r.active.length).length.toLocaleString('en')+' 篇有数据 · '+points.length.toLocaleString('en')+' 行';
}
function resetPerf(full){
 for(let f of rangesUI)el(f).value='';
 for(let [k] of cols){el('lo'+k).value=el('hi'+k).value=''}
 for(let k in scales){el('u'+k).value='1';scales[k]=1}
 if(full){tableView=false;el('advanced').open=false}
 el('reported').checked=false;
 if(el('order').value.includes(':'))el('order').value='f'
}
for(const [k] of cols){
 for(const id of ['lo','hi'])el(id+k).oninput=filter;
 if(k in scales)el('u'+k).onchange=()=>{
   const sc=rangeScale(k);
   for(const f of ['lo','hi']){let x=el(f+k);if(x.value!=='')x.value=String(Number((Number(x.value)*scales[k]/sc).toPrecision(11)))}
   scales[k]=sc;filter()
 }
}
for(const f of [...rangesUI,'reported'])el(f).onchange=filter;
el('cardMode').onclick=()=>{tableView=false;filter()};
el('tableMode').onclick=()=>{tableView=true;filter()};
el('clearPerf').onclick=()=>{resetPerf(false);filter()};
el('samplePerf').onclick=()=>{resetPerf(false);el('lofs').value='1000';el('lobits').value='10';el('order').value='walden:asc';el('advanced').open=true;tableView=true;filter()};
const oldClick=el('results').onclick;
el('results').onclick=e=>{
 const s=e.target.closest('button[data-sort]');
 if(!s?.dataset.sort)return oldClick(e);
 const k=s.dataset.sort,order=el('order').value, first=['power','walden','node'].includes(k)?'asc':'desc';
 el('order').value=k+':'+(order===k+':asc'?'desc':order===k+':desc'?'asc':first);filter()
};
function csvData(items=points){
 const quote=v=>{let s=String(v??'');if(/^\s*[=+@-]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'};
 const header=['题名','来源','年','月','架构',...cols.map(([_,name,unit])=>name+' ('+unit+')'),'ENOB 口径','工作点','数据来源','说明','DOI','索引编号','作者','机构','来源链接','架构与具体方法','校准与误差抑制'];
 const body=items.map(({r,p})=>[r.t,r.v,r.y,r.m,r.arch,...cols.map(([k])=>cleanVal(p,k)),cleanVal(p,'enob')===null?'':p.calc?'由 SNDR 折算':'来源报告',p.condition,p.source,p.note,r.doi,r.art,r.authors,r.org.join('；'),r.url,mark(r.am),mark(r.cm)]);
 return '\ufeff'+[header,...body].map(a=>a.map(quote).join(',')).join('\r\n')
}
el('exportPerf').onclick=()=>{
 const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([csvData()],{type:'text/csv;charset=utf-8'}));
 link.download='ADC性能筛选结果.csv';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(link.href),1000)
};


const rvType=["逐篇分析","方法共性分析","系统与应用分析","材料评读","待核实方法","逐条补充分析"], rvHead=["方法优势","代价与适用边界","关键待验证问题","可尝试的改进与对照实验"], rvWords=["收敛与跟踪","输入依赖与辨识","噪声与杂散","偏斜与频响","非线性与动态建立","温漂与工艺偏差","硬件实现与能耗","对照与可复现性","失调与阈值","信号注入与参考","其他工程约束"];
const rvFields=['评议方式','分析对象','分析依据',...rvHead,'问题标签','复核提示','本地 PDF 检索页','关联阅读编号'];
const rvArray=r=>{const a=r.review;return [rvType[a.type],a.name,a.basis,...a.notes,a.issues.join(' / '),[a.supp,a.extra].filter(Boolean).join(' '),a.loc.map(([k,n])=>k+' '+n).join(' / '),a.see||'']};
const rvDescription=['逐篇评议，问题与实验为研究建议。','按识别的方法提炼共性取舍，需对照本文实现核实。','按应用场景分析系统取舍，不能直接归入独立 ADC 指标。','按课程、综述或讨论材料的用途评读。','仅作核查提纲。现有资料不足以锁定具体机制。','补充评议，按题名和可用资料逐条整理。'];
function rvFoot(r){
 let a=r.review,limited=a.basis==='仅题名'||a.basis==='题名与关键词',path=openFiles.get(r.art),links='';
 if(path&&a.loc.length)links='PDF 检索页　'+a.loc.map(([k,n])=>'<a href="'+esc(path)+'#page='+n+'" target="_blank" rel="noopener">'+esc(k)+' · 第 '+n+' 页 ↗</a>').join('');
 let s=a.supp||a.extra;
 return '<div class="rvfoot">'+(s?'<div class="rvnote">'+esc(s)+'</div>':'')+'依据　'+esc(a.basis)+'　·　'+rvDescription[a.type]+(limited?' 资料有限，技术判断为条件推断。':'')+(links?'<div>'+links+'</div>':'')+'</div>'
}
function reviewBlock(r){
 if(!personal)return "";
 const a=r.review;
 let title=r.focus?'重点详析':rvType[a.type];
 return '<details class="rpanel"'+(el('rvOpen').checked?' open':'')+'><summary>'+esc(title)+'　·　优势 / 局限 / 问题 / 改进<span>'+esc(a.name)+'</span></summary><div class="rvgrid">'+rvHead.map((k,i)=>'<div><b>'+k+'</b>'+esc(a.notes[i])+'</div>').join('')+'</div>'+rvFoot(r)+'</details>'
}
function reviewFilter(){
 if(!personal)return ()=>true;
 const m=el('rvType').value,i=el('rvIssue').value,w=canon(el('rvQ').value.trim()).split(/\s+/).filter(Boolean);
 return r=>{let a=r.review;
 if(m==='focus'&&!r.focus||m==='local'&&!a.loc.length||m==='limited'&&!['仅题名','题名与关键词'].includes(a.basis)||/^\d+$/.test(m)&&Number(m)!==a.type||i&&!a.issues.includes(i))return false;
 if(!w.length)return true;
 if(!a.search)a.search=canon([a.name,...a.notes,...a.issues,a.supp||''].join(' '));
 return w.every(v=>a.search.includes(v))}
}
function resetReview(){for(let id of ['rvQ','rvType','rvIssue'])el(id).value='';el('rvOpen').checked=false}
el('rvIssue').onchange=el('rvType').onchange=el('rvQ').oninput=filter;
el('rvOpen').onchange=()=>{document.querySelectorAll('#results .rpanel').forEach(d=>d.open=el('rvOpen').checked);if(tableView)document.querySelectorAll('#results details.mexpand').forEach(d=>d.open=el('rvOpen').checked)};


const selectors=[['am','af','asub','全部架构','全部架构方法'],['cm','cf','csub','全部误差和方式','全部校准方法']];
const namesIn=(r,g,a)=>a?(r[g][a]||[]):Object.values(r[g]).flat();
const mark=(o)=>Object.entries(o).map(([g,v])=>g+' › '+v.join(' / ')).join('；');
function loadOptions(id,placeholder,values,retain){
 const before=retain?el(id).value:'';
 const opts=[...values].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'zh-CN'));
 el(id).innerHTML='<option value="">'+esc(placeholder)+'</option>'+opts.map(([v,n])=>'<option value="'+esc(v)+'">'+esc(v)+'　('+n+')</option>').join('');
 el(id).value=values.has(before)?before:'';
}
function paired(g,all,retain){
 const [_,a,f,label,sub]=selectors.find(x=>x[0]===g);
 const counts=fn=>{let m=new Map();db.forEach(r=>{for(const k of new Set(fn(r)))m.set(k,(m.get(k)||0)+1)});return m};
 if(all)loadOptions(a,label,counts(r=>Object.keys(r[g])),retain);
 const first=el(a).value;
 loadOptions(f,sub,counts(r=>namesIn(r,g,first)),retain)
}
for(const [g,a,f]of selectors){paired(g,true,false);el(a).onchange=()=>{paired(g,false,false);filter()};el(f).onchange=filter}
function methodFilters(){
 const controls=selectors.map(([g,x,y])=>[g,el(x).value,el(y).value]);
 const source=el('summarySrc').value;
 return r=>controls.every(([g,a,m])=>(!a||Object.hasOwn(r[g],a))&&(!m||namesIn(r,g,a).includes(m)))&&(!source||(source==='key'?r.focus:source==='detail'?r.manual:source==='auto'?!r.manual:source===r.basis))
}
function clearMethods(){resetReview();
 el('summarySrc').value='';
 for(const [g,a,f]of selectors){el(a).value='';el(f).value='';paired(g,false,false)}
}
el('wipeMethods').onclick=()=>{clearMethods();filter()};
el('summarySrc').onchange=filter;
function methodBlock(r){
 const tags=[];
 for(const [g,a,f]of selectors){
  const pairs=Object.entries(r[g]);if(!pairs.length)continue;
  const selected=el(a).value, sub=el(f).value;
  pairs.sort((x,y)=>Number(y[0]===selected)-Number(x[0]===selected)||Number(y[1].includes(sub))-Number(x[1].includes(sub)));
  for(const [family,methods]of pairs){
    for(const child of methods){
      const txt=child==='具体方法未标明'?family:family+' › '+child;
      tags.push('<button class="meth '+g+'" title="筛选 '+esc(family)+' · '+esc(child)+'" data-dim="'+g+'" data-cat="'+esc(family)+'" data-child="'+esc(child)+'">'+esc(txt)+'</button>')
    }
  }
 }
 let body=!personal?'':'<div class="mp"><span class="kind">'+esc(r.role)+'</span>'+esc(r.summary)+'</div>';
 if(personal&&r.cue)body+='<div class="clue">'+esc(r.evidence)+'方法短语　<span lang="en">'+esc(r.cue)+'</span></div>';
 if(personal)body+='<div class="origin">'+(r.manual?'逐篇整理':'自动提炼')+' · '+esc(r.basis)+'</div>';
 if(tags.length)body+='<div class="tg">'+tags.join('')+'</div>';
 return '<div class="methodrow">'+body+'</div>'+reviewBlock(r)
}
const previousHandler=el('results').onclick;
el('results').onclick=e=>{
 const item=e.target.closest('button.meth');
 if(!item?.dataset.dim)return previousHandler(e);
 const {dim,cat,child}=item.dataset;
 const [_,a,f]=selectors.find(v=>v[0]===dim);
 if(el('fold').getAttribute('aria-expanded')==='false')el('fold').click();el(a).value=cat;paired(dim,false,false);el(f).value=child;filter();el('methods').scrollIntoView()
};
function researchCsv(){
 const enc=v=>{let s=String(v??'');if(/^\s*[-+@=]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'};
 const head=['论文题名','来源','年','月','方法与创新简述','简述类型','架构与具体方法','校准与误差抑制','整理方式','依据','原文方法短语','补充依据','作者','机构','学位导师','DOI','索引编号','来源链接','本地 PDF',...rvFields];
 const records=subset.map(r=>[r.t,r.v,r.y,r.m,r.summary,r.role,mark(r.am),mark(r.cm),r.manual?'逐篇整理':'自动提炼',r.basis,r.cue,r.reflink,r.authors,r.org.join('；'),r.tutor,r.doi,r.art,r.url,onDisk(r)?'已关联':'',...rvArray(r)]);
 return '\ufeff'+[head,...records].map(row=>row.map(enc).join(',')).join('\r\n')
}
el('exportIdeas').onclick=()=>{
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([researchCsv()],{type:'text/csv;charset=utf-8'}));
 a.download='ADC方法与评议筛选结果.csv';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
};


function link(r){
const dt=esc(r.y)+(r.m.length===2?' / '+esc(r.m):' · 月份待定');
const labels=[['green',addedDate(r)===todayBJ?'今日新增':''],['gold',r.autoFocus?'自动重点候选':''],['',r.kind],['green',r.h?'高速 · '+r.h:''],['gold',r.c?'校准 · '+r.c:''],['',r.arch],['',r.topics],['green',r.oa?'开放许可':'']].filter(z=>z[1]).map(([cl,s])=>'<span class="'+cl+'">'+esc(s)+'</span>').join('');
const source=r.pdf?'IEEE 原文页':r.url.includes('cnki.com.cn')?'知网详情 ↗':'来源详情 ↗';
const title=r.url?'<a class="title" target="_blank" rel="noopener" href="'+esc(r.url)+'">'+esc(r.t)+'</a>':'<strong>'+esc(r.t)+'</strong>';
const au=r.who.length?picks(r.who,'who'):esc(r.authors||'未提供作者');
const org=r.org.length?picks(r.org,'org'):'署名待补';
const mentor=r.tutor?'<small>　导师</small>'+picks(facetVals(r,'tutor'),'tutor'):'';
return '<article><div class="venue"><strong>'+esc(r.v)+'</strong><small class="period">'+dt+'</small></div><div>'+title+'<div class="by" title="'+esc(r.authors)+'"><small>作者</small>'+au+mentor+'</div><div class="aff" title="'+esc(r.osrc||"")+'"><small>'+(r.v==='博士论文'?'授予单位':'机构')+'</small>'+org+'</div><div class="id">'+esc(r.doi||r.kw||"")+'</div>'+dailyDates(r)+'<div class="labels" title="'+esc(r.why||"")+'">'+labels+'</div>'+methodBlock(r)+paperMetrics(r)+desk.actions(r)+'</div><div class="links">' + localLink(r) + ''+(r.pdf?'<a class="pdf" target="_blank" rel="noopener" href="'+esc(r.pdf)+'">IEEE PDF ↗</a>':'')+(r.url?'<a target="_blank" rel="noopener" href="'+esc(r.url)+'">'+source+'</a>':'')+'</div></article>';
}
function render(){
const visible=tableView?points:subset;let n=visible.length;
page=Math.min(page,Math.max(0,Math.ceil(n/size)-1));
const end=Math.min(n,(page+1)*size);
desk.onRender(subset);
el('info').innerHTML=(dailyMode?'<span class="rangeLabel">'+({today:'今日新增',week:'近 7 天',month:'近 30 天',candidate:'自动重点候选'})[dailyMode]+'</span> ':'')+'<b>'+n.toLocaleString('en')+(tableView?' 行 · '+subset.length+' 篇':' 条')+'</b>'+(n?'　显示 '+(page*size+1)+'–'+end:'');
el('results').innerHTML=(tableView?(n?tableHTML(visible.slice(page*size,end)):null):subset.slice(page*size,end).map(link).join(''))||'<div class="empty">没有符合条件的题录，请调整搜索词或重置筛选。</div>';

el('pages').textContent=n?'第 '+(page+1)+' / '+Math.ceil(n/size)+' 页':'没有结果';
for(const id of ['prev','p2'])el(id).disabled=page===0;
for(const id of ['next','n2'])el(id).disabled=end>=n;
}
function filter(keepPage=false){
const bookMatch=desk.matcher();
const words=canon(el('q').value.trim()).split(/\s+/),v=el('v').value,y=el('y').value,k=el('k').value,a=el('arch').value;
const local=el('availability').value, tests=dimensions.map(check);
const approvedMethod=methodFilters(),approvedReview=reviewFilter();subset=db.filter(r=>bookMatch(r)&&inPeriod(r,dailyMode)&&approvedReview(r)&&approvedMethod(r)&&tests.every(fn=>fn(r))&&(!local||onDisk(r)===(local==='yes'))&&modes[mode][1](r)&&(!v||v===r.v)&&(!y||y==r.y)&&(!k||k===r.kind)&&(!a||(r.arch+' / '+r.topics).split(' / ').includes(a))&&words.every(w=>r.query.includes(w)));
arrange();
if(keepPage!==true)page=0;
render();
if(!el('plotSection').hidden)chart.update(points);
}
el('tiles').onclick=e=>{let item=e.target.closest('button');if(item){mode=Number(item.dataset.i);tile();filter()}};
el('reset').onclick=()=>{
 dailyMode='';showDaily();resetPerf(true);clearMethods();desk.reset();showChart(false);
 for(const i of ['q','v','y','k','arch','availability',...dimensions])el(i).value='';
 el('order').value='f';mode=0;tile();for(const f of dimensions)refreshHints[f]();filter();
};
for(let i of ['v','y','k','arch','order','availability'])el(i).onchange=filter;
el('q').oninput=filter;
for(let i of ['prev','p2','next','n2'])el(i).onclick=()=>{page+=i[0]==='p'?-1:1;render();el('tiles').scrollIntoView()};

// Optional files stay in memory. No network, storage or HTML execution is used for import.
const openFiles = new Map();
function clearFiles(){
  for(const url of openFiles.values()) URL.revokeObjectURL(url);
  openFiles.clear();
}
function attachPdfs(e){
  const ids=new Map(db.map(r=>[r.art,r.art]));
  for(const r of db){
    const alias=String(r.alias||'');
    if(/^\d+$/.test(alias)&&!ids.has(alias))ids.set(alias,r.art);
  }
  for(const f of e.target.files){
    const m=/^([a-z]?\d[a-z0-9]*|L[a-f0-9]{8,})(?:[ _.-].*)?\.pdf$/i.exec(f.name);
    const id=m&&ids.get(m[1]);
    if(!id||openFiles.has(id))continue;
    openFiles.set(id,URL.createObjectURL(f.slice(0,f.size,'application/pdf')));
  }
  e.target.value='';localTotal();
  el('localStamp').textContent='本次已关联 '+openFiles.size+' 条。仅限当前标签页。';filter();
}
el('addDir').onclick=()=>el('folder').click();
el('addPdf').onclick=()=>el('pdfs').click();
el('folder').onchange=el('pdfs').onchange=attachPdfs;
el('importBtn').onclick=()=>el('pickIndex').click();
el('forget').onclick=()=>{clearFiles();location.reload()};
el('pickIndex').onchange=async e=>{
  const f=e.target.files[0];if(!f)return;
  const msg=el('importState');e.target.value='';
  try{
    if(f.size>80000000)throw Error();
    msg.textContent='正在从本机读取题录…';
    const raw=await f.text();
    const hit=/<script\s+type="application\/json"\s+id="data">([\s\S]*?)<\/script>/i.exec(raw);
    if(!hit)throw Error();
    let local=JSON.parse(hit[1]);
    const strings=a=>Array.isArray(a)&&a.every(x=>typeof x==='string');
    const dict=o=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.values(o).every(strings);
    if(!Array.isArray(local)||!local.length||local.length>50000)throw Error();
    for(const r of local){
      if(!r||!/^[a-z0-9]{1,32}$/i.test(r.art)||!Number.isInteger(r.y)||r.y<1850||r.y>2200||
      ![r.t,r.art,r.v,r.m,r.tutor,r.authors,r.topics,r.arch,r.summary,r.basis].every(x=>typeof x==='string')
      ||!strings(r.org)||!strings(r.who)||!dict(r.am)||!dict(r.cm)||!Array.isArray(r.perf)||!r.perf.every(p=>!!p&&typeof p==='object'))throw Error();
      const a=r.review;
      if(!a||!Number.isInteger(a.type)||a.type<0||a.type>5||!strings(a.notes)||!strings(a.issues)||!Array.isArray(a.loc)||!a.loc.every(p=>Array.isArray(p)&&p.length===2&&Number.isInteger(p[1])))throw Error();
      // Rebuild links from validated identifiers. Never accept imported HTML, file URLs or scriptable URLs.
      if(/^\d+$/.test(r.art)){
        r.url='https://ieeexplore.ieee.org/document/'+r.art+'/';
        r.pdf='https://ieeexplore.ieee.org/stamp/stamp.jsp?tp=&arnumber='+r.art;
      }else{
        r.url=/^https:\/\/cdmd\.cnki\.com\.cn\/Article\/CDMD-\d+-\d+\.htm$/i.test(r.url)?r.url:'';
        r.pdf='';
      }
      r.reflink=''; a.see='';delete a.search;
    }
    if(new Set(local.map(r=>r.art)).size!==local.length)throw Error();
    clearFiles();start(local,true);
  }catch(err){
    const target=document.getElementById('importState');
    if(target)target.textContent='未识别该文件。请使用带有评议的原版“打开文献索引.html”。';
  }
};
if(personal){
  el('privateLabel').textContent='本地模式 · '+db.length.toLocaleString('en')+' 条 · 刷新清除';
  el('library').open=true;el('library').classList.add('isLocal');
  el('importState').textContent='本地评议已载入';
  el('q').placeholder='题名、作者、DOI、方法、创新简述…';
}else{
  el('origin').querySelector('option[value="local"]').remove();
  el('summarySrc').replaceChildren(new Option('全部题录',''),new Option('高速与校准重点','key'));
}
el('tools').textContent=personal?'本地阅读与评议 · 已载入':'本地阅读与评议';
for(const [btn,id] of [['tools','library'],['group','catalog'],['help','guide']]){
  el(btn).onclick=()=>{const x=el(id);x.open=!x.open;if(x.open)x.scrollIntoView({block:'nearest'})};
}
const press=(f,v)=>{el('reset').click();el(f).value=v;filter()};
el('focus').textContent='高速与校准重点 · '+db.filter(r=>r.focus).length;
el('degree').textContent='博士论文 · '+db.filter(r=>r.v==='博士论文').length;
el('focus').onclick=()=>press('summarySrc','key');
el('degree').onclick=()=>press('v','博士论文');
el('recent').onclick=()=>press('order','n');
function download(name,body,type){
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([body],{type}));a.download=name;
 document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),2000)
}
el('csv').onclick=()=>{
 const lines=[['题名','年份','月份','来源','出版物','作者','署名机构','导师','文献编号','DOI','原文入口','架构与实现','误差与校准','重点','首次收录日','DOI 登记（北京时间）','在线发表日'],...subset.map(r=>[r.t,r.y,r.m,r.v,r.container,r.authors,r.org.join('；'),r.tutor,r.art,r.doi,r.url,mark(r.am),mark(r.cm),r.focus?'是':r.autoFocus?'自动候选':'',addedDate(r),r.registered||r.today||'',r.online||''])];
 const csv=v=>{let s=String(v??'');if(/^\s*[=+@-]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'};
 download('ADC-'+subset.length+'.csv','\ufeff'+lines.map(a=>a.map(csv).join(',')).join('\r\n'),'text/csv;charset=utf-8')
};
let catalogItems=[],limit=48;
function drawCatalog(){
 const s=slim(el('facetText').value),hits=catalogItems.filter(x=>slim(x.t).includes(s));
 el('dirCount').textContent='全库共 '+hits.length+' 项，点击可筛选对应题录';
 el('facetBody').innerHTML=hits.slice(0,limit).map((x,i)=>'<button data-i="'+i+'">'+esc(x.t)+'<b>'+x.n+'</b></button>').join('');
 el('facetNext').hidden=hits.length<=limit;
 el('facetBody').onclick=e=>{
    const b=e.target.closest('button');if(!b)return;
    const id=el('facetKind').value,obj=hits[Number(b.dataset.i)];if(!obj)return;
    el('reset').click();el(id).value=obj.v;el(id).dispatchEvent(new Event('change'));el('catalog').open=false;if(el('fold').getAttribute('aria-expanded')==='false')el('fold').click();el('tiles').scrollIntoView()
 }
}
function reloadCatalog(){
 const f=el('facetKind').value;limit=48;el('facetText').value='';
 if(lookups[f])catalogItems=lookups[f].list.map(x=>({...x,t:x.v}));
 else if(f==='speed'||f==='resolution'){
   const k=f==='speed'?'fs':'bits';
   catalogItems=[...el(f).options].slice(1).map(o=>({t:o.text,v:o.value,n:db.filter(r=>r.perf.some(p=>posInBin(known(p,k)?p[k]:null,k,o.value))).length}));
 }else{
   const g=selectors.find(s=>s[1]===f||s[2]===f),counts=new Map();
   for(const r of db)for(const v of new Set(f===g[1]?Object.keys(r[g[0]]):Object.values(r[g[0]]).flat()))counts.set(v,(counts.get(v)||0)+1);
   catalogItems=[...counts].map(([v,n])=>({v,t:v,n})).sort((a,b)=>b.n-a.n);
 }
 drawCatalog()
}
el('facetKind').onchange=reloadCatalog;el('facetText').oninput=()=>{limit=48;drawCatalog()};
el('facetNext').onclick=()=>{limit+=48;drawCatalog()};reloadCatalog();


for(const [button,dim] of [['methodsJump','af'],['metricsJump','speed']])el(button).onclick=()=>{el('facetKind').value=dim;reloadCatalog();el('catalog').open=true;el('catalog').scrollIntoView()};
function localLink(r){return onDisk(r)?'<a class="pdf-read" href="'+esc(openFiles.get(r.art))+'" target="_blank" rel="noopener">本地 PDF ↗</a>':''}
const initial=personal?new URLSearchParams():new URL(document.baseURI).searchParams;
for(const [g,a,f]of selectors){if(initial.has(a))el(a).value=initial.get(a);paired(g,false,false);if(initial.has(f))el(f).value=initial.get(f)}
for(const s of ['rvQ','rvIssue','rvType'])if(initial.has(s))el(s).value=initial.get(s);
el('rvOpen').checked=initial.get('expand')==='1';
if(initial.has('summarySrc'))el('summarySrc').value=initial.get('summarySrc');
for(const f of [...dimensions,'q','v','arch','y','availability'])if(initial.has(f))el(f).value=initial.get(f);
if(initial.get('mode')==='both')mode=3;
if(!personal&&['today','week','month','candidate'].includes(initial.get('mode')))dailyMode=initial.get('mode');
if(!personal)window.dayTimer=setInterval(refreshDay,60000);
showDaily();
for(let id of [...rangesUI,'order'])if(initial.has(id))el(id).value=initial.get(id);
if(initial.get('view')==='perf')tableView=true;
for(const [k] of cols)for(const pre of ['lo','hi'])if(initial.has(pre+k)){el(pre+k).value=initial.get(pre+k);el('advanced').open=true}

el('fold').onclick=()=>{
 const b=el('fold'),more=b.parentElement.classList.toggle('more');
 b.textContent=more?'收起详细筛选':'展开机构、方法与数值筛选';b.setAttribute('aria-expanded',String(more))
};
el('fold').setAttribute('aria-expanded','false');
if((location.search.length>1&&!dailyMode)||personal)el('fold').click();
// Reuse the main form's semantics for saved searches, including units and dependent menus.
const queryFields=['q','v','y','k','arch','availability',...dimensions,'af','asub','cf','csub','summarySrc',
 ...rangesUI,'order','ufs','upower',...cols.flatMap(([k])=>['lo'+k,'hi'+k]),...(personal?['rvQ','rvType','rvIssue']:[])];
function snapshot(){
 return {mode,dailyMode,tableView,reported:el('reported').checked,expanded:personal&&el('rvOpen').checked,
   fields:Object.fromEntries(queryFields.map(id=>[id,el(id).value]))};
}
function restore(state,week){
 const fields=state.fields,missing=[];
 const assign=id=>{
   const node=el(id),val=fields[id]||'';
   node.value=val;
   if(node.value!==val){missing.push(val);node.value=node.options?.[0]?.value||''}
 };
 for(const id of queryFields)if(id!=='asub'&&id!=='csub')assign(id);
 for(const [g,,f]of selectors){paired(g,false,false);assign(f)}
 for(const f of dimensions)refreshHints[f]();
 for(const k of Object.keys(scales))scales[k]=rangeScale(k);
 el('reported').checked=state.reported;el('rvOpen').checked=personal&&state.expanded;
 el('advanced').open=state.reported||cols.some(([k])=>fields['lo'+k]||fields['hi'+k]);
 if(el('fold').getAttribute('aria-expanded')==='false')el('fold').click();
 if(fields.availability)el('library').open=true;
 mode=state.mode;tableView=state.tableView;dailyMode=week?'week':state.dailyMode;
 tile();showDaily();filter();el('desk').scrollIntoView({block:'start'});
 return missing.length?'部分选项已不可用，请核对条件。':fields.availability?'本地 PDF 条件仅匹配本次已关联的文件。':'';
}
let chart=null;
function showChart(visible,scroll=false){
 el('plotSection').hidden=!visible;
 el('chartToggle').setAttribute('aria-pressed',String(visible));
 if(visible){
   if(!chart)chart=window.ADCChart.create({host:el('chartHost'),cols,value:cleanVal,openPaper:r=>desk.paper(r),
     exportPoints:items=>download("ADC-已选工作点.csv",csvData(items),"text/csv;charset=utf-8")});
   chart.update(points);
   if(scroll)el('plotSection').scrollIntoView({block:'start'});
 }
}
el('chartToggle').onclick=()=>showChart(el('plotSection').hidden,true);
el('closeChart').onclick=()=>{showChart(false);el('performance').scrollIntoView()};
const desk=window.ADCDesk.create({
 db,personal,el,esc,canon,filter,download,snapshot,restore,queryFields,localLink,paperMetrics,labelFor,
 compare:(r,p)=>{showChart(true);chart.compare(r,p)}
});
disposeView=()=>{chart?.destroy();desk.destroy()};
localTotal();tile();filter();
if(initial.get('example')==='fast')el('samplePerf').click();
if(initial.get('chart')==='1')showChart(true,true);
if(initial.get('books')==='1')el('allBooks').click();
}
if(window.ADC_DATA?.length)start([...(window.ADC_UPDATES?.entries||[]),...window.ADC_DATA]);
else el('boot').textContent='未载入题录。请重新加载本页。';
