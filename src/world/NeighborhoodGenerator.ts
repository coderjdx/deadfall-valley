import type {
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
  StreetLamp,
  TreeProp,
  VantagePoint,
  VehicleProp,
} from '../types/game';
import { WORLD_HEIGHT, WORLD_WIDTH, type WorldData } from './TileMap';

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
  safeRadius?: number;
}

const WALL_T = 16;

function createBuildingWallsAndDoors(spec: BuildingSpec, doorsOut: Door[]): { walls: Rect[] } {
  const walls: Rect[] = [];
  const { x, y, w, h, id } = spec;

  const buildEdge = (side: DoorOpening['side'], length: number): void => {
    const openings = spec.doors
      .filter((d) => d.side === side)
      .sort((a, b) => a.offset - b.offset);

    let cursor = 0;
    for (let i = 0; i < openings.length; i++) {
      const op = openings[i];
      if (op.offset > cursor) {
        const segLen = op.offset - cursor;
        if (side === 'north') walls.push({ x: x + cursor, y, w: segLen, h: WALL_T });
        if (side === 'south') walls.push({ x: x + cursor, y: y + h - WALL_T, w: segLen, h: WALL_T });
        if (side === 'west') walls.push({ x, y: y + cursor, w: WALL_T, h: segLen });
        if (side === 'east') walls.push({ x: x + w - WALL_T, y: y + cursor, w: WALL_T, h: segLen });
      }

      const doorId = `${id}_door_${side}_${i}`;
      let doorRect: Rect;
      let vertical = false;
      if (side === 'north') {
        doorRect = { x: x + op.offset, y: y + 2, w: op.width, h: WALL_T - 4 };
      } else if (side === 'south') {
        doorRect = { x: x + op.offset, y: y + h - WALL_T + 2, w: op.width, h: WALL_T - 4 };
      } else if (side === 'west') {
        doorRect = { x: x + 2, y: y + op.offset, w: WALL_T - 4, h: op.width };
        vertical = true;
      } else {
        doorRect = { x: x + w - WALL_T + 2, y: y + op.offset, w: WALL_T - 4, h: op.width };
        vertical = true;
      }

      doorsOut.push({
        id: doorId,
        buildingId: id,
        rect: { ...doorRect },
        closedRect: { ...doorRect },
        isOpen: false,
        openProgress: 0,
        hp: 100,
        maxHp: 100,
        broken: false,
        vertical,
      });

      cursor = op.offset + op.width;
    }

    if (cursor < length) {
      const segLen = length - cursor;
      if (side === 'north') walls.push({ x: x + cursor, y, w: segLen, h: WALL_T });
      if (side === 'south') walls.push({ x: x + cursor, y: y + h - WALL_T, w: segLen, h: WALL_T });
      if (side === 'west') walls.push({ x, y: y + cursor, w: WALL_T, h: segLen });
      if (side === 'east') walls.push({ x: x + w - WALL_T, y: y + cursor, w: WALL_T, h: segLen });
    }
  };

  buildEdge('north', w);
  buildEdge('south', w);
  buildEdge('west', h);
  buildEdge('east', h);

  return { walls };
}

