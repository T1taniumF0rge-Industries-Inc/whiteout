export type ScreenMode = 'globe' | 'resorts' | 'playing' | 'paused';

export type ResortId = 'paradiski' | 'trois-vallees' | 'chamonix';

export type Discipline = 'ski' | 'snowboard';

export type SnowboardStance = 'regular' | 'goofy';

export type WeatherId = 'bluebird' | 'golden' | 'snowfall' | 'whiteout';

export type CameraMode = 'chase' | 'gopro' | 'drone' | 'nose';

export type ControlMode = 'keyboard' | 'mouse';

export type PisteDifficulty = 'green' | 'blue' | 'red' | 'black' | 'freeride' | 'park';

export type LiftType = 'cablecar' | 'doubledecker' | 'funitel' | 'gondola' | 'chairlift' | 'teleski';

export type SurfaceType =
  | 'groomed'
  | 'powder'
  | 'ice'
  | 'glacier'
  | 'park'
  | 'rock'
  | 'crevasse'
  | 'village';

export type SkiCategory =
  | 'All-Mountain'
  | 'Powder'
  | 'Freeride'
  | 'Racing'
  | 'Park Twin-Tip';

export type SnowboardCategory =
  | 'Camber'
  | 'Rocker'
  | 'Directional Powder'
  | 'Freestyle';

export type TopsheetStyle =
  | 'topo'
  | 'geometric'
  | 'racing'
  | 'carbon'
  | 'synthwave'
  | 'woodgrain'
  | 'glacial'
  | 'summit'
  | 'splatter'
  | 'tricolor'
  | 'chevron'
  | 'aurora';

export interface GearItem {
  id: string;
  brand: string;
  model: string;
  discipline: Discipline;
  category: SkiCategory | SnowboardCategory;
  lengthCm: number;
  waistMm: number;
  flex: number; // 1 (soft/playful) .. 10 (stiff/race)
  edgeGrip: number; // 0..100
  floatRating: number; // 0..100
  stability: number; // 0..100
  pop: number; // 0..100
  speedBonus: number; // 0.96 .. 1.09
  turnRadiusM: number;
  style: TopsheetStyle;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  tagline: string;
}

export type OutfitPattern = 'solid' | 'colorblock' | 'stripe' | 'camo' | 'topo' | 'chevron';
export type HeadwearType = 'helmet' | 'beanie' | 'helmet_goggles_up';
export type GoggleLens = 'photochromic' | 'mirror-blue' | 'fire-orange' | 'emerald' | 'blackout' | 'clear-yellow';
export type BackpackStyle = 'none' | 'minimal' | 'avalanche' | 'freeride-pack';

export interface RiderOutfit {
  jacketColor: string;
  jacketAccent: string;
  jacketPattern: OutfitPattern;
  pantsColor: string;
  pantsPattern: 'solid' | 'stripe' | 'colorblock';
  headwear: HeadwearType;
  headwearColor: string;
  goggleFrameColor: string;
  goggleLens: GoggleLens;
  glovesColor: string;
  backpack: BackpackStyle;
  backpackColor: string;
  stance: SnowboardStance;
}

export interface Vec2 {
  x: number;
  z: number;
}

export interface PeakDef {
  id: string;
  name: string;
  elevationM: number;
  x: number; // normalized [-1..1] inside terrain world
  z: number; // normalized [-1..1] inside terrain world
  heightNorm: number; // [0..1] peak height contribution
  radius: number; // normalized falloff radius
  sharpness: number; // 1 = rounded dome, 2.2 = sharp aiguille spire
  isBackdrop?: boolean; // rendered outside playable boundary
}

export interface TownDef {
  id: string;
  name: string;
  elevationM: number;
  x: number;
  z: number;
  chaletCount: number;
  radius: number;
  isRestaurant?: boolean;
  hasMusic?: boolean;
}

export interface PisteDef {
  id: string;
  name: string;
  difficulty: PisteDifficulty;
  width: number; // meters
  points: Vec2[]; // normalized [-1..1] spline control points top -> bottom
  surfaceBias?: SurfaceType;
  description?: string;
}

