import base64
import ipaddress
import json
import os
import signal
import socket
import subprocess
import sys
import tempfile
import urllib.parse
import urllib.request

FFMPEG = os.environ["SOULSTAGE_FFMPEG"]
FFPROBE = os.environ["SOULSTAGE_FFPROBE"]
MB = 1024 * 1024
MAX_REMOTE = 128 * MB

def site(host, domain):
    return host == domain or host.endswith("." + domain)

def public_source(page, file):
    if os.environ.get("SOULSTAGE_YTDLP"):
        sys.path.insert(0, os.environ["SOULSTAGE_YTDLP"])
    import yt_dlp
    host = urllib.parse.urlsplit(page).hostname
    if host == "www.bilibili.com":
        domains = ("bilibili.com", "bilivideo.com", "bilivideo.cn", "biliapi.net", "hdslb.com")
    elif host == "www.youtube.com":
        domains = ("youtube.com", "googlevideo.com", "ytimg.com", "youtube-nocookie.com", "googleapis.com")
    elif host == "vimeo.com":
        domains = ("vimeo.com", "vimeocdn.com", "akamaized.net")
    else:
        raise ValueError("site")
    resolve = socket.getaddrinfo
    def public_dns(name, port, *args, **kwargs):
        if isinstance(name, bytes):
            name = name.decode("ascii")
        if not any(site(name, domain) for domain in domains) or str(port) not in ("80","443"):
            raise OSError("blocked destination")
        rows = resolve(name, port, *args, **kwargs)
        if any(not ipaddress.ip_address(row[-1][0]).is_global for row in rows):
            raise OSError("not public")
        return rows
    socket.getaddrinfo = public_dns
    opts = dict(quiet=True, no_warnings=True, cachedir=False, proxy="", noplaylist=True,
                socket_timeout=10, retries=0, extractor_retries=0, playlist_items="1",
                format="bv[height<=720][vcodec^=avc][protocol=https]/bv[height<=720][protocol=https]",
                allowed_extractors=["BiliBili","Youtube","Vimeo"])
    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(page, download=False)
    if info.get("_type")=="playlist":
        info=next(iter(info["entries"]))
    title=str(info.get("title") or "")[:150]
    if info.get("is_live") or info.get("has_drm") or info.get("acodec")!="none":
        raise ValueError("not silent video")


    if (info.get("filesize") or info.get("filesize_approx") or 0)>MAX_REMOTE:
        sources = [f for f in info.get("formats", [])
                   if f.get("acodec") == "none" and f.get("protocol") == "https"
                   and not f.get("has_drm") and (f.get("height") or 0) <= 720
                   and 0 < (f.get("filesize") or f.get("filesize_approx") or 0) <= MAX_REMOTE]
        if not sources:
            raise OverflowError
        info = max(sources, key=lambda f: (f.get("height") or 0, f.get("tbr") or 0))
    stream=urllib.parse.urlsplit(info["url"])
    if stream.scheme not in ("http","https") or stream.username or stream.password:
        raise ValueError("invalid stream")
    if (info.get("filesize") or 0)>MAX_REMOTE:
        raise OverflowError
    headers={k:v for k,v in info.get("http_headers",{}).items() if k.lower() in ("origin","user-agent","referer","accept")}
    if host=="www.bilibili.com":
        headers.setdefault("Referer",page)
        headers["Range"]="bytes=0-"
    req=urllib.request.Request(stream.geturl(),headers=headers)
    with urllib.request.urlopen(req,timeout=15) as data:
        if int(data.headers.get("Content-Length","0"))>MAX_REMOTE:
            raise OverflowError
        while chunk:=data.read(256*1024):
            if file.tell()+len(chunk)>MAX_REMOTE:
                raise OverflowError
            file.write(chunk)
    return title

def main():
    page,start=sys.argv[1],int(sys.argv[2])
    if not 0<=start<=86400:
        raise ValueError()
    with tempfile.TemporaryDirectory(dir=os.getcwd()) as work:
        src=os.path.join(work,"input")
        out=os.path.join(work,"clip.mp4")
        title=""
        with open(src,"wb") as f:
            if page:
                title=public_source(page,f)
            else:
                data=sys.stdin.buffer.read(32*MB+1)
                if len(data)>32*MB or data[4:8]!=b"ftyp":
                    raise ValueError()
                f.write(data)
        with open(src,"rb") as f:
            first=f.read(12)
        fmt="matroska" if first.startswith(b"\x1aE\xdf\xa3") else "mov"
        common=["-v","error","-protocol_whitelist","file","-f",fmt]
        meta=json.loads(subprocess.check_output([FFPROBE,*common,"-select_streams","v:0","-show_entries","stream=width,height,duration,codec_name:format=duration","-of","json",src],timeout=8))
        stream=meta["streams"][0]
        duration=float(stream.get("duration") or meta["format"]["duration"])
        if not duration>start or stream["width"]*stream["height"]>3840*2160:
            raise ValueError()
        seconds=min(90,duration-start)


        base = [FFMPEG, "-nostdin", "-y", *common, "-threads", "2",
                "-ss", str(start), "-i", src, "-t", str(seconds),
                "-map", "0:v:0", "-an", "-sn", "-dn", "-map_metadata", "-1"]
        if not start and fmt=="mov" and stream.get("codec_name")=="h264" and os.path.getsize(src)<24*MB:
            subprocess.run([*base, "-c:v", "copy", "-movflags", "+faststart", out], check=True,timeout=20)
        else:
            subprocess.run([
                *base, "-vf", "scale=960:960:force_original_aspect_ratio=decrease:force_divisible_by=2",
                "-pix_fmt", "yuv420p", "-c:v", "libx264", "-threads", "2",
                "-preset", "veryfast", "-crf", "24", "-maxrate", "1600k",
                "-bufsize", "3200k", "-movflags", "+faststart", out,
            ], check=True, timeout=55)
        length=os.path.getsize(out)
        if not 600<length<24*MB:
            raise ValueError()
        result={"duration":round(duration,2),"start":start,"end":round(start+seconds,2),"title":title}
        if len(sys.argv)>3 and sys.argv[3]=="preview":
            try:
                jpg=subprocess.check_output([FFMPEG,"-v","error","-nostdin","-threads","1","-ss",str(min(seconds/2,1)),"-i",out,"-frames:v","1","-vf","scale=320:200:force_original_aspect_ratio=decrease","-f","image2pipe","-c:v","mjpeg","-q:v","5","-"],timeout=6)
                if 0<len(jpg)<65536:
                    result["frame"]=base64.b64encode(jpg).decode("ascii")
            except (OSError,subprocess.SubprocessError):
                pass
        print(json.dumps(result),flush=True)
        with open(out,"rb") as f:
            sys.stdout.buffer.write(f.read())

if __name__=="__main__":
    def cancel(*_):
        raise SystemExit(1)
    signal.signal(signal.SIGTERM,cancel)
    try:
        main()
    except OverflowError:
        sys.exit(3)
    except Exception:
        sys.exit(2)
