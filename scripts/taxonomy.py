"""Conservative, deterministic ADC search hints from public titles and abstracts.

Input text is used transiently. The output contains only controlled labels.
An automatic candidate never changes the curated focus flag.
"""

import html
import math
import re
import unicodedata


def _clean(value):
    value = unicodedata.normalize('NFKC', html.unescape(str(value or ''))).lower()
    value = re.sub(r'<\/?[a-z][^<>]{0,200}>', ' ', value)
    value = value.replace('∆', 'δ').replace('∑', 'σ').replace('δς', 'δσ')
    value = value.replace('/spl delta/', 'δ').replace('/spl sigma/', 'σ')
    value = re.sub(r'(?<=[a-z0-9])(?=[\u3400-\u9fff])|(?<=[\u3400-\u9fff])(?=[a-z0-9])', ' ', value)
    value = re.sub(r'[-‐‑‒–—−_­:;,\[\]{}()，、：]+', ' ', value)
    value = re.sub(r'\s*/\s*', '/', value)
    return ' '.join(value.split())


def _has(regex, text):
    return bool(re.search(regex, text))


def _matches(rules, text):
    return [label for label, regex in rules if _has(regex, text)]


# A standalone acronym is not enough when it explicitly denotes another field.
_WRONG_ADC = (r'\b(?:apparent diffusion coefficients?|antibody drug conjugates?|'
              r'adenocarcinoma|analog(?:ue)? delay cells?|air data computers?|'
              r'adaptive duty cycl\w*|adaptive data compression|automatic dose control|diffusion weighted|adc maps?|mri sequences?|attitude determination and control|adcs (?:controller|for satellites?))\b|'
              r'表观扩散系数|抗体药物偶联')
_FULL_ADC = (r'\banalog(?:ue)?(?: | ?(?:to|2|/) ?)digital (?:\w+ ){0,2}conver\w*|'
             r'\ba(?:/| ?to ?)d(?:c| converter\w*| conversion\w*)?\b|\ba2d\b|'
             r'模(?:拟(?:信号)?)?(?:/|至|到|转)?数(?:字)?(?:化)?(?:转换|变换)|模数转换器')
_ADC = (r'(?<![a-z])(?:ti|sar|tisar|ns|nssar|fi|ds|sd|ct|dt|vco|flash|'
        r'pipeline|pipelined|sub|ss|slope|zoom|hs|p|split|cyclic|rf|s|t|δσ|σδ)?adcs?(?![a-z])|'
        r'\banalog(?:ue)? ?(?:to|2|/) ?digital\b|\ba ?d (?:converters?|conversion)\b|'
        r'模数(?:转换)?器|模/数')
_SD = (r'δ ?σ|σ ?δ|\b(?:delta ?sigma|sigma ?delta)\b|'
       r'\b(?:ct|dt|bp|lp|ctbp|ctlp|iq|i)?(?:sdm|dsm|sdadc|dsadc)s?\b')
_SD_EXCLUDE = (r'\b(?:adpll|dpll|pll|fractional n|phase locked|phase noise|synthesiz\w*|'
               r'power amplifier|class d|transmitter|clock generator|frequency divider|'
               r'digital to analog|pwm|pulse width modulator|digital (?:δσ|σδ|delta sigma|sigma delta)|'
               r'ddsm|dc dc|buck converter|digital predistortion)\b|锁相环|频率合成|功率放大器')
_SD_SIGNAL = (r'\b(?:enob|sndr|sinad|sqnr|snr|dynamic range|oversampl\w*|multibit|'
              r'multi bit|bandpass|direct digitization|noise coupl\w*|sar|'
              r'(?:continuous|discrete) time|quantiz\w*|quantis\w*|zoom|incremental|'
              r'anti alias\w*|mash)\b|(?:ct|dt) ?(?:δσ|σδ|sdm|dsm|delta ?sigma|sigma ?delta)|\bdb ?(?:dr|snr)\b|动态范围|过采样|量化器')
