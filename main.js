const { Plugin, ItemView, Notice, Setting, PluginSettingTab, Platform, normalizePath, setIcon, requestUrl } = require("obsidian");

const VIEW_TYPE_NABZ = "nabz-dev-hub-view";

const STANDARD_PLUGIN_FILES = new Set([
  "main.js",
  "styles.css",
  "manifest.json",
  "versions.json",
  "data.json"
]);

const COMMUNITY_PLUGINS_JSON = "https://raw.githubusercontent.com/obsidianmd/obsidian-releases/master/community-plugins.json";
const COMMUNITY_STATS_JSON = "https://raw.githubusercontent.com/obsidianmd/obsidian-releases/master/community-plugin-stats.json";

const PERSIAN_CHAR_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const PERSIAN_WORD_GLOBAL_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]+/g;
const OBSIDIAN_WORD_REGEX = /(obsidian|ابسیدین|آبسیدین|ابسیدیان|آبسیدیان)/i;
const SEMVER_REGEX = /^\d+\.\d+\.\d+$/;
const PLUGIN_ID_REGEX = /^[a-z0-9-]+$/;

const DEFAULT_COLLAPSED_SECTIONS = {
  quickOpen: false,
  github: false,
  dropzone: false,
  actions: false,
  backups: true
};

const DEFAULT_SETTINGS = {
  language: "en", // "en" | "fa"
  pinnedPlugins: [],
  activePluginId: "",
  showStatusBar: true,
  showStatusBarReload: true,
  autoCheckGitHubOnOpen: true,
  promptRenameNonStandard: true,
  warnPluginMismatch: true,
  enforceManifestMaxDesc: true,
  manifestMaxDescLength: 250,
  // Developer Default Profile Presets
  defaultAuthor: "",
  defaultGithubUser: "",
  defaultAuthorUrl: "",
  defaultFundingUrl: "",
  defaultMinAppVersion: "1.5.0",
  defaultIsDesktopOnly: false,
  autoFillManifestDefaults: true,
  // Workflow & Backups
  autoReloadOnDrop: true,
  autoBackupOnDrop: true,
  includeDataInBackup: false,
  maxBackupsPerPlugin: 10,
  exportDir: "~/Downloads",
  mobileExportDir: "Nabz-Releases",
  exportAsZip: true,
  collapsedSections: Object.assign({}, DEFAULT_COLLAPSED_SECTIONS),
  customRepos: {},
  customCommunityUrls: {},
  // Source Project Builder (Desktop)
  autoBuildSourceZip: true,
  buildWorkDir: "~/Nabz-Builds",
  keepSourceAfterBuild: true,
  runTestsBeforeInstall: false,
  customNodeBinPath: "",
  customSourceDirs: {}
};

// ======================================================
// Pure-JS Cross-Platform ZIP Reader & Writer (iOS / Android / Desktop)
// ======================================================
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function computeCrc32(bytes) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

async function inflateRawBytes(compressedBytes) {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("DecompressionStream is not supported on this device.");
  }
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  const writePromise = writer.write(compressedBytes).then(() => writer.close());
  const reader = ds.readable.getReader();
  const chunks = [];
  let totalLen = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    totalLen += value.byteLength;
  }
  await writePromise;
  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function extractZipBuffer(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder("utf-8");

  let eocdOffset = -1;
  const minScan = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minScan; i--) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset === -1) {
    throw new Error("Invalid ZIP archive (EOCD header not found).");
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  const rawEntries = [];
  let ptr = cdOffset;

  for (let idx = 0; idx < totalEntries && ptr + 46 <= bytes.length; idx++) {
    const sig = view.getUint32(ptr, true);
    if (sig !== 0x02014b50) break;

    const method = view.getUint16(ptr + 10, true);
    const compressedSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);

    const entryPath = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    if (!entryPath || entryPath.endsWith("/") || entryPath.includes("__MACOSX")) continue;

    if (localHeaderOffset + 30 > bytes.length) continue;
    const localSig = view.getUint32(localHeaderOffset, true);
    if (localSig !== 0x04034b50) continue;

    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;

    if (dataEnd > bytes.length) continue;
    const compressedSlice = bytes.subarray(dataStart, dataEnd);

    let fileData;
    if (method === 0) {
      fileData = new Uint8Array(compressedSlice);
    } else if (method === 8) {
      fileData = await inflateRawBytes(compressedSlice);
    } else {
      throw new Error(`Unsupported ZIP compression method (${method}) for ${entryPath}`);
    }

    rawEntries.push({ entryPath, data: fileData });
  }

  const topSegments = new Set(
    rawEntries
      .map(e => e.entryPath.split("/")[0])
      .filter(Boolean)
  );
  const allHaveSlash = rawEntries.length > 0 && rawEntries.every(e => e.entryPath.includes("/"));
  const stripPrefix = (allHaveSlash && topSegments.size === 1)
    ? Array.from(topSegments)[0] + "/"
    : "";

  const files = [];
  for (const item of rawEntries) {
    const cleanRel = stripPrefix && item.entryPath.startsWith(stripPrefix)
      ? item.entryPath.slice(stripPrefix.length)
      : item.entryPath;

    if (!cleanRel || cleanRel.includes("/")) continue;
    const baseName = cleanRel.trim();
    if (!baseName || baseName.startsWith(".")) continue;
    files.push({ name: baseName, data: item.data });
  }

  return files;
}

async function extractZipTreeBuffer(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder("utf-8");

  let eocdOffset = -1;
  const minScan = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minScan; i--) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset === -1) {
    throw new Error("Invalid ZIP archive (EOCD header not found).");
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  const rawEntries = [];
  let ptr = cdOffset;

  for (let idx = 0; idx < totalEntries && ptr + 46 <= bytes.length; idx++) {
    const sig = view.getUint32(ptr, true);
    if (sig !== 0x02014b50) break;

    const method = view.getUint16(ptr + 10, true);
    const compressedSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);

    const entryPath = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen)).replace(/\\/g, "/");
    ptr += 46 + nameLen + extraLen + commentLen;

    if (!entryPath || entryPath.endsWith("/") || entryPath.includes("__MACOSX")) continue;
    const basePart = entryPath.split("/").pop();
    if (basePart === ".DS_Store") continue;

    if (localHeaderOffset + 30 > bytes.length) continue;
    const localSig = view.getUint32(localHeaderOffset, true);
    if (localSig !== 0x04034b50) continue;

    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;

    if (dataEnd > bytes.length) continue;
    const compressedSlice = bytes.subarray(dataStart, dataEnd);

    let fileData;
    if (method === 0) {
      fileData = new Uint8Array(compressedSlice);
    } else if (method === 8) {
      fileData = await inflateRawBytes(compressedSlice);
    } else {
      throw new Error(`Unsupported ZIP compression method (${method}) for ${entryPath}`);
    }

    rawEntries.push({ entryPath, data: fileData });
  }

  const topSegments = new Set(
    rawEntries
      .map(e => e.entryPath.split("/")[0])
      .filter(Boolean)
  );
  const allHaveSlash = rawEntries.length > 0 && rawEntries.every(e => e.entryPath.includes("/"));
  const stripPrefix = (allHaveSlash && topSegments.size === 1)
    ? Array.from(topSegments)[0] + "/"
    : "";

  const entries = [];
  for (const item of rawEntries) {
    let cleanRel = stripPrefix && item.entryPath.startsWith(stripPrefix)
      ? item.entryPath.slice(stripPrefix.length)
      : item.entryPath;

    cleanRel = cleanRel.replace(/^\/+/, "").trim();
    if (!cleanRel) continue;
    // Zip-Slip guard: reject path traversal segments
    const segs = cleanRel.split("/");
    if (segs.some(s => s === ".." || s === "")) continue;

    entries.push({ path: cleanRel, data: item.data });
  }

  return entries;
}

function analyzeZipTreeEntries(entries) {
  const rootMap = new Map();
  let hasSrcDir = false;
  for (const e of entries) {
    if (!e.path.includes("/")) {
      rootMap.set(e.path, e.data);
    } else if (e.path.startsWith("src/")) {
      hasSrcDir = true;
    }
  }
  const hasManifest = rootMap.has("manifest.json");
  const hasMainJs = rootMap.has("main.js");
  const hasPackageJson = rootMap.has("package.json");

  let manifestObj = null;
  if (hasManifest) {
    try {
      manifestObj = JSON.parse(new TextDecoder("utf-8").decode(rootMap.get("manifest.json")));
    } catch (e) {}
  }

  let packageObj = null;
  if (hasPackageJson) {
    try {
      packageObj = JSON.parse(new TextDecoder("utf-8").decode(rootMap.get("package.json")));
    } catch (e) {}
  }

  const hasBuildScript = !!(packageObj && packageObj.scripts && packageObj.scripts.build);
  const isSourceProject = hasPackageJson && (!hasMainJs && (hasBuildScript || hasSrcDir));
  const canAlsoBuild = hasPackageJson && (hasBuildScript || hasSrcDir);

  const rootFiles = [];
  for (const [name, data] of rootMap.entries()) {
    if (!name.startsWith(".")) {
      rootFiles.push({ name, data });
    }
  }

  return {
    entries,
    rootFiles,
    hasManifest,
    hasMainJs,
    hasPackageJson,
    hasBuildScript,
    hasSrcDir,
    isSourceProject,
    canAlsoBuild,
    manifestObj,
    packageObj
  };
}

function buildZipBuffer(files) {
  const encoder = new TextEncoder();
  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1F) << 11) |
    ((now.getMinutes() & 0x3F) << 5) |
    ((Math.floor(now.getSeconds() / 2)) & 0x1F);
  const dosDate =
    (((Math.max(1980, now.getFullYear()) - 1980) & 0x7F) << 9) |
    (((now.getMonth() + 1) & 0x0F) << 5) |
    (now.getDate() & 0x1F);

  const localChunks = [];
  const cdChunks = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const data = file.data instanceof Uint8Array ? file.data : new Uint8Array(file.data);
    const crc = computeCrc32(data);

    const lfh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lfh.set(nameBytes, 30);

    localChunks.push(lfh, data);

    const cdh = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cdh.set(nameBytes, 46);

    cdChunks.push(cdh);
    offset += lfh.length + data.length;
  }

  const cdOffset = offset;
  let cdSize = 0;
  for (const c of cdChunks) cdSize += c.length;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, cdOffset, true);
  ev.setUint16(20, 0, true);

  const totalSize = cdOffset + cdSize + eocd.length;
  const result = new Uint8Array(totalSize);
  let pos = 0;
  for (const chunk of localChunks) {
    result.set(chunk, pos);
    pos += chunk.length;
  }
  for (const chunk of cdChunks) {
    result.set(chunk, pos);
    pos += chunk.length;
  }
  result.set(eocd, pos);
  return result;
}

