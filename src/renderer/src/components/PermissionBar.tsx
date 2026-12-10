import type { PermissionAsk } from '../api'
import { Icon } from './Icon'

const WHAT: Record<string, string> = {
  media: 'use your camera or microphone',
  geolocation: 'know your location',
  notifications: 'show notifications',
  midi: 'use MIDI devices',
  midiSysex: 'fully control MIDI devices',
  'display-capture': 'see your screen',
  hid: 'connect to HID devices',
  serial: 'connect to serial ports',
  usb: 'connect to USB devices',
  'idle-detection': 'know when you are idle',
  'speaker-selection': 'choose your speakers',
  'storage-access': 'use its cookies on other sites',
  'top-level-storage-access': 'use its cookies on other sites',
  'window-management': 'manage windows on your displays'
}

export default function PermissionBar({ ask, onDone }: { ask: PermissionAsk; onDone: (ok: boolean) => void }) {
  return (
    <div className="permbar">
      <Icon name="warn" />
      <span><b>{ask.origin.replace(/^https?:\/\//, '')}</b> wants to {WHAT[ask.permission] ?? ask.permission}.</span>
      <button className="btn" onClick={() => onDone(false)}>Block</button>
      <button className="btn primary" onClick={() => onDone(true)}>Allow</button>
    </div>
  )
}
