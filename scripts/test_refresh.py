"""Offline regression tests for bibliography updates in overlapping scans."""
from copy import deepcopy
from datetime import date,datetime
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parent))
import update as u
from test_update import sample

def stamp(*values):
    return {'date-parts':[list(values)]}

@patch('builtins.print',new=lambda *args,**kwargs: None)
class Bibliography(unittest.TestCase):
    def setUp(self):
        raw=sample()
        self.row=u.paper(u.basic('JSSC',raw),raw,{},date(2027,1,3))
        self.details={'DOI':raw['DOI'],'published-online':stamp(2027,1,5),
                      'published-print':stamp(2027,3),'volume':'12','issue':3,'page':'25-38'}

    def scan(self,rows,*,base=None,entries=None):
        now=datetime(2027,1,10,tzinfo=u.CST)
        state={'entries':[self.row] if entries is None else entries,
               'sources':{'JSSC':{'success':'2027-01-09'}}}
        base=[] if base is None else base
        original=deepcopy((base,state))
        with patch.object(u.sources,'journal',side_effect=lambda key,*a: rows if key=='JSSC' else []), \
             patch.object(u.sources,'proceedings',return_value=[]), \
             patch.object(u.sources,'oadata',return_value={}) as enrich, \
             patch.object(u.theses,'discover',return_value=[]):
            result,new=u.run(now,base,state)
        self.assertEqual(original,(base,state))
        self.assertEqual(new,[])
        enrich.assert_not_called()
        return result

    def test_exact_doi_preserves_every_other_field(self):
        raw={**self.details,'title':['Changed title'],'abstract':'Different abstract'}
        result=self.scan([('JSSC',raw)])
        expected=dict(self.row,online='2027-01-05',volume='12',issue='3',page='25-38',m='03')
        self.assertEqual(result['entries'],[expected])
        self.assertEqual(result['sources']['JSSC']['checked'],1)
        self.assertIn('**0**',u.homepage([],result))
        repeated=self.scan([('JSSC',raw)],entries=result['entries'])
        self.assertEqual(result,repeated)

    def test_multiple_passes_keep_first_nonempty_values(self):
        first={'DOI':self.row['doi'],'volume':'10','page':'1-9'}
        row=dict(self.row,m='02',issue='2',online='2026-12-25')
        result=self.scan([('JSSC',first),('JSSC',self.details)],entries=[row])
        self.assertEqual(result['entries'],[dict(row,volume='10',page='1-9')])
        self.assertEqual(result['sources']['JSSC']['checked'],1)

    def test_archive_and_weak_matches_are_untouched(self):
        raw={**sample(),**self.details}
        result=self.scan([('JSSC',raw)],base=[self.row],entries=[])
        self.assertEqual(result['entries'],[])
        other=dict(raw,DOI='10.1109/example.2027.222222')
        conflict=dict(raw,resource={'primary':{'URL':'https://ieeexplore.ieee.org/document/9876543/'}})
        result=self.scan([('TCAS-I',raw),('JSSC',other),('JSSC',conflict)])
        self.assertEqual(result['entries'],[self.row])

    def test_only_real_same_year_publication_months(self):
        cases=[
            ({'created':stamp(2027,1,3)},'月份待定',''),
            ({'published-online':stamp(2027,2)},'02',''),
            ({'published-online':stamp(2027,2,29)},'月份待定',''),
            ({'published-online':stamp(2026,12,31)},'月份待定','2026-12-31'),
            ({'published-print':stamp(2028,3),'published-online':stamp(2027,12,31)},
             '月份待定','2027-12-31'),
            ({'event':{'start':stamp(2027,2,6)},'published':stamp(2027,4)},'02',''),
            ({'published':stamp(2027),'published-online':stamp(2027,6,23)},'06','2027-06-23')]
        for fields,m,online in cases:
            with self.subTest(fields=fields):
                self.assertEqual(u.refresh_bibliography(self.row,fields),dict(self.row,m=m,online=online))

    def test_mid_scan_failure_discards_partial_refresh(self):
        def interrupted():
            yield 'JSSC',self.details
            raise TimeoutError()
        result=self.scan(interrupted())
        self.assertEqual(result['entries'],[self.row])
        self.assertEqual(result['sources']['JSSC'],{'ok':False,'success':'2027-01-09'})

    def test_publication_safety_check_still_applies(self):
        invalid=dict(self.details,page='javascript:invalid')
        result=self.scan([('JSSC',invalid)])
        self.assertEqual(result['entries'],[self.row])
        self.assertFalse(result['sources']['JSSC']['ok'])
