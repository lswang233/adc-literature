"""Conservative extraction for the static ADC index, using only public metadata.

extract_metrics(title, abstract='') returns plain perf rows. Text is transient.
Quantities use MS/s, bit, nm, mW, dB and fJ/conversion-step. No estimated FoM.
Ambiguous operating points may yield just nominal resolution / process or [].
"""
import html
import re
import unicodedata
from collections import defaultdict

_ADC = re.compile(
    r"adcs?\b|analogu?e[ -]*(?:to|2|/)[ -]*digital|\ba/d\b|\ba2d\b|"
    r"\b(?:sar|pipelined?|nyquist)[ -]converter|模数转换|模/数转换")
_DS = re.compile(r"(?:delta[- ]?sigma|sigma[- ]?delta|[δσ][- /]?[σδ]|[sd][ds]m\b)")
_REJECT = re.compile(
    r"\b(?:editorial|review|errata|erratum|tutorial|survey|overview|correction to|"
    r"receiver|transceiver|serdes|transmitter|image sensors?|imager|sram|"
    r"equalizer|pam[- ]?[48]|cim|in[- ]memory|pll|digital[- ]to[- ]analog)\b|"
    r"adc[- ]?(?:less|free)\b|without (?:an )?adc\b|"
    r"\b(?:amplifier|comparator|buffer|clock generator|driver|reference|"
    r"sample[- ]and[- ]hold|switch|dac|front[- ]end)\b.{0,55}\bfor\b.{0,75}adc|"
    r"\b(?:class[- ]d|pixel|mac|reram|processor|beamformer|readout ic|sensor interface|"
    r"stimulus generator|serial link|signal processor|a/d and d/a|time[- ]to[- ]digital converter|"
    r"adc[- ](?:driver|front[- ]end|test system)|dac (?:for|with|and)|adc and dac)\b")
_LIMITS = {
    "fs": (1e-5, 5e5), "bits": (2, 32), "node": (1, 2500), "power": (1e-7, 2e4),
    "sndr": (18, 143), "sfdr": (25, 163), "enob": (2, 26),
    "walden": (.01, 1e6), "schreier": (115, 215),
}
_NUM = r"(?<![a-z0-9.])(\d{1,6}(?:\.\d{1,8})?|\.\d{1,8})"
_SEP = r"[ -]*"
_RATE = r"([kmgt]) *s(?:a(?:mp(?:les?)?s?)?)?\.? *(?:/|p|per) *s(?:ec(?:ond)?)?\b"
_CLOCK = r"(?:\bsampl(?:e|ing)[ -](?:rate|frequency)|\bf_?s\b|采样(?:频率|率))"
_LINK = r" *(?:(?:of|is|are|at|equals|reaches|为|[=:]) *)?"
_BIT = r"(?:bits?\b|b\b|位(?!于|置|移))"
_DB = r"d *bc?\b"
_DELTA = (r"(?:improv\w*|boost\w*|increas\w*|reduc\w*|degrad\w*|decreas\w*|"
          r"enhanc\w*|sav\w*|drop\w*|penalty|loss|gain|difference|variation|overhead)")
_UNCERTAIN = re.compile(
    r"(?:[<>≈≤≥~±]|(?:less|greater|lower|higher|more|better) than|at (?:least|most)|"
    r"up to|from|between|under|over|above|below|approximately|about|exceeds?|"
    r"[-/~]\d*|"+_DELTA+r"(?: (?:the|by|of|to|in|an?)){0,3}) *$")
_RANGE = r"\d(?:\.\d+)? *(?:[-~\/]|-?to-?|and|or) *\d+(?:\.\d+)?[- ]*"
_BIT_RANGE = re.compile(_RANGE+_BIT)
_RATE_RANGE = re.compile(_RANGE+_RATE)
_PART = r"(?:sub[- ]?(?:sar[- ]?)?adcs?|(?:per|each)[- ](?:channel|lane|slice|core|unit))"
_STATIC = {"bits", "node"}


