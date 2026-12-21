/**
 * Where each CMU Dining concept is on the map.
 *
 * CMU Dining publishes a concept ID, a free-text location, and a map pin that is accurate to the
 * building at best, so the Room has to be chosen by a person. Keys use the building code, floor
 * level, and room name instead of a room UUID, because UUIDs changed between floorplan
 * snapshots. Populate resolves each key against the current Room table and omits any eatery
 * whose key no longer resolves to exactly one Room.
 * Outdoor concepts without a Room store their configured coordinates directly.
 *
 * Evidence, in order of strength:
 * - alias: the floorplan Room has an alias naming the eatery.
 * - history: an older floorplan snapshot aliased the room, and the location text agrees.
 * - inferred: the only Dining room in that building and floor, or the reference dining API location.
 * - chosen: picked by a maintainer when no floorplan data could settle it.
 *
 * A new concept is not published until it is added here. Add its Room with the evidence,
 * or its outdoor coordinates if it has no Room.
 */
// CMU Dining publishes no menu links right now. These stand in until it does, and a link on the
// concept page takes precedence. Temporary: 113 exists so the menu button can be tested in the app.
export const eateryMenuUrls: ReadonlyMap<number, string> = new Map([
  [113, "https://www.aubonpain.com/Assets/Au-Bon-Pain-Menufull.Pdf"], // AU BON PAIN at SKIBO CAFE
]);

export type EateryTarget =
  | { buildingCode: string; floorLevel: string; room: string }
  | { outside: { latitude: number; longitude: number } };

const room = (buildingCode: string, floorLevel: string, name: string): EateryTarget => ({
  buildingCode,
  floorLevel,
  room: name,
});

export const eateryTargets: ReadonlyMap<number, EateryTarget> = new Map([
  [82, room("RES", "1", "121.2")], // TAHINI: alias
  [84, room("CFA", "1", "134A")], // ZEBRA LOUNGE: alias
  [92, room("POS", "A", "A36")], // THE EXCHANGE: alias
  [94, room("WEH", "5", "5000A")], // LA PRIMA ESPRESSO: alias
  [95, room("RES", "1", "120")], // DE FER at RESNIK: chosen
  [103, room("CUC", "1", "143")], // ENTROPY+: alias
  [108, room("CUC", "2", "202")], // SCHATZ DINING ROOM: alias
  [109, room("FBA", "1", "SM131")], // THE GRILL at SCOTTY'S: chosen
  [110, room("NSH", "3", "3403")], // HUNAN EXPRESS: alias
  [113, room("CUC", "2", "220")], // AU BON PAIN at SKIBO CAFE: alias (not Skibo Cafe, CUC 221)
  [114, room("RES", "1", "116C")], // TASTE OF INDIA: alias
  [115, room("GHC", "3", "3100")], // LA PRIMA - ROHR CAFE: alias
  [127, room("CUC", "2", "212")], // NOURISH: chosen
  [136, room("TEP", "2", "2007")], // MILLIE'S COFFEE 'N' CREAMERY: alias
  [138, room("CUC", "2", "233")], // OLA OLA: chosen (The Marketplace)
  [148, room("MI", "4", "401")], // MARKET C at STEPHANIE'S: alias
  [154, room("TEP", "2", "2016")], // TEPPER EATERY at ROHR COMMONS: alias
  [155, room("SC", "4", "4S101")], // WILD BLUE SUSHI: alias, Ruge Atrium (dining API says lower level)
  [173, room("TEP", "2", "2016")], // FORBES AVENUE SUBS: alias
  [174, room("CUC", "2", "231")], // REVOLUTION NOODLE: alias
  [178, room("RES", "1", "121.1")], // THE EDGE CAFE & MARKET: alias
  [179, room("TEP", "2", "2016")], // CAPITAL GRAINS: Rohr Commons Eatery, alias
  [180, room("FBA", "1", "SM130")], // SCOTTY'S MARKET BY SALEM'S: alias
  [186, room("SH", "1", "101A")], // REDHAWK COFFEE: inferred, only Dining room on the floor
  [188, room("MOR", "B", "B104")], // STACK'D UNDERGROUND: history
  [190, room("MOR", "B", "B104")], // STACK'D DESSERT BAR: history, same lower level space
  [191, room("HMC", "2", "201")], // SHAKE SMART: chosen
  [194, room("RES", "1", "116A")], // SWEET PLANTAIN: alias
  [201, room("FBA", "1", "SM131")], // SALEM'S HOT BAR: chosen
  [202, room("RES", "1", "111")], // FIRE AND STONE: chosen
  [204, room("HL", "1", "106")], // MAGGIE MURPH CAFE BY DE FER: alias (HL 110 is the De Fer counter)
  [206, { outside: { latitude: 40.442771849, longitude: -79.941477617 } }], // K-STATION: Legacy Plaza, no Room
  [207, room("CUC", "2", "233")], // PARRILLA DEL SOL: chosen (The Marketplace)
  [208, room("TEP", "2", "2016")], // MERCATO A MANO: chosen
  [209, room("CUC", "1", "140")], // YELLA'S: chosen
  [210, room("TEP", "2", "2016")], // BAROQUE TOAST: chosen
  [211, room("HBH", "A", "A108")], // MARKET C at HEINZ CAFE: inferred, dining API location
]);
