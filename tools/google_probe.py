"""Reproduce Google's "This browser or app may not be secure" check with a made-up email.
Opens the sign-in page in a fresh Incognito tab, types a non-existent address, presses Next and
prints what Google answers. Nothing is signed in. Run against a test instance on port 9335.
Pass: "Couldn't find this account". Fail: "Couldn't sign you in / This browser or app may not be secure"."""
import asyncio, json, sys, urllib.request
sys.path.insert(0, 'tools')
import drive

URL = 'https://accounts.google.com/ServiceLogin?continue=https%3A%2F%2Fmyaccount.google.com%2F'
EMAIL = 'abyss.probe.nonexistent.84213@gmail.com'
NL = 'String.fromCharCode(10)'


def target():
    for t in json.load(urllib.request.urlopen('http://127.0.0.1:9335/json/list')):
        if 'accounts.google.com' in t['url'] and t['type'] == 'page':
            return t['webSocketDebuggerUrl']


async def js(ws, expr):
    r = await drive.cdp('Runtime.evaluate', {'expression': expr, 'returnByValue': True, 'awaitPromise': True}, ws_url=ws)
    return r.get('result', {}).get('result', {}).get('value')


async def main():
    await drive.evaluate("const s = await new Promise(r => { const off = window.abyss.on('state', x => { off(); r(x) }); window.abyss.call('init') }); for (const t of s.tabs) if (/google|clever/.test(t.url)) await window.abyss.call('close', t.id); return 1")
    await asyncio.sleep(1)
    if 'acct' in sys.argv:  # the user's path: ＋ ▾ → Add Google account
        await drive.evaluate("await window.abyss.call('addGoogleAccount'); return 1")
    else:
        await drive.evaluate(f"await window.abyss.call('newTab', {json.dumps(URL)}, 'incognito'); return 1")
    ws = None
    for _ in range(30):
        await asyncio.sleep(1)
        ws = target()
        if ws and await js(ws, "!!document.querySelector('#identifierId')"):
            break
    else:
        print('sign-in page did not load'); return
    await js(ws, "const i = document.querySelector('#identifierId'); i.focus(); i.select(); 1")
    await drive.cdp('Input.insertText', {'text': EMAIL}, ws_url=ws)
    await asyncio.sleep(1)
    await js(ws, "[...document.querySelectorAll('button')].find(b => /Next/.test(b.innerText)).click(); 1")
    await asyncio.sleep(9)
    ws = target() or ws
    print(await js(ws, f"location.pathname + ' | ' + document.body.innerText.split({NL}).join(' | ').slice(0, 220)"))
    print(await js(ws, "navigator.userAgent.slice(-28) + ' ' + JSON.stringify(navigator.userAgentData && navigator.userAgentData.brands)"))


asyncio.run(main())