const TRANSLATIONS = {
  fa: {
    appName: "نبض",
    ribbonTooltip: "نبض — میزکار دولوپر پلاگین‌ها",
    cmdOpenSidebar: "باز کردن نبض در سایدبار",
    cmdQuickReload: "ریلود سریع پلاگین فعال",
    noActivePlugin: "هیچ پلاگین فعالی انتخاب نشده است.",
    sbOpenTooltip: "باز کردن نبض در سایدبار",
    sbSelectTooltip: "انتخاب پلاگین برای توسعه",
    sbReloadTooltip: (name) => `ریلود سریع ${name}`,
    mobileBadge: "موبایل",
    desktopBadge: "دسکتاپ",
    btnBack: "بازگشت",
    managePlugins: "+ پلاگین‌ها",
    closePluginList: "بستن لیست",
    installNewPluginBtn: "+ نصب پلاگین",
    secHeaderQuickOpen: "ادیتور و فایل‌ها",
    secHeaderGithub: "گیت‌هاب و همگام‌سازی",
    secHeaderDropzone: "جایگزینی فایل‌ها (Drop / ZIP)",
    secHeaderActions: "ابزارهای سریع",
    secHeaderBackups: (n) => `نسخه‌های بکاپ (${n})`,
    mismatchTitle: "🚨 هشدار عدم تطابق پلاگین!",
    mismatchManifestId: (targetId, incomingId, incomingName) =>
      `فایل manifest.json ورودی متعلق به پلاگین «${incomingName || incomingId}» (${incomingId}) است، اما الان تب «${targetId}» انتخاب شده است!`,
    mismatchCodeHint: (targetId, detectedId) =>
      `در محتوای کدهای ورودی نام یا شناسه «${detectedId}» دیده شد که با پلاگین فعلی («${targetId}») همخوانی ندارد.`,
    mismatchSwitchBtn: (name) => `انتقال به تب «${name}» و جایگزینی`,
    mismatchInstallNewBtn: (name) => `نصب به عنوان پلاگین جدید (${name})`,
    mismatchForceBtn: "همینجا جایگزین کن (با مسئولیت خودم)",
    mismatchCancelBtn: "لغو عملیات",
    installModalTitle: "نصب پلاگین جدید",
    installGhTitle: "دانلود و نصب مستقیم از گیت‌هاب",
    installGhPlaceholder: "github.com/username/repo-name",
    installGhBtn: "دانلود و نصب",
    installGhFetching: "در حال دانلود فایل‌های پلاگین از گیت‌هاب...",
    installOrDivider: "یا نصب از فایل‌های محلی / ZIP",
    installDropTitle: "فایل ZIP یا فایل‌های پلاگین رو انتخاب کن یا اینجا بکش",
    installDropSub: "main.js • manifest.json • styles.css • *.zip (یکجا یا تک‌تک)",
    installSuccess: (name, id) => `🎉 پلاگین «${name}» (${id}) نصب، فعال و به نبض اضافه شد.`,
    installMissingFiles: "❌ برای نصب پلاگین، هر دو فایل manifest.json معتبر و main.js الزامی هستند.",
    installNeedManifest: "⚠️ فایل main.js اضافه شد! لطفاً فایل manifest.json این پلاگین را هم اضافه کن تا نصب کامل شود.",
    installNeedMain: "⚠️ فایل manifest.json اضافه شد! لطفاً فایل main.js این پلاگین را هم اضافه کن تا نصب کامل شود.",
    installInvalidManifest: "❌ فایل manifest.json معتبر نیست (یا فیلد id ندارد). لطفاً فایل صحیح را جایگزین کن.",
    installReadyHint: "✅ فایل‌های ضروری کامل است. می‌توانی styles.css را هم اضافه کنی یا همین الان نصب را بزنی.",
    installStatusAdded: "اضافه شد",
    installStatusMissing: "الزامی (هنوز اضافه نشده)",
    installStatusOptional: "اختیاری",
    installActionBtn: "نصب و فعال‌سازی پلاگین",
    installClearBtn: "پاک کردن لیست",
    selectPluginsTitle: "پلاگین‌هایی که توسعه میدی رو انتخاب یا مدیریت کن:",
    searchPlaceholder: "جستجوی نام یا شناسه پلاگین...",
    filterAll: "همه",
    filterEnabled: "فعال",
    filterDisabled: "غیرفعال",
    add: "پین",
    remove: "حذف پین",
    selfTag: "خودِ نبض",
    statusEnabled: "فعال",
    statusDisabled: "غیرفعال",
    pluginEnabledNotice: (name) => `✅ پلاگین «${name}» فعال شد.`,
    pluginDisabledNotice: (name) => `⏸️ پلاگین «${name}» غیرفعال شد.`,
    lastUpdatedLocal: "تغییر محلی:",
    lastUpdatedGh: "انتشار گیت‌هاب:",
    neverUpdated: "نامشخص",
    timeJustNow: "همین الان",
    timeMinsAgo: (n) => `${n} دقیقه پیش`,
    timeHoursAgo: (n) => `${n} ساعت پیش`,
    timeDaysAgo: (n) => `${n} روز پیش`,
    hotReloadOn: "Hot Reload فعال",
    hotReloadOff: "Hot Reload",
    hotReloadStarted: (name) => `👀 پایش خودکار (Hot Reload) برای «${name}» فعال شد.`,
    hotReloadStopped: (name) => `⏹️ پایش خودکار برای «${name}» متوقف شد.`,
    hotReloadTriggered: (name, file) => `⚡ تغییر در ${file} تشخیص داده شد — ریلود «${name}»...`,
    btnCopyInfo: "کپی مشخصات",
    infoCopiedNotice: "📋 مشخصات فنی پلاگین در کلیپ‌بورد کپی شد.",
    save: "ذخیره",
    manifestNotFound: "پوشه یا manifest.json این پلاگین پیدا نشد.",
    repoNotSet: "لینک ریپوی گیت‌هاب ثبت نشده",
    releasesLinkLabel: "Releases",
    releasesLinkTooltip: "باز کردن صفحه Releases در گیت‌هاب",
    editLink: "ویرایش لینک‌ها",
    close: "بستن",
    repoUrlLabel: "لینک ریپوی گیت‌هاب:",
    btnUseDefaultRepo: "پیشنهاد از پروفایل گیت‌هاب",
    defaultRepoAppliedNotice: (url) => `✨ آدرس پیش‌فرض ریپو قرار داده شد: ${url}`,
    noDefaultGhUserNotice: "⚠️ ابتدا نام کاربری گیت‌هاب را در تنظیمات پلاگین وارد کن.",
    autoReleaseHint: "آدرس Releases به صورت خودکار از روی لینک ریپو (/releases) ساخته می‌شود. لینک ثبت‌شده پس از ذخیره دائمی می‌ماند.",
    communityUrlLabel: "لینک کامیونیتی:",
    repoPlaceholder: "github.com/username/repo-name",
    communityPlaceholder: "obsidian.md/plugins?id=plugin-id",
    clear: "پاک کردن",
    saveAndCheckGh: "ذخیره و بررسی گیت‌هاب",
    linksSaved: "✅ لینک‌ها ذخیره شدند.",
    checkingGh: "در حال بررسی...",
    ghErrorShort: "GH: خطا",
    ghCheckTooltip: "بررسی نسخه و تطابق فایل‌های گیت‌هاب",
    ghVersionNotice: (v, src) => `🌐 نسخه گیت‌هاب: v${v} (${src})`,
    ghSourceTooltip: (src) => `منبع: ${src} — کلیک برای باز کردن`,
    ghNoUrl: "لینک گیت‌هاب ثبت نشده است",
    ghInvalidUrl: "فرمت لینک گیت‌هاب معتبر نیست",
    ghNotFound: "نسخه‌ای در گیت‌هاب پیدا نشد",
    ghFetchError: "خطا در ارتباط با گیت‌هاب",
    btnDownloadGh: "آپدیت از گیت‌هاب",
    ghDownloadingNotice: "⏳ در حال دانلود آخرین نسخه پلاگین از گیت‌هاب...",
    ghDownloadedNotice: (ver, src, files) => `📥 نسخه v${ver} از گیت‌هاب (${src}) دانلود و جایگزین شد: ${files}`,
    ghDownloadFailed: (err) => `❌ خطا در دانلود از گیت‌هاب: ${err}`,
    ghDownloadMissingFiles: "فایل‌های manifest.json یا main.js در ریلیز یا برنچ گیت‌هاب پیدا نشدند.",
    openMainTooltip: "باز کردن main.js در ادیتور پیش‌فرض (مثل VS Code)",
    openStylesTooltip: "باز کردن styles.css در ادیتور پیش‌فرض (مثل VS Code)",
    openFolderTooltip: "باز کردن پوشه پلاگین در فایل‌منیجر سیستم",
    fileNotFoundNotice: (name) => `⚠️ فایل ${name} در پوشه این پلاگین وجود ندارد.`,
    openedInEditorNotice: (name) => `🚀 فایل ${name} در برنامه پیش‌فرض باز شد.`,
    syncCheckTitle: "تطابق فایل‌های Repo و Release:",
    syncAllOk: "✅ یکسان (Repo == Release)",
    syncMismatch: "⚠️ مغایرت بین Repo و Release",
    syncNoRelease: "ریلیزی در گیت‌هاب یافت نشد",
    syncManifestVer: "نسخه manifest.json",
    syncMainJs: "فایل main.js",
    syncStylesCss: "فایل styles.css",
    syncMatched: "یکسان",
    syncDiff: "متفاوت",
    syncMissingInRepo: "در Repo نیست",
    syncMissingInRel: "در Release نیست",
    syncNone: "ندارد",
    btnCommunity: "کامیونیتی",
    btnPluginInfo: "مشخصات و آمار",
    infoModalTitle: (name) => `مشخصات و آمار: ${name}`,
    infoLoadingStats: "در حال دریافت آمار از مارکت رسمی...",
    infoDownloadsTotal: "تعداد کل دانلود:",
    infoNotInStore: "این پلاگین هنوز در مارکت رسمی ثبت نشده است.",
    infoAuthor: "توسعه‌دهنده:",
    infoMinApp: "حداقل نسخه برنامه:",
    infoLocalVer: "نسخه نصب‌شده:",
    infoGhVer: "نسخه گیت‌هاب:",
    infoStoreVer: "نسخه مارکت:",
    infoDescription: "توضیحات:",
    infoLocalFiles: "فایل‌های موجود در پوشه پلاگین:",
    dropTitle: "فایل‌های جدید یا فایل ZIP رو انتخاب کن یا اینجا بکش",
    dropSub: "main.js • styles.css • manifest.json • *.zip",
    chkBackupOnDrop: "ذخیره بکاپ قبل از جایگزینی",
    chkReloadOnDrop: "ریلود خودکار پس از جایگزینی",
    btnReload: "ریلود پلاگین",
    btnSettings: "تنظیمات پلاگین",
    btnFolder: "پوشه پلاگین",
    btnNewRelease: "ساخت Release",
    btnExportRelease: "خروجی Release",
    btnEditManifest: "اصلاح مانیفست",
    btnEditData: "ویرایش data.json",
    btnManualBackup: "بکاپ دستی",
    btnResetData: "ریست data.json",
    manifestBannerWarn: (count) => `⚠️ مانیفست ${count} ایراد دارد (کلمه Obsidian / متن فارسی / سقف کاراکتر یا فیلد اجباری) — برای اصلاح کلیک کن`,
    manifestEditorTitle: (id) => `اصلاح مانیفست (${id})`,
    manifestModeForm: "فرم ساختاریافته",
    manifestModeRaw: "JSON خام",
    manifestApplyProfileBtn: "درج مشخصات پیش‌فرض توسعه‌دهنده",
    manifestProfileAppliedNotice: "✨ مشخصات پیش‌فرض (توسعه‌دهنده، لینک‌ها و حداقل نسخه) روی مانیفست اعمال شد.",
    manifestNoProfileConfiguredNotice: "⚠️ هنوز مشخصات پیش‌فرضی در تنظیمات پلاگین ثبت نکرده‌ای.",
    manifestCheckOk: "✅ مانیفست کاملاً استاندارد است و آماده ثبت در انجمن می‌باشد.",
    manifestCheckIssuesTitle: "موارد الزامی نیازمند اصلاح:",
    manifestErrObsidianField: (field) => `کلمه «Obsidian» در فیلد «${field}» وجود دارد (انجمن این مورد را رد می‌کند).`,
    manifestWarnObsidianUrl: (field) => `کلمه «Obsidian» در آدرس «${field}» دیده شد (بهتر است در صورت امکان حذف شود).`,
    manifestErrPersianField: (field, sample) => `متن یا کاراکتر فارسی در فیلد «${field}» وجود دارد («${sample}») — مانیفست باید کاملاً انگلیسی باشد.`,
    manifestErrMissingField: (field) => `فیلد الزامی «${field}» خالی است.`,
    manifestErrIdFormat: "شناسه (id) فقط باید شامل حروف کوچک انگلیسی، اعداد و خط تیره (-) باشد.",
    manifestErrSemver: (field) => `فرمت نسخه در «${field}» باید به صورت X.Y.Z باشد (مثلاً 1.0.0).`,
    manifestErrDescTooLong: (curr, max) => `طول توضیحات (description) برابر با ${curr} کاراکتر است و از سقف مجاز (${max} کاراکتر) بیشتر شده است.`,
    manifestTipPeriod: "پیشنهاد: توضیحات (description) بهتر است با نقطه (.) تمام شود.",
    manifestAutoCleanBtn: "اصلاح خودکار موارد",
    manifestAutoCleanedNotice: "✨ موارد قابل اصلاح به صورت خودکار تمیز شدند. لطفاً نتیجه را بررسی و ذخیره کن.",
    manifestSaveBlockedNotice: "❌ ابتدا خطاهای الزامی مانیفست را برطرف کن تا امکان ذخیره فعال شود.",
    manifestSavedNotice: "✅ فایل manifest.json ذخیره شد.",
    manifestRequiredBadge: "الزامی",
    manifestFieldId: "شناسه پلاگین (id)",
    manifestFieldName: "نام پلاگین (name)",
    manifestFieldVersion: "نسخه (version)",
    manifestFieldMinApp: "حداقل نسخه برنامه (minAppVersion)",
    manifestFieldAuthor: "توسعه‌دهنده (author)",
    manifestFieldAuthorUrl: "لینک توسعه‌دهنده (authorUrl)",
    manifestFieldFundingUrl: "لینک حمایت مالی (fundingUrl)",
    manifestFieldDesktopOnly: "فقط نسخه دسکتاپ (isDesktopOnly)",
    manifestFieldDesc: "توضیحات انگلیسی (description)",
    manifestDescCounter: (curr, max) => `${curr} / ${max} کاراکتر`,
    reloadedNotice: (id, ms) => `✅ «${id}» ریلود شد (${ms}ms)`,
    reloadError: (msg) => `❌ خطا در ریلود پلاگین: ${msg}`,
    replacedNotice: (files) => `📥 جایگزین شد: ${files}`,
    readExtractError: (name, msg) => `❌ خطا در خواندن ${name}: ${msg}`,
    writeError: (name) => `❌ خطا در ذخیره ${name}`,
    versionSaved: (v) => `🚀 نسخه روی ${v} ذخیره شد.`,
    manualBackupSaved: "💾 بکاپ دستی با موفقیت ذخیره شد.",
    backupNotFound: "❌ پوشه بکاپ پیدا نشد.",
    restoredNotice: (v) => `⏪ نسخه ${v} بازگردانی شد.`,
    quickRollback: "⏪ برگشت به آخرین بکاپ",
    noBackups: "هنوز بکاپی برای این پلاگین ذخیره نشده است.",
    filesCount: (n) => `(${n} فایل)`,
    restore: "بازگردانی",
    delete: "حذف",
    exportSaved: (count, target) => `📦 ${count} فایل آماده انتشار در ${target} ذخیره شد.`,
    exportNone: "❌ فایلی برای خروجی گرفتن پیدا نشد.",
    dataNotFound: "فایل data.json برای این پلاگین وجود ندارد.",
    dataResetDone: "🗑️ فایل data.json ریست شد (نسخه قبلی در بکاپ‌ها ذخیره شد).",
    noLinkNotice: "لینک ثبت نشده است.",
    cannotOpenFolder: "امکان باز کردن پوشه در این دستگاه وجود ندارد.",
    renameTitle: "⚠️ نام فایل استاندارد نیست",
    renameDescBefore: "فایل ",
    renameDescAfter: " جزو نام‌های استاندارد پلاگین (main.js، styles.css، manifest.json) نیست. چطور ذخیره شود؟",
    newNameLabel: "نام جدید:",
    saveAsNew: (name) => `ذخیره با نام (${name})`,
    keepOriginal: (name) => `همینجوری ذخیره کن (${name})`,
    skipFile: "رد کردن فایل",
    dataModalTitle: (id) => `محتوای data.json (${id})`,
    formatJson: "مرتب‌سازی JSON",
    invalidJson: "❌ فرمت JSON معتبر نیست.",
    saveAndReload: "ذخیره و ریلود",
    dataSaved: "✅ فایل data.json ذخیره شد.",
    jsonError: (msg) => `❌ خطا در JSON: ${msg}`,
    settingsTitle: "تنظیمات نبض",
    secGeneral: "عمومی و رابط کاربری",
    secDevProfile: "پروفایل و مقادیر پیش‌فرض توسعه‌دهنده",
    secManifestRules: "قوانین اعتبارسنجی مانیفست",
    secWorkflow: "گردش کار و ایمنی جایگزینی فایل‌ها",
    secBackups: "بکاپ و بازگردانی",
    secExport: "خروجی انتشار (Release)",
    setLangName: "زبان رابط کاربری / Language",
    setLangDesc: "انتخاب زبان انگلیسی یا فارسی برای تمام بخش‌های پلاگین.",
    setShowSbName: "نمایش در نوار وضعیت (Status Bar)",
    setShowSbDesc: "نمایش نام و نسخه پلاگین فعال در پایین پنجره.",
    setShowSbReloadName: "دکمه ریلود سریع در نوار وضعیت",
    setShowSbReloadDesc: "نمایش آیکون رفرش کنار نام پلاگین در نوار وضعیت.",
    setAutoGhName: "بررسی خودکار گیت‌هاب و تطابق فایل‌ها",
    setAutoGhDesc: "با باز کردن نبض یا تغییر تب، نسخه و تطابق Repo و Release به صورت خودکار بررسی شود.",
    setDefAuthorName: "نام پیش‌فرض توسعه‌دهنده (author)",
    setDefAuthorDesc: "نام یا هندل انگلیسی شما که در manifest.json قرار می‌گیرد (مثلاً saeedghobadi).",
    setDefGhUserName: "نام کاربری گیت‌هاب (GitHub Username)",
    setDefGhUserDesc: "برای ساخت خودکار لینک ریپوهای جدید به شکل github.com/<username>/<plugin-id> استفاده می‌شود.",
    setDefAuthorUrlName: "لینک پیش‌فرض توسعه‌دهنده (authorUrl)",
    setDefAuthorUrlDesc: "آدرس پروفایل گیت‌هاب یا وب‌سایت شخصی شما (مثلاً https://github.com/saeedghobadi).",
    setDefFundingUrlName: "لینک پیش‌فرض حمایت مالی (fundingUrl)",
    setDefFundingUrlDesc: "آدرس صفحه حمایت مالی شما (مثلاً https://reymit.ir/username یا لینک‌های دیگر).",
    setDefMinAppName: "حداقل نسخه پیش‌فرض برنامه (minAppVersion)",
    setDefMinAppDesc: "نسخه پایه پیش‌فرض هنگام تکمیل مانیفست‌های جدید (مثلاً 1.5.0).",
    setDefDesktopOnlyName: "پیش‌فرض فقط دسکتاپ (isDesktopOnly)",
    setDefDesktopOnlyDesc: "مقدار پیش‌فرض isDesktopOnly برای پلاگین‌های جدید.",
    setAutoFillManifestName: "پر کردن خودکار فیلدهای خالی مانیفست از پروفایل",
    setAutoFillManifestDesc: "هنگام باز کردن صفحه اصلاح مانیفست، فیلدهای خالی (مثل author، authorUrl و fundingUrl) به صورت خودکار با مقادیر پروفایل شما پر شوند.",
    setEnforceMaxDescName: "محدودیت سقف کاراکتر توضیحات مانیفست",
    setEnforceMaxDescDesc: "در صورت بیشتر بودن طول description از حد مجاز انجمن، اخطار دهد و مانع ذخیره شود.",
    setMaxDescLenName: "حداکثر تعداد کاراکتر توضیحات (description)",
    setMaxDescLenDesc: "سقف مجاز استاندارد انجمن ابسیدین ۲۵۰ کاراکتر است.",
    setWarnMismatchName: "هشدار عدم تطابق پلاگین هنگام جایگزینی",
    setWarnMismatchDesc: "اگر فایل درگ‌شده یا دانلودشده متعلق به پلاگین دیگری باشد، قبل از بازنویسی هشدار دهد.",
    setPromptRenameName: "هشدار برای فایل‌های غیراستاندارد",
    setPromptRenameDesc: "اگر فایل انتخاب‌شده نامی غیر از main.js / styles.css / manifest.json داشت، برای تغییر نام سوال بپرسد.",
    setAutoBackupName: "بکاپ خودکار قبل از جایگزینی",
    setAutoBackupDesc: "پیش از جایگزین کردن فایل‌های جدید یا دانلود از گیت‌هاب، از نسخه فعلی کپی بگیرد.",
    setAutoReloadName: "ریلود خودکار پس از جایگزینی",
    setAutoReloadDesc: "بلافاصله بعد از کپی شدن فایل‌ها، دانلود از گیت‌هاب یا بازگردانی بکاپ، پلاگین را ریلود کند.",
    setMaxBackupsName: "حداکثر تعداد بکاپ برای هر پلاگین",
    setMaxBackupsDesc: "بکاپ‌های قدیمی‌تر از این تعداد به صورت خودکار حذف می‌شوند.",
    setIncludeDataName: "ذخیره data.json در بکاپ‌ها",
    setIncludeDataDesc: "فایل تنظیمات پلاگین هم همراه فایل‌های کد در بکاپ ذخیره شود.",
    setOpenBackupsName: "پوشه بکاپ‌ها",
    setOpenBackupsDesc: "باز کردن محل ذخیره بکاپ‌ها (در دسکتاپ) یا پاکسازی کامل آن‌ها.",
    btnOpenBackupsFolder: "باز کردن پوشه بکاپ‌ها",
    btnClearAllBackups: "حذف همه بکاپ‌ها",
    allBackupsCleared: "🧹 تمام بکاپ‌ها پاک شدند.",
    setExportDirName: "مسیر پیش‌فرض خروجی Release (دسکتاپ)",
    setExportDirDesc: "پوشه‌ای که فایل‌های آماده انتشار در دسکتاپ در آن ذخیره می‌شوند (مثلاً ~/Downloads).",
    setMobileExportDirName: "پوشه خروجی Release در والت (موبایل)",
    setMobileExportDirDesc: "پوشه‌ای داخل والت که فایل ZIP انتشار در موبایل آنجا ذخیره می‌شود.",
    setExportZipName: "خروجی به صورت فایل ZIP",
    setExportZipDesc: "در صورت فعال بودن، فایل‌های Release به صورت یک فایل .zip آماده می‌شوند." ,
    // Source Builder
    secBuildTitle: "ساخت و بیلد خودکار (Source Builder)",
    installDropSubBuilder: "main.js • manifest.json • styles.css • *.zip (بسته آماده یا سورس پروژه TypeScript)",
    dropSubBuilder: "main.js • styles.css • manifest.json • *.zip (آماده یا سورس TypeScript)",
    installLocalSrcTitle: "بیلد و نصب مستقیم از پوشه سورس محلی (دسکتاپ)",
    installLocalSrcPlaceholder: "~/Projects/my-plugin-source",
    installLocalSrcBrowse: "انتخاب پوشه",
    installLocalSrcBtn: "بیلد و نصب",
    buildDetectedNotice: (name) => `🛠️ پروژه سورس «${name}» شناسایی شد — شروع بیلد خودکار...`,
    buildDesktopOnlyNotice: "⚠️ بیلد سورس TypeScript (اجرای npm run build) فقط در نسخه دسکتاپ (مک، ویندوز، لینوکس) امکان‌پذیر است.",
    buildAlreadyRunning: "⏳ یک عملیات بیلد هم‌اکنون در حال اجراست. لطفاً صبر کن یا آن را لغو کن.",
    buildStatusRunning: "در حال بیلد...",
    buildStatusSuccess: "بیلد موفق",
    buildStatusError: "خطا در بیلد",
    buildStatusCancelled: "لغو شد",
    buildStepExtracting: "استخراج فایل‌های سورس...",
    buildStepNpmInstall: "نصب وابستگی‌ها (npm install)...",
    buildStepNpmTest: "اجرای تست‌ها (npm test)...",
    buildStepNpmBuild: "ساخت نسخه نهایی (npm run build)...",
    buildStepDeploying: "نصب و فعال‌سازی در ابسیدین...",
    buildStepDone: "بیلد و نصب با موفقیت انجام شد!",
    buildBtnCancel: "توقف بیلد",
    buildBtnCopyLog: "کپی لاگ",
    buildBtnOpenSrc: "پوشه سورس",
    buildBtnDismiss: "بستن",
    buildLogCopied: "📋 لاگ بیلد در کلیپ‌بورد کپی شد.",
    buildCancelledNotice: "🛑 عملیات بیلد متوقف شد.",
    buildFailedNotice: (msg) => `❌ خطا در بیلد پروژه: ${msg}`,
    buildSuccessNotice: (name, sec) => `🛠️ بیلد «${name}» با موفقیت انجام شد (${sec} ثانیه).`,
    buildMissingOutput: "پس از اتمام بیلد، فایل main.js یا manifest.json ساخته نشد.",
    buildNpmNotFound: "دستور npm پیدا نشد. مطمئن شو Node.js نصب است یا مسیر bin آن را در تنظیمات نبض وارد کن.",
    buildNoPackageJson: "فایل package.json در پوشه انتخاب‌شده پیدا نشد.",
    btnBuildFromSource: "بیلد و نصب مجدد",
    btnBuildFromSourceTooltip: "اجرای npm run build از پوشه سورس متصل و جایگزینی خودکار در پلاگین",
    btnLinkSourceDir: "اتصال پوشه سورس",
    btnOpenSourceDir: "پوشه سورس",
    sourceDirLinkedNotice: (dir) => `🔗 پوشه سورس متصل شد: ${dir}`,
    sourceDirMissingNotice: "⚠️ هنوز پوشه سورس محلی برای این پلاگین ثبت نشده است. پوشه سورس را انتخاب کن.",
    sourceDirNotFoundOnDisk: (dir) => `❌ پوشه سورس روی سیستم پیدا نشد: ${dir}`,
    btnForceReinstallDeps: "نصب مجدد node_modules",
    secBuilderSettings: "ساخت و بیلد خودکار سورس (دسکتاپ)",
    setAutoBuildZipName: "بیلد خودکار فایل‌های ZIP سورس پروژه",
    setAutoBuildZipDesc: "اگر فایل ZIP شامل package.json و سورس کد (بدون main.js) باشد، نبض به‌صورت خودکار npm install و npm run build را اجرا کرده و نصب می‌کند.",
    setBuildWorkDirName: "مسیر ذخیره و بیلد پروژه‌های ZIP",
    setBuildWorkDirDesc: "پوشه‌ای روی سیستم که سورس فایل‌های ZIP در آن استخراج و بیلد می‌شوند (مثلاً ~/Nabz-Builds).",
    setKeepSourceName: "نگهداری پوشه سورس پس از بیلد",
    setKeepSourceDesc: "در صورت فعال بودن، پوشه سورس نگه‌داشته می‌شود تا هر زمان با یک کلیک دوباره بیلد کنی یا در VS Code ویرایش نمایی.",
    setRunTestsName: "اجرای تست‌ها (npm test) قبل از نصب",
    setRunTestsDesc: "اگر در package.json اسکریپت test وجود داشت، پیش از نصب آن را اجرا کند.",
    setCustomNodePathName: "مسیر سفارشی Node / npm (اختیاری)",
    setCustomNodePathDesc: "اگر Node/npm به‌طور خودکار پیدا نشد، مسیر پوشه bin را وارد کن (در مک معمولاً /opt/homebrew/bin).",
    setTestNodeName: "بررسی وضعیت Node.js و npm",
    setTestNodeDesc: "تست می‌کند که آیا نبض می‌تواند npm را برای بیلد خودکار اجرا کند یا نه.",
    btnTestNode: "تست Node و npm",
    nodeCheckSuccess: (nodeV, npmV) => `✅ آماده بیلد! Node ${nodeV} • npm ${npmV}`,
    nodeCheckFailed: (err) => `❌ npm در دسترس نیست: ${err}`
  },
  en: {
    appName: "Nabz",
    ribbonTooltip: "Nabz — Plugin Dev Hub",
    cmdOpenSidebar: "Open Nabz in Sidebar",
    cmdQuickReload: "Quick Reload Active Plugin",
    noActivePlugin: "No active plugin selected.",
    sbOpenTooltip: "Open Nabz in Sidebar",
    sbSelectTooltip: "Select a plugin to develop",
    sbReloadTooltip: (name) => `Quick reload ${name}`,
    mobileBadge: "Mobile",
    desktopBadge: "Desktop",
    btnBack: "Back",
    managePlugins: "+ Plugins",
    closePluginList: "Close List",
    installNewPluginBtn: "+ Install Plugin",
    secHeaderQuickOpen: "Editor & Files",
    secHeaderGithub: "GitHub & Sync",
    secHeaderDropzone: "Deploy Files (Drop / ZIP)",
    secHeaderActions: "Quick Tools",
    secHeaderBackups: (n) => `Version Backups (${n})`,
    mismatchTitle: "🚨 Plugin Mismatch Warning!",
    mismatchManifestId: (targetId, incomingId, incomingName) =>
      `The incoming manifest.json belongs to "${incomingName || incomingId}" (${incomingId}), but "${targetId}" is currently selected!`,
    mismatchCodeHint: (targetId, detectedId) =>
      `The incoming files appear to belong to "${detectedId}", which does not match the active plugin "${targetId}".`,
    mismatchSwitchBtn: (name) => `Switch to "${name}" & Deploy`,
    mismatchInstallNewBtn: (name) => `Install as New Plugin (${name})`,
    mismatchForceBtn: "Overwrite Active Plugin Anyway",
    mismatchCancelBtn: "Cancel",
    installModalTitle: "Install New Plugin",
    installGhTitle: "Download & Install Directly from GitHub",
    installGhPlaceholder: "github.com/username/repo-name",
    installGhBtn: "Download & Install",
    installGhFetching: "Downloading plugin files from GitHub...",
    installOrDivider: "Or install from local files / ZIP",
    installDropTitle: "Tap to pick or drag & drop a ZIP archive or plugin files",
    installDropSub: "main.js • manifest.json • styles.css • *.zip (all at once or one by one)",
    installSuccess: (name, id) => `🎉 Installed, enabled, and pinned "${name}" (${id}).`,
    installMissingFiles: "❌ Both a valid manifest.json and main.js are required to install.",
    installNeedManifest: "⚠️ main.js added! Please also add manifest.json to complete installation.",
    installNeedMain: "⚠️ manifest.json added! Please also add main.js to complete installation.",
    installInvalidManifest: "❌ manifest.json is invalid or missing an \"id\" field. Please replace it.",
    installReadyHint: "✅ Required files are ready. You can add styles.css or click Install now.",
    installStatusAdded: "Added",
    installStatusMissing: "Required (missing)",
    installStatusOptional: "Optional",
    installActionBtn: "Install & Enable Plugin",
    installClearBtn: "Clear Files",
    selectPluginsTitle: "Pin or toggle your installed plugins:",
    searchPlaceholder: "Search plugin name or ID...",
    filterAll: "All",
    filterEnabled: "Enabled",
    filterDisabled: "Disabled",
    add: "Pin",
    remove: "Unpin",
    selfTag: "Nabz Self",
    statusEnabled: "Enabled",
    statusDisabled: "Disabled",
    pluginEnabledNotice: (name) => `✅ Enabled "${name}".`,
    pluginDisabledNotice: (name) => `⏸️ Disabled "${name}".`,
    lastUpdatedLocal: "Local updated:",
    lastUpdatedGh: "GH Release:",
    neverUpdated: "Unknown",
    timeJustNow: "just now",
    timeMinsAgo: (n) => `${n}m ago`,
    timeHoursAgo: (n) => `${n}h ago`,
    timeDaysAgo: (n) => `${n}d ago`,
    hotReloadOn: "Hot Reload ON",
    hotReloadOff: "Hot Reload",
    hotReloadStarted: (name) => `👀 Hot Reload watching "${name}".`,
    hotReloadStopped: (name) => `⏹️ Hot Reload stopped for "${name}".`,
    hotReloadTriggered: (name, file) => `⚡ ${file} changed — reloading "${name}"...`,
    btnCopyInfo: "Copy Info",
    infoCopiedNotice: "📋 Plugin debug info copied to clipboard.",
    save: "Save",
    manifestNotFound: "Plugin folder or manifest.json not found.",
    repoNotSet: "No GitHub repo URL set",
    releasesLinkLabel: "Releases",
    releasesLinkTooltip: "Open GitHub Releases page",
    editLink: "Edit Links",
    close: "Close",
    repoUrlLabel: "GitHub Repo URL:",
    btnUseDefaultRepo: "Fill from GitHub Profile",
    defaultRepoAppliedNotice: (url) => `✨ Filled default repo URL: ${url}`,
    noDefaultGhUserNotice: "⚠️ Configure your GitHub Username in plugin settings first.",
    autoReleaseHint: "Releases URL (/releases) is automatically derived from the Repo URL and persists across updates.",
    communityUrlLabel: "Community URL:",
    repoPlaceholder: "github.com/username/repo-name",
    communityPlaceholder: "obsidian.md/plugins?id=plugin-id",
    clear: "Clear",
    saveAndCheckGh: "Save & Check GitHub",
    linksSaved: "✅ Links saved.",
    checkingGh: "Checking...",
    ghErrorShort: "GH: Error",
    ghCheckTooltip: "Check GitHub version & file parity",
    ghVersionNotice: (v, src) => `🌐 GitHub version: v${v} (${src})`,
    ghSourceTooltip: (src) => `Source: ${src} — Click to open`,
    ghNoUrl: "No GitHub URL configured",
    ghInvalidUrl: "Invalid GitHub URL format",
    ghNotFound: "No version found on GitHub",
    ghFetchError: "Failed to connect to GitHub",
    btnDownloadGh: "Pull from GitHub",
    ghDownloadingNotice: "⏳ Downloading latest plugin files from GitHub...",
    ghDownloadedNotice: (ver, src, files) => `📥 Downloaded v${ver} from GitHub (${src}): ${files}`,
    ghDownloadFailed: (err) => `❌ GitHub download failed: ${err}`,
    ghDownloadMissingFiles: "Could not find manifest.json or main.js in GitHub Release or repo branch.",
    openMainTooltip: "Open main.js in default system editor (e.g. VS Code)",
    openStylesTooltip: "Open styles.css in default system editor (e.g. VS Code)",
    openFolderTooltip: "Open plugin folder in Finder / Explorer",
    fileNotFoundNotice: (name) => `⚠️ ${name} does not exist in this plugin's folder.`,
    openedInEditorNotice: (name) => `🚀 Opened ${name} in default external app.`,
    syncCheckTitle: "GitHub Repo vs. Release File Parity:",
    syncAllOk: "✅ Synced (Repo == Release)",
    syncMismatch: "⚠️ Mismatch between Repo & Release",
    syncNoRelease: "No GitHub Release found to compare",
    syncManifestVer: "manifest.json version",
    syncMainJs: "main.js file",
    syncStylesCss: "styles.css file",
    syncMatched: "Identical",
    syncDiff: "Different",
    syncMissingInRepo: "Missing in Repo",
    syncMissingInRel: "Missing in Release",
    syncNone: "Not present",
    btnCommunity: "Community",
    btnPluginInfo: "Stats & Info",
    infoModalTitle: (name) => `Stats & Details: ${name}`,
    infoLoadingStats: "Fetching download stats from Community registry...",
    infoDownloadsTotal: "Total Downloads:",
    infoNotInStore: "This plugin is not listed in the official Community directory yet.",
    infoAuthor: "Author:",
    infoMinApp: "Min App Version:",
    infoLocalVer: "Installed Version:",
    infoGhVer: "GitHub Version:",
    infoStoreVer: "Registry Version:",
    infoDescription: "Description:",
    infoLocalFiles: "Files in Local Plugin Folder:",
    dropTitle: "Tap to select or drop updated files / ZIP",
    dropSub: "main.js • styles.css • manifest.json • *.zip",
    chkBackupOnDrop: "Auto-backup before replacing",
    chkReloadOnDrop: "Auto-reload after replacing",
    btnReload: "Reload Plugin",
    btnSettings: "Plugin Settings",
    btnFolder: "Plugin Folder",
    btnNewRelease: "New Release",
    btnExportRelease: "Export Release",
    btnEditManifest: "Edit Manifest",
    btnEditData: "Edit data.json",
    btnManualBackup: "Manual Backup",
    btnResetData: "Reset data.json",
    manifestBannerWarn: (count) => `⚠️ Manifest has ${count} issue(s) ("Obsidian" word, Persian text, length limit, or missing required field) — tap to fix`,
    manifestEditorTitle: (id) => `Edit Manifest (${id})`,
    manifestModeForm: "Form View",
    manifestModeRaw: "Raw JSON",
    manifestApplyProfileBtn: "Apply Developer Defaults",
    manifestProfileAppliedNotice: "✨ Applied your default developer author, URLs, and minAppVersion.",
    manifestNoProfileConfiguredNotice: "⚠️ No developer defaults configured in plugin settings yet.",
    manifestCheckOk: "✅ Manifest is valid and ready for Community submission.",
    manifestCheckIssuesTitle: "Required issues to fix before saving:",
    manifestErrObsidianField: (field) => `The word "Obsidian" appears in "${field}" (rejected by Community review).`,
    manifestWarnObsidianUrl: (field) => `The word "Obsidian" appears in URL "${field}" (remove if possible).`,
    manifestErrPersianField: (field, sample) => `Persian characters detected in "${field}" ("${sample}") — manifest must be English-only.`,
    manifestErrMissingField: (field) => `Required field "${field}" cannot be empty.`,
    manifestErrIdFormat: "Plugin ID (id) must only contain lowercase letters, numbers, and hyphens (-).",
    manifestErrSemver: (field) => `Version in "${field}" must follow X.Y.Z format (e.g. 1.0.0).`,
    manifestErrDescTooLong: (curr, max) => `Description length is ${curr} characters, exceeding the ${max}-character limit.`,
    manifestTipPeriod: "Tip: Ending description with a period (.) is recommended for Community validation.",
    manifestAutoCleanBtn: "Auto-Clean Issues",
    manifestAutoCleanedNotice: "✨ Cleaned issues automatically. Please review and save.",
    manifestSaveBlockedNotice: "❌ Please fix all required manifest errors before saving.",
    manifestSavedNotice: "✅ manifest.json saved.",
    manifestRequiredBadge: "Required",
    manifestFieldId: "Plugin ID (id)",
    manifestFieldName: "Plugin Name (name)",
    manifestFieldVersion: "Version (version)",
    manifestFieldMinApp: "Min App Version (minAppVersion)",
    manifestFieldAuthor: "Author (author)",
    manifestFieldAuthorUrl: "Author URL (authorUrl)",
    manifestFieldFundingUrl: "Funding URL (fundingUrl)",
    manifestFieldDesktopOnly: "Desktop Only (isDesktopOnly)",
    manifestFieldDesc: "Description (description)",
    manifestDescCounter: (curr, max) => `${curr} / ${max} chars`,
    reloadedNotice: (id, ms) => `✅ Reloaded "${id}" (${ms}ms)`,
    reloadError: (msg) => `❌ Reload error: ${msg}`,
    replacedNotice: (files) => `📥 Replaced: ${files}`,
    readExtractError: (name, msg) => `❌ Error reading ${name}: ${msg}`,
    writeError: (name) => `❌ Failed to write ${name}`,
    versionSaved: (v) => `🚀 Version saved as ${v}.`,
    manualBackupSaved: "💾 Manual backup saved.",
    backupNotFound: "❌ Backup folder not found.",
    restoredNotice: (v) => `⏪ Restored version ${v}.`,
    quickRollback: "⏪ Rollback to Latest",
    noBackups: "No backups saved for this plugin yet.",
    filesCount: (n) => `(${n} files)`,
    restore: "Restore",
    delete: "Delete",
    exportSaved: (count, target) => `📦 Exported ${count} release files to ${target}.`,
    exportNone: "❌ No release files found to export.",
    dataNotFound: "No data.json exists for this plugin.",
    dataResetDone: "🗑️ data.json reset (previous copy saved in backups).",
    noLinkNotice: "No link configured.",
    cannotOpenFolder: "Cannot open folder on this device.",
    renameTitle: "⚠️ Non-standard file name",
    renameDescBefore: "The file ",
    renameDescAfter: " is not a standard plugin file (main.js, styles.css, manifest.json). How should it be saved?",
    newNameLabel: "New name:",
    saveAsNew: (name) => `Save as (${name})`,
    keepOriginal: (name) => `Keep original (${name})`,
    skipFile: "Skip file",
    dataModalTitle: (id) => `data.json (${id})`,
    formatJson: "Format JSON",
    invalidJson: "❌ Invalid JSON format.",
    saveAndReload: "Save & Reload",
    dataSaved: "✅ data.json saved.",
    jsonError: (msg) => `❌ JSON error: ${msg}`,
    settingsTitle: "Nabz Settings",
    secGeneral: "General & Interface",
    secDevProfile: "Developer Default Profile & Presets",
    secManifestRules: "Manifest Validation Rules",
    secWorkflow: "Workflow & File Safety",
    secBackups: "Backups & Rollback",
    secExport: "Release Export",
    setLangName: "Interface Language / زبان",
    setLangDesc: "Switch between English (LTR) and Persian (RTL).",
    setShowSbName: "Show in Status Bar",
    setShowSbDesc: "Display active plugin name and version in the bottom status bar.",
    setShowSbReloadName: "Status Bar Quick Reload Button",
    setShowSbReloadDesc: "Show a small refresh icon next to the plugin name in the status bar.",
    setAutoGhName: "Auto-check GitHub version & file parity",
    setAutoGhDesc: "Automatically check GitHub version and compare Repo vs. Release files on open.",
    setDefAuthorName: "Default Author Name (author)",
    setDefAuthorDesc: "Your standard English handle/name for manifest.json (e.g., saeedghobadi).",
    setDefGhUserName: "Default GitHub Username",
    setDefGhUserDesc: "Used to auto-generate default repository links like github.com/<username>/<plugin-id>.",
    setDefAuthorUrlName: "Default Author URL (authorUrl)",
    setDefAuthorUrlDesc: "Your personal website or GitHub profile URL (e.g., https://github.com/saeedghobadi).",
    setDefFundingUrlName: "Default Funding URL (fundingUrl)",
    setDefFundingUrlDesc: "Your default sponsorship/donation link (e.g., https://reymit.ir/username).",
    setDefMinAppName: "Default Min App Version (minAppVersion)",
    setDefMinAppDesc: "Default minimum app version when filling manifests (e.g., 1.5.0).",
    setDefDesktopOnlyName: "Default Desktop Only (isDesktopOnly)",
    setDefDesktopOnlyDesc: "Default isDesktopOnly flag when applying profile presets.",
    setAutoFillManifestName: "Auto-fill empty manifest fields from profile",
    setAutoFillManifestDesc: "Automatically populate empty fields (author, authorUrl, fundingUrl) when opening the Manifest Editor.",
    setEnforceMaxDescName: "Enforce manifest description character limit",
    setEnforceMaxDescDesc: "Warn and block saving if manifest description exceeds the configured character limit.",
    setMaxDescLenName: "Max description characters",
    setMaxDescLenDesc: "Official Community registry limit is 250 characters.",
    setWarnMismatchName: "Warn on plugin mismatch during deployment",
    setWarnMismatchDesc: "Show a warning if dropped or pulled files appear to belong to a different plugin.",
    setPromptRenameName: "Warn on non-standard filenames",
    setPromptRenameDesc: "Ask whether to rename selected files that aren't main.js, styles.css, or manifest.json.",
    setAutoBackupName: "Auto-backup before drop or GitHub pull",
    setAutoBackupDesc: "Automatically snapshot current plugin files before overwriting them.",
    setAutoReloadName: "Auto-reload after drop, GitHub pull, or restore",
    setAutoReloadDesc: "Immediately reload the plugin after files are updated or a backup is restored.",
    setMaxBackupsName: "Max backups per plugin",
    setMaxBackupsDesc: "Older backups beyond this limit are automatically pruned.",
    setIncludeDataName: "Include data.json in backups",
    setIncludeDataDesc: "Also back up the plugin's settings file alongside code files.",
    setOpenBackupsName: "Backups Storage",
    setOpenBackupsDesc: "Open the backups directory (Desktop) or clear all stored backups.",
    btnOpenBackupsFolder: "Open Backups Folder",
    btnClearAllBackups: "Clear All Backups",
    allBackupsCleared: "🧹 All backups cleared.",
    setExportDirName: "Desktop Release Export Path",
    setExportDirDesc: "Directory where release bundles are exported on Desktop (e.g., ~/Downloads).",
    setMobileExportDirName: "Mobile Vault Release Folder",
    setMobileExportDirDesc: "Folder inside your vault where release ZIP bundles are saved on mobile.",
    setExportZipName: "Export Release as ZIP",
    setExportZipDesc: "Package main.js, manifest.json, and styles.css into a single .zip file." ,
    // Source Builder
    secBuildTitle: "Source Project Builder",
    installDropSubBuilder: "main.js • manifest.json • styles.css • *.zip (prebuilt bundle or TypeScript source ZIP)",
    dropSubBuilder: "main.js • styles.css • manifest.json • *.zip (prebuilt or TypeScript source ZIP)",
    installLocalSrcTitle: "Build & Install from Local Source Folder (Desktop)",
    installLocalSrcPlaceholder: "~/Projects/my-plugin-source",
    installLocalSrcBrowse: "Browse Folder",
    installLocalSrcBtn: "Build & Install",
    buildDetectedNotice: (name) => `🛠️ Source project "${name}" detected — starting automatic build...`,
    buildDesktopOnlyNotice: "⚠️ Building TypeScript source projects (npm run build) is only supported on Desktop (macOS, Windows, Linux).",
    buildAlreadyRunning: "⏳ A build is already running. Please wait or cancel it first.",
    buildStatusRunning: "Building...",
    buildStatusSuccess: "Build Succeeded",
    buildStatusError: "Build Failed",
    buildStatusCancelled: "Cancelled",
    buildStepExtracting: "Extracting source archive...",
    buildStepNpmInstall: "Installing dependencies (npm install)...",
    buildStepNpmTest: "Running tests (npm test)...",
    buildStepNpmBuild: "Building production bundle (npm run build)...",
    buildStepDeploying: "Installing & reloading plugin...",
    buildStepDone: "Build & deployment complete!",
    buildBtnCancel: "Cancel Build",
    buildBtnCopyLog: "Copy Log",
    buildBtnOpenSrc: "Open Source",
    buildBtnDismiss: "Close",
    buildLogCopied: "📋 Build log copied to clipboard.",
    buildCancelledNotice: "🛑 Build cancelled.",
    buildFailedNotice: (msg) => `❌ Build failed: ${msg}`,
    buildSuccessNotice: (name, sec) => `🛠️ Built "${name}" successfully (${sec}s).`,
    buildMissingOutput: "Build finished, but main.js or manifest.json was not produced.",
    buildNpmNotFound: "Could not find npm. Ensure Node.js is installed or set its bin folder in Nabz settings.",
    buildNoPackageJson: "No package.json found in the selected folder.",
    btnBuildFromSource: "Build & Deploy",
    btnBuildFromSourceTooltip: "Run npm run build in the linked source folder and deploy automatically",
    btnLinkSourceDir: "Link Source Folder",
    btnOpenSourceDir: "Source Folder",
    sourceDirLinkedNotice: (dir) => `🔗 Linked source folder: ${dir}`,
    sourceDirMissingNotice: "⚠️ No local source folder is linked for this plugin yet. Select one first.",
    sourceDirNotFoundOnDisk: (dir) => `❌ Source folder not found on disk: ${dir}`,
    btnForceReinstallDeps: "Reinstall node_modules",
    secBuilderSettings: "Source Project Builder (Desktop)",
    setAutoBuildZipName: "Auto-build source project ZIPs",
    setAutoBuildZipDesc: "When a dropped ZIP contains package.json and source files (without main.js), automatically run npm install & npm run build before installing.",
    setBuildWorkDirName: "Source ZIP Build Directory",
    setBuildWorkDirDesc: "Directory where dropped source ZIPs are extracted and built (e.g., ~/Nabz-Builds).",
    setKeepSourceName: "Keep extracted source folder after build",
    setKeepSourceDesc: "Keep the extracted source directory so you can edit it in VS Code and rebuild with one click.",
    setRunTestsName: "Run npm test before installing",
    setRunTestsDesc: "If package.json defines a test script, run it before deploying the build.",
    setCustomNodePathName: "Custom Node / npm bin Path (Optional)",
    setCustomNodePathDesc: "Override the folder containing node & npm if not auto-detected (e.g., /opt/homebrew/bin on Apple Silicon Mac).",
    setTestNodeName: "Check Node.js & npm Availability",
    setTestNodeDesc: "Verify that Nabz can invoke npm for automatic source builds.",
    btnTestNode: "Test Node & npm",
    nodeCheckSuccess: (nodeV, npmV) => `✅ Ready to build! Node ${nodeV} • npm ${npmV}`,
    nodeCheckFailed: (err) => `❌ npm unavailable: ${err}`
  }
};