_APPLICATION = (r'\b(?:compute in memory|computing in memory|in memory|cim|pim|sram|r?ram|'
                r'transceiver|transmitter|image sensor|biosensor|receiver|rx|pam ?[48]|'
                r'wireline|equalizer|sensor interface|neural (?:interface|processor|recording)|'
                r'accelerator|image acquisition|serial link|readout|memory macro|'
                r'phy|lidar|socs?|radar|isfet|mimo|implantable|electrocardiogram|dc dc converter|'
                r'battery management|cmos imager)\b|'
                r'收发机|接收机|传感器|存内计算|图像采集|读出电路')
_EDITORIAL = (r'^(?:errata|erratum|corrections? to|addendum|editorial|guest editorial|'
              r'comments? on|reply to|session (?:\d|on)|introduction to|overview of session|forum )')
_NO_ADC = r'\badc ?(?:free|less|avoid\w*)\b|\bwithout (?:an? |any )?adcs?\b|无\s*adc|免\s*adc'
_TI = (r'\btime ?(?:domain )?interleav\w*|\bti ?(?:adc|sar|pipe|flash|subrang)|'
       r'\binterleaved (?:adcs?|sar|pipeline|sampling|converters?|quantiz\w*|flash)|'
       r'\b(?:multi|\d+|two|four|eight|sixteen) ?way interleav|'
       r'时间(?:交[织错替叉]|并行)|时域交织|交[织错替叉]采样')
_SAR = (r'\b(?:ns|ti|pipe|pipeline|pipelined|lu)?sar(?:adcs?)?\b|'
        r'successive (?:approximation|approximation register)|逐次逼近')
_PIPE = r'\b(?:pipe ?sar|pipelin(?:e|ed|ing)(?:s|sar|adcs?)?|mdacs?)\b|流水线|流水型|管线型'
_RATE = re.compile(r'(?<![\d.])(\d{1,9}(?:\.\d{1,9})?|\.\d{1,9})\s*([kmgt])\s*'
                   r'(?:samples?|samp|sa|s)\s*(?:ps|/(?:s|sec|second)|per second)\b')
_UNITS = {'k': .001, 'm': 1., 'g': 1000., 't': 1e6}
_FE = r'\b(?:track|sample) (?:and |& )?hold|\b(?:t/h|s/h) (?:amplifier|buffer|circuit)|采样保持|跟踪保持'
_ADJACENT = (r'\b(?:analog digitizers?|digitizers?|nyquist rate converters?|voltage to digital|'
             r'level crossing sampl\w*|sampling skew|residue (?:amplifi|generat)\w*|'
             r'mdacs?|flash quantiz\w*|sar (?:assisted|based )?quantiz\w*)\b|'
             r'余量放大|残差放大|电平穿越采样')
_RELATED = (r'\b(?:data converters?|data conversion|sar converters?|'
            r'noise shaping sar|ns sar|pipelined? sar|pipe sar|ti sar|'
            r'time interleaved (?:data )?converters?|successive approximation (?:register|converter))\b|'
            r'数据转换器|逐次逼近型转换|流水线\s*sar\b')
_NOT_CONVERTER = (r'\b(?:synthetic aperture radar|specific absorption rate|dacs?|'
                  r'digital to analog|buck converter|dc dc|phase locked|pll|ldo|'
                  r'low dropout|clock generator|delay locked|cryptography|compression algorithm|'
                  r'time to digital|capacitance to digital|digital to time|resistance to digital)\b|'
                  r'数模转换|合成孔径雷达')
_RATE_OR_ADC_METRIC = r'\b(?:sndr|sinad|enob|sfdr|quantiz\w*|cdac|mdac)\b|\d+ ?(?:bits?|b)\b|有效位数'


