# ADC 文献索引

面向高速模数转换器（ADC）电路设计与误差校准的中文文献检索工具。可以从架构或误差类型找到相关论文，比较不同芯片和工作点的实测指标，再把选中的题录导入文献管理软件。

**[打开在线检索](https://lswang233.github.io/adc-literature/)** · [高速与校准重点](https://lswang233.github.io/adc-literature/?summarySrc=key) · [查看性能对比示例](https://lswang233.github.io/adc-literature/?example=fast) · [博士学位论文](https://lswang233.github.io/adc-literature/?v=%E5%8D%9A%E5%A3%AB%E8%AE%BA%E6%96%87)

## 主要功能

| 想解决的问题 | 使用方法 |
| --- | --- |
| 找一组相关论文 | 用题名、作者、机构、DOI 或文献编号检索，多个关键词用空格分隔。可叠加年份、会议或期刊、研究方向等条件。 |
| 追踪电路架构和校准算法 | 选择时间交织、SAR、流水线、Flash、ΔΣ 等架构，再选具体实现。也可以从时序偏斜、带宽失配、增益、失调等误差出发，查找相关算法。 |
| 查研究团队 | 打开分类目录，按机构、学者或博士导师浏览。点击论文条目中的机构或姓名可以继续筛选。 |
| 横向比较性能 | 按采样率、标称分辨率、工艺、功耗、SNDR、SFDR、ENOB、Walden FoM 和 Schreier FoM 设置上下限。切换到性能对比表，点击列头切换升降序。 |
| 导出数据 | 题录 CSV 和 RIS 按论文导出，RIS 可导入 Zotero、EndNote 等工具。匹配数据 CSV 按工作点导出，范围覆盖全部匹配结果。 |
| 查看原文 | 题名链接至 IEEE Xplore 或知网。IEEE PDF 按钮跳到出版平台，全文访问权限由出版平台决定。 |
| 关联自己的资料 | 在“本地阅读与评议”中选择编号命名的 PDF，或导入兼容的离线索引，在当前标签页查看自己的简述、评议和本地条目。 |

## 三个检索示例

1. **查找交织 ADC 的时偏校准。** 打开[时间交织与时序偏斜](https://lswang233.github.io/adc-literature/?af=%E6%97%B6%E9%97%B4%E4%BA%A4%E7%BB%87&cf=%E6%97%B6%E5%BA%8F%E5%81%8F%E6%96%9C)，再选择算法或输入作者名。
2. **比较高速 ADC 的能效。** 打开[采样率 ≥ 1 GS/s 且分辨率 ≥ 10 bit](https://lswang233.github.io/adc-literature/?example=fast)。示例按 Walden FoM 升序排列。可进一步限定功耗、工艺或 SNDR 条件，比较时请阅读工作点说明。
3. **整理博士论文。** 打开[博士论文](https://lswang233.github.io/adc-literature/?v=%E5%8D%9A%E5%A3%AB%E8%AE%BA%E6%96%87)，按授予单位或博士导师缩小范围，点击“导出 RIS 引文”。

## 收录范围和指标口径

本次公开数据快照为 **2026 年 12 月 18 日**，覆盖 1990—2026 年。索引按快照发布，不实时抓取出版平台。

| 公开题录 | 高速与校准重点 | 博士论文 | 有性能数据的题录 | 性能工作点 |
| ---: | ---: | ---: | ---: | ---: |
| 9,742 | 415 | 254 | 3,784 | 3,962 |

- 会议包括 ISSCC、VLSI、CICC、ESSERC（含 ESSCIRC）、A-SSCC、ISCAS 和 ICTA。期刊包括 JSSC、TCAS-I、TCAS-II、TVLSI 及相关前身，另含部分课程与教程。
- “高速与校准”是按线索筛选的交集。“高速与校准重点”是另行整理的选集。各类标签可以重叠，篇数不可直接相加。
- 同一论文可能包含多个工作点，多个指标须在同一工作点上同时符合条件。缺失值不视为零。带 ≈ 的 ENOB 由 SNDR 折算，可选择隐藏。
- 机构来自署名信息或学位授予单位。姓名拼写、跨机构任职、同名作者及会刊版本可能影响统计。类别与指标含自动提取结果，正式引用前请核对原文。

## 本地模式与隐私

公开仓库只包含检索程序、公开题录、分类标签、性能数据及来源说明。**不提供论文全文、个人评议、PDF 文件清单、个人研究报告或账号信息。**

1. 在网页点击“本地阅读与评议”。如有同一系统生成的离线版“打开文献索引.html”，先选择该文件。页面只解析其中的题录 JSON，不执行导入文件中的脚本。
2. 选择本地 PDF 文件或文件夹。文件名采用文献编号，例如 `10747403.pdf`。关联后可筛选“已匹配本地 PDF”，直接打开本机文件。
3. 文件和个人评议仅在浏览器内处理。刷新页面或点击“清除本地内容”即可恢复公开版。主动导出的个人评议 CSV 由用户自行保管。

## 运行与数据来源

下载仓库后直接打开 `index.html`，或在仓库目录运行 `python -m http.server 8000 --bind 127.0.0.1`，访问 [本地预览](http://127.0.0.1:8000/)。页面采用静态 HTML、CSS 和 JavaScript，无需数据库或 API 密钥。

题录及署名信息来自 [IEEE Xplore](https://ieeexplore.ieee.org/)、[中国知网](https://cdmd.cnki.com.cn/) 和 [OpenAlex](https://openalex.org/)。部分性能指标来自 B. Murmann 的 [ADC Performance Survey 1997–2026](https://github.com/bmurmann/ADC-survey)，遵循 BSD 3-Clause 许可。详见[来源与许可说明](NOTICE.txt)。

如需反馈错误，请在 [Issues](https://github.com/lswang233/adc-literature/issues) 中提供公开 DOI 或文献编号及需修订的字段。请勿上传受限全文、个人材料或登录信息。
