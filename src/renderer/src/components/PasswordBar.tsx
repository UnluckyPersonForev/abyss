import { call } from '../api'
import { sfx } from '../sounds'
import { Icon } from './Icon'

export interface PwOffer { id: number; origin: string; username: string; kind: 'new' | 'update'; tabId: number }

export default function PasswordBar({ offer, onDone }: { offer: PwOffer; onDone: () => void }) {
  const site = offer.origin.replace(/^https?:\/\//, '')
  const reply = (a: 'save' | 'never' | 'later') => { if (a === 'save') sfx.on(); call('pwOfferReply', offer.id, a); onDone() }
  return (
    <div className="permbar pwbar">
      <Icon name="key" />
      <span>
        {offer.kind === 'update' ? 'Update the saved password for ' : 'Save password for '}
        <b>{offer.username || 'this login'}</b> on <b>{site}</b>?
      </span>
      {offer.kind === 'new' && <button className="btn subtle-btn" onClick={() => reply('never')}>Never for this site</button>}
      <button className="btn" onClick={() => reply('later')}>Not now</button>
      <button className="btn primary" onClick={() => reply('save')}>{offer.kind === 'update' ? 'Update' : 'Save'}</button>
    </div>
  )
}
