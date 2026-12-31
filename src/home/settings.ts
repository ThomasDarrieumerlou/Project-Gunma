/** The petrol station of the main menu. Metres: x to the right, y up, z towards the road and the player. The front of the building is at `front`. */
export const homeSettings = {
  /** The hour never moves: the lamps are on, and the sky still has colours. */
  light: { hour: 17.55, date: '2026-10-15', site: { lat: 36.47, lon: 138.87 } },
  distance: 600,
  wind: 0.25,
  building: { front: -6, height: 4.1, wall: 0.2 },
  /** Its door is in the middle of `door`. */
  garage: { left: 1.6, right: 9.4, back: -15.5, door: { at: 5.4, width: 4.4, height: 3 } },
  shop: { left: -9, right: 1.6, back: -12, door: { at: -3.9, width: 2, height: 2.35 } },
  canopy: { left: -4.6, right: 5.8, front: 8.5, back: 0.6, height: 4.7 },
  /** `heading`: as in the game, 0 looks away from the player. */
  car: {
    outside: { x: 1.15, z: 4.2, heading: Math.PI + 0.62 },
    garage: { x: 4.1, z: -11.2, heading: Math.PI + 0.55 },
  },
  /** Of the car: how far its door opens, in radians. */
  doorAngle: 1.05,
  /** Seconds. */
  times: { walk: 1.7, sit: 1.5, turn: 0.95, shutter: 1.5, slide: 0.8, carDoor: 0.65, leave: 1.1 },
  /** How much faster everything goes once the player presses again. */
  hurry: 4,
  colors: { wall: 0xd9d6cc, inside: 0xb9b7ae, floor: 0x8b8d8c, roof: 0xe8e6df, band: 0x1f7a78, steel: 0x8f959a, dark: 0x202326, pump: 0xe2572a, wood: 0x9a7348, red: 0xb3261e, cream: 0xf6f4ec },
}
