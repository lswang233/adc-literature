"""Idempotent, public-only daily metadata updates; run with Python 3.11+."""
import argparse
import json
import os
import re
import sys
import tempfile
import unicodedata
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import sources
from sources import clean
from taxonomy import classify
from metrics import extract_metrics
import theses

ROOT = Path(__file__).resolve().parents[1]
CST = timezone(timedelta(hours=8))
BASE = date(2026,12,18)
OUT = ROOT / 'updates.js'
PREFIX = 'window.ADC_UPDATES='
NAME = 'window.ADC_DATA='
NETWORK = (OSError,ValueError,KeyError,TypeError,RuntimeError,IndexError)
BASE_KEYS = set('art t v y m authors container volume issue page doi oa url pdf org who tutor kw osrc today topics kind arch h c perf am cm focus alias aliasdoi'.split())
NEW_KEYS = BASE_KEYS | set('autoFocus added registered online abstractSource'.split())
METRICS = set('fs bits node power sndr sfdr enob walden schreier calc source group note condition'.split())

def parse_file(path, prefix):
    s = path.read_text('utf-8-sig').strip()
    if not s.startswith(prefix) or not s.endswith(';'):
        raise ValueError('Invalid data wrapper')
    return json.loads(s[len(prefix):-1])

def load():
    base = parse_file(ROOT/'records.js',NAME)
    extra = parse_file(OUT,PREFIX) if OUT.exists() else {'schema':1,'entries':[],'sources':{}}
    return base, extra

def serialize(state):
    data = json.dumps(state,ensure_ascii=False,separators=(',',':'),allow_nan=False,sort_keys=True)
    return PREFIX+data.replace('<',r'\u003c').replace('>',r'\u003e').replace('\u2028',r'\u2028').replace('\u2029',r'\u2029')+';\n'

def save(state, path=OUT):
    text = serialize(state)
    with tempfile.NamedTemporaryFile('w',encoding='utf-8',dir=path.parent,delete=False) as f:
        f.write(text)
    os.replace(f.name, path)

def plain(s,limit=600):
    s=clean(s)
    s=re.sub(r'[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069\ufeff]', '', s)
    s=re.sub(r'\S+@\S+|(?:https?://|www\.)\S+', '', s, flags=re.I)
    return s.strip()[:limit]

def normal(s):
    return ''.join(c for c in unicodedata.normalize('NFKC',str(s or '')).casefold() if c.isalnum())

def doi_of(r):
    return clean(r.get('DOI')).lower()

def article(raw):
    primary = ((raw.get('resource') or {}).get('primary') or {}).get('URL','')
    m = re.search(r'(?:/document/|[?&]arnumber=)(\d{5,12})(?:[/?&#]|$)',primary,re.I)
    return m[1] if m else ''

def signatures(row):
    vals = set()
    for k in ['doi','aliasdoi','art','alias']:
        v = str(row.get(k) or '').lower().strip()
        if v:
            vals.add(('doi' if k.endswith('doi') else 'id',v))
    title = normal(row.get('t'))
    if len(title)>=12:
        vals.add(('text',row.get('v'),row.get('y'),title))
    return vals

def parts(field):
    dp=(field or {}).get('date-parts') or [[]]
    if isinstance(dp,list) and dp and isinstance(dp[0],list):
        return dp[0]
    return []

def date_label(field):
    bits=parts(field)
    if len(bits)<3 or any(type(n)!=int for n in bits[:3]):
        return ''
    try:
        return date(*bits[:3]).isoformat()
    except (ValueError,TypeError,OverflowError):
        return ''

def registered(field):
    s = (field or {}).get('date-time','')
    try:
        return datetime.fromisoformat(s.replace('Z','+00:00')).astimezone(CST).strftime('%Y-%m-%d %H:%M') if s else ''
    except ValueError:
        return ''

