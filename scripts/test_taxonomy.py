"""Regression checks for the public ADC taxonomy. No external inputs required."""

import json
import unittest

if __package__:
    from .taxonomy import classify
else:
    from taxonomy import classify


class TaxonomyTests(unittest.TestCase):
    def hit(self, title, *args, **kwargs):
        r = classify(title, *args, **kwargs)
        self.assertIsNotNone(r, title)
        self.assertFalse(r['focus'])  # reserved for human curation
        self.assertIsInstance(r['autoFocus'], bool)
        for key in ('kind', 'arch', 'h', 'c', 'topics'):
            self.assertIsInstance(r[key], str)
        for key in ('am', 'cm'):
            self.assertIsInstance(r[key], dict)
            for field, tags in r[key].items():
                self.assertIsInstance(field, str)
                self.assertIsInstance(tags, list)
                self.assertTrue(tags and all(isinstance(x, str) for x in tags))
                self.assertEqual(len(tags), len(set(tags)))
        return r

    def test_ti_sar_background(self):
        r = self.hit('A 4‑channel 12-bit time-interleaved SAR ADC with '
                     'LMS-based background timing-skew calibration')
        self.assertEqual(r['arch'], '时间交织 / SAR')
        self.assertEqual(r['kind'], '题名命中')
        self.assertIn('4 路交织', r['am']['时间交织'])
        self.assertIn('后台校准', r['cm']['校准方式'])
        self.assertIn('最小均方（LMS）', r['cm']['时序偏斜'])
        self.assertEqual(r['h'], '题名')
        self.assertEqual(r['c'], '题名')
        self.assertTrue(r['autoFocus'])

    def test_joint_calibration(self):
        r = self.hit('Blind joint offset, gain and timing mismatch correction in TIADCs')
        for key in ('时序偏斜', '增益误差', '失调误差', '多误差联合校准'):
            self.assertIn('盲校准', r['cm'][key])

    def test_frequency_response(self):
        r = self.hit('Digital estimation of bandwidth mismatch in a four-way '
                     'time-interleaved ADC using least squares')
        self.assertIn('最小二乘（LS）', r['cm']['带宽与频响失配'])
        self.assertIn('数字校准', r['cm']['校准方式'])

    def test_pipelined_sar(self):
        r = self.hit('A 1-GS/s pipelined-SAR ADC with dither-based calibration '
                     'of interstage gain and comparator offset')
        self.assertIn('流水线 SAR', r['am']['混合架构'])
        self.assertIn('扰动注入（Dither）', r['cm']['校准算法'])
        self.assertIn('增益误差', r['cm'])
        self.assertIn('失调误差', r['cm'])

    def test_incremental_and_ct_delta_sigma(self):
        for term in ('ΔΣ', 'Δ-Σ', '∆∑', 'ΣΔ', 'Sigma–Delta', 'DSM'):
            with self.subTest(term=term):
                r = self.hit('A continuous-time '+term+' modulator with '
                             'dynamic element matching and a feedback DAC')
                self.assertEqual(r['kind'], '架构相关')
                self.assertIn('连续时间环路', r['am']['ΔΣ'])
                self.assertIn('动态元件匹配（DEM）', r['cm']['失配整形与抑制'])
        self.assertIn('增量式转换', self.hit('An incremental ΣΔ ADC')['am']['ΔΣ'])

    def test_conversion_spellings(self):
        for term in ('Analogue-to-Digital Converter', 'A / D converter', 'ADC',
                     'A-to-D conversion', 'AD Converter', 'Saradcs', 'A2D'):
            with self.subTest(term=term):
                self.assertEqual(self.hit('A low-power '+term)['kind'], '题名命中')

    def test_sar_and_sampling_front_end(self):
        r = self.hit('An asynchronous noise-shaping SAR ADC with a bootstrapped '
                     'sampling switch and non-binary CDAC')
        self.assertIn('噪声整形 SAR', r['am']['噪声整形'])
        self.assertIn('异步时序', r['am']['SAR'])
        self.assertIn('非二进制与冗余搜索', r['am']['SAR'])
        self.assertIn('自举采样开关', r['am']['模拟前端'])
        self.assertEqual(self.hit('A 5-GS/s track-and-hold amplifier')['kind'], '延伸参考')

    def test_only_abstract_is_relevant(self):
        abstract = ('The prototype includes a 12-bit, 240 MS/s SAR ADC '
                    'using foreground capacitor mismatch calibration. sentinel58370')
        r = self.hit('A wearable mixed-signal system', abstract)
        self.assertEqual((r['kind'], r['h'], r['c']), ('摘要命中', '摘要', '摘要'))
        self.assertIn('前台校准', r['cm']['电容与 DAC 失配'])
        self.assertFalse(r['autoFocus'])
        self.assertNotIn('sentinel58370', json.dumps(r))

    def test_calibration_free(self):
        r = self.hit('A 250 MS/s SAR ADC without digital calibration')
        self.assertIn('免校准', r['topics'])
        self.assertNotIn('校准方式', r['cm'])

    def test_rate_units_and_threshold(self):
        for term in ('0.1 GS/s', '100 MSa/s', '100 MSPS', '1 GSample/s',
                     '120 MSamples/s', '100000 kS/s', '0.001 TS/s'):
            self.assertEqual(self.hit(term+' ADC')['h'], '题名', term)
        for term in ('99.9 MS/s', '100 kS/s', '1 GHz input bandwidth',
                     '200 MHz clock', '1 Gb/s', '100 dB SFDR'):
            self.assertFalse(self.hit(term+' ADC')['h'], term)
        self.assertEqual(self.hit('An ADC', fs_msps=100)['h'], '采样率')
        self.assertFalse(self.hit('An ADC', fs_msps=99.99)['h'])
        self.assertFalse(self.hit('An ADC', fs_msps=float('inf'))['h'])

    def test_chinese(self):
        r = self.hit('四通道高速时间交织模数转换器时序偏斜自相关后台校准', venue='博士论文')
        self.assertEqual(r['kind'], '博士学位论文')
        self.assertIn('自相关法', r['cm']['时序偏斜'])
        self.assertTrue(r['autoFocus'])
        self.assertIn('SAR', self.hit('低功耗逐次逼近型模数转换器')['am'])

    def test_title_precedence(self):
        r = self.hit('A high-speed ADC with offset calibration',
                     'The 1 GS/s prototype uses background calibration.')
        self.assertEqual((r['h'],r['c']), ('题名','题名'))
        self.assertIn('后台', r['topics'])

    def test_application_and_related_work(self):
        self.assertEqual(self.hit('A readout ASIC with an ADC for an image sensor')['kind'], '系统应用')
        self.assertEqual(self.hit('An ADC-free computing-in-memory macro')['kind'], '延伸参考')
        self.assertEqual(self.hit('Correction to a 12-bit ADC')['kind'], '延伸参考')
        self.assertFalse(self.hit('A receiver with a high-speed calibrated ADC')['autoFocus'])

    def test_unrelated(self):
        for title in ('', 'Signal conditioning in image sensors',
                      'An ultra-low-jitter fractional-N PLL with a ΣΔ modulator',
                      'Noise-shaping digital-to-analog converter',
                      'A 4 GS/s current-steering DAC with calibration',
                      'A high-speed SAR time-to-digital converter',
                      'A 1-GS/s time-interleaved DAC',
                      'Pilot-based gain mismatch correction in RF MIMO receivers',
                      'Successive approximation register for an LDO',
                      'A two-stage pipelined MAC data processor',
                      'A fast ADC map for apparent diffusion coefficient imaging',
                      'Antibody-drug conjugates (ADCs) in cancer treatment',
                      'Synthesis of SAR images for synthetic aperture radar',
                      'ADCS controller for satellites with reaction wheels',
                      'A novel DWA DAC for digital audio',
                      'A self-calibrating time-domain neural processor',
                      '自适应锁相环设计', '高速数模转换器误差校准'):
            with self.subTest(title=title):
                self.assertIsNone(classify(title, fs_msps=1000))


if __name__ == '__main__':
    unittest.main()
