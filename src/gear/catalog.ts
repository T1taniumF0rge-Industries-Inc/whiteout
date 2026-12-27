import type {
  GearItem,
  SkiCategory,
  SnowboardCategory,
  TopsheetStyle,
} from '../core/types';
import { clamp, mulberry32 } from '../core/noise';

const SKI_BRANDS = ['VANOISE', 'ALPINX', 'SERAC LAB', 'SAVOIE', 'CARV', 'ARÊTE', 'MONTEX', 'KRONOS', 'GLACIA', 'VERCOR'];
const BOARD_BRANDS = ['POWDR', 'TARENTAISE', 'DRU', 'COL', 'WHITEWALL', 'LINE0', 'NORDICORE', 'SLOPE', 'COULOIR', 'APEX'];

const SKI_PREFIXES: Record<SkiCategory, string[]> = {
  'All-Mountain': ['Alpine', 'Horizon', 'Summit', 'Carve', 'Ridge', 'Vanoise', 'Solstice', 'Tarentaise', 'Meridian', 'Glider', 'Crête', 'Piste'],
  Powder: ['Float', 'Deep', 'Cloud', 'Blizzard', 'Storm', 'Heli', 'Drifter', 'Pillow', 'Vapour', 'ZeroG', 'Sirocco', 'Avalanche'],
  Freeride: ['Couloir', 'Serac', 'North Face', 'Big Mtn', 'Bec', 'Drus', 'Spire', 'Chute', 'Drop', 'Steep', 'Granite', 'Vertical'],
  Racing: ['WorldCup GS', 'SL Pro', 'KL Speed', 'Carbon RS', 'Aero FIS', 'Chrono', 'Blade', 'Apex SL', 'Velocity', 'Redline', 'Vector GS', 'Mach 1'],
  'Park Twin-Tip': ['Jib', 'Butter', 'Switch', 'Rail', 'Coda', 'Spin', 'Cork', 'Press', 'Urban', 'Kicker', 'Flip', 'Pipe'],
};

const BOARD_PREFIXES: Record<SnowboardCategory, string[]> = {
  Camber: ['Carver', 'Lock', 'EdgePro', 'Saulire', 'Arc', 'Drive', 'Precision', 'Turbo', 'Force', 'Line', 'Apex', 'Razor', 'Vitesse'],
  Rocker: ['Surf', 'Loose', 'Play', 'Flow', 'Wave', 'Cruiser', 'Slash', 'Drift', 'Easy', 'Mellow', 'Nimbus', 'Glide', 'Swell'],
  'Directional Powder': ['Swallowtail', 'Japow', 'Fish', 'HeliDrop', 'Backcountry', 'Orca Line', 'Deep Bowl', 'Trench', 'Gnar', 'Shark', 'Glacier', 'Spine', 'PowderX'],
  Freestyle: ['Park', 'TwinPro', 'RailKing', 'Pop', 'Slopestyle', 'Amp', 'Stomp', 'JibLab', 'Air', 'Kicker', 'Cab', 'Rodeo', 'Method'],
};

const PALETTES: [string, string, string][] = [
  ['#0f172a', '#ff5e1a', '#f8fafc'],
  ['#0c4a6e', '#38bdf8', '#e0f2fe'],
  ['#dc2626', '#f8fafc', '#111827'],
  ['#14532d', '#4ade80', '#ecfdf5'],
  ['#1e293b', '#f59e0b', '#fef3c7'],
  ['#0f172a', '#22d3ee', '#ff5e1a'],
  ['#f8fafc', '#0f172a', '#dc2626'],
  ['#27272a', '#eab308', '#fafafa'],
  ['#172554', '#ef4444', '#f8fafc'],
  ['#431407', '#fb923c', '#ffedd5'],
  ['#064e3b', '#2dd4bf', '#f0fdfa'],
  ['#334155', '#e2e8f0', '#0ea5e9'],
];

