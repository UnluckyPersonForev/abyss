"""Test driver for a running Abyss (started with --remote-debugging-port=9335).
Never sends real OS input: UI is driven through CDP, the window is captured with PrintWindow.

  python tools/drive.py eval "<js in UI>"        evaluate in the browser UI (await allowed)
  python tools/drive.py call method [json args]   window.abyss.call(method, ...args)
  python tools/drive.py shot out.png              capture the whole Abyss window
  python tools/drive.py key Ctrl+K                dispatch a key to the UI via CDP
"""
import asyncio, ctypes, json, sys, urllib.request
from ctypes import wintypes

PORT = 9335


def ui_ws():
    targets = json.load(urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json/list"))
    for t in targets:
        if t["type"] == "page" and ("renderer/index.html" in t["url"] or "localhost:5173" in t["url"]):
            return t["webSocketDebuggerUrl"]
    raise SystemExit("UI target not found")


async def cdp(method, params=None, ws_url=None):
    import websockets
    async with websockets.connect(ws_url or ui_ws(), max_size=50_000_000) as ws:
        await ws.send(json.dumps({"id": 1, "method": method, "params": params or {}}))
        while True:
            m = json.loads(await ws.recv())
            if m.get("id") == 1:
                return m


async def evaluate(js):
    r = await cdp("Runtime.evaluate", {"expression": f"(async () => {{ {js} }})()", "awaitPromise": True, "returnByValue": True})
    res = r.get("result", {})
    if "exceptionDetails" in res:
        return "EXC: " + json.dumps(res["exceptionDetails"].get("exception", {}).get("description", res["exceptionDetails"]))[:800]
    return res.get("result", {}).get("value")


async def key(combo):
    parts = combo.split("+")
    k = parts[-1]
    mods = (2 if "Ctrl" in parts else 0) | (8 if "Shift" in parts else 0) | (1 if "Alt" in parts else 0)
    code = {"Escape": "Escape", "Enter": "Enter"}.get(k, "Key" + k.upper() if len(k) == 1 else k)
    vk = {"Escape": 27, "Enter": 13}.get(k, ord(k.upper()) if len(k) == 1 else 0)
    for t in ("rawKeyDown", "keyUp"):
        await cdp("Input.dispatchKeyEvent", {"type": t, "modifiers": mods, "key": k, "code": code, "windowsVirtualKeyCode": vk})


def test_pid():
    v = json.load(urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json/version"))
    r = asyncio.run(cdp("SystemInfo.getProcessInfo", ws_url=v["webSocketDebuggerUrl"]))
    for p in r["result"]["processInfo"]:
        if p["type"] == "browser":
            return p["id"]


def shot(path):
    from PIL import Image
    user32, gdi32 = ctypes.windll.user32, ctypes.windll.gdi32
    want = test_pid()
    user32.SetProcessDPIAware()
    found = []

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def cb(h, _):
        buf = ctypes.create_unicode_buffer(256)
        user32.GetWindowTextW(h, buf, 256)
        cls = ctypes.create_unicode_buffer(256)
        user32.GetClassNameW(h, cls, 256)
        pid = wintypes.DWORD()
        user32.GetWindowThreadProcessId(h, ctypes.byref(pid))
        if user32.IsWindowVisible(h) and buf.value.startswith("Abyss") and cls.value.startswith("Chrome_WidgetWin") and pid.value == want:
            found.append(h)
        return True

    user32.EnumWindows(cb, 0)
    if not found:
        raise SystemExit("Abyss window not found")
    h = found[0]
    r = wintypes.RECT()
    user32.GetWindowRect(h, ctypes.byref(r))
    w, hh = r.right - r.left, r.bottom - r.top
    hdc = user32.GetWindowDC(h)
    mdc = gdi32.CreateCompatibleDC(hdc)
    bmp = gdi32.CreateCompatibleBitmap(hdc, w, hh)
    gdi32.SelectObject(mdc, bmp)
    user32.PrintWindow(h, mdc, 2)  # PW_RENDERFULLCONTENT: works for GPU-composited windows
    class BMI(ctypes.Structure):
        _fields_ = [("biSize", wintypes.DWORD), ("biWidth", wintypes.LONG), ("biHeight", wintypes.LONG), ("biPlanes", wintypes.WORD),
                    ("biBitCount", wintypes.WORD), ("biCompression", wintypes.DWORD), ("biSizeImage", wintypes.DWORD),
                    ("x", wintypes.LONG), ("y", wintypes.LONG), ("c1", wintypes.DWORD), ("c2", wintypes.DWORD)]
    bmi = BMI(ctypes.sizeof(BMI), w, -hh, 1, 32, 0, 0, 0, 0, 0, 0)
    buf = ctypes.create_string_buffer(w * hh * 4)
    gdi32.GetDIBits(mdc, bmp, 0, hh, buf, ctypes.byref(bmi), 0)
    Image.frombuffer("RGBA", (w, hh), buf, "raw", "BGRA", 0, 1).convert("RGB").save(path)
    gdi32.DeleteObject(bmp); gdi32.DeleteDC(mdc); user32.ReleaseDC(h, hdc)
    print("saved", path, w, hh)


if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "eval":
        print(json.dumps(asyncio.run(evaluate(sys.argv[2])), indent=1)[:4000])
    elif cmd == "call":
        args = json.loads(sys.argv[3]) if len(sys.argv) > 3 else []
        js = f"return await window.abyss.call({json.dumps(sys.argv[2])}, ...{json.dumps(args)})"
        print(json.dumps(asyncio.run(evaluate(js)), indent=1)[:4000])
    elif cmd == "shot":
        shot(sys.argv[2])
    elif cmd == "key":
        asyncio.run(key(sys.argv[2]))
