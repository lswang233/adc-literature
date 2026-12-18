"""Check the immutable base, append-only schema and publication whitelist."""
import hashlib
from update import ROOT,load,homepage,validate,signatures,serialize,OUT
def check():
    if hashlib.sha256((ROOT/'records.js').read_bytes()).hexdigest()!='60deaf3c9588e6086f5573ed36f9ad7c1425338102c5d847fd5d282b3fdfb66d':
        raise ValueError('Base data changed unexpectedly')
    base,state=load()
    if set(state)!={'checkedAt','entries','sources','schema'} or state['schema']!=1:
        raise ValueError('Invalid update schema')
    if serialize(state)!=OUT.read_text('utf-8'):
        raise ValueError('Unsafe wrapper or encoding')
    if homepage(base,state) not in (ROOT/'README.md').read_text('utf-8'):
        raise ValueError('README out of sync')
    keys=set().union(*(signatures(r) for r in base))
    for row in state['entries']:
        validate(row)
        tokens=signatures(row)
        if not tokens.isdisjoint(keys):
            raise ValueError('Duplicate article')
        keys.update(tokens)
    print('Publishable records:',len(base)+len(state['entries']))
if __name__=='__main__':
    check()