const STYLES: TopsheetStyle[] = [
  'topo',
  'geometric',
  'racing',
  'carbon',
  'synthwave',
  'woodgrain',
  'glacial',
  'summit',
  'splatter',
  'tricolor',
  'chevron',
  'aurora',
];

function buildCatalog(): GearItem[] {
  const rand = mulberry32(20261227);
  const items: GearItem[] = [];

  const skiCategories: SkiCategory[] = ['All-Mountain', 'Powder', 'Freeride', 'Racing', 'Park Twin-Tip'];
  let skiIdx = 1;

  for (const cat of skiCategories) {
    // 12 models per category = 60 skis
    for (let i = 0; i < 12; i++) {
      const brand = SKI_BRANDS[(i + skiIdx) % SKI_BRANDS.length];
      const nameCore = SKI_PREFIXES[cat][i];
      const pal = PALETTES[(i * 3 + skiIdx) % PALETTES.length];
      const style = STYLES[(i + skiIdx) % STYLES.length];

      let baseLen = 176;
      let waist = 88;
      let flex = 6;
      let edgeGrip = 72;
      let floatRating = 62;
      let stability = 72;
      let pop = 68;
      let speedBonus = 1.01;
      let radius = 16;
      let tagline = 'Balanced French-Alps versatility from morning corduroy to afternoon chop.';

      if (cat === 'Powder') {
        baseLen = 186;
        waist = 114;
        flex = 5;
        edgeGrip = 58;
        floatRating = 92;
        stability = 74;
        pop = 70;
        speedBonus = 1.00;
        radius = 22;
        tagline = 'Early-rise rockered shovel engineered to plane effortlessly in waist-deep powder.';
      } else if (cat === 'Freeride') {
        baseLen = 184;
        waist = 102;
        flex = 7.5;
        edgeGrip = 78;
        floatRating = 82;
        stability = 88;
        pop = 74;
        speedBonus = 1.04;
        radius = 20;
        tagline = 'High-alpine charger built for steep couloirs, variable snow, and cliff drops.';
      } else if (cat === 'Racing') {
        baseLen = 182;
        waist = 67;
        flex = 9.5;
        edgeGrip = 96;
        floatRating = 34;
        stability = 95;
        pop = 62;
        speedBonus = 1.08;
        radius = 18;
        tagline = 'Titanal-reinforced FIS race plank delivering laser ice hold and Mach speed.';
      } else if (cat === 'Park Twin-Tip') {
        baseLen = 172;
        waist = 86;
        flex = 3.5;
        edgeGrip = 66;
        floatRating = 58;
        stability = 60;
        pop = 95;
        speedBonus = 0.99;
        radius = 14;
        tagline = 'Symmetrical twin-tip profile tuned for switch landings, presses, and cork spins.';
      }

      const v = () => Math.round((rand() - 0.5) * 14);
      const waistFinal = waist + Math.round((rand() - 0.5) * 10);
      const lenFinal = baseLen + Math.round((rand() - 0.5) * 12);

      items.push({
        id: `ski-${String(skiIdx).padStart(3, '0')}`,
        brand,
        model: `${nameCore} ${waistFinal}`,
        discipline: 'ski',
        category: cat,
        lengthCm: lenFinal,
        waistMm: waistFinal,
        flex: Number(clamp(flex + (rand() - 0.5) * 1.6, 2, 10).toFixed(1)),
        edgeGrip: clamp(edgeGrip + v(), 25, 99),
        floatRating: clamp(floatRating + v(), 25, 99),
        stability: clamp(stability + v(), 30, 99),
        pop: clamp(pop + v(), 35, 99),
        speedBonus: Number(clamp(speedBonus + (rand() - 0.5) * 0.03, 0.96, 1.09).toFixed(3)),
        turnRadiusM: Math.round(clamp(radius + (rand() - 0.5) * 5, 11, 28)),
        style,
        primaryColor: pal[0],
        secondaryColor: pal[1],
        accentColor: pal[2],
        tagline,
      });
      skiIdx++;
    }
  }

  const boardCategories: SnowboardCategory[] = ['Camber', 'Rocker', 'Directional Powder', 'Freestyle'];
  let brdIdx = 1;

  for (const cat of boardCategories) {
    // 13 models per category = 52 snowboards (total 112 setups!)
    for (let i = 0; i < 13; i++) {
      const brand = BOARD_BRANDS[(i + brdIdx) % BOARD_BRANDS.length];
      const nameCore = BOARD_PREFIXES[cat][i];
      const pal = PALETTES[(i * 2 + brdIdx + 5) % PALETTES.length];
      const style = STYLES[(i * 2 + brdIdx + 3) % STYLES.length];

      let baseLen = 158;
      let waist = 254;
      let flex = 7;
      let edgeGrip = 86;
      let floatRating = 62;
      let stability = 82;
      let pop = 80;
      let speedBonus = 1.02;
      let radius = 8.0;
      let tagline = 'Traditional positive camber delivering explosive edge hold and high-speed carves.';

      if (cat === 'Rocker') {
        baseLen = 155;
        waist = 252;
        flex = 4;
        edgeGrip = 64;
        floatRating = 80;
        stability = 64;
        pop = 78;
        speedBonus = 0.99;
        radius = 7.4;
        tagline = 'Catch-free surfy rocker built for effortless slashes, buttering, and playful flow.';
      } else if (cat === 'Directional Powder') {
        baseLen = 163;
        waist = 264;
        flex = 6.5;
        edgeGrip = 72;
        floatRating = 96;
        stability = 84;
        pop = 72;
        speedBonus = 1.03;
        radius = 8.6;
        tagline = 'Tapered swallowtail hull engineered to surf untouched high-alpine powder bowls.';
      } else if (cat === 'Freestyle') {
        baseLen = 154;
        waist = 250;
        flex = 3.5;
        edgeGrip = 68;
        floatRating = 60;
        stability = 66;
        pop = 96;
        speedBonus = 1.00;
        radius = 7.2;
        tagline = 'True-twin snappy pop deck tuned for butter presses, rails, and big-air grabs.';
      }

      const v = () => Math.round((rand() - 0.5) * 12);
      const lenFinal = baseLen + Math.round((rand() - 0.5) * 10);

      items.push({
        id: `brd-${String(brdIdx).padStart(3, '0')}`,
        brand,
        model: `${nameCore} ${lenFinal}`,
        discipline: 'snowboard',
        category: cat,
        lengthCm: lenFinal,
        waistMm: waist + Math.round((rand() - 0.5) * 8),
        flex: Number(clamp(flex + (rand() - 0.5) * 1.4, 2, 10).toFixed(1)),
        edgeGrip: clamp(edgeGrip + v(), 30, 99),
        floatRating: clamp(floatRating + v(), 30, 99),
        stability: clamp(stability + v(), 35, 99),
        pop: clamp(pop + v(), 40, 99),
        speedBonus: Number(clamp(speedBonus + (rand() - 0.5) * 0.03, 0.96, 1.08).toFixed(3)),
        turnRadiusM: Number(clamp(radius + (rand() - 0.5) * 1.4, 6.2, 10.5).toFixed(1)),
        style,
        primaryColor: pal[0],
        secondaryColor: pal[1],
        accentColor: pal[2],
        tagline,
      });
      brdIdx++;
    }
  }

  return items;
}

export const GEAR_CATALOG: GearItem[] = buildCatalog();

export function getGearById(id: string): GearItem {
  return GEAR_CATALOG.find((g) => g.id === id) ?? GEAR_CATALOG[0];
}

export function getSkis(): GearItem[] {
  return GEAR_CATALOG.filter((g) => g.discipline === 'ski');
}

export function getSnowboards(): GearItem[] {
  return GEAR_CATALOG.filter((g) => g.discipline === 'snowboard');
}