def basic(v,raw):
    doi = doi_of(raw)
    if not re.fullmatch(r'10\.1109/[a-z0-9_./()-]+',doi):
        return None
    t = plain((raw.get('title') or [''])[0])
    if not t:
        return None
    art=article(raw)
    caldate=parts((raw.get('event') or {}).get('start')) or parts(raw.get('published-print')) or parts(raw.get('published')) or parts(raw.get('published-online')) or parts(raw.get('created'))
    if not caldate or not isinstance(caldate[0],int) or caldate[0]<1990:
        return None
    month = str(caldate[1]).zfill(2) if len(caldate)>1 and caldate[1] in range(1,13) else '月份待定'
    if not art:
        # Do not infer an IEEE document number from the DOI suffix.
        from hashlib import sha256
        art='D'+sha256(doi.encode()).hexdigest()[:18]
    return dict(art=art,t=t,v=v,y=caldate[0],m=month,doi=doi)

def author_info(raw,oa):
    metadata=raw.get('author') or []
    persons=[plain(' '.join(filter(None,(a.get('given'),a.get('family')))) or a.get('name'),120) for a in metadata]
    aff=[plain(b.get('name'),200) for a in metadata for b in (a.get('affiliation') or [])]
    oa_people = oa.get('authorships') or []
    if not any(persons):
        persons=[plain(a.get('author',{}).get('display_name'),120) for a in oa_people]
    inst=[plain(i.get('display_name'),200) for a in oa_people for i in (a.get('institutions') or [])]
    def unique(values):
        return list(dict.fromkeys(x for x in values if x))
    return unique(persons),unique(inst) or unique(aff),'OpenAlex 论文署名' if any(inst) else ('Crossref 论文署名' if any(aff) else '')

def new_row(seed,day):
    r = {k:'' for k in NEW_KEYS}
    r.update(seed)
    r.update(added=day.isoformat(),focus=False,autoFocus=False,am={},cm={},perf=[])
    return r

def paper(seed,raw,oa,day):
    text,via=sources.abstract_of(raw,oa)
    result=classify(seed['t'],text,seed['v'])
    if result is None:
        return None
    metrics=extract_metrics(seed['t'],text) if result['kind'] not in ('系统应用','延伸参考') else []
    if metrics:
        fs=max((point.get('fs',0) for point in metrics),default=0)
        result=classify(seed['t'],text,seed['v'],fs) or result
    row=new_row(seed,day)
    row.update(result)
    row['perf']=metrics
    row['abstractSource']=via
    people,orgs,osrc=author_info(raw,oa)
    row.update(who=people,authors=', '.join(people),org=orgs,osrc=osrc)
    art=seed['art']
    if art.isdigit():
        row.update(url=f'https://ieeexplore.ieee.org/document/{art}/',
                   pdf=f'https://ieeexplore.ieee.org/stampPDF/getPDF.jsp?arnumber={art}')
    else:
        row['url']='https://doi.org/'+seed['doi']
    row['container']=plain((raw.get('container-title') or [''])[0])
    for f in ('volume','issue','page'):
        row[f]=plain(raw.get(f),60)
    row['registered']=registered(raw.get('created'))
    row['online']=date_label(raw.get('published-online'))
    for lic in raw.get('license',[]):
        url=lic.get('URL') or ''
        if re.fullmatch(r'https://creativecommons\.org/licenses/[a-z-]+/[0-9.]+/(?:legalcode)?',url):
            row['oa']=url
            break
    return row

def degree(entry,day):
    r = new_row(entry,day)
    labels = classify(r['t'],r['kw'],'博士论文')
    if labels:
        r.update(labels)
    r['container'] = re.split(' / | · ',r['org'][0],1)[0]
    r.update(osrc='学位授予单位',kind='博士学位论文',perf=extract_metrics(r['t']))
    return r

