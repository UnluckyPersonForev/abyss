// Side apps: web apps that dock next to the page and keep running when their panel is closed.
export interface SideApp { id: string; name: string; url: string; host: string }

export const SIDE_APPS: SideApp[] = [
  { id: 'whatsapp', name: 'WhatsApp', url: 'https://web.whatsapp.com/', host: 'whatsapp.com' },
  { id: 'telegram', name: 'Telegram', url: 'https://web.telegram.org/a/', host: 'web.telegram.org' },
  { id: 'discord', name: 'Discord', url: 'https://discord.com/app', host: 'discord.com' },
  { id: 'messenger', name: 'Messenger', url: 'https://www.messenger.com/', host: 'www.messenger.com' },
  { id: 'spotify', name: 'Spotify', url: 'https://open.spotify.com/', host: 'open.spotify.com' },
  { id: 'ytmusic', name: 'YouTube Music', url: 'https://music.youtube.com/', host: 'music.youtube.com' },
  { id: 'twitch', name: 'Twitch', url: 'https://www.twitch.tv/', host: 'twitch.tv' },
  { id: 'chatgpt', name: 'ChatGPT', url: 'https://chatgpt.com/', host: 'chatgpt.com' },
  { id: 'claude', name: 'Claude', url: 'https://claude.ai/', host: 'claude.ai' }
]