def _direct(text):
    if _has(_FULL_ADC, text):
        return True
    return _has(_ADC, text) and not _has(_WRONG_ADC, text)


def _category(t, a, venue):
    direct = _direct(t)
    cited = _direct(a)
    sd = _has(_SD, t)
    misc = _has(_RELATED, t) or _has(_ADJACENT, t) or _has(_FE, t)
    sar_title = _has(_SAR, t) and _RATE.search(t) and _has(_RATE_OR_ADC_METRIC, t)
    sampled = _has(r'时间交[错织叉替]采集系统|time interleaved acquisition system', t) and _cal_hint(t)
    if not (direct or cited or sd or misc or sar_title or sampled):
        return None
    if _has(_NO_ADC, t) or _has(_EDITORIAL, t):
        return '延伸参考'
    if direct:
        if '博士' in venue:
            return '博士学位论文'
        if '短课' in venue or _has(r'^(?:\d{4} )?(?:isscc )?(?:tutorials?|short course)\b', t):
            return '课程与教程'
        return '系统应用' if _has(_APPLICATION, t) else '题名命中'
    if sampled:
        return '博士学位论文' if '博士' in venue else '架构相关'
    if sar_title and not _has(_NOT_CONVERTER, t):
        return '架构相关'
    if sd and not _has(_SD_EXCLUDE, t):
        # A standalone DAC or sensor-to-digital converter is not a ΔΣ ADC.
        other = _has(r'\bdacs?\b|\b\w+ to digital|数模转换', t)
        inside_loop = _has(r'(?:feedback|scr|sst|fir) dac|modulators? (?:with|using|employing)|'
                           r'dacs? (?:\w+ ){0,5}for (?:\w+ ){0,6}modulators?|'
                           r'\b(?:ct|dt)?(?:dsm|sdm)s?\b.{0,96}\bdac\b|'
                           r'dac mismatch.{0,80}(?:modulators?|δσ|σδ)', t)
        if not other or inside_loop:
            if cited or _has(_SD_SIGNAL, t+' '+a) or _RATE.search(t):
                return '架构相关'
            if _has(r'\bmodulat(?:or|ors|ion)\b|调制器', t) and not _has(_NOT_CONVERTER, t):
                return '延伸参考'
    if cited:
        if _has(_NO_ADC, a):
            return '延伸参考'
        if misc and not _has(_NOT_CONVERTER, t):
            return '架构相关'
        return '摘要命中'
    if misc and not _has(_NOT_CONVERTER, t):
        if _has(_RELATED, t) and (_RATE.search(t) or _has(_RATE_OR_ADC_METRIC, t)
                                 or _has(r'\bsar\b|time interleav|逐次逼近', t)):
            return '架构相关'
        return '延伸参考'
    return None


def _fast(text):
    if _has(_TI, text) or _has(r'high ?speed|ultra ?fast|high sampling rate|高速|高采样率', text):
        return True
    return any(float(n) * _UNITS[u] >= 100 for n, u in _RATE.findall(text))


_ARCH = [
    ('频率交织', r'frequency interleav|\bfiadcs?\b|频率交织'),
    ('时间交织', _TI),
    ('SAR', _SAR),
    ('流水线', _PIPE),
    ('ΔΣ', _SD),
    ('Flash', r'\bflash(?:adc)?s?\b(?! memor)|全并行|快闪型'),
    ('噪声整形', r'noise ?shap|\bns ?sar|噪声整形'),
    ('VCO', r'\bvcos?\b|voltage controlled oscillator|压控振荡器'),
    ('时间域', r'\b(?:time domain|time based|vtc|time to digital|voltage to time|tdc)\b|时间域|时域量化|电压时间转换'),
    ('单斜率', r'single (?:slope|ramp)|单斜[率坡]'),
    ('折叠', r'folding|折叠'),
]

