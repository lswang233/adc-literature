"""Offline tests. All records and institution identifiers below are fictitious."""

import json
import unittest
from unittest.mock import MagicMock, patch
from urllib.parse import parse_qs

if __package__:
    from . import theses
else:
    import theses


SCHOOLS = {"99999": "示例大学"}
ROW = dict(dbType="CDFD", dbSource="博士", dbName="CDFDTEMP", year="2026",
           originate="中国博士学位论文全文数据库", publishTime="2026-06-07",
           publishCode="99999", fileName="0000000001.nh", tutor="示例导师；第二导师",
           title="高速~#@模数转换器@#~研究", author="示例作者", keyWord="流水线;高速")


class ThesesTest(unittest.TestCase):
    def test_metadata_only(self):
        r = theses._record(dict(ROW, summary="discard", content="discard"), 2026, SCHOOLS)
        self.assertEqual(r, dict(
            art="P0000000001", t="高速模数转换器研究", v="博士论文", y=2026, m="06",
            authors="示例作者", org=["示例大学"], who=["示例作者"], kw="流水线;高速",
            tutor="示例导师;第二导师",
            url="https://cdmd.cnki.com.cn/Article/CDMD-99999-0000000001.htm"))
        for stamp in ("2025-02-01", "2026-02-30", None):
            r = theses._record(dict(ROW, publishTime=stamp), 2027, SCHOOLS)
            self.assertEqual(r["m"], "月份待定")

    def test_require_degree_year_institution_and_tutor(self):
        for change in (dict(dbType="CMFD"), dict(dbSource="硕士"), dict(dbName="CMFD"),
                       dict(originate="期刊"), dict(year=2024), dict(year=2027),
                       dict(tutor=""), dict(author=None), dict(publishCode="00000"),
                       dict(fileName="../1.nh"), dict(title="<b>模数转换</b>")):
            with self.subTest(change=change):
                self.assertIsNone(theses._record(dict(ROW, **change), 2026, SCHOOLS))

    def test_reject_medical_or_ambiguous_acronyms(self):
        for title in ["乳腺癌患者ADC治疗研究", "ADC值与磁共振弥散系数", "ADC研究",
                      "基于ADC的抗体药物偶联物", "其他领域的技术"]:
            self.assertFalse(theses._topic(title, ""))
        for title in ["TIADC失配误差修正", "低分辨率ADC量化通信系统研究", "流水线ADC误差捕获",
                      "低功耗高精度噪声整形ADC", "射频采样模数转换芯片", "模/数转换器设计"]:
            self.assertTrue(theses._topic(title, ""))

    def test_school_conflict(self):
        r = theses._record(ROW, 2026, SCHOOLS)
        self.assertEqual(theses._schools([r]), SCHOOLS)
        self.assertEqual(theses._schools([r, dict(r, org=["另一大学"])]), {})
        self.assertEqual(theses._schools([dict(r, art="P0000000002")]), {})

    @patch.object(theses.time, "sleep")
    @patch.object(theses, "_institution_map", return_value=SCHOOLS)
    def test_de_duplicate_and_fail_fast(self, schools, sleep):
        known = {"P0000000001"}
        with patch.object(theses, "_first_page", return_value=[
                ROW, dict(ROW, fileName="0000000002.nh")]) as query:
            self.assertEqual([r["art"] for r in theses.discover(2026, known)], ["P0000000002"])
            self.assertEqual(known, {"P0000000001"})
            self.assertEqual(query.call_count, 4)
        with patch.object(theses, "_first_page", side_effect=TimeoutError) as query:
            with self.assertRaises(TimeoutError):
                theses.discover(2026, set())
            query.assert_called_once()

    @patch.object(theses, "build_opener")
    def test_request_and_challenge(self, opener):
        response = MagicMock(status=200)
        opener.return_value.open.return_value.__enter__.return_value = response
        response.headers.get_content_type.return_value = "application/json"
        body = dict(tag="Title", pageIndex=1, totalCount=1, articleList=[ROW])
        response.read.return_value = json.dumps(body).encode()
        self.assertEqual(theses._first_page("ADC"), [ROW])
        request = opener.return_value.open.call_args.args[0]
        fields = parse_qs(request.data.decode())
        self.assertEqual((fields["Page"], fields["Order"], fields["ArticleType"]),
                         (["1"], ["2"], ["3"]))
        response.read.return_value = b"{}"
        with self.assertRaises(RuntimeError):
            theses._first_page("ADC")
        response.headers.get_content_type.return_value = "text/html"
        with self.assertRaises(RuntimeError):
            theses._first_page("ADC")


if __name__ == "__main__":
    unittest.main()
