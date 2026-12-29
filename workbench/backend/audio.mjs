export function serveAudio(req, res, bytes, mime) {
  const headers = {
    "Content-Type": mime,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };
  const range = req.headers.range;
  const length = bytes.length;
  let start = 0,
    end = length - 1;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (match) {
      start = match[1]
        ? Number(match[1])
        : Math.max(0, length - Number(match[2]));
      if (match[1] && match[2]) end = Math.min(end, Number(match[2]));
    }
    if (!match || start > end || !Number.isSafeInteger(start)) {
      res.writeHead(416, { ...headers, "Content-Range": "bytes */" + length });
      return res.end();
    }
    headers["Content-Range"] = "bytes " + start + "-" + end + "/" + length;
  }
  res.writeHead(range ? 206 : 200, {
    ...headers,
    "Content-Length": end - start + 1,
  });
  res.end(req.method === "HEAD" ? undefined : bytes.subarray(start, end + 1));
}