_SUB = {
    'SAR': [
        ('异步时序', r'asynchronous|异步'),
        ('环路展开', r'loop ?unroll|环路展开'),
        ('单调切换', r'monotonic switch|单调切换'),
        ('非二进制与冗余搜索', r'non ?binary|sub radix|redundant (?:bit|conversion|decision)|非二进制|冗余判决'),
        ('电荷再分配与电容 DAC', r'charge redistribution|capacitive dac|capacitor array|\bcdac|电容阵列|电荷再分配'),
        ('电容切换序列', r'(?:cdac|capacitor|dac) switch|switching (?:scheme|sequence|strategy)|电容切换'),
        ('参考电压生成与缓冲', r'reference (?:voltage )?(?:generat|buffer|driv)|参考电压(?:缓冲|产生|驱动)'),
        ('分裂与桥接 CDAC', r'split (?:cdac|capacitor|capacitive)|bridge capacitor|分裂电容|桥接电容'),
        ('乒乓式交替工作', r'ping pong|乒乓'),
        ('电荷回收与共享', r'charge (?:shar|reus|recycl)|电荷(?:共享|回收|复用)'),
    ],
    '流水线': [
        ('环形放大器', r'ring ?amp|环形放大器|环放'),
        ('开环残差放大', r'open loop (?:\w+ ){0,2}(?:amp|residue|mdac)|开环(?:放大|残差)'),
        ('动态残差放大', r'dynamic (?:residue )?amp|动态(?:残差)?放大'),
        ('乘法 DAC（MDAC）', r'\bmdacs?\b|multiplying dac|乘法型?\s*dac'),
        ('级间残差放大', r'residue (?:ampli|gain)|interstage (?:ampli|gain)|级间(?:增益|放大)|残差放大'),
        ('连续时间流水线', r'continuous time pipelin|ct pipelin|连续时间流水线'),
        ('运放共享与复用', r'(?:shared (?:op ?amp|amplifier)|(?:op ?amp|amplifier) (?:shar|reus))|运放共享'),
        ('浮动反相器放大器', r'floating inverter|\bfia\b|浮动反相器'),
    ],
    '时间交织': [
        ('SAR 子通道', _SAR),
        ('流水线子通道', _PIPE),
        ('分层与多级交织', r'hierarchical (?:time )?interleav|multi rank|分层交织'),
        ('带宽扩展与输入缓冲', r'input buffer|bandwidth extension|输入缓冲|带宽扩展'),
        ('主从采样与前置采样器', r'(?:global|shared|common|master) (?:sampl|t/h|track)|前置采样'),
        ('多相时钟与采样相位', r'multi ?phase clock|sampling phase|多相时钟'),
        ('参考与冗余通道', r'(?:reference|redundant|auxiliary) (?:channel|adc)|参考通道|冗余通道'),
    ],
    'ΔΣ': [
        ('连续时间环路', r'continuous time|\bct(?:sdm|dsm|δσ|σδ)?\b|连续时间'),
        ('离散时间环路', r'discrete time|\bdt(?:sdm|dsm|δσ|σδ)?\b|离散时间'),
        ('级联与 MASH', r'\bmash\b|cascad|级联'),
        ('增量式转换', r'incremental|增量式'),
        ('带通与正交调制', r'band ?pass|quadrature|带通|正交'),
        ('多位量化器', r'multi ?bit|多比特|多位量化'),
        ('单比特量化器', r'single bit|one bit|1 bit quantiz|单比特'),
        ('SAR 量化器', r'sar (?:based )?quantiz|sar 量化'),
        ('环路延时补偿', r'excess loop delay|过量环路延迟'),
    ],
    'Flash': [
        ('阈值插值', r'interpolat|插值'),
        ('折叠预处理', r'folding|折叠'),
        ('阈值平均', r'resistive averaging|threshold averaging|阈值平均'),
        ('气泡错误与温度计码编码', r'bubble error|thermometer code|气泡错误|温度计码'),
    ],
    '噪声整形': [
        ('噪声整形 SAR', _SAR),
        ('误差反馈（EF）', r'error feedback|误差反馈'),
        ('无源噪声整形', r'passive noise shap|无源噪声整形'),
        ('级联积分前馈（CIFF）', r'\bciff\b|级联积分前馈'),
        ('失配误差整形', r'mismatch (?:error )?shap|失配误差整形'),
    ],
    'VCO': [
        ('振荡器量化器', r'vco (?:based )?quantiz|振荡器量化器'),
        ('环形振荡器', r'ring oscillator|环形振荡器'),
        ('开环 VCO', r'open loop vco|开环\s*vco'),
        ('闭环 VCO', r'closed loop vco|闭环\s*vco'),
    ],
    '时间域': [
        ('时间数字转换（TDC）', r'time to digital|\btdcs?\b|时间数字转换'),
        ('电压转时间（VTC）', r'voltage to time|\bvtcs?\b|电压转时间'),
        ('时间放大', r'time amplif|时间放大'),
        ('游标延迟线', r'vernier|游标延迟线'),
    ],
    '单斜率与积分': [
        ('单斜坡计数', r'single (?:slope|ramp)|单斜[率坡]'),
        ('列并行读出', r'column parallel|列并行'),
        ('相关双采样', r'correlated double sampl|相关双采样'),
    ],
    '折叠插值': [
        ('折叠与插值结合', r'interpolat|插值'),
        ('级联折叠', r'cascad\w* folding|级联折叠'),
    ],
}