export interface LiftDef {
  id: string;
  name: string;
  type: LiftType;
  bottom: Vec2; // normalized [-1..1]
  top: Vec2;
  speedMs: number; // cable speed m/s
  carrierCount: number;
  capacity: number;
  color: string;
  secondaryColor?: string;
  isIconic?: boolean;
  spanHeightOffset?: number; // extra gorge clearance (Vanoise Express!)
}

export interface RadarDef {
  id: string;
  name: string;
  x: number;
  z: number;
  pisteName: string;
}

export interface FeatureDef {
  id: string;
  kind: 'snowpark' | 'crevasse_zone' | 'serac_field' | 'gorge' | 'igloo' | 'yeti' | 'altiport' | 'skybox';
  name: string;
  x: number;
  z: number;
  radius: number;
  hint?: string;
}

export interface ResortDef {
  id: ResortId;
  name: string;
  region: string;
  subtitle: string;
  tagline: string;
  seed: number;
  worldSizeM: number; // horizontal width/depth in world meters (2400)
  verticalScaleM: number; // physical 3D vertical drop in meters (~720)
  baseElevationM: number; // displayed real valley elevation
  peakElevationM: number; // displayed real summit elevation
  treeLineNorm: number; // [0..1] terrain height below which pines grow
  rockSlopeThreshold: number; // normal.y below which granite rock shows
  glacierHeightNorm?: number; // above this height shows glacial blue tint
  accentColor: string;
  heroStats: {
    pistesKm: string;
    lifts: string;
    verticalM: string;
    maxElevM: string;
  };
  spawn: {
    x: number;
    z: number;
    yaw: number; // radians
    label: string;
  };
  peaks: PeakDef[];
  towns: TownDef[];
  pistes: PisteDef[];
  lifts: LiftDef[];
  radars: RadarDef[];
  features: FeatureDef[];
}

export interface CountryNode {
  id: string;
  name: string;
  nativeName: string;
  lat: number;
  lon: number;
  unlocked: boolean;
  badge: string;
  description: string;
}

export interface PlayerStats {
  maxSpeedKmh: number;
  totalVerticalM: number;
  totalDistanceM: number;
  longestAirM: number;
  bestTrickPts: number;
  radarRecords: Record<string, number>;
  easterEggsFound: string[];
  pistesVisited: string[];
}

export interface SavedState {
  discipline: Discipline;
  selectedResort: ResortId;
  selectedSkiId: string;
  selectedBoardId: string;
  weather: WeatherId;
  cameraMode: CameraMode;
  controlMode: ControlMode;
  outfit: RiderOutfit;
  audioMuted: boolean;
  stats: PlayerStats;
}

export interface InputSnapshot {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  jump: boolean;
  jumpJustPressed: boolean;
  tuckOrGrab: boolean;
  spinLeft: boolean;
  spinRight: boolean;
  mouseSteerX: number; // -1..1
  mousePitchY: number; // -1..1
  mouseDown: boolean;
  controlMode: ControlMode;
}

export interface RidingTelemetry {
  speedKmh: number;
  elevationM: number;
  slopeDeg: number;
  surface: SurfaceType;
  pisteName: string | null;
  pisteDifficulty: PisteDifficulty | null;
  airborne: boolean;
  airTime: number;
  airDistanceM: number;
  currentSpinDeg: number;
  activeTrick: string | null;
  trickPoints: number;
  comboCount: number;
  scoreTotal: number;
  tucking: boolean;
  braking: boolean;
  buttering: boolean;
  carvingIntensity: number;
  edgeAngleDeg: number;
  onLift: string | null;
  liftProgress: number; // 0..1
  nearbyLiftName: string | null;
  nearbyLiftId: string | null;
  worldX: number;
  worldY: number;
  worldZ: number;
  headingRad: number;
  crashed: boolean;
  nearMusicVenue: boolean;
  musicVolume: number;
  radarFlash: { name: string; speedKmh: number; isRecord: boolean; timestamp: number } | null;
  toast: { title: string; subtitle: string; accent: string; timestamp: number } | null;
  verticalDropSessionM: number;
  runTimeSec: number;
  stamina: number;
}
