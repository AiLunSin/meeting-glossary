#!/usr/bin/env python3
"""把会议纪要的 Markdown 转成 .docx，只用标准库。

用法：
    minutes-to-docx.py <输入.md> [输出.docx]

    <输入.md> 要换成真实的文件路径；路径带空格必须用引号括起来。
    别把「会议纪要.md」当成固定写法照抄——那只是占位符，照抄会报找不到文件。

不依赖 python-docx：docx 就是一个 zip 包，这里直接拼 OOXML。
支持的语法只覆盖纪要会用到的那些，不做通用 Markdown 转换：

    # / ## / ###          标题 1~3
    - 项目                 无序列表（二级缩进用两个空格）
    1. 项目                有序列表
    | a | b |              表格（第二行是 | --- | 分隔）
    **粗体**               行内粗体
    `代码`                 行内等宽
    其他非空行              正文段落

刻意不支持图片、脚注、嵌套表格——纪要里用不到，实现越简单越不容易出错。
"""

import os
import re
import sys
import zipfile
from xml.sax.saxutils import escape

# A4 纵向，页边距 2.54cm（1440 twips = 1 英寸）
PAGE_W, PAGE_H = 11906, 16838
MARGIN = 1440

NS = (
    'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
)

CONTENT_TYPES = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>"""

ROOT_RELS = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>"""

DOC_RELS = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>"""


def _heading_style(level, size, before, after):
    return (
        f'<w:style w:type="paragraph" w:styleId="Heading{level}">'
        f'<w:name w:val="heading {level}"/>'
        f'<w:basedOn w:val="Normal"/><w:next w:val="Normal"/>'
        f'<w:qFormat/>'
        f'<w:pPr><w:keepNext/><w:spacing w:before="{before}" w:after="{after}"/>'
        f'<w:outlineLvl w:val="{level - 1}"/></w:pPr>'
        f'<w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="黑体"/>'
        f'<w:b/><w:sz w:val="{size}"/><w:szCs w:val="{size}"/></w:rPr>'
        f'</w:style>'
    )


STYLES = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles {NS}>
<w:docDefaults>
<w:rPrDefault><w:rPr>
<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="宋体" w:cs="Calibri"/>
<w:sz w:val="21"/><w:szCs w:val="21"/>
</w:rPr></w:rPrDefault>
<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault>
</w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
{_heading_style(1, 36, 240, 160)}
{_heading_style(2, 30, 240, 120)}
{_heading_style(3, 26, 200, 100)}
<w:style w:type="paragraph" w:styleId="ListParagraph">
<w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/>
<w:pPr><w:spacing w:after="60"/><w:ind w:left="420"/></w:pPr>
</w:style>
<w:style w:type="table" w:styleId="MinutesTable">
<w:name w:val="Minutes Table"/>
<w:tblPr><w:tblBorders>
<w:top w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>
<w:left w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>
<w:bottom w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>
<w:right w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>
<w:insideH w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>
<w:insideV w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>
</w:tblBorders>
<w:tblCellMar>
<w:top w:w="60" w:type="dxa"/><w:left w:w="80" w:type="dxa"/>
<w:bottom w:w="60" w:type="dxa"/><w:right w:w="80" w:type="dxa"/>
</w:tblCellMar>
</w:tblPr>
</w:style>
</w:styles>"""


def runs(text, bold=False, mono=False, italic=False):
    """把一段文本切成 run，处理 **粗体** 和 `等宽`。"""
    out = []
    for piece in re.split(r'(\*\*[^*]+\*\*|`[^`]+`)', text):
        if not piece:
            continue
        is_bold, is_mono, is_italic = bold, mono, italic
        body = piece
        if piece.startswith('**') and piece.endswith('**') and len(piece) > 4:
            body, is_bold = piece[2:-2], True
        elif piece.startswith('`') and piece.endswith('`') and len(piece) > 2:
            body, is_mono = piece[1:-1], True
        # rPr 子元素有固定顺序：rFonts 必须在 b 前面，顺序错了部分阅读器会拒收。
        props = ''
        if is_mono:
            props += '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>'
        if is_bold:
            props += '<w:b/>'
        if is_italic:
            props += '<w:i/>'
        out.append(f'<w:r><w:rPr>{props}</w:rPr><w:t xml:space="preserve">{escape(body)}</w:t></w:r>')
    return ''.join(out)