_MODULE = {
    '模拟前端': [
        ('采样保持', r'sample (?:and |& )?hold|\bs/h\b|采样保持'),
        ('跟踪保持', r'track (?:and |& )?hold|\bt/h\b|跟踪保持'),
        ('输入缓冲', r'input buffer|输入缓冲'),
        ('自举采样开关', r'bootstrap\w* (?:sampling )?switch|自举采样开关'),
        ('底板采样', r'bottom plate sampl|底板采样'),
    ],
    '比较器': [
        ('动态锁存', r'dynamic (?:latch|comparator)|动态比较器'),
        ('StrongARM 锁存', r'strong ?arm'),
        ('抑制回踢噪声', r'kick ?back|回踢噪声'),
        ('双尾动态比较', r'double tail|双尾'),
    ],
    '其他转换架构': [
        ('循环与算法式转换', r'cyclic (?:adc|converter)|algorithmic adc|循环型'),
        ('电平穿越与事件驱动', r'level crossing|event driven adc|电平穿越'),
        ('分量程与多步量化', r'subranging|two step adc|分量程'),
    ],
}

def _architecture(text):
    arch = _matches(_ARCH, text)
    if _has('synthetic aperture radar|specific absorption rate|合成孔径雷达',text):
        if 'SAR' in arch and not _has(r'sar adc|successive approximation|逐次逼近',text):
            arch.remove('SAR')
    names = {'折叠':'折叠插值', '单斜率':'单斜率与积分'}
    am = {}
    for name in arch:
        key = names.get(name,name)
        if key in _SUB:
            am[key] = _matches(_SUB[key],text)
    if '时间交织' in am:
        pattern = (r'(?<![\d.])\b([0-9]{1,3}|two|four|eight|sixteen|thirty two|sixty four)'
                   r' ?(?:(?:way |channel |× |x )(?:\d{1,2} ?(?:bit|b) )?)?(?:time )?(?:interleav|ti ?(?:adc|pipe|sar))')
        m = re.search(pattern, text) or re.search(r'\b(\d{1,3}) (?:路|通道)(?:时间)?交[织错替叉]',text)
        if m:
            n = {'two':'2','four':'4','eight':'8','sixteen':'16','thirty two':'32',
                 'sixty four':'64'}.get(m[1],m[1])
            if 2 <= int(n) <= 256:
                am['时间交织'].insert(0,n+' 路交织')
    for key, unit, suffix in [('SAR','cycle','周期'),('流水线','stage','级')]:
        m = re.search(r'(?<![\d.])([1-8](?:\.\d)?) ?(?:bits?|b) ?(?:/|per )'+unit+r'\b',text)
        if m and key in am:
            am[key].append(m[1]+' bit/'+suffix)
    for key,rules in _MODULE.items():
        labels = _matches(rules,text)
        if labels or key=='比较器' and _has(r'\bcomparators?\b|比较器',text):
            am[key] = labels
    hybrid = []
    if 'SAR' in am:
        for other,label in [('流水线','流水线 SAR'),('Flash','Flash 与 SAR'),('ΔΣ','SAR 与 ΔΣ')]:
            if other in am:
                hybrid.append(label)
    if _has(r'zoom (?:adc|converter|δσ|σδ)|缩放型',text):
        hybrid.append('Zoom 粗细转换')
    if hybrid:
        am['混合架构'] = hybrid
    return ' / '.join(arch), {k:v or ['具体方法未标明'] for k,v in am.items()}


