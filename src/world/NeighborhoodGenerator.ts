import type {
  BiomePatch,
  Building,
  BuildingKind,
  BushProp,
  Container,
  ContainerLootItem,
  ContainerLootKind,
  Door,
  ExtractionZone,
  PlagueHeart,
  Rect,
  RoadPath,
  RockProp,
  StreetLamp,
  TreeProp,
  VantagePoint,
  VehicleProp,
  WaterBody,
} from '../types/game';
import {
  isPointInWater,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  type WorldData,
} from './TileMap';

interface DoorOpening {
  side: 'north' | 'south' | 'east' | 'west';
  offset: number;
  width: number;
}

interface BuildingSpec {
  id: string;
  name: string;
  kind: BuildingKind;
  x: number;
  y: number;
  w: number;
  h: number;
  floorColor: string;
  roofColor: string;
  roofLabel: string;
  doors: DoorOpening[];
}

function createBuildingWallsAndDoors(
  spec: BuildingSpec,
  wallT = 16,
): { walls: Rect[]; doors: Door[] } {
  const walls: Rect[] = [];
  const doors: Door[] = [];
  const { x, y, w, h, id } = spec;

  const sideMap: Record<DoorOpening['side'], DoorOpening[]> = {
    north: [],
    south: [],
    east: [],
    west: [],
  };
  for (const d of spec.doors) sideMap[d.side].push(d);

  for (const side of ['north', 'south'] as const) {
    const wy = side === 'north' ? y : y + h - wallT;
    const list = sideMap[side].slice().sort((a, b) => a.offset - b.offset);
    let cursor = x;
    for (let i = 0; i < list.length; i++) {
      const gapStart = x + list[i].offset;
      const gapW = list[i].width;
      if (gapStart > cursor) {
        walls.push({ x: cursor, y: wy, w: gapStart - cursor, h: wallT });
      }
      const rect: Rect = { x: gapStart, y: wy + 3, w: gapW, h: wallT - 6 };
      doors.push({
        id: `${id}_${side}_${i}`,
        buildingId: id,
        rect,
        closedRect: { ...rect },
        isOpen: false,
        openProgress: 0,
        hp: 75,
        maxHp: 75,
        broken: false,
        vertical: false,
      });
      cursor = gapStart + gapW;
    }
    if (cursor < x + w) {
      walls.push({ x: cursor, y: wy, w: x + w - cursor, h: wallT });
    }
  }

  for (const side of ['west', 'east'] as const) {
    const wx = side === 'west' ? x : x + w - wallT;
    const list = sideMap[side].slice().sort((a, b) => a.offset - b.offset);
    let cursor = y + wallT;
    const end = y + h - wallT;
    for (let i = 0; i < list.length; i++) {
      const gapStart = y + list[i].offset;
      const gapW = list[i].width;
      if (gapStart > cursor) {
        walls.push({ x: wx, y: cursor, w: wallT, h: gapStart - cursor });
      }
      const rect: Rect = { x: wx + 3, y: gapStart, w: wallT - 6, h: gapW };
      doors.push({
        id: `${id}_${side}_${i}`,
        buildingId: id,
        rect,
        closedRect: { ...rect },
        isOpen: false,
        openProgress: 0,
        hp: 75,
        maxHp: 75,
        broken: false,
        vertical: true,
      });
      cursor = gapStart + gapW;
    }
    if (cursor < end) {
      walls.push({ x: wx, y: cursor, w: wallT, h: end - cursor });
    }
  }

  return { walls, doors };
}

function makeContainer(
  id: string,
  buildingId: string,
  label: string,
  x: number,
  y: number,
  lootKind: ContainerLootKind,
  items: ContainerLootItem[],
  w = 34,
  h = 26,
): Container {
  return {
    id,
    buildingId,
    label,
    pos: { x, y },
    size: { x: w, y: h },
    lootKind,
    searched: false,
    searchProgress: 0,
    crashed: false,
    items,
  };
}

function makeRng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s * 1664525 + 1013904223) | 0;
    return (s >>> 0) / 4294967296;
  };
}

function pointInRect(x: number, y: number, r: Rect, pad = 0): boolean {
  return (
    x >= r.x - pad &&
    x <= r.x + r.w + pad &&
    y >= r.y - pad &&
    y <= r.y + r.h + pad
  );
}