def validate(row):
    if set(row)!=NEW_KEYS or not row['t'] or not isinstance(row['y'],int):
        raise ValueError('Unexpected entry schema')
    date.fromisoformat(row['added'])
    art=row['art']
    if re.fullmatch(r'P\d+',art):
        if row['v']!='博士论文' or row['pdf'] or not re.fullmatch(r'https://cdmd\.cnki\.com\.cn/Article/CDMD-\d+-'+art[1:]+r'\.htm',row['url']):
            raise ValueError('Invalid doctoral record')
    elif art.isdigit():
        if row['url']!='https://ieeexplore.ieee.org/document/'+art+'/' or row['pdf']!='https://ieeexplore.ieee.org/stampPDF/getPDF.jsp?arnumber='+art:
            raise ValueError('Invalid IEEE links')
    elif not (re.fullmatch('D[a-f0-9]{18}',art) and row['url']=='https://doi.org/'+row['doi'] and not row['pdf']):
        raise ValueError('Invalid identifier')
    if row['focus'] or not all(set(m)<=METRICS and m.get('group') in ['title','abs'] for m in row['perf']):
        raise ValueError('Invalid metrics or manual classification')
    if any(not isinstance(row[k],list) for k in ('who','org')) or any(not isinstance(row[k],dict) for k in ('am','cm')):
        raise ValueError('Invalid facets')
    blob=json.dumps(row,ensure_ascii=False,allow_nan=False)
    if re.search(r'(?i)file:/{2,}|[a-z]:\\\\users\\\\|github_pat_|gh[pousr]_[a-z0-9]{20,}|javascript:|</?script\b|\S+@\S+\.\w+',blob):
        raise ValueError('Not safe to publish')

def add_if_new(row,seen,dest):
    if not row or not seen.isdisjoint(signatures(row)):
        return
    validate(row)
    seen.update(signatures(row))
    dest.append(row)

def refresh_bibliography(row,raw):
    """Same venue and DOI, already indexed. Only fill missing public citation fields."""
    art=article(raw)
    if art and row['art'].isdigit() and row['art']!=art:
        return row
    missing={}
    for key in ('volume','issue','page'):
        value=raw.get(key)
        if not row[key] and type(value) in (str,int):
            text=plain(value,60)
            if text:
                missing[key]=text
    online=raw.get('published-online')
    if not row['online'] and isinstance(online,dict):
        stamp=date_label(online)
        if stamp:
            missing['online']=stamp
    if row['m'] in ('','月份待定'):
        # Prefer the conference or print date. Never use the DOI registration
        # month, guess a day or attach a different year's month to this row.
        event=raw.get('event')
        start=event.get('start') if isinstance(event,dict) else None
        for field in (start,raw.get('published-print'),raw.get('published'),online):
            bits=parts(field) if isinstance(field,dict) else []
            if not bits:
                continue
            if bits[0]!=row['y']:
                break
            if len(bits)<2:
                continue
            if type(bits[1])!=int or not 1<=bits[1]<=12:
                break
            if len(bits)>=3 and not date_label(field):
                break
            missing['m']=f'{bits[1]:02d}'
            break
    if not missing:
        return row
    result=dict(row,**missing)
    validate(result)
    return result


def run(now,base,state):
    day=now.date()
    previous=state['sources']
    def since(name):
        stamp=previous.get(name,{}).get('success') or BASE.isoformat()
        return min(day,date.fromisoformat(stamp))-timedelta(days=7)
    entries=list(state['entries'])
    tracked={(r['v'],r['doi'].lower()):i for i,r in enumerate(entries) if r.get('doi')}
    all_rows=base+entries
    seen=set().union(*(signatures(r) for r in all_rows))
    known={r['art'] for r in all_rows}
    new=[]
    status={}
    scanned=set()
    for key in list(sources.JOURNALS)+['会议','知网博士']:
        lo=since(key)
        group=[]
        refreshed={}
        try:
            if key=='知网博士':
                found=theses.discover(day.year,known)
                group=[degree(r,day) for r in found]
                count=len(group)
            else:
                # A failed source keeps its previous watermark and rows.
                rows=sources.proceedings(lo,day) if key=='会议' else sources.journal(key,lo,day)
                pending={}
                batch_ids=set()
                for v,raw in rows:
                    doi=doi_of(raw)
                    i=tracked.get((v,doi))
                    if i is not None:
                        batch_ids.add(doi)
                        old=refreshed.get(i,entries[i])
                        row=refresh_bibliography(old,raw)
                        if row is not old:
                            refreshed[i]=row
                        continue
                    seed=basic(v,raw)
                    if not seed:
                        continue
                    batch_ids.add(seed['doi'])
                    if not seen.isdisjoint(signatures(seed)) or seed['doi'] in scanned:
                        continue
                    pending[seed['doi']]=(seed,raw)
                count=len(batch_ids)
                oa=sources.oadata(list(pending)) if pending else {}
                for doi,(seed,raw) in pending.items():
                    r=paper(seed,raw,oa.get(doi,{}),day)
                    if r:
                        group.append(r)
                scanned.update(batch_ids)
        except NETWORK as e:
            status[key]={'ok':False,'success':previous.get(key,{}).get('success','')}
            print('::warning::'+key+' not refreshed ('+type(e).__name__+' '+str(getattr(e,'code',''))+'). Previous entries retained.',flush=True)
            continue
        before=len(new)
        # Commit replacements only after this source's entire scan succeeded.
        for i,row in refreshed.items():
            entries[i]=row
        for item in group:
            add_if_new(item,seen,new)
        status[key]={'ok':True,'success':day.isoformat(),'checked':count}
        print(f'{key}: {count} candidates, {len(new)-before} new, {len(refreshed)} refreshed',flush=True)
    if not any(st['ok'] for name,st in status.items() if name!='知网博士'):
        raise RuntimeError('All IEEE metadata sources unavailable; refusing to overwrite the published index')
    entries=sorted(new+entries,key=lambda r:(r['added'],r['registered'],r['art']),reverse=True)
    return dict(schema=1,checkedAt=now.isoformat(timespec='minutes'),sources=status,entries=entries),new