_FREE = (r'\b(?:calibration ?(?:free|less)|(?:un|non) ?calibrated|'
         r'(?:no|without|eliminat(?:es|ing) the need for) (?:any |a |an )?'
         r'(?:(?:digital|analog|background|foreground|additional|explicit) ){0,3}calibration)\b|免校准|无需校准|无校准')
_SHAPING = [
    ('动态元件匹配（DEM）',r'\bdem\b|dynamic element matching|动态元件匹配'),
    ('数据加权平均（DWA）',r'\bdwa\b|data weighted averaging|数据加权平均'),
    ('失配误差整形（MES）',r'\bmes\b|mismatch (?:error |noise )?shap|失配(?:误差)?整形'),
    ('失配误差消除（MEC）',r'\bmec\b|mismatch error cancellation|失配误差消除'),
]
_CAL = (r'calibrat|mismatch|misalignment|(?:timing|aperture|gain|offset|settling|'
        r'memory|reference|linearity|weight|residue) errors?|interleaving spur|'
        r'\bskews?\b|nonlinearit|(?:distortion|error|offset) '
        r'(?:compensat|correct|estimat|cancel|reduct|suppress|mitigat)|lineariz|'
        r'校准|校正|失配|时偏|偏斜|(?:增益|时间|失调|偏置|非线性|误差|失真)(?:误差|消除|补偿|修正|估计)')
_ACTION = (r'error|mismatch|correct|compensat|calibrat|estimat|cancel|reduc|suppress|mitigat|'
           r'nonlinearit|adjust|discrepanc|deviation|tracking|imbalance|skew|drift')
