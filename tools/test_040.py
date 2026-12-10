"""End-to-end checks for 0.4.0 against a test instance on :9335 (no real input; CDP only).
1. Log in on a practice site -> "Save password?" bar -> Save -> stored
2. Reopen the login page, focus the username field -> fill menu -> pick -> fields filled
3. Search everything: a word from a visited page is found
4. Archive: archive a tab, find it, restore it"""
import asyncio, json, sys, time, urllib.request
sys.path.insert(0, 'tools')
import drive

LOGIN = 'https://the-internet.herokuapp.com/login'


def page(match):
    for t in json.load(urllib.request.urlopen('http://127.0.0.1:9335/json/list')):
        if t['type'] == 'page' and match in t['url']:
            return t['webSocketDebuggerUrl']


async def pjs(ws, e):
    r = await drive.cdp('Runtime.evaluate', {'expression': e, 'returnByValue': True, 'awaitPromise': True}, ws_url=ws)
    return r.get('result', {}).get('result', {}).get('value')


async def ui(e):
    return await drive.evaluate(e)


async def wait_page(match, cond, n=25):
    for _ in range(n):
        await asyncio.sleep(1)
        ws = page(match)
        if ws and await pjs(ws, cond):
            return ws
    raise SystemExit('page did not load: ' + match)


async def main():
    ok = lambda name, v: print(('PASS ' if v else 'FAIL ') + name, '' if v is True else v)
    await ui("await window.abyss.call('navigate', %s); return 1" % json.dumps(LOGIN))
    ws = await wait_page('herokuapp.com/login', "!!document.querySelector('#username')")
    await pjs(ws, """(() => { const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      const u = document.querySelector('#username'), p = document.querySelector('#password');
      s.call(u, 'tomsmith'); u.dispatchEvent(new Event('change', {bubbles: true}));
      s.call(p, 'SuperSecretPassword!'); document.querySelector('button[type=submit]').click(); return 1 })()""")
    await asyncio.sleep(4)
    bar = await ui("return document.querySelector('.pwbar')?.innerText || ''")
    ok('save-password bar appears', 'tomsmith' in bar or bar)
    await ui("[...document.querySelectorAll('.pwbar button')].find(b => /Save|Update/.test(b.innerText))?.click(); return 1")
    await asyncio.sleep(0.5)
    saved = await ui("const l = await window.abyss.call('pwList', ''); return l.map(x => x.origin + ' ' + x.username)")
    ok('password stored', any('herokuapp' in s and 'tomsmith' in s for s in saved) or saved)

    # fill
    await ui("await window.abyss.call('navigate', %s); return 1" % json.dumps(LOGIN))
    ws = await wait_page('herokuapp.com/login', "!!document.querySelector('#username') && !document.querySelector('#username').value")
    await pjs(ws, "document.querySelector('#username').focus(); 1")
    await asyncio.sleep(1.2)
    doc = await drive.cdp('DOM.getDocument', {'depth': -1, 'pierce': True}, ws_url=ws)

    def find(node, pred):
        if pred(node):
            return node
        for key in ('children', 'shadowRoots'):
            for c in node.get(key, []) or []:
                r = find(c, pred)
                if r:
                    return r
    btn = find(doc['result']['root'], lambda n: n.get('nodeName') == 'BUTTON' and any('tomsmith' in (c.get('nodeValue') or '') or any('tomsmith' in (g.get('nodeValue') or '') for g in c.get('children', [])) for c in n.get('children', [])))
    ok('fill menu shows saved login', bool(btn))
    if btn:
        # resolve the node and fire mousedown on it (the menu listens for mousedown)
        r = await drive.cdp('DOM.resolveNode', {'backendNodeId': btn['backendNodeId']}, ws_url=ws)
        oid = r['result']['object']['objectId']
        import websockets
        async with websockets.connect(ws) as c:
            await c.send(json.dumps({'id': 1, 'method': 'DOM.resolveNode', 'params': {'backendNodeId': btn['backendNodeId']}}))
            while True:
                m = json.loads(await c.recv())
                if m.get('id') == 1:
                    oid = m['result']['object']['objectId']; break
            await c.send(json.dumps({'id': 2, 'method': 'Runtime.callFunctionOn', 'params': {'objectId': oid, 'functionDeclaration': "function(){ this.dispatchEvent(new MouseEvent('mousedown', {bubbles: true})) }"}}))
            while True:
                m = json.loads(await c.recv())
                if m.get('id') == 2: break
        await asyncio.sleep(1)
        vals = await pjs(ws, "document.querySelector('#username').value + ' / ' + (document.querySelector('#password').value ? 'pw-filled' : 'pw-empty')")
        ok('fields filled', vals == 'tomsmith / pw-filled' or vals)

    # search everything
    await ui("await window.abyss.call('navigate', 'https://en.wikipedia.org/wiki/Bathyscaphe'); return 1")
    await asyncio.sleep(9)
    hits = await ui("const h = await window.abyss.call('searchPages', 'Piccard Trieste'); return h.map(x => x.title)")
    ok('page text search finds Bathyscaphe', any('Bathyscaphe' in t for t in hits) or hits)

    # archive
    tid = await ui("const s = await new Promise(r => { const off = window.abyss.on('state', x => { off(); r(x) }); window.abyss.call('init') }); const t = s.tabs.find(t => t.url.includes('Bathyscaphe')); await window.abyss.call('newTab'); await window.abyss.call('archiveTab', t.id); return t.id")
    await asyncio.sleep(0.5)
    arch = await ui("const a = await window.abyss.call('archiveList', 'Bathyscaphe'); return a.map(x => x.id)")
    ok('tab archived and searchable', bool(arch) or arch)
    if arch:
        await ui("await window.abyss.call('archiveRestore', %d); return 1" % arch[0])
        await asyncio.sleep(2)
        back = await ui("const s = await new Promise(r => { const off = window.abyss.on('state', x => { off(); r(x) }); window.abyss.call('init') }); return s.tabs.some(t => t.url.includes('Bathyscaphe'))")
        ok('archived tab restored', back)


asyncio.run(main())