def paragraph(text, style=None, bold=False, italic=False):
    ppr = f'<w:pPr><w:pStyle w:val="{style}"/></w:pPr>' if style else ''
    return f'<w:p>{ppr}{runs(text, bold=bold, italic=italic)}</w:p>'


def quote(text):
    """引用块：缩进 + 斜体，不把 > 原样打出来。"""
    return (
        '<w:p><w:pPr><w:pStyle w:val="ListParagraph"/><w:ind w:left="420"/></w:pPr>'
        f'{runs(text, italic=True)}</w:p>'
    )


def bullet(text, level=0, ordered=False):
    indent = 420 * (level + 1)
    prefix = '· ' if not ordered else ''
    return (
        f'<w:p><w:pPr><w:pStyle w:val="ListParagraph"/>'
        f'<w:ind w:left="{indent}" w:hanging="210"/></w:pPr>'
        f'{runs(prefix + text)}</w:p>'
    )


def table(rows):
    width = max(len(r) for r in rows)
    col = (PAGE_W - 2 * MARGIN) // width
    grid = ''.join(f'<w:gridCol w:w="{col}"/>' for _ in range(width))
    body = []
    for row_index, row in enumerate(rows):
        cells = []
        for column in range(width):
            text = row[column] if column < len(row) else ''
            shading = '<w:shd w:val="clear" w:fill="F2F2F2"/>' if row_index == 0 else ''
            cells.append(
                f'<w:tc><w:tcPr><w:tcW w:w="{col}" w:type="dxa"/>{shading}</w:tcPr>'
                f'{paragraph(text, bold=(row_index == 0))}</w:tc>'
            )
        header = '<w:trPr><w:tblHeader/></w:trPr>' if row_index == 0 else ''
        body.append(f'<w:tr>{header}{"".join(cells)}</w:tr>')
    return (
        f'<w:tbl><w:tblPr><w:tblStyle w:val="MinutesTable"/>'
        f'<w:tblW w:w="0" w:type="auto"/><w:tblLayout w:type="fixed"/></w:tblPr>'
        f'<w:tblGrid>{grid}</w:tblGrid>{"".join(body)}</w:tbl>'
        f'<w:p><w:pPr><w:spacing w:after="0"/></w:pPr></w:p>'
    )


def split_row(line):
    inner = line.strip()
    if inner.startswith('|'):
        inner = inner[1:]
    if inner.endswith('|'):
        inner = inner[:-1]
    return [cell.strip() for cell in inner.split('|')]


