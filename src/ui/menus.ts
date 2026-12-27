import type {
  BackpackStyle,
  CameraMode,
  CountryNode,
  Discipline,
  GearItem,
  GoggleLens,
  HeadwearType,
  OutfitPattern,
  PlayerStats,
  ResortDef,
  ResortId,
  RiderOutfit,
  WeatherId,
} from '../core/types';
import { RESORT_LIST, WORLD_COUNTRIES } from '../world/resorts';
import { GEAR_CATALOG } from '../gear/catalog';
import { getTopsheetPreviewUrl } from '../gear/topsheet';

const JACKET_COLORS = ['#ff5e1a', '#0284c7', '#dc2626', '#16a34a', '#facc15', '#0f172a', '#e2e8f0', '#0d9488'];
const PANTS_COLORS = ['#0f172a', '#1e293b', '#475569', '#78350f', '#0c4a6e', '#14532d', '#e2e8f0', '#9a3412'];

function setupDialogLightDismissFallback(dialog: HTMLDialogElement): void {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  let pressedOutside = false;
  const outside = (e: PointerEvent) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  dialog.addEventListener('pointerdown', (e) => {
    pressedOutside = outside(e);
  });
  dialog.addEventListener('pointerup', (e) => {
    if (pressedOutside && outside(e)) dialog.close();
  });
}

export interface MenuCallbacks {
  onSelectCountry: (country: CountryNode) => void;
  onHoverCountry: (country: CountryNode) => void;
  onBackToGlobe: () => void;
  onSelectResort: (id: ResortId) => void;
  onSelectDiscipline: (d: Discipline) => void;
  onSelectGear: (item: GearItem) => void;
  onChangeOutfit: (outfit: RiderOutfit) => void;
  onChangeWeather: (w: WeatherId) => void;
  onChangeCamera: (c: CameraMode) => void;
  onRespawn: () => void;
  onOpenResorts: () => void;
  onClickSound: () => void;
}

export class MenusUI {
  public readonly globeOverlay: HTMLDivElement;
  public readonly resortOverlay: HTMLDivElement;
  public readonly gearDialog: HTMLDialogElement;
  public readonly outfitDialog: HTMLDialogElement;
  public readonly pauseDialog: HTMLDialogElement;

  private readonly cb: MenuCallbacks;
  private activeDiscipline: Discipline = 'ski';
  private activeGearTab: Discipline = 'ski';
  private activeCategory = 'ALL';
  private searchQuery = '';
  private selectedSkiId = 'ski-001';
  private selectedBoardId = 'brd-001';
  private outfit: RiderOutfit;
  private stats: PlayerStats;
  private currentResortId: ResortId = 'paradiski';