export function generateNeighborhood(): WorldData {
  // 1. 7 Organic Biome Regions across 9600 x 7200
  const biomePatches: BiomePatch[] = [
    // NW Pinewood Forest & Ranger Woods
    {
      name: 'Pinewood Forest',
      kind: 'forest',
      x: 1550,
      y: 1200,
      rx: 1850,
      ry: 1350,
      rot: -0.18,
      color: '#253420',
      accentColor: '#1e2b1a',
    },
    {
      name: 'Cedar Ridge',
      kind: 'forest',
      x: 3750,
      y: 780,
      rx: 1050,
      ry: 820,
      rot: 0.22,
      color: '#2a3822',
      accentColor: '#364429',
    },
    // West-Central Oakwood Suburbs
    {
      name: 'Oakwood Suburbs',
      kind: 'suburb',
      x: 2050,
      y: 3350,
      rx: 1950,
      ry: 1300,
      rot: 0.08,
      color: '#38462c',
      accentColor: '#415035',
    },
    // SW Miller Farmland & Silos
    {
      name: 'Miller Farmland',
      kind: 'farmland',
      x: 2000,
      y: 5750,
      rx: 2050,
      ry: 1380,
      rot: -0.12,
      color: '#4b4728',
      accentColor: '#61562d',
    },
    // NE Industrial Rail Yard & Old Mill
    {
      name: 'Industrial Rail Yard',
      kind: 'industrial',
      x: 7350,
      y: 1550,
      rx: 2250,
      ry: 1650,
      rot: 0.14,
      color: '#343638',
      accentColor: '#443f38',
    },
    // South-Central Flooded Marsh & Boardwalks
    {
      name: 'Deadfall Marsh',
      kind: 'marsh',
      x: 5900,
      y: 5150,
      rx: 1500,
      ry: 1450,
      rot: -0.25,
      color: '#26382c',
      accentColor: '#2d4537',
    },
    // SE Military Quarantine & Southport Harbor
    {
      name: 'Military Quarantine & Harbor',
      kind: 'quarantine',
      x: 8200,
      y: 5550,
      rx: 1750,
      ry: 1700,
      rot: 0.12,
      color: '#393d37',
      accentColor: '#474b42',
    },
  ];

  // 2. Winding Deadfall River + Marsh Ponds + Bridges
  const waterBodies: WaterBody[] = [
    {
      id: 'deadfall_river',
      kind: 'river',
      width: 175,
      points: [
        { x: 4680, y: -120 },
        { x: 4760, y: 700 },
        { x: 4920, y: 1380 },
        { x: 4640, y: 2150 },
        { x: 4560, y: 2850 },
        { x: 4950, y: 3420 },
        { x: 5280, y: 4120 },
        { x: 5040, y: 4880 },
        { x: 4700, y: 5520 },
        { x: 4520, y: 6350 },
        { x: 4780, y: 7340 },
      ],
    },
    // Marsh Ponds (South-Central Marsh)
    { id: 'marsh_pond_1', kind: 'pond', points: [{ x: 5750, y: 4720 }, { x: 185, y: 135 }], width: 185 },
    { id: 'marsh_pond_2', kind: 'pond', points: [{ x: 6420, y: 5360 }, { x: 215, y: 150 }], width: 215 },
    { id: 'marsh_pond_3', kind: 'pond', points: [{ x: 5560, y: 5980 }, { x: 170, y: 125 }], width: 170 },
    // Southport Harbor Edge Water
    { id: 'harbor_basin', kind: 'pond', points: [{ x: 9420, y: 7020 }, { x: 420, y: 260 }], width: 420 },
  ];

  const bridges: Rect[] = [
    { x: 4720, y: 1320, w: 400, h: 120 }, // North Timber Bridge
    { x: 4740, y: 3350, w: 420, h: 140 }, // Central Highway Bridge
    { x: 4500, y: 5460, w: 400, h: 120 }, // South Drawbridge
    // Marsh boardwalk bridge over Pond 2 edge
    { x: 6020, y: 5150, w: 320, h: 72 },
  ];

  // 3. Organic Curved Roads, Dirt Trails, Rail Lines & Boardwalks
  const roadPaths: RoadPath[] = [
    // Main Valley Highway crossing Central Bridge (W -> E -> SE Quarantine)
    {
      kind: 'highway',
      width: 140,
      points: [
        { x: 180, y: 2980 },
        { x: 1420, y: 2880 },
        { x: 2850, y: 3180 },
        { x: 4180, y: 3410 },
        { x: 4950, y: 3420 },
        { x: 5980, y: 3440 },
        { x: 7050, y: 3820 },
        { x: 7980, y: 4950 },
        { x: 8740, y: 6320 },
      ],
    },
    // Northern Highway crossing North Timber Bridge (NW Ranger -> Cedar -> NE Rail Yard)
    {
      kind: 'highway',
      width: 120,
      points: [
        { x: 420, y: 740 },
        { x: 1620, y: 1020 },
        { x: 3100, y: 1080 },
        { x: 4250, y: 1340 },
        { x: 4920, y: 1380 },
        { x: 5950, y: 1460 },
        { x: 7450, y: 1460 },
        { x: 8920, y: 1750 },
      ],
    },
    // West North-South Avenue connecting Pinewood -> Oakwood -> Miller Farm
    {
      kind: 'street',
      width: 112,
      points: [
        { x: 960, y: 380 },
        { x: 1080, y: 1850 },
        { x: 1140, y: 3150 },
        { x: 1280, y: 4650 },
        { x: 1580, y: 6180 },
      ],
    },
    // Southern Farm-to-Marsh Highway crossing South Drawbridge
    {
      kind: 'dirt',
      width: 96,
      points: [
        { x: 540, y: 5620 },
        { x: 2050, y: 5520 },
        { x: 3550, y: 5640 },
        { x: 4700, y: 5520 },
        { x: 5850, y: 5250 },
        { x: 6950, y: 5360 },
        { x: 8220, y: 5720 },
      ],
    },
    // Forest Logging Dirt Trail
    {
      kind: 'dirt',
      width: 68,
      points: [
        { x: 520, y: 560 },
        { x: 1260, y: 1460 },
        { x: 2280, y: 720 },
        { x: 3320, y: 1780 },
      ],
    },
    // NE Rail Freight Line into SE Military Depot
    {
      kind: 'rail',
      width: 58,
      points: [
        { x: 6180, y: 120 },
        { x: 6940, y: 1120 },
        { x: 7860, y: 2180 },
        { x: 8480, y: 3680 },
        { x: 8560, y: 5420 },
      ],
    },
    // Flooded Marsh Wooden Boardwalk
    {
      kind: 'boardwalk',
      width: 54,
      points: [
        { x: 5280, y: 4680 },
        { x: 5760, y: 5140 },
        { x: 6350, y: 5180 },
        { x: 6920, y: 4860 },
      ],
    },
  ];

  // Minimal clean plaza pads & parking lots under major compounds
  const roads: Rect[] = [];
  const sidewalks: Rect[] = [];
  const parkingLots: Rect[] = [
    { x: 640, y: 2380, w: 340, h: 200 },
    { x: 2420, y: 3180, w: 340, h: 220 },
    { x: 6480, y: 1220, w: 460, h: 260 },
    { x: 8160, y: 6180, w: 940, h: 720 }, // Southport Evac Apron & Helipad Tarmac
  ];

  // 4. 28 Distinct Buildings Across All 7 Biomes
  const specs: BuildingSpec[] = [
    // --- NW PINEWOOD FOREST & RANGER CAMP ---
    {
      id: 'start_safehouse',
      name: 'Timberline Ranger Station',
      kind: 'start',
      x: 340,
      y: 360,
      w: 360,
      h: 260,
      floorColor: '#3a3026',
      roofColor: '#2c3d31',
      roofLabel: 'TIMBERLINE RANGER STATION — START',
      doors: [
        { side: 'south', offset: 150, width: 68 },
        { side: 'east', offset: 100, width: 64 },
      ],
    },
    {
      id: 'pine_cabin_west',
      name: "Trapper's Cabin",
      kind: 'cabin',
      x: 1120,
      y: 540,
      w: 300,
      h: 240,
      floorColor: '#423326',
      roofColor: '#3a2d22',
      roofLabel: "TRAPPER'S CABIN",
      doors: [
        { side: 'south', offset: 115, width: 62 },
        { side: 'west', offset: 90, width: 60 },
      ],
    },
    {
      id: 'pine_hunting_lodge',
      name: 'Pinecrest Hunting Lodge',
      kind: 'house',
      x: 1760,
      y: 1280,
      w: 420,
      h: 320,
      floorColor: '#3d3127',
      roofColor: '#3f3028',
      roofLabel: 'PINECREST LODGE',
      doors: [
        { side: 'north', offset: 170, width: 68 },
        { side: 'west', offset: 125, width: 62 },
        { side: 'east', offset: 125, width: 62 },
      ],
    },
    {
      id: 'cedar_ranger_outpost',
      name: 'Cedar Ridge Store',
      kind: 'grocery',
      x: 3420,
      y: 660,
      w: 380,
      h: 300,
      floorColor: '#363c3e',
      roofColor: '#2d3f44',
      roofLabel: 'CEDAR RIDGE GENERAL',
      doors: [
        { side: 'south', offset: 155, width: 66 },
        { side: 'east', offset: 115, width: 62 },
      ],
    },
    {
      id: 'cedar_gas_station',
      name: 'Bridgehead Fuel & Bait',
      kind: 'gas',
      x: 4040,
      y: 1460,
      w: 340,
      h: 260,
      floorColor: '#383834',
      roofColor: '#4c322a',
      roofLabel: 'BRIDGEHEAD FUEL',
      doors: [
        { side: 'north', offset: 135, width: 66 },
        { side: 'east', offset: 95, width: 60 },
      ],
    },

    // --- WEST-CENTRAL OAKWOOD SUBURBS ---
    {
      id: 'valley_mart',
      name: 'Oakwood Valley Mart',
      kind: 'grocery',
      x: 580,
      y: 2590,
      w: 440,
      h: 340,
      floorColor: '#353b40',
      roofColor: '#2c3d46',
      roofLabel: 'VALLEY MART',
      doors: [
        { side: 'north', offset: 185, width: 70 },
        { side: 'south', offset: 185, width: 70 },
        { side: 'east', offset: 135, width: 64 },
      ],
    },
    {
      id: 'oakwood_house_n',
      name: '112 Elm Street',
      kind: 'house',
      x: 1340,
      y: 2360,
      w: 360,
      h: 300,
      floorColor: '#3b3228',
      roofColor: '#41352d',
      roofLabel: 'ELM ST HOUSE',
      doors: [
        { side: 'south', offset: 145, width: 64 },
        { side: 'west', offset: 115, width: 60 },
      ],
    },
    {
      id: 'pine_clinic',
      name: 'Oakwood Medical Clinic',
      kind: 'clinic',
      x: 2380,
      y: 2680,
      w: 420,
      h: 340,
      floorColor: '#3b4548',
      roofColor: '#2d474f',
      roofLabel: 'OAKWOOD CLINIC',
      doors: [
        { side: 'south', offset: 175, width: 70 },
        { side: 'west', offset: 135, width: 64 },
      ],
    },
    {
      id: 'maple_residence',
      name: 'Maple Cul-de-Sac Home',
      kind: 'house',
      x: 2780,
      y: 3460,
      w: 380,
      h: 320,
      floorColor: '#3b3228',
      roofColor: '#3c312b',
      roofLabel: 'MAPLE RESIDENCE',
      doors: [
        { side: 'north', offset: 155, width: 64 },
        { side: 'west', offset: 125, width: 62 },
      ],
    },
    {
      id: 'oakwood_hardware',
      name: "Brenner's Hardware",
      kind: 'hardware',
      x: 1620,
      y: 3480,
      w: 360,
      h: 320,
      floorColor: '#383531',
      roofColor: '#4c3a28',
      roofLabel: "BRENNER'S HARDWARE",
      doors: [
        { side: 'north', offset: 145, width: 68 },
        { side: 'east', offset: 125, width: 62 },
      ],
    },
    {
      id: 'suburb_sheriff',
      name: 'Westgate Sheriff Precinct',
      kind: 'police',
      x: 3480,
      y: 2920,
      w: 400,
      h: 340,
      floorColor: '#343942',
      roofColor: '#253142',
      roofLabel: 'WESTGATE PRECINCT',
      doors: [
        { side: 'south', offset: 165, width: 68 },
        { side: 'west', offset: 135, width: 64 },
      ],
    },

    // --- SW MILLER FARMLAND & SILOS ---
    {
      id: 'miller_farmhouse',
      name: 'Miller Farmhouse',
      kind: 'house',
      x: 1420,
      y: 5040,
      w: 380,
      h: 300,
      floorColor: '#423528',
      roofColor: '#4b3b2c',
      roofLabel: 'MILLER FARMHOUSE',
      doors: [
        { side: 'south', offset: 155, width: 66 },
        { side: 'east', offset: 115, width: 60 },
      ],
    },
    {
      id: 'miller_red_barn',
      name: 'Redcrest Cattle Barn',
      kind: 'farm',
      x: 2180,
      y: 5120,
      w: 520,
      h: 360,
      floorColor: '#443525',
      roofColor: '#692a24',
      roofLabel: 'REDCREST BARN',
      doors: [
        { side: 'south', offset: 220, width: 84 },
        { side: 'west', offset: 145, width: 68 },
        { side: 'east', offset: 145, width: 68 },
      ],
    },
    {
      id: 'tractor_workshop',
      name: 'Tractor & Feed Shed',
      kind: 'hardware',
      x: 920,
      y: 5860,
      w: 360,
      h: 280,
      floorColor: '#393732',
      roofColor: '#4d4129',
      roofLabel: 'TRACTOR SHED',
      doors: [
        { side: 'north', offset: 145, width: 68 },
        { side: 'east', offset: 110, width: 62 },
      ],
    },
    {
      id: 'southside_diner',
      name: 'Route 9 Farm Diner',
      kind: 'grocery',
      x: 2840,
      y: 5880,
      w: 400,
      h: 300,
      floorColor: '#363b3e',
      roofColor: '#52342c',
      roofLabel: 'ROUTE 9 DINER',
      doors: [
        { side: 'north', offset: 165, width: 68 },
        { side: 'east', offset: 115, width: 62 },
      ],
    },
    {
      id: 'farm_clinic_chapel',
      name: 'St. Jude Aid Chapel',
      kind: 'clinic',
      x: 3480,
      y: 6160,
      w: 380,
      h: 320,
      floorColor: '#3b4447',
      roofColor: '#37484f',
      roofLabel: 'ST. JUDE AID POST',
      doors: [
        { side: 'north', offset: 155, width: 66 },
        { side: 'west', offset: 125, width: 62 },
      ],
    },

    // --- NE INDUSTRIAL RAIL YARD & OLD MILL ---
    {
      id: 'old_timber_mill',
      name: 'Deadfall Saw & Lumber Mill',
      kind: 'mill',
      x: 5620,
      y: 860,
      w: 500,
      h: 360,
      floorColor: '#3e352b',
      roofColor: '#493c2e',
      roofLabel: 'DEADFALL LUMBER MILL',
      doors: [
        { side: 'south', offset: 210, width: 78 },
        { side: 'east', offset: 145, width: 68 },
      ],
    },
    {
      id: 'railyard_depot',
      name: 'Northline Freight Depot',
      kind: 'warehouse',
      x: 6640,
      y: 640,
      w: 560,
      h: 380,
      floorColor: '#33363a',
      roofColor: '#3d4147',
      roofLabel: 'FREIGHT DEPOT',
      doors: [
        { side: 'south', offset: 240, width: 82 },
        { side: 'west', offset: 155, width: 68 },
      ],
    },
    {
      id: 'guard_arsenal',
      name: 'Rail Yard Guard Post',
      kind: 'police',
      x: 6540,
      y: 1620,
      w: 380,
      h: 300,
      floorColor: '#333a42',
      roofColor: '#283648',
      roofLabel: 'GUARD ARMORY',
      doors: [
        { side: 'north', offset: 155, width: 68 },
        { side: 'east', offset: 115, width: 64 },
      ],
    },
    {
      id: 'foundry_plant',
      name: 'Ironworks Foundry',
      kind: 'warehouse',
      x: 7840,
      y: 1140,
      w: 580,
      h: 440,
      floorColor: '#323438',
      roofColor: '#453632',
      roofLabel: 'IRONWORKS FOUNDRY',
      doors: [
        { side: 'west', offset: 185, width: 74 },
        { side: 'south', offset: 250, width: 82 },
      ],
    },
    {
      id: 'railyard_warehouse_e',
      name: 'Boxcar Repair Hangar',
      kind: 'warehouse',
      x: 8420,
      y: 2380,
      w: 520,
      h: 380,
      floorColor: '#34373b',
      roofColor: '#3a424a',
      roofLabel: 'REPAIR HANGAR',
      doors: [
        { side: 'west', offset: 155, width: 70 },
        { side: 'south', offset: 220, width: 78 },
      ],
    },

    // --- SOUTH-CENTRAL FLOODED MARSH & BOARDWALKS ---
    {
      id: 'marsh_clinic_outpost',
      name: 'Riverside Triage Tent',
      kind: 'military',
      x: 6180,
      y: 3820,
      w: 380,
      h: 280,
      floorColor: '#38413a',
      roofColor: '#344738',
      roofLabel: 'TRIAGE OUTPOST',
      doors: [
        { side: 'south', offset: 155, width: 66 },
        { side: 'west', offset: 105, width: 62 },
      ],
    },
    {
      id: 'marsh_bait_shack',
      name: 'Bayou Stilt Shack',
      kind: 'cabin',
      x: 5280,
      y: 4420,
      w: 300,
      h: 240,
      floorColor: '#42362a',
      roofColor: '#3a4232',
      roofLabel: 'STILT SHACK',
      doors: [
        { side: 'north', offset: 115, width: 60 },
        { side: 'east', offset: 90, width: 60 },
      ],
    },
    {
      id: 'marsh_smuggler_dock',
      name: "Gator's Marsh Cache",
      kind: 'cabin',
      x: 6760,
      y: 4740,
      w: 320,
      h: 260,
      floorColor: '#3c342a',
      roofColor: '#3b4236',
      roofLabel: 'MARSH CACHE',
      doors: [
        { side: 'west', offset: 95, width: 62 },
        { side: 'south', offset: 125, width: 62 },
      ],
    },

    // --- SE MILITARY QUARANTINE & SOUTHPORT HARBOR ---
    {
      id: 'quarantine_checkpoint',
      name: 'FOB Alpha Quarantine Gate',
      kind: 'military',
      x: 7380,
      y: 4160,
      w: 440,
      h: 320,
      floorColor: '#363b36',
      roofColor: '#3b4636',
      roofLabel: 'FOB ALPHA GATE',
      doors: [
        { side: 'west', offset: 125, width: 68 },
        { side: 'south', offset: 185, width: 72 },
      ],
    },
    {
      id: 'quarantine_field_hosp',
      name: 'CDC Bio-Containment Lab',
      kind: 'clinic',
      x: 7420,
      y: 5280,
      w: 480,
      h: 360,
      floorColor: '#3b4648',
      roofColor: '#2d4d56',
      roofLabel: 'CONTAINMENT LAB',
      doors: [
        { side: 'north', offset: 205, width: 72 },
        { side: 'east', offset: 145, width: 68 },
      ],
    },
    {
      id: 'military_bunker_east',
      name: 'Southport Armory Bunker',
      kind: 'military',
      x: 8680,
      y: 5120,
      w: 440,
      h: 340,
      floorColor: '#34383b',
      roofColor: '#2f3d35',
      roofLabel: 'SOUTHPORT ARMORY',
      doors: [
        { side: 'west', offset: 135, width: 68 },
        { side: 'south', offset: 185, width: 72 },
      ],
    },
    {
      id: 'harbor_command_post',
      name: 'Harbor Evac Control',
      kind: 'docks',
      x: 7780,
      y: 6220,
      w: 360,
      h: 300,
      floorColor: '#343b42',
      roofColor: '#2b3e4c',
      roofLabel: 'EVAC CONTROL',
      doors: [
        { side: 'north', offset: 145, width: 68 },
        { side: 'east', offset: 115, width: 66 },
      ],
    },
  ];

  const buildings: Building[] = [];
  const walls: Rect[] = [];
  const doors: Door[] = [];

  for (const spec of specs) {
    const built = createBuildingWallsAndDoors(spec);
    walls.push(...built.walls);
    doors.push(...built.doors);
    buildings.push({
      id: spec.id,
      name: spec.name,
      kind: spec.kind,
      bounds: { x: spec.x, y: spec.y, w: spec.w, h: spec.h },
      walls: built.walls,
      floorColor: spec.floorColor,
      roofColor: spec.roofColor,
      roofAlpha: 1,
      roofLabel: spec.roofLabel,
      containers: [],
      cleared: spec.kind === 'start',
      safeRadius: spec.kind === 'start' ? 420 : undefined,
    });
  }

  // 5. Containers (~56 rich containers stocking ALL new firearms, melee weapons, throwables & auto-use snacks/cures)
  const containers: Container[] = [
    // NW Forest & Start
    makeContainer('c_start_1', 'start_safehouse', 'Ranger Gear Locker', 430, 440, 'weapons', [
      { kind: 'melee', weaponId: 'hatchet', label: 'Camp Hatchet' },
      { kind: 'consumable', consumable: 'bandage', count: 2, label: 'Field Bandage x2' },
    ]),
    makeContainer('c_start_2', 'start_safehouse', 'Emergency Supply Trunk', 590, 450, 'mixed', [
      { kind: 'ammo', count: 14, label: 'Mixed Ammo x14' },
      { kind: 'throwable', throwable: 'smoke_bomb', count: 2, label: 'Smoke Canister x2' },
      { kind: 'consumable', consumable: 'snacks', count: 1, label: 'Trail Snacks' },
    ]),
    makeContainer('c_cabin_1', 'pine_cabin_west', "Trapper's Gun Rack", 1220, 620, 'weapons', [
      { kind: 'ranged', weaponId: 'crossbow', label: 'Hunter Crossbow' },
      { kind: 'ammo', count: 16, label: 'Crossbow Bolts x16' },
      { kind: 'throwable', throwable: 'firecracker', count: 2, label: 'Firecrackers x2' },
    ]),
    makeContainer('c_cabin_2', 'pine_cabin_west', 'Woodsman Bench', 1320, 690, 'food', [
      { kind: 'consumable', consumable: 'snacks', count: 2, label: 'Trail Snacks x2' },
      { kind: 'melee', weaponId: 'hatchet', label: 'Camp Hatchet' },
    ]),
    makeContainer('c_lodge_1', 'pine_hunting_lodge', 'Lodge Mantle Safe', 1860, 1380, 'weapons', [
      { kind: 'ranged', weaponId: 'lever_action', label: '.44 Lever Repeater' },
      { kind: 'ammo', count: 18, label: '.44 Ammo x18' },
    ]),
    makeContainer('c_lodge_2', 'pine_hunting_lodge', 'Hunter First Aid', 2060, 1460, 'meds', [
      { kind: 'consumable', consumable: 'medkit', count: 1, label: 'Trauma Medkit' },
      { kind: 'consumable', consumable: 'bandage', count: 2, label: 'Field Bandage x2' },
    ]),
    makeContainer('c_cedar_1', 'cedar_ranger_outpost', 'General Store Counter', 3540, 760, 'mixed', [
      { kind: 'ranged', weaponId: 'sawed_off', label: 'Sawed-Off Double' },
      { kind: 'ammo', count: 12, label: '12g Shells x12' },
      { kind: 'consumable', consumable: 'snacks', count: 2, label: 'Trail Snacks x2' },
    ]),
    makeContainer('c_cedar_2', 'cedar_ranger_outpost', 'Backroom Locker', 3690, 840, 'weapons', [
      { kind: 'melee', weaponId: 'spear', label: 'Riot Pike Spear' },
      { kind: 'armor', armorId: 'light_vest', label: 'Light Kevlar Vest' },
    ]),
    makeContainer('c_gas_1', 'cedar_gas_station', 'Garage Tool Chest', 4160, 1550, 'fuel', [
      { kind: 'throwable', throwable: 'molotov', count: 2, label: 'Molotov Cocktail x2' },
      { kind: 'melee', weaponId: 'crowbar', label: 'Pry Crowbar' },
    ]),
    makeContainer('c_gas_2', 'cedar_gas_station', 'Cashier Safe', 4290, 1620, 'ammo', [
      { kind: 'ranged', weaponId: 'machine_pistol', label: '9mm Machine Pistol' },
      { kind: 'ammo', count: 24, label: '9mm Ammo x24' },
    ]),

    // West-Central Oakwood Suburbs
    makeContainer('c_vm_1', 'valley_mart', 'Grocery Aisle Pallet', 710, 2680, 'food', [
      { kind: 'consumable', consumable: 'snacks', count: 2, label: 'Trail Snacks x2' },
      { kind: 'throwable', throwable: 'firecracker', count: 3, label: 'Firecrackers x3' },
    ]),
    makeContainer('c_vm_2', 'valley_mart', 'Butcher Counter', 890, 2720, 'weapons', [
      { kind: 'melee', weaponId: 'cleaver', label: 'Butcher Cleaver' },
      { kind: 'consumable', consumable: 'bandage', count: 2, label: 'Field Bandage x2' },
    ]),
    makeContainer('c_vm_3', 'valley_mart', "Manager's Lockbox", 810, 2830, 'weapons', [
      { kind: 'ranged', weaponId: 'smg_9mm', label: '9mm Submachine Gun' },
      { kind: 'ammo', count: 22, label: '9mm Ammo x22' },
    ]),
    makeContainer('c_elm_1', 'oakwood_house_n', 'Bedroom Closet', 1460, 2460, 'mixed', [
      { kind: 'ranged', weaponId: 'revolver_357', label: '.357 Magnum Revolver' },
      { kind: 'armor', armorId: 'leather_jacket', label: 'Padded Jacket' },
      { kind: 'ammo', count: 14, label: '.357 Ammo x14' },
    ]),
    makeContainer('c_clinic_1', 'pine_clinic', 'Pharmacy Cabinet', 2480, 2770, 'meds', [
      { kind: 'consumable', consumable: 'medkit', count: 2, label: 'Trauma Medkit x2' },
      { kind: 'consumable', consumable: 'plague_cure', count: 1, label: 'Plague Cure Vial' },
    ]),
    makeContainer('c_clinic_2', 'pine_clinic', 'Quarantine Fridge', 2690, 2880, 'meds', [
      { kind: 'consumable', consumable: 'bandage', count: 3, label: 'Field Bandage x3' },
      { kind: 'throwable', throwable: 'smoke_bomb', count: 2, label: 'Smoke Canister x2' },
    ]),
    makeContainer('c_maple_1', 'maple_residence', 'Master Dresser', 2900, 3560, 'mixed', [
      { kind: 'ranged', weaponId: 'crossbow', label: 'Hunter Crossbow' },
      { kind: 'ammo', count: 14, label: 'Crossbow Bolts x14' },
      { kind: 'consumable', consumable: 'snacks', count: 1, label: 'Trail Snacks' },
    ]),
    makeContainer('c_hard_1', 'oakwood_hardware', 'Heavy Tool Rack', 1730, 3580, 'weapons', [
      { kind: 'melee', weaponId: 'sledgehammer', label: 'Heavy Sledgehammer' },
      { kind: 'throwable', throwable: 'pipe_bomb', count: 2, label: 'Pipe Bomb x2' },
    ]),
    makeContainer('c_hard_2', 'oakwood_hardware', 'Lumber Counter', 1860, 3690, 'materials', [
      { kind: 'melee', weaponId: 'fire_axe', label: 'Firefighter Axe' },
      { kind: 'consumable', consumable: 'snacks', count: 1, label: 'Trail Snacks' },
    ]),
    makeContainer('c_sher_1', 'suburb_sheriff', 'Precinct Evidence Locker', 3590, 3020, 'weapons', [
      { kind: 'ranged', weaponId: 'combat_shotgun', label: 'Semi-Auto Shotgun' },
      { kind: 'ammo', count: 20, label: '12g Shells x20' },
      { kind: 'armor', armorId: 'tactical_vest', label: 'Tactical Plate Vest' },
    ]),
    makeContainer('c_sher_2', 'suburb_sheriff', 'SWAT Riot Crate', 3760, 3140, 'weapons', [
      { kind: 'melee', weaponId: 'riot_baton', label: 'Riot Shock Baton' },
      { kind: 'throwable', throwable: 'flashbang', count: 3, label: 'Stun Flashbang x3' },
    ]),

    // SW Miller Farmland & Silos
    makeContainer('c_farm_h1', 'miller_farmhouse', 'Farm Kitchen Pantry', 1530, 5130, 'food', [
      { kind: 'consumable', consumable: 'snacks', count: 2, label: 'Trail Snacks x2' },
      { kind: 'melee', weaponId: 'cleaver', label: 'Butcher Cleaver' },
    ]),
    makeContainer('c_farm_h2', 'miller_farmhouse', 'Gun Cabinet', 1680, 5220, 'weapons', [
      { kind: 'ranged', weaponId: 'hunting_rifle', label: '.308 Hunting Rifle' },
      { kind: 'ammo', count: 16, label: '.308 Ammo x16' },
    ]),
    makeContainer('c_barn_1', 'miller_red_barn', 'Hayloft Armory Trunk', 2340, 5240, 'weapons', [
      { kind: 'ranged', weaponId: 'lever_action', label: '.44 Lever Repeater' },
      { kind: 'melee', weaponId: 'spear', label: 'Riot Pike Spear' },
      { kind: 'ammo', count: 20, label: '.44 Ammo x20' },
    ]),
    makeContainer('c_barn_2', 'miller_red_barn', 'Barn Fertilizer Bin', 2560, 5350, 'fuel', [
      { kind: 'throwable', throwable: 'pipe_bomb', count: 3, label: 'Pipe Bomb x3' },
      { kind: 'throwable', throwable: 'molotov', count: 2, label: 'Molotov Cocktail x2' },
    ]),
    makeContainer('c_tractor_1', 'tractor_workshop', 'Mechanic Bench', 1050, 5970, 'weapons', [
      { kind: 'melee', weaponId: 'sledgehammer', label: 'Heavy Sledgehammer' },
      { kind: 'ranged', weaponId: 'sawed_off', label: 'Sawed-Off Double' },
      { kind: 'ammo', count: 14, label: '12g Shells x14' },
    ]),
    makeContainer('c_diner_1', 'southside_diner', 'Diner Walk-In Freezer', 2980, 5980, 'food', [
      { kind: 'consumable', consumable: 'snacks', count: 2, label: 'Trail Snacks x2' },
      { kind: 'consumable', consumable: 'bandage', count: 2, label: 'Field Bandage x2' },
      { kind: 'melee', weaponId: 'cleaver', label: 'Butcher Cleaver' },
    ]),
    makeContainer('c_chapel_1', 'farm_clinic_chapel', 'Aid Station Footlocker', 3620, 6280, 'meds', [
      { kind: 'consumable', consumable: 'plague_cure', count: 1, label: 'Plague Cure Vial' },
      { kind: 'consumable', consumable: 'medkit', count: 2, label: 'Trauma Medkit x2' },
    ]),

    // NE Industrial Rail Yard & Old Mill
    makeContainer('c_mill_1', 'old_timber_mill', 'Sawyer Tool Locker', 5780, 960, 'weapons', [
      { kind: 'melee', weaponId: 'hatchet', label: 'Camp Hatchet' },
      { kind: 'melee', weaponId: 'fire_axe', label: 'Firefighter Axe' },
      { kind: 'consumable', consumable: 'snacks', count: 1, label: 'Trail Snacks' },
    ]),
    makeContainer('c_mill_2', 'old_timber_mill', 'Foreman Desk', 5980, 1080, 'ammo', [
      { kind: 'ranged', weaponId: 'crossbow', label: 'Hunter Crossbow' },
      { kind: 'ammo', count: 18, label: 'Crossbow Bolts x18' },
    ]),
    makeContainer('c_depot_1', 'railyard_depot', 'Manifest Crate', 6820, 760, 'weapons', [
      { kind: 'ranged', weaponId: 'burst_rifle', label: '5.56 Burst Carbine' },
      { kind: 'ammo', count: 32, label: '5.56 Ammo x32' },
    ]),
    makeContainer('c_depot_2', 'railyard_depot', 'Freight Hazmat Drum', 7060, 880, 'mixed', [
      { kind: 'throwable', throwable: 'frag_grenade', count: 2, label: 'Frag Grenade x2' },
      { kind: 'armor', armorId: 'tactical_vest', label: 'Tactical Plate Vest' },
    ]),
    makeContainer('c_guard_1', 'guard_arsenal', 'Guard Weapons Rack', 6680, 1730, 'weapons', [
      { kind: 'ranged', weaponId: 'combat_shotgun', label: 'Semi-Auto Shotgun' },
      { kind: 'ranged', weaponId: 'machine_pistol', label: '9mm Machine Pistol' },
      { kind: 'ammo', count: 24, label: 'Mixed Ammo x24' },
    ]),
    makeContainer('c_guard_2', 'guard_arsenal', 'Tactical Vest Rack', 6810, 1810, 'weapons', [
      { kind: 'armor', armorId: 'riot_armor', label: 'Heavy Riot Armor' },
      { kind: 'throwable', throwable: 'flashbang', count: 3, label: 'Stun Flashbang x3' },
    ]),
    makeContainer('c_foundry_1', 'foundry_plant', 'Foundry Maintenance Cage', 8040, 1280, 'weapons', [
      { kind: 'melee', weaponId: 'sledgehammer', label: 'Heavy Sledgehammer' },
      { kind: 'ranged', weaponId: 'assault_rifle', label: '5.56 Assault Rifle' },
      { kind: 'ammo', count: 30, label: '5.56 Ammo x30' },
    ]),
    makeContainer('c_foundry_2', 'foundry_plant', 'Demolition Case', 8260, 1420, 'ammo', [
      { kind: 'throwable', throwable: 'pipe_bomb', count: 3, label: 'Pipe Bomb x3' },
      { kind: 'consumable', consumable: 'medkit', count: 1, label: 'Trauma Medkit' },
    ]),
    makeContainer('c_hangar_1', 'railyard_warehouse_e', 'Mil-Spec Weapons Crate', 8620, 2500, 'weapons', [
      { kind: 'ranged', weaponId: 'anti_materiel', label: '.50 Anti-Materiel Rifle' },
      { kind: 'ammo', count: 16, label: '.50 BMG x16' },
      { kind: 'throwable', throwable: 'smoke_bomb', count: 2, label: 'Smoke Canister x2' },
    ]),

    // South-Central Flooded Marsh
    makeContainer('c_triage_1', 'marsh_clinic_outpost', 'Military Trauma Case', 6320, 3920, 'meds', [
      { kind: 'consumable', consumable: 'medkit', count: 2, label: 'Trauma Medkit x2' },
      { kind: 'consumable', consumable: 'plague_cure', count: 1, label: 'Plague Cure Vial' },
    ]),
    makeContainer('c_shack_1', 'marsh_bait_shack', 'Swamp Footlocker', 5400, 4520, 'mixed', [
      { kind: 'melee', weaponId: 'katana', label: 'Tactical Katana' },
      { kind: 'throwable', throwable: 'molotov', count: 2, label: 'Molotov Cocktail x2' },
    ]),
    makeContainer('c_smuggler_1', 'marsh_smuggler_dock', "Smuggler's Waterproof Case", 6900, 4850, 'weapons', [
      { kind: 'ranged', weaponId: 'suppressed_22', label: 'Suppressed .22 Pistol' },
      { kind: 'ranged', weaponId: 'burst_rifle', label: '5.56 Burst Carbine' },
      { kind: 'ammo', count: 28, label: 'Mixed Ammo x28' },
    ]),

    // SE Military Quarantine & Southport Harbor
    makeContainer('c_fob_1', 'quarantine_checkpoint', 'FOB Ordinance Crate', 7540, 4280, 'weapons', [
      { kind: 'ranged', weaponId: 'combat_shotgun', label: 'Semi-Auto Shotgun' },
      { kind: 'throwable', throwable: 'frag_grenade', count: 3, label: 'Frag Grenade x3' },
      { kind: 'ammo', count: 22, label: '12g Shells x22' },
    ]),
    makeContainer('c_fob_2', 'quarantine_checkpoint', 'Checkpoint Riot Locker', 7700, 4360, 'weapons', [
      { kind: 'armor', armorId: 'military_plate', label: 'Spec-Ops Plate Rig' },
      { kind: 'melee', weaponId: 'riot_baton', label: 'Riot Shock Baton' },
    ]),
    makeContainer('c_cdc_1', 'quarantine_field_hosp', 'Bio-Lab Antiviral Case', 7580, 5400, 'meds', [
      { kind: 'consumable', consumable: 'plague_cure', count: 1, label: 'Plague Cure Vial' },
      { kind: 'consumable', consumable: 'medkit', count: 2, label: 'Trauma Medkit x2' },
      { kind: 'consumable', consumable: 'bandage', count: 2, label: 'Field Bandage x2' },
    ]),
    makeContainer('c_cdc_2', 'quarantine_field_hosp', 'Security Gun Case', 7760, 5500, 'weapons', [
      { kind: 'ranged', weaponId: 'machine_pistol', label: '9mm Machine Pistol' },
      { kind: 'throwable', throwable: 'flashbang', count: 2, label: 'Stun Flashbang x2' },
      { kind: 'ammo', count: 24, label: '9mm Ammo x24' },
    ]),
    makeContainer('c_bunker_1', 'military_bunker_east', 'Heavy Weapons Vault', 8840, 5240, 'weapons', [
      { kind: 'ranged', weaponId: 'anti_materiel', label: '.50 Anti-Materiel Rifle' },
      { kind: 'ammo', count: 20, label: '.50 BMG x20' },
      { kind: 'throwable', throwable: 'frag_grenade', count: 3, label: 'Frag Grenade x3' },
    ]),
    makeContainer('c_bunker_2', 'military_bunker_east', 'Spec-Ops Plate Locker', 8990, 5340, 'weapons', [
      { kind: 'armor', armorId: 'military_plate', label: 'Spec-Ops Plate Rig' },
      { kind: 'consumable', consumable: 'medkit', count: 1, label: 'Trauma Medkit' },
    ]),
    makeContainer('c_harbor_1', 'harbor_command_post', 'Evac Helipad Resupply', 7920, 6340, 'ammo', [
      { kind: 'ammo', count: 34, label: 'Reserve Ammo x34' },
      { kind: 'throwable', throwable: 'pipe_bomb', count: 2, label: 'Pipe Bomb x2' },
      { kind: 'consumable', consumable: 'bandage', count: 2, label: 'Field Bandage x2' },
    ]),
  ];

  // Link containers to their buildings
  for (const c of containers) {
    const b = buildings.find((bd) => bd.id === c.buildingId);
    if (b) b.containers.push(c.id);
  }

  // 6. 12 Vantage Points across all 7 Landscapes
  const vantagePoints: VantagePoint[] = [
    {
      id: 'vp_timberline_lookout',
      name: 'Timberline Fire Lookout',
      sectorName: 'Pinewood Forest',
      kind: 'fire_lookout',
      pos: { x: 2280, y: 680 },
      radius: 26,
      interactRadius: 72,
      revealRadius: 1250,
      surveyed: false,
      surveyProgress: 0,
      sweepAnimTimer: 0,
    },
    {
      id: 'vp_northridge_cell',
      name: 'Cedar Ridge Cell Tower',
      sectorName: 'Cedar Ridge',
      kind: 'cell_tower',
      pos: { x: 4220, y: 920 },
      radius: 24,
      interactRadius: 72,
      revealRadius: 1200,
      surveyed: false,
      surveyProgress: 0,
      sweepAnimTimer: 0,
    },
    {
      id: 'vp_oakwood_water',
      name: 'Oakwood Water Tower',
      sectorName: 'Oakwood Suburbs',
      kind: 'water_tower',
      pos: { x: 1860, y: 2640 },
      radius: 28,
      interactRadius: 75,
      revealRadius: 1280,
      surveyed: false,
      surveyProgress: 0,
      sweepAnimTimer: 0,
    },
    {
      id: 'vp_westgate_billboard',
      name: 'Highway Overpass Sign',
      sectorName: 'Oakwood Bridgehead',
      kind: 'billboard',
      pos: { x: 4080, y: 3120 },
      radius: 22,
      interactRadius: 68,
      revealRadius: 1120,
      surveyed: false,
      surveyProgress: 0,
      sweepAnimTimer: 0,
    },
    {
      id: 'vp_miller_silo',
      name: 'Miller Grain Silo Tower',
      sectorName: 'Miller Farmland',
      kind: 'water_tower',
      pos: { x: 2420, y: 4840 },
      radius: 28,
      interactRadius: 75,
      revealRadius: 1280,
      surveyed: false,
      surveyProgress: 0,
      sweepAnimTimer: 0,
    },
    {
      id: 'vp_south_ridge_mast',
      name: 'Southfield Radio Mast',
      sectorName: 'South Farmland',
      kind: 'radio_mast',
      pos: { x: 2040, y: 6560 },
      radius: 22,
      interactRadius: 72,
      revealRadius: 1200,
      surveyed: false,
      surveyProgress: 0,
      sweepAnimTimer: 0,
    },
    {
      id: 'vp_mill_smokestack',
      name: 'Lumber Mill Smokestack',
      sectorName: 'Old Mill',
      kind: 'water_tower',
      pos: { x: 5820, y: 1520 },
      radius: 26,
      interactRadius: 74,
      revealRadius: 1240,
      surveyed: false,
      surveyProgress: 0,
      sweepAnimTimer: 0,
    },
    {
      id: 'vp_foundry_gantry',
      name: 'Foundry Crane Tower',
      sectorName: 'Industrial Rail Yard',
      kind: 'cell_tower',
      pos: { x: 7660, y: 1940 },
      radius: 26,
      interactRadius: 74,
      revealRadius: 1320,
      surveyed: false,
      surveyProgress: 0,
      sweepAnimTimer: 0,
    },
    {
      id: 'vp_east_rail_mast',
      name: 'Rail Switchyard Mast',
      sectorName: 'East Freight Yard',
      kind: 'radio_mast',
      pos: { x: 8960, y: 1260 },
      radius: 24,
      interactRadius: 72,
      revealRadius: 1220,
      surveyed: false,
      surveyProgress: 0,
      sweepAnimTimer: 0,
    },
    {
      id: 'vp_marsh_blind',
      name: 'Marsh Heron Watchtower',
      sectorName: 'Deadfall Marsh',
      kind: 'fire_lookout',
      pos: { x: 6320, y: 5880 },
      radius: 24,
      interactRadius: 72,
      revealRadius: 1240,
      surveyed: false,
      surveyProgress: 0,
      sweepAnimTimer: 0,
    },
    {
      id: 'vp_quarantine_radar',
      name: 'FOB Alpha Comms Dish',
      sectorName: 'Quarantine Zone',
      kind: 'radio_mast',
      pos: { x: 7680, y: 4720 },
      radius: 24,
      interactRadius: 72,
      revealRadius: 1260,
      surveyed: false,
      surveyProgress: 0,
      sweepAnimTimer: 0,
    },
    {
      id: 'vp_harbor_lighthouse',
      name: 'Southport Harbor Control',
      sectorName: 'Southport Evac Zone',
      kind: 'cell_tower',
      pos: { x: 8780, y: 6040 },
      radius: 24,
      interactRadius: 72,
      revealRadius: 1250,
      surveyed: false,
      surveyProgress: 0,
      sweepAnimTimer: 0,
    },
  ];

  // 7. Fences (Sandbags, Farm Split-Rail, Rail Yard Security Fences)
  const fences: Rect[] = [
    // Miller Farmland Pasture Fences
    { x: 1860, y: 4860, w: 320, h: 12 },
    { x: 2740, y: 5040, w: 340, h: 12 },
    { x: 1860, y: 4860, w: 12, h: 240 },
    // Rail Yard Security Fences
    { x: 6420, y: 1080, w: 380, h: 12 },
    { x: 7420, y: 1080, w: 320, h: 12 },
    { x: 7680, y: 1620, w: 12, h: 380 },
    // Quarantine Zone Perimeter Sandbag/Chainlink Barricades
    { x: 7180, y: 4540, w: 360, h: 14 },
    { x: 7920, y: 4540, w: 420, h: 14 },
    { x: 8060, y: 5980, w: 14, h: 360 },
    { x: 8420, y: 5980, w: 460, h: 14 },
  ];

  // 8. Vehicles
  const vehicles: VehicleProp[] = [
    { id: 'v_1', pos: { x: 840, y: 840 }, size: { x: 78, y: 40 }, angle: 0.2, color: '#4c5b5c', kind: 'pickup', fuel: 100, durability: 100, drivable: false },
    { id: 'v_2', pos: { x: 760, y: 2460 }, size: { x: 76, y: 38 }, angle: 0.05, color: '#64748b', kind: 'sedan', fuel: 100, durability: 100, drivable: false },
    { id: 'v_3', pos: { x: 3560, y: 3340 }, size: { x: 80, y: 40 }, angle: -0.15, color: '#1e3a5f', kind: 'cruiser', fuel: 100, durability: 100, drivable: false },
    { id: 'v_4', pos: { x: 4460, y: 3420 }, size: { x: 86, y: 44 }, angle: 0.08, color: '#9a3412', kind: 'van', fuel: 100, durability: 100, drivable: false },
    { id: 'v_5', pos: { x: 2040, y: 5560 }, size: { x: 82, y: 42 }, angle: 0.35, color: '#78350f', kind: 'pickup', fuel: 100, durability: 100, drivable: false },
    { id: 'v_6', pos: { x: 6720, y: 1360 }, size: { x: 80, y: 40 }, angle: 0, color: '#1e3a5f', kind: 'cruiser', fuel: 100, durability: 100, drivable: false },
    { id: 'v_7', pos: { x: 7620, y: 2460 }, size: { x: 92, y: 46 }, angle: 0.85, color: '#475569', kind: 'van', fuel: 100, durability: 100, drivable: false },
    { id: 'v_8', pos: { x: 7780, y: 4860 }, size: { x: 86, y: 44 }, angle: 0.45, color: '#3f4a3c', kind: 'pickup', fuel: 100, durability: 100, drivable: false },
    { id: 'v_9', pos: { x: 8420, y: 6360 }, size: { x: 88, y: 44 }, angle: -0.2, color: '#3b4a36', kind: 'van', fuel: 100, durability: 100, drivable: false },
  ];

  // 9. Rocks, Trees, Bushes (seeded & biome-tailored across 9600x7200, kept off buildings/bridges/water)
  const rng = makeRng(20261210);
  const rocks: RockProp[] = [];
  const trees: TreeProp[] = [];
  const bushes: BushProp[] = [];

  const isClearPropPos = (px: number, py: number, rad: number): boolean => {
    if (px < 100 || px > WORLD_WIDTH - 100 || py < 100 || py > WORLD_HEIGHT - 100) return false;
    if (Math.hypot(px - 520, py - 560) < 180) return false; // Start clear
    if (Math.hypot(px - 8920, py - 6640) < 260) return false; // Evac clear
    for (const b of buildings) {
      if (pointInRect(px, py, b.bounds, rad + 36)) return false;
    }
    for (const br of bridges) {
      if (pointInRect(px, py, br, rad + 30)) return false;
    }
    for (const lot of parkingLots) {
      if (pointInRect(px, py, lot, rad + 10)) return false;
    }
    for (const vp of vantagePoints) {
      if (Math.hypot(px - vp.pos.x, py - vp.pos.y) < vp.radius + rad + 45) return false;
    }
    for (const v of vehicles) {
      if (Math.hypot(px - v.pos.x, py - v.pos.y) < rad + 60) return false;
    }
    // Check curved road clearances quickly
    for (const rp of roadPaths) {
      const half = rp.width * 0.55 + rad;
      for (const pt of rp.points) {
        if (Math.hypot(px - pt.x, py - pt.y) < half) return false;
      }
      for (let i = 0; i < rp.points.length - 1; i++) {
        const a = rp.points[i];
        const b = rp.points[i + 1];
        const vx = b.x - a.x;
        const vy = b.y - a.y;
        const l2 = vx * vx + vy * vy;
        if (l2 > 1) {
          const t = Math.max(0, Math.min(1, ((px - a.x) * vx + (py - a.y) * vy) / l2));
          const cx = a.x + vx * t;
          const cy = a.y + vy * t;
          if (Math.hypot(px - cx, py - cy) < half) return false;
        }
      }
    }
    return true;
  };

  const dummyWaterCheckWorld = {
    width: WORLD_WIDTH,
    height: WORLD_HEIGHT,
    roads,
    sidewalks,
    parkingLots,
    biomePatches,
    roadPaths,
    waterBodies,
    bridges,
    rocks,
    buildings,
    walls,
    fences,
    doors,
    containers,
    vehicles,
    bushes,
    trees,
    streetLamps: [],
    vantagePoints,
    plagueHearts: [],
    startSpawn: { x: 520, y: 560 },
    extractionZone: {
      id: 'evac_southport',
      name: 'Southport Evac Helipad',
      pos: { x: 8920, y: 6640 },
      radius: 115,
      interactRadius: 105,
      state: 'idle',
      signalProgress: 0,
      holdDuration: 120,
      holdTimer: 120,
      nextWaveTimer: 0,
    },
  } as WorldData;

  // Farm Grain Silos (iconic cylindrical structures along NW & Farm)
  rocks.push(
    { pos: { x: 2740, y: 4920 }, radius: 44, color: '#64748b' },
    { pos: { x: 2850, y: 4920 }, radius: 44, color: '#64748b' },
  );

  // Scatter boulders & granite outcrops (concentrated in Pinewood Forest & Riverbanks)
  for (let i = 0; i < 110; i++) {
    const rx = 200 + rng() * (WORLD_WIDTH - 400);
    const ry = 200 + rng() * (WORLD_HEIGHT - 400);
    const inForest = rx < 4400 && ry < 2300;
    if (!inForest && rng() > 0.35) continue;
    const rad = 18 + rng() * 20;
    if (!isClearPropPos(rx, ry, rad)) continue;
    if (isPointInWater(dummyWaterCheckWorld, rx, ry, rad + 18)) continue;
    rocks.push({
      pos: { x: rx, y: ry },
      radius: rad,
      color: rng() < 0.5 ? '#525860' : '#63686f',
    });
  }

  // Scatter trees (dense in NW Pinewood Forest & Marsh edges, sparse in Suburbs/Industrial)
  for (let i = 0; i < 260; i++) {
    const tx = 140 + rng() * (WORLD_WIDTH - 280);
    const ty = 140 + rng() * (WORLD_HEIGHT - 280);
    const inForest = tx < 4500 && ty < 2250;
    const inIndustrial = tx > 5500 && ty < 2900;
    const inQuarantine = tx > 7200 && ty > 4400;
    if (inIndustrial && rng() > 0.15) continue;
    if (inQuarantine && rng() > 0.25) continue;
    if (!inForest && rng() > 0.55) continue;
    const trunkR = 13 + rng() * 6;
    const canopyR = 34 + rng() * 22;
    if (!isClearPropPos(tx, ty, canopyR * 0.7)) continue;
    if (isPointInWater(dummyWaterCheckWorld, tx, ty, trunkR + 24)) continue;
    let overlapTree = false;
    for (const ot of trees) {
      if (Math.hypot(tx - ot.pos.x, ty - ot.pos.y) < canopyR + ot.canopyRadius * 0.5) {
        overlapTree = true;
        break;
      }
    }
    if (overlapTree) continue;
    trees.push({ pos: { x: tx, y: ty }, trunkRadius: trunkR, canopyRadius: canopyR });
  }

  // Scatter stealth bushes
  for (let i = 0; i < 165; i++) {
    const bx = 140 + rng() * (WORLD_WIDTH - 280);
    const by = 140 + rng() * (WORLD_HEIGHT - 280);
    const rad = 22 + rng() * 14;
    if (!isClearPropPos(bx, by, rad)) continue;
    if (isPointInWater(dummyWaterCheckWorld, bx, by, rad + 12)) continue;
    bushes.push({ pos: { x: bx, y: by }, radius: rad });
  }

  // 10. Street Lamps near roads, bridges, suburbs, rail yard & evac
  const streetLamps: StreetLamp[] = [
    { pos: { x: 520, y: 660 }, radius: 145, color: '#fbbf24', flickerOffset: 0.2 },
    { pos: { x: 1020, y: 2940 }, radius: 150, color: '#fbbf24', flickerOffset: 1.4 },
    { pos: { x: 2450, y: 3120 }, radius: 155, color: '#fbbf24', flickerOffset: 2.3 },
    { pos: { x: 3820, y: 3320 }, radius: 155, color: '#fbbf24', flickerOffset: 3.1 },
    { pos: { x: 4920, y: 1320 }, radius: 160, color: '#fbbf24', flickerOffset: 0.7 },
    { pos: { x: 4950, y: 3350 }, radius: 170, color: '#fbbf24', flickerOffset: 1.9 },
    { pos: { x: 4700, y: 5460 }, radius: 160, color: '#fbbf24', flickerOffset: 2.8 },
    { pos: { x: 6760, y: 1460 }, radius: 165, color: '#f59e0b', flickerOffset: 0.5 },
    { pos: { x: 8080, y: 1640 }, radius: 165, color: '#f59e0b', flickerOffset: 1.1 },
    { pos: { x: 7560, y: 4540 }, radius: 170, color: '#f97316', flickerOffset: 2.0 },
    { pos: { x: 8680, y: 6420 }, radius: 185, color: '#38bdf8', flickerOffset: 0.4 },
    { pos: { x: 9060, y: 6500 }, radius: 185, color: '#38bdf8', flickerOffset: 1.7 },
  ];

  // 11. 4 Plague Hearts across the Valley
  const plagueHearts: PlagueHeart[] = [
    {
      id: 'ph_suburbs',
      buildingId: 'maple_residence',
      pos: { x: 3000, y: 3630 },
      radius: 26,
      hp: 250,
      maxHp: 250,
      pulsePhase: 0,
      nextWaveThreshold: 0.75,
      destroyed: false,
      hurtFlashTimer: 0,
    },
    {
      id: 'ph_farmland',
      buildingId: 'miller_red_barn',
      pos: { x: 2440, y: 5300 },
      radius: 28,
      hp: 280,
      maxHp: 280,
      pulsePhase: 1.4,
      nextWaveThreshold: 0.75,
      destroyed: false,
      hurtFlashTimer: 0,
    },
    {
      id: 'ph_industrial',
      buildingId: 'foundry_plant',
      pos: { x: 8140, y: 1360 },
      radius: 28,
      hp: 310,
      maxHp: 310,
      pulsePhase: 2.8,
      nextWaveThreshold: 0.75,
      destroyed: false,
      hurtFlashTimer: 0,
    },
    {
      id: 'ph_quarantine',
      buildingId: 'quarantine_field_hosp',
      pos: { x: 7660, y: 5470 },
      radius: 30,
      hp: 340,
      maxHp: 340,
      pulsePhase: 4.1,
      nextWaveThreshold: 0.75,
      destroyed: false,
      hurtFlashTimer: 0,
    },
  ];

  const extractionZone: ExtractionZone = {
    id: 'evac_southport',
    name: 'Southport Evac Helipad',
    pos: { x: 8920, y: 6640 },
    radius: 115,
    interactRadius: 105,
    state: 'idle',
    signalProgress: 0,
    holdDuration: 120,
    holdTimer: 120,
    nextWaveTimer: 0,
  };

  return {
    width: WORLD_WIDTH,
    height: WORLD_HEIGHT,
    roads,
    sidewalks,
    parkingLots,
    biomePatches,
    roadPaths,
    waterBodies,
    bridges,
    rocks,
    buildings,
    walls,
    fences,
    doors,
    containers,
    vehicles,
    bushes,
    trees,
    streetLamps,
    vantagePoints,
    plagueHearts,
    startSpawn: { x: 520, y: 560 },
    extractionZone,
  };
}
