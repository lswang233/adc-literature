'use strict';
window.ADCDesk=(()=>{
 const statuses=['待阅读','精读中','已读','已引用'];
 const schema='adc-reading-list-v1';
 const isString=(v,n)=>typeof v==='string'&&v.length<=n;
 const validId=id=>typeof id==='string'&&/^[a-z0-9]{1,32}$/i.test(id);
 function requireValid(ok){if(!ok)throw Error('备份格式或数据范围不正确')}
 const blank=()=>({schema,books:{},queries:[]});
 function parseState(raw,fields){
   const data=JSON.parse(raw),out=blank();
   requireValid(data?.schema===schema&&data.books&&typeof data.books==='object'&&!Array.isArray(data.books));
   requireValid(Array.isArray(data.queries)&&data.queries.length<=250);
   for(const [id,b] of Object.entries(data.books)){
     requireValid(validId(id)&&statuses.includes(b.status)&&isString(b.note,12000)&&isString(b.tags,300));
     out.books[id]={status:b.status,note:b.note,tags:b.tags};
   }
   const names=new Set();
   for(const q of data.queries){
     requireValid(isString(q.name,80)&&q.name.trim()&&!names.has(q.name));
     names.add(q.name);
     requireValid(Number.isInteger(q.mode)&&q.mode>=0&&q.mode<=4&&['','today','week','month','candidate'].includes(q.dailyMode));
     requireValid([q.reported,q.expanded,q.tableView,q.shelf].every(v=>typeof v==='boolean'));
     requireValid(['',...statuses].includes(q.progress)&&isString(q.noteQuery,1000)&&isString(q.noteTag,300));
     requireValid(q.fields&&fields.every(k=>isString(q.fields[k],4096)));
     out.queries.push({name:q.name,mode:q.mode,dailyMode:q.dailyMode,tableView:q.tableView,reported:q.reported,
       expanded:q.expanded,shelf:q.shelf,progress:q.progress,noteQuery:q.noteQuery,noteTag:q.noteTag,
       fields:Object.fromEntries(fields.map(k=>[k,q.fields[k]]))});
   }
   return out;
 }
 function merge(base,extra){
   const names=new Set(base.queries.map(q=>q.name));
   return {schema,books:{...extra.books,...base.books},queries:[...base.queries,...extra.queries.filter(q=>!names.has(q.name))]};
 }
 // Rank only shared technical labels. A missing method or a generic bucket is not evidence.
 function relatedIndex(db){
   const lookup=new Map(),postings=new Map(),ignore=new Set(['具体方法未标明','其他转换架构','其他误差校准','校准方式','校准算法','校准与误差补偿']);
   for(const row of db){
     const keys=new Set();
     for(const group of ['am','cm']){
       for(const [parent,children] of Object.entries(row[group])){
         if(!ignore.has(parent))keys.add(group+'0'+parent);
         for(const child of children)if(child&&!ignore.has(child))keys.add(group+'1'+child);
       }
     }
     lookup.set(row.art,keys);
     for(const key of keys){
       if(!postings.has(key))postings.set(key,[]);
       postings.get(key).push(row);
     }
   }
   return (base,group='')=>{
     const matches=new Map();
     for(const key of lookup.get(base.art)||[]){
       if(group&&!key.startsWith(group))continue;
       const groupRows=postings.get(key);
       const weight=(key[2]==='1'?2:1)*Math.log(1+db.length/groupRows.length);
       for(const row of groupRows){
         if(base.art===row.art||base.doi&&row.doi===base.doi)continue;
         if(!matches.has(row))matches.set(row,{row,score:0,reasons:[]});
         const item=matches.get(row);
         item.score+=weight;item.reasons.push({text:key.slice(3),weight});
       }
     }
     return [...matches.values()].sort((a,b)=>b.score-a.score||b.row.y-a.row.y).slice(0,10)
       .map(({row,reasons})=>({row,reasons:[...new Set(reasons.sort((a,b)=>b.weight-a.weight).map(t=>t.text))]}));
   };
 }
 function create({db,personal,el,esc,canon,filter,download,snapshot,restore,queryFields,localLink,paperMetrics,labelFor,compare}){
   const key=schema+(personal?'-offline':'-public');
   const byId=new Map(db.map(r=>[r.art,r]));
   const dlg=el('dsDialog'),content=el('dsContent'),citations=window.ADCCitations;
   const notice=s=>{el('dsStatus').textContent=s};
   const message=s=>{el('dsMessage').textContent=s};
   let state=blank(),lastRaw=null,readOnly=false,rows=[],inShelf=false;
   const book=id=>Object.hasOwn(state.books,id)?state.books[id]:null;
   const tags=b=>b.tags.split(/[,，;；\n]+/).map(t=>t.trim()).filter(Boolean);
   const currentBooks=()=>Object.entries(state.books).filter(([id])=>byId.has(id));
   function load(){
     try{
       lastRaw=localStorage.getItem(key);
       state=lastRaw===null?blank():parseState(lastRaw,queryFields);
     }catch{
       readOnly=true;notice('浏览器存储不可用或原数据异常，收藏暂时只在此页有效。请导出备份。');
     }
   }
   load();
   function commit(next,success){
     let raw;
     const warn=s=>dlg.open?message(s):notice(s);
     try{raw=JSON.stringify(next);parseState(raw,queryFields)}
     catch{warn('保存失败，请缩短输入或减少检索条数（最多 250 条）。');return false}
     if(!readOnly){
       try{
         if(localStorage.getItem(key)!==lastRaw){
           warn('其他标签页已修改收藏。请保留正在编辑的内容并刷新后重试。');return false;
         }
         localStorage.setItem(key,raw);lastRaw=raw;
       }catch{readOnly=true}
     }
     state=next;
     notice(readOnly?'当前更改仅在此页有效，请立即导出备份。':success);
     updateTools();return true;
   }
   function modal(title,html,focus){
     el('dsTitle').textContent=title;content.innerHTML=html;message('');
     if(!dlg.open)dlg.showModal();
     dlg.scrollTop=0;if(focus)el(focus).focus();
   }
   const close=()=>dlg.close();
   el('dsClose').onclick=close;
   dlg.onclose=()=>{content.replaceChildren();message('')};
   const line=r=>'<p class="ds-paper">'+esc(r.v)+' · '+r.y+'　'+esc(r.t)+'</p>';
   function write(id,entry,success){
     const books={...state.books};
     if(entry)books[id]=entry;else delete books[id];
     if(!commit({...state,books},success))return;
     close();filter(true);
   }
   const emptyBook=()=>({status:statuses[0],tags:'',note:''});
   function editor(r){
     const b=book(r.art)||emptyBook();
     modal('阅读笔记',line(r)+
       '<div class="ds-form"><label>阅读进度<select id="editProgress">'+statuses.map(x=>'<option>'+x+'</option>').join('')+'</select></label>'+
       '<label>标签（用逗号分隔）<input id="editTags" maxlength="300" placeholder="第三章，时序偏斜，待复现"></label></div>'+
       '<label>个人笔记<textarea id="editNote" rows="7" maxlength="12000" placeholder="关键电路、适用条件、与本工作的区别、待核实页码…"></textarea></label>'+
       '<small>保存后自动加入收藏。笔记仅保存在当前浏览器，可通过备份迁移。</small>'+
       '<div class="ds-buttons"><button id="saveNote" class="ds-primary">保存笔记</button><button id="cancelNote">取消</button></div>');
     el('editProgress').value=b.status;el('editTags').value=b.tags;el('editNote').value=b.note;
     el('editNote').focus();
     el('cancelNote').onclick=close;
     el('saveNote').onclick=()=>write(r.art,{status:el('editProgress').value,tags:el('editTags').value.trim(),note:el('editNote').value},'已保存阅读笔记');
   }
   function toggle(r){
     const b=book(r.art);
     if(!b)return write(r.art,emptyBook(),'已加入待阅读清单');
     if(!b.note&&!b.tags&&b.status===statuses[0])return write(r.art,null,'已取消收藏');
     modal('取消收藏？',line(r)+'<p>取消收藏将一并删除此篇的笔记、标签和阅读进度。</p>'+
       '<div class="ds-buttons"><button id="keepBook">保留收藏</button><button id="dropBook">删除这条记录</button></div>','keepBook');
     el('keepBook').onclick=close;el('dropBook').onclick=()=>write(r.art,null,'已删除这条收藏');
   }
   function actions(r,p,full=false){
     const b=book(r.art),pts=r.active||[];
     return '<div class="ds-actions" data-book="'+esc(r.art)+'" data-full="'+full+'">'+
       '<button data-act="star" aria-pressed="'+!!b+'">'+(b?'★ '+b.status:'☆ 收藏')+'</button>'+
       '<button data-act="edit">'+(b?'编辑笔记':'写笔记')+'</button><button data-act="cite">引用</button><button data-act="related">相近论文</button>'+
       (p||pts.length?'<button data-act="compare" data-pt="'+(p?pts.indexOf(p):-1)+'">加入对比</button>':'')+
       (b?tags(b).map(t=>'<span>'+esc(t)+'</span>').join(''):'')+'</div>'+
       (b?.note?'<details class="ds-note"><summary>查看笔记</summary><div>'+esc(b.note)+'</div></details>':'');
   }
   let rank=null;
   function related(r,group=''){
     if(!rank)rank=relatedIndex(db);
     const list=rank(r,group);
     modal('相近论文',line(r)+
       '<div class="ds-buttons"><select id="relatedType" aria-label="相似依据"><option value="">架构与校准</option><option value="am">只看架构与电路</option><option value="cm">只看误差与校准</option></select></div>'+
       '<p><small>全库匹配，最多列出 10 篇。具体方法和少见标签权重更高，同分时按年份从新到旧。下方列出共同标签，结果不代表引用关系。</small></p>'+
       (list.length?list.map(({row,reasons},i)=>'<div class="ds-related"><small>'+esc(row.v)+' · '+row.y+'　'+esc(reasons.join(' / '))+'</small>'+
         '<button data-related="'+i+'">'+esc(row.t)+'</button></div>').join(''):'<p>该方向没有足够的共同标签，请尝试其他范围。</p>'));
     el('relatedType').value=group;
     el('relatedType').onchange=()=>related(r,el('relatedType').value);
     content.querySelectorAll('[data-related]').forEach(b=>b.onclick=()=>paper(list[Number(b.dataset.related)].row,()=>related(r,group)));
   }
   function paper(r,back){
     const full=!!back||!rows.includes(r);
     if(full)r={...r,active:r.perf||[]};
     modal('论文与工作点',line(r)+'<div class="ds-authors">'+esc(r.authors||'')+'</div>'+
       '<p>'+[r.arch,r.topics,r.doi].filter(Boolean).map(esc).join('　·　')+'</p>'+paperMetrics(r)+
       '<div class="ds-buttons">'+(r.url?'<a href="'+esc(r.url)+'" rel="noopener" target="_blank">出版方详情 ↗</a>':'')+
       localLink(r)+'<button id="findPaper">在列表中定位</button>'+(back?'<button id="backRelated">返回相近论文</button>':'')+'</div>'+actions(r,null,full));
     if(back)el('backRelated').onclick=back;
     el('findPaper').onclick=()=>{
       close();el('reset').click();el('q').value=r.art;filter();el('results').scrollIntoView();
     };
   }
   function addPoint(r,index){
     const pts=r.active||[];
     if(index>=0||pts.length===1){close();compare(r,pts[Math.max(0,index)]);return}
     modal('选择要对比的工作点',line(r)+pts.map((p,i)=>'<div class="ds-point">'+
       '<button data-point="'+i+'">比较工作点 '+(i+1)+'</button> '+labelFor(p)+paperMetrics({active:[p]})+'</div>').join(''));
     content.querySelectorAll('[data-point]').forEach(btn=>btn.onclick=()=>{close();compare(r,pts[Number(btn.dataset.point)])});
   }
   function handle(e){
     const btn=e.target.closest('button[data-act]');if(!btn)return;
     const r=byId.get(btn.closest('[data-book]').dataset.book);if(!r)return;
     if(btn.dataset.act==='related')related(r);
     if(btn.dataset.act==='edit')editor(r);
     if(btn.dataset.act==='star')toggle(r);
     if(btn.dataset.act==='cite')references([r]);
     if(btn.dataset.act==='compare'){
       const full=btn.closest('[data-book]').dataset.full==='true';
       addPoint(full?{...r,active:r.perf||[]}:r,Number(btn.dataset.pt));
     }
   }
   el('results').addEventListener('click',handle);content.addEventListener('click',handle);
   const formats={
     bib:['BibTeX','bib','application/x-bibtex'],
     ris:['RIS','ris','application/x-research-info-systems'],
     text:['GB/T 7714 草稿','txt','text/plain']
   };
   function exportRefs(list,format){
     const [,ext,mime]=formats[format];
     download('ADC-'+list.length+'.'+ext,citations[format](list),mime+';charset=utf-8');
   }
   function references(list){
     modal('参考文献 · '+list.length+' 篇','<div class="ds-buttons">'+
       '<select id="refFormat" aria-label="参考文献格式">'+['text','bib','ris'].map(k=>'<option value="'+k+'">'+formats[k][0]+'</option>').join('')+'</select>'+
       '<button id="copyRef" class="ds-primary">复制</button><button id="saveRef">下载</button></div>'+
       '<textarea id="refBody" aria-label="引文预览" readonly rows="11"></textarea>'+
       '<small>按当前论文顺序生成。按 GB/T 7714 顺序编码常见格式整理草稿，缺项留空。定稿前请对照原文核对姓名、卷期、页码和出版信息。</small>');
     const body=el('refBody'),format=el('refFormat');
     format.onchange=()=>{body.value=citations[format.value](list);body.scrollTop=0;message('')};
     format.onchange();el('saveRef').onclick=()=>exportRefs(list,format.value);
     el('copyRef').onclick=async()=>{
       try{await navigator.clipboard.writeText(body.value);message('已复制 '+list.length+' 篇引文。')}
       catch{body.focus();body.select();message('已选中引文，请按 Ctrl+C 或使用系统菜单复制。')}
     };
   }
   for(const k of ['ris','bib'])el(k).onclick=()=>exportRefs(rows,k);
   el('refs').onclick=()=>references(rows);

   function setShelf(on){
     if(!readOnly)notice('');
     inShelf=on;el('shelf').setAttribute('aria-pressed',String(on));el('dsFilters').hidden=!on;
     if(!on){for(const k of ['progress','noteTag','noteQuery'])el(k).value=''}
   }
   el('shelf').onclick=()=>{setShelf(!inShelf);filter()};
   el('allBooks').onclick=()=>{el('reset').click();setShelf(true);filter();el('desk').scrollIntoView()};
   el('progress').onchange=el('noteTag').onchange=el('noteQuery').oninput=filter;
   function matcher(){
     if(!inShelf)return ()=>true;
     const status=el('progress').value,tag=el('noteTag').value,words=canon(el('noteQuery').value.trim()).split(/\s+/).filter(Boolean);
     return r=>{
       const b=book(r.art);
       return !!b&&(!status||b.status===status)&&(!tag||tags(b).includes(tag))&&words.every(w=>canon(b.note+' '+b.tags).includes(w));
     };
   }
   el('bookCsv').onclick=()=>{
     const csv=v=>{let s=String(v??'');if(/^\s*[-+@=]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'};
     const items=rows.filter(r=>book(r.art)).map(r=>{
       const b=book(r.art);return [r.t,r.v,r.y,r.doi,r.art,b.status,b.tags,b.note,r.url];
     });
     const lines=[['题名','来源','年','DOI','文献编号','阅读进度','标签','笔记','链接'],...items];
     download('ADC-阅读笔记.csv','\ufeff'+lines.map(row=>row.map(csv).join(',')).join('\r\n'),'text/csv;charset=utf-8');
   };
   function showQueries(open){
     el('queries').setAttribute('aria-expanded',String(open));el('dsQueries').hidden=!open;
   }
   el('queries').onclick=()=>showQueries(el('dsQueries').hidden);
   el('saveQuery').onclick=()=>{
     if(el('notice').classList.contains('warn')){notice('请先修正数值筛选范围。');el('notice').scrollIntoView();return}
     modal('保存当前检索','<label>检索名称<input id="queryName" maxlength="80" placeholder="例如　高速交织 ADC 的时偏校准"></label>'+
       '<p>当前匹配 '+rows.length.toLocaleString('en')+' 篇。保存筛选条件、数值单位、题录或表格视图及排序，每次打开时重新检索。</p>'+
       '<small>只保存在本浏览器，不保存 PDF 或图表对比列表。</small><div class="ds-buttons"><button id="saveSearch" class="ds-primary">保存检索</button></div>','queryName');
     const input=el('queryName');
     input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)el('saveSearch').click()};
     el('saveSearch').onclick=()=>{
       const name=input.value.trim();if(!name){message('请输入检索名称。');return}
       if(state.queries.some(q=>q.name===name)){message('该名称已存在，请换一个名称。');return}
       const query={...snapshot(),name,shelf:inShelf,progress:el('progress').value,noteQuery:el('noteQuery').value,noteTag:el('noteTag').value};
       if(commit({...state,queries:[query,...state.queries]},'已保存检索')){close();showQueries(true)}
     };
   };
   function run(q,week){
     setShelf(q.shelf);
     el('progress').value=q.progress;el('noteQuery').value=q.noteQuery;
     if(q.noteTag&&![...el('noteTag').options].some(o=>o.value===q.noteTag))el('noteTag').add(new Option(q.noteTag,q.noteTag));
     el('noteTag').value=q.noteTag;
     showQueries(false);
     const warning=restore(q,week);
     notice(warning||'已应用「'+q.name+'」'+(week?' · 近 7 天新增':''));
   }
   function remove(q){
     modal('删除常用检索？','<p>'+esc(q.name)+'</p><div class="ds-buttons"><button id="keepSearch">保留</button><button id="removeSearch">删除检索</button></div>','keepSearch');
     el('keepSearch').onclick=close;
     el('removeSearch').onclick=()=>{if(commit({...state,queries:state.queries.filter(item=>item!==q)},'已删除检索'))close()};
   }
   el('dsQueries').onclick=e=>{
     const btn=e.target.closest('[data-search]');if(!btn)return;
     const q=state.queries[Number(btn.closest('[data-index]').dataset.index)];
     if(btn.dataset.search==='remove')remove(q);
     else run(q,btn.dataset.search==='week');
   };
   function updateTools(){
     const books=currentBooks(),list=state.queries;
     el('bookCount').textContent=books.length;
     el('queryCount').textContent=list.length;
     const tag=el('noteTag'),selected=tag.value;
     tag.replaceChildren(new Option('全部标签',''));
     const values=new Set(books.flatMap(([,b])=>tags(b)));
     if(selected)values.add(selected);
     for(const t of [...values].sort((a,b)=>a.localeCompare(b,'zh-CN')))tag.add(new Option(t,t));
     tag.value=selected;
     el('dsQueries').innerHTML=list.length?list.map((q,i)=>
       '<div class="ds-query" data-index="'+i+'"><button data-search="run">'+esc(q.name)+'</button>'+
       (personal||q.dailyMode==='candidate'?'':'<button data-search="week" title="将时间范围切换为近 7 天，保留其余检索条件">近 7 天新增</button>')+
       '<button data-search="remove">删除</button></div>').join(''):'<small>先按架构、算法或性能设置条件，再点击“保存当前检索”。</small>';
   }
   const scope=personal?'本地索引':'公开索引';
   el('backup').onclick=()=>{
     modal('备份与恢复 · '+scope,'<p>本浏览器已保存 '+Object.keys(state.books).length+' 篇收藏和 '+state.queries.length+' 条检索。</p>'+
       '<p>备份只包含文献编号、进度、标签、个人笔记及保存的检索条件。请妥善保管备份文件。清除浏览器数据会删除本机收藏。</p>'+
       '<p>公开索引与本地导入模式分开保存。可在另一设备的相同模式导入备份，重复编号和同名检索保留当前内容。</p>'+
       '<div class="ds-buttons"><button id="backupOut" class="ds-primary">导出 JSON 备份</button><button id="backupIn">从备份合并</button></div>');
     el('backupOut').onclick=()=>download('ADC-'+scope+'-阅读备份.json',JSON.stringify({scope,...state},null,2),'application/json;charset=utf-8');
     el('backupIn').onclick=()=>el('bookFile').click();
   };
   el('bookFile').onchange=async e=>{
     const file=e.target.files[0];e.target.value='';if(!file)return;
     try{
       requireValid(file.size<=16000000);
       const raw=await file.text();
       if(!dlg.open||!el('backupIn'))return;
       if(JSON.parse(raw).scope!==scope){message('请在导出备份时使用的索引模式中导入。');return}
       const imported=parseState(raw,queryFields),next=merge(state,imported);
       const n=Object.keys(next.books).length-Object.keys(state.books).length,m=next.queries.length-state.queries.length;
       if(!n&&!m){message('没有新的收藏或检索，当前记录已保留。');return}
       const text='新增 '+n+' 篇收藏、'+m+' 条检索';
       modal('确认合并备份','<p>'+text+'。重复内容保留当前版本。</p><button class="ds-primary" id="mergeBooks">确认合并</button>');
       el('mergeBooks').onclick=()=>{if(commit(next,text)){close();filter(true)}};
     }catch{message('无法读取备份，请选择本站导出的 JSON 备份文件。')}
   };
   updateTools();
   function onRender(list){
     rows=list;
     for(const id of ['csv','ris','bib','refs','bookCsv'])el(id).disabled=!rows.length;
     if(readOnly)return;
     if(!rows.length&&inShelf){
       notice(currentBooks().length?'本次筛选没有收藏，可点“查看全部收藏”。':'请先在题录上点“收藏”或“写笔记”。');
     }else if(/^(本次筛选没有收藏|请先在题录)/.test(el('dsStatus').textContent))notice('');
   }
   return {actions,matcher,paper,onRender,reset:()=>{setShelf(false);showQueries(false);if(!readOnly)notice('')},
     destroy(){el('results').removeEventListener('click',handle);content.removeEventListener('click',handle);close()}};
 }
 return {create,parseState,merge,blank,relatedIndex};
})();
