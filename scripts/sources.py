"""Public metadata only. Dates used for discovery differ from publication dates."""
import gzip
import html
import json
import re
import time
from datetime import timedelta
from urllib.error import HTTPError
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen

JOURNALS = {'JSSC': '0018-9200', 'TCAS-I': '1549-8328',
            'TCAS-II': '1549-7747', 'TVLSI': '1063-8210'}
CONFERENCES = {
    'A-SSCC': r'\ba-?sscc\b|asian solid-state circuits conference',
    'ISSCC': r'\bisscc\b|international solid-state circuits conference',
    'ESSERC': r'\bess(?:erc|circ)\b|european (?:solid-state (?:circuits|electronics)|conference on solid-state electronics)',
    'CICC': r'\bcicc\b|custom integrated circuits conference',
    'VLSI': r'symposium on vlsi (?:technology|circuits)',
    'ISCAS': r'\biscas\b|international symposium on circuits and systems\b',
    'ICTA': r'(?:international )?conference on integrated circuits?,? technologies and applications\b',
}
UA = 'ADC-Literature/1.0 (+https://github.com/lswang233/adc-literature)'
CR = 'https://api.crossref.org/'
OA = 'https://api.openalex.org/works'
FIELDS = ('DOI,title,resource,published-print,published,published-online,container-title,'
          'author,volume,issue,page,license,created,event,abstract')
_last = 0.0

def clean(s):
    s = re.sub(r'<[^>]{1,250}>', ' ', str(s or ''))
    return ' '.join(html.unescape(s).split())

def conference(s):
    label = clean(s).lower().replace('solid state', 'solid-state')
    label = re.sub('[‐‑‒–—]', '-', label)
    if re.search(r'\b(?:apccas|asicon|lascas|ap-?iscas|iscas workshop)\b', label):
        return None
    for key, pat in CONFERENCES.items():
        if re.search(pat, label):
            return 'ISSCC短课' if key=='ISSCC' and re.search(r'tutorial|short course',label) else key
    return None

def get(url, params=None, attempts=3):
    global _last
    if params:
        url += '?' + urlencode(params)
    for i in range(attempts):
        time.sleep(max(0, _last + 1.05 - time.monotonic()))
        _last = time.monotonic()
        try:
            req = Request(url, headers={'User-Agent':UA,'Accept':'application/json','Accept-Encoding':'gzip'})
            with urlopen(req, timeout=35) as f:
                blob = f.read()
                if f.headers.get('Content-Encoding') == 'gzip':
                    blob = gzip.decompress(blob)
                return json.loads(blob)
        except (OSError,ValueError) as e:
            if i+1==attempts or isinstance(e, HTTPError) and e.code in (400,401,403,404):
                raise
            wait = 3*(2**i)
            if isinstance(e, HTTPError) and e.code==429:
                wait = max(15, int(e.headers.get('Retry-After', '15')))
            time.sleep(wait)

def crossref(endpoint, **params):
    data = get(CR+endpoint,params)
    if data.get('status')!='ok' or not isinstance(data.get('message'),dict):
        raise ValueError('Crossref response incomplete')
    return data['message']

def papers(endpoint, filters):
    cursor = '*'
    got = 0
    visited = set()
    for _ in range(80):
        batch = crossref(endpoint,filter=filters,rows=300,cursor=cursor,select=FIELDS)
        items = batch['items']
        got += len(items)
        for r in items:
            doi = clean(r.get('DOI')).lower()
            if doi and doi not in visited:
                visited.add(doi)
                yield r
        if got >= batch['total-results']:
            return
        if not items or not batch.get('next-cursor'):
            raise ValueError('Crossref pagination incomplete')
        cursor = batch['next-cursor']
    raise ValueError('Crossref exceeded pagination limit')

def intervals(start,end,days=7):
    while start<=end:
        last=min(start+timedelta(days=days-1),end)
        yield start,last
        start=last+timedelta(days=1)

def window(lo,hi,kind='created'):
    return f'from-{kind}-date:{lo},until-{kind}-date:{hi}'

def journal(venue,lo,hi):
    endpoint = 'journals/'+JOURNALS[venue]+'/works'
    # The journal endpoints include Early Access. An online-date pass also finds
    # articles that acquired an online date after DOI registration.
    for start,end in intervals(lo,hi,30):
        for kind in ('created','online-pub'):
            for r in papers(endpoint,window(start,end,kind)):
                yield venue,r

def proceedings(lo,hi):
    for start,end in intervals(lo,hi):
        filters = 'prefix:10.1109,type:proceedings-article,'+window(start,end)
        # Discover registration batches, then enumerate only the target venues.
        m = crossref('works',filter=filters,rows=0,facet='container-title:1000')
        counts = m.get('facets',{}).get('container-title',{}).get('values',{})
        if m['total-results'] and not counts:
            raise ValueError('Missing venue facets')
        if len(counts)>=1000:
            if start==end:
                raise ValueError('Conference facet limit reached')
            mid=start+(end-start)//2
            yield from proceedings(start,mid)
            yield from proceedings(mid+timedelta(days=1),end)
            continue
        for title,count in counts.items():
            ven = conference(title)
            if not ven:
                continue
            # Crossref's filter grammar treats commas as separators, including
            # the comma in ICTA. Use ranked discovery, then require an exact
            # container match and reconcile against the facet count.
            exact = []
            if ',' in title or ':' in title:
                for offset in range(0,10000,300):
                    page = crossref('works',filter=filters,rows=300,offset=offset,select=FIELDS,
                                    **{'query.container-title':title})
                    exact.extend(x for x in page['items'] if title in x.get('container-title',[]))
                    if len(exact)>=count or len(page['items'])<300:
                        break
            else:
                items = papers('works',filters+',container-title:'+title)
                exact = [r for r in items if title in r.get('container-title',[])]
            if len(exact)<count:
                raise ValueError('Conference registration batch incomplete: '+ven)
            for r in exact:
                yield ven,r

def oadata(candidates):
    """Best-effort DOI enrichment. Never write abstracts, contact details or raw API data."""
    mapped = {}
    for i in range(0,len(candidates),35):
        keys = candidates[i:i+35]
        try:
            answer = get(OA,{'filter':'doi:'+'|'.join(keys),'per_page':len(keys),
                             'select':'doi,authorships,abstract_inverted_index'},attempts=2)
            for item in answer['results']:
                key = (item.get('doi') or '').lower().removeprefix('https://doi.org/')
                if key in keys:
                    mapped[key] = item
        except (OSError,ValueError,KeyError,TypeError) as e:
            print('OpenAlex optional enrichment unavailable:',type(e).__name__)
            break
    return mapped

def abstract_of(r,oa):
    text = clean(r.get('abstract'))
    if text:
        return text[:12000], 'Crossref'
    index = oa.get('abstract_inverted_index') or {}
    tokens = sorted((pos,w) for w,positions in index.items() for pos in positions if 0<=pos<2200)
    return ' '.join(w for _,w in tokens)[:12000], 'OpenAlex' if tokens else ''