_TARGET = [
    ('时序偏斜',r'\bskews?\b|(?:timing|sampling(?: clock| instant| time)?|aperture|time|clock) '
              r'(?:phase )?(?:'+_ACTION+r'|offset|misalignment)|'
              r'(?:采样时间|采样时刻|时间|时序|时钟)(?:失配|偏差|误差|偏斜|校[准正])|时偏'),
    ('增益误差',r'\b(?:interstage|residue|stage) gain|gain (?:'+_ACTION+r')|增益(?:偏差|失配|漂移|误差|补偿|估计|校[准正])|级间增益'),
    ('失调误差',r'(?<!timing )(?<!time )(?<!clock )(?<!phase )(?<!frequency )\boffsets?\b|失调|偏置(?:误差|失配|校[正准]|补偿)'),
    ('带宽与频响失配',r'\b(?:bandwidth|bw|frequency response|frequency dependent|transfer function) '
                 r'(?:channel )?(?:'+_ACTION+r')|(?:带宽|频响|频率响应)(?:误差|失配|校[正准])'),
    ('电容与 DAC 失配',r'\b(?:capacitor|capacitive|capacitan\w*|[cmr]?dac|resistor) '
                   r'(?:(?:array|element|weight|unit) )?(?:'+_ACTION+r')|\bbit weights?\b|'
                   r'(?:电容|电阻|dac|位权)(?:阵列)?(?:失配|误差|校[准正]|估计|补偿)|位权'),
    ('非线性与失真',r'nonlinearit|lineariz|(?:harmonic|nonlinear) distortion|'
                r'(?:distortion|inl|dnl|nonlinear) (?:'+_ACTION+r')|非线性|失真(?:补偿|校[准正])'),
    ('记忆效应',r'memory (?:effect|distortion|error|calibrat|compensat)|inter ?symbol interference|'
              r'记忆(?:效应|误差)|码间干扰'),
    ('通道失配',r'(?:inter ?channel|channel to channel|channel|sub adc|interleaving) '
             r'(?:mismatch|error|imbalance)|通道(?:间)?(?:失配|误差|不一致)'),
]
_MODE = [
    ('后台校准',r'\bbackground\b|后台|背景校准'), ('前台校准',r'\bforeground\b|前台'),
    ('自校准',r'self calibrat|自校准'), ('盲校准',r'\bblind\b|盲校[正准]'),
    ('自适应校准',r'adaptive|自适应'), ('片上校准',r'on ?chip|片上'),
    ('全数字校准',r'(?:all|fully|purely) digital|全数字'),
    ('数字校准',r'(?<!to )(?<!analog )(?<!analogue )\bdigital(?:ly)?\b(?! conver| signal| output| code| to analog| filter| processor| interface)|数字校[准正]'),
    ('模拟校准',r'\banalog(?:ue)? (?:calibrat|compensat|correct|adjust)|模拟校[准正]'),
    ('混合域校准',r'mixed (?:domain|signal)|hybrid (?:analog|calibration)|混合域'),
]
_ALGORITHM = [
    ('扰动注入（Dither）',r'\bdither|扰动注入|加扰|抖动注入'),
    ('全局扰动注入',r'global dither|全局扰动'),
    ('最小均方（LMS）',r'\b(?:n|fx)?lms\b|least mean squares?|最小均方'),
    ('归一化 LMS',r'\bnlms\b|normalized lms|归一化\s*lms'),
    ('最小二乘（LS）',r'\bls\b|least squares?|最小二乘'),
    ('自相关法',r'auto ?correlat|自相关'),
    ('相关法',r'\b(?:cross )?correlat|互相关|相关法'),
    ('直方图与码密度',r'histogram|code density|直方图|码密度'),
    ('伪随机序列（PN）',r'pseudo ?random|\bpn\b|\bprbs\b|伪随机'),
    ('参考通道辅助',r'(?:reference|auxiliary) (?:adc|channel)|参考通道|辅助通道'),
    ('分裂式 ADC',r'split adc|分裂式\s*adc|劈分式'),
    ('导频辅助',r'pilot (?:tone|signal)|导频'),
    ('自适应滤波',r'adaptive filter|自适应滤波'),
    ('分数延时滤波',r'fractional delay|分数延时'),
    ('时钟延迟调节',r'programmable delay|delay tuning|delay adjustment|时钟延迟调节'),
    ('导数估计',r'derivative estimat|导数估计'),
    ('梯度下降',r'gradient descent|梯度下降'),
    ('斩波与极性翻转',r'chopping|chopper|polarity (?:flip|revers)|斩波|极性翻转'),
    ('位权估计与重构',r'bit weights?|位权|码权'),
    ('神经网络',r'neural network|\b(?:ann|nn|dnn)\b|神经网络'),
    ('卷积神经网络（CNN）',r'convolutional neural network|\bcnn\b|卷积神经网络'),
    ('查找表（LUT）',r'lookup table|look up table|\blut\b|查找表'),
    ('泰勒展开',r'taylor|泰勒'),
    ('Volterra 模型',r'volterra'),
    ('二分搜索',r'binary search|二分搜索'),
    ('多项式拟合与补偿',r'polynomial|多项式'),
    ('自动调零',r'auto ?zero|自动调零'),
    ('频域校准',r'frequency domain calibration|频域校准'),
    ('指数移动平均（EMA）',r'exponential moving average|\bema\b|指数移动平均'),
]


