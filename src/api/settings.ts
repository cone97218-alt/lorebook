import { getContext } from '@/st/context';
import { reactive, watch } from 'vue';

export type ThemeName =
  | 'obsidian'
  | 'midnight'
  | 'sepia'
  | 'slate'
  | 'pearl'
  | 'cloud_milk'
  | 'matcha_sand'
  | 'sunset_blush'
  | 'pale_marine'
  | 'day'
  | 'night'
  | 'pastel'
  | 'lake_green'
  | 'cyber_neon'
  | 'crimson_night'
  | 'st';
export type PanelPosition = 'center' | 'bottom' | 'top' | 'fullscreen';
export type PanelHeight = 'compact' | 'medium' | 'large' | 'full';
export type FontSize = 'sm' | 'md' | 'lg' | 'xl';
export type FontFamily = 'sans' | 'mono';
export type AutoSaveMode = 'exit' | 'idle' | 'blur' | 'manual';
export type EditorNavMode = 'accessories' | 'footer' | 'off';
export type BatchActionId =
  | 'enable'
  | 'disable'
  | 'green'
  | 'blue'
  | 'purple'
  | 'order'
  | 'position'
  | 'group'
  | 'transfer'
  | 'replace'
  | 'export'
  | 'import'
  | 'delete';

export const DEFAULT_BATCH_PINNED_ACTIONS: BatchActionId[] = [
  'enable',
  'disable',
  'green',
  'blue',
  'order',
  'delete',
];

export const BATCH_ACTION_META: ReadonlyArray<{
  id: BatchActionId;
  label: string;
  title: string;
  icon?: string;
  dotClass?: string;
  danger?: boolean;
}> = [
  { id: 'enable', label: '启用', title: '批量启用', icon: 'fa-solid fa-circle-check' },
  { id: 'disable', label: '停用', title: '批量停用', icon: 'fa-solid fa-ban' },
  { id: 'green', label: '绿灯', title: '批量设为绿灯 (按词触发)', dotClass: 'dot-green' },
  { id: 'blue', label: '蓝灯', title: '批量设为蓝灯 (常驻注入)', dotClass: 'dot-blue' },
  { id: 'purple', label: '紫灯', title: '批量设为链接 (紫灯向量化)', dotClass: 'dot-purple' },
  { id: 'order', label: '顺序', title: '批量调整顺序 (起始值与递增步长)', icon: 'fa-solid fa-arrow-down-1-9' },
  { id: 'position', label: '位置深度', title: '批量修改插入位置与深度', icon: 'fa-solid fa-location-dot' },
  { id: 'group', label: '分组', title: '批量修改分组', icon: 'fa-solid fa-folder' },
  { id: 'transfer', label: '跨书转移', title: '跨世界书批量复制 / 移动', icon: 'fa-solid fa-share-from-square' },
  { id: 'replace', label: '查找替换', title: '全局查找与批量替换', icon: 'fa-solid fa-repeat' },
  { id: 'export', label: '导出', title: '导出 JSON', icon: 'fa-solid fa-file-export' },
  { id: 'import', label: '导入', title: '导入 JSON', icon: 'fa-solid fa-file-import' },
  { id: 'delete', label: '删除', title: '批量删除', icon: 'fa-solid fa-trash-can', danger: true },
];

export const ALL_BATCH_ACTION_IDS: BatchActionId[] = BATCH_ACTION_META.map(m => m.id);

export interface CustomSymbol {
  id: string;
  label: string;
  insertText: string;
}

export const DEFAULT_SYMBOLS: CustomSymbol[] = [
  { id: '1', label: 'Tab', insertText: '  ' },
  { id: '2', label: '#', insertText: '# ' },
  { id: '3', label: '*', insertText: '* ' },
  { id: '4', label: '-', insertText: '- ' },
  { id: '5', label: '::', insertText: ':: ' },
  { id: '6', label: '{}', insertText: '{}' },
  { id: '7', label: '「」', insertText: '「」' },
  { id: '8', label: '“”', insertText: '“”' },
  { id: '9', label: '【】', insertText: '【】' },
  { id: '10', label: '<>', insertText: '<>' },
];

export interface ExtensionSettings {
  enabled: boolean;
  theme: ThemeName;
  panelPosition: PanelPosition;
  panelHeight: PanelHeight;
  fontSize: FontSize;
  fontFamily: FontFamily;
  showSymbolBar: boolean;
  customSymbols: CustomSymbol[];
  autoSave: boolean;
  autoSaveMode: AutoSaveMode;
  autoSaveDelay: number;
  showTopBar: boolean;
  showQuickReply: boolean;
  showOrb: boolean;
  showWorldDrawerBtn: boolean;
  showVectorized: boolean;
  editorDefaultExpandAccessories: boolean;
  editorShowStatusLight: boolean;
  editorShowStats: boolean;
  editorShowAdvancedDrawer: boolean;
  editorShowPosition: boolean;
  editorShowOrder: boolean;
  editorShowProbability: boolean;
  editorShowSelectiveLogic: boolean;
  editorShowScanDepth: boolean;
  editorShowRecursion: boolean;
  editorShowAutomation: boolean;
  editorShowInclusionGroup: boolean;
  editorNavMode: EditorNavMode;
  batchPinnedActions: BatchActionId[];
  replaceNativeWorldBook: boolean;
  /** 角色卡更新世界书时接管原生覆盖，弹出差异对比与合并 */
  cardLoreTakeover: boolean;
  /** 覆盖/恢复前自动整本备份旧版世界书 */
  cardLoreAutoBackup: boolean;
}

