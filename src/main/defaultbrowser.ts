// Register Abyss with Windows as a web browser (per user, no admin) and open the
// Default apps page. Windows 10/11 only lets the user pick the default there.
import { app, shell } from 'electron'
import { execFile } from 'child_process'
import { promisify } from 'util'

const run = promisify(execFile)
const PROG = 'AbyssHTML'
const KEY = 'HKCU\\Software\\Clients\\StartMenuInternet\\Abyss'

async function reg(...args: string[]) {
  await run('reg.exe', args, { windowsHide: true })
}

export async function register(): Promise<void> {
  if (!app.isPackaged) throw new Error('Install Abyss first (the dev build can\'t be the default browser).')
  const exe = process.execPath
  const open = `"${exe}" "%1"`
  await reg('add', `HKCU\\Software\\Classes\\${PROG}`, '/ve', '/d', 'Abyss HTML Document', '/f')
  await reg('add', `HKCU\\Software\\Classes\\${PROG}`, '/v', 'URL Protocol', '/d', '', '/f')
  await reg('add', `HKCU\\Software\\Classes\\${PROG}\\DefaultIcon`, '/ve', '/d', `"${exe}",0`, '/f')
  await reg('add', `HKCU\\Software\\Classes\\${PROG}\\shell\\open\\command`, '/ve', '/d', open, '/f')
  await reg('add', KEY, '/ve', '/d', 'Abyss', '/f')
  await reg('add', `${KEY}\\DefaultIcon`, '/ve', '/d', `"${exe}",0`, '/f')
  await reg('add', `${KEY}\\shell\\open\\command`, '/ve', '/d', `"${exe}"`, '/f')
  await reg('add', `${KEY}\\Capabilities`, '/v', 'ApplicationName', '/d', 'Abyss', '/f')
  await reg('add', `${KEY}\\Capabilities`, '/v', 'ApplicationDescription', '/d', 'Fast, private, gamer-styled browser', '/f')
  await reg('add', `${KEY}\\Capabilities`, '/v', 'ApplicationIcon', '/d', `"${exe}",0`, '/f')
  for (const p of ['http', 'https']) await reg('add', `${KEY}\\Capabilities\\URLAssociations`, '/v', p, '/d', PROG, '/f')
  for (const e of ['.htm', '.html', '.xhtml', '.svg', '.pdf']) await reg('add', `${KEY}\\Capabilities\\FileAssociations`, '/v', e, '/d', PROG, '/f')
  await reg('add', 'HKCU\\Software\\RegisteredApplications', '/v', 'Abyss', '/d', 'Software\\Clients\\StartMenuInternet\\Abyss\\Capabilities', '/f')
}

export async function isDefault(): Promise<boolean> {
  try {
    const { stdout } = await run('reg.exe', ['query', 'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice', '/v', 'ProgId'], { windowsHide: true })
    return stdout.includes(PROG)
  } catch {
    return false
  }
}

export async function makeDefault(): Promise<void> {
  await register()
  // Opens Settings → Default apps → Abyss, where one click sets it for http/https/.html
  await shell.openExternal('ms-settings:defaultapps?registeredAppUser=Abyss')
}