class NabzDevHub extends Plugin {
  async onload() {
    await this.loadSettings();
    this.ghVersionCache = {};
    this.manifestCache = {};
    this.communityRegistryCache = null;
    this.watchers = new Map();
    this.activeBuild = null;
    this.lastBuildState = null;

    await this.seedMissingCustomRepos();

    this.registerView(VIEW_TYPE_NABZ, (leaf) => new DevHubSidebarView(leaf, this));

    this.addRibbonIcon("wrench", this.t("ribbonTooltip"), () => {
      this.activateView();
    });

    this.addCommand({
      id: "open-nabz-sidebar",
      name: "Open Nabz in Sidebar / باز کردن نبض در سایدبار",
      callback: () => this.activateView()
    });

    this.addCommand({
      id: "quick-reload-active-plugin",
      name: "Quick Reload Active Plugin / ریلود سریع پلاگین فعال",
      callback: () => {
        if (!this.settings.activePluginId) {
          new Notice(this.t("noActivePlugin"));
          return;
        }
        this.reloadPlugin(this.settings.activePluginId);
      }
    });

    this.statusBarEl = this.addStatusBarItem();
    this.statusBarEl.addClass("pdh-status-bar");
    this.renderStatusBar();

    this.addSettingTab(new DevHubSettingTab(this.app, this));
  }

  onunload() {
    this.cancelActiveBuild(true);
    this.stopAllWatchers();
    if (this.statusBarEl) this.statusBarEl.empty();
  }

  getDesktopBridge() {
    if (Platform.isMobile) return null;
    try {
      const req = (typeof window !== "undefined" && window.require) ? window.require : require;
      const fs = req("fs");
      const path = req("path");
      const os = req("os");
      const cp = req("child_process");
      const electron = req("electron");
      let remoteDialog = null;
      try {
        const remote = electron && electron.remote ? electron.remote : req("@electron/remote");
        if (remote && remote.dialog) remoteDialog = remote.dialog;
      } catch (e) {}
      return {
        fs,
        path,
        os,
        cp,
        shell: electron ? electron.shell : null,
        dialog: remoteDialog
      };
    } catch (e) {
      return null;
    }
  }

  async activateView() {
    const { workspace } = this.app;
    let leaf = null;
    const leaves = workspace.getLeavesOfType(VIEW_TYPE_NABZ);
    if (leaves.length > 0) {
      leaf = leaves[0];
    } else {
      leaf = workspace.getRightLeaf(false);
      if (leaf) {
        await leaf.setViewState({ type: VIEW_TYPE_NABZ, active: true });
      }
    }
    if (leaf) {
      workspace.revealLeaf(leaf);
    }
    return leaf ? leaf.view : null;
  }