def _cal_hint(text):
    return bool(_has(_CAL, text) or _matches(_SHAPING, text))


def _calibration(text):
    exempt = _has(_FREE, text)
    cm, topics = {}, []
    if exempt:
        text = re.sub(_FREE, ' ', text)
    shaping = _matches(_SHAPING, text)
    if shaping:
        cm['失配整形与抑制'] = shaping
    if _has(_CAL, text):
        targets = _matches(_TARGET, text)
        # Enumerations like "offset, gain and timing mismatch" share a noun.
        for token,target in [('gain','增益误差'),('timing','时序偏斜'),('bandwidth','带宽与频响失配')]:
            if target not in targets and _has(
                    r'\b'+token+r' (?:and )?(?:(?:gain|timing|offset|bandwidth|skew) ){1,3}'
                    r'(?:and )?(?:timing |offset |bandwidth |gain )?(?:error|mismatch|skew|calibrat)', text):
                targets.append(target)
        modes = _matches(_MODE, text)
        algorithms = _matches(_ALGORITHM, text)
        if '全数字校准' in modes and '数字校准' in modes:
            modes.remove('数字校准')
        if modes:
            cm['校准方式'] = modes
        if algorithms:
            cm['校准算法'] = algorithms
        if len(targets)>1 and _has(r'\b(?:joint|simultaneous|combined|comprehensive|multiple)\w*|联合|多误差',text):
            targets.append('多误差联合校准')
        for target in targets:
            cm[target] = list(algorithms + modes) or ['校准与误差补偿']
        if not cm:
            cm['其他误差校准'] = ['校准与误差补偿']
    if '时序偏斜' in cm:
        topics.append('时序偏斜')
    if '增益误差' in cm:
        topics.append('增益')
    if '失调误差' in cm:
        topics.append('失调')
    if '电容与 DAC 失配' in cm or shaping:
        topics.append('电容或 DAC 失配')
    for mode in ['后台','前台']:
        if mode+'校准' in cm.get('校准方式',[]):
            topics.append(mode)
    if exempt:
        topics.append('免校准')
    return ' / '.join(topics), cm


def classify(title, abstract='', venue='', fs_msps=None):
    """Return public classification hints, or None for an unrelated record.

    fs_msps, when supplied, is the ADC sampling rate in MS/s. It is not used
    to accept a paper which has no independent evidence of ADC relevance.
    """
    t, a = _clean(title), _clean(abstract)
    if not t:
        return None
    kind = _category(t, a, str(venue or ''))
    if kind is None:
        return None
    # Link-level calibration or Gbit/s in a transmitter title must not be
    # attributed to a converter mentioned only as auxiliary equipment.
    if kind == '摘要命中' and _has(_APPLICATION,t) and not _direct(t):
        return dict(kind='系统应用', arch='', h='', c='', topics='', am={}, cm={},
                    focus=False, autoFocus=False)
    h = '题名' if _fast(t) else '摘要' if _fast(a) else ''
    if not h and isinstance(fs_msps,(int,float)) and math.isfinite(fs_msps) and fs_msps>=100:
        h = '采样率'
    c = '题名' if _cal_hint(t) else '摘要' if _cal_hint(a) else ''
    text = t+' '+a
    arch, am = _architecture(text)
    topics, cm = _calibration(text)
    candidate = h == c == '题名' and kind in ('题名命中','架构相关','博士学位论文')
    return dict(kind=kind, arch=arch, h=h, c=c, topics=topics, am=am, cm=cm,
                focus=False, autoFocus=candidate)
