// Where the player can stand in the main menu, and what leads from one place to another.

export type GarageRoom = 'paint' | 'tune' | 'world' | 'image' | 'sound' | 'controls'
export type HomeView = 'station' | 'gps' | 'seat' | 'garage' | GarageRoom | 'shop'
/** What can be pressed in the scene. The stopwatch and the paper map start a game. */
export type SpotId = 'car' | 'garage' | 'shop' | 'race' | 'free' | GarageRoom

/** The way back of each place. */
export const parents: Record<HomeView, HomeView | null> = {
  station: null,
  gps: 'station',
  seat: 'gps',
  garage: 'station',
  shop: 'station',
  paint: 'garage',
  tune: 'garage',
  world: 'garage',
  image: 'garage',
  sound: 'garage',
  controls: 'garage',
}

export const garageRooms: Record<GarageRoom, { name: string; note: string }> = {
  paint: { name: 'Peinture', note: 'Couleurs et finition' },
  tune: { name: 'Mécanique', note: 'Pneus, moteur, châssis' },
  world: { name: 'Conditions', note: 'Météo, date, usure' },
  image: { name: 'Image', note: 'Qualité, dessin, végétation' },
  sound: { name: 'Son', note: 'Voiture et musique' },
  controls: { name: 'Commandes', note: 'Clavier et manette' },
}
export const isRoom = (view: HomeView): view is GarageRoom => view in garageRooms

/** What can be pressed from each place, in the order of the keyboard. */
export const spotsOf: Partial<Record<HomeView, SpotId[]>> = {
  station: ['car', 'garage', 'shop'],
  seat: ['race', 'free'],
  garage: Object.keys(garageRooms) as GarageRoom[],
}
