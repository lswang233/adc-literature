"""Optional CNKI doctoral metadata, first page of four title searches only.

No login, cookies, persistent cache, retries or alternate endpoints. A failed
request aborts the pass. The caller decides whether to defer this source.
"""

import datetime
import html
import json
import re
import time
import unicodedata
from pathlib import Path
from urllib.parse import quote, urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener


_SEARCH = "https://search.cnki.com.cn/api/search/listresult"
_TERMS = ("模数转换器", "模数转换", "ADC", "TIADC")
_BASE = "https://cdmd.cnki.com.cn/Article/CDMD-"
_LIMIT = 512 * 1024


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise RuntimeError("CNKI search redirected")


def _first_page(term):
    # MulityTermsSearch is the spelling used by the public search form.
    form = dict(Title=term, Type=3, Order=2, Page=1, SearchType="MulityTermsSearch",
                ArticleType=3, PageType=0)
    request = Request(_SEARCH, data=urlencode(form).encode("ascii"), headers={
        "User-Agent": "ADC-Literature/1.0 (bibliographic metadata)",
        "Accept": "application/json",
        "Referer": "https://search.cnki.com.cn/Search/Result?theme=" + quote(term),
    })
    with build_opener(_NoRedirect()).open(request, timeout=8) as res:
        if res.status != 200 or res.headers.get_content_type() != "application/json":
            raise RuntimeError("CNKI search unavailable")
        raw = res.read(_LIMIT + 1)
    if len(raw) > _LIMIT:
        raise RuntimeError("CNKI response too large")
    data = json.loads(raw)
    if not isinstance(data, dict) or data.get("tag") != "Title" or data.get("pageIndex") != 1:
        raise RuntimeError("Unexpected CNKI search response")
    rows = data.get("articleList")
    if (not isinstance(rows, list) or not all(isinstance(r, dict) for r in rows)
            or not isinstance(data.get("totalCount"), int)
            or data["totalCount"] < len(rows) or (not rows and data["totalCount"])):
        raise RuntimeError("CNKI search returned incomplete metadata")
    return rows


def _schools(records):
    """Reuse only unambiguous institution labels from verified CDMD links."""
    codes = {}
    for row in records:
        if row.get("v") != "博士论文":
            continue
        link = re.fullmatch(re.escape(_BASE) + r"([0-9]{5})-([0-9]+)\.htm", row.get("url", ""))
        if not link or row.get("art") != "P" + link[2]:
            continue
        codes.setdefault(link[1], set()).update(row.get("org") or [])
    return {code: next(iter(labels)) for code, labels in codes.items() if len(labels) == 1}


def _institution_map():
    # Read the public JSON value as data. Never load JS or a private local index.
    text = (Path(__file__).resolve().parents[1] / "records.js").read_text(encoding="utf-8-sig")
    prefix = re.match(r"\s*window\.ADC_DATA\s*=\s*", text)
    if not prefix:
        raise ValueError("Missing public records")
    return _schools(json.JSONDecoder().raw_decode(text, prefix.end())[0])


def _text(value):
    if not isinstance(value, str):
        return ""
    field = html.unescape(value).replace("~#@", "").replace("@#~", "")
    field = " ".join(field.split()).strip(";； ")
    if re.search(r"[<>\x00-\x1f]|^[=+@-]", field) or field in {"未知", "不详", "暂无", "无"}:
        return ""
    return field


def _topic(title, keywords):
    text = unicodedata.normalize("NFKC", title + " " + keywords).lower()
    if re.search(r"肿瘤|癌|抗体|偶联药物|药物偶联|靶向治疗|化疗|乳腺|表观[扩弥]散|"
                 r"弥散系数|磁共振|临床|预后|病灶|adc值|\b(?:her2|mri|dwi|tdm1)\b|"
                 r"antibody|apparent diffusion|carcinoma", text):
        return False
    if re.search(r"模\s*[/\-]?\s*数(?:转换|变换)|a/d转换", text):
        return True
    # ADC also abbreviates several medical terms. Require a converter context.
    return bool(re.search(r"(?<![a-z])(?:ti|sar|ns|flash|pipeline)?adc(?![a-z])", text)
                and re.search(r"tiadc|sar|流水线|逐次逼近|量化|分辨率|时[序间]偏|交织|"
                              r"交替采样|失配|采样率|噪声整形|数字校准|误差校准|"
                              r"高速|低功耗|射频采样|ΔΣ|ΣΔ|电路|芯片", text, re.I))


def _record(row, year, schools):
    # The database category, degree and database identifiers must agree.
    if (row.get("dbType") != "CDFD" or row.get("dbSource") != "博士"
            or not _text(row.get("dbName")).startswith("CDFD")
            or "博士学位论文" not in _text(row.get("originate"))):
        return None
    y = str(row.get("year"))
    if y not in {str(year), str(year - 1)}:
        return None
    code = str(row.get("publishCode"))
    file = re.fullmatch(r"([0-9]{10})\.nh", _text(row.get("fileName")), re.I)
    if not file or not schools.get(code):
        return None
    title, kw, author, tutor = (_text(row.get(k)) for k in ("title", "keyWord", "author", "tutor"))
    if not (title and author and tutor and _topic(title, kw)):
        return None
    month = "月份待定"
    try:
        stamp = datetime.date.fromisoformat(str(row.get("publishTime")))
        if stamp.year == int(y):
            month = f"{stamp.month:02d}"
    except ValueError:
        pass
    return dict(art="P" + file[1], t=title, v="博士论文", y=int(y), m=month,
                authors=author, org=[schools[code]], who=[author], kw=kw,
                tutor=tutor.replace("；", ";"), url=f"{_BASE}{code}-{file[1]}.htm")


def discover(year, known_ids):
    """Return new, verified current/prior year records. Pass the Beijing year."""
    schools = _institution_map()
    if not schools:
        raise ValueError("No verified CNKI institution codes")
    seen = set(known_ids)
    found = []
    for i, term in enumerate(_TERMS):
        if i:
            time.sleep(1)
        for row in _first_page(term):
            item = _record(row, year, schools)
            if item and item["art"] not in seen:
                found.append(item)
                seen.add(item["art"])
    return found
