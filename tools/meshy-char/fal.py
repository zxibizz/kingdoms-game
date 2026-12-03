# /// script
# requires-python = ">=3.11"
# dependencies = ["httpx"]
# ///
"""Run a fal.ai endpoint through its queue and download every file it returns.

uv run fal.py <endpoint> '<json args>' --out DIR [--img KEY=path ...]
--img image_urls=a.png --img image_urls=b.png  -> list; --img image_url=a.png -> single value.
Local files go as data URIs. Key: ~/.config/fal/key.
"""
import argparse, base64, json, mimetypes, pathlib, sys, time
import httpx

KEY = (pathlib.Path.home() / '.config/fal/key').read_text().strip()
H = {'Authorization': f'Key {KEY}'}
LIST_KEYS = {'image_urls'}


def data_uri(p: str) -> str:
    if p.startswith('http'):
        return p
    mt = mimetypes.guess_type(p)[0] or 'application/octet-stream'
    return f'data:{mt};base64,' + base64.b64encode(pathlib.Path(p).read_bytes()).decode()


def files_in(obj, acc):
    if isinstance(obj, dict):
        if isinstance(obj.get('url'), str) and obj['url'].startswith('http'):
            acc.append(obj)
        for v in obj.values():
            files_in(v, acc)
    elif isinstance(obj, list):
        for v in obj:
            files_in(v, acc)
    return acc


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('endpoint'); ap.add_argument('args')
    ap.add_argument('--img', action='append', default=[]); ap.add_argument('--out', required=True)
    ap.add_argument('--timeout', type=int, default=900)
    a = ap.parse_args()
    args = json.loads(a.args)
    for kv in a.img:
        k, p = kv.split('=', 1)
        if k in LIST_KEYS:
            args.setdefault(k, []).append(data_uri(p))
        else:
            args[k] = data_uri(p)
    out = pathlib.Path(a.out); out.mkdir(parents=True, exist_ok=True)
    with httpx.Client(headers=H, timeout=120) as c:
        r = c.post(f'https://queue.fal.run/{a.endpoint}', json=args); r.raise_for_status()
        q = r.json(); t0 = time.time()
        while True:
            s = c.get(q['status_url']).json()
            if s.get('status') == 'COMPLETED':
                break
            if time.time() - t0 > a.timeout:
                sys.exit(f'timeout, request {q["request_id"]}')
            time.sleep(3)
        res = c.get(q['response_url'])
        if res.status_code >= 400:
            sys.exit(f'error {res.status_code}: {res.text[:800]}')
        res = res.json()
        (out / 'response.json').write_text(json.dumps(res, indent=1, ensure_ascii=False))
        for i, f in enumerate(files_in(res, [])):
            name = f.get('file_name') or pathlib.Path(httpx.URL(f['url']).path).name or f'file{i}'
            dst = out / f'{i:02d}-{name}'
            dst.write_bytes(httpx.get(f['url'], timeout=300, follow_redirects=True).content)
            print(dst, dst.stat().st_size)
        print(f'done in {time.time() - t0:.0f}s, request {q["request_id"]}')


main()
