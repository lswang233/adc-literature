// Offline checks run on every deployment. Use only synthetic reading-list entries.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
global.window={};
require('../desk.js');
require('../citations.js');
const {blank,parseState,merge,relatedIndex}=window.ADCDesk;
const {bib,ris,text}=window.ADCCitations;

test('All linked scripts and styles are included in the Pages artifact',()=>{
 const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
 const workflow=fs.readFileSync(path.join(root,'.github/workflows/daily.yml'),'utf8');
 const published=workflow.match(/cp index\.html .* _site\//)[0].split(' ').slice(1,-1);
 for(const [,file] of html.matchAll(/<(?:script src|link rel="stylesheet" href)="([^"?]+)/g)){
   assert(published.includes(file),file);assert(fs.existsSync(path.join(root,file)));
 }
 assert(published.every(f=>/^[\w.-]+$/.test(f)&&!/\.(?:pdf|zip|json|csv)$/i.test(f)));
 const ids=[...html.matchAll(/\sid="?([\w-]+)/g)].map(m=>m[1]);
 assert.equal(new Set(ids).size,ids.length);
});
test('A reading list round trip retains notes, filters and units. Merging keeps existing notes.',()=>{
 const state=blank();
 state.books['100']={status:'精读中',note:'第一章\n跟踪误差',tags:'输入相关, TDC'};
 state.queries.push({name:'测试',mode:3,dailyMode:'week',tableView:true,expanded:false,reported:true,shelf:false,
   progress:'',noteQuery:'',noteTag:'',fields:{ufs:'1000',lofs:'1',cf:'时序偏斜'}});
 const parse=x=>parseState(JSON.stringify(x),['ufs','lofs','cf']);
 assert.deepEqual(parse(state),state);
 const extra=parse(state);extra.books['100'].note='另一个版本';
 extra.books['101']={...extra.books['100']};
 const result=merge(state,extra);
 assert.equal(result.books['100'].note,state.books['100'].note);assert.equal(result.queries.length,1);
 assert.deepEqual(result.books['101'],extra.books['101']);
 extra.queries[0].mode=-1;assert.throws(()=>parse(extra));
 extra.queries=[];extra.books['../../file']={...extra.books['100']};assert.throws(()=>parse(extra));
 assert.throws(()=>parse({schema:'invalid',books:{},queries:[]}));
});
test('Related work ignores missing labels, duplicate DOIs and the source article',()=>{
 const a={art:'1',doi:'10.1109/1',y:2010,am:{SAR:['具体方法未标明']},cm:{时序偏斜:['相关法']}};
 const b={...a,art:'2',doi:'10.1109/2',am:{Flash:['具体方法未标明']}};
 const c={...a,art:'3',doi:'10.1109/3',cm:{}};
 const rank=relatedIndex([a,b,c,{...a,art:'4'}]);
 assert.equal(rank(a,'am').length,1);assert.equal(rank(a,'cm').length,1);
 assert.equal(rank(a)[0].row.art,'2');assert(rank(a)[0].reasons.includes('相关法'));
});
test('Citation types, escaping, stable keys, page ranges and Chinese bylines',()=>{
 const r={art:'101',v:'JSSC',authors:'Jane Lee; Max Li',t:'Sample & Hold\n10% ADC',page:'21-25',doi:'10.1109/101',y:2025};
 const d={art:'D1',v:'博士论文',authors:'李明',t:'测试题名',org:['示例大学'],y:2024};
 const output=bib([r,d,r]);
 assert.equal((output.match(/ADC101,/g)||[]).length,1);
 assert(output.includes('21--25')&&output.includes('\\&')&&output.includes('\\%'));
 const data=ris([r,d]);
 for(const line of ['TY  - JOUR','TY  - THES','AU  - 李明','SP  - 21','EP  - 25','DO  - 10.1109/101'])assert(data.includes(line),line);
 assert(text([r,d]).includes('[D]'));assert(text([r]).includes('[J]'));
});