def homepage(base,state):
    day=state['checkedAt'][:10]
    items=[r for r in state['entries'] if r['added']==day]
    initial=[r for r in base if r.get('today','').startswith(day)]
    lines=['<!-- daily:start -->','## 今日新增','',
           f"北京时间 {day} · 今日首次收录 **{len(items)+len(initial)}** 条 · [打开今日新增](https://lswang233.github.io/adc-literature/?mode=today) · [最近 7 天](https://lswang233.github.io/adc-literature/?mode=week)",'']
    def display(title):
        return re.sub(r'([\\\x60*_{}\[\]()<>#+.!|~@-])',r'\\\1',title)
    for r in (items+initial)[:5]:
        lines.append(f"- {r['v']} · [{display(r['t'])}](<{r['url']}>)")
    if not items and not initial:
        lines.append('本次检查没有新收录的题录。可查看最近 7 天的结果。')
    failed=[name for name,x in state['sources'].items() if not x['ok']]
    if failed:
        lines.extend(['','本次未能更新 '+'、'.join(failed)+'，已保留上次数据。'])
    lines.extend(['','按首次收录日统计，可能包含补录文献。出版商的上线日、DOI 登记日和收录日分别显示。','<!-- daily:end -->'])
    return '\n'.join(lines)

def update_readme(base,state):
    p=ROOT/'README.md'
    before=p.read_text('utf-8')
    pattern=r'<!-- daily:start -->.*?<!-- daily:end -->'
    after,n=re.subn(pattern,lambda m:homepage(base,state),before,flags=re.S)
    if n!=1:
        raise ValueError('README daily section missing')
    if after!=before:
        p.write_text(after,encoding='utf-8')

def main():
    args=argparse.ArgumentParser()
    args.add_argument('--dry-run',action='store_true')
    options=args.parse_args()
    base,state=load()
    now=datetime.now(CST)
    if state.get('checkedAt') and now.date().isoformat()<state['checkedAt'][:10]:
        raise RuntimeError('Clock is earlier than the published index')
    for r in state['entries']:
        validate(r)
    updated,new=run(now,base,state)
    print('New',len(new),'total',len(base)+len(updated['entries']))
    for r in new[:12]:
        print('Added',r['art'],r['v'],r['t'][:90])
    if not options.dry_run:
        update_readme(base,updated)
        save(updated)
    if os.environ.get('GITHUB_STEP_SUMMARY'):
        with open(os.environ['GITHUB_STEP_SUMMARY'],'a',encoding='utf-8') as f:
            f.write(f"## 文献检查 {updated['checkedAt']}\n\n新增 {len(new)} 条，合计 {len(base)+len(updated['entries'])} 条。\n\n")
            for name,desc in updated['sources'].items():
                f.write(f"- {name}　"+('完成' if desc['ok'] else '未更新，保留旧数据')+'\n')

if __name__=='__main__':
    main()