  refreshView() {
    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_NABZ);
    for (const leaf of leaves) {
      if (leaf.view && typeof leaf.view.render === "function") {
        leaf.view.render();
      }
    }
  }

  t(key, ...args) {
    const lang = this.settings && this.settings.language === "fa" ? "fa" : "en";
    const dict = TRANSLATIONS[lang] || TRANSLATIONS.en;
    const val = dict[key] !== undefined ? dict[key] : TRANSLATIONS.en[key];
    if (typeof val === "function") return val(...args);
    return val || key;
  }

  isRTL() {
    return (this.settings.language || "en") === "fa";
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
    if (!this.settings.customRepos || typeof this.settings.customRepos !== "object") {
      this.settings.customRepos = {};
    }
    if (!this.settings.customCommunityUrls || typeof this.settings.customCommunityUrls !== "object") {
      this.settings.customCommunityUrls = {};
    }
    if (!this.settings.customSourceDirs || typeof this.settings.customSourceDirs !== "object") {
      this.settings.customSourceDirs = {};
    }
    this.settings.collapsedSections = Object.assign(
      {},
      DEFAULT_COLLAPSED_SECTIONS,
      this.settings.collapsedSections || {}
    );
  }

  async saveSettings() {
    await this.saveData(this.settings);
    this.renderStatusBar();
  }

  // --- Developer Default Profile Helpers ---

  getEffectiveGitHubUsername() {
    const direct = (this.settings.defaultGithubUser || "").trim().replace(/^@/, "");
    if (direct) return direct;
    const authUrl = this.normalizeUrl(this.settings.defaultAuthorUrl || "");
    const m = authUrl.match(/github\.com\/([^/?#]+)/i);
    if (m && m[1]) return m[1];
    return "";
  }

  buildDefaultRepoUrlForPlugin(pluginId) {
    const ghUser = this.getEffectiveGitHubUsername();
    if (!ghUser || !pluginId) return "";
    return `https://github.com/${ghUser}/${pluginId}`;
  }

  hasDeveloperProfileDefaults() {
    return !!(
      (this.settings.defaultAuthor || "").trim() ||
      this.getEffectiveGitHubUsername() ||
      (this.settings.defaultAuthorUrl || "").trim() ||
      (this.settings.defaultFundingUrl || "").trim()
    );
  }

  applyDeveloperDefaultsToManifest(manifestObj, overwriteExisting = false) {
    const updated = JSON.parse(JSON.stringify(manifestObj || {}));
    const defAuthor = (this.settings.defaultAuthor || "").trim() || this.getEffectiveGitHubUsername();
    const ghUser = this.getEffectiveGitHubUsername();
    const defAuthorUrl = (this.settings.defaultAuthorUrl || "").trim()
      ? this.normalizeUrl(this.settings.defaultAuthorUrl)
      : (ghUser ? `https://github.com/${ghUser}` : "");
    const defFundingUrl = (this.settings.defaultFundingUrl || "").trim()
      ? this.normalizeUrl(this.settings.defaultFundingUrl)
      : "";
    const defMinApp = (this.settings.defaultMinAppVersion || "").trim();

    if (defAuthor && (overwriteExisting || !updated.author || !String(updated.author).trim())) {
      updated.author = defAuthor;
    }
    if (defAuthorUrl && (overwriteExisting || !updated.authorUrl || !String(updated.authorUrl).trim())) {
      updated.authorUrl = defAuthorUrl;
    }
    if (defFundingUrl && (overwriteExisting || !updated.fundingUrl || !String(updated.fundingUrl).trim())) {
      updated.fundingUrl = defFundingUrl;
    }
    if (defMinApp && (overwriteExisting || !updated.minAppVersion || !String(updated.minAppVersion).trim())) {
      updated.minAppVersion = defMinApp;
    }
    if (overwriteExisting || updated.isDesktopOnly === undefined) {
      updated.isDesktopOnly = !!this.settings.defaultIsDesktopOnly;
    }

    return updated;
  }

  // Persist initial GitHub repo URL once per plugin so future upgrades/updates NEVER overwrite user's saved link
  async seedMissingCustomRepos() {
    let dirty = false;
    const pinned = Array.isArray(this.settings.pinnedPlugins) ? this.settings.pinnedPlugins : [];
    for (const pluginId of pinned) {
      if (!Object.prototype.hasOwnProperty.call(this.settings.customRepos, pluginId)) {
        const inferred = this.inferGitHubUrlFromManifest(pluginId);
        if (inferred) {
          this.settings.customRepos[pluginId] = inferred;
          dirty = true;
        }
      }
    }
    if (dirty) {
      await this.saveSettings();
    }
  }

  inferGitHubUrlFromManifest(pluginId) {
    const manifest = this.getCachedManifest(pluginId);
    if (manifest) {
      const authorUrl = this.normalizeUrl(manifest.authorUrl || "");
      if (authorUrl.includes("github.com")) {
        const parts = this.extractGitHubRepoParts(authorUrl);
        if (parts) return parts.repoUrl;
        const clean = authorUrl.replace(/^https?:\/\//i, "").split("/");
        if (clean.length === 2) return `${authorUrl}/${pluginId}`;
      }
    }
    // Fallback to developer profile GitHub username if configured
    return this.buildDefaultRepoUrlForPlugin(pluginId);
  }

  isSectionCollapsed(secKey) {
    return !!(this.settings.collapsedSections && this.settings.collapsedSections[secKey]);
  }

  async toggleSectionCollapsed(secKey) {
    if (!this.settings.collapsedSections) {
      this.settings.collapsedSections = Object.assign({}, DEFAULT_COLLAPSED_SECTIONS);
    }
    this.settings.collapsedSections[secKey] = !this.settings.collapsedSections[secKey];
    await this.saveSettings();
  }

  // --- Incoming Files Mismatch Detection ---

  detectIncomingPluginMismatch(targetPluginId, filesToWrite) {
    if (!this.settings.warnPluginMismatch || !targetPluginId || !filesToWrite || filesToWrite.length === 0) {
      return null;
    }

    const decoder = new TextDecoder("utf-8");

    const manifestEntry = filesToWrite.find(f => f.targetName === "manifest.json");
    if (manifestEntry) {
      try {
        const parsed = JSON.parse(decoder.decode(manifestEntry.data));
        if (parsed && parsed.id && String(parsed.id).trim() !== targetPluginId) {
          const incomingId = String(parsed.id).trim();
          const installedMatch = this.getAllInstalledPlugins().find(p => p.id === incomingId);
          return {
            reason: "manifest-id",
            incomingId,
            incomingName: parsed.name || (installedMatch && installedMatch.name) || incomingId,
            isInstalled: !!installedMatch,
            hasFullBundle: !!filesToWrite.find(f => f.targetName === "main.js")
          };
        }
      } catch (e) {}
    }

    const allPlugins = this.getAllInstalledPlugins().filter(p => p.id && p.id !== targetPluginId);
    const targetManifest = this.getCachedManifest(targetPluginId);
    const targetName = targetManifest && targetManifest.name ? targetManifest.name : "";

    const mainEntry = filesToWrite.find(f => f.targetName === "main.js");
    const cssEntry = filesToWrite.find(f => f.targetName === "styles.css");
    const combinedSnippet = [
      mainEntry ? decoder.decode(mainEntry.data.subarray(0, Math.min(mainEntry.data.length, 32000))) : "",
      cssEntry ? decoder.decode(cssEntry.data.subarray(0, Math.min(cssEntry.data.length, 16000))) : ""
    ].join("\n");

    if (!combinedSnippet.trim()) return null;

    if (
      combinedSnippet.includes(targetPluginId) ||
      (targetName && targetName.length >= 4 && combinedSnippet.includes(targetName))
    ) {
      return null;
    }

    for (const other of allPlugins) {
      const otherId = other.id;
      const otherName = other.name || "";
      const idMatched = otherId.length >= 4 && (
        combinedSnippet.includes(`"${otherId}"`) ||
        combinedSnippet.includes(`'${otherId}'`) ||
        combinedSnippet.includes(`\`${otherId}\``) ||
        combinedSnippet.includes(`id: "${otherId}"`) ||
        combinedSnippet.includes(`id:"${otherId}"`)
      );
      const nameMatched = otherName.length >= 5 && (
        combinedSnippet.includes(`"${otherName}"`) ||
        combinedSnippet.includes(`'${otherName}'`)
      );

      if (idMatched || nameMatched) {
        return {
          reason: "code-signature",
          incomingId: otherId,
          incomingName: otherName || otherId,
          isInstalled: true,
          hasFullBundle: !!(manifestEntry && mainEntry)
        };
      }
    }

    return null;
  }

  // --- Cross-Platform Vault Paths (Desktop + Mobile) ---

  getPluginsRootRelDir() {
    return normalizePath(`${this.app.vault.configDir}/plugins`);
  }

  async getPluginRelDir(pluginId) {
    const adapter = this.app.vault.adapter;
    const liveManifest = this.app.plugins && this.app.plugins.manifests && this.app.plugins.manifests[pluginId];
    if (liveManifest && liveManifest.dir) {
      const norm = normalizePath(liveManifest.dir);
      if (await adapter.exists(norm)) return norm;
    }

    if (pluginId === this.manifest.id && this.manifest.dir) {
      const norm = normalizePath(this.manifest.dir);
      if (await adapter.exists(norm)) return norm;
    }

    const root = this.getPluginsRootRelDir();
    const direct = normalizePath(`${root}/${pluginId}`);
    if (await adapter.exists(direct)) return direct;

    try {
      if (await adapter.exists(root)) {
        const listed = await adapter.list(root);
        for (const folder of listed.folders) {
          const mp = normalizePath(`${folder}/manifest.json`);
          if (await adapter.exists(mp)) {
            try {
              const raw = await adapter.read(mp);
              const parsed = JSON.parse(raw);
              if (parsed && parsed.id === pluginId) {
                return normalizePath(folder);
              }
            } catch (e) {}
          }
        }
      }
    } catch (e) {}

    return direct;
  }

  async ensureRelDir(relDir) {
    const norm = normalizePath(relDir);
    const adapter = this.app.vault.adapter;
    if (!(await adapter.exists(norm))) {
      await adapter.mkdir(norm);
    }
    return norm;
  }

  async getAllBackupsBaseRelDir() {
    const selfDir = await this.getPluginRelDir(this.manifest.id);
    return await this.ensureRelDir(`${selfDir}/backups`);
  }

  async getBackupsRootRelDir(pluginId) {
    const base = await this.getAllBackupsBaseRelDir();
    return await this.ensureRelDir(`${base}/${pluginId}`);
  }

  getCachedManifest(pluginId) {
    if (this.manifestCache[pluginId]) return this.manifestCache[pluginId];
    if (this.app.plugins && this.app.plugins.manifests && this.app.plugins.manifests[pluginId]) {
      return this.app.plugins.manifests[pluginId];
    }
    if (pluginId === this.manifest.id) {
      return this.manifest;
    }
    return null;
  }

  async readPluginManifest(pluginId) {
    const adapter = this.app.vault.adapter;
    try {
      const pluginDir = await this.getPluginRelDir(pluginId);
      const mp = normalizePath(`${pluginDir}/manifest.json`);
      if (await adapter.exists(mp)) {
        const parsed = JSON.parse(await adapter.read(mp));
        this.manifestCache[pluginId] = parsed;
        return parsed;
      }
    } catch (e) {}

    return this.getCachedManifest(pluginId);
  }

  getAllInstalledPlugins() {
    const map = new Map();
    const manifests = (this.app.plugins && this.app.plugins.manifests) || {};
    for (const m of Object.values(manifests)) {
      if (m && m.id) map.set(m.id, this.manifestCache[m.id] || m);
    }
    if (this.manifest && this.manifest.id && !map.has(this.manifest.id)) {
      map.set(this.manifest.id, this.manifestCache[this.manifest.id] || this.manifest);
    }
    return Array.from(map.values()).sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id));
  }

  // --- Open Files & Folder in Default External OS App ---

  async openPluginFileInDefaultApp(pluginId, fileName) {
    const bridge = this.getDesktopBridge();
    if (!bridge || !bridge.shell) {
      new Notice(this.t("cannotOpenFolder"));
      return;
    }

    const relDir = await this.getPluginRelDir(pluginId);
    const relFile = normalizePath(`${relDir}/${fileName}`);
    if (!(await this.app.vault.adapter.exists(relFile))) {
      new Notice(this.t("fileNotFoundNotice", fileName));
      return;
    }

    try {
      const basePath = this.app.vault.adapter.getBasePath();
      const absFile = bridge.path.join(basePath, relFile);
      const errMsg = await bridge.shell.openPath(absFile);
      if (errMsg) {
        new Notice(`⚠️ ${errMsg}`);
      } else {
        new Notice(this.t("openedInEditorNotice", fileName));
      }
    } catch (e) {
      console.error("[Nabz] Failed to open file in default app:", e);
      new Notice(this.t("cannotOpenFolder"));
    }
  }

  async openPluginFolderInOS(pluginId) {
    const bridge = this.getDesktopBridge();
    if (!bridge || !bridge.shell) {
      new Notice(this.t("cannotOpenFolder"));
      return;
    }
    try {
      const relDir = await this.getPluginRelDir(pluginId);
      const absDir = bridge.path.join(this.app.vault.adapter.getBasePath(), relDir);
      await bridge.shell.openPath(absDir);
    } catch (e) {
      new Notice(this.t("cannotOpenFolder"));
    }
  }

  // --- Enable / Disable Plugins ---

  isPluginEnabled(pluginId) {
    return !!(this.app.plugins && this.app.plugins.enabledPlugins && this.app.plugins.enabledPlugins.has(pluginId));
  }

  async forceSaveCommunityPluginsConfig(pluginId, shouldEnable) {
    try {
      const adapter = this.app.vault.adapter;
      const configPath = normalizePath(`${this.app.vault.configDir}/community-plugins.json`);
      let list = [];
      if (await adapter.exists(configPath)) {
        const parsed = JSON.parse(await adapter.read(configPath));
        if (Array.isArray(parsed)) list = parsed;
      }
      if (shouldEnable) {
        if (!list.includes(pluginId)) list.push(pluginId);
      } else {
        list = list.filter(id => id !== pluginId);
      }
      await adapter.write(configPath, JSON.stringify(list, null, 2) + "\n");
    } catch (e) {
      console.error("[Nabz] Failed to update community-plugins.json:", e);
    }
  }

  async togglePluginEnabled(pluginId) {
    const plugins = this.app.plugins;
    const manifest = await this.readPluginManifest(pluginId);
    const name = (manifest && manifest.name) || pluginId;
    const currentlyEnabled = this.isPluginEnabled(pluginId);

    if (currentlyEnabled) {
      let disableErr = null;
      try {
        if (typeof plugins.disablePluginAndSave === "function") {
          await plugins.disablePluginAndSave(pluginId);
        } else {
          await plugins.disablePlugin(pluginId);
        }
      } catch (err) {
        disableErr = err;
        console.warn("[Nabz] Standard disable failed, trying force disable:", err);
      }

      if (this.isPluginEnabled(pluginId)) {
        try {
          if (plugins.plugins && plugins.plugins[pluginId]) {
            try { plugins.plugins[pluginId].unload(); } catch (e) {}
            delete plugins.plugins[pluginId];
          }
          if (plugins.enabledPlugins) {
            plugins.enabledPlugins.delete(pluginId);
          }
          if (typeof plugins.saveConfig === "function") {
            await plugins.saveConfig();
          } else {
            await this.forceSaveCommunityPluginsConfig(pluginId, false);
          }
        } catch (forceErr) {
          console.error("[Nabz] Force disable error:", forceErr);
        }
      }

      this.renderStatusBar();
      this.refreshView();
      if (!this.isPluginEnabled(pluginId)) {
        new Notice(this.t("pluginDisabledNotice", name));
        return false;
      } else {
        new Notice(this.t("reloadError", disableErr ? disableErr.message : "Could not disable plugin"));
        return true;
      }
    } else {
      try {
        if (typeof plugins.loadManifests === "function") {
          await plugins.loadManifests();
        }
        if (typeof plugins.enablePluginAndSave === "function") {
          await plugins.enablePluginAndSave(pluginId);
        } else {
          await plugins.enablePlugin(pluginId);
          if (plugins.enabledPlugins) plugins.enabledPlugins.add(pluginId);
          await this.forceSaveCommunityPluginsConfig(pluginId, true);
        }
        this.renderStatusBar();
        this.refreshView();
        if (this.isPluginEnabled(pluginId)) {
          new Notice(this.t("pluginEnabledNotice", name));
          return true;
        } else {
          new Notice(this.t("reloadError", "Plugin failed to start"));
          return false;
        }
      } catch (err) {
        console.error("[Nabz] Enable plugin error:", err);
        new Notice(this.t("reloadError", err.message));
        this.renderStatusBar();
        this.refreshView();
        return false;
      }
    }
  }

  // --- Last Updated Helpers ---

  async getPluginLastUpdated(pluginId) {
    const adapter = this.app.vault.adapter;
    const pluginDir = await this.getPluginRelDir(pluginId);
    if (!(await adapter.exists(pluginDir))) return null;

    const tracked = ["main.js", "styles.css", "manifest.json"];
    let latestMs = 0;
    let latestFile = "";

    for (const file of tracked) {
      const p = normalizePath(`${pluginDir}/${file}`);
      try {
        if (await adapter.exists(p)) {
          const stat = await adapter.stat(p);
          if (stat && stat.mtime > latestMs) {
            latestMs = stat.mtime;
            latestFile = file;
          }
        }
      } catch (e) {}
    }

    if (!latestMs) return null;
    return { timestamp: latestMs, file: latestFile };
  }

  formatRelativeTime(msOrIso) {
    if (!msOrIso) return this.t("neverUpdated");
    const ts = typeof msOrIso === "number" ? msOrIso : Date.parse(msOrIso);
    if (isNaN(ts)) return this.t("neverUpdated");

    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 60) return this.t("timeJustNow");
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return this.t("timeMinsAgo", diffMin);
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return this.t("timeHoursAgo", diffHr);
    const diffDay = Math.floor(diffHr / 24);
    if (diffDay < 30) return this.t("timeDaysAgo", diffDay);

    const d = new Date(ts);
    const pad = n => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  formatExactTime(msOrIso) {
    if (!msOrIso) return "";
    const d = new Date(msOrIso);
    if (isNaN(d.getTime())) return "";
    const pad = n => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  // --- Hot Reload (Desktop File Watcher) ---

  isWatching(pluginId) {
    return this.watchers.has(pluginId);
  }

  async toggleWatcher(pluginId) {
    const bridge = this.getDesktopBridge();
    if (!bridge || !bridge.fs) return false;

    const manifest = await this.readPluginManifest(pluginId);
    const name = (manifest && manifest.name) || pluginId;

    if (this.watchers.has(pluginId)) {
      this.stopWatcher(pluginId);
      new Notice(this.t("hotReloadStopped", name));
      this.renderStatusBar();
      return false;
    }

    const relDir = await this.getPluginRelDir(pluginId);
    const absDir = bridge.path.join(this.app.vault.adapter.getBasePath(), relDir);
    if (!bridge.fs.existsSync(absDir)) return false;

    try {
      const watcher = bridge.fs.watch(absDir, (eventType, filename) => {
        if (!filename) return;
        if (!["main.js", "styles.css", "manifest.json"].includes(filename)) return;

        const entry = this.watchers.get(pluginId);
        if (!entry) return;
        if (entry.timer) clearTimeout(entry.timer);

        entry.timer = setTimeout(async () => {
          new Notice(this.t("hotReloadTriggered", name, filename));
          await this.reloadPlugin(pluginId);
        }, 350);
      });

      this.watchers.set(pluginId, { watcher, timer: null });
      new Notice(this.t("hotReloadStarted", name));
      this.renderStatusBar();
      return true;
    } catch (e) {
      console.error("[Nabz] Watcher error:", e);
      return false;
    }
  }

  stopWatcher(pluginId) {
    const entry = this.watchers.get(pluginId);
    if (entry) {
      if (entry.timer) clearTimeout(entry.timer);
      try { entry.watcher.close(); } catch (e) {}
      this.watchers.delete(pluginId);
    }
  }

  stopAllWatchers() {
    for (const id of Array.from(this.watchers.keys())) {
      this.stopWatcher(id);
    }
  }

  // --- Copy Plugin Info ---

  async copyPluginDebugInfo(pluginId) {
    const manifest = (await this.readPluginManifest(pluginId)) || { id: pluginId, name: pluginId };
    const enabled = this.isPluginEnabled(pluginId);
    const lastUpd = await this.getPluginLastUpdated(pluginId);
    const ghInfo = this.ghVersionCache[pluginId];

    const lines = [
      `Plugin: ${manifest.name} (${manifest.id})`,
      `Version: v${manifest.version || "?"}`,
      `Platform: ${Platform.isMobile ? "Mobile" : "Desktop"}`,
      `Status: ${enabled ? "Enabled" : "Disabled"}`,
      `Min App Version: ${manifest.minAppVersion || "—"}`,
      `Local Updated: ${lastUpd ? `${this.formatExactTime(lastUpd.timestamp)} (${lastUpd.file})` : "Unknown"}`
    ];
    if (ghInfo && ghInfo.status === "ok") {
      lines.push(`GitHub Version: v${ghInfo.version}${ghInfo.publishedAt ? ` (${this.formatExactTime(ghInfo.publishedAt)})` : ""}`);
    }

    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      new Notice(this.t("infoCopiedNotice"));
    } catch (e) {
      console.error("[Nabz] Clipboard copy error:", e);
    }
  }

  normalizeUrl(raw) {
    if (!raw) return "";
    let s = String(raw).trim();
    if (!s) return "";

    const httpSplit = s.split(/(?=https?:\/\/)/i).filter(Boolean);
    if (httpSplit.length > 1) {
      s = httpSplit[httpSplit.length - 1].trim();
    } else {
      const ghSplit = s.split(/(?=github\.com\/)/i).filter(Boolean);
      if (ghSplit.length > 1) {
        s = ghSplit[ghSplit.length - 1].trim();
      }
    }

    const parts = s.split(/\s+/).filter(Boolean);
    if (parts.length > 1) {
      s = parts[parts.length - 1];
    }

    if (!/^https?:\/\//i.test(s)) {
      s = "https://" + s.replace(/^\/+/, "");
    }
    return s.replace(/\/+$/, "");
  }

  formatDisplayUrl(url) {
    if (!url) return "";
    return this.normalizeUrl(url).replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  }

  extractGitHubRepoParts(url) {
    const norm = this.normalizeUrl(url);
    if (!norm) return null;
    const m = norm.match(/github\.com\/([^/]+)\/([^/?#]+)/i);
    if (!m) return null;
    const owner = m[1];
    const repo = m[2].replace(/\.git$/i, "");
    const repoUrl = `https://github.com/${owner}/${repo}`;
    return {
      owner,
      repo,
      repoUrl,
      releasesUrl: `${repoUrl}/releases`,
      latestReleaseUrl: `${repoUrl}/releases/latest`
    };
  }

  renderStatusBar() {
    if (!this.statusBarEl) return;
    this.statusBarEl.empty();

    if (!this.settings.showStatusBar) {
      this.statusBarEl.style.display = "none";
      return;
    }
    this.statusBarEl.style.display = "inline-flex";

    const activeId = this.settings.activePluginId;
    const manifest = activeId ? this.getCachedManifest(activeId) : null;

    const mainBtn = this.statusBarEl.createSpan({ cls: "pdh-sb-label" });
    if (manifest) {
      const enabled = this.isPluginEnabled(activeId);
      const watching = this.isWatching(activeId);
      const prefix = watching ? "👀" : (enabled ? "⚡" : "⏸");
      mainBtn.setText(`${prefix} ${manifest.name} (v${manifest.version})`);
      mainBtn.setAttr("aria-label", this.t("sbOpenTooltip"));
    } else {
      mainBtn.setText(`⚡ ${this.t("appName")}`);
      mainBtn.setAttr("aria-label", this.t("sbSelectTooltip"));
    }
    mainBtn.addEventListener("click", () => {
      this.activateView();
    });

    if (manifest && this.settings.showStatusBarReload) {
      const reloadBtn = this.statusBarEl.createSpan({ cls: "pdh-sb-reload" });
      reloadBtn.setAttr("aria-label", this.t("sbReloadTooltip", manifest.name));
      setIcon(reloadBtn, "refresh-cw");
      reloadBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        reloadBtn.addClass("pdh-spin");
        await this.reloadPlugin(activeId);
        setTimeout(() => reloadBtn.removeClass("pdh-spin"), 400);
      });
    }
  }

  // --- GitHub & Community Links (Strictly Respects Saved User URL) ---

  getGitHubUrl(pluginId) {
    if (this.settings.customRepos && Object.prototype.hasOwnProperty.call(this.settings.customRepos, pluginId)) {
      const saved = this.settings.customRepos[pluginId];
      if (!saved) return "";
      const parts = this.extractGitHubRepoParts(saved);
      return parts ? parts.repoUrl : this.normalizeUrl(saved);
    }
    return this.inferGitHubUrlFromManifest(pluginId);
  }

  getGitHubReleasesUrl(pluginId) {
    const repoUrl = this.getGitHubUrl(pluginId);
    const parts = this.extractGitHubRepoParts(repoUrl);
    return parts ? parts.releasesUrl : "";
  }

  getCommunityUrl(pluginId) {
    if (this.settings.customCommunityUrls && Object.prototype.hasOwnProperty.call(this.settings.customCommunityUrls, pluginId)) {
      const saved = this.settings.customCommunityUrls[pluginId];
      if (saved) return this.normalizeUrl(saved);
    }
    return `https://obsidian.md/plugins?id=${encodeURIComponent(pluginId)}`;
  }

  async fetchCommunityRegistryData(pluginId, forceRefresh = false) {
    try {
      if (!this.communityRegistryCache || forceRefresh) {
        const [pluginsRes, statsRes] = await Promise.all([
          requestUrl({ url: COMMUNITY_PLUGINS_JSON }),
          requestUrl({ url: COMMUNITY_STATS_JSON })
        ]);
        const pluginsList = pluginsRes.json || JSON.parse(pluginsRes.text);
        const statsMap = statsRes.json || JSON.parse(statsRes.text);
        const pluginsMap = {};
        if (Array.isArray(pluginsList)) {
          for (const item of pluginsList) {
            if (item && item.id) pluginsMap[item.id] = item;
          }
        }
        this.communityRegistryCache = { pluginsMap, statsMap: statsMap || {} };
      }

      const entry = this.communityRegistryCache.pluginsMap[pluginId] || null;
      const stat = this.communityRegistryCache.statsMap[pluginId] || null;
      const downloads = stat && typeof stat.downloads === "number" ? stat.downloads : null;
      const latestStoreVersion = stat && stat.latest ? stat.latest : null;

      return {
        found: !!(entry || stat),
        entry,
        stat,
        downloads,
        latestStoreVersion
      };
    } catch (e) {
      console.error("[Nabz] Community registry fetch error:", e);
      return { found: false, error: e.message };
    }
  }

  // --- GitHub Bundle Fetcher ---

  async fetchGitHubRepoTextFile(owner, repo, fileName, headers) {
    for (const branch of ["main", "master"]) {
      try {
        const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${fileName}`;
        const res = await requestUrl({ url: rawUrl, headers });
        if (res.status === 200) {
          return { exists: true, text: res.text, branch };
        }
      } catch (e) {}
    }
    return { exists: false, text: null, branch: null };
  }

  async fetchGitHubRepoBinaryFile(owner, repo, fileName, headers) {
    for (const branch of ["main", "master"]) {
      try {
        const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${fileName}`;
        const res = await requestUrl({ url: rawUrl, headers });
        if (res.status === 200 && res.arrayBuffer) {
          return { exists: true, data: new Uint8Array(res.arrayBuffer), branch };
        }
      } catch (e) {}
    }
    return { exists: false, data: null, branch: null };
  }

  async fetchGitHubPluginBundle(repoUrl) {
    const parts = this.extractGitHubRepoParts(repoUrl);
    if (!parts) {
      throw new Error(this.t("ghInvalidUrl"));
    }

    const { owner, repo } = parts;
    const headers = {
      "Accept": "application/vnd.github+json",
      "User-Agent": "Nabz-Dev-Hub"
    };
    const rawHeaders = {
      "User-Agent": "Nabz-Dev-Hub"
    };

    const filesMap = new Map();
    let sourceLabel = "";
    let version = "";

    try {
      const relRes = await requestUrl({
        url: `https://api.github.com/repos/${owner}/${repo}/releases/latest`,
        headers
      });
      const rel = relRes.json;
      if (rel && Array.isArray(rel.assets) && rel.assets.length > 0) {
        version = String(rel.tag_name || "").replace(/^v/i, "");
        sourceLabel = rel.tag_name ? `Release ${rel.tag_name}` : "Latest Release";

        const wanted = ["manifest.json", "main.js", "styles.css", "versions.json"];
        for (const fname of wanted) {
          const asset = rel.assets.find(a => a && a.name === fname);
          if (asset && asset.browser_download_url) {
            try {
              const dl = await requestUrl({ url: asset.browser_download_url, headers: rawHeaders });
              if (dl.status === 200 && dl.arrayBuffer) {
                filesMap.set(fname, new Uint8Array(dl.arrayBuffer));
              }
            } catch (e) {}
          }
        }

        if (!filesMap.has("main.js") || !filesMap.has("manifest.json")) {
          const zipAsset = rel.assets.find(a => a && a.name && a.name.toLowerCase().endsWith(".zip"));
          if (zipAsset && zipAsset.browser_download_url) {
            try {
              const dlZip = await requestUrl({ url: zipAsset.browser_download_url, headers: rawHeaders });
              if (dlZip.status === 200 && dlZip.arrayBuffer) {
                const extracted = await extractZipBuffer(dlZip.arrayBuffer);
                for (const ef of extracted) {
                  if (!filesMap.has(ef.name)) {
                    filesMap.set(ef.name, ef.data);
                  }
                }
              }
            } catch (e) {}
          }
        }
      }
    } catch (e) {}

    if (!filesMap.has("manifest.json") || !filesMap.has("main.js")) {
      const [mRes, mainRes, cssRes] = await Promise.all([
        filesMap.has("manifest.json") ? Promise.resolve({ exists: false }) : this.fetchGitHubRepoBinaryFile(owner, repo, "manifest.json", rawHeaders),
        filesMap.has("main.js") ? Promise.resolve({ exists: false }) : this.fetchGitHubRepoBinaryFile(owner, repo, "main.js", rawHeaders),
        filesMap.has("styles.css") ? Promise.resolve({ exists: false }) : this.fetchGitHubRepoBinaryFile(owner, repo, "styles.css", rawHeaders)
      ]);

      if (mRes.exists) filesMap.set("manifest.json", mRes.data);
      if (mainRes.exists) filesMap.set("main.js", mainRes.data);
      if (cssRes.exists) filesMap.set("styles.css", cssRes.data);

      const usedBranch = mRes.branch || mainRes.branch || "main";
      if (!sourceLabel) {
        sourceLabel = `Branch: ${usedBranch}`;
      } else {
        sourceLabel += ` + ${usedBranch}`;
      }
    }

    if (!filesMap.has("manifest.json") || !filesMap.has("main.js")) {
      throw new Error(this.t("ghDownloadMissingFiles"));
    }

    if (!version) {
      try {
        const text = new TextDecoder("utf-8").decode(filesMap.get("manifest.json"));
        const parsed = JSON.parse(text);
        if (parsed && parsed.version) version = String(parsed.version);
      } catch (e) {}
    }

    const files = Array.from(filesMap.entries()).map(([name, data]) => ({ name, data }));
    return {
      files,
      version: version || "?",
      source: sourceLabel,
      repoUrl: parts.repoUrl
    };
  }

  async commitFilesToPlugin(pluginId, filesToWrite, backupLabel = "") {
    if (this.settings.autoBackupOnDrop) {
      await this.createBackup(pluginId, backupLabel);
    }

    const targetDir = await this.ensureRelDir(await this.getPluginRelDir(pluginId));
    const adapter = this.app.vault.adapter;
    const copied = [];

    for (const f of filesToWrite) {
      try {
        const dest = normalizePath(`${targetDir}/${f.targetName}`);
        await adapter.writeBinary(dest, f.data.buffer.slice(f.data.byteOffset, f.data.byteOffset + f.data.byteLength));
        copied.push(f.targetName);
      } catch (err) {
        console.error("[Nabz] Write error:", err);
        new Notice(this.t("writeError", f.targetName));
      }
    }

    if (copied.length > 0) {
      delete this.ghVersionCache[pluginId];
      delete this.manifestCache[pluginId];
      await this.readPluginManifest(pluginId);

      new Notice(this.t("replacedNotice", copied.join(", ")));
      if (this.settings.autoReloadOnDrop) {
        await this.reloadPlugin(pluginId);
      } else {
        this.renderStatusBar();
      }
      this.refreshView();
    }
    return copied;
  }

  async installPluginFromGitHubUrl(rawUrl) {
    const parts = this.extractGitHubRepoParts(rawUrl);
    if (!parts) {
      new Notice(`⚠️ ${this.t("ghInvalidUrl")}`);
      return null;
    }

    new Notice(this.t("installGhFetching"));
    try {
      const bundle = await this.fetchGitHubPluginBundle(parts.repoUrl);
      const installedId = await this.installNewPluginFromFiles(bundle.files);
      if (installedId) {
        this.settings.customRepos[installedId] = parts.repoUrl;
        await this.saveSettings();
        this.refreshView();
      }
      return installedId;
    } catch (err) {
      console.error("[Nabz] Install from GitHub error:", err);
      new Notice(this.t("ghDownloadFailed", err.message));
      return null;
    }
  }

  // --- Manifest Validation & Auto-Cleaner ---

  validateManifest(manifestObj) {
    const errors = [];
    const warnings = [];
    const tips = [];

    if (!manifestObj || typeof manifestObj !== "object") {
      return { valid: false, errors: [{ type: "invalid", field: "root", message: "Invalid JSON object" }], warnings: [], tips: [] };
    }

    const requiredFields = ["id", "name", "version", "minAppVersion", "description", "author"];
    for (const req of requiredFields) {
      if (manifestObj[req] === undefined || manifestObj[req] === null || String(manifestObj[req]).trim() === "") {
        errors.push({
          type: "missing",
          field: req,
          message: this.t("manifestErrMissingField", req)
        });
      }
    }

    if (manifestObj.id && String(manifestObj.id).trim() !== "") {
      const idStr = String(manifestObj.id).trim();
      if (!PLUGIN_ID_REGEX.test(idStr)) {
        errors.push({
          type: "id-format",
          field: "id",
          message: this.t("manifestErrIdFormat")
        });
      }
    }

    for (const verField of ["version", "minAppVersion"]) {
      if (manifestObj[verField] && String(manifestObj[verField]).trim() !== "") {
        if (!SEMVER_REGEX.test(String(manifestObj[verField]).trim())) {
          errors.push({
            type: "semver",
            field: verField,
            message: this.t("manifestErrSemver", verField)
          });
        }
      }
    }

    const maxLen = Math.max(50, Number(this.settings.manifestMaxDescLength) || 250);
    if (this.settings.enforceManifestMaxDesc && typeof manifestObj.description === "string") {
      const descLen = manifestObj.description.trim().length;
      if (descLen > maxLen) {
        errors.push({
          type: "desc-length",
          field: "description",
          message: this.t("manifestErrDescTooLong", descLen, maxLen)
        });
      }
    }

    const urlFields = new Set(["authorUrl", "fundingUrl"]);

    const inspectValue = (key, val) => {
      if (typeof val === "string") {
        if (OBSIDIAN_WORD_REGEX.test(val)) {
          if (urlFields.has(key)) {
            warnings.push({
              type: "obsidian-url",
              field: key,
              message: this.t("manifestWarnObsidianUrl", key)
            });
          } else {
            errors.push({
              type: "obsidian",
              field: key,
              message: this.t("manifestErrObsidianField", key)
            });
          }
        }

        if (PERSIAN_CHAR_REGEX.test(val)) {
          const matches = val.match(PERSIAN_WORD_GLOBAL_REGEX);
          const sample = matches ? matches.slice(0, 3).join(" ") : "فارسی";
          errors.push({
            type: "persian",
            field: key,
            message: this.t("manifestErrPersianField", key, sample)
          });
        }
      } else if (val && typeof val === "object" && !Array.isArray(val)) {
        for (const [subKey, subVal] of Object.entries(val)) {
          inspectValue(`${key}.${subKey}`, subVal);
        }
      }
    };

    for (const [k, v] of Object.entries(manifestObj)) {
      if (PERSIAN_CHAR_REGEX.test(k)) {
        errors.push({
          type: "persian",
          field: k,
          message: this.t("manifestErrPersianField", k, k)
        });
      }
      inspectValue(k, v);
    }

    if (typeof manifestObj.description === "string" && manifestObj.description.trim().length > 0) {
      const trimmed = manifestObj.description.trim();
      if (!/[.!?]$/.test(trimmed)) {
        tips.push(this.t("manifestTipPeriod"));
      }
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
      tips
    };
  }

  autoCleanManifest(manifestObj) {
    let cleaned = this.applyDeveloperDefaultsToManifest(manifestObj, false);
    const maxLen = Math.max(50, Number(this.settings.manifestMaxDescLength) || 250);

    const stripObsidian = (str) => {
      return String(str || "")
        .replace(/\b(for|in|on|with)\s+obsidian\b/gi, "")
        .replace(/\bobsidian('s|’s)?\b/gi, "")
        .replace(/(ابسیدین|آبسیدین|ابسیدیان|آبسیدیان)/g, "")
        .replace(PERSIAN_WORD_GLOBAL_REGEX, "")
        .replace(/\s{2,}/g, " ")
        .replace(/\s+([.,;:!?])/g, "$1")
        .trim();
    };

    if (typeof cleaned.name === "string") {
      cleaned.name = stripObsidian(cleaned.name);
    }
    if (typeof cleaned.description === "string") {
      let desc = stripObsidian(cleaned.description);
      if (this.settings.enforceManifestMaxDesc && desc.length > maxLen) {
        desc = desc.slice(0, maxLen - 1).trim();
      }
      if (desc && !/[.!?]$/.test(desc)) {
        if (this.settings.enforceManifestMaxDesc && desc.length >= maxLen) {
          desc = desc.slice(0, maxLen - 1).trim();
        }
        desc += ".";
      }
      cleaned.description = desc;
    }
    if (typeof cleaned.author === "string") {
      cleaned.author = stripObsidian(cleaned.author);
    }
    if (typeof cleaned.id === "string") {
      cleaned.id = cleaned.id
        .toLowerCase()
        .replace(/obsidian-?/gi, "")
        .replace(PERSIAN_WORD_GLOBAL_REGEX, "")
        .replace(/[^a-z0-9-]+/g, "-")
        .replace(/-{2,}/g, "-")
        .replace(/^-+|-+$/g, "")
        .trim();
    }

    return cleaned;
  }

  async saveManifestObject(pluginId, manifestObj) {
    const validation = this.validateManifest(manifestObj);
    if (!validation.valid) {
      new Notice(this.t("manifestSaveBlockedNotice"));
      return false;
    }

    const adapter = this.app.vault.adapter;
    const pluginDir = await this.getPluginRelDir(pluginId);
    if (!(await adapter.exists(pluginDir))) {
      new Notice(this.t("manifestNotFound"));
      return false;
    }
    const mp = normalizePath(`${pluginDir}/manifest.json`);
    await adapter.write(mp, JSON.stringify(manifestObj, null, "\t") + "\n");
    this.manifestCache[pluginId] = manifestObj;
    this.renderStatusBar();
    new Notice(this.t("manifestSavedNotice"));
    return true;
  }

  // --- GitHub Version & Repo vs Release Parity ---

  normalizeTextForCompare(str) {
    return String(str || "").replace(/\r\n/g, "\n").trim();
  }

  async fetchGitHubVersion(pluginId) {
    const repoUrl = this.getGitHubUrl(pluginId);
    if (!repoUrl) {
      return { status: "no-url", error: this.t("ghNoUrl") };
    }

    const parts = this.extractGitHubRepoParts(repoUrl);
    if (!parts) {
      return { status: "error", error: this.t("ghInvalidUrl") };
    }

    const { owner, repo } = parts;
    const headers = {
      "Accept": "application/vnd.github+json",
      "User-Agent": "Nabz-Dev-Hub"
    };

    try {
      let version = null;
      let displayLink = parts.releasesUrl;
      let sourceLabel = "";
      let releaseData = null;
      let publishedAt = null;

      try {
        const res = await requestUrl({
          url: `https://api.github.com/repos/${owner}/${repo}/releases/latest`,
          headers
        });
        releaseData = res.json;
        if (releaseData && releaseData.tag_name) {
          version = String(releaseData.tag_name).replace(/^v/i, "");
          displayLink = releaseData.html_url || parts.releasesUrl;
          publishedAt = releaseData.published_at || releaseData.created_at || null;
          sourceLabel = "Latest Release";
        }
      } catch (e) {}

      if (!version) {
        try {
          const res = await requestUrl({
            url: `https://api.github.com/repos/${owner}/${repo}/tags`,
            headers
          });
          const tags = res.json;
          if (Array.isArray(tags) && tags.length > 0 && tags[0].name) {
            version = String(tags[0].name).replace(/^v/i, "");
            displayLink = `https://github.com/${owner}/${repo}/tags`;
            sourceLabel = "Latest Tag";
          }
        } catch (e) {}
      }

      const [repoManifestRes, repoMainRes, repoCssRes] = await Promise.all([
        this.fetchGitHubRepoTextFile(owner, repo, "manifest.json", headers),
        this.fetchGitHubRepoTextFile(owner, repo, "main.js", headers),
        this.fetchGitHubRepoTextFile(owner, repo, "styles.css", headers)
      ]);

      let repoManifestObj = null;
      if (repoManifestRes.exists) {
        try {
          repoManifestObj = JSON.parse(repoManifestRes.text);
          if (!version && repoManifestObj && repoManifestObj.version) {
            version = String(repoManifestObj.version).replace(/^v/i, "");
            displayLink = parts.repoUrl;
            sourceLabel = `${repoManifestRes.branch}/manifest.json`;
          }
        } catch (e) {}
      }

      let parity = null;
      if (releaseData && Array.isArray(releaseData.assets)) {
        const findAsset = (name) => releaseData.assets.find(a => a && a.name === name);
        const relManifestAsset = findAsset("manifest.json");
        const relMainAsset = findAsset("main.js");
        const relCssAsset = findAsset("styles.css");

        const fetchAssetText = async (asset) => {
          if (!asset || !asset.browser_download_url) return null;
          try {
            const r = await requestUrl({ url: asset.browser_download_url, headers: { "User-Agent": "Nabz-Dev-Hub" } });
            return r.text;
          } catch (e) {
            return null;
          }
        };

        const [relManifestText, relMainText, relCssText] = await Promise.all([
          fetchAssetText(relManifestAsset),
          fetchAssetText(relMainAsset),
          fetchAssetText(relCssAsset)
        ]);

        let relManifestObj = null;
        if (relManifestText) {
          try { relManifestObj = JSON.parse(relManifestText); } catch (e) {}
        }

        const repoVer = repoManifestObj ? String(repoManifestObj.version || "") : null;
        const relVer = relManifestObj ? String(relManifestObj.version || "") : null;
        let manifestStatus = "none";
        if (repoManifestRes.exists && relManifestText !== null) {
          manifestStatus = (repoVer === relVer && this.normalizeTextForCompare(repoManifestRes.text) === this.normalizeTextForCompare(relManifestText))
            ? "same"
            : "diff";
        } else if (repoManifestRes.exists) {
          manifestStatus = "missing_rel";
        } else if (relManifestText !== null) {
          manifestStatus = "missing_repo";
        }

        let mainStatus = "none";
        if (repoMainRes.exists && relMainText !== null) {
          mainStatus = this.normalizeTextForCompare(repoMainRes.text) === this.normalizeTextForCompare(relMainText)
            ? "same"
            : "diff";
        } else if (repoMainRes.exists) {
          mainStatus = "missing_rel";
        } else if (relMainText !== null) {
          mainStatus = "missing_repo";
        }

        let cssStatus = "none";
        if (repoCssRes.exists && relCssText !== null) {
          cssStatus = this.normalizeTextForCompare(repoCssRes.text) === this.normalizeTextForCompare(relCssText)
            ? "same"
            : "diff";
        } else if (repoCssRes.exists) {
          cssStatus = "missing_rel";
        } else if (relCssText !== null) {
          cssStatus = "missing_repo";
        }

        const allOk = (manifestStatus === "same") && (mainStatus === "same") && (cssStatus === "same" || cssStatus === "none");

        parity = {
          hasRelease: true,
          allOk,
          repoVer,
          relVer,
          manifestStatus,
          mainStatus,
          cssStatus
        };
      } else {
        parity = { hasRelease: false };
      }

      if (version) {
        const result = {
          status: "ok",
          version,
          url: displayLink,
          source: sourceLabel,
          publishedAt,
          parity
        };
        this.ghVersionCache[pluginId] = result;
        return result;
      }

      const errRes = { status: "error", error: this.t("ghNotFound") };
      this.ghVersionCache[pluginId] = errRes;
      return errRes;
    } catch (err) {
      console.error("[Nabz] GitHub fetch error:", err);
      const errRes = { status: "error", error: this.t("ghFetchError") };
      this.ghVersionCache[pluginId] = errRes;
      return errRes;
    }
  }


  // ======================================================
  // Desktop Source Project Builder (npm install + npm run build)
  // ======================================================

  expandHomePath(bridge, rawPath) {
    const trimmed = String(rawPath || "").trim();
    if (!trimmed) return "";
    if (trimmed === "~") return bridge.os.homedir();
    if (trimmed.startsWith("~/") || trimmed.startsWith("~\\")) {
      return bridge.path.join(bridge.os.homedir(), trimmed.slice(2));
    }
    return trimmed;
  }

  buildEnhancedEnv(bridge) {
    const env = Object.assign({}, process.env);
    const sep = process.platform === "win32" ? ";" : ":";
    const extraDirs = [];

    const customBin = this.expandHomePath(bridge, this.settings.customNodeBinPath || "");
    if (customBin) extraDirs.push(customBin);

    const home = bridge.os.homedir();
    if (process.platform === "darwin") {
      extraDirs.push(
        "/opt/homebrew/bin",
        "/opt/homebrew/sbin",
        "/usr/local/bin",
        "/usr/local/sbin",
        bridge.path.join(home, ".volta", "bin"),
        bridge.path.join(home, ".asdf", "shims"),
        bridge.path.join(home, ".fnm", "current", "bin"),
        bridge.path.join(home, ".nodenv", "shims")
      );
      // Scan nvm installed node versions and pick the highest version first
      try {
        const nvmDir = bridge.path.join(home, ".nvm", "versions", "node");
        if (bridge.fs.existsSync(nvmDir)) {
          const vers = bridge.fs.readdirSync(nvmDir)
            .filter(v => /^v\d+/.test(v))
            .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
          for (const v of vers) {
            extraDirs.push(bridge.path.join(nvmDir, v, "bin"));
          }
        }
      } catch (e) {}
    } else if (process.platform === "linux") {
      extraDirs.push(
        "/usr/local/bin",
        "/usr/bin",
        bridge.path.join(home, ".volta", "bin"),
        bridge.path.join(home, ".asdf", "shims")
      );
      try {
        const nvmDir = bridge.path.join(home, ".nvm", "versions", "node");
        if (bridge.fs.existsSync(nvmDir)) {
          const vers = bridge.fs.readdirSync(nvmDir)
            .filter(v => /^v\d+/.test(v))
            .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
          for (const v of vers) {
            extraDirs.push(bridge.path.join(nvmDir, v, "bin"));
          }
        }
      } catch (e) {}
    } else if (process.platform === "win32") {
      extraDirs.push(
        "C:\\Program Files\\nodejs",
        bridge.path.join(home, "AppData", "Roaming", "npm"),
        bridge.path.join(home, ".volta", "bin")
      );
    }

    const existingParts = String(env.PATH || env.Path || "").split(sep).filter(Boolean);
    const seen = new Set();
    const merged = [];
    for (const dir of [...extraDirs, ...existingParts]) {
      if (!dir || seen.has(dir)) continue;
      seen.add(dir);
      merged.push(dir);
    }
    env.PATH = merged.join(sep);
    if (process.platform === "win32") env.Path = env.PATH;
    return env;
  }

  resolveBinary(bridge, binName, env) {
    const isWin = process.platform === "win32";
    const names = isWin ? [`${binName}.cmd`, `${binName}.exe`, binName] : [binName];
    const sep = isWin ? ";" : ":";
    const dirs = String(env.PATH || "").split(sep).filter(Boolean);
    for (const dir of dirs) {
      for (const candidate of names) {
        const full = bridge.path.join(dir, candidate);
        try {
          if (bridge.fs.existsSync(full)) return full;
        } catch (e) {}
      }
    }
    return isWin && binName === "npm" ? "npm.cmd" : binName;
  }

  async testNodeAndNpm() {
    const bridge = this.getDesktopBridge();
    if (!bridge || !bridge.cp) {
      return { ok: false, error: this.t("buildDesktopOnlyNotice") };
    }
    const env = this.buildEnhancedEnv(bridge);
    const nodeBin = this.resolveBinary(bridge, "node", env);
    const npmBin = this.resolveBinary(bridge, "npm", env);

    const runQuick = (bin, args) => new Promise((resolve, reject) => {
      bridge.cp.execFile(bin, args, { env, timeout: 10000, shell: process.platform === "win32" }, (err, stdout, stderr) => {
        if (err) reject(new Error(stderr ? stderr.trim() : err.message));
        else resolve(String(stdout || "").trim());
      });
    });

    try {
      const [nodeVer, npmVer] = await Promise.all([
        runQuick(nodeBin, ["-v"]),
        runQuick(npmBin, ["-v"])
      ]);
      return { ok: true, nodeVer, npmVer, nodeBin, npmBin };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  async pickLocalFolderDialog() {
    const bridge = this.getDesktopBridge();
    if (!bridge) return null;
    if (bridge.dialog && typeof bridge.dialog.showOpenDialog === "function") {
      try {
        const res = await bridge.dialog.showOpenDialog({
          properties: ["openDirectory"]
        });
        if (res && !res.canceled && Array.isArray(res.filePaths) && res.filePaths[0]) {
          return res.filePaths[0];
        }
        return null;
      } catch (e) {
        console.warn("[Nabz] Electron dialog failed:", e);
      }
    }
    return null;
  }

  openLocalDirectoryInOS(dirPath) {
    const bridge = this.getDesktopBridge();
    if (!bridge || !bridge.shell || !dirPath) return;
    const expanded = this.expandHomePath(bridge, dirPath);
    if (bridge.fs.existsSync(expanded)) {
      bridge.shell.openPath(expanded);
    } else {
      new Notice(this.t("sourceDirNotFoundOnDisk", expanded));
    }
  }

  getLinkedSourceDir(pluginId) {
    if (this.settings.customSourceDirs && this.settings.customSourceDirs[pluginId]) {
      return this.settings.customSourceDirs[pluginId];
    }
    return "";
  }

  updateBuildState(patch) {
    if (!this.lastBuildState) {
      this.lastBuildState = {
        status: "running",
        projectName: "",
        step: "",
        logs: [],
        sourceDir: "",
        startedAt: Date.now(),
        endedAt: null,
        error: ""
      };
    }
    Object.assign(this.lastBuildState, patch);
    this.notifyBuildUI();
  }

  appendBuildLog(chunk) {
    if (!this.lastBuildState) return;
    const text = String(chunk || "");
    if (!text) return;
    this.lastBuildState.logs.push(text);
    // Keep last 400 chunks so DOM stays fast
    if (this.lastBuildState.logs.length > 400) {
      this.lastBuildState.logs = this.lastBuildState.logs.slice(-350);
    }
    this.notifyBuildUI();
  }

  notifyBuildUI() {
    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_NABZ);
    for (const leaf of leaves) {
      if (leaf.view && typeof leaf.view.syncBuildPanel === "function") {
        leaf.view.syncBuildPanel();
      }
    }
  }

  cancelActiveBuild(silent = false) {
    if (!this.activeBuild) return;
    this.activeBuild.cancelled = true;
    if (this.activeBuild.child) {
      try {
        this.activeBuild.child.kill("SIGTERM");
        setTimeout(() => {
          try {
            if (this.activeBuild && this.activeBuild.child) {
              this.activeBuild.child.kill("SIGKILL");
            }
          } catch (e) {}
        }, 1200);
      } catch (e) {}
    }
    if (!silent) {
      this.updateBuildState({
        status: "cancelled",
        step: this.t("buildStatusCancelled"),
        endedAt: Date.now()
      });
      new Notice(this.t("buildCancelledNotice"));
    }
    this.activeBuild = null;
  }

  runBuildCommand(bridge, cmd, args, cwd, env) {
    return new Promise((resolve, reject) => {
      if (this.activeBuild && this.activeBuild.cancelled) {
        reject(new Error("CANCELLED"));
        return;
      }

      this.appendBuildLog(`\n$ ${bridge.path.basename(cmd)} ${args.join(" ")}\n`);

      let child;
      try {
        child = bridge.cp.spawn(cmd, args, {
          cwd,
          env,
          shell: process.platform === "win32"
        });
      } catch (spawnErr) {
        reject(spawnErr);
        return;
      }

      if (this.activeBuild) {
        this.activeBuild.child = child;
      }

      let stderrTail = "";

      child.stdout.on("data", (buf) => {
        this.appendBuildLog(buf.toString("utf8"));
      });

      child.stderr.on("data", (buf) => {
        const s = buf.toString("utf8");
        stderrTail = (stderrTail + s).slice(-1500);
        this.appendBuildLog(s);
      });

      child.on("error", (err) => {
        if (this.activeBuild) this.activeBuild.child = null;
        if (err && err.code === "ENOENT") {
          reject(new Error(this.t("buildNpmNotFound")));
        } else {
          reject(err);
        }
      });

      child.on("close", (code) => {
        if (this.activeBuild) this.activeBuild.child = null;
        if (this.activeBuild && this.activeBuild.cancelled) {
          reject(new Error("CANCELLED"));
          return;
        }
        if (code === 0) {
          resolve();
        } else {
          const hint = stderrTail.trim().split("\n").slice(-3).join(" | ");
          reject(new Error(hint || `Process exited with code ${code}`));
        }
      });
    });
  }

  writeZipTreeToDisk(bridge, destDir, entries) {
    bridge.fs.mkdirSync(destDir, { recursive: true });
    const resolvedRoot = bridge.path.resolve(destDir);
    for (const entry of entries) {
      const targetPath = bridge.path.resolve(destDir, entry.path);
      if (!targetPath.startsWith(resolvedRoot + bridge.path.sep) && targetPath !== resolvedRoot) {
        continue;
      }
      bridge.fs.mkdirSync(bridge.path.dirname(targetPath), { recursive: true });
      bridge.fs.writeFileSync(targetPath, Buffer.from(entry.data));
    }
  }

  async buildSourceDirectory(rawSourceDir, options = {}) {
    const bridge = this.getDesktopBridge();
    if (!bridge || !bridge.cp || !bridge.fs) {
      new Notice(this.t("buildDesktopOnlyNotice"));
      return null;
    }

    if (this.activeBuild) {
      new Notice(this.t("buildAlreadyRunning"));
      return null;
    }

    const sourceDir = this.expandHomePath(bridge, rawSourceDir);
    if (!sourceDir || !bridge.fs.existsSync(sourceDir)) {
      new Notice(this.t("sourceDirNotFoundOnDisk", sourceDir || rawSourceDir));
      return null;
    }

    const pkgPath = bridge.path.join(sourceDir, "package.json");
    if (!bridge.fs.existsSync(pkgPath)) {
      new Notice(this.t("buildNoPackageJson"));
      return null;
    }

    let pkgJson = {};
    try {
      pkgJson = JSON.parse(bridge.fs.readFileSync(pkgPath, "utf8"));
    } catch (e) {
      new Notice(this.t("buildFailedNotice", "Invalid package.json"));
      return null;
    }

    let manifestName = pkgJson.name || bridge.path.basename(sourceDir);
    const manifestPath = bridge.path.join(sourceDir, "manifest.json");
    if (bridge.fs.existsSync(manifestPath)) {
      try {
        const m = JSON.parse(bridge.fs.readFileSync(manifestPath, "utf8"));
        if (m && (m.name || m.id)) manifestName = m.name || m.id;
      } catch (e) {}
    }

    const startedAt = Date.now();
    this.activeBuild = { cancelled: false, child: null };
    this.lastBuildState = {
      status: "running",
      projectName: manifestName,
      step: this.t("buildStepNpmInstall"),
      logs: [`[Nabz Builder] Source: ${sourceDir}\n`],
      sourceDir,
      startedAt,
      endedAt: null,
      error: ""
    };
    this.notifyBuildUI();

    try {
      const env = this.buildEnhancedEnv(bridge);
      const npmBin = this.resolveBinary(bridge, "npm", env);

      const nodeModulesPath = bridge.path.join(sourceDir, "node_modules");
      const needInstall = options.forceInstall || !bridge.fs.existsSync(nodeModulesPath);

      if (needInstall) {
        this.updateBuildState({ step: this.t("buildStepNpmInstall") });
        await this.runBuildCommand(bridge, npmBin, ["install", "--no-audit", "--no-fund"], sourceDir, env);
      } else {
        this.appendBuildLog("[Nabz Builder] node_modules exists — skipping npm install.\n");
      }

      const scripts = (pkgJson && pkgJson.scripts) || {};
      if (this.settings.runTestsBeforeInstall && scripts.test) {
        this.updateBuildState({ step: this.t("buildStepNpmTest") });
        await this.runBuildCommand(bridge, npmBin, ["test"], sourceDir, env);
      }

      const buildScript = scripts.build ? "build" : (scripts.compile ? "compile" : null);
      if (!buildScript) {
        throw new Error("No \"build\" script found in package.json.");
      }

      this.updateBuildState({ step: this.t("buildStepNpmBuild") });
      await this.runBuildCommand(bridge, npmBin, ["run", buildScript], sourceDir, env);

      // Collect built artifacts
      this.updateBuildState({ step: this.t("buildStepDeploying") });
      const artifactNames = ["manifest.json", "main.js", "styles.css", "versions.json"];
      const builtFiles = [];

      // Check root first, then dist/ or build/ if main.js wasn't output to root
      let outputDir = sourceDir;
      if (!bridge.fs.existsSync(bridge.path.join(sourceDir, "main.js"))) {
        for (const sub of ["dist", "build", "out"]) {
          const cand = bridge.path.join(sourceDir, sub);
          if (bridge.fs.existsSync(bridge.path.join(cand, "main.js"))) {
            outputDir = cand;
            break;
          }
        }
      }

      for (const fname of artifactNames) {
        let fp = bridge.path.join(outputDir, fname);
        if (!bridge.fs.existsSync(fp) && outputDir !== sourceDir) {
          fp = bridge.path.join(sourceDir, fname);
        }
        if (bridge.fs.existsSync(fp)) {
          const buf = bridge.fs.readFileSync(fp);
          builtFiles.push({ name: fname, data: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) });
        }
      }

      const hasMain = builtFiles.some(f => f.name === "main.js");
      const hasManifest = builtFiles.some(f => f.name === "manifest.json");
      if (!hasMain || !hasManifest) {
        throw new Error(this.t("buildMissingOutput"));
      }

      let builtManifest = null;
      try {
        const mEntry = builtFiles.find(f => f.name === "manifest.json");
        builtManifest = JSON.parse(new TextDecoder("utf-8").decode(mEntry.data));
      } catch (e) {}

      const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
      this.activeBuild = null;
      this.updateBuildState({
        status: "success",
        step: this.t("buildStepDone"),
        endedAt: Date.now()
      });
      new Notice(this.t("buildSuccessNotice", (builtManifest && builtManifest.name) || manifestName, elapsedSec));

      return {
        files: builtFiles,
        manifest: builtManifest,
        sourceDir
      };
    } catch (err) {
      const wasCancelled = err && err.message === "CANCELLED";
      this.activeBuild = null;
      if (!wasCancelled) {
        const msg = err && err.message ? err.message : String(err);
        this.appendBuildLog(`\n[ERROR] ${msg}\n`);
        this.updateBuildState({
          status: "error",
          step: this.t("buildStatusError"),
          error: msg,
          endedAt: Date.now()
        });
        new Notice(this.t("buildFailedNotice", msg));
      }
      return null;
    }
  }

  async buildSourceZipEntries(analysis, zipFileName, options = {}) {
    const bridge = this.getDesktopBridge();
    if (!bridge || !bridge.fs) {
      new Notice(this.t("buildDesktopOnlyNotice"));
      return null;
    }
    if (this.activeBuild) {
      new Notice(this.t("buildAlreadyRunning"));
      return null;
    }

    const baseName = (analysis.manifestObj && analysis.manifestObj.id)
      || (analysis.packageObj && analysis.packageObj.name)
      || String(zipFileName || "plugin-source").replace(/\.zip$/i, "");
    const safeSlug = String(baseName).replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "plugin-source";

    const workRoot = this.settings.keepSourceAfterBuild
      ? this.expandHomePath(bridge, this.settings.buildWorkDir || "~/Nabz-Builds")
      : bridge.path.join(bridge.os.tmpdir(), "nabz-builds");

    const projectDir = bridge.path.join(workRoot, safeSlug);

    // Extract fresh source files while preserving existing node_modules if present!
    this.lastBuildState = {
      status: "running",
      projectName: (analysis.manifestObj && analysis.manifestObj.name) || safeSlug,
      step: this.t("buildStepExtracting"),
      logs: [`[Nabz Builder] Extracting ${analysis.entries.length} files to ${projectDir}...\n`],
      sourceDir: projectDir,
      startedAt: Date.now(),
      endedAt: null,
      error: ""
    };
    this.notifyBuildUI();

    try {
      // Remove stale src/ if re-extracting over an existing build folder so deleted files don't linger
      const oldSrcDir = bridge.path.join(projectDir, "src");
      if (bridge.fs.existsSync(oldSrcDir)) {
        bridge.fs.rmSync(oldSrcDir, { recursive: true, force: true });
      }
      this.writeZipTreeToDisk(bridge, projectDir, analysis.entries);
    } catch (err) {
      this.updateBuildState({
        status: "error",
        step: this.t("buildStatusError"),
        error: err.message,
        endedAt: Date.now()
      });
      new Notice(this.t("buildFailedNotice", err.message));
      return null;
    }

    // Check if package.json exists; force install only if node_modules missing or package.json updated
    const result = await this.buildSourceDirectory(projectDir, {
      forceInstall: !!options.forceInstall
    });

    if (result && result.manifest && result.manifest.id && this.settings.keepSourceAfterBuild) {
      this.settings.customSourceDirs[result.manifest.id] = projectDir;
      await this.saveSettings();
    } else if (!this.settings.keepSourceAfterBuild) {
      try {
        bridge.fs.rmSync(projectDir, { recursive: true, force: true });
      } catch (e) {}
    }

    return result;
  }

  // --- Core Developer Actions ---

  async reloadPlugin(pluginId) {
    if (!pluginId) return;
    const plugins = this.app.plugins;
    const isSelf = pluginId === this.manifest.id;
    const start = Date.now();
    const okMsg = (ms) => this.t("reloadedNotice", pluginId, ms);
    const errMsg = (msg) => this.t("reloadError", msg);

    const doReload = async () => {
      try {
        if (plugins.enabledPlugins.has(pluginId)) {
          await plugins.disablePlugin(pluginId);
        }
        if (typeof plugins.loadManifests === "function") {
          await plugins.loadManifests();
        }
        await plugins.enablePlugin(pluginId);
        const ms = Date.now() - start;
        new Notice(okMsg(ms));
      } catch (err) {
        console.error("[Nabz] Reload error:", err);
        new Notice(errMsg(err.message));
      }
    };

    if (isSelf) {
      setTimeout(() => { doReload(); }, 60);
    } else {
      await doReload();
      this.renderStatusBar();
      this.refreshView();
    }
  }

  async installNewPluginFromFiles(files) {
    const manifestFile = files.find(f => f.name === "manifest.json");
    const mainFile = files.find(f => f.name === "main.js");

    if (!manifestFile || !mainFile) {
      new Notice(this.t("installMissingFiles"));
      return null;
    }

    let manifestObj = null;
    try {
      const mText = new TextDecoder("utf-8").decode(manifestFile.data);
      manifestObj = JSON.parse(mText);
    } catch (e) {
      new Notice(this.t("installInvalidManifest"));
      return null;
    }

    if (!manifestObj || !manifestObj.id) {
      new Notice(this.t("installInvalidManifest"));
      return null;
    }

    const pluginId = manifestObj.id;
    const targetDir = await this.ensureRelDir(`${this.getPluginsRootRelDir()}/${pluginId}`);
    const adapter = this.app.vault.adapter;

    for (const f of files) {
      const dest = normalizePath(`${targetDir}/${f.name}`);
      await adapter.writeBinary(dest, f.data.buffer.slice(f.data.byteOffset, f.data.byteOffset + f.data.byteLength));
    }

    this.manifestCache[pluginId] = manifestObj;

    if (typeof this.app.plugins.loadManifests === "function") {
      await this.app.plugins.loadManifests();
    }
    if (typeof this.app.plugins.enablePluginAndSave === "function") {
      await this.app.plugins.enablePluginAndSave(pluginId);
    } else {
      await this.app.plugins.enablePlugin(pluginId);
      await this.forceSaveCommunityPluginsConfig(pluginId, true);
    }

    if (!this.settings.pinnedPlugins.includes(pluginId)) {
      this.settings.pinnedPlugins.push(pluginId);
    }
    if (!Object.prototype.hasOwnProperty.call(this.settings.customRepos, pluginId)) {
      const inferred = this.inferGitHubUrlFromManifest(pluginId);
      if (inferred) this.settings.customRepos[pluginId] = inferred;
    }
    this.settings.activePluginId = pluginId;
    await this.saveSettings();

    new Notice(this.t("installSuccess", manifestObj.name || pluginId, pluginId));
    return pluginId;
  }

  suggestStandardFileName(fileName) {
    const lower = fileName.toLowerCase();
    if (lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".cjs")) {
      return "main.js";
    }
    if (lower.endsWith(".css")) {
      return "styles.css";
    }
    if (lower.endsWith(".json")) {
      if (lower.includes("version")) return "versions.json";
      if (lower.includes("data")) return "data.json";
      return "manifest.json";
    }
    return fileName;
  }

  async createBackup(pluginId, label = "") {
    const adapter = this.app.vault.adapter;
    const pluginDir = await this.getPluginRelDir(pluginId);
    if (!(await adapter.exists(pluginDir))) return null;

    const manifest = await this.readPluginManifest(pluginId);
    const version = manifest ? manifest.version : "0.0.0";
    const now = new Date();
    const pad = n => String(n).padStart(2, "0");
    const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
    const folderName = `v${version}__${stamp}${label ? "__" + label : ""}`;

    const rootDir = await this.getBackupsRootRelDir(pluginId);
    const backupDir = await this.ensureRelDir(`${rootDir}/${folderName}`);

    const filesToBackup = ["main.js", "styles.css", "manifest.json", "versions.json"];
    if (this.settings.includeDataInBackup) {
      filesToBackup.push("data.json");
    }

    let copiedCount = 0;
    for (const file of filesToBackup) {
      const src = normalizePath(`${pluginDir}/${file}`);
      if (await adapter.exists(src)) {
        const bin = await adapter.readBinary(src);
        await adapter.writeBinary(normalizePath(`${backupDir}/${file}`), bin);
        copiedCount++;
      }
    }

    if (copiedCount === 0) {
      try { await adapter.remove(backupDir); } catch (e) {}
      return null;
    }

    await this.pruneOldBackups(pluginId);
    return folderName;
  }

  async listBackups(pluginId) {
    const adapter = this.app.vault.adapter;
    const root = await this.getBackupsRootRelDir(pluginId);
    if (!(await adapter.exists(root))) return [];

    const listed = await adapter.list(root);
    const items = [];

    for (const folderPath of listed.folders) {
      const folderName = folderPath.split("/").pop() || folderPath;
      const parts = folderName.split("__");
      let mtime = 0;
      let files = [];
      try {
        const st = await adapter.stat(folderPath);
        if (st && st.mtime) mtime = st.mtime;
        const inner = await adapter.list(folderPath);
        files = inner.files.map(f => f.split("/").pop());
      } catch (e) {}

      items.push({
        name: folderName,
        version: parts[0] || "?",
        dateStr: (parts[1] || "").replace("_", " ").replace(/-/g, "/").replace(/\/(\d\d)\/(\d\d)$/, ":$1:$2"),
        relPath: normalizePath(folderPath),
        mtime,
        files
      });
    }

    return items.sort((a, b) => b.mtime - a.mtime);
  }

  async pruneOldBackups(pluginId) {
    const max = Math.max(1, Number(this.settings.maxBackupsPerPlugin) || 10);
    const backups = await this.listBackups(pluginId);
    if (backups.length > max) {
      const toDelete = backups.slice(max);
      for (const b of toDelete) {
        await this.removeRelDirRecursive(b.relPath);
      }
    }
  }

  async removeRelDirRecursive(relDir) {
    const adapter = this.app.vault.adapter;
    const norm = normalizePath(relDir);
    if (!(await adapter.exists(norm))) return;
    try {
      const listed = await adapter.list(norm);
      for (const f of listed.files) {
        await adapter.remove(f);
      }
      for (const sub of listed.folders) {
        await this.removeRelDirRecursive(sub);
      }
      await adapter.remove(norm);
    } catch (e) {
      console.warn("[Nabz] Failed removing folder:", norm, e);
    }
  }

  async restoreBackup(pluginId, backupName) {
    const adapter = this.app.vault.adapter;
    const rootDir = await this.getBackupsRootRelDir(pluginId);
    const backupDir = normalizePath(`${rootDir}/${backupName}`);
    const pluginDir = await this.getPluginRelDir(pluginId);

    if (!(await adapter.exists(backupDir))) {
      new Notice(this.t("backupNotFound"));
      return false;
    }

    const listed = await adapter.list(backupDir);
    for (const srcFile of listed.files) {
      const fileName = srcFile.split("/").pop();
      const bin = await adapter.readBinary(srcFile);
      await adapter.writeBinary(normalizePath(`${pluginDir}/${fileName}`), bin);
    }

    delete this.manifestCache[pluginId];
    await this.readPluginManifest(pluginId);

    new Notice(this.t("restoredNotice", backupName.split("__")[0]));
    if (this.settings.autoReloadOnDrop) {
      await this.reloadPlugin(pluginId);
    } else {
      this.renderStatusBar();
      this.refreshView();
    }
    return true;
  }

  async deleteBackup(pluginId, backupName) {
    const rootDir = await this.getBackupsRootRelDir(pluginId);
    const backupDir = normalizePath(`${rootDir}/${backupName}`);
    await this.removeRelDirRecursive(backupDir);
  }

  async clearAllBackups() {
    const base = await this.getAllBackupsBaseRelDir();
    await this.removeRelDirRecursive(base);
    await this.ensureRelDir(base);
    new Notice(this.t("allBackupsCleared"));
    this.refreshView();
  }

  async saveVersion(pluginId, newVersion) {
    const adapter = this.app.vault.adapter;
    const pluginDir = await this.getPluginRelDir(pluginId);
    const manifestPath = normalizePath(`${pluginDir}/manifest.json`);
    if (!(await adapter.exists(manifestPath))) {
      new Notice(this.t("manifestNotFound"));
      return false;
    }

    const manifest = JSON.parse(await adapter.read(manifestPath));
    manifest.version = newVersion;
    await adapter.write(manifestPath, JSON.stringify(manifest, null, "\t") + "\n");
    this.manifestCache[pluginId] = manifest;

    const versionsPath = normalizePath(`${pluginDir}/versions.json`);
    if (await adapter.exists(versionsPath)) {
      try {
        const versions = JSON.parse(await adapter.read(versionsPath));
        versions[newVersion] = manifest.minAppVersion || "1.0.0";
        await adapter.write(versionsPath, JSON.stringify(versions, null, "\t") + "\n");
      } catch (e) {
        console.warn("[Nabz] Failed to update versions.json", e);
      }
    }

    this.renderStatusBar();
    new Notice(this.t("versionSaved", newVersion));
    return true;
  }

  openExternal(url) {
    const clean = this.normalizeUrl(url);
    if (!clean) {
      new Notice(this.t("noLinkNotice"));
      return;
    }
    const bridge = this.getDesktopBridge();
    if (bridge && bridge.shell) {
      try {
        bridge.shell.openExternal(clean);
        return;
      } catch (e) {}
    }
    window.open(clean, "_blank");
  }

  openPluginSettings(pluginId) {
    this.app.setting.open();
    setTimeout(() => {
      this.app.setting.openTabById(pluginId);
    }, 60);
  }

  async exportReleaseBundle(pluginId) {
    const adapter = this.app.vault.adapter;
    const pluginDir = await this.getPluginRelDir(pluginId);
    const manifest = await this.readPluginManifest(pluginId);
    const version = manifest ? manifest.version : "0.0.0";
    const bundleName = `${pluginId}-v${version}`;

    const releaseFiles = ["main.js", "manifest.json", "styles.css"];
    const collected = [];

    for (const f of releaseFiles) {
      const fp = normalizePath(`${pluginDir}/${f}`);
      if (await adapter.exists(fp)) {
        const ab = await adapter.readBinary(fp);
        collected.push({ name: f, data: new Uint8Array(ab) });
      }
    }

    if (collected.length === 0) {
      new Notice(this.t("exportNone"));
      return;
    }

    const bridge = this.getDesktopBridge();

    if (bridge && bridge.fs && bridge.path && bridge.os) {
      let rawDir = (this.settings.exportDir || "~/Downloads").trim();
      if (rawDir.startsWith("~")) {
        rawDir = bridge.path.join(bridge.os.homedir(), rawDir.slice(1));
      }
      bridge.fs.mkdirSync(rawDir, { recursive: true });

      if (this.settings.exportAsZip) {
        const zipBytes = buildZipBuffer(collected);
        const zipPath = bridge.path.join(rawDir, `${bundleName}.zip`);
        bridge.fs.writeFileSync(zipPath, Buffer.from(zipBytes));
        new Notice(this.t("exportSaved", collected.length, `${bundleName}.zip`));
        if (bridge.shell) bridge.shell.openPath(rawDir);
        return;
      }

      const outDir = bridge.path.join(rawDir, bundleName);
      bridge.fs.mkdirSync(outDir, { recursive: true });
      for (const item of collected) {
        bridge.fs.writeFileSync(bridge.path.join(outDir, item.name), Buffer.from(item.data));
      }
      new Notice(this.t("exportSaved", collected.length, bundleName));
      if (bridge.shell) bridge.shell.openPath(outDir);
      return;
    }

    const mobileDir = await this.ensureRelDir(this.settings.mobileExportDir || "Nabz-Releases");
    const zipBytes = buildZipBuffer(collected);
    const vaultZipPath = normalizePath(`${mobileDir}/${bundleName}.zip`);
    await adapter.writeBinary(vaultZipPath, zipBytes.buffer.slice(zipBytes.byteOffset, zipBytes.byteOffset + zipBytes.byteLength));
    new Notice(this.t("exportSaved", collected.length, vaultZipPath));

    try {
      const fileObj = new File([zipBytes], `${bundleName}.zip`, { type: "application/zip" });
      if (navigator.canShare && navigator.canShare({ files: [fileObj] })) {
        await navigator.share({ files: [fileObj], title: `${bundleName}.zip` });
      }
    } catch (e) {}
  }

  async resetPluginData(pluginId) {
    const adapter = this.app.vault.adapter;
    const pluginDir = await this.getPluginRelDir(pluginId);
    const dataPath = normalizePath(`${pluginDir}/data.json`);
    if (!(await adapter.exists(dataPath))) {
      new Notice(this.t("dataNotFound"));
      return;
    }
    const backupsRoot = await this.getBackupsRootRelDir(pluginId);
    const backupPath = normalizePath(`${backupsRoot}/data.backup.${Date.now()}.json`);
    const bin = await adapter.readBinary(dataPath);
    await adapter.writeBinary(backupPath, bin);
    await adapter.remove(dataPath);
    new Notice(this.t("dataResetDone"));
  }
}

// ======================================================
// Responsive Flow & Collapsible Accordion Sidebar View
// ======================================================
class DevHubSidebarView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.subView = null; // null | "install" | "stats" | "manifest" | "data"
    this.showPinManager = false;
    this.showRepoEditor = false;
    this.showParityDetails = false;
    this.pinFilter = "all"; // "all" | "enabled" | "disabled"
    this.draftVersionParts = null;
    this.draftPluginId = null;
    this.isFetchingGh = false;
    this.isDownloadingGh = false;

    this.installStagedFiles = new Map();
    this.installGhUrl = "";
    this.installLocalDir = "";
    this.isInstallingFromGh = false;
    this.buildPanelContainer = null;

    this.pendingRename = null;
    this.pendingMismatch = null;

    this.manifestDraft = null;
    this.manifestRawMode = false;
    this.manifestRawText = "";
  }

  getViewType() {
    return VIEW_TYPE_NABZ;
  }

  getDisplayText() {
    return this.plugin.t("appName");
  }

  getIcon() {
    return "wrench";
  }

  async onOpen() {
    this.contentEl.addClass("pdh-sidebar-view");
    if (Platform.isMobile) {
      this.contentEl.addClass("pdh-is-mobile");
    }
    await this.render();
    this.autoCheckGitHubIfNeeded();
  }

  async onClose() {
    if (this.pendingRename && this.pendingRename.resolve) {
      this.pendingRename.resolve(null);
      this.pendingRename = null;
    }
    this.pendingMismatch = null;
    this.contentEl.empty();
  }

  askFileRenameInline(fileName) {
    return new Promise((resolve) => {
      this.pendingRename = {
        originalName: fileName,
        suggestedName: this.plugin.suggestStandardFileName(fileName),
        resolve: async (choice) => {
          this.pendingRename = null;
          await this.render();
          resolve(choice);
        }
      };
      this.render();
    });
  }

  parseVersion(verStr) {
    const parts = (verStr || "1.0.0").split(".").map(n => parseInt(n, 10) || 0);
    while (parts.length < 3) parts.push(0);
    return parts.slice(0, 3);
  }

  async autoCheckGitHubIfNeeded() {
    if (!this.plugin.settings.autoCheckGitHubOnOpen) return;
    const activeId = this.plugin.settings.activePluginId;
    if (!activeId) return;
    if (!this.plugin.getGitHubUrl(activeId)) return;
    if (this.plugin.ghVersionCache[activeId]) return;

    this.isFetchingGh = true;
    await this.render();
    await this.plugin.fetchGitHubVersion(activeId);
    this.isFetchingGh = false;
    if (this.contentEl.isConnected) {
      await this.render();
    }
  }

  createCollapsibleSection(parent, secKey, titleText, iconName, options = {}) {
    const isCollapsed = this.plugin.isSectionCollapsed(secKey);
    const card = parent.createDiv({
      cls: `pdh-card pdh-accordion ${isCollapsed ? "is-collapsed" : "is-open"} ${options.extraCardClass || ""}`
    });

    const header = card.createDiv({ cls: "pdh-acc-header" });
    const left = header.createDiv({ cls: "pdh-acc-title-wrap" });

    if (iconName) {
      const ic = left.createSpan({ cls: "pdh-acc-icon" });
      setIcon(ic, iconName);
    }

    left.createSpan({ cls: "pdh-acc-title", text: titleText });

    if (options.badgeText) {
      left.createSpan({
        cls: `pdh-acc-badge ${options.badgeClass || ""}`,
        text: options.badgeText
      });
    }

    const right = header.createDiv({ cls: "pdh-acc-right" });
    if (options.renderHeaderRight) {
      options.renderHeaderRight(right);
    }

    const chevron = right.createSpan({ cls: "pdh-acc-chevron" });
    setIcon(chevron, "chevron-down");

    const body = card.createDiv({ cls: "pdh-acc-body" });

    header.addEventListener("click", async (e) => {
      if (e.target && e.target.closest("button, a, input")) return;
      await this.plugin.toggleSectionCollapsed(secKey);
      const nowCollapsed = this.plugin.isSectionCollapsed(secKey);
      card.toggleClass("is-collapsed", nowCollapsed);
      card.toggleClass("is-open", !nowCollapsed);
    });

    return { card, header, body };
  }


  syncBuildPanel() {
    if (this.buildPanelContainer && this.buildPanelContainer.isConnected) {
      this.renderBuildStatusCard(this.buildPanelContainer);
    } else if (this.contentEl && this.contentEl.isConnected) {
      this.render();
    }
  }

  renderBuildStatusCard(slotEl) {
    slotEl.empty();
    const state = this.plugin.lastBuildState;
    if (!state) return;

    const t = (k, ...a) => this.plugin.t(k, ...a);
    const card = slotEl.createDiv({ cls: `pdh-card pdh-build-card is-${state.status}` });

    const top = card.createDiv({ cls: "pdh-build-head" });
    const titleWrap = top.createDiv({ cls: "pdh-build-title-wrap" });
    const statusText = state.status === "running"
      ? t("buildStatusRunning")
      : state.status === "success"
        ? t("buildStatusSuccess")
        : state.status === "cancelled"
          ? t("buildStatusCancelled")
          : t("buildStatusError");

    titleWrap.createSpan({ cls: `pdh-build-pill is-${state.status}`, text: statusText });
    titleWrap.createSpan({ cls: "pdh-build-name", text: state.projectName || "Plugin" });

    const topBtns = top.createDiv({ cls: "pdh-build-actions" });

    if (state.status === "running") {
      const cancelBtn = topBtns.createEl("button", {
        cls: "pdh-btn-sm is-danger-subtle",
        text: t("buildBtnCancel")
      });
      cancelBtn.addEventListener("click", () => {
        this.plugin.cancelActiveBuild(false);
      });
    } else {
      if (state.sourceDir && this.plugin.settings.keepSourceAfterBuild) {
        const openSrcBtn = topBtns.createEl("button", {
          cls: "pdh-btn-sm",
          text: t("buildBtnOpenSrc")
        });
        openSrcBtn.addEventListener("click", () => {
          this.plugin.openLocalDirectoryInOS(state.sourceDir);
        });
      }

      const copyBtn = topBtns.createEl("button", {
        cls: "pdh-btn-sm",
        text: t("buildBtnCopyLog")
      });
      copyBtn.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(state.logs.join(""));
          new Notice(t("buildLogCopied"));
        } catch (e) {}
      });

      const closeBtn = topBtns.createEl("button", {
        cls: "pdh-btn-sm",
        text: "✕"
      });
      closeBtn.setAttr("aria-label", t("buildBtnDismiss"));
      closeBtn.addEventListener("click", () => {
        this.plugin.lastBuildState = null;
        slotEl.empty();
      });
    }

    card.createDiv({ cls: "pdh-build-step", text: state.step });

    const logEl = card.createEl("pre", {
      cls: "pdh-build-log",
      text: state.logs.join("")
    });
    logEl.scrollTop = logEl.scrollHeight;
  }

  async render() {
    const { contentEl } = this;
    const scrollTop = contentEl.scrollTop;
    contentEl.empty();
    contentEl.removeClass("pdh-rtl", "pdh-ltr");
    contentEl.addClass(this.plugin.isRTL() ? "pdh-rtl" : "pdh-ltr");

    if (this.subView === "install") {
      await this.renderInstallSubView(contentEl);
      contentEl.scrollTop = scrollTop;
      return;
    }

    const activeId = this.plugin.settings.activePluginId;
    if (this.subView === "stats" && activeId) {
      await this.renderStatsSubView(contentEl, activeId);
      contentEl.scrollTop = scrollTop;
      return;
    }
    if (this.subView === "manifest" && activeId) {
      await this.renderManifestSubView(contentEl, activeId);
      contentEl.scrollTop = scrollTop;
      return;
    }
    if (this.subView === "data" && activeId) {
      await this.renderDataJsonSubView(contentEl, activeId);
      contentEl.scrollTop = scrollTop;
      return;
    }

    await this.renderMainDashboard(contentEl);
    contentEl.scrollTop = scrollTop;
  }

  // ======================================================
  // Main Sidebar Dashboard
  // ======================================================
  async renderMainDashboard(contentEl) {
    const t = (k, ...a) => this.plugin.t(k, ...a);
    const isMobile = Platform.isMobile;
    const pinned = this.plugin.settings.pinnedPlugins;
    let activeId = this.plugin.settings.activePluginId;

    if ((!activeId || !(await this.plugin.readPluginManifest(activeId))) && pinned.length > 0) {
      activeId = pinned[0];
      this.plugin.settings.activePluginId = activeId;
      await this.plugin.saveSettings();
    }

    // --- Header ---
    const header = contentEl.createDiv({ cls: "pdh-header" });
    const titleWrap = header.createDiv({ cls: "pdh-title-wrap" });
    const logoIcon = titleWrap.createSpan({ cls: "pdh-logo-icon" });
    setIcon(logoIcon, "zap");
    titleWrap.createEl("h2", { text: t("appName") });
    titleWrap.createSpan({
      cls: `pdh-platform-pill ${isMobile ? "is-mobile" : "is-desktop"}`,
      text: isMobile ? t("mobileBadge") : t("desktopBadge")
    });

    const headerActions = header.createDiv({ cls: "pdh-header-actions" });

    const installNewBtn = headerActions.createEl("button", {
      cls: "pdh-btn-ghost is-accent-ghost",
      text: t("installNewPluginBtn")
    });
    installNewBtn.addEventListener("click", async () => {
      this.installStagedFiles.clear();
      this.installGhUrl = "";
      this.pendingMismatch = null;
      this.subView = "install";
      await this.render();
    });

    const pinToggleBtn = headerActions.createEl("button", {
      cls: "pdh-btn-ghost",
      text: this.showPinManager ? t("closePluginList") : t("managePlugins")
    });
    pinToggleBtn.addEventListener("click", async () => {
      this.showPinManager = !this.showPinManager;
      await this.render();
    });

    const langBtn = headerActions.createEl("button", {
      cls: "pdh-btn-ghost pdh-lang-btn",
      text: this.plugin.isRTL() ? "EN" : "فا"
    });
    langBtn.setAttr("aria-label", "Switch Language / تغییر زبان");
    langBtn.addEventListener("click", async () => {
      this.plugin.settings.language = this.plugin.isRTL() ? "en" : "fa";
      await this.plugin.saveSettings();
      await this.render();
    });

    if (this.showPinManager || pinned.length === 0) {
      this.renderPinManager(contentEl);
      if (pinned.length === 0) return;
    }

    // --- Flow-Wrapped Pinned Plugin Tabs ---
    const tabsEl = contentEl.createDiv({ cls: "pdh-tabs" });
    for (const id of pinned) {
      const m = await this.plugin.readPluginManifest(id);
      if (!m) continue;
      const isEnabled = this.plugin.isPluginEnabled(id);
      const isWatching = this.plugin.isWatching(id);
      const tab = tabsEl.createEl("button", {
        cls: `pdh-tab ${id === activeId ? "is-active" : ""} ${!isEnabled ? "is-disabled-plugin" : ""}`
      });
      tab.createSpan({ cls: `pdh-tab-dot ${isWatching ? "is-watching" : (isEnabled ? "is-on" : "is-off")}` });
      tab.createSpan({ cls: "pdh-tab-name", text: m.name });
      tab.createSpan({ cls: "pdh-tab-ver", text: `v${m.version}` });
      tab.addEventListener("click", async () => {
        this.plugin.settings.activePluginId = id;
        this.showRepoEditor = false;
        this.showParityDetails = false;
        this.pendingMismatch = null;
        this.draftPluginId = null;
        this.draftVersionParts = null;
        await this.plugin.saveSettings();
        await this.render();
        this.autoCheckGitHubIfNeeded();
      });
    }

    if (!activeId) return;
    const manifest = await this.plugin.readPluginManifest(activeId);
    if (!manifest) {
      contentEl.createDiv({ cls: "pdh-empty", text: t("manifestNotFound") });
      return;
    }

    if (this.draftPluginId !== activeId || !this.draftVersionParts) {
      this.draftPluginId = activeId;
      this.draftVersionParts = this.parseVersion(manifest.version);
    }

    const draftStr = this.draftVersionParts.join(".");
    const isVersionDirty = draftStr !== manifest.version;
    const isEnabled = this.plugin.isPluginEnabled(activeId);
    const isSelf = activeId === this.plugin.manifest.id;

    this.buildPanelContainer = contentEl.createDiv({ cls: "pdh-build-slot" });
    this.renderBuildStatusCard(this.buildPanelContainer);

    if (this.pendingMismatch && this.pendingMismatch.targetPluginId === activeId) {
      this.renderMismatchWarningCard(contentEl);
    }

    const manifestValidation = this.plugin.validateManifest(manifest);
    if (!manifestValidation.valid) {
      const warnBanner = contentEl.createDiv({
        cls: "pdh-manifest-warn-banner",
        text: t("manifestBannerWarn", manifestValidation.errors.length)
      });
      warnBanner.addEventListener("click", async () => {
        await this.openManifestEditor(activeId);
      });
    }

    // --- Hero Card ---
    const heroCard = contentEl.createDiv({ cls: "pdh-card pdh-hero-card" });

    const infoBar = heroCard.createDiv({ cls: "pdh-info-bar" });
    const meta = infoBar.createDiv({ cls: "pdh-meta" });

    const switchWrap = meta.createDiv({ cls: "pdh-switch-wrap" });
    switchWrap.createDiv({ cls: `pdh-switch ${isEnabled ? "is-on" : ""}` });
    switchWrap.createSpan({
      cls: `pdh-switch-label ${isEnabled ? "is-on" : ""}`,
      text: isEnabled ? t("statusEnabled") : t("statusDisabled")
    });
    switchWrap.addEventListener("click", async () => {
      await this.plugin.togglePluginEnabled(activeId);
    });

    meta.createSpan({ cls: "pdh-plugin-id", text: manifest.id });
    if (isSelf) {
      meta.createSpan({ cls: "pdh-self-tag", text: t("selfTag") });
    }

    const versionControl = infoBar.createDiv({ cls: "pdh-ver-control" });
    const labels = ["Major", "Minor", "Patch"];

    this.draftVersionParts.forEach((num, idx) => {
      const seg = versionControl.createDiv({ cls: "pdh-ver-seg" });
      seg.setAttr("aria-label", labels[idx]);

      const minusBtn = seg.createEl("button", { cls: "pdh-ver-step", text: "−" });
      minusBtn.addEventListener("click", async () => {
        if (this.draftVersionParts[idx] > 0) {
          this.draftVersionParts[idx] -= 1;
          await this.render();
        }
      });

      seg.createSpan({ cls: "pdh-ver-num", text: String(num) });

      const plusBtn = seg.createEl("button", { cls: "pdh-ver-step", text: "+" });
      plusBtn.addEventListener("click", async () => {
        this.draftVersionParts[idx] += 1;
        await this.render();
      });

      if (idx < 2) {
        versionControl.createSpan({ cls: "pdh-ver-dot", text: "." });
      }
    });

    const saveVerBtn = versionControl.createEl("button", {
      cls: `pdh-btn-sm ${isVersionDirty ? "mod-cta" : ""}`,
      text: t("save")
    });
    saveVerBtn.disabled = !isVersionDirty;
    saveVerBtn.addEventListener("click", async () => {
      if (await this.plugin.saveVersion(activeId, draftStr)) {
        await this.render();
      }
    });

    const ghInfo = this.plugin.ghVersionCache[activeId];
    const lastUpd = await this.plugin.getPluginLastUpdated(activeId);
    const metaStrip = heroCard.createDiv({ cls: "pdh-meta-strip" });

    const updGroup = metaStrip.createDiv({ cls: "pdh-updated-group" });

    const localItem = updGroup.createSpan({ cls: "pdh-updated-item" });
    const clockIcon = localItem.createSpan();
    setIcon(clockIcon, "clock");
    localItem.createSpan({
      text: `${t("lastUpdatedLocal")} ${lastUpd ? this.plugin.formatRelativeTime(lastUpd.timestamp) : t("neverUpdated")}`
    });
    if (lastUpd) {
      localItem.setAttr("aria-label", `${this.plugin.formatExactTime(lastUpd.timestamp)} (${lastUpd.file})`);
    }

    if (ghInfo && ghInfo.status === "ok" && ghInfo.publishedAt) {
      const ghUpdItem = updGroup.createSpan({ cls: "pdh-updated-item" });
      const ghClock = ghUpdItem.createSpan();
      setIcon(ghClock, "calendar");
      ghUpdItem.createSpan({
        text: `${t("lastUpdatedGh")} ${this.plugin.formatRelativeTime(ghInfo.publishedAt)}`
      });
      ghUpdItem.setAttr("aria-label", this.plugin.formatExactTime(ghInfo.publishedAt));
    }

    if (!isMobile) {
      const isWatching = this.plugin.isWatching(activeId);
      const watchBtn = metaStrip.createEl("button", {
        cls: `pdh-watch-pill ${isWatching ? "is-watching" : ""}`
      });
      watchBtn.createSpan({ cls: "pdh-watch-dot" });
      watchBtn.createSpan({ text: isWatching ? t("hotReloadOn") : t("hotReloadOff") });
      watchBtn.addEventListener("click", async () => {
        await this.plugin.toggleWatcher(activeId);
        await this.render();
      });
    }

    // --- Section 1: Desktop Quick Open Files ---
    if (!isMobile) {
      const { body: qoBody } = this.createCollapsibleSection(
        contentEl,
        "quickOpen",
        t("secHeaderQuickOpen"),
        "code-2"
      );

      const qoFlow = qoBody.createDiv({ cls: "pdh-flow-row" });

      const addFileBtn = (iconName, label, tooltip, onClick) => {
        const b = qoFlow.createEl("button", { cls: "pdh-qo-btn" });
        b.setAttr("aria-label", tooltip);
        const ic = b.createSpan({ cls: "pdh-btn-icon" });
        setIcon(ic, iconName);
        b.createSpan({ text: label });
        b.addEventListener("click", onClick);
        return b;
      };

      addFileBtn("file-code", "main.js", t("openMainTooltip"), () => {
        this.plugin.openPluginFileInDefaultApp(activeId, "main.js");
      });

      addFileBtn("paintbrush", "styles.css", t("openStylesTooltip"), () => {
        this.plugin.openPluginFileInDefaultApp(activeId, "styles.css");
      });

      addFileBtn("folder-open", t("btnFolder"), t("openFolderTooltip"), () => {
        this.plugin.openPluginFolderInOS(activeId);
      });

      const linkedSrc = this.plugin.getLinkedSourceDir(activeId);
      if (linkedSrc) {
        const buildBtn = addFileBtn("hammer", t("btnBuildFromSource"), `${t("btnBuildFromSourceTooltip")}
(${linkedSrc})`, async () => {
          const result = await this.plugin.buildSourceDirectory(linkedSrc, { forceInstall: false });
          if (!result) return;
          const filesToWrite = result.files.map(f => ({ targetName: f.name, data: f.data }));
          const mismatch = this.plugin.detectIncomingPluginMismatch(activeId, filesToWrite);
          if (mismatch) {
            this.pendingMismatch = {
              targetPluginId: activeId,
              filesToWrite,
              backupLabel: "pre-build",
              info: mismatch
            };
            await this.render();
            return;
          }
          this.draftPluginId = null;
          await this.plugin.commitFilesToPlugin(activeId, filesToWrite, "pre-build");
        });
        buildBtn.addClass("is-accent-qo");

        addFileBtn("folder-code", t("btnOpenSourceDir"), linkedSrc, () => {
          this.plugin.openLocalDirectoryInOS(linkedSrc);
        });
      } else {
        addFileBtn("folder-plus", t("btnLinkSourceDir"), t("btnBuildFromSourceTooltip"), async () => {
          const picked = await this.plugin.pickLocalFolderDialog();
          if (picked) {
            this.plugin.settings.customSourceDirs[activeId] = picked;
            await this.plugin.saveSettings();
            new Notice(t("sourceDirLinkedNotice", picked));
            await this.render();
          } else {
            this.installLocalDir = "";
            this.subView = "install";
            await this.render();
          }
        });
      }
    }

    // --- Section 2: GitHub Repo, Auto Releases & Parity ---
    const ghUrl = this.plugin.getGitHubUrl(activeId);
    const autoReleasesUrl = this.plugin.getGitHubReleasesUrl(activeId);
    const communityUrl = this.plugin.getCommunityUrl(activeId);

    const ghBadgeText = (ghInfo && ghInfo.status === "ok") ? `v${ghInfo.version}` : "";
    const ghBadgeCls = (ghInfo && ghInfo.status === "ok")
      ? (ghInfo.version === manifest.version ? "is-ok" : "is-warn")
      : "";

    const { body: repoBody } = this.createCollapsibleSection(
      contentEl,
      "github",
      t("secHeaderGithub"),
      "github",
      { badgeText: ghBadgeText, badgeClass: ghBadgeCls }
    );

    const repoBar = repoBody.createDiv({ cls: "pdh-repo-bar" });

    if (ghUrl) {
      const link = repoBar.createEl("span", {
        cls: "pdh-repo-link",
        text: this.plugin.formatDisplayUrl(ghUrl)
      });
      link.setAttr("aria-label", ghUrl);
      link.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.plugin.openExternal(ghUrl);
      });

      if (autoReleasesUrl) {
        const relBadge = repoBar.createEl("span", {
          cls: "pdh-gh-badge is-rel-link",
          text: t("releasesLinkLabel")
        });
        relBadge.setAttr("aria-label", `${t("releasesLinkTooltip")} (${autoReleasesUrl})`);
        relBadge.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.plugin.openExternal(autoReleasesUrl);
        });
      }
    } else {
      repoBar.createSpan({ cls: "pdh-repo-empty", text: t("repoNotSet") });
    }

    if (this.isFetchingGh) {
      repoBar.createSpan({ cls: "pdh-gh-badge is-loading", text: t("checkingGh") });
    } else if (ghInfo && ghInfo.status === "ok") {
      const isSynced = ghInfo.version === manifest.version;
      const badge = repoBar.createEl("span", {
        cls: `pdh-gh-badge ${isSynced ? "is-synced" : "is-diff"}`,
        text: `GH: v${ghInfo.version}`
      });
      badge.setAttr("aria-label", t("ghSourceTooltip", ghInfo.source));
      badge.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.plugin.openExternal(ghInfo.url || autoReleasesUrl || ghUrl);
      });

      if (ghInfo.parity && ghInfo.parity.hasRelease) {
        const pBadge = repoBar.createEl("span", {
          cls: `pdh-gh-badge ${ghInfo.parity.allOk ? "is-synced" : "is-diff"}`,
          text: ghInfo.parity.allOk ? "Repo=Rel ✓" : "Repo≠Rel !"
        });
        pBadge.addEventListener("click", async () => {
          this.showParityDetails = !this.showParityDetails;
          await this.render();
        });
      }
    } else if (ghInfo && ghInfo.status === "error") {
      const errBadge = repoBar.createSpan({ cls: "pdh-gh-badge is-err", text: t("ghErrorShort") });
      errBadge.setAttr("aria-label", ghInfo.error);
    }

    const checkGhBtn = repoBar.createEl("button", { cls: "pdh-icon-btn" });
    checkGhBtn.setAttr("aria-label", t("ghCheckTooltip"));
    setIcon(checkGhBtn, "refresh-cw");
    checkGhBtn.addEventListener("click", async () => {
      this.isFetchingGh = true;
      await this.render();
      const res = await this.plugin.fetchGitHubVersion(activeId);
      this.isFetchingGh = false;
      if (res.status === "ok") {
        new Notice(t("ghVersionNotice", res.version, res.source));
      } else {
        new Notice(`⚠️ ${res.error}`);
      }
      await this.render();
    });

    const editRepoBtn = repoBar.createEl("button", {
      cls: "pdh-btn-sm",
      text: this.showRepoEditor ? t("close") : t("editLink")
    });
    editRepoBtn.addEventListener("click", async () => {
      this.showRepoEditor = !this.showRepoEditor;
      await this.render();
    });

    if (ghInfo && ghInfo.status === "ok" && ghInfo.parity && (this.showParityDetails || !ghInfo.parity.allOk)) {
      this.renderParityBox(repoBody, ghInfo.parity);
    }

    if (this.showRepoEditor) {
      const repoBox = repoBody.createDiv({ cls: "pdh-repo-editor-box" });

      const makeUrlRow = (label, placeholder, val, extraBtnBuilder = null) => {
        const row = repoBox.createDiv({ cls: "pdh-repo-row" });
        row.createSpan({ cls: "pdh-repo-label", text: label });
        const inp = row.createEl("input", {
          type: "text",
          cls: "pdh-input-ltr",
          placeholder,
          value: this.plugin.formatDisplayUrl(val)
        });
        inp.addEventListener("focus", () => inp.select());
        if (extraBtnBuilder) {
          extraBtnBuilder(row, inp);
        }
        const clr = row.createEl("button", { cls: "pdh-btn-sm", text: "✕" });
        clr.setAttr("aria-label", t("clear"));
        clr.addEventListener("click", () => { inp.value = ""; inp.focus(); });
        return inp;
      };

      const defaultRepoSuggestion = this.plugin.buildDefaultRepoUrlForPlugin(activeId);

      const repoInput = makeUrlRow(
        t("repoUrlLabel"),
        defaultRepoSuggestion ? this.plugin.formatDisplayUrl(defaultRepoSuggestion) : t("repoPlaceholder"),
        ghUrl,
        (row, inp) => {
          const suggestBtn = row.createEl("button", {
            cls: "pdh-btn-sm",
            text: "✨"
          });
          suggestBtn.setAttr("aria-label", t("btnUseDefaultRepo"));
          suggestBtn.addEventListener("click", () => {
            const defUrl = this.plugin.buildDefaultRepoUrlForPlugin(activeId);
            if (!defUrl) {
              new Notice(t("noDefaultGhUserNotice"));
              return;
            }
            inp.value = this.plugin.formatDisplayUrl(defUrl);
            new Notice(t("defaultRepoAppliedNotice", this.plugin.formatDisplayUrl(defUrl)));
          });
        }
      );

      const commInput = makeUrlRow(t("communityUrlLabel"), t("communityPlaceholder"), communityUrl);

      repoBox.createDiv({ cls: "pdh-repo-hint", text: t("autoReleaseHint") });

      const saveRow = repoBox.createDiv({ cls: "pdh-repo-save-row" });
      const saveBtn = saveRow.createEl("button", { cls: "mod-cta", text: t("saveAndCheckGh") });
      saveBtn.addEventListener("click", async () => {
        const rawRepo = repoInput.value.trim();
        const parts = this.plugin.extractGitHubRepoParts(rawRepo);
        const cleanRepo = rawRepo ? (parts ? parts.repoUrl : this.plugin.normalizeUrl(rawRepo)) : "";
        const cleanComm = this.plugin.normalizeUrl(commInput.value);
        this.plugin.settings.customRepos[activeId] = cleanRepo;
        this.plugin.settings.customCommunityUrls[activeId] = cleanComm;
        delete this.plugin.ghVersionCache[activeId];
        await this.plugin.saveSettings();
        this.showRepoEditor = false;
        new Notice(t("linksSaved"));
        if (cleanRepo) {
          this.isFetchingGh = true;
          await this.render();
          await this.plugin.fetchGitHubVersion(activeId);
          this.isFetchingGh = false;
        }
        await this.render();
      });
    }

    if (this.pendingRename) {
      this.renderInlineRenameCard(contentEl);
    }

    // --- Section 3: Dropzone & Workflow Options ---
    const { body: dropBody } = this.createCollapsibleSection(
      contentEl,
      "dropzone",
      t("secHeaderDropzone"),
      "upload-cloud"
    );

    this.renderDropzone(dropBody, activeId);

    const checksRow = dropBody.createDiv({ cls: "pdh-checks-row" });
    const makeCheck = (label, key) => {
      const wrap = checksRow.createEl("label", { cls: "pdh-check-item" });
      const cb = wrap.createEl("input", { type: "checkbox" });
      cb.checked = !!this.plugin.settings[key];
      cb.addEventListener("change", async () => {
        this.plugin.settings[key] = cb.checked;
        await this.plugin.saveSettings();
      });
      wrap.createSpan({ text: label });
    };

    makeCheck(t("chkBackupOnDrop"), "autoBackupOnDrop");
    makeCheck(t("chkReloadOnDrop"), "autoReloadOnDrop");

    // --- Section 4: Responsive Flow Actions ---
    const { body: actionsBody } = this.createCollapsibleSection(
      contentEl,
      "actions",
      t("secHeaderActions"),
      "sliders"
    );

    const actionsGrid = actionsBody.createDiv({ cls: "pdh-actions-grid" });

    this.addActionBtn(actionsGrid, "refresh-cw", t("btnReload"), "is-primary", async () => {
      await this.plugin.reloadPlugin(activeId);
      if (!isSelf) await this.render();
    });

    const dlBtn = this.addActionBtn(
      actionsGrid,
      "download",
      this.isDownloadingGh ? t("checkingGh") : t("btnDownloadGh"),
      "is-accent-subtle",
      async () => {
        if (this.isDownloadingGh) return;
        if (!ghUrl) {
          this.showRepoEditor = true;
          if (this.plugin.isSectionCollapsed("github")) {
            await this.plugin.toggleSectionCollapsed("github");
          }
          new Notice(`⚠️ ${t("ghNoUrl")}`);
          await this.render();
          return;
        }
        this.isDownloadingGh = true;
        await this.render();
        await this.handleGitHubPullWithMismatchCheck(activeId, ghUrl);
        this.isDownloadingGh = false;
        this.draftPluginId = null;
        await this.render();
      }
    );
    if (this.isDownloadingGh) dlBtn.disabled = true;

    this.addActionBtn(
      actionsGrid,
      "file-code",
      t("btnEditManifest"),
      !manifestValidation.valid ? "is-warn-btn" : "",
      async () => {
        await this.openManifestEditor(activeId);
      }
    );

    this.addActionBtn(actionsGrid, "file-json", t("btnEditData"), "", async () => {
      this.subView = "data";
      await this.render();
    });

    this.addActionBtn(actionsGrid, "settings", t("btnSettings"), "", () => {
      this.plugin.openPluginSettings(activeId);
    });

    this.addActionBtn(actionsGrid, "globe", t("btnCommunity"), "", () => {
      this.plugin.openExternal(communityUrl);
    });

    this.addActionBtn(actionsGrid, "bar-chart-2", t("btnPluginInfo"), "", async () => {
      this.subView = "stats";
      await this.render();
    });

    this.addActionBtn(actionsGrid, "tag", t("btnNewRelease"), "", async () => {
      if (ghUrl) {
        this.plugin.openExternal(`${ghUrl}/releases/new?tag=${manifest.version}`);
      } else {
        this.showRepoEditor = true;
        if (this.plugin.isSectionCollapsed("github")) {
          await this.plugin.toggleSectionCollapsed("github");
        }
        await this.render();
      }
    });

    this.addActionBtn(actionsGrid, "package", t("btnExportRelease"), "", async () => {
      await this.plugin.exportReleaseBundle(activeId);
    });

    this.addActionBtn(actionsGrid, "archive", t("btnManualBackup"), "", async () => {
      const name = await this.plugin.createBackup(activeId, "manual");
      if (name) {
        new Notice(t("manualBackupSaved"));
        await this.render();
      }
    });

    this.addActionBtn(actionsGrid, "trash-2", t("btnResetData"), "is-danger-subtle", async () => {
      await this.plugin.resetPluginData(activeId);
      await this.render();
    });

    // --- Section 5: Version Backups & Rollback ---
    const backups = await this.plugin.listBackups(activeId);
    const { body: backupsBody } = this.createCollapsibleSection(
      contentEl,
      "backups",
      t("secHeaderBackups", backups.length),
      "history",
      {
        badgeText: backups.length > 0 ? String(backups.length) : ""
      }
    );

    await this.renderBackupsContent(backupsBody, activeId, backups);
  }

  // ======================================================
  // GitHub Pull with Mismatch Guard
  // ======================================================
  async handleGitHubPullWithMismatchCheck(activeId, repoUrl) {
    const t = (k, ...a) => this.plugin.t(k, ...a);
    new Notice(t("ghDownloadingNotice"));
    try {
      const bundle = await this.plugin.fetchGitHubPluginBundle(repoUrl);
      const filesToWrite = bundle.files.map(f => ({ targetName: f.name, data: f.data }));
      const mismatch = this.plugin.detectIncomingPluginMismatch(activeId, filesToWrite);

      if (mismatch) {
        this.pendingMismatch = {
          targetPluginId: activeId,
          filesToWrite,
          backupLabel: "pre-gh",
          info: mismatch
        };
        return;
      }

      const copied = await this.plugin.commitFilesToPlugin(activeId, filesToWrite, "pre-gh");
      if (copied.length > 0) {
        new Notice(t("ghDownloadedNotice", bundle.version, bundle.source, copied.join(", ")));
      }
    } catch (err) {
      console.error("[Nabz] GitHub download error:", err);
      new Notice(t("ghDownloadFailed", err.message));
    }
  }

  // ======================================================
  // Plugin Mismatch Warning Card
  // ======================================================
  renderMismatchWarningCard(container) {
    if (!this.pendingMismatch) return;
    const { targetPluginId, filesToWrite, backupLabel, info } = this.pendingMismatch;
    const t = (k, ...a) => this.plugin.t(k, ...a);

    const card = container.createDiv({ cls: "pdh-mismatch-card" });
    card.createDiv({ cls: "pdh-mismatch-title", text: t("mismatchTitle") });

    const descText = info.reason === "manifest-id"
      ? t("mismatchManifestId", targetPluginId, info.incomingId, info.incomingName)
      : t("mismatchCodeHint", targetPluginId, info.incomingId);
    card.createDiv({ cls: "pdh-mismatch-desc", text: descText });

    const btns = card.createDiv({ cls: "pdh-mismatch-btns" });

    if (info.isInstalled) {
      const switchBtn = btns.createEl("button", {
        cls: "mod-cta",
        text: t("mismatchSwitchBtn", info.incomingName || info.incomingId)
      });
      switchBtn.addEventListener("click", async () => {
        const correctId = info.incomingId;
        if (!this.plugin.settings.pinnedPlugins.includes(correctId)) {
          this.plugin.settings.pinnedPlugins.push(correctId);
        }
        this.plugin.settings.activePluginId = correctId;
        await this.plugin.saveSettings();
        this.pendingMismatch = null;
        this.draftPluginId = null;
        await this.plugin.commitFilesToPlugin(correctId, filesToWrite, backupLabel);
        await this.render();
      });
    } else if (info.hasFullBundle) {
      const installBtn = btns.createEl("button", {
        cls: "mod-cta",
        text: t("mismatchInstallNewBtn", info.incomingName || info.incomingId)
      });
      installBtn.addEventListener("click", async () => {
        const rawFiles = filesToWrite.map(f => ({ name: f.targetName, data: f.data }));
        this.pendingMismatch = null;
        this.draftPluginId = null;
        await this.plugin.installNewPluginFromFiles(rawFiles);
        await this.render();
      });
    }

    const forceBtn = btns.createEl("button", {
      cls: "is-danger-subtle",
      text: t("mismatchForceBtn")
    });
    forceBtn.addEventListener("click", async () => {
      this.pendingMismatch = null;
      this.draftPluginId = null;
      await this.plugin.commitFilesToPlugin(targetPluginId, filesToWrite, backupLabel);
      await this.render();
    });

    const cancelBtn = btns.createEl("button", {
      text: t("mismatchCancelBtn")
    });
    cancelBtn.addEventListener("click", async () => {
      this.pendingMismatch = null;
      await this.render();
    });
  }

  async openManifestEditor(pluginId) {
    let manifest = (await this.plugin.readPluginManifest(pluginId)) || {
      id: pluginId,
      name: pluginId,
      version: "1.0.0",
      minAppVersion: this.plugin.settings.defaultMinAppVersion || "1.5.0",
      description: "",
      author: "",
      isDesktopOnly: !!this.plugin.settings.defaultIsDesktopOnly
    };
    if (this.plugin.settings.autoFillManifestDefaults) {
      manifest = this.plugin.applyDeveloperDefaultsToManifest(manifest, false);
    }
    this.manifestDraft = JSON.parse(JSON.stringify(manifest));
    this.manifestRawText = JSON.stringify(this.manifestDraft, null, 2);
    this.manifestRawMode = false;
    this.subView = "manifest";
    await this.render();
  }

  // ======================================================
  // Subview: Manifest Editor & Strict Community Validator
  // ======================================================
  async renderManifestSubView(container, pluginId) {
    const t = (k, ...a) => this.plugin.t(k, ...a);

    const head = container.createDiv({ cls: "pdh-header" });
    const backBtn = head.createEl("button", { cls: "pdh-btn-ghost", text: `← ${t("btnBack")}` });
    backBtn.addEventListener("click", async () => {
      this.subView = null;
      this.manifestDraft = null;
      await this.render();
    });
    head.createEl("h3", { text: t("manifestEditorTitle", pluginId) });

    const modeBar = container.createDiv({ cls: "pdh-subview-toolbar" });
    const formModeBtn = modeBar.createEl("button", {
      cls: `pdh-btn-sm ${!this.manifestRawMode ? "mod-cta" : ""}`,
      text: t("manifestModeForm")
    });
    formModeBtn.addEventListener("click", async () => {
      if (this.manifestRawMode) {
        try {
          this.manifestDraft = JSON.parse(this.manifestRawText);
          this.manifestRawMode = false;
          await this.render();
        } catch (e) {
          new Notice(t("invalidJson"));
        }
      }
    });

    const rawModeBtn = modeBar.createEl("button", {
      cls: `pdh-btn-sm ${this.manifestRawMode ? "mod-cta" : ""}`,
      text: t("manifestModeRaw")
    });
    rawModeBtn.addEventListener("click", async () => {
      if (!this.manifestRawMode) {
        this.manifestRawText = JSON.stringify(this.manifestDraft, null, 2);
        this.manifestRawMode = true;
        await this.render();
      }
    });

    // Apply Developer Profile Presets button
    const applyProfileBtn = modeBar.createEl("button", {
      cls: "pdh-btn-sm is-accent-ghost",
      text: `✨ ${t("manifestApplyProfileBtn")}`
    });
    applyProfileBtn.addEventListener("click", async () => {
      if (!this.plugin.hasDeveloperProfileDefaults()) {
        new Notice(t("manifestNoProfileConfiguredNotice"));
        return;
      }
      let current = this.manifestDraft;
      if (this.manifestRawMode) {
        try {
          current = JSON.parse(this.manifestRawText);
        } catch (e) {
          new Notice(t("invalidJson"));
          return;
        }
      }
      this.manifestDraft = this.plugin.applyDeveloperDefaultsToManifest(current, true);
      this.manifestRawText = JSON.stringify(this.manifestDraft, null, 2);
      new Notice(t("manifestProfileAppliedNotice"));
      await this.render();
    });

    const validationBox = container.createDiv({ cls: "pdh-manifest-validation-box" });
    let saveBtnRef = null;
    let saveReloadBtnRef = null;

    const updateSaveButtonsState = (isValid) => {
      if (saveBtnRef) {
        saveBtnRef.disabled = !isValid;
        saveBtnRef.toggleClass("mod-cta", isValid);
      }
      if (saveReloadBtnRef) {
        saveReloadBtnRef.disabled = !isValid;
      }
    };

    const renderValidationBox = () => {
      validationBox.empty();
      let objToCheck = this.manifestDraft;
      if (this.manifestRawMode) {
        try {
          objToCheck = JSON.parse(this.manifestRawText);
        } catch (e) {
          validationBox.removeClass("is-ok");
          validationBox.addClass("is-bad");
          validationBox.createDiv({ text: t("invalidJson") });
          updateSaveButtonsState(false);
          return false;
        }
      }

      const res = this.plugin.validateManifest(objToCheck);
      validationBox.removeClass("is-ok", "is-bad");
      updateSaveButtonsState(res.valid);

      if (res.valid && res.warnings.length === 0) {
        validationBox.addClass("is-ok");
        validationBox.createDiv({ cls: "pdh-manifest-ok-text", text: t("manifestCheckOk") });
        for (const tip of res.tips) {
          validationBox.createDiv({ cls: "pdh-manifest-tip", text: tip });
        }
      } else {
        validationBox.addClass("is-bad");
        const topRow = validationBox.createDiv({ cls: "pdh-manifest-val-head" });
        topRow.createSpan({ cls: "pdh-manifest-val-title", text: t("manifestCheckIssuesTitle") });

        const cleanBtn = topRow.createEl("button", {
          cls: "pdh-btn-sm mod-cta",
          text: t("manifestAutoCleanBtn")
        });
        cleanBtn.addEventListener("click", async () => {
          let current = objToCheck;
          if (this.manifestRawMode) {
            try { current = JSON.parse(this.manifestRawText); } catch (e) { return; }
          }
          this.manifestDraft = this.plugin.autoCleanManifest(current);
          this.manifestRawText = JSON.stringify(this.manifestDraft, null, 2);
          new Notice(t("manifestAutoCleanedNotice"));
          await this.render();
        });

        const ul = validationBox.createEl("ul", { cls: "pdh-manifest-err-list" });
        for (const err of res.errors) {
          ul.createEl("li", { cls: "is-error", text: `✗ ${err.message}` });
        }
        for (const warn of res.warnings) {
          ul.createEl("li", { cls: "is-warn", text: `⚠ ${warn.message}` });
        }
        for (const tip of res.tips) {
          ul.createEl("li", { cls: "is-tip", text: `• ${tip}` });
        }
      }

      return res.valid;
    };

    if (this.manifestRawMode) {
      const textarea = container.createEl("textarea", {
        cls: "pdh-json-editor",
        text: this.manifestRawText
      });
      textarea.value = this.manifestRawText;
      textarea.addEventListener("input", () => {
        this.manifestRawText = textarea.value;
        renderValidationBox();
      });

      const footer = container.createDiv({ cls: "pdh-json-footer" });
      const formatBtn = footer.createEl("button", { text: t("formatJson") });
      formatBtn.addEventListener("click", () => {
        try {
          this.manifestRawText = JSON.stringify(JSON.parse(textarea.value), null, 2);
          textarea.value = this.manifestRawText;
          renderValidationBox();
        } catch (e) {
          new Notice(t("invalidJson"));
        }
      });

      saveBtnRef = footer.createEl("button", { cls: "mod-cta", text: t("save") });
      saveBtnRef.addEventListener("click", async () => {
        try {
          const parsed = JSON.parse(textarea.value);
          if (await this.plugin.saveManifestObject(pluginId, parsed)) {
            this.draftPluginId = null;
            this.subView = null;
            await this.render();
          }
        } catch (e) {
          new Notice(t("jsonError", e.message));
        }
      });

      renderValidationBox();
      return;
    }

    // Structured Form Mode
    const form = container.createDiv({ cls: "pdh-card pdh-manifest-form" });
    const maxDescLen = Math.max(50, Number(this.plugin.settings.manifestMaxDescLength) || 250);
    const enforceMaxDesc = !!this.plugin.settings.enforceManifestMaxDesc;

    const getFieldError = (key, rawVal) => {
      const val = String(rawVal ?? "").trim();
      const requiredSet = new Set(["id", "name", "version", "minAppVersion", "author", "description"]);
      if (requiredSet.has(key) && !val) return true;
      if (key === "id" && val && !PLUGIN_ID_REGEX.test(val)) return true;
      if ((key === "version" || key === "minAppVersion") && val && !SEMVER_REGEX.test(val)) return true;
      if (key === "description" && enforceMaxDesc && val.length > maxDescLen) return true;
      if (key !== "authorUrl" && key !== "fundingUrl" && OBSIDIAN_WORD_REGEX.test(val)) return true;
      if (PERSIAN_CHAR_REGEX.test(val)) return true;
      return false;
    };

    const addField = (label, key, options = {}) => {
      const { placeholder = "", isTextarea = false, required = false } = options;
      const group = form.createDiv({ cls: "pdh-form-group" });
      const labelRow = group.createDiv({ cls: "pdh-form-label-row" });

      const labelLeft = labelRow.createSpan({ cls: "pdh-form-label-wrap" });
      labelLeft.createSpan({ cls: "pdh-form-label", text: label });
      if (required) {
        labelLeft.createSpan({ cls: "pdh-req-badge", text: `* ${t("manifestRequiredBadge")}` });
      }

      let counterEl = null;
      if (key === "description") {
        counterEl = labelRow.createSpan({ cls: "pdh-char-counter" });
      }

      const val = this.manifestDraft[key] !== undefined && this.manifestDraft[key] !== null
        ? (typeof this.manifestDraft[key] === "object" ? JSON.stringify(this.manifestDraft[key]) : String(this.manifestDraft[key]))
        : "";

      const input = isTextarea
        ? group.createEl("textarea", { cls: "pdh-manifest-input pdh-manifest-textarea", placeholder })
        : group.createEl("input", { type: "text", cls: "pdh-manifest-input", placeholder, value: val });

      if (isTextarea) input.value = val;

      const syncFieldUI = (currStr) => {
        const hasErr = getFieldError(key, currStr);
        input.toggleClass("is-field-error", hasErr);
        if (counterEl) {
          const len = currStr.trim().length;
          counterEl.setText(t("manifestDescCounter", len, maxDescLen));
          counterEl.toggleClass("is-over-limit", enforceMaxDesc && len > maxDescLen);
        }
      };

      syncFieldUI(val);

      input.addEventListener("input", () => {
        const v = input.value;
        if (!v && (key === "authorUrl" || key === "fundingUrl")) {
          delete this.manifestDraft[key];
        } else {
          this.manifestDraft[key] = v;
        }
        syncFieldUI(v);
        renderValidationBox();
      });
    };

    const defAuthorPlaceholder = (this.plugin.settings.defaultAuthor || "").trim() || "username";
    const defAuthorUrlPlaceholder = (this.plugin.settings.defaultAuthorUrl || "").trim() || "https://github.com/username";
    const defFundingPlaceholder = (this.plugin.settings.defaultFundingUrl || "").trim() || "https://...";
    const defMinAppPlaceholder = (this.plugin.settings.defaultMinAppVersion || "").trim() || "1.5.0";

    addField(t("manifestFieldId"), "id", { placeholder: "my-plugin-id", required: true });
    addField(t("manifestFieldName"), "name", { placeholder: "My Plugin Name", required: true });
    addField(t("manifestFieldVersion"), "version", { placeholder: "1.0.0", required: true });
    addField(t("manifestFieldMinApp"), "minAppVersion", { placeholder: defMinAppPlaceholder, required: true });
    addField(t("manifestFieldAuthor"), "author", { placeholder: defAuthorPlaceholder, required: true });
    addField(t("manifestFieldDesc"), "description", {
      placeholder: "Short English description ending with a period.",
      isTextarea: true,
      required: true
    });
    addField(t("manifestFieldAuthorUrl"), "authorUrl", { placeholder: defAuthorUrlPlaceholder });
    addField(t("manifestFieldFundingUrl"), "fundingUrl", { placeholder: defFundingPlaceholder });

    const desktopWrap = form.createEl("label", { cls: "pdh-check-item" });
    const desktopCb = desktopWrap.createEl("input", { type: "checkbox" });
    desktopCb.checked = !!this.manifestDraft.isDesktopOnly;
    desktopCb.addEventListener("change", () => {
      this.manifestDraft.isDesktopOnly = desktopCb.checked;
    });
    desktopWrap.createSpan({ text: t("manifestFieldDesktopOnly") });

    const footer = container.createDiv({ cls: "pdh-json-footer" });
    saveBtnRef = footer.createEl("button", { cls: "mod-cta", text: t("save") });
    saveBtnRef.addEventListener("click", async () => {
      if (await this.plugin.saveManifestObject(pluginId, this.manifestDraft)) {
        this.draftPluginId = null;
        this.subView = null;
        await this.render();
      }
    });

    saveReloadBtnRef = footer.createEl("button", { text: t("saveAndReload") });
    saveReloadBtnRef.addEventListener("click", async () => {
      if (await this.plugin.saveManifestObject(pluginId, this.manifestDraft)) {
        this.draftPluginId = null;
        this.subView = null;
        await this.plugin.reloadPlugin(pluginId);
        await this.render();
      }
    });

    renderValidationBox();
  }

  // ======================================================
  // Subview: Install New Plugin
  // ======================================================
  async renderInstallSubView(container) {
    const t = (k, ...a) => this.plugin.t(k, ...a);

    const head = container.createDiv({ cls: "pdh-header" });
    const backBtn = head.createEl("button", { cls: "pdh-btn-ghost", text: `← ${t("btnBack")}` });
    backBtn.addEventListener("click", async () => {
      this.subView = null;
      this.installStagedFiles.clear();
      await this.render();
    });
    head.createEl("h3", { text: t("installModalTitle") });

    const defaultGhUser = this.plugin.getEffectiveGitHubUsername();
    const ghPlaceholder = defaultGhUser
      ? `github.com/${defaultGhUser}/repo-name`
      : t("installGhPlaceholder");

    const ghBox = container.createDiv({ cls: "pdh-card pdh-install-gh-box" });
    ghBox.createDiv({ cls: "pdh-section-title", text: t("installGhTitle") });
    const ghRow = ghBox.createDiv({ cls: "pdh-repo-row" });
    const ghInput = ghRow.createEl("input", {
      type: "text",
      cls: "pdh-input-ltr",
      placeholder: ghPlaceholder,
      value: this.installGhUrl
    });
    ghInput.addEventListener("input", () => {
      this.installGhUrl = ghInput.value;
    });

    const ghInstallBtn = ghRow.createEl("button", {
      cls: "mod-cta",
      text: this.isInstallingFromGh ? t("checkingGh") : t("installGhBtn")
    });
    ghInstallBtn.disabled = this.isInstallingFromGh;
    ghInstallBtn.addEventListener("click", async () => {
      let rawVal = this.installGhUrl.trim();
      if (!rawVal || this.isInstallingFromGh) return;
      // If user typed just a repo slug like "my-plugin" and has a default GitHub user, expand it!
      if (!rawVal.includes("/") && !rawVal.includes(".") && defaultGhUser) {
        rawVal = `https://github.com/${defaultGhUser}/${rawVal}`;
        this.installGhUrl = rawVal;
      }
      this.isInstallingFromGh = true;
      await this.render();
      const installedId = await this.plugin.installPluginFromGitHubUrl(rawVal);
      this.isInstallingFromGh = false;
      if (installedId) {
        this.subView = null;
        this.draftPluginId = null;
        await this.render();
        this.autoCheckGitHubIfNeeded();
      } else {
        await this.render();
      }
    });

    this.buildPanelContainer = container.createDiv({ cls: "pdh-build-slot" });
    this.renderBuildStatusCard(this.buildPanelContainer);

    if (!Platform.isMobile) {
      const localSrcBox = container.createDiv({ cls: "pdh-card pdh-install-gh-box" });
      localSrcBox.createDiv({ cls: "pdh-section-title", text: t("installLocalSrcTitle") });
      const localRow = localSrcBox.createDiv({ cls: "pdh-repo-row" });
      const localInput = localRow.createEl("input", {
        type: "text",
        cls: "pdh-input-ltr",
        placeholder: t("installLocalSrcPlaceholder"),
        value: this.installLocalDir
      });
      localInput.addEventListener("input", () => {
        this.installLocalDir = localInput.value;
      });

      const browseBtn = localRow.createEl("button", {
        cls: "pdh-btn-sm",
        text: t("installLocalSrcBrowse")
      });
      browseBtn.addEventListener("click", async () => {
        const picked = await this.plugin.pickLocalFolderDialog();
        if (picked) {
          this.installLocalDir = picked;
          localInput.value = picked;
        }
      });

      const localBuildBtn = localRow.createEl("button", {
        cls: "mod-cta",
        text: t("installLocalSrcBtn")
      });
      localBuildBtn.addEventListener("click", async () => {
        const dirPath = this.installLocalDir.trim();
        if (!dirPath) return;
        const built = await this.plugin.buildSourceDirectory(dirPath, { forceInstall: false });
        if (built && built.files.length > 0) {
          const installedId = await this.plugin.installNewPluginFromFiles(built.files);
          if (installedId) {
            this.plugin.settings.customSourceDirs[installedId] = built.sourceDir;
            await this.plugin.saveSettings();
            this.installStagedFiles.clear();
            this.subView = null;
            this.draftPluginId = null;
            await this.render();
            this.autoCheckGitHubIfNeeded();
          }
        }
      });
    }

    container.createDiv({ cls: "pdh-install-divider", text: t("installOrDivider") });

    if (this.pendingRename) {
      this.renderInlineRenameCard(container);
    }

    const zone = container.createDiv({ cls: "pdh-dropzone" });
    const iconEl = zone.createDiv({ cls: "pdh-drop-icon" });
    setIcon(iconEl, "package-plus");
    zone.createDiv({ cls: "pdh-drop-title", text: t("installDropTitle") });
    zone.createDiv({ cls: "pdh-drop-sub", text: Platform.isMobile ? t("installDropSub") : t("installDropSubBuilder") });

    const fileInput = zone.createEl("input", {
      type: "file",
      cls: "pdh-hidden-input"
    });
    fileInput.multiple = true;
    fileInput.accept = ".zip,.js,.css,.json,application/zip,application/json,text/javascript,text/css";

    const getParsedManifest = () => {
      const data = this.installStagedFiles.get("manifest.json");
      if (!data) return { exists: false, valid: false, data: null };
      try {
        const obj = JSON.parse(new TextDecoder("utf-8").decode(data));
        if (obj && obj.id) {
          return { exists: true, valid: true, data: obj };
        }
        return { exists: true, valid: false, data: null };
      } catch (e) {
        return { exists: true, valid: false, data: null };
      }
    };

    const performInstall = async () => {
      const files = Array.from(this.installStagedFiles.entries()).map(([name, data]) => ({ name, data }));
      const installedId = await this.plugin.installNewPluginFromFiles(files);
      if (installedId) {
        this.installStagedFiles.clear();
        this.subView = null;
        this.draftPluginId = null;
        await this.render();
        this.autoCheckGitHubIfNeeded();
      }
    };

    const handleIncomingFiles = async (fileList) => {
      if (!fileList || fileList.length === 0) return;
      const wasEmpty = this.installStagedFiles.size === 0;
      const arr = Array.from(fileList);
      const isSingleZip = wasEmpty && arr.length === 1 && arr[0].name.toLowerCase().endsWith(".zip");

      for (const file of arr) {
        try {
          const ab = await file.arrayBuffer();
          if (file.name.toLowerCase().endsWith(".zip")) {
            const treeEntries = await extractZipTreeBuffer(ab);
            const analysis = analyzeZipTreeEntries(treeEntries);
            if (analysis.isSourceProject && this.plugin.settings.autoBuildSourceZip) {
              if (Platform.isMobile) {
                new Notice(t("buildDesktopOnlyNotice"));
                continue;
              }
              const projName = (analysis.manifestObj && analysis.manifestObj.name) || file.name;
              new Notice(t("buildDetectedNotice", projName));
              const built = await this.plugin.buildSourceZipEntries(analysis, file.name);
              if (built && built.files.length > 0) {
                for (const bf of built.files) {
                  this.installStagedFiles.set(bf.name, bf.data);
                }
              }
            } else {
              for (const ef of analysis.rootFiles) {
                this.installStagedFiles.set(ef.name, ef.data);
              }
            }
          } else {
            let targetName = file.name;
            if (!STANDARD_PLUGIN_FILES.has(targetName) && this.plugin.settings.promptRenameNonStandard) {
              const chosen = await this.askFileRenameInline(targetName);
              if (!chosen) continue;
              targetName = chosen;
            }
            this.installStagedFiles.set(targetName, new Uint8Array(ab));
          }
        } catch (e) {
          console.error("[Nabz] Install read/extract error:", e);
          new Notice(t("readExtractError", file.name, e.message));
        }
      }

      const manifestState = getParsedManifest();
      const hasMain = this.installStagedFiles.has("main.js");

      if (isSingleZip && manifestState.valid && hasMain) {
        await performInstall();
        return;
      }

      await this.render();
    };

    zone.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", () => handleIncomingFiles(fileInput.files));
    zone.addEventListener("dragover", (e) => { e.preventDefault(); zone.addClass("is-dragover"); });
    zone.addEventListener("dragleave", (e) => { e.preventDefault(); zone.removeClass("is-dragover"); });
    zone.addEventListener("drop", async (e) => {
      e.preventDefault();
      zone.removeClass("is-dragover");
      await handleIncomingFiles(e.dataTransfer.files);
    });

    if (this.installStagedFiles.size === 0) return;

    const manifestState = getParsedManifest();
    const hasMain = this.installStagedFiles.has("main.js");
    const hasCss = this.installStagedFiles.has("styles.css");
    const isReady = manifestState.valid && hasMain;

    const checklist = container.createDiv({ cls: "pdh-install-checklist" });

    if (manifestState.valid && manifestState.data) {
      const m = manifestState.data;
      const preview = checklist.createDiv({ cls: "pdh-install-preview" });
      preview.createSpan({ cls: "pdh-install-preview-name", text: m.name || m.id });
      preview.createSpan({ cls: "pdh-plugin-id", text: `${m.id} • v${m.version || "?"}` });
    }

    const addCheckRow = (fileName, present, required, invalid = false) => {
      const row = checklist.createDiv({ cls: "pdh-install-row" });
      const left = row.createSpan({ cls: "pdh-install-file-left" });
      left.createSpan({ text: present ? (invalid ? "✗" : "✓") : (required ? "○" : "·") });
      left.createSpan({ cls: "pdh-install-file-name", text: fileName });
      if (present) {
        const kb = (this.installStagedFiles.get(fileName).byteLength / 1024).toFixed(1);
        left.createSpan({ cls: "pdh-backup-files", text: `(${kb} KB)` });
      }

      row.createSpan({
        cls: `pdh-install-status ${present ? (invalid ? "is-missing" : "is-ok") : (required ? "is-missing" : "is-optional")}`,
        text: present
          ? (invalid ? "Invalid JSON" : t("installStatusAdded"))
          : (required ? t("installStatusMissing") : t("installStatusOptional"))
      });
    };

    addCheckRow("manifest.json", manifestState.exists, true, manifestState.exists && !manifestState.valid);
    addCheckRow("main.js", hasMain, true);
    addCheckRow("styles.css", hasCss, false);

    const extraNames = Array.from(this.installStagedFiles.keys()).filter(
      n => n !== "manifest.json" && n !== "main.js" && n !== "styles.css"
    );
    if (extraNames.length > 0) {
      const extraWrap = checklist.createDiv({ cls: "pdh-install-extra-chips" });
      for (const name of extraNames) {
        const chip = extraWrap.createSpan({ cls: "pdh-file-chip", text: name });
        const del = chip.createSpan({ cls: "pdh-install-chip-del", text: "✕" });
        del.addEventListener("click", async () => {
          this.installStagedFiles.delete(name);
          await this.render();
        });
      }
    }

    const hintEl = container.createDiv({ cls: `pdh-install-hint ${isReady ? "is-ready" : ""}` });
    if (manifestState.exists && !manifestState.valid) {
      hintEl.setText(t("installInvalidManifest"));
    } else if (hasMain && !manifestState.exists) {
      hintEl.setText(t("installNeedManifest"));
    } else if (manifestState.valid && !hasMain) {
      hintEl.setText(t("installNeedMain"));
    } else if (isReady) {
      hintEl.setText(t("installReadyHint"));
    } else {
      hintEl.setText(t("installMissingFiles"));
    }

    const btns = container.createDiv({ cls: "pdh-confirm-btns" });

    const clearBtn = btns.createEl("button", {
      cls: "is-danger-subtle",
      text: t("installClearBtn")
    });
    clearBtn.addEventListener("click", async () => {
      this.installStagedFiles.clear();
      await this.render();
    });

    const installBtn = btns.createEl("button", {
      cls: isReady ? "mod-cta" : "",
      text: t("installActionBtn")
    });
    installBtn.disabled = !isReady;
    installBtn.addEventListener("click", () => performInstall());
  }

  // ======================================================
  // Subview: Plugin Stats & Details
  // ======================================================
  async renderStatsSubView(container, pluginId) {
    const t = (k, ...a) => this.plugin.t(k, ...a);
    const manifest = (await this.plugin.readPluginManifest(pluginId)) || { id: pluginId, name: pluginId };
    const ghInfo = this.plugin.ghVersionCache[pluginId];
    const pluginDir = await this.plugin.getPluginRelDir(pluginId);
    const lastUpd = await this.plugin.getPluginLastUpdated(pluginId);
    const adapter = this.app.vault.adapter;

    const head = container.createDiv({ cls: "pdh-header" });
    const backBtn = head.createEl("button", { cls: "pdh-btn-ghost", text: `← ${t("btnBack")}` });
    backBtn.addEventListener("click", async () => {
      this.subView = null;
      await this.render();
    });
    head.createEl("h3", { text: t("infoModalTitle", manifest.name || pluginId) });
    const copyBtn = head.createEl("button", { cls: "pdh-btn-sm", text: t("btnCopyInfo") });
    copyBtn.addEventListener("click", () => this.plugin.copyPluginDebugInfo(pluginId));

    const statsCard = container.createDiv({ cls: "pdh-stats-card" });
    statsCard.setText(t("infoLoadingStats"));

    const grid = container.createDiv({ cls: "pdh-specs-grid" });
    const addSpec = (label, val, isLtr = false) => {
      const row = grid.createDiv({ cls: "pdh-spec-row" });
      row.createSpan({ cls: "pdh-spec-label", text: label });
      row.createSpan({ cls: `pdh-spec-val ${isLtr ? "pdh-ltr-inline" : ""}`, text: val || "—" });
    };

    addSpec(t("infoAuthor"), manifest.author);
    addSpec(t("infoLocalVer"), `v${manifest.version || "?"}`, true);
    addSpec(t("infoMinApp"), manifest.minAppVersion || "—", true);
    addSpec(t("infoGhVer"), ghInfo && ghInfo.status === "ok" ? `v${ghInfo.version}` : "—", true);
    addSpec(
      t("lastUpdatedLocal"),
      lastUpd ? `${this.plugin.formatExactTime(lastUpd.timestamp)} (${lastUpd.file})` : t("neverUpdated"),
      true
    );
    addSpec(
      t("lastUpdatedGh"),
      ghInfo && ghInfo.publishedAt ? this.plugin.formatExactTime(ghInfo.publishedAt) : "—",
      true
    );

    if (manifest.description) {
      const descBox = container.createDiv({ cls: "pdh-spec-desc-box" });
      descBox.createDiv({ cls: "pdh-spec-label", text: t("infoDescription") });
      descBox.createDiv({ cls: "pdh-spec-desc-text", text: manifest.description });
    }

    if (await adapter.exists(pluginDir)) {
      const filesBox = container.createDiv({ cls: "pdh-spec-files-box" });
      filesBox.createDiv({ cls: "pdh-spec-label", text: t("infoLocalFiles") });
      const chips = filesBox.createDiv({ cls: "pdh-file-chips" });
      const listed = await adapter.list(pluginDir);
      for (const filePath of listed.files) {
        const fname = filePath.split("/").pop();
        const stat = await adapter.stat(filePath);
        const kb = stat && stat.size ? (stat.size / 1024).toFixed(1) : "?";
        chips.createSpan({ cls: "pdh-file-chip", text: `${fname} (${kb} KB)` });
      }
    }

    const reg = await this.plugin.fetchCommunityRegistryData(pluginId);
    if (!container.isConnected || this.subView !== "stats") return;
    statsCard.empty();

    if (reg && reg.found && reg.downloads !== null) {
      statsCard.addClass("is-found");
      statsCard.createSpan({ cls: "pdh-dl-label", text: t("infoDownloadsTotal") });
      statsCard.createSpan({ cls: "pdh-dl-count", text: reg.downloads.toLocaleString() });
      if (reg.latestStoreVersion) {
        statsCard.createSpan({ cls: "pdh-dl-ver", text: `${t("infoStoreVer")} v${reg.latestStoreVersion}` });
      }
    } else {
      statsCard.addClass("is-not-found");
      statsCard.setText(t("infoNotInStore"));
    }
  }

  // ======================================================
  // Subview: data.json Editor
  // ======================================================
  async renderDataJsonSubView(container, pluginId) {
    const t = (k, ...a) => this.plugin.t(k, ...a);
    const adapter = this.app.vault.adapter;

    const head = container.createDiv({ cls: "pdh-header" });
    const backBtn = head.createEl("button", { cls: "pdh-btn-ghost", text: `← ${t("btnBack")}` });
    backBtn.addEventListener("click", async () => {
      this.subView = null;
      await this.render();
    });
    head.createEl("h3", { text: t("dataModalTitle", pluginId) });

    const pluginDir = await this.plugin.getPluginRelDir(pluginId);
    const dataPath = normalizePath(`${pluginDir}/data.json`);
    let rawContent = "{}";

    if (await adapter.exists(dataPath)) {
      const fileText = await adapter.read(dataPath);
      try {
        const parsed = JSON.parse(fileText);
        rawContent = JSON.stringify(parsed, null, 2);
      } catch (e) {
        rawContent = fileText;
      }
    }

    const textarea = container.createEl("textarea", {
      cls: "pdh-json-editor",
      text: rawContent
    });
    textarea.value = rawContent;

    const footer = container.createDiv({ cls: "pdh-json-footer" });

    const formatBtn = footer.createEl("button", { text: t("formatJson") });
    formatBtn.addEventListener("click", () => {
      try {
        textarea.value = JSON.stringify(JSON.parse(textarea.value), null, 2);
      } catch (e) {
        new Notice(t("invalidJson"));
      }
    });

    const saveBtn = footer.createEl("button", { cls: "mod-cta", text: t("saveAndReload") });
    saveBtn.addEventListener("click", async () => {
      try {
        const parsed = JSON.parse(textarea.value);
        await adapter.write(dataPath, JSON.stringify(parsed, null, 2) + "\n");
        new Notice(t("dataSaved"));
        this.subView = null;
        await this.plugin.reloadPlugin(pluginId);
        await this.render();
      } catch (e) {
        new Notice(t("jsonError", e.message));
      }
    });
  }

  // ======================================================
  // Inline Rename Card
  // ======================================================
  renderInlineRenameCard(container) {
    if (!this.pendingRename) return;
    const { originalName, suggestedName, resolve } = this.pendingRename;
    const t = (k, ...a) => this.plugin.t(k, ...a);

    const card = container.createDiv({ cls: "pdh-rename-inline-card" });
    card.createEl("div", { cls: "pdh-rename-title", text: t("renameTitle") });

    const desc = card.createDiv({ cls: "pdh-confirm-desc" });
    desc.createSpan({ text: t("renameDescBefore") });
    desc.createEl("code", { cls: "pdh-code-ltr", text: originalName });
    desc.createSpan({ text: t("renameDescAfter") });

    const inputRow = card.createDiv({ cls: "pdh-rename-input-row" });
    inputRow.createSpan({ text: t("newNameLabel") });
    const nameInput = inputRow.createEl("input", {
      type: "text",
      cls: "pdh-input-ltr",
      value: suggestedName
    });

    const btns = card.createDiv({ cls: "pdh-confirm-btns" });

    const renameBtn = btns.createEl("button", {
      cls: "mod-cta",
      text: t("saveAsNew", suggestedName)
    });
    nameInput.addEventListener("input", () => {
      const val = nameInput.value.trim() || originalName;
      renameBtn.setText(t("saveAsNew", val));
    });
    renameBtn.addEventListener("click", () => {
      const val = nameInput.value.trim();
      resolve(val || originalName);
    });

    const keepBtn = btns.createEl("button", {
      text: t("keepOriginal", originalName)
    });
    keepBtn.addEventListener("click", () => {
      resolve(originalName);
    });

    const skipBtn = btns.createEl("button", {
      cls: "is-danger-subtle",
      text: t("skipFile")
    });
    skipBtn.addEventListener("click", () => {
      resolve(null);
    });
  }

  renderParityBox(container, parity) {
    const t = (k, ...a) => this.plugin.t(k, ...a);
    const box = container.createDiv({ cls: `pdh-parity-box ${parity.hasRelease && parity.allOk ? "is-ok" : "is-warn"}` });

    if (!parity.hasRelease) {
      box.createSpan({ text: t("syncNoRelease") });
      return;
    }

    const head = box.createDiv({ cls: "pdh-parity-head" });
    head.createSpan({ cls: "pdh-parity-title", text: t("syncCheckTitle") });
    head.createSpan({
      cls: `pdh-gh-badge ${parity.allOk ? "is-synced" : "is-diff"}`,
      text: parity.allOk ? t("syncAllOk") : t("syncMismatch")
    });

    const mapStatus = (st, extra = "") => {
      if (st === "same") return { cls: "is-ok", text: `✓ ${t("syncMatched")} ${extra}` };
      if (st === "diff") return { cls: "is-bad", text: `✗ ${t("syncDiff")} ${extra}` };
      if (st === "missing_rel") return { cls: "is-bad", text: `⚠ ${t("syncMissingInRel")}` };
      if (st === "missing_repo") return { cls: "is-bad", text: `⚠ ${t("syncMissingInRepo")}` };
      return { cls: "is-muted", text: t("syncNone") };
    };

    const items = box.createDiv({ cls: "pdh-parity-items" });

    const verExtra = (parity.repoVer || parity.relVer)
      ? `(Repo: ${parity.repoVer || "?"} | Rel: ${parity.relVer || "?"})`
      : "";

    const rows = [
      { label: t("syncManifestVer"), info: mapStatus(parity.manifestStatus, verExtra) },
      { label: t("syncMainJs"), info: mapStatus(parity.mainStatus) },
      { label: t("syncStylesCss"), info: mapStatus(parity.cssStatus) }
    ];

    for (const r of rows) {
      const item = items.createDiv({ cls: "pdh-parity-item" });
      item.createSpan({ cls: "pdh-parity-file", text: r.label });
      item.createSpan({ cls: `pdh-parity-stat ${r.info.cls}`, text: r.info.text });
    }
  }

  addActionBtn(container, icon, text, extraCls, onClick) {
    const btn = container.createEl("button", { cls: `pdh-action-btn ${extraCls}` });
    const iconEl = btn.createSpan({ cls: "pdh-btn-icon" });
    setIcon(iconEl, icon);
    btn.createSpan({ text });
    btn.addEventListener("click", onClick);
    return btn;
  }

  renderPinManager(container) {
    const t = (k, ...a) => this.plugin.t(k, ...a);
    const box = container.createDiv({ cls: "pdh-card pdh-pin-box" });
    box.createEl("div", { cls: "pdh-section-title", text: t("selectPluginsTitle") });

    const controls = box.createDiv({ cls: "pdh-pin-controls" });
    const searchInput = controls.createEl("input", {
      type: "text",
      cls: "pdh-search-input",
      placeholder: t("searchPlaceholder")
    });

    const filterGroup = controls.createDiv({ cls: "pdh-filter-group" });
    const filters = [
      { key: "all", label: t("filterAll") },
      { key: "enabled", label: t("filterEnabled") },
      { key: "disabled", label: t("filterDisabled") }
    ];

    const listEl = box.createDiv({ cls: "pdh-pin-list" });
    const allPlugins = this.plugin.getAllInstalledPlugins();

    const drawList = (filterText = "") => {
      listEl.empty();
      const q = filterText.toLowerCase().trim();
      const filtered = allPlugins.filter(p => {
        const matchesText = !q || (p.name || "").toLowerCase().includes(q) || (p.id || "").toLowerCase().includes(q);
        if (!matchesText) return false;
        const enabled = this.plugin.isPluginEnabled(p.id);
        if (this.pinFilter === "enabled") return enabled;
        if (this.pinFilter === "disabled") return !enabled;
        return true;
      });

      for (const p of filtered) {
        const isPinned = this.plugin.settings.pinnedPlugins.includes(p.id);
        const isEnabled = this.plugin.isPluginEnabled(p.id);
        const item = listEl.createDiv({ cls: `pdh-pin-item ${isPinned ? "is-pinned" : ""}` });

        const info = item.createDiv({ cls: "pdh-pin-info" });
        const nameRow = info.createDiv({ cls: "pdh-pin-name-row" });
        nameRow.createSpan({ cls: `pdh-tab-dot ${isEnabled ? "is-on" : "is-off"}` });
        nameRow.createSpan({ cls: "pdh-pin-name", text: p.name || p.id });
        if (p.id === this.plugin.manifest.id) {
          nameRow.createSpan({ cls: "pdh-self-tag", text: t("selfTag") });
        }
        info.createSpan({ cls: "pdh-pin-id", text: `${p.id} • v${p.version}` });

        const actions = item.createDiv({ cls: "pdh-pin-actions" });

        const sw = actions.createDiv({ cls: `pdh-switch ${isEnabled ? "is-on" : ""}` });
        sw.setAttr("aria-label", isEnabled ? t("statusEnabled") : t("statusDisabled"));
        sw.addEventListener("click", async () => {
          await this.plugin.togglePluginEnabled(p.id);
        });

        const toggleBtn = actions.createEl("button", {
          cls: isPinned ? "pdh-btn-sm is-pinned-btn" : "pdh-btn-sm",
          text: isPinned ? t("remove") : t("add")
        });

        toggleBtn.addEventListener("click", async () => {
          if (isPinned) {
            this.plugin.settings.pinnedPlugins = this.plugin.settings.pinnedPlugins.filter(id => id !== p.id);
            if (this.plugin.settings.activePluginId === p.id) {
              this.plugin.settings.activePluginId = this.plugin.settings.pinnedPlugins[0] || "";
            }
          } else {
            this.plugin.settings.pinnedPlugins.push(p.id);
            this.plugin.settings.activePluginId = p.id;
            if (!Object.prototype.hasOwnProperty.call(this.plugin.settings.customRepos, p.id)) {
              const inferred = this.plugin.inferGitHubUrlFromManifest(p.id);
              if (inferred) this.plugin.settings.customRepos[p.id] = inferred;
            }
          }
          await this.plugin.saveSettings();
          await this.render();
          this.autoCheckGitHubIfNeeded();
        });
      }
    };

    for (const f of filters) {
      const fBtn = filterGroup.createEl("button", {
        cls: `pdh-filter-btn ${this.pinFilter === f.key ? "is-active" : ""}`,
        text: f.label
      });
      fBtn.addEventListener("click", () => {
        this.pinFilter = f.key;
        filterGroup.querySelectorAll(".pdh-filter-btn").forEach(el => el.removeClass("is-active"));
        fBtn.addClass("is-active");
        drawList(searchInput.value);
      });
    }

    searchInput.addEventListener("input", () => drawList(searchInput.value));
    drawList();
  }

  renderDropzone(container, pluginId) {
    const t = (k, ...a) => this.plugin.t(k, ...a);
    const zone = container.createDiv({ cls: "pdh-dropzone" });
    const iconEl = zone.createDiv({ cls: "pdh-drop-icon" });
    setIcon(iconEl, "upload-cloud");
    zone.createDiv({ cls: "pdh-drop-title", text: t("dropTitle") });
    zone.createDiv({ cls: "pdh-drop-sub", text: Platform.isMobile ? t("dropSub") : t("dropSubBuilder") });

    const fileInput = zone.createEl("input", {
      type: "file",
      cls: "pdh-hidden-input"
    });
    fileInput.multiple = true;
    fileInput.accept = ".zip,.js,.css,.json,application/zip,application/json,text/javascript,text/css";

    zone.addEventListener("click", () => fileInput.click());

    const handleFiles = async (fileList) => {
      if (!fileList || fileList.length === 0) return;

      const incomingFiles = [];
      for (const file of Array.from(fileList)) {
        try {
          const ab = await file.arrayBuffer();
          if (file.name.toLowerCase().endsWith(".zip")) {
            const treeEntries = await extractZipTreeBuffer(ab);
            const analysis = analyzeZipTreeEntries(treeEntries);
            if (analysis.isSourceProject && this.plugin.settings.autoBuildSourceZip) {
              if (Platform.isMobile) {
                new Notice(t("buildDesktopOnlyNotice"));
                continue;
              }
              const projName = (analysis.manifestObj && analysis.manifestObj.name) || file.name;
              new Notice(t("buildDetectedNotice", projName));
              const built = await this.plugin.buildSourceZipEntries(analysis, file.name);
              if (built && built.files.length > 0) {
                incomingFiles.push(...built.files);
              }
            } else {
              incomingFiles.push(...analysis.rootFiles);
            }
          } else {
            incomingFiles.push({ name: file.name, data: new Uint8Array(ab) });
          }
        } catch (err) {
          console.error("[Nabz] Read/Extract error:", err);
          new Notice(t("readExtractError", file.name, err.message));
        }
      }

      if (incomingFiles.length === 0) return;

      const filesToWrite = [];
      for (const item of incomingFiles) {
        if (STANDARD_PLUGIN_FILES.has(item.name) || !this.plugin.settings.promptRenameNonStandard) {
          filesToWrite.push({ targetName: item.name, data: item.data });
        } else {
          const chosenName = await this.askFileRenameInline(item.name);
          if (chosenName) {
            filesToWrite.push({ targetName: chosenName, data: item.data });
          }
        }
      }

      if (filesToWrite.length === 0) return;

      const mismatch = this.plugin.detectIncomingPluginMismatch(pluginId, filesToWrite);
      if (mismatch) {
        this.pendingMismatch = {
          targetPluginId: pluginId,
          filesToWrite,
          backupLabel: "",
          info: mismatch
        };
        await this.render();
        return;
      }

      this.draftPluginId = null;
      await this.plugin.commitFilesToPlugin(pluginId, filesToWrite, "");
    };

    fileInput.addEventListener("change", () => handleFiles(fileInput.files));

    zone.addEventListener("dragover", (e) => {
      e.preventDefault();
      e.stopPropagation();
      zone.addClass("is-dragover");
    });

    zone.addEventListener("dragleave", (e) => {
      e.preventDefault();
      e.stopPropagation();
      zone.removeClass("is-dragover");
    });

    zone.addEventListener("drop", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      zone.removeClass("is-dragover");
      await handleFiles(e.dataTransfer.files);
    });
  }

  async renderBackupsContent(container, pluginId, backups) {
    const t = (k, ...a) => this.plugin.t(k, ...a);

    if (backups.length > 0) {
      const topActions = container.createDiv({ cls: "pdh-flow-row" });
      const quickRollback = topActions.createEl("button", {
        cls: "pdh-btn-sm pdh-rollback-btn",
        text: t("quickRollback")
      });
      quickRollback.addEventListener("click", async () => {
        const isSelf = pluginId === this.plugin.manifest.id;
        await this.plugin.restoreBackup(pluginId, backups[0].name);
        if (!isSelf) {
          this.draftPluginId = null;
          await this.render();
        }
      });
    }

    if (backups.length === 0) {
      container.createDiv({ cls: "pdh-empty-sm", text: t("noBackups") });
      return;
    }

    const list = container.createDiv({ cls: "pdh-backups-list" });
    for (const b of backups) {
      const row = list.createDiv({ cls: "pdh-backup-row" });

      const info = row.createDiv({ cls: "pdh-backup-info" });
      info.createSpan({ cls: "pdh-backup-ver", text: b.version });
      info.createSpan({ cls: "pdh-backup-date", text: b.dateStr });
      info.createSpan({ cls: "pdh-backup-files", text: t("filesCount", b.files.length) });

      const btns = row.createDiv({ cls: "pdh-backup-btns" });

      const restoreBtn = btns.createEl("button", { cls: "pdh-btn-sm", text: t("restore") });
      restoreBtn.addEventListener("click", async () => {
        const isSelf = pluginId === this.plugin.manifest.id;
        await this.plugin.restoreBackup(pluginId, b.name);
        if (!isSelf) {
          this.draftPluginId = null;
          await this.render();
        }
      });

      const delBtn = btns.createEl("button", { cls: "pdh-btn-sm is-danger-subtle", text: t("delete") });
      delBtn.addEventListener("click", async () => {
        await this.plugin.deleteBackup(pluginId, b.name);
        await this.render();
      });
    }
  }
}

class DevHubSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    const t = (k, ...a) => this.plugin.t(k, ...a);
    containerEl.empty();
    containerEl.removeClass("pdh-rtl", "pdh-ltr");
    containerEl.addClass(this.plugin.isRTL() ? "pdh-rtl" : "pdh-ltr");

    containerEl.createEl("h2", { text: t("settingsTitle") });

    containerEl.createEl("h3", { cls: "pdh-settings-heading", text: t("secGeneral") });

    new Setting(containerEl)
      .setName(t("setLangName"))
      .setDesc(t("setLangDesc"))
      .addDropdown(dd => dd
        .addOption("en", "English")
        .addOption("fa", "فارسی (Persian)")
        .setValue(this.plugin.settings.language || "en")
        .onChange(async (value) => {
          this.plugin.settings.language = value;
          await this.plugin.saveSettings();
          this.plugin.refreshView();
          this.display();
        }));

    if (!Platform.isMobile) {
      new Setting(containerEl)
        .setName(t("setShowSbName"))
        .setDesc(t("setShowSbDesc"))
        .addToggle(toggle => toggle
          .setValue(this.plugin.settings.showStatusBar)
          .onChange(async (value) => {
            this.plugin.settings.showStatusBar = value;
            await this.plugin.saveSettings();
          }));

      new Setting(containerEl)
        .setName(t("setShowSbReloadName"))
        .setDesc(t("setShowSbReloadDesc"))
        .addToggle(toggle => toggle
          .setValue(this.plugin.settings.showStatusBarReload)
          .onChange(async (value) => {
            this.plugin.settings.showStatusBarReload = value;
            await this.plugin.saveSettings();
          }));
    }

    new Setting(containerEl)
      .setName(t("setAutoGhName"))
      .setDesc(t("setAutoGhDesc"))
      .addToggle(toggle => toggle
        .setValue(this.plugin.settings.autoCheckGitHubOnOpen)
        .onChange(async (value) => {
          this.plugin.settings.autoCheckGitHubOnOpen = value;
          await this.plugin.saveSettings();
        }));

    // --- Section: Developer Default Profile & Presets ---
    containerEl.createEl("h3", { cls: "pdh-settings-heading", text: t("secDevProfile") });

    new Setting(containerEl)
      .setName(t("setDefAuthorName"))
      .setDesc(t("setDefAuthorDesc"))
      .addText(text => text
        .setPlaceholder("saeedghobadi")
        .setValue(this.plugin.settings.defaultAuthor || "")
        .onChange(async (value) => {
          this.plugin.settings.defaultAuthor = value.trim();
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName(t("setDefGhUserName"))
      .setDesc(t("setDefGhUserDesc"))
      .addText(text => text
        .setPlaceholder("saeedghobadi")
        .setValue(this.plugin.settings.defaultGithubUser || "")
        .onChange(async (value) => {
          this.plugin.settings.defaultGithubUser = value.trim().replace(/^@/, "");
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName(t("setDefAuthorUrlName"))
      .setDesc(t("setDefAuthorUrlDesc"))
      .addText(text => text
        .setPlaceholder("https://github.com/saeedghobadi")
        .setValue(this.plugin.settings.defaultAuthorUrl || "")
        .onChange(async (value) => {
          this.plugin.settings.defaultAuthorUrl = value.trim();
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName(t("setDefFundingUrlName"))
      .setDesc(t("setDefFundingUrlDesc"))
      .addText(text => text
        .setPlaceholder("https://reymit.ir/username")
        .setValue(this.plugin.settings.defaultFundingUrl || "")
        .onChange(async (value) => {
          this.plugin.settings.defaultFundingUrl = value.trim();
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName(t("setDefMinAppName"))
      .setDesc(t("setDefMinAppDesc"))
      .addText(text => text
        .setPlaceholder("1.5.0")
        .setValue(this.plugin.settings.defaultMinAppVersion || "1.5.0")
        .onChange(async (value) => {
          this.plugin.settings.defaultMinAppVersion = value.trim() || "1.5.0";
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName(t("setDefDesktopOnlyName"))
      .setDesc(t("setDefDesktopOnlyDesc"))
      .addToggle(toggle => toggle
        .setValue(!!this.plugin.settings.defaultIsDesktopOnly)
        .onChange(async (value) => {
          this.plugin.settings.defaultIsDesktopOnly = value;
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName(t("setAutoFillManifestName"))
      .setDesc(t("setAutoFillManifestDesc"))
      .addToggle(toggle => toggle
        .setValue(this.plugin.settings.autoFillManifestDefaults)
        .onChange(async (value) => {
          this.plugin.settings.autoFillManifestDefaults = value;
          await this.plugin.saveSettings();
        }));

    // --- Section: Manifest Validation Rules ---
    containerEl.createEl("h3", { cls: "pdh-settings-heading", text: t("secManifestRules") });

    new Setting(containerEl)
      .setName(t("setEnforceMaxDescName"))
      .setDesc(t("setEnforceMaxDescDesc"))
      .addToggle(toggle => toggle
        .setValue(this.plugin.settings.enforceManifestMaxDesc)
        .onChange(async (value) => {
          this.plugin.settings.enforceManifestMaxDesc = value;
          await this.plugin.saveSettings();
          this.plugin.refreshView();
        }));

    new Setting(containerEl)
      .setName(t("setMaxDescLenName"))
      .setDesc(t("setMaxDescLenDesc"))
      .addText(text => text
        .setPlaceholder("250")
        .setValue(String(this.plugin.settings.manifestMaxDescLength || 250))
        .onChange(async (value) => {
          const parsed = parseInt(value.trim(), 10);
          if (!isNaN(parsed) && parsed >= 50 && parsed <= 1000) {
            this.plugin.settings.manifestMaxDescLength = parsed;
            await this.plugin.saveSettings();
            this.plugin.refreshView();
          }
        }));

    // --- Section: Workflow & File Safety ---
    containerEl.createEl("h3", { cls: "pdh-settings-heading", text: t("secWorkflow") });

    new Setting(containerEl)
      .setName(t("setWarnMismatchName"))
      .setDesc(t("setWarnMismatchDesc"))
      .addToggle(toggle => toggle
        .setValue(this.plugin.settings.warnPluginMismatch)
        .onChange(async (value) => {
          this.plugin.settings.warnPluginMismatch = value;
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName(t("setPromptRenameName"))
      .setDesc(t("setPromptRenameDesc"))
      .addToggle(toggle => toggle
        .setValue(this.plugin.settings.promptRenameNonStandard)
        .onChange(async (value) => {
          this.plugin.settings.promptRenameNonStandard = value;
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName(t("setAutoBackupName"))
      .setDesc(t("setAutoBackupDesc"))
      .addToggle(toggle => toggle
        .setValue(this.plugin.settings.autoBackupOnDrop)
        .onChange(async (value) => {
          this.plugin.settings.autoBackupOnDrop = value;
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName(t("setAutoReloadName"))
      .setDesc(t("setAutoReloadDesc"))
      .addToggle(toggle => toggle
        .setValue(this.plugin.settings.autoReloadOnDrop)
        .onChange(async (value) => {
          this.plugin.settings.autoReloadOnDrop = value;
          await this.plugin.saveSettings();
        }));

    // --- Section: Backups & Rollback ---
    containerEl.createEl("h3", { cls: "pdh-settings-heading", text: t("secBackups") });

    new Setting(containerEl)
      .setName(t("setMaxBackupsName"))
      .setDesc(t("setMaxBackupsDesc"))
      .addSlider(slider => slider
        .setLimits(1, 30, 1)
        .setValue(this.plugin.settings.maxBackupsPerPlugin)
        .setDynamicTooltip()
        .onChange(async (value) => {
          this.plugin.settings.maxBackupsPerPlugin = value;
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName(t("setIncludeDataName"))
      .setDesc(t("setIncludeDataDesc"))
      .addToggle(toggle => toggle
        .setValue(this.plugin.settings.includeDataInBackup)
        .onChange(async (value) => {
          this.plugin.settings.includeDataInBackup = value;
          await this.plugin.saveSettings();
        }));

    const backupsSetting = new Setting(containerEl)
      .setName(t("setOpenBackupsName"))
      .setDesc(t("setOpenBackupsDesc"));

    if (!Platform.isMobile) {
      backupsSetting.addButton(btn => btn
        .setButtonText(t("btnOpenBackupsFolder"))
        .onClick(async () => {
          const bridge = this.plugin.getDesktopBridge();
          if (bridge && bridge.shell) {
            const relBase = await this.plugin.getAllBackupsBaseRelDir();
            bridge.shell.openPath(bridge.path.join(this.app.vault.adapter.getBasePath(), relBase));
          }
        }));
    }

    backupsSetting.addButton(btn => btn
      .setButtonText(t("btnClearAllBackups"))
      .setWarning()
      .onClick(async () => {
        await this.plugin.clearAllBackups();
      }));


    // --- Section: Source Project Builder (Desktop) ---
    if (!Platform.isMobile) {
      containerEl.createEl("h3", { cls: "pdh-settings-heading", text: t("secBuilderSettings") });

      new Setting(containerEl)
        .setName(t("setAutoBuildZipName"))
        .setDesc(t("setAutoBuildZipDesc"))
        .addToggle(toggle => toggle
          .setValue(this.plugin.settings.autoBuildSourceZip !== false)
          .onChange(async (value) => {
            this.plugin.settings.autoBuildSourceZip = value;
            await this.plugin.saveSettings();
          }));

      new Setting(containerEl)
        .setName(t("setBuildWorkDirName"))
        .setDesc(t("setBuildWorkDirDesc"))
        .addText(text => text
          .setPlaceholder("~/Nabz-Builds")
          .setValue(this.plugin.settings.buildWorkDir || "~/Nabz-Builds")
          .onChange(async (value) => {
            this.plugin.settings.buildWorkDir = value.trim() || "~/Nabz-Builds";
            await this.plugin.saveSettings();
          }));

      new Setting(containerEl)
        .setName(t("setKeepSourceName"))
        .setDesc(t("setKeepSourceDesc"))
        .addToggle(toggle => toggle
          .setValue(this.plugin.settings.keepSourceAfterBuild !== false)
          .onChange(async (value) => {
            this.plugin.settings.keepSourceAfterBuild = value;
            await this.plugin.saveSettings();
          }));

      new Setting(containerEl)
        .setName(t("setRunTestsName"))
        .setDesc(t("setRunTestsDesc"))
        .addToggle(toggle => toggle
          .setValue(!!this.plugin.settings.runTestsBeforeInstall)
          .onChange(async (value) => {
            this.plugin.settings.runTestsBeforeInstall = value;
            await this.plugin.saveSettings();
          }));

      new Setting(containerEl)
        .setName(t("setCustomNodePathName"))
        .setDesc(t("setCustomNodePathDesc"))
        .addText(text => text
          .setPlaceholder("/opt/homebrew/bin")
          .setValue(this.plugin.settings.customNodeBinPath || "")
          .onChange(async (value) => {
            this.plugin.settings.customNodeBinPath = value.trim();
            await this.plugin.saveSettings();
          }));

      new Setting(containerEl)
        .setName(t("setTestNodeName"))
        .setDesc(t("setTestNodeDesc"))
        .addButton(btn => btn
          .setButtonText(t("btnTestNode"))
          .onClick(async () => {
            const res = await this.plugin.testNodeAndNpm();
            if (res.ok) {
              new Notice(t("nodeCheckSuccess", res.nodeVer, res.npmVer));
            } else {
              new Notice(t("nodeCheckFailed", res.error));
            }
          }));
    }

    // --- Section: Release Export ---
    containerEl.createEl("h3", { cls: "pdh-settings-heading", text: t("secExport") });

    if (!Platform.isMobile) {
      new Setting(containerEl)
        .setName(t("setExportDirName"))
        .setDesc(t("setExportDirDesc"))
        .addText(text => text
          .setPlaceholder("~/Downloads")
          .setValue(this.plugin.settings.exportDir || "~/Downloads")
          .onChange(async (value) => {
            this.plugin.settings.exportDir = value.trim() || "~/Downloads";
            await this.plugin.saveSettings();
          }));

      new Setting(containerEl)
        .setName(t("setExportZipName"))
        .setDesc(t("setExportZipDesc"))
        .addToggle(toggle => toggle
          .setValue(this.plugin.settings.exportAsZip)
          .onChange(async (value) => {
            this.plugin.settings.exportAsZip = value;
            await this.plugin.saveSettings();
          }));
    } else {
      new Setting(containerEl)
        .setName(t("setMobileExportDirName"))
        .setDesc(t("setMobileExportDirDesc"))
        .addText(text => text
          .setPlaceholder("Nabz-Releases")
          .setValue(this.plugin.settings.mobileExportDir || "Nabz-Releases")
          .onChange(async (value) => {
            this.plugin.settings.mobileExportDir = value.trim() || "Nabz-Releases";
            await this.plugin.saveSettings();
          }));
    }
  }
}

module.exports = NabzDevHub;

/* nosourcemap */
