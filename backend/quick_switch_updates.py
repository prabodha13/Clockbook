"""Serve only approved ClockBook desktop release assets; never forward a GitHub token."""
import os
import re
import threading
import time
from urllib.parse import urlsplit

import httpx
from fastapi import HTTPException
from fastapi.responses import RedirectResponse, Response, StreamingResponse

API = "https://api.github.com"
TAG = re.compile(r"quick-switch-v(\d{1,5})\.(\d{1,5})\.(\d{1,9})\Z")
REPO = re.compile(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+\Z")
REPO_LOCK = threading.Lock()
_cache = {}
MAX_INSTALLER = 350 * 1024 * 1024
MAX_MANIFEST = 8192
ASSET_HOSTS = {"release-assets.githubusercontent.com", "objects.githubusercontent.com", "github-releases.githubusercontent.com"}


def configured():
    return bool(os.environ.get("CLOCKBOOK_QUICK_SWITCH_RELEASE_REPO", "").strip())


def _config():
    repo = os.environ.get("CLOCKBOOK_QUICK_SWITCH_RELEASE_REPO", "").strip()
    if not REPO.fullmatch(repo) or any(part in (".", "..") for part in repo.split("/")):
        raise HTTPException(404, "Desktop release unavailable")
    headers = {"Accept": "application/vnd.github+json", "User-Agent": "ClockBook-Desktop-Release", "X-GitHub-Api-Version": "2022-11-28"}
    token = os.environ.get("CLOCKBOOK_QUICK_SWITCH_RELEASE_READ_TOKEN", "").strip()
    if token:
        headers["Authorization"] = "Bearer " + token
    return repo, headers


def _select_release(releases):
    candidates = []
    for release in releases:
        if not isinstance(release, dict) or release.get("draft") or release.get("prerelease"):
            continue
        match = TAG.fullmatch(str(release.get("tag_name", "")))
        if not match:
            continue
        assets = {a.get("name"): a for a in release.get("assets", []) if isinstance(a, dict) and a.get("state") == "uploaded"}
        manifest = assets.get("quick-switch-update.json")
        binary = assets.get("ClockBookQuickSwitchSetup.exe")
        if not manifest or not binary:
            continue
        if not all(type(a.get("id")) is int and a["id"] > 0 and type(a.get("size")) is int and 0 < a["size"] <= limit for a, limit in ((manifest, MAX_MANIFEST), (binary, MAX_INSTALLER))):
            continue
        version = tuple(int(n) for n in match.groups())
        candidates.append((version, manifest["id"], binary["id"], binary["size"]))
    if not candidates:
        raise HTTPException(404, "Desktop release unavailable")
    return max(candidates)


def _release():
    repo, headers = _config()
    # Cache a single repository result to keep public installer checks inexpensive.
    with REPO_LOCK:
        hit = _cache.get(repo)
        if hit and time.monotonic() < hit[0]:
            return repo, headers, hit[1]
        try:
            with httpx.Client(timeout=8, follow_redirects=False) as client:
                result = client.get(f"{API}/repos/{repo}/releases", params={"per_page": 50}, headers=headers)
                if result.status_code != 200:
                    raise HTTPException(404, "Desktop release unavailable")
                release = _select_release(result.json())
        except HTTPException:
            raise
        except Exception:
            raise HTTPException(503, "Desktop release temporarily unavailable") from None
        _cache.clear()
        _cache[repo] = (time.monotonic()+300, release)
        return repo, headers, release


def _safe_redirect(url):
    try:
        parsed = urlsplit(url)
        return parsed.scheme == "https" and parsed.hostname in ASSET_HOSTS and parsed.username is None and parsed.password is None and parsed.port in (None, 443)
    except ValueError:
        return False


def _asset(repo, headers, asset_id):
    client = httpx.Client(timeout=httpx.Timeout(25, connect=8), follow_redirects=False)
    try:
        response = client.send(client.build_request("GET", f"{API}/repos/{repo}/releases/assets/{asset_id}", headers={**headers,"Accept":"application/octet-stream"}), stream=True)
        if response.status_code == 302:
            url = response.headers.get("location", "")
            if not _safe_redirect(url):
                raise HTTPException(503,"Desktop release temporarily unavailable")
            response.close()
            client.close()
            return url, None, None
        if response.status_code != 200 or "json" in response.headers.get("content-type", "").lower():
            raise HTTPException(503,"Desktop release temporarily unavailable")
        return None, client, response
    except Exception:
        client.close()
        raise HTTPException(503,"Desktop release temporarily unavailable") from None


def manifest_response():
    repo, headers, (_, manifest, _, _) = _release()
    url, client, response = _asset(repo, headers, manifest)
    try:
        if url:
            # New client, no Authorization header; the redirect is a short-lived download URL.
            client = httpx.Client(timeout=10, follow_redirects=False)
            response = client.send(client.build_request("GET", url), stream=True)
        if response.status_code != 200:
            raise ValueError()
        data = bytearray()
        for chunk in response.iter_bytes():
            data.extend(chunk)
            if len(data) > MAX_MANIFEST:
                raise ValueError()
        return Response(bytes(data),media_type="application/json",headers={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"})
    except Exception:
        raise HTTPException(503,"Desktop release temporarily unavailable") from None
    finally:
        if response is not None:
            response.close()
        if client is not None:
            client.close()


def installer_response(version=None, head=False):
    repo, headers, (latest, _, asset, size) = _release()
    if version is not None and version != ".".join(map(str,latest)):
        raise HTTPException(404, "Desktop release changed; retry")
    response_headers = {"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Content-Disposition":'attachment; filename="ClockBookQuickSwitchSetup.exe"'}
    if head:
        return Response(headers={**response_headers,"Content-Length":str(size)},media_type="application/octet-stream")
    url, client, response = _asset(repo,headers,asset)
    if url:
        return RedirectResponse(url,status_code=302,headers={"Cache-Control":"no-store"})
    def stream():
        total = 0
        try:
            for chunk in response.iter_bytes():
                total += len(chunk)
                if total > size:
                    break
                yield chunk
        finally:
            response.close()
            client.close()
    return StreamingResponse(stream(),media_type="application/octet-stream",headers={**response_headers,"Content-Length":str(size)})