def _normalize(text):
    text = html.unescape(text or "")
    text = re.sub(r"</?[a-zA-Z][^<>]{0,160}>", " ", text)
    text = unicodedata.normalize("NFKC", text).lower().replace("μ", "u")
    text = re.sub(r"[‐‑‒–—−﹣]", "-", text).replace("∆", "δ").replace("∑", "σ")
    text = re.sub(r"\\(?:mathrm|text|mathit|mathbf|rm)\b|[{}$]", "", text)
    text = text.replace(r"\mu", "u").replace(r"\,", " ").replace("⁄", "/")
    text = re.sub(r"\s+", " ", text).strip()
    text = re.sub(r"(\d)\. +(\d+)(?= *[kmgt]s(?:/|p)s\b)", r"\1.\2", text)
    text = re.sub(r"(?<=\d),(?=\d{3}\s*[- ]?[kmgt]s(?:/|p)s\b)", "", text)
    # A few spelling variants in Xplore and Crossref abstracts.
    for pattern, key in [
        (r"signal[- ]to[- ]noise[- ]*(?:plus|and|&|\+)[- ]*distortion(?:[- ]ratio)?", "sndr"),
        (r"\b(?:sinad|sindr|sn\+dr)\b", "sndr"),
        (r"spurious[- ]free[- ]dynamic[- ]range", "sfdr"),
        (r"effective[- ]number[- ]of[- ]bits?", "enob"),
        (r"figure[- ]of[- ]merit", "fom"),
    ]:
        text = re.sub(pattern, key, text)
        text = re.sub(key + r" *\(" + key + r"\)", key, text)
    return text


def _unsafe(text, match):
    left, right = text[max(0, match.start()-50):match.start()], text[match.end():][:48]
    return (_UNCERTAIN.search(left)
            or re.search(r"^[ -]*(?:"+_DELTA+r"|better|higher|lower|less|more|to \d)", right)
            or re.search(r"^ *(?:[-~/]|(?:or|and) +)(?:\d+\.)?\d+ *d[b]c?\b(?![ -]*(?:sfdr|sndr))", right))