const SETTINGS_KEY = 'st_fluent_lorebook_settings';

export function defaultSettings(): ExtensionSettings {
  return {
    enabled: true,
    theme: 'pearl',
    panelPosition: 'center',
    panelHeight: 'large',
    fontSize: 'md',
    fontFamily: 'sans',
    showSymbolBar: true,
    customSymbols: JSON.parse(JSON.stringify(DEFAULT_SYMBOLS)),
    autoSave: true,
    autoSaveMode: 'exit',
    autoSaveDelay: 3000,
    showTopBar: false,
    showQuickReply: false,
    showOrb: false,
    showWorldDrawerBtn: true,
    showVectorized: false,
    editorDefaultExpandAccessories: false,
    editorShowStatusLight: true,
    editorShowStats: true,
    editorShowAdvancedDrawer: true,
    editorShowPosition: true,
    editorShowOrder: true,
    editorShowProbability: true,
    editorShowSelectiveLogic: true,
    editorShowScanDepth: false,
    editorShowRecursion: true,
    editorShowAutomation: false,
    editorShowInclusionGroup: false,
    editorNavMode: 'accessories',
    batchPinnedActions: [...DEFAULT_BATCH_PINNED_ACTIONS],
    replaceNativeWorldBook: false,
    cardLoreTakeover: true,
    cardLoreAutoBackup: true,
  };
}

