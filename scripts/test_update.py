"""Offline fixtures exercise the first run, retries, and failed feeds."""
import unittest
from datetime import date,datetime
from unittest.mock import patch
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
import update as u
import sources as s

def sample():
    return {'title':['A 12-bit 2-GS/s SAR ADC With Timing Skew Calibration'],
            'DOI':'10.1109/EXAMPLE.2027.1234567',
            'resource':{'primary':{'URL':'https://ieeexplore.ieee.org/document/7654321/'}},
            'created':{'date-time':'2027-01-01T18:20:01Z'},
            'published':{'date-parts':[[2027]]},'container-title':['Example'],
            'abstract':'A synthetic public test abstract. DO_NOT_PERSIST_THIS_STRING.'}

@patch('builtins.print', new=lambda *args, **kwargs: None)
class Incremental(unittest.TestCase):
    def test_labels(self):
        raw=sample()
        row=u.paper(u.basic('JSSC',raw),raw,{},date(2027,1,3))
        self.assertEqual(row['online'],'')
        self.assertEqual(row['registered'],'2027-01-02 02:20')
        self.assertEqual(row['added'],'2027-01-03')
        self.assertEqual(row['art'],'7654321')
        self.assertIn('SAR',row['am'])
        self.assertFalse(row['focus'])
        self.assertEqual(row['perf'][0]['bits'],12)
        self.assertNotIn('DO_NOT_PERSIST',u.serialize(row))
        u.validate(row)
        with self.assertRaises(ValueError):
            u.validate(dict(row,summary='should not persist'))
    def test_distinct_doi_and_article(self):
        raw=sample()
        raw.pop('resource')
        row=u.paper(u.basic('JSSC',raw),raw,{},date(2027,1,3))
        self.assertFalse(row['pdf'])
        self.assertTrue(row['url'].startswith('https://doi.org/'))
        u.validate(row)
    def test_auxiliary_adc(self):
        row=u.classify('A 64-Gb/s PAM-4 Wireline Transmitter With RLM Calibration',
                       'An on-chip receiver ADC enables level detection.')
        self.assertEqual(row['kind'],'系统应用')
        self.assertFalse(row['h'] or row['c'] or row['cm'])
    def test_dates_and_duplicates(self):
        now=datetime(2027,1,3,7,30,tzinfo=u.CST)
        before={'entries':[],'sources':{}}
        with patch.object(s,'journal',return_value=[('JSSC',sample())]*2), \
             patch.object(s,'proceedings',return_value=[]), \
             patch.object(s,'oadata',return_value={}), \
             patch.object(u.theses,'discover',side_effect=TimeoutError):
            state,rows=u.run(now,[],before)
            self.assertEqual(len(rows),1)
            state2,rows2=u.run(now,[],state)
            self.assertFalse(rows2)
            self.assertEqual(state['entries'],state2['entries'])
            self.assertFalse(state2['sources']['知网博士']['ok'])
            for alias in ({'alias':'7654321'},{'aliasdoi':sample()['DOI']},{'doi':sample()['DOI'].lower()}):
                self.assertFalse(u.run(now,[dict(art='654322',**alias)],before)[1])
    def test_window_and_recovery(self):
        now=datetime(2027,1,21,tzinfo=u.CST)
        prev={'entries':[],'sources':{'JSSC':{'success':'2027-01-02'}}}
        with patch.object(s,'journal',side_effect=TimeoutError) as j, \
             patch.object(s,'proceedings',return_value=[]),patch.object(u.theses,'discover',return_value=[]):
            state,_=u.run(now,[],prev)
            self.assertEqual(j.call_args_list[0].args[1],date(2026,12,26))
            self.assertEqual(state['sources']['JSSC']['success'],'2027-01-02')
            with patch.object(s,'proceedings',side_effect=OSError):
                with self.assertRaises(RuntimeError):
                    u.run(now,[],prev)
    def test_matching(self):
        for key,label in [('ESSERC','2026 IEEE ESSERC'),('A-SSCC','IEEE Asian Solid-State Circuits Conference'),
                          ('ICTA','2026 IEEE International Conference on Integrated Circuits, Technologies and Applications (ICTA)'),
                          ('VLSI','IEEE Symposium on VLSI Technology and Circuits'),('CICC','IEEE CICC'),
                          ('ISSCC','IEEE International Solid-State Circuits Conference'),('ISCAS','IEEE ISCAS')]:
            self.assertEqual(s.conference(label),key)
        self.assertIsNone(s.conference('International Conference on Traffic Applications (ICTA)'))
        self.assertIsNone(s.conference('IEEE Asia Pacific Conference on Circuits and Systems (APCCAS)'))
    def test_safe_js(self):
        self.assertNotIn('<',u.serialize({'x':'</script><img>'}))
    def test_immutable_preferences(self):
        row=u.basic('TVLSI',sample())
        self.assertTrue(u.signatures(row) & u.signatures({**row,'art':'98765','doi':'10/something.else'}))