def _numbers(text, title, ds):
    values = defaultdict(set)

    def add(k, value, match):
        low, high = _LIMITS[k]
        if low <= value <= high and not _unsafe(text, match):
            v = float(f"{value:.10g}")
            values[k].add(int(v) if v.is_integer() else v)

    for pattern in (_NUM+_SEP+_RATE, _CLOCK+_LINK+_NUM+_SEP+r"([kmgt]) *hz\b"):
        for match in re.finditer(pattern, text):
            left, right = text[:match.start()][-60:], text[match.end():][:40]
            if (re.search(_PART+r".{0,30}$|(?:output|decimated|data)[- ]rate.{0,12}$", left)
                    or re.search(r"^[ /-]*(?:"+_PART+r"|ch\b|lane\b|channel\b|per\b|(?:digital )?output|data rate)", right)):
                continue
            add("fs", float(match[1])*{"k": .001, "m": 1, "g": 1000, "t": 1e6}[match[2]], match)

    for match in re.finditer(_NUM+_SEP+_BIT, text):
        left, right = text[:match.start()][-45:], text[match.end():][:90]
        bits = float(match[1])
        if not bits.is_integer() or (ds and bits <= 8):
            continue
        if re.search(r"(?:enob|effective|coarse|fine|stage|each|per|sub|quantizer|first|second|by)[ -]*(?:of |is |: |[=] *)?$", left):
            continue
        if re.search(r"^[- ]*(?:eff|enob|/|per|linearity|accuracy|redundan|quantiz|[cm]?dac|tdc|"
                     r"error|weight|digital|capacitor|input|output|sub|flash[- ]sub|stage|"
                     r"coarse|fine|comparator|internal|cycle|sar[- ]stage|noise|gain)", right):
            continue
        adc = _ADC.search(right)
        nominal = re.search(r"(?:nominal |adc )?resolution (?:of |is )$", left)
        if nominal and re.search(r"\b(?:[cm]?dac|quantizer|stage|effective|comparator|tdc|enob)\b", left):
            continue
        if not (adc or nominal or (title and re.match(r"^[ -]*resolution\b", right))):
            continue
        if adc and re.search(r"\b(?:[cm]?dac|cycle|stage|comparator|quantizer|sub|flash sub|residue|"
                            r"coarse|fine|per|each|enob)\b|[.;](?!\d)|\d+[- ]?bits?\b", right[:adc.start()]):
            continue
        add("bits", bits, match)

    for match in re.finditer(_NUM+_SEP+r"([nu]) *m\b", text):
        left, right = text[:match.start()][-34:], text[match.end():][:35]
        if not re.search(r"cmos|finfet|soi|sige|bipolar|process|technology|工艺|node\b", left+" "+right):
            if not (title and match[2] == "n" and re.search(r"(?:\bin |\ba |\ban |^)$", left)):
                continue
        if match[2] == "u" and float(match[1]) > 2.5:
            continue
        if re.search(r"(?:area|pitch|length|width|size|×| x) *$", left) or re.search(
                r"^[ -]*(?:[x×²2^]|pitch|area|wavelength|diameter|wide|width|pixel)", right):
            continue
        add("node", float(match[1])*(1000 if match[2] == "u" else 1), match)

    for match in re.finditer(_NUM+_SEP+r"([pnum]?) *w(?:atts?)?\b", text):
        left, right = text[:match.start()][-58:], text[match.end():][:45]
        if not title and not re.search(r"power|consum|dissipat|draw|drain|功耗", left+" "+right[:14]):
            continue
        if re.search(_PART+r"|buffer|calibration|logic|amplifier|comparator|digital |clock|"
                     r"stage|reference |overhead|driver|additional|[cm]?dac\b|quantizer|extra", left):
            if not re.search(r"\b(?:total|whole adc|entire adc)\b.{0,25}$", left):
                continue
        if re.search(r"^[ -]*(?:/|per |each|extra|excluding|for |buffer|clock|digital|comparator|calibration)", right):
            continue
        add("power", float(match[1])*{"p": 1e-9, "n": 1e-6, "u": .001, "m": 1, "": 1000}[match[2]], match)


    # Parse paired labels first. An ambiguous "SNDR of 60 and 70 dB"
    # cannot be converted to an unambiguous two-column measurement.
    pair = r"\b(sndr|sfdr) *(?:and|[/&,]) *(sndr|sfdr)\b"
    pair_values = _NUM+r"(?:[- ]*d *bc?)? *(?:and|[/&,]) *"+_NUM+_SEP+_DB
    for match in re.finditer(pair+_LINK+pair_values, text):
        if match[1] != match[2]:
            add(match[1], float(match[3]), match)
            add(match[2], float(match[4]), match)
    for k, label, unit in [
        ("sndr", r"sndr", _DB), ("sfdr", r"sfdr", _DB),
        ("enob", r"enob", r"(?:[- ]*b(?:its?)?\b)?(?![\d.]?\d|\s*(?:db|[kmg]hz|[kmgt]s|[unm]?w)\b)"),
        ("schreier", r"(?:schreier(?:'s)?(?:[ -]fom)?|fom[ _-]?s|fom[ _-]?schreier)", _DB),
    ]:
        for pattern in (r"\b"+label+r"\b"+_LINK+_NUM+_SEP+unit,
                        _NUM+_SEP+unit+_SEP+r"(?:(?:of|peak|measured)[ -])?"+label+r"\b"):
            for match in re.finditer(pattern, text):
                if pattern.startswith(_NUM) and re.search(r"\d *(?:db|bits?)? *(?:and|or|to|[-~/]) *$", text[:match.start()]):
                    continue
                add(k, float(match[1]), match)

    walden = r"(?:walden(?:'s)?(?:[ -]fom)?|fom[ _-]?w)"
    energy = _NUM+_SEP+r"([apf]) *j(?:oules?)?\b"
    step = r" *(?:/|per|·) *conv(?:ersion)?\.?[ -]*steps?\b"
    for pattern in (energy+step, walden+_LINK+energy, energy+_SEP+walden+r"\b"):
        for match in re.finditer(pattern, text):
            add("walden", float(match[1])*{"a": .001, "f": 1, "p": 1000}[match[2]], match)
    return values


def _conditions(text):
    tags = set()
    if re.search(r"\bsimulat", text) and not re.search(r"\bmeasur", text):
        tags.add("仿真")
    if re.search(r"after (?:the )?calibration|with (?:the )?calibration enabled", text):
        tags.add("校准后")
    if "peak sndr" in text:
        tags.add("峰值 SNDR")
    if re.search(r"(?:at|for|with|@)[ -](?:the |a )?(?:near[- ])?nyquist\b|near[- ]nyquist input", text):
        tags.add("奈奎斯特附近")
    if re.search(r"low[- ]frequency input|low input frequency|at dc\b", text):
        tags.add("低频输入 · LF")
    for match in re.finditer(_NUM+_SEP+r"([kmg])hz[- ](?:input|sine|sinusoid)\b(?![ -](?:bw|bandwidth))", text):
        tags.add(f"{float(match[1]):g} {dict(k='k', m='M', g='G')[match[2]]}Hz 输入")
    return tags