function normalize(raw: unknown): ExtensionSettings {
  if (!raw || typeof raw !== 'object') return defaultSettings();
  const d = defaultSettings();
  const obj = raw as Partial<ExtensionSettings>;

  const validThemes: ThemeName[] = [
    'obsidian',
    'midnight',
    'sepia',
    'slate',
    'pearl',
    'cloud_milk',
    'matcha_sand',
    'sunset_blush',
    'pale_marine',
    'day',
    'night',
    'pastel',
    'lake_green',
    'cyber_neon',
    'crimson_night',
    'st',
  ];
  const validPositions: PanelPosition[] = ['center', 'bottom', 'top', 'fullscreen'];
  const validHeights: PanelHeight[] = ['compact', 'medium', 'large', 'full'];
  const validFontSizes: FontSize[] = ['sm', 'md', 'lg', 'xl'];
  const validFontFamilies: FontFamily[] = ['sans', 'mono'];
  const validSaveModes: AutoSaveMode[] = ['exit', 'idle', 'blur', 'manual'];
  const validNavModes: EditorNavMode[] = ['accessories', 'footer', 'off'];

  const batchPinnedActions = Array.isArray(obj.batchPinnedActions)
    ? Array.from(
        new Set(
          obj.batchPinnedActions.filter((id): id is BatchActionId =>
            ALL_BATCH_ACTION_IDS.includes(id as BatchActionId),
          ),
        ),
      )
    : [...DEFAULT_BATCH_PINNED_ACTIONS];

  const customSymbols = Array.isArray(obj.customSymbols) && obj.customSymbols.length > 0
    ? obj.customSymbols.map((s, i) => ({
        id: String(s?.id || i),
        label: String(s?.label || ''),
        insertText: String(s?.insertText || ''),
      })).filter(s => s.label)
    : JSON.parse(JSON.stringify(DEFAULT_SYMBOLS));

  return {
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : d.enabled,
    theme: validThemes.includes(obj.theme as ThemeName) ? (obj.theme as ThemeName) : d.theme,
    panelPosition: validPositions.includes(obj.panelPosition as PanelPosition) ? (obj.panelPosition as PanelPosition) : d.panelPosition,
    panelHeight: validHeights.includes(obj.panelHeight as PanelHeight) ? (obj.panelHeight as PanelHeight) : d.panelHeight,
    fontSize: validFontSizes.includes(obj.fontSize as FontSize) ? (obj.fontSize as FontSize) : d.fontSize,
    fontFamily: validFontFamilies.includes(obj.fontFamily as FontFamily) ? (obj.fontFamily as FontFamily) : d.fontFamily,
    showSymbolBar: typeof obj.showSymbolBar === 'boolean' ? obj.showSymbolBar : d.showSymbolBar,
    customSymbols,
    autoSave: typeof obj.autoSave === 'boolean' ? obj.autoSave : d.autoSave,
    autoSaveMode: validSaveModes.includes(obj.autoSaveMode as AutoSaveMode) ? (obj.autoSaveMode as AutoSaveMode) : d.autoSaveMode,
    autoSaveDelay: typeof obj.autoSaveDelay === 'number' ? obj.autoSaveDelay : d.autoSaveDelay,
    showTopBar: typeof obj.showTopBar === 'boolean' ? obj.showTopBar : d.showTopBar,
    showQuickReply: typeof obj.showQuickReply === 'boolean' ? obj.showQuickReply : d.showQuickReply,
    showOrb: typeof obj.showOrb === 'boolean' ? obj.showOrb : d.showOrb,
    showWorldDrawerBtn: typeof obj.showWorldDrawerBtn === 'boolean' ? obj.showWorldDrawerBtn : d.showWorldDrawerBtn,
    showVectorized: typeof obj.showVectorized === 'boolean' ? obj.showVectorized : d.showVectorized,
    editorDefaultExpandAccessories: typeof obj.editorDefaultExpandAccessories === 'boolean' ? obj.editorDefaultExpandAccessories : d.editorDefaultExpandAccessories,
    editorShowStatusLight: typeof obj.editorShowStatusLight === 'boolean' ? obj.editorShowStatusLight : d.editorShowStatusLight,
    editorShowStats: typeof obj.editorShowStats === 'boolean' ? obj.editorShowStats : d.editorShowStats,
    editorShowAdvancedDrawer: typeof obj.editorShowAdvancedDrawer === 'boolean' ? obj.editorShowAdvancedDrawer : d.editorShowAdvancedDrawer,
    editorShowPosition: typeof obj.editorShowPosition === 'boolean' ? obj.editorShowPosition : d.editorShowPosition,
    editorShowOrder: typeof obj.editorShowOrder === 'boolean' ? obj.editorShowOrder : d.editorShowOrder,
    editorShowProbability: typeof obj.editorShowProbability === 'boolean' ? obj.editorShowProbability : d.editorShowProbability,
    editorShowSelectiveLogic: typeof obj.editorShowSelectiveLogic === 'boolean' ? obj.editorShowSelectiveLogic : d.editorShowSelectiveLogic,
    editorShowScanDepth: typeof obj.editorShowScanDepth === 'boolean' ? obj.editorShowScanDepth : d.editorShowScanDepth,
    editorShowRecursion: typeof obj.editorShowRecursion === 'boolean' ? obj.editorShowRecursion : d.editorShowRecursion,
    editorShowAutomation: typeof obj.editorShowAutomation === 'boolean' ? obj.editorShowAutomation : d.editorShowAutomation,
    editorShowInclusionGroup: typeof obj.editorShowInclusionGroup === 'boolean' ? obj.editorShowInclusionGroup : d.editorShowInclusionGroup,
    editorNavMode: validNavModes.includes(obj.editorNavMode as EditorNavMode)
      ? (obj.editorNavMode as EditorNavMode)
      : d.editorNavMode,
    batchPinnedActions,
    replaceNativeWorldBook: typeof obj.replaceNativeWorldBook === 'boolean' ? obj.replaceNativeWorldBook : d.replaceNativeWorldBook,
    cardLoreTakeover: typeof obj.cardLoreTakeover === 'boolean' ? obj.cardLoreTakeover : d.cardLoreTakeover,
    cardLoreAutoBackup: typeof obj.cardLoreAutoBackup === 'boolean' ? obj.cardLoreAutoBackup : d.cardLoreAutoBackup,
  };
}

export const extensionSettings = reactive<ExtensionSettings>(defaultSettings());

// Hydration 状态守门标志
let isReady = false;
const readyCallbacks: Array<() => void> = [];

export function onSettingsReady(cb: () => void): void {
  if (isReady) cb();
  else readyCallbacks.push(cb);
}

/**
 * 从 SillyTavern 的 extensionSettings (服务端 settings.json) 中水合加载配置。
 */
export function hydrateSettings(): void {
  if (isReady) return;
  const ctx = getContext();
  if (!ctx?.extensionSettings) return;

  const stored = ctx.extensionSettings[SETTINGS_KEY];
  if (stored && typeof stored === 'object') {
    Object.assign(extensionSettings, normalize(stored));
  } else {
    // 首次初始化
    ctx.extensionSettings[SETTINGS_KEY] = JSON.parse(JSON.stringify(extensionSettings));
    ctx.saveSettingsDebounced?.();
  }

  isReady = true;
  for (const cb of readyCallbacks.splice(0)) {
    try {
      cb();
    } catch {
      /* ignore */
    }
  }
}

// 深度监听，自动防抖写回服务端
watch(
  extensionSettings,
  () => {
    if (!isReady) return;
    const ctx = getContext();
    if (!ctx?.extensionSettings) return;
    ctx.extensionSettings[SETTINGS_KEY] = JSON.parse(JSON.stringify(extensionSettings));
    ctx.saveSettingsDebounced?.();
  },
  { deep: true },
);