def convert(markdown):
    lines = markdown.replace('\r\n', '\n').split('\n')
    blocks = []
    index = 0

    # 跳过 YAML frontmatter：那是给 Obsidian 的元数据，不该出现在文档正文里
    head = next((i for i, line in enumerate(lines) if line.strip()), None)
    if head is not None and lines[head].strip() == '---':
        for close in range(head + 1, len(lines)):
            if lines[close].strip() == '---':
                index = close + 1
                break

    while index < len(lines):
        line = lines[index]
        stripped = line.strip()

        if not stripped:
            index += 1
            continue

        # 表格：当前行是 |...| 且下一行是分隔行
        if stripped.startswith('|') and index + 1 < len(lines) and re.match(r'^\|[\s:|-]+\|?$', lines[index + 1].strip()):
            rows = [split_row(stripped)]
            index += 2
            while index < len(lines) and lines[index].strip().startswith('|'):
                rows.append(split_row(lines[index]))
                index += 1
            blocks.append(table(rows))
            continue

        if stripped.startswith('>'):
            body = stripped.lstrip('>').strip()
            if body:
                blocks.append(quote(body))
            index += 1
            continue

        match = re.match(r'^(#{1,3})\s+(.*)$', stripped)
        if match:
            level = len(match.group(1))
            blocks.append(paragraph(match.group(2).strip(), style=f'Heading{level}'))
            index += 1
            continue

        match = re.match(r'^(\s*)[-*+]\s+(.*)$', line)
        if match:
            level = min(len(match.group(1)) // 2, 2)
            body = match.group(2).strip()
            # Obsidian 的任务语法：- [ ] / - [x] 画成方框，别把方括号原样打出来
            task = re.match(r'^\[([ xX])\]\s+(.*)$', body)
            if task:
                body = ('☑ ' if task.group(1).lower() == 'x' else '☐ ') + task.group(2)
            blocks.append(bullet(body, level))
            index += 1
            continue

        match = re.match(r'^(\s*)(\d+)[.)]\s+(.*)$', line)
        if match:
            level = min(len(match.group(1)) // 2, 2)
            blocks.append(bullet(f'{match.group(2)}. {match.group(3).strip()}', level, ordered=True))
            index += 1
            continue

        # 连续的普通行合成一段
        chunk = [stripped]
        index += 1
        while index < len(lines):
            nxt = lines[index].strip()
            if (
                not nxt
                or nxt.startswith('#')
                or nxt.startswith('|')
                or re.match(r'^[-*+]\s+', nxt)
                or re.match(r'^\d+[.)]\s+', nxt)
            ):
                break
            chunk.append(nxt)
            index += 1
        blocks.append(paragraph(' '.join(chunk)))

    return blocks


def build_document(blocks):
    sect = (
        f'<w:sectPr><w:pgSz w:w="{PAGE_W}" w:h="{PAGE_H}"/>'
        f'<w:pgMar w:top="{MARGIN}" w:right="{MARGIN}" w:bottom="{MARGIN}" w:left="{MARGIN}" '
        f'w:header="851" w:footer="992" w:gutter="0"/></w:sectPr>'
    )
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
        f'<w:document {NS}><w:body>{"".join(blocks)}{sect}</w:body></w:document>'
    )


def main(argv):
    if len(argv) < 2:
        print(__doc__)
        return 2
    source = argv[1]
    target = argv[2] if len(argv) > 2 else re.sub(r'\.(md|markdown)$', '', source, flags=re.I) + '.docx'

    # 路径写错是最常见的失败。用法示例里的「会议纪要.md」只是占位符，
    # 照抄过来就会在下面撞 FileNotFoundError，抛原始 traceback 对使用者没有意义。
    if not os.path.exists(source):
        print(f'找不到输入的 Markdown：{source}')
        print('')
        print('  检查路径是否写对。路径里有空格就必须加引号，例如：')
        print('    minutes-to-docx.py "C:\\Users\\我\\Documents\\会议纪要\\周会.md" 周会.docx')
        print('')
        print('  只写文件名时，脚本是在「当前目录」找它，不是在脚本所在目录找。')
        return 2
    if os.path.isdir(source):
        print(f'这是个目录，不是 .md 文件：{source}')
        return 2

    target_dir = os.path.dirname(os.path.abspath(target))
    if not os.path.isdir(target_dir):
        print(f'输出目录不存在：{target_dir}')
        print('  先建好这个目录，或者把输出路径改到已有的目录下。')
        return 2

    try:
        with open(source, encoding='utf-8') as handle:
            markdown = handle.read()
    except UnicodeDecodeError:
        print(f'这个文件不是 UTF-8 编码，读不了：{source}')
        print('  在 Obsidian 或编辑器里另存为 UTF-8 再试。')
        return 2

    document = build_document(convert(markdown))
    with zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED) as archive:
        archive.writestr('[Content_Types].xml', CONTENT_TYPES)
        archive.writestr('_rels/.rels', ROOT_RELS)
        archive.writestr('word/_rels/document.xml.rels', DOC_RELS)
        archive.writestr('word/styles.xml', STYLES)
        archive.writestr('word/document.xml', document)

    print(f'{target}')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