def _point(values, tags, used_title, used_abstract):
    p = dict(values)
    if "sfdr" in p and p["sfdr"] <= p.get("sndr", 0):
        p.pop("sfdr")
    if "sndr" in p:
        estimate = (p["sndr"]-1.76)/6.02
        if "enob" not in p:
            p.update(enob=round(estimate, 2), calc=True)
        elif abs(estimate-p["enob"]) > .3:
            # Likely distinct test conditions. Do not overwrite a reported ENOB.
            p.pop("sndr")
    if p.get("enob", 0) > p.get("bits", 99)+.25:
        p.pop("bits", None)
    if used_abstract:
        p.update(group="abs", source="题名与公开摘要" if used_title else "公开摘要")
    else:
        p.update(group="title", source="论文题名")
    p["condition"] = " · ".join(sorted(tags))
    return p


def extract_metrics(title, abstract=""):
    """Return performance rows, without including title/abstract fragments."""
    title = _normalize(title)
    ds = bool(_DS.search(title))
    if (_REJECT.search(title) or not (_ADC.search(title) or (ds and "modulator" in title))):
        return []
    abstract = _normalize(abstract)
    parts = [title] + re.split(r"[;。；]|(?<!conv)\. +|,? +(?:whereas|while at|but at) +", abstract)
    blocks, combined, tags = [], defaultdict(set), set()
    uncertain = bool(re.search(r"\bsimulat", abstract) and re.search(r"\bmeasur", abstract))
    for i, text in enumerate(parts):
        if not text or re.search(r"prior (?:work|art)|previously (?:reported|published)|state.of.the.art", text):
            continue
        values = _numbers(text, i == 0, ds)
        cond = _conditions(text)
        unresolved = (_RATE_RANGE.search(text) or _BIT_RANGE.search(text)
                      or re.search(r"before (?:the )?calibration|uncalibrated|without calibration|"
                                   r"dual[- ](?:mode|rate)|multi[- ](?:mode|rate)|two (?:modes|prototypes)|"
                                   r"\bfrom \d.*\bto \d.*(?:db|bits?|[mun]?w)\b", text))
        if unresolved or any(len(v)>1 for v in values.values()) or len(cond-{"仿真", "校准后"}) > 1:
            uncertain = True
            values = {k:v for k,v in values.items() if k in _STATIC}
            if _BIT_RANGE.search(text):
                values.pop("bits", None)
            cond = set()
        for k, v in values.items():
            combined[k].update(v)
        tags.update(cond)
        blocks.append((i, {k:next(iter(v)) for k,v in values.items() if len(v)==1}, cond))
    unique = {k:next(iter(v)) for k,v in combined.items() if len(v)==1}
    by_title = next((v for i, v, _ in blocks if i == 0), {})
    by_abstract = {k for i, v, _ in blocks if i for k in v}
    abstract_tags = any(cond for i, _, cond in blocks if i)
    nominal = {k:v for k,v in unique.items() if k in _STATIC}
    if not uncertain and len(combined) == len(unique) and len(tags-{"仿真", "校准后"}) <= 1:
        if not unique:
            return []
        return [_point(unique, tags, bool(by_title), bool(by_abstract) or abstract_tags)]
    # Distinct operating points: retain only locally linked rate + performance
    # observations. Never borrow a power or dynamic metric from another sentence.
    rows = []
    for i, values, cond in blocks:
        if "fs" not in values or not (values.keys()-_STATIC-{"fs"}):
            continue
        point = {**nominal, **values}
        row = _point(point, cond, i==0 or bool(by_title.keys() & nominal.keys()),
                     i!=0 or bool(by_abstract & nominal.keys()))
        if row not in rows:
            rows.append(row)
    if not rows and nominal:
        rows.append(_point(nominal, set(), bool(by_title.keys() & nominal.keys()),
                           bool(by_abstract & nominal.keys())))
    return rows
