import io
import os
import sys
import zipfile
import xml.etree.ElementTree as ET

kind = sys.argv[1]
if sys.platform == "linux":
    import resource
    resource.setrlimit(resource.RLIMIT_AS, (384 << 20, 384 << 20))
    resource.setrlimit(resource.RLIMIT_CPU, (10, 10))
if kind == "pdf":
    os.execlp("pdftotext", "pdftotext", "-enc", "UTF-8", "-", "-")
if kind == "doc":
    os.execlp("antiword", "antiword", "-m", "UTF-8.txt", "-")
data = sys.stdin.buffer.read()
if kind == "txt":
    if data.startswith((b'\xff\xfe', b'\xfe\xff')):
        text = data.decode("utf-16")
    else:
        try:
            text = data.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = data.decode("gb18030")
    if "\x00" in text:
        raise ValueError("binary")
elif kind == "docx":
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        item = archive.getinfo("word/document.xml")
        if item.file_size > 16 << 20:
            raise ValueError("oversized XML")
        xml = archive.read(item).decode("utf-8-sig")
    if "<!DOCTYPE" in xml or "<!ENTITY" in xml:
        raise ValueError("unsupported XML")
    pieces = []
    for event, node in ET.iterparse(io.StringIO(xml), events=("end",)):
        tag = node.tag.rsplit("}", 1)[-1]
        if tag == "t":
            pieces.append(node.text or "")
        elif tag in ("p", "br", "tab"):
            pieces.append("\n" if tag != "tab" else "\t")
        node.clear()
    text = "".join(pieces)
else:
    raise ValueError(kind)
sys.stdout.buffer.write(text.encode("utf-8"))
