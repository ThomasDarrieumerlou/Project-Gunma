/** Where the music of a station comes from. Another kind of source is a new type here and its player in Radio.ts. */
export type StationSource =
  | { type: 'youtube'; playlist: string; shuffle: boolean }
  /** The address of the stream of a web radio, in https. */
  | { type: 'live'; url: string }

export interface Station {
  id: string
  name: string
  genre: string
  source: StationSource
}

/** Every station of the car, in the order of the dial. No music is stored: YouTube or the web radio plays it. */
export const stations: readonly Station[] = [
  {
    id: 'eurobeat',
    name: 'Eurobeat FM',
    genre: 'BO Initial D',
    // "D Selection": 12 videos of the avex channel, the label of the soundtrack.
    source: { type: 'youtube', playlist: 'PLTDt3UqYIHsrv6yeLvZal1rKneUnmHo29', shuffle: true },
  },
  {
    id: 'jpop-sakura',
    name: 'J-Pop Sakura 懐かしい',
    genre: 'J-Pop des années 60 à 2000, en direct',
    // asia DREAM radio, https://asiadreamradio.com
    source: { type: 'live', url: 'https://quincy.torontocast.com:2070/stream.mp3' },
  },
]
