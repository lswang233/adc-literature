"""Offline regression tests for public metadata extraction."""
import json
import unittest

if __package__:
    from .metrics import extract_metrics
else:
    from metrics import extract_metrics


class MetricsTests(unittest.TestCase):
    def point(self, title, abstract=""):
        points = extract_metrics(title, abstract)
        self.assertEqual(len(points), 1, points)
        return points[0]

    def test_single_point(self):
        p = self.point("A 12-bit 1.25-GS/s pipelined-SAR ADC in 28-nm CMOS",
                       "The ADC consumes 750 µW and achieves 61.96-dB SNDR and 76 dBc SFDR. "
                       "The Walden FoM is 0.016 pJ/conv.-step. The Schreier FoM is 164.3 dB.")
        self.assertEqual(p, dict(fs=1250, bits=12, node=28, power=.75,
                         sndr=61.96, sfdr=76, enob=10., calc=True, walden=16,
                         schreier=164.3, group="abs", source="题名与公开摘要", condition=""))

    def test_title_only(self):
        p = self.point("A 72.6 dB SNDR 14b 100 MSPS SAR ADC in 16 nm CMOS")
        self.assertEqual(p, dict(fs=100, bits=14, node=16, sndr=72.6, enob=11.77,
                         calc=True, group="title", source="论文题名", condition=""))

    def test_reported_enob(self):
        p = self.point("A 9.9-bit ENOB SAR ADC with a 5-bit CDAC",
                       "The measured SINAD is 61.5 dB.")
        self.assertEqual(p["enob"], 9.9)
        self.assertNotIn("calc", p)
        self.assertNotIn("bits", p)

    def test_nominal_distinct_from_effective(self):
        p = self.point("A 12-bit ADC", "ENOB is 10 bits. Measured SNR is 63 dB.")
        self.assertEqual((p["bits"], p["enob"]), (12, 10))
        self.assertNotIn("sndr", p)

    def test_units(self):
        for rate, value in [("20 kS/s", .02), ("10 MSPS", 10), ("2.5 GS/s", 2500),
                            ("4GSa/s", 4000), ("1. 5 GS/s", 1500), ("2 MSamples/s", 2)]:
            with self.subTest(rate=rate):
                self.assertEqual(self.point("A "+rate+" SAR ADC")["fs"], value)
        p = self.point("A 13-bit 120-nW SAR ADC in 0.18-μm CMOS")
        self.assertEqual((p["power"], p["node"]), (.00012, 180))

    def test_explicit_sampling_clock(self):
        p = self.point("A pipelined ADC", "The sampling frequency is 1.2 GHz "
                       "and the bandwidth is 700 MHz. At Nyquist the SFDR is 73 dBc.")
        self.assertEqual((p["source"], p["fs"], p["sfdr"]), ("公开摘要", 1200, 73))
        self.assertIn("奈奎斯特附近", p["condition"])

    def test_different_rates(self):
        rows = extract_metrics("A 12-bit ADC in 40 nm CMOS",
            "At 100 MS/s, the SNDR is 65 dB. At 200 MS/s, the ADC consumes 5 mW "
            "and achieves 61 dB SNDR. The SFDR is 74 dB.")
        self.assertEqual([(p["fs"],p["sndr"]) for p in rows], [(100,65), (200,61)])
        self.assertNotIn("power", rows[0])
        self.assertEqual(rows[1]["power"], 5)
        self.assertTrue(all(p["bits"]==12 and "sfdr" not in p for p in rows))

    def test_ambiguous_modes(self):
        for text in ("At 100 and 200 MS/s the SNDR is 60 and 52 dB, respectively.",
                     "The ADC runs from 50 to 250 MS/s and consumes 4 mW.",
                     "At 1 GS/s it consumes 2 mW and at 2 GS/s SNDR is 58 dB.",
                     "Before calibration SNDR is 54 dB. After calibration SFDR is 73 dB."):
            with self.subTest(text=text):
                p = self.point("A 12-bit ADC", text)
                self.assertEqual(p["bits"], 12)
                self.assertFalse(set(p) & {"fs", "power", "sndr", "sfdr"})

    def test_not_sample_rate(self):
        for text in ("2 GHz bandwidth", "a 24 Gbps lane", "5 GHz clock", "up to 10 GS/s",
                     "fs/2 = 3 GHz", "12 Gb/s output", "a 1 GHz input",
                     "Each sub-ADC samples at 2 GS/s", "1 GS/s per channel",
                     "1 GS/s/ch", "a data rate of 5 MS/s", "a 4 GS/s output rate"):
            with self.subTest(text=text):
                self.assertNotIn("fs", self.point("A 10-bit ADC", text))

    def test_component_or_delta(self):
        for text in ("A comparator consumes 2 mW.", "This saves 0.5 mW.",
                     "SNDR improved by 24 dB.", "A 32 dB SFDR improvement is measured.",
                     "The ADC consumes less than 5 mW.", "SFDR exceeds 70 dB.",
                     "64 dB SNR and 90 dB DR.", "The DAC has a resolution of 8 bits."):
            with self.subTest(text=text):
                self.assertEqual(extract_metrics("A SAR ADC", text), [])

    def test_pair_and_simulated(self):
        p = self.point("A SAR ADC", "Simulations show SNDR and SFDR of 61 and 75 dB, respectively.")
        self.assertEqual((p["sndr"],p["sfdr"]), (61,75))
        self.assertIn("仿真", p["condition"])

    def test_explicit_separate_labels(self):
        p = self.point("A 12-bit and 1 GS/s SAR ADC",
                       "The SNDR is 65 dB and SFDR is 84 dB with 500 MHz input bandwidth.")
        self.assertEqual((p["fs"], p["bits"], p["sndr"], p["sfdr"]), (1000, 12, 65, 84))
        self.assertEqual(p["condition"], "")

    def test_simulation_and_measurement(self):
        p = self.point("A 10-bit SAR ADC", "Simulations show 58 dB SNDR. Measured SFDR is 71 dB.")
        self.assertFalse(set(p) & {"sndr", "sfdr"})

    def test_not_a_fom(self):
        self.assertEqual(extract_metrics("An ADC", "It consumes 4 fJ per conversion."), [])
        self.assertEqual(extract_metrics("An ADC with 160 dB DR and a FoM of 5 pJ"), [])

    def test_out_of_scope(self):
        for t in ("A 15 GHz 100 Gbps transceiver with an ADC", "A 10-bit 1 GS/s DAC",
                  "A 14-bit 500 MS/s DAC with ADC-based monitoring", "A 10-bit ADC driver",
                  "An amplifier for 12-bit 400 MS/s ADCs", "A survey of 8-bit ADCs", "", None):
            with self.subTest(title=t):
                self.assertEqual(extract_metrics(t), [])

    def test_no_text_published(self):
        rows = extract_metrics("A SAR ADC", "<jats:p>UNIQUE_TEXT achieves 65-dB "
                               "signal-to-noise-and-distortion ratio (SNDR).</jats:p>")
        self.assertEqual(rows[0]["sndr"], 65)
        self.assertNotIn("UNIQUE_TEXT", json.dumps(rows).upper())


if __name__ == "__main__":
    unittest.main()