  constructor(
    root: HTMLElement,
    initialDiscipline: Discipline,
    initialResort: ResortId,
    selectedSkiId: string,
    selectedBoardId: string,
    outfit: RiderOutfit,
    stats: PlayerStats,
    cb: MenuCallbacks,
  ) {
    this.activeDiscipline = initialDiscipline;
    this.activeGearTab = initialDiscipline;
    this.currentResortId = initialResort;
    this.selectedSkiId = selectedSkiId;
    this.selectedBoardId = selectedBoardId;
    this.outfit = { ...outfit };
    this.stats = stats;
    this.cb = cb;

    // 1. Country Hub (over live rotating 3D Globe)
    this.globeOverlay = document.createElement('div');
    this.globeOverlay.className = 'globe-overlay';
    this.globeOverlay.innerHTML = `
      <header class="globe-header">
        <p class="brand-eyebrow">Alpine Open-World Simulation · French Alps</p>
        <h1 class="brand-title">WHITEOUT</h1>
        <p class="brand-subtitle">
          Drop into three massive, authentically mapped French ski domains with dual ski &amp; snowboard carving physics, working cable cars, and 112 procedural setups.
        </p>
      </header>
      <div class="globe-top-actions">
        <button type="button" class="btn-ghost" id="btn-globe-gear">Gear Locker (112)</button>
        <button type="button" class="btn-ghost" id="btn-globe-outfit">Rider Studio</button>
      </div>
      <div class="globe-hint">Drag globe to orbit · Select France to drop in</div>
      <nav class="country-strip" aria-label="Ski destinations"></nav>
    `;

    const strip = this.globeOverlay.querySelector('.country-strip')!;
    for (const c of WORLD_COUNTRIES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `country-card ${c.unlocked ? 'unlocked' : 'locked'}`;
      btn.dataset.countryId = c.id;
      btn.innerHTML = `
        <span class="country-badge">${c.badge}</span>
        <span class="country-name">${c.name}</span>
        <span class="country-meta">${c.nativeName}</span>
      `;
      btn.addEventListener('mouseenter', () => cb.onHoverCountry(c));
      btn.addEventListener('click', () => {
        cb.onClickSound();
        cb.onSelectCountry(c);
      });
      strip.appendChild(btn);
    }

    this.globeOverlay.querySelector('#btn-globe-gear')!.addEventListener('click', () => {
      cb.onClickSound();
      this.openGearLocker();
    });
    this.globeOverlay.querySelector('#btn-globe-outfit')!.addEventListener('click', () => {
      cb.onClickSound();
      this.openOutfitStudio();
    });

    // 2. France Resort Selector
    this.resortOverlay = document.createElement('div');
    this.resortOverlay.className = 'resort-overlay';
    this.resortOverlay.hidden = true;
    this.buildResortSelector();

    // 3. Gear Locker Dialog (112 Skis & Snowboards)
    this.gearDialog = document.createElement('dialog');
    this.gearDialog.id = 'gear-dialog';
    this.gearDialog.setAttribute('closedby', 'any');
    this.gearDialog.setAttribute('aria-labelledby', 'gear-dialog-title');
    setupDialogLightDismissFallback(this.gearDialog);
    this.gearDialog.innerHTML = `
      <div class="dialog-header">
        <div>
          <h1 id="gear-dialog-title">Gear Locker — 112 Procedural Setups</h1>
          <div class="hud-resort-name">Live topsheet graphics &amp; authentic carving physics stats</div>
        </div>
        <button type="button" id="close-gear" class="btn-icon">CLOSE</button>
      </div>
      <div class="dialog-body">
        <div role="tablist" aria-label="Gear discipline">
          <button type="button" role="tab" id="tab-skis" aria-selected="true">Skis (60)</button>
          <button type="button" role="tab" id="tab-boards" aria-selected="false">Snowboards (52)</button>
        </div>
        <div class="gear-controls" id="gear-controls"></div>
        <div class="gear-grid" id="gear-grid"></div>
      </div>
    `;
    this.gearDialog.querySelector('#close-gear')!.addEventListener('click', () => this.gearDialog.close());
    const tabSkis = this.gearDialog.querySelector('#tab-skis') as HTMLButtonElement;
    const tabBoards = this.gearDialog.querySelector('#tab-boards') as HTMLButtonElement;
    tabSkis.addEventListener('click', () => this.setGearTab('ski'));
    tabBoards.addEventListener('click', () => this.setGearTab('snowboard'));
    [tabSkis, tabBoards].forEach((tab) => {
      tab.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          const next = tab === tabSkis ? tabBoards : tabSkis;
          next.click();
          next.focus();
        }
      });
    });

    // 4. Rider Outfit Customizer Dialog
    this.outfitDialog = document.createElement('dialog');
    this.outfitDialog.id = 'outfit-dialog';
    this.outfitDialog.setAttribute('closedby', 'any');
    this.outfitDialog.setAttribute('aria-labelledby', 'outfit-dialog-title');
    setupDialogLightDismissFallback(this.outfitDialog);
    this.outfitDialog.innerHTML = `
      <div class="dialog-header">
        <div>
          <h1 id="outfit-dialog-title">Rider Studio — Outfit &amp; Stance</h1>
          <div class="hud-resort-name">Changes apply live to your 3D skier or snowboarder</div>
        </div>
        <button type="button" id="close-outfit" class="btn-icon">DONE</button>
      </div>
      <div class="dialog-body" id="outfit-body"></div>
    `;
    this.outfitDialog.querySelector('#close-outfit')!.addEventListener('click', () => this.outfitDialog.close());

    // 5. Pause / Controls / Records Dialog
    this.pauseDialog = document.createElement('dialog');
    this.pauseDialog.id = 'pause-dialog';
    this.pauseDialog.setAttribute('closedby', 'any');
    this.pauseDialog.setAttribute('aria-labelledby', 'pause-dialog-title');
    setupDialogLightDismissFallback(this.pauseDialog);
    this.pauseDialog.innerHTML = `
      <div class="dialog-header">
        <h1 id="pause-dialog-title">WHITEOUT — Menu &amp; Telemetry</h1>
        <button type="button" id="close-pause" class="btn-primary btn-icon">RESUME</button>
      </div>
      <div class="dialog-body" id="pause-body"></div>
    `;
    this.pauseDialog.querySelector('#close-pause')!.addEventListener('click', () => this.pauseDialog.close());

    root.append(
      this.globeOverlay,
      this.resortOverlay,
      this.gearDialog,
      this.outfitDialog,
      this.pauseDialog,
    );
  }

  private buildResortSelector(): void {
    const cardsHtml = RESORT_LIST.map((r) => {
      const iconicLifts = r.lifts.filter((l) => l.isIconic).map((l) => l.name).slice(0, 3);
      return `
        <article class="resort-card ${r.id === this.currentResortId ? 'active' : ''}" data-resort="${r.id}">
          <div>
            <span class="resort-region">${r.region}</span>
            <h2>${r.name}</h2>
            <p class="resort-sub">${r.subtitle}</p>
            <p class="resort-desc">${r.tagline}</p>
          </div>
          <div>
            <div class="resort-stats">
              <div class="stat-cell"><span class="stat-val">${r.heroStats.maxElevM}</span><span class="stat-lbl">Summit</span></div>
              <div class="stat-cell"><span class="stat-val">${r.heroStats.verticalM}</span><span class="stat-lbl">Vertical</span></div>
              <div class="stat-cell"><span class="stat-val">${r.heroStats.pistesKm}</span><span class="stat-lbl">Pistes</span></div>
              <div class="stat-cell"><span class="stat-val">${r.heroStats.lifts}</span><span class="stat-lbl">Lifts</span></div>
            </div>
            <div class="resort-highlights" style="margin:0.7rem 0 0.85rem">
              ${iconicLifts.map((n) => `<span class="tag">🚡 ${n}</span>`).join('')}
            </div>
            <button type="button" class="btn-primary drop-btn" data-drop="${r.id}" style="width:100%;padding:0.7rem;">
              DROP INTO ${r.name.toUpperCase()}
            </button>
          </div>
        </article>
      `;
    }).join('');

    this.resortOverlay.innerHTML = `
      <div class="resort-topbar">
        <button type="button" class="btn-ghost" id="btn-back-globe">← World Map</button>
        <div style="display:flex;gap:0.6rem;align-items:center;flex-wrap:wrap">
          <div class="discipline-toggle" role="group" aria-label="Select discipline">
            <button type="button" data-disc="ski" aria-pressed="${this.activeDiscipline === 'ski'}">Skiing</button>
            <button type="button" data-disc="snowboard" aria-pressed="${this.activeDiscipline === 'snowboard'}">Snowboarding</button>
          </div>
          <button type="button" class="btn-ghost" id="btn-res-gear">Gear Locker</button>
          <button type="button" class="btn-ghost" id="btn-res-outfit">Rider Studio</button>
        </div>
      </div>
      <div>
        <div class="resort-heading">
          <p class="brand-eyebrow">France · Unlocked Ski Region</p>
          <h1>Select Your Alpine Domain</h1>
          <p>Three full procedural French mountain massifs featuring real peak elevations, working cable cars, live piste maps, speed-trap radars, and hidden off-piste secrets.</p>
        </div>
        <div class="resort-grid">${cardsHtml}</div>
      </div>
      <div></div>
    `;

    this.resortOverlay.querySelector('#btn-back-globe')!.addEventListener('click', () => {
      this.cb.onClickSound();
      this.cb.onBackToGlobe();
    });
    this.resortOverlay.querySelector('#btn-res-gear')!.addEventListener('click', () => {
      this.cb.onClickSound();
      this.openGearLocker();
    });
    this.resortOverlay.querySelector('#btn-res-outfit')!.addEventListener('click', () => {
      this.cb.onClickSound();
      this.openOutfitStudio();
    });

    this.resortOverlay.querySelectorAll('[data-disc]').forEach((el) => {
      el.addEventListener('click', () => {
        const d = (el as HTMLElement).dataset.disc as Discipline;
        this.activeDiscipline = d;
        this.cb.onClickSound();
        this.cb.onSelectDiscipline(d);
        this.buildResortSelector();
      });
    });

    this.resortOverlay.querySelectorAll('[data-drop]').forEach((el) => {
      el.addEventListener('click', () => {
        const id = (el as HTMLElement).dataset.drop as ResortId;
        this.currentResortId = id;
        this.cb.onClickSound();
        this.cb.onSelectResort(id);
      });
    });
  }

  public showScreen(screen: 'globe' | 'resorts' | 'playing'): void {
    this.globeOverlay.hidden = screen !== 'globe';
    this.resortOverlay.hidden = screen !== 'resorts';
  }

  public syncState(discipline: Discipline, skiId: string, boardId: string, resortId: ResortId, stats: PlayerStats): void {
    this.activeDiscipline = discipline;
    this.selectedSkiId = skiId;
    this.selectedBoardId = boardId;
    this.currentResortId = resortId;
    this.stats = stats;
  }

  private setGearTab(tab: Discipline): void {
    this.activeGearTab = tab;
    this.activeCategory = 'ALL';
    this.gearDialog.querySelector('#tab-skis')!.setAttribute('aria-selected', String(tab === 'ski'));
    this.gearDialog.querySelector('#tab-boards')!.setAttribute('aria-selected', String(tab === 'snowboard'));
    this.renderGearLocker();
  }

  public openGearLocker(): void {
    this.setGearTab(this.activeDiscipline);
    if (!this.gearDialog.open) this.gearDialog.showModal();
  }

  private renderGearLocker(): void {
    const controls = this.gearDialog.querySelector('#gear-controls')!;
    const grid = this.gearDialog.querySelector('#gear-grid')!;
    const list = GEAR_CATALOG.filter((g) => g.discipline === this.activeGearTab);
    const categories = ['ALL', ...Array.from(new Set(list.map((g) => g.category)))];

    controls.innerHTML = `
      <input type="search" class="gear-search" id="gear-search-input" placeholder="Search brand or model..." value="${this.searchQuery}" aria-label="Search skis or snowboards">
      ${categories.map((c) => `<button type="button" class="chip ${this.activeCategory === c ? 'active' : ''}" data-cat="${c}">${c}</button>`).join('')}
    `;

    controls.querySelector('#gear-search-input')!.addEventListener('input', (e) => {
      this.searchQuery = (e.target as HTMLInputElement).value;
      this.renderGearGridOnly(list, grid);
    });
    controls.querySelectorAll('[data-cat]').forEach((b) => {
      b.addEventListener('click', () => {
        this.activeCategory = (b as HTMLElement).dataset.cat!;
        this.renderGearLocker();
      });
    });

    this.renderGearGridOnly(list, grid);
  }

  private renderGearGridOnly(list: GearItem[], grid: Element): void {
    const q = this.searchQuery.trim().toLowerCase();
    const filtered = list.filter((g) => {
      if (this.activeCategory !== 'ALL' && g.category !== this.activeCategory) return false;
      if (q && !`${g.brand} ${g.model} ${g.category}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const selectedId = this.activeGearTab === 'ski' ? this.selectedSkiId : this.selectedBoardId;

    grid.innerHTML = filtered
      .map(
        (g) => `
      <button type="button" class="gear-card ${g.id === selectedId ? 'selected' : ''}" data-gear-id="${g.id}">
        <img class="gear-thumb" src="${getTopsheetPreviewUrl(g)}" alt="${g.brand} ${g.model} topsheet" loading="lazy" />
        <div>
          <div class="gear-brand">${g.brand} · ${g.category}</div>
          <div class="gear-model">${g.model}</div>
          <div class="gear-spec">${g.lengthCm}cm · ${g.waistMm}mm · Flex ${g.flex}/10 · R${g.turnRadiusM}m</div>
          <div class="mini-bar"><span>GRIP</span><div class="mini-bar-track"><div class="mini-bar-fill" style="width:${g.edgeGrip}%;background:#38bdf8"></div></div></div>
          <div class="mini-bar"><span>FLOAT</span><div class="mini-bar-track"><div class="mini-bar-fill" style="width:${g.floatRating}%;background:#22c55e"></div></div></div>
          <div class="mini-bar"><span>STAB</span><div class="mini-bar-track"><div class="mini-bar-fill" style="width:${g.stability}%;background:#f59e0b"></div></div></div>
          <div class="mini-bar"><span>POP</span><div class="mini-bar-track"><div class="mini-bar-fill" style="width:${g.pop}%;background:#ff5e1a"></div></div></div>
        </div>
      </button>
    `,
      )
      .join('');

    grid.querySelectorAll('[data-gear-id]').forEach((el) => {
      el.addEventListener('click', () => {
        const id = (el as HTMLElement).dataset.gearId!;
        const item = GEAR_CATALOG.find((g) => g.id === id);
        if (!item) return;
        if (item.discipline === 'ski') this.selectedSkiId = item.id;
        else this.selectedBoardId = item.id;
        this.activeDiscipline = item.discipline;
        this.cb.onClickSound();
        this.cb.onSelectGear(item);
        this.renderGearGridOnly(list, grid);
      });
    });
  }

  public openOutfitStudio(): void {
    const body = this.outfitDialog.querySelector('#outfit-body')!;
    const o = this.outfit;

    const swatchRow = (field: 'jacketColor' | 'jacketAccent' | 'pantsColor' | 'headwearColor' | 'backpackColor', colors: string[]) =>
      `<div class="cust-swatches">${colors.map((hex) => `<button type="button" class="swatch ${o[field] === hex ? 'active' : ''}" data-field="${field}" data-val="${hex}" style="background:${hex}" aria-label="${hex}"></button>`).join('')}</div>`;

    body.innerHTML = `
      <div class="customizer-grid">
        <div class="cust-group">
          <strong>Outerwear Shell</strong>
          ${swatchRow('jacketColor', JACKET_COLORS)}
          <label>Accent Color <input type="color" data-input="jacketAccent" value="${o.jacketAccent}"></label>
          <label>Pattern
            <select data-input="jacketPattern">
              ${(['colorblock', 'solid', 'stripe', 'chevron', 'camo', 'topo'] as OutfitPattern[]).map((p) => `<option value="${p}" ${o.jacketPattern === p ? 'selected' : ''}>${p}</option>`).join('')}
            </select>
          </label>
        </div>

        <div class="cust-group">
          <strong>Bibs / Pants</strong>
          ${swatchRow('pantsColor', PANTS_COLORS)}
          <label>Snowboard Stance
            <select data-input="stance">
              <option value="regular" ${o.stance === 'regular' ? 'selected' : ''}>Regular (Left Fwd)</option>
              <option value="goofy" ${o.stance === 'goofy' ? 'selected' : ''}>Goofy (Right Fwd)</option>
            </select>
          </label>
        </div>

        <div class="cust-group">
          <strong>Helmet &amp; Goggles</strong>
          <label>Headwear
            <select data-input="headwear">
              ${([['helmet', 'Helmet'], ['helmet_goggles_up', 'Helmet (Goggles Up)'], ['beanie', 'Alpine Beanie']] as [HeadwearType, string][]).map(([v, lbl]) => `<option value="${v}" ${o.headwear === v ? 'selected' : ''}>${lbl}</option>`).join('')}
            </select>
          </label>
          ${swatchRow('headwearColor', ['#f1f5f9', '#0f172a', '#ff5e1a', '#0284c7', '#dc2626', '#16a34a'])}
          <label>Goggle Lens
            <select data-input="goggleLens">
              ${([['photochromic', 'Photochromic'], ['mirror-blue', 'Mirror Blue'], ['fire-orange', 'Fire Orange'], ['emerald', 'Emerald'], ['blackout', 'Blackout'], ['clear-yellow', 'Storm Yellow']] as [GoggleLens, string][]).map(([v, lbl]) => `<option value="${v}" ${o.goggleLens === v ? 'selected' : ''}>${lbl}</option>`).join('')}
            </select>
          </label>
        </div>

        <div class="cust-group">
          <strong>Pack &amp; Safety</strong>
          <label>Backpack
            <select data-input="backpack">
              ${([['none', 'None'], ['minimal', 'Minimal Hydration'], ['freeride-pack', 'Freeride Pack'], ['avalanche', 'Avalanche Airbag']] as [BackpackStyle, string][]).map(([v, lbl]) => `<option value="${v}" ${o.backpack === v ? 'selected' : ''}>${lbl}</option>`).join('')}
            </select>
          </label>
          ${swatchRow('backpackColor', ['#334155', '#0f172a', '#ff5e1a', '#dc2626', '#0c4a6e'])}
        </div>
      </div>
    `;

    body.querySelectorAll('.swatch').forEach((btn) => {
      btn.addEventListener('click', () => {
        const field = (btn as HTMLElement).dataset.field as keyof RiderOutfit;
        const val = (btn as HTMLElement).dataset.val!;
        this.outfit = { ...this.outfit, [field]: val };
        this.cb.onClickSound();
        this.cb.onChangeOutfit(this.outfit);
        this.openOutfitStudio();
      });
    });

    body.querySelectorAll('[data-input]').forEach((inp) => {
      inp.addEventListener('change', (e) => {
        const field = (inp as HTMLElement).dataset.input as keyof RiderOutfit;
        const val = (e.target as HTMLInputElement | HTMLSelectElement).value;
        this.outfit = { ...this.outfit, [field]: val };
        this.cb.onChangeOutfit(this.outfit);
      });
    });

    if (!this.outfitDialog.open) this.outfitDialog.showModal();
  }

  public openPauseMenu(resort: ResortDef, weather: WeatherId, cam: CameraMode): void {
    const body = this.pauseDialog.querySelector('#pause-body')!;
    body.innerHTML = `
      <div class="pause-grid">
        <div class="cust-group">
          <strong>Atmosphere &amp; Camera</strong>
          <div style="display:flex;flex-wrap:wrap;gap:0.35rem">
            ${([['bluebird', 'Bluebird'], ['golden', 'Golden Hour'], ['snowfall', 'Snowfall'], ['whiteout', 'Whiteout Fog']] as [WeatherId, string][]).map(([id, lbl]) => `<button type="button" class="chip ${weather === id ? 'active' : ''}" data-w="${id}">${lbl}</button>`).join('')}
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:0.35rem;margin-top:0.4rem">
            ${([['chase', '3rd Person Chase'], ['gopro', 'GoPro Helmet'], ['drone', 'Drone Follow'], ['nose', 'Nose / Ski-Tip']] as [CameraMode, string][]).map(([id, lbl]) => `<button type="button" class="chip ${cam === id ? 'active' : ''}" data-cam="${id}">${lbl}</button>`).join('')}
          </div>
          <div style="display:flex;flex-direction:column;gap:0.4rem;margin-top:0.65rem">
            <button type="button" id="pm-respawn">Reset to ${resort.spawn.label}</button>
            <button type="button" id="pm-resorts">Switch French Resort</button>
            <button type="button" id="pm-globe">Return to World Globe</button>
          </div>
        </div>

        <div class="cust-group">
          <strong>Controls</strong>
          <div class="record-row"><span>Steer / Carve</span><span>A/D · Arrows · Mouse [V]</span></div>
          <div class="record-row"><span>Pump / Snowplough Brake</span><span>W / S</span></div>
          <div class="record-row"><span>Aero Tuck / Air Grab</span><span>Shift</span></div>
          <div class="record-row"><span>Jump / Ollie</span><span>Space</span></div>
          <div class="record-row"><span>Spin / Shifty</span><span>Q / E</span></div>
          <div class="record-row"><span>Board / Exit Lift</span><span>L</span></div>
          <div class="record-row"><span>Toggle Live Piste Map</span><span>M</span></div>
          <div class="record-row"><span>Cycle Camera / Weather</span><span>C / T</span></div>
          <div class="record-row"><span>Swap Ski ↔ Snowboard</span><span>B</span></div>
        </div>

        <div class="cust-group">
          <strong>Lifetime Records</strong>
          <div class="record-row"><span>Top Speed</span><span>${this.stats.maxSpeedKmh} km/h</span></div>
          <div class="record-row"><span>Total Vertical Drop</span><span>${Math.round(this.stats.totalVerticalM).toLocaleString()} m</span></div>
          <div class="record-row"><span>Longest Air</span><span>${this.stats.longestAirM} m</span></div>
          <div class="record-row"><span>Best Trick Combo</span><span>${this.stats.bestTrickPts.toLocaleString()} pts</span></div>
          <div class="record-row"><span>Pistes Discovered</span><span>${this.stats.pistesVisited.length}</span></div>
          <div class="record-row"><span>Secrets Found</span><span>${this.stats.easterEggsFound.length} / 5</span></div>
        </div>
      </div>
    `;

    body.querySelectorAll('[data-w]').forEach((b) =>
      b.addEventListener('click', () => {
        this.cb.onChangeWeather((b as HTMLElement).dataset.w as WeatherId);
        this.openPauseMenu(resort, (b as HTMLElement).dataset.w as WeatherId, cam);
      }),
    );
    body.querySelectorAll('[data-cam]').forEach((b) =>
      b.addEventListener('click', () => {
        this.cb.onChangeCamera((b as HTMLElement).dataset.cam as CameraMode);
        this.openPauseMenu(resort, weather, (b as HTMLElement).dataset.cam as CameraMode);
      }),
    );
    body.querySelector('#pm-respawn')!.addEventListener('click', () => {
      this.cb.onRespawn();
      this.pauseDialog.close();
    });
    body.querySelector('#pm-resorts')!.addEventListener('click', () => {
      this.pauseDialog.close();
      this.cb.onOpenResorts();
    });
    body.querySelector('#pm-globe')!.addEventListener('click', () => {
      this.pauseDialog.close();
      this.cb.onBackToGlobe();
    });

    if (!this.pauseDialog.open) this.pauseDialog.showModal();
  }
}
