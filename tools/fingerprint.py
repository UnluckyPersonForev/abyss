"""Compare what a page can see in Abyss (port 9335) vs real Chrome (port 9336) on example.com."""
import asyncio, json, sys, urllib.request
sys.path.insert(0, 'tools')
import drive

PROBE = r"""(() => {
  const c = window.chrome;
  return JSON.stringify({
    chromeKeys: c ? Object.keys(c).sort() : null,
    chromeRuntime: !!(c && c.runtime), chromeApp: !!(c && c.app), csi: typeof (c && c.csi), loadTimes: typeof (c && c.loadTimes),
    plugins: navigator.plugins.length, mimeTypes: navigator.mimeTypes.length, pdfViewer: navigator.pdfViewerEnabled,
    webdriver: navigator.webdriver, languages: navigator.languages, platform: navigator.platform,
    vendor: navigator.vendor, hw: navigator.hardwareConcurrency, mem: navigator.deviceMemory,
    notif: typeof Notification !== 'undefined' ? Notification.permission : null,
    outer: [outerWidth, outerHeight], inner: [innerWidth, innerHeight],
    process: typeof process, require: typeof require, electronBridge: Object.keys(window).filter(k => /electron|abyss|ipc/i.test(k)),
    uaData: navigator.userAgentData ? navigator.userAgentData.brands.map(b => b.brand) : null,
    share: typeof navigator.share, credentials: typeof navigator.credentials, payment: typeof window.PaymentRequest,
    speech: typeof window.speechSynthesis, bluetooth: typeof navigator.bluetooth, usb: typeof navigator.usb, serial: typeof navigator.serial,
    hid: typeof navigator.hid, wakeLock: typeof navigator.wakeLock, contacts: typeof navigator.contacts, keyboard: typeof navigator.keyboard,
    gpu: typeof navigator.gpu, xr: typeof navigator.xr, presentation: typeof navigator.presentation, ink: typeof navigator.ink
  })
})()"""


def page(port, match):
    for t in json.load(urllib.request.urlopen(f'http://127.0.0.1:{port}/json/list')):
        if t['type'] == 'page' and match in t['url']:
            return t['webSocketDebuggerUrl']


async def run(port, match):
    r = await drive.cdp('Runtime.evaluate', {'expression': PROBE, 'returnByValue': True}, ws_url=page(port, match))
    return json.loads(r['result']['result']['value'])


a = asyncio.run(run(9335, 'example.com'))
b = asyncio.run(run(9336, 'example.com'))
for k in a:
    if a[k] != b[k]:
        print(f'{k:14} ABYSS={json.dumps(a[k])[:90]}\n{"":14} CHROME={json.dumps(b[k])[:90]}')