function makeContainer(
  id: string,
  buildingId: string,
  label: string,
  x: number,
  y: number,
  w: number,
  h: number,
  lootKind: ContainerLootKind,
  items: ContainerLootItem[],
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

export function generateNeighborhood(): WorldData {
  // 9-district road network across 4800 x 3600
  const roads: Rect[] = [
    { x: 0, y: 970, w: WORLD_WIDTH, h: 170 }, // Main Ave
    { x: 0, y: 2300, w: WORLD_WIDTH, h: 170 }, // South Valley Blvd
    { x: 760, y: 0, w: 150, h: WORLD_HEIGHT }, // West Pine St
    { x: 2050, y: 0, w: 170, h: WORLD_HEIGHT }, // Highway 9
    { x: 3480, y: 0, w: 150, h: WORLD_HEIGHT }, // East River Rd
  ];

  const sidewalks: Rect[] = [
    { x: 0, y: 942, w: WORLD_WIDTH, h: 28 },
    { x: 0, y: 1140, w: WORLD_WIDTH, h: 28 },
    { x: 0, y: 2272, w: WORLD_WIDTH, h: 28 },
    { x: 0, y: 2470, w: WORLD_WIDTH, h: 28 },
    { x: 734, y: 0, w: 26, h: WORLD_HEIGHT },
    { x: 910, y: 0, w: 26, h: WORLD_HEIGHT },
    { x: 2024, y: 0, w: 26, h: WORLD_HEIGHT },
    { x: 2220, y: 0, w: 26, h: WORLD_HEIGHT },
    { x: 3454, y: 0, w: 26, h: WORLD_HEIGHT },
    { x: 3630, y: 0, w: 26, h: WORLD_HEIGHT },
  ];

  const specs: BuildingSpec[] = [
    // 1. Northgate Safehouse (NW Starting Point)
    {
      id: 'start_safehouse',
      name: 'Northgate Safehouse',
      kind: 'start',
      x: 140,
      y: 120,
      w: 320,
      h: 240,
      floorColor: '#3a3026',
      roofColor: '#2d3a34',
      roofLabel: 'NORTHGATE SAFEHOUSE — START',
      doors: [
        { side: 'south', offset: 130, width: 64 },
        { side: 'east', offset: 90, width: 60 },
      ],
    },
    // 2. Oakwood House (Lootable House) - West Center
    {
      id: 'oakwood_house',
      name: 'Oakwood House',
      kind: 'house',
      x: 220,
      y: 1330,
      w: 380,
      h: 320,
      floorColor: '#3a3026',
      roofColor: '#3b332d',
      roofLabel: 'OAKWOOD HOUSE',
      doors: [
        { side: 'north', offset: 155, width: 64 },
        { side: 'east', offset: 130, width: 60 },
      ],
    },
    // 3. Valley Mart (Grocery) - NW South of Safehouse
    {
      id: 'valley_mart',
      name: 'Valley Mart Grocery',
      kind: 'grocery',
      x: 220,
      y: 500,
      w: 420,
      h: 340,
      floorColor: '#353b40',
      roofColor: '#2c3d46',
      roofLabel: 'VALLEY MART',
      doors: [
        { side: 'north', offset: 165, width: 68 },
        { side: 'south', offset: 170, width: 74 },
        { side: 'east', offset: 135, width: 64 },
      ],
    },
    // 3. Pine Creek Clinic - North Center
    {
      id: 'pine_clinic',
      name: 'Pine Creek Clinic',
      kind: 'clinic',
      x: 1080,
      y: 350,
      w: 380,
      h: 320,
      floorColor: '#3b4548',
      roofColor: '#2f454c',
      roofLabel: 'PINE CREEK CLINIC',
      doors: [
        { side: 'south', offset: 155, width: 68 },
        { side: 'west', offset: 120, width: 60 },
      ],
    },
    // 4. Miller's Hardware - North Center East
    {
      id: 'millers_hardware',
      name: "Miller's Hardware",
      kind: 'hardware',
      x: 1560,
      y: 520,
      w: 320,
      h: 340,
      floorColor: '#393632',
      roofColor: '#4a3b2a',
      roofLabel: "MILLER'S HARDWARE",
      doors: [
        { side: 'south', offset: 125, width: 68 },
        { side: 'west', offset: 140, width: 60 },
      ],
    },
    // 5. Maple Residence - Center
    {
      id: 'house_maple',
      name: 'Maple Residence',
      kind: 'house',
      x: 1120,
      y: 1260,
      w: 300,
      h: 260,
      floorColor: '#3d332a',
      roofColor: '#3b332d',
      roofLabel: 'MAPLE RESIDENCE',
      doors: [
        { side: 'north', offset: 120, width: 60 },
        { side: 'west', offset: 105, width: 56 },
      ],
    },
    // 6. Red Star Fuel - Center East
    {
      id: 'red_star_fuel',
      name: 'Red Star Fuel',
      kind: 'gas',
      x: 1550,
      y: 1340,
      w: 310,
      h: 270,
      floorColor: '#373532',
      roofColor: '#4c2c27',
      roofLabel: 'RED STAR FUEL',
      doors: [
        { side: 'north', offset: 120, width: 68 },
        { side: 'east', offset: 100, width: 58 },
      ],
    },
    // 7. Old Mill Warehouse (Plague Heart #1) - North Mid-East
    {
      id: 'old_mill',
      name: 'Old Mill Warehouse',
      kind: 'warehouse',
      x: 2420,
      y: 280,
      w: 500,
      h: 440,
      floorColor: '#342829',
      roofColor: '#452225',
      roofLabel: 'OLD MILL — PLAGUE ZONE',
      doors: [
        { side: 'south', offset: 210, width: 84 },
        { side: 'west', offset: 185, width: 72 },
      ],
    },
    // 8. Sheriff Substation - Mid-East
    {
      id: 'sheriff_substation',
      name: 'Sheriff Substation',
      kind: 'police',
      x: 2420,
      y: 1280,
      w: 410,
      h: 340,
      floorColor: '#31363d',
      roofColor: '#273140',
      roofLabel: 'SHERIFF SUBSTATION',
      doors: [
        { side: 'north', offset: 170, width: 70 },
        { side: 'west', offset: 135, width: 60 },
      ],
    },
    // 9. Cedar Auto Shop - NE
    {
      id: 'cedar_auto',
      name: 'Cedar Auto & Garage',
      kind: 'gas',
      x: 3820,
      y: 380,
      w: 400,
      h: 340,
      floorColor: '#333638',
      roofColor: '#483428',
      roofLabel: 'CEDAR AUTO SHOP',
      doors: [
        { side: 'south', offset: 160, width: 80 },
        { side: 'west', offset: 130, width: 66 },
      ],
    },
    // 10. Riverside Pharmacy - East
    {
      id: 'riverside_pharmacy',
      name: 'Riverside Pharmacy',
      kind: 'clinic',
      x: 3860,
      y: 1320,
      w: 360,
      h: 320,
      floorColor: '#3b4548',
      roofColor: '#2c464f',
      roofLabel: 'RIVERSIDE PHARMACY',
      doors: [
        { side: 'north', offset: 145, width: 66 },
        { side: 'west', offset: 125, width: 60 },
      ],
    },
    // 11. Ranger Cabin - West Mid-South
    {
      id: 'ranger_cabin',
      name: 'Oakridge Ranger Cabin',
      kind: 'house',
      x: 280,
      y: 1880,
      w: 320,
      h: 280,
      floorColor: '#3d3227',
      roofColor: '#344232',
      roofLabel: 'RANGER CABIN',
      doors: [
        { side: 'north', offset: 130, width: 60 },
        { side: 'east', offset: 110, width: 58 },
      ],
    },
    // 12. Elmwood Cottage - SW
    {
      id: 'elmwood_cottage',
      name: 'Elmwood Cottage',
      kind: 'house',
      x: 260,
      y: 2660,
      w: 320,
      h: 280,
      floorColor: '#3d332a',
      roofColor: '#3d352e',
      roofLabel: 'ELMWOOD COTTAGE',
      doors: [
        { side: 'north', offset: 130, width: 62 },
        { side: 'east', offset: 115, width: 58 },
      ],
    },
    // 13. St. Jude Urgent Care - South Center
    {
      id: 'st_jude_clinic',
      name: 'St. Jude Urgent Care',
      kind: 'clinic',
      x: 1160,
      y: 2660,
      w: 400,
      h: 320,
      floorColor: '#3b4548',
      roofColor: '#2f454c',
      roofLabel: 'ST. JUDE URGENT CARE',
      doors: [
        { side: 'north', offset: 165, width: 72 },
        { side: 'east', offset: 125, width: 62 },
      ],
    },
    // 14. Valley Gun & Pawn - South Mid-East
    {
      id: 'valley_gun_pawn',
      name: 'Valley Gun & Pawn',
      kind: 'police',
      x: 2450,
      y: 2640,
      w: 340,
      h: 300,
      floorColor: '#31363d',
      roofColor: '#2d3542',
      roofLabel: 'VALLEY GUN & PAWN',
      doors: [
        { side: 'north', offset: 135, width: 68 },
        { side: 'west', offset: 120, width: 60 },
      ],
    },
    // 15. Southside Diner - South Mid-East 2
    {
      id: 'southside_diner',
      name: 'Southside Diner',
      kind: 'grocery',
      x: 2980,
      y: 2660,
      w: 340,
      h: 300,
      floorColor: '#353b40',
      roofColor: '#4c322c',
      roofLabel: 'SOUTHSIDE DINER',
      doors: [
        { side: 'north', offset: 135, width: 72 },
        { side: 'east', offset: 115, width: 60 },
      ],
    },
    // 16. Harbor Freight Depot (Plague Heart #2) - SE
    {
      id: 'harbor_depot',
      name: 'Harbor Freight Depot',
      kind: 'warehouse',
      x: 3820,
      y: 2600,
      w: 500,
      h: 440,
      floorColor: '#342829',
      roofColor: '#452225',
      roofLabel: 'HARBOR DEPOT — PLAGUE ZONE',
      doors: [
        { side: 'north', offset: 210, width: 84 },
        { side: 'west', offset: 185, width: 72 },
      ],
    },
  ];

  const buildings: Building[] = [];
  const walls: Rect[] = [];
  const doors: Door[] = [];

  for (const spec of specs) {
    const built = createBuildingWallsAndDoors(spec, doors);
    walls.push(...built.walls);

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
      cleared: false,
      safeRadius: spec.safeRadius,
    });
  }

  // Interior partition walls
  const interiorWalls: Rect[] = [
    { x: 236, y: 1475, w: 150, h: 14 },
    { x: 320, y: 600, w: 180, h: 18 },
    { x: 320, y: 695, w: 180, h: 18 },
    { x: 1255, y: 366, w: 14, h: 175 },
    { x: 2620, y: 1296, w: 14, h: 190 },
    // Old Mill pillars
    { x: 2565, y: 410, w: 36, h: 36 },
    { x: 2745, y: 410, w: 36, h: 36 },
    { x: 2565, y: 560, w: 36, h: 36 },
    { x: 2745, y: 560, w: 36, h: 36 },
    // Cedar Auto lift bays
    { x: 4000, y: 396, w: 16, h: 165 },
    // St Jude partition
    { x: 1350, y: 2676, w: 14, h: 180 },
    // Harbor Depot pillars
    { x: 3965, y: 2725, w: 36, h: 36 },
    { x: 4145, y: 2725, w: 36, h: 36 },
    { x: 3965, y: 2875, w: 36, h: 36 },
    { x: 4145, y: 2875, w: 36, h: 36 },
  ];
  walls.push(...interiorWalls);

  // Containers across all buildings (focused on gear replacements, recovery items, and armor)
  const containers: Container[] = [
    // 1. Northgate Safehouse (NW Start)
    makeContainer('c_start_1', 'start_safehouse', 'Emergency Kit', 200, 175, 50, 32, 'meds', [
      { kind: 'consumable', consumable: 'bandage', count: 2, label: 'Bandage x2' },
      { kind: 'consumable', consumable: 'snacks', count: 1, label: 'Trail Snacks x1' },
    ]),
    makeContainer('c_start_2', 'start_safehouse', 'Locker Rack', 390, 175, 54, 32, 'weapons', [
      { kind: 'armor', armorId: 'leather_jacket', label: 'Padded Jacket' },
      { kind: 'throwable', throwable: 'firecracker', count: 2, label: 'Firecrackers x2' },
    ]),
    makeContainer('c_start_3', 'start_safehouse', 'Entry Bench', 390, 315, 56, 32, 'weapons', [
      { kind: 'melee', weaponId: 'crowbar', label: 'Heavy Crowbar' },
      { kind: 'ranged', weaponId: 'suppressed_22', label: 'Suppressed .22 Pistol' },
      { kind: 'ammo', count: 6, label: '.22 Ammo x6' },
    ]),

    // 2. Oakwood House
    makeContainer('c_oak_1', 'oakwood_house', 'Hallway Closet', 290, 1400, 56, 34, 'weapons', [
      { kind: 'armor', armorId: 'leather_jacket', label: 'Padded Jacket' },
      { kind: 'melee', weaponId: 'baseball_bat', label: 'Spiked Bat' },
    ]),
    makeContainer('c_oak_2', 'oakwood_house', 'Kitchen Pantry', 515, 1385, 52, 34, 'meds', [
      { kind: 'consumable', consumable: 'bandage', count: 1, label: 'Bandage x1' },
      { kind: 'consumable', consumable: 'snacks', count: 2, label: 'Trail Snacks x2' },
    ]),

    // 3. Valley Mart
    makeContainer('c_mart_1', 'valley_mart', 'First Aid Endcap', 285, 560, 58, 32, 'meds', [
      { kind: 'consumable', consumable: 'bandage', count: 2, label: 'Bandage x2' },
      { kind: 'consumable', consumable: 'snacks', count: 1, label: 'Trail Snacks x1' },
    ]),
    makeContainer('c_mart_2', 'valley_mart', 'Snack Aisle', 555, 570, 58, 32, 'food', [
      { kind: 'consumable', consumable: 'snacks', count: 2, label: 'Trail Snacks x2' },
      { kind: 'throwable', throwable: 'firecracker', count: 2, label: 'Firecrackers x2' },
    ]),
    makeContainer('c_mart_3', 'valley_mart', 'Manager Counter', 565, 760, 52, 36, 'weapons', [
      { kind: 'ranged', weaponId: 'revolver_357', label: '.357 Magnum Revolver' },
      { kind: 'ammo', count: 6, label: '.357 Ammo x6' },
    ]),

    // 4. Pine Clinic
    makeContainer('c_clinic_1', 'pine_clinic', 'Med Cabinet', 1140, 410, 54, 32, 'meds', [
      { kind: 'consumable', consumable: 'medkit', count: 1, label: 'Trauma Medkit x1' },
      { kind: 'consumable', consumable: 'bandage', count: 2, label: 'Bandage x2' },
    ]),
    makeContainer('c_clinic_2', 'pine_clinic', 'Trauma Locker', 1365, 415, 54, 34, 'meds', [
      { kind: 'consumable', consumable: 'medkit', count: 1, label: 'Trauma Medkit x1' },
      { kind: 'armor', armorId: 'light_vest', label: 'Light Kevlar Vest' },
    ]),
    makeContainer('c_clinic_3', 'pine_clinic', 'Reception Desk', 1150, 595, 58, 32, 'weapons', [
      { kind: 'melee', weaponId: 'tactical_knife', label: 'Combat Knife' },
      { kind: 'consumable', consumable: 'snacks', count: 1, label: 'Trail Snacks x1' },
    ]),

    // 5. Miller's Hardware
    makeContainer('c_hw_1', 'millers_hardware', 'Lumber Rack', 1790, 585, 56, 38, 'weapons', [
      { kind: 'melee', weaponId: 'machete', label: 'Sawback Machete' },
      { kind: 'consumable', consumable: 'snacks', count: 1, label: 'Trail Snacks x1' },
    ]),
    makeContainer('c_hw_2', 'millers_hardware', 'Tool Chest', 1625, 610, 54, 34, 'weapons', [
      { kind: 'melee', weaponId: 'fire_axe', label: 'Firefighter Axe' },
      { kind: 'throwable', throwable: 'molotov', count: 2, label: 'Molotov Cocktail x2' },
    ]),
    makeContainer('c_hw_3', 'millers_hardware', 'Work Bench', 1780, 775, 58, 34, 'weapons', [
      { kind: 'armor', armorId: 'leather_jacket', label: 'Padded Jacket' },
      { kind: 'consumable', consumable: 'bandage', count: 1, label: 'Bandage x1' },
    ]),

    // 6. Maple Residence
    makeContainer('c_maple_1', 'house_maple', 'Kitchen Fridge', 1350, 1320, 44, 42, 'food', [
      { kind: 'consumable', consumable: 'snacks', count: 2, label: 'Trail Snacks x2' },
      { kind: 'consumable', consumable: 'bandage', count: 1, label: 'Bandage x1' },
    ]),
    makeContainer('c_maple_2', 'house_maple', 'Bedroom Dresser', 1175, 1455, 56, 32, 'weapons', [
      { kind: 'ranged', weaponId: 'tactical_45', label: '.45 Tactical Pistol' },
      { kind: 'ammo', count: 8, label: '.45 Ammo x8' },
      { kind: 'armor', armorId: 'light_vest', label: 'Light Kevlar Vest' },
    ]),

    // 7. Red Star Fuel
    makeContainer('c_gas_1', 'red_star_fuel', 'Fuel Drum Rack', 1775, 1395, 52, 38, 'fuel', [
      { kind: 'throwable', throwable: 'molotov', count: 2, label: 'Molotov Cocktail x2' },
      { kind: 'melee', weaponId: 'crowbar', label: 'Heavy Crowbar' },
    ]),
    makeContainer('c_gas_2', 'red_star_fuel', 'Checkout Counter', 1610, 1525, 64, 34, 'mixed', [
      { kind: 'consumable', consumable: 'bandage', count: 1, label: 'Bandage x1' },
      { kind: 'consumable', consumable: 'snacks', count: 1, label: 'Trail Snacks x1' },
    ]),

    // 8. Old Mill
    makeContainer('c_mill_1', 'old_mill', 'Military Crate', 2825, 340, 62, 36, 'weapons', [
      { kind: 'ranged', weaponId: 'service_rifle', label: '5.56 Service Carbine' },
      { kind: 'ammo', count: 16, label: '5.56 Rounds x16' },
      { kind: 'armor', armorId: 'tactical_vest', label: 'Tactical Plate Vest' },
    ]),
    makeContainer('c_mill_2', 'old_mill', 'Medical Drop', 2495, 640, 58, 34, 'meds', [
      { kind: 'consumable', consumable: 'medkit', count: 1, label: 'Trauma Medkit x1' },
      { kind: 'consumable', consumable: 'medkit', count: 1, label: 'Trauma Medkit x1' },
    ]),

    // 9. Sheriff Substation
    makeContainer('c_pol_1', 'sheriff_substation', 'Gun Locker', 2720, 1345, 64, 36, 'weapons', [
      { kind: 'ranged', weaponId: 'pump_shotgun', label: '12G Pump Shotgun' },
      { kind: 'ammo', count: 12, label: '12g Shells x12' },
      { kind: 'armor', armorId: 'tactical_vest', label: 'Tactical Plate Vest' },
    ]),
    makeContainer('c_pol_2', 'sheriff_substation', 'Evidence Cage', 2725, 1525, 60, 36, 'weapons', [
      { kind: 'ranged', weaponId: 'suppressed_smg', label: 'Suppressed 9mm SMG' },
      { kind: 'ammo', count: 24, label: '9mm Rounds x24' },
      { kind: 'ranged', weaponId: 'carbine_22', label: '.22 Prepper Carbine' },
      { kind: 'ammo', count: 14, label: '.22 Rounds x14' },
    ]),
    makeContainer('c_pol_3', 'sheriff_substation', 'Duty Desk', 2485, 1345, 56, 34, 'meds', [
      { kind: 'consumable', consumable: 'bandage', count: 2, label: 'Bandage x2' },
      { kind: 'throwable', throwable: 'firecracker', count: 2, label: 'Firecrackers x2' },
    ]),

    // 10. Cedar Auto Shop
    makeContainer('c_auto_1', 'cedar_auto', 'Oil Drum Bay', 4135, 445, 56, 36, 'weapons', [
      { kind: 'melee', weaponId: 'baseball_bat', label: 'Spiked Bat' },
      { kind: 'throwable', throwable: 'molotov', count: 2, label: 'Molotov Cocktail x2' },
    ]),
    makeContainer('c_auto_2', 'cedar_auto', 'Parts Rack', 3890, 620, 58, 34, 'weapons', [
      { kind: 'ranged', weaponId: 'hunting_rifle', label: '.308 Hunting Rifle' },
      { kind: 'ammo', count: 8, label: '.308 Rounds x8' },
      { kind: 'consumable', consumable: 'snacks', count: 1, label: 'Trail Snacks x1' },
    ]),

    // 11. Riverside Pharmacy
    makeContainer('c_pharm_1', 'riverside_pharmacy', 'Dispensary Safe', 4145, 1390, 56, 36, 'meds', [
      { kind: 'consumable', consumable: 'medkit', count: 1, label: 'Trauma Medkit x1' },
      { kind: 'consumable', consumable: 'medkit', count: 1, label: 'Trauma Medkit x1' },
    ]),
    makeContainer('c_pharm_2', 'riverside_pharmacy', 'Front Shelf', 3930, 1555, 58, 32, 'meds', [
      { kind: 'consumable', consumable: 'bandage', count: 2, label: 'Bandage x2' },
      { kind: 'consumable', consumable: 'snacks', count: 2, label: 'Trail Snacks x2' },
    ]),

    // 12. Ranger Cabin
    makeContainer('c_ranger_1', 'ranger_cabin', 'Gear Locker', 530, 1945, 56, 34, 'weapons', [
      { kind: 'ranged', weaponId: 'hunting_rifle', label: '.308 Hunting Rifle' },
      { kind: 'ammo', count: 8, label: '.308 Rounds x8' },
      { kind: 'armor', armorId: 'light_vest', label: 'Light Kevlar Vest' },
    ]),
    makeContainer('c_ranger_2', 'ranger_cabin', 'Supply Trunk', 345, 2090, 54, 34, 'weapons', [
      { kind: 'melee', weaponId: 'fire_axe', label: 'Firefighter Axe' },
      { kind: 'consumable', consumable: 'snacks', count: 1, label: 'Trail Snacks x1' },
    ]),

    // 13. Elmwood Cottage
    makeContainer('c_elm_1', 'elmwood_cottage', 'Hall Closet', 515, 2725, 52, 34, 'weapons', [
      { kind: 'melee', weaponId: 'katana', label: 'Tactical Katana' },
      { kind: 'consumable', consumable: 'bandage', count: 1, label: 'Bandage x1' },
      { kind: 'consumable', consumable: 'snacks', count: 1, label: 'Trail Snacks x1' },
    ]),

    // 14. St. Jude Urgent Care
    makeContainer('c_jude_1', 'st_jude_clinic', 'ER Supply Cart', 1225, 2735, 54, 34, 'meds', [
      { kind: 'consumable', consumable: 'medkit', count: 1, label: 'Trauma Medkit x1' },
      { kind: 'consumable', consumable: 'bandage', count: 2, label: 'Bandage x2' },
    ]),
    makeContainer('c_jude_2', 'st_jude_clinic', 'Quarantine Fridge', 1485, 2890, 54, 36, 'meds', [
      { kind: 'consumable', consumable: 'medkit', count: 1, label: 'Trauma Medkit x1' },
      { kind: 'armor', armorId: 'tactical_vest', label: 'Tactical Plate Vest' },
    ]),

    // 15. Valley Gun & Pawn
    makeContainer('c_pawn_1', 'valley_gun_pawn', 'Display Case', 2710, 2710, 62, 34, 'weapons', [
      { kind: 'ranged', weaponId: 'smg_9mm', label: '9mm Tactical SMG' },
      { kind: 'ammo', count: 16, label: '9mm Ammo x16' },
      { kind: 'armor', armorId: 'tactical_vest', label: 'Tactical Plate Vest' },
    ]),
    makeContainer('c_pawn_2', 'valley_gun_pawn', 'Back Safe', 2520, 2875, 56, 36, 'weapons', [
      { kind: 'melee', weaponId: 'katana', label: 'Tactical Katana' },
      { kind: 'ranged', weaponId: 'tactical_45', label: '.45 Tactical Pistol' },
    ]),

    // 16. Southside Diner
    makeContainer('c_diner_1', 'southside_diner', 'Walk-In Cooler', 3240, 2730, 56, 36, 'food', [
      { kind: 'consumable', consumable: 'snacks', count: 3, label: 'Trail Snacks x3' },
      { kind: 'consumable', consumable: 'bandage', count: 1, label: 'Bandage x1' },
    ]),
    makeContainer('c_diner_2', 'southside_diner', 'Kitchen Counter', 3055, 2890, 58, 32, 'weapons', [
      { kind: 'throwable', throwable: 'molotov', count: 2, label: 'Molotov Cocktail x2' },
      { kind: 'melee', weaponId: 'machete', label: 'Sawback Machete' },
    ]),

    // 17. Harbor Freight Depot
    makeContainer('c_depot_1', 'harbor_depot', 'Spec-Ops Crate', 4240, 2665, 62, 36, 'weapons', [
      { kind: 'ranged', weaponId: 'service_rifle', label: '5.56 Service Carbine' },
      { kind: 'ammo', count: 20, label: '5.56 Rounds x20' },
      { kind: 'armor', armorId: 'riot_armor', label: 'SWAT Riot Armor' },
    ]),
    makeContainer('c_depot_2', 'harbor_depot', 'Hazmat Locker', 3890, 2965, 58, 34, 'meds', [
      { kind: 'consumable', consumable: 'medkit', count: 1, label: 'Trauma Medkit x1' },
      { kind: 'consumable', consumable: 'medkit', count: 1, label: 'Trauma Medkit x1' },
      { kind: 'consumable', consumable: 'bandage', count: 2, label: 'Bandage x2' },
    ]),
  ];

  for (const c of containers) {
    const b = buildings.find((bld) => bld.id === c.buildingId);
    if (b) {
      b.containers.push(c.id);
    }
  }

  // 6 Vantage Points (Far Cry / State of Decay style Survey Towers)
  const vantagePoints: VantagePoint[] = [
    {
      id: 'vp_oakwood_water',
      name: 'Oakwood Water Tower',
      sectorName: 'Oakwood & Pine West',
      kind: 'water_tower',
      pos: { x: 620, y: 1780 },
      radius: 26,
      interactRadius: 76,
      revealRadius: 1080,
      surveyed: false,
      surveyProgress: 0,
      sweepAnimTimer: 0,
    },
    {
      id: 'vp_northridge_cell',
      name: 'Northridge Cell Tower',
      sectorName: 'Valley Mart & Clinic Sector',
      kind: 'cell_tower',
      pos: { x: 1030, y: 810 },
      radius: 24,
      interactRadius: 76,
      revealRadius: 1180,
      surveyed: false,
      surveyProgress: 0,
      sweepAnimTimer: 0,
    },
    {
      id: 'vp_hwy9_billboard',
      name: 'Highway 9 Billboard',
      sectorName: 'Central Crossroads',
      kind: 'billboard',
      pos: { x: 2320, y: 1220 },
      radius: 24,
      interactRadius: 76,
      revealRadius: 1180,
      surveyed: false,
      surveyProgress: 0,
      sweepAnimTimer: 0,
    },
    {
      id: 'vp_timberline_lookout',
      name: 'Timberline Fire Lookout',
      sectorName: 'Old Mill & Northeast Ridge',
      kind: 'fire_lookout',
      pos: { x: 3340, y: 680 },
      radius: 28,
      interactRadius: 80,
      revealRadius: 1240,
      surveyed: false,
      surveyProgress: 0,
      sweepAnimTimer: 0,
    },
    {
      id: 'vp_southside_mast',
      name: 'Southside Radio Mast',
      sectorName: 'South Valley & Urgent Care',
      kind: 'radio_mast',
      pos: { x: 1920, y: 2580 },
      radius: 24,
      interactRadius: 76,
      revealRadius: 1200,
      surveyed: false,
      surveyProgress: 0,
      sweepAnimTimer: 0,
    },
    {
      id: 'vp_depot_tower',
      name: 'Harbor Watch Tower',
      sectorName: 'East River & Harbor Depot',
      kind: 'cell_tower',
      pos: { x: 3710, y: 2550 },
      radius: 24,
      interactRadius: 76,
      revealRadius: 1240,
      surveyed: false,
      surveyProgress: 0,
      sweepAnimTimer: 0,
    },
  ];

  // Fences around yards & compounds
  const fences: Rect[] = [
    { x: 160, y: 1270, w: 12, h: 420 },
    { x: 160, y: 1690, w: 480, h: 12 },
    { x: 640, y: 1320, w: 12, h: 382 },
    { x: 1080, y: 1550, w: 360, h: 12 },
    { x: 2360, y: 220, w: 620, h: 12 },
    { x: 3760, y: 2540, w: 620, h: 12 },
    { x: 3760, y: 3100, w: 460, h: 12 },
  ];

  // Parked vehicles across the expanded valley
  const vehicles: VehicleProp[] = [
    { id: 'veh_1', pos: { x: 650, y: 1235 }, size: { x: 86, y: 44 }, angle: 0.08, color: '#4f6d7a', kind: 'pickup', fuel: 0.35, durability: 100, drivable: false },
    { id: 'veh_2', pos: { x: 430, y: 1015 }, size: { x: 80, y: 40 }, angle: -0.22, color: '#8f473e', kind: 'sedan', fuel: 0.15, durability: 70, drivable: false },
    { id: 'veh_3', pos: { x: 1210, y: 1080 }, size: { x: 88, y: 44 }, angle: 0.3, color: '#5b6659', kind: 'van', fuel: 0.4, durability: 90, drivable: false },
    { id: 'veh_4', pos: { x: 1660, y: 1230 }, size: { x: 82, y: 42 }, angle: 1.54, color: '#d4a13e', kind: 'sedan', fuel: 0.5, durability: 85, drivable: false },
    { id: 'veh_5', pos: { x: 2295, y: 1365 }, size: { x: 84, y: 42 }, angle: -0.45, color: '#2b3b52', kind: 'cruiser', fuel: 0.6, durability: 95, drivable: false },
    { id: 'veh_6', pos: { x: 2145, y: 690 }, size: { x: 92, y: 46 }, angle: 1.48, color: '#6b635b', kind: 'van', fuel: 0.25, durability: 60, drivable: false },
    { id: 'veh_7', pos: { x: 3180, y: 1045 }, size: { x: 82, y: 42 }, angle: 0.14, color: '#8f473e', kind: 'sedan', fuel: 0.3, durability: 75, drivable: false },
    { id: 'veh_8', pos: { x: 3560, y: 610 }, size: { x: 86, y: 44 }, angle: 1.38, color: '#4f6d7a', kind: 'pickup', fuel: 0.45, durability: 88, drivable: false },
    { id: 'veh_9', pos: { x: 3920, y: 810 }, size: { x: 88, y: 44 }, angle: -0.3, color: '#5b6659', kind: 'van', fuel: 0.5, durability: 80, drivable: false },
    { id: 'veh_10', pos: { x: 830, y: 2375 }, size: { x: 84, y: 42 }, angle: 0.42, color: '#2b3b52', kind: 'cruiser', fuel: 0.55, durability: 90, drivable: false },
    { id: 'veh_11', pos: { x: 1620, y: 2395 }, size: { x: 80, y: 40 }, angle: -0.15, color: '#8f473e', kind: 'sedan', fuel: 0.2, durability: 65, drivable: false },
    { id: 'veh_12', pos: { x: 2640, y: 2370 }, size: { x: 86, y: 44 }, angle: 0.22, color: '#4f6d7a', kind: 'pickup', fuel: 0.4, durability: 85, drivable: false },
    { id: 'veh_13', pos: { x: 3550, y: 2120 }, size: { x: 92, y: 46 }, angle: 1.62, color: '#6b635b', kind: 'van', fuel: 0.35, durability: 70, drivable: false },
    { id: 'veh_14', pos: { x: 4050, y: 2410 }, size: { x: 82, y: 42 }, angle: -0.38, color: '#8f473e', kind: 'sedan', fuel: 0.25, durability: 60, drivable: false },
  ];

  // Stealth bushes
  const bushes: BushProp[] = [
    { pos: { x: 520, y: 1255 }, radius: 28 },
    { pos: { x: 660, y: 840 }, radius: 30 },
    { pos: { x: 350, y: 890 }, radius: 28 },
    { pos: { x: 985, y: 830 }, radius: 32 },
    { pos: { x: 1030, y: 1245 }, radius: 28 },
    { pos: { x: 1410, y: 840 }, radius: 30 },
    { pos: { x: 1465, y: 1240 }, radius: 28 },
    { pos: { x: 1930, y: 900 }, radius: 30 },
    { pos: { x: 2330, y: 860 }, radius: 32 },
    { pos: { x: 2340, y: 1410 }, radius: 28 },
    { pos: { x: 2790, y: 870 }, radius: 32 },
    { pos: { x: 3280, y: 850 }, radius: 30 },
    { pos: { x: 3740, y: 840 }, radius: 30 },
    { pos: { x: 3750, y: 1290 }, radius: 28 },
    { pos: { x: 4320, y: 860 }, radius: 32 },
    { pos: { x: 640, y: 2180 }, radius: 30 },
    { pos: { x: 1040, y: 2560 }, radius: 30 },
    { pos: { x: 1680, y: 2580 }, radius: 28 },
    { pos: { x: 2340, y: 2560 }, radius: 30 },
    { pos: { x: 2880, y: 2570 }, radius: 32 },
    { pos: { x: 3400, y: 2560 }, radius: 28 },
    { pos: { x: 3740, y: 2890 }, radius: 30 },
    { pos: { x: 4410, y: 2540 }, radius: 32 },
  ];

  // Trees
  const trees: TreeProp[] = [
    { pos: { x: 80, y: 440 }, trunkRadius: 14, canopyRadius: 46 },
    { pos: { x: 120, y: 680 }, trunkRadius: 15, canopyRadius: 50 },
    { pos: { x: 110, y: 1200 }, trunkRadius: 14, canopyRadius: 48 },
    { pos: { x: 105, y: 1830 }, trunkRadius: 16, canopyRadius: 54 },
    { pos: { x: 120, y: 2760 }, trunkRadius: 16, canopyRadius: 54 },
    { pos: { x: 480, y: 3220 }, trunkRadius: 15, canopyRadius: 50 },
    { pos: { x: 990, y: 210 }, trunkRadius: 14, canopyRadius: 48 },
    { pos: { x: 1720, y: 240 }, trunkRadius: 16, canopyRadius: 52 },
    { pos: { x: 1060, y: 1860 }, trunkRadius: 15, canopyRadius: 50 },
    { pos: { x: 1740, y: 1920 }, trunkRadius: 14, canopyRadius: 48 },
    { pos: { x: 1060, y: 3260 }, trunkRadius: 15, canopyRadius: 52 },
    { pos: { x: 1850, y: 3180 }, trunkRadius: 16, canopyRadius: 54 },
    { pos: { x: 2420, y: 1940 }, trunkRadius: 16, canopyRadius: 54 },
    { pos: { x: 3140, y: 420 }, trunkRadius: 15, canopyRadius: 52 },
    { pos: { x: 3220, y: 1660 }, trunkRadius: 16, canopyRadius: 54 },
    { pos: { x: 2620, y: 3240 }, trunkRadius: 15, canopyRadius: 50 },
    { pos: { x: 3280, y: 3260 }, trunkRadius: 16, canopyRadius: 54 },
    { pos: { x: 4460, y: 460 }, trunkRadius: 15, canopyRadius: 52 },
    { pos: { x: 4540, y: 1460 }, trunkRadius: 16, canopyRadius: 54 },
    { pos: { x: 4520, y: 2140 }, trunkRadius: 15, canopyRadius: 50 },
    { pos: { x: 4560, y: 2920 }, trunkRadius: 16, canopyRadius: 54 },
    { pos: { x: 4120, y: 3340 }, trunkRadius: 15, canopyRadius: 50 },
    { pos: { x: 2960, y: 2040 }, trunkRadius: 14, canopyRadius: 46 },
    { pos: { x: 1420, y: 2080 }, trunkRadius: 15, canopyRadius: 48 },
  ];

  // Streetlamps + Home Base lantern
  const streetLamps: StreetLamp[] = [
    { pos: { x: 340, y: 950 }, radius: 175, color: 'rgba(255, 200, 120, 0.42)', flickerOffset: 0.4 },
    { pos: { x: 725, y: 950 }, radius: 185, color: 'rgba(255, 198, 118, 0.45)', flickerOffset: 1.9 },
    { pos: { x: 1320, y: 950 }, radius: 175, color: 'rgba(255, 195, 112, 0.36)', flickerOffset: 3.1 },
    { pos: { x: 2010, y: 950 }, radius: 185, color: 'rgba(255, 196, 120, 0.42)', flickerOffset: 4.5 },
    { pos: { x: 2740, y: 950 }, radius: 170, color: 'rgba(255, 188, 108, 0.34)', flickerOffset: 2.2 },
    { pos: { x: 3440, y: 950 }, radius: 185, color: 'rgba(255, 198, 118, 0.4)', flickerOffset: 1.1 },
    { pos: { x: 4140, y: 950 }, radius: 170, color: 'rgba(255, 190, 110, 0.34)', flickerOffset: 3.7 },
    { pos: { x: 750, y: 560 }, radius: 165, color: 'rgba(255, 202, 130, 0.34)', flickerOffset: 0.8 },
    { pos: { x: 2010, y: 1450 }, radius: 170, color: 'rgba(255, 200, 125, 0.36)', flickerOffset: 5.3 },
    { pos: { x: 3440, y: 1520 }, radius: 170, color: 'rgba(255, 200, 125, 0.34)', flickerOffset: 2.8 },
    { pos: { x: 725, y: 2280 }, radius: 175, color: 'rgba(255, 196, 120, 0.36)', flickerOffset: 1.4 },
    { pos: { x: 2010, y: 2280 }, radius: 185, color: 'rgba(255, 196, 120, 0.4)', flickerOffset: 3.9 },
    { pos: { x: 3440, y: 2280 }, radius: 185, color: 'rgba(255, 196, 120, 0.38)', flickerOffset: 0.6 },
    // Northgate Safehouse porch lantern (NW Start)
    { pos: { x: 300, y: 385 }, radius: 185, color: 'rgba(255, 205, 130, 0.42)', flickerOffset: 0 },
    // Southport Evac Helipad floodlights (SE Extraction)
    { pos: { x: 4370, y: 3230 }, radius: 210, color: 'rgba(52, 211, 153, 0.42)', flickerOffset: 0 },
    { pos: { x: 4590, y: 3410 }, radius: 210, color: 'rgba(52, 211, 153, 0.42)', flickerOffset: 0.7 },
  ];

  const extractionZone: ExtractionZone = {
    id: 'evac_southport',
    name: 'Southport Evac Helipad',
    pos: { x: 4480, y: 3320 },
    radius: 105,
    interactRadius: 95,
    state: 'idle',
    signalProgress: 0,
    holdDuration: 25,
    holdTimer: 25,
    nextWaveTimer: 0,
  };

  // 2 Plague Hearts across North-East and South-East
  const plagueHearts: PlagueHeart[] = [
    {
      id: 'ph_old_mill',
      buildingId: 'old_mill',
      pos: { x: 2670, y: 495 },
      radius: 30,
      hp: 420,
      maxHp: 420,
      pulsePhase: 0,
      nextWaveThreshold: 0.72,
      destroyed: false,
      hurtFlashTimer: 0,
    },
    {
      id: 'ph_harbor_depot',
      buildingId: 'harbor_depot',
      pos: { x: 4070, y: 2810 },
      radius: 30,
      hp: 480,
      maxHp: 480,
      pulsePhase: 1.7,
      nextWaveThreshold: 0.72,
      destroyed: false,
      hurtFlashTimer: 0,
    },
  ];

  return {
    width: WORLD_WIDTH,
    height: WORLD_HEIGHT,
    roads,
    sidewalks,
    fences,
    buildings,
    walls,
    doors,
    containers,
    vehicles,
    bushes,
    trees,
    streetLamps,
    plagueHearts,
    vantagePoints,
    startSpawn: { x: 295, y: 245 },
    extractionZone,
  };
}
