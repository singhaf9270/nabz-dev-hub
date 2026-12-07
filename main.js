const { Plugin, Modal, Notice, Setting, PluginSettingTab, setIcon, requestUrl } = require("obsidian");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { execFileSync } = require("child_process");

const STANDARD_PLUGIN_FILES = new Set([
  "main.js",
  "styles.css",
  "manifest.json",
  "versions.json",
  "data.json"
]);

const COMMUNITY_PLUGINS_JSON = "https://raw.githubusercontent.com/obsidianmd/obsidian-releases/master/community-plugins.json";
const COMMUNITY_STATS_JSON = "https://raw.githubusercontent.com/obsidianmd/obsidian-releases/master/community-plugin-stats.json";

const DEFAULT_SETTINGS = {
  language: "en", // "en" | "fa"
  pinnedPlugins: [],
  activePluginId: "",
  showStatusBar: true,
  showStatusBarReload: true,
  autoCheckGitHubOnOpen: true,
  promptRenameNonStandard: true,
  autoReloadOnDrop: true,
  autoBackupOnDrop: true,
  includeDataInBackup: false,
  maxBackupsPerPlugin: 10,
  exportDir: "~/Downloads",
  exportAsZip: false,
  customRepos: {},
  customReleaseUrls: {},
  customCommunityUrls: {}
};

const TRANSLATIONS = {
  fa: {
    appName: "نبض",
    ribbonTooltip: "نبض — میزکار دولوپر پلاگین‌ها",
    cmdOpenModal: "باز کردن نبض",
    cmdQuickReload: "ریلود سریع پلاگین فعال",
    noActivePlugin: "هیچ پلاگین فعالی انتخاب نشده است.",
    sbOpenTooltip: "باز کردن نبض",
    sbSelectTooltip: "انتخاب پلاگین برای توسعه",
    sbReloadTooltip: (name) => `ریلود سریع ${name}`,
    managePlugins: "+ پلاگین‌ها",
    closePluginList: "بستن لیست",
    installNewPluginBtn: "+ نصب از ZIP",
    installModalTitle: "نصب پلاگین جدید از فایل ZIP",
    installDropTitle: "فایل ZIP پلاگین رو اینجا بکش و رها کن (یا کلیک کن)",
    installDropSub: "باید شامل manifest.json و main.js باشد",
    installSuccess: (name, id) => `🎉 پلاگین «${name}» (${id}) نصب، فعال و به نبض اضافه شد.`,
    installMissingFiles: "❌ فایل ZIP فاقد manifest.json یا main.js معتبر است.",
    selectPluginsTitle: "پلاگین‌هایی که توسعه میدی رو انتخاب کن:",
    searchPlaceholder: "جستجوی نام یا شناسه پلاگین...",
    add: "افزودن",
    remove: "حذف از لیست",
    selfTag: "خودِ نبض",
    save: "ذخیره",
    manifestNotFound: "پوشه یا manifest.json این پلاگین پیدا نشد.",
    repoNotSet: "لینک ریپو یا ریلیز ثبت نشده",
    editLink: "ویرایش لینک‌ها",
    close: "بستن",
    repoUrlLabel: "لینک ریپو:",
    releaseUrlLabel: "لینک ریلیز (اختیاری):",
    communityUrlLabel: "لینک کامیونیتی ابسیدین:",
    repoPlaceholder: "github.com/username/repo-name",
    releasePlaceholder: "github.com/user/repo/releases/latest",
    communityPlaceholder: "obsidian.md/plugins?id=plugin-id",
    clear: "پاک کردن",
    saveAndCheckGh: "ذخیره و بررسی گیت‌هاب",
    linksSaved: "✅ لینک‌ها ذخیره شدند.",
    checkingGh: "در حال بررسی...",
    ghErrorShort: "GH: خطا",
    ghCheckTooltip: "بررسی نسخه و تطابق فایل‌های گیت‌هاب",
    ghVersionNotice: (v, src) => `🌐 نسخه گیت‌هاب: v${v} (${src})`,
    ghSourceTooltip: (src) => `منبع: ${src} — کلیک برای باز کردن`,
    ghNoUrl: "لینکی ثبت نشده است",
    ghInvalidUrl: "فرمت لینک گیت‌هاب معتبر نیست",
    ghNotFound: "نسخه‌ای در گیت‌هاب پیدا نشد",
    ghFetchError: "خطا در ارتباط با گیت‌هاب",
    // تطابق ریپو و ریلیز
    syncCheckTitle: "تطابق فایل‌های Repo و Release در گیت‌هاب:",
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
    // کامیونیتی و آمار
    btnCommunity: "کامیونیتی ابسیدین",
    btnPluginInfo: "مشخصات و آمار",
    infoModalTitle: (name) => `مشخصات و آمار پلاگین: ${name}`,
    infoLoadingStats: "در حال دریافت آمار از مارکت رسمی ابسیدین...",
    infoDownloadsTotal: "تعداد کل دانلود در ابسیدین:",
    infoNotInStore: "این پلاگین هنوز در مارکت رسمی ابسیدین ثبت نشده است.",
    infoAuthor: "توسعه‌دهنده:",
    infoMinApp: "حداقل نسخه ابسیدین:",
    infoLocalVer: "نسخه فعلی نصب‌شده:",
    infoGhVer: "نسخه گیت‌هاب:",
    infoStoreVer: "نسخه ثبت‌شده در مارکت:",
    infoDescription: "توضیحات:",
    infoLocalFiles: "فایل‌های موجود در پوشه پلاگین:",
    // Dropzone & Actions
    dropTitle: "فایل‌های جدید یا فایل ZIP رو اینجا بکش و رها کن",
    dropSub: "main.js • styles.css • manifest.json • *.zip (یا کلیک برای انتخاب)",
    chkBackupOnDrop: "ذخیره بکاپ از نسخه قبلی قبل از جایگزینی",
    chkReloadOnDrop: "ریلود خودکار پس از جایگزینی",
    btnReload: "ریلود پلاگین",
    btnSettings: "تنظیمات پلاگین",
    btnFolder: "باز کردن پوشه",
    btnNewRelease: "ساخت Release",
    btnExportRelease: "خروجی Release",
    btnEditData: "ویرایش data.json",
    btnManualBackup: "بکاپ دستی",
    btnResetData: "ریست data.json",
    reloadedNotice: (id, ms) => `✅ «${id}» ریلود شد (${ms}ms)`,
    reloadError: (msg) => `❌ خطا در ریلود پلاگین: ${msg}`,
    replacedNotice: (files) => `📥 جایگزین شد: ${files}`,
    readExtractError: (name, msg) => `❌ خطا در خواندن ${name}: ${msg}`,
    writeError: (name) => `❌ خطا در ذخیره ${name}`,
    versionSaved: (v) => `🚀 نسخه روی ${v} ذخیره شد.`,
    manualBackupSaved: "💾 بکاپ دستی با موفقیت ذخیره شد.",
    backupNotFound: "❌ پوشه بکاپ پیدا نشد.",
    restoredNotice: (v) => `⏪ نسخه ${v} بازگردانی شد.`,
    backupsTitle: (n) => `نسخه‌های بکاپ (${n})`,
    quickRollback: "⏪ برگشت به آخرین نسخه سالم",
    noBackups: "هنوز بکاپی برای این پلاگین ذخیره نشده است.",
    filesCount: (n) => `(${n} فایل)`,
    restore: "بازگردانی",
    delete: "حذف",
    exportSaved: (count, target) => `📦 ${count} فایل آماده انتشار در ${target} ذخیره شد.`,
    exportNone: "❌ فایلی برای خروجی گرفتن پیدا نشد.",
    dataNotFound: "فایل data.json برای این پلاگین وجود ندارد.",
    dataResetDone: "🗑️ فایل data.json ریست شد (نسخه قبلی در بکاپ‌ها ذخیره شد).",
    noLinkNotice: "لینک ثبت نشده است.",
    cannotOpenFolder: "امکان باز کردن پوشه در این سیستم وجود ندارد.",
    renameTitle: "⚠️ نام فایل استاندارد نیست",
    renameDescBefore: "فایل ",
    renameDescAfter: " جزو نام‌های استاندارد پلاگین ابسیدین (main.js، styles.css، manifest.json) نیست. چطور ذخیره شود؟",
    newNameLabel: "نام جدید:",
    saveAsNew: (name) => `ذخیره با نام جدید (${name})`,
    keepOriginal: (name) => `همینجوری ارسال کن (${name})`,
    skipFile: "رد کردن فایل",
    dataModalTitle: (id) => `محتوای data.json (${id})`,
    formatJson: "مرتب‌سازی JSON",
    invalidJson: "❌ فرمت JSON معتبر نیست.",
    saveAndReload: "ذخیره و ریلود",
    dataSaved: "✅ فایل data.json ذخیره شد.",
    jsonError: (msg) => `❌ خطا در JSON: ${msg}`,
    settingsTitle: "تنظیمات نبض",
    secGeneral: "عمومی و رابط کاربری",
    secWorkflow: "گردش کار و Drag & Drop",
    secBackups: "بکاپ و بازگردانی",
    secExport: "خروجی انتشار (Release)",
    setLangName: "زبان رابط کاربری / Language",
    setLangDesc: "انتخاب زبان انگلیسی یا فارسی برای تمام بخش‌های پلاگین.",
    setShowSbName: "نمایش در نوار وضعیت (Status Bar)",
    setShowSbDesc: "نمایش نام و نسخه پلاگین فعال در پایین پنجره ابسیدین.",
    setShowSbReloadName: "دکمه ریلود سریع در نوار وضعیت",
    setShowSbReloadDesc: "نمایش آیکون رفرش کنار نام پلاگین در نوار وضعیت.",
    setAutoGhName: "بررسی خودکار گیت‌هاب و تطابق فایل‌ها",
    setAutoGhDesc: "با باز کردن نبض یا تغییر تب، نسخه و تطابق Repo و Release به صورت خودکار بررسی شود.",
    setPromptRenameName: "هشدار برای فایل‌های غیراستاندارد",
    setPromptRenameDesc: "اگر فایل درگ‌شده نامی غیر از main.js / styles.css / manifest.json داشت، برای تغییر نام سوال بپرسد.",
    setAutoBackupName: "بکاپ خودکار قبل از جایگزینی",
    setAutoBackupDesc: "پیش از جایگزین کردن فایل‌های جدید، از نسخه فعلی کپی بگیرد.",
    setAutoReloadName: "ریلود خودکار پس از جایگزینی",
    setAutoReloadDesc: "بلافاصله بعد از کپی شدن فایل‌ها یا بازگردانی بکاپ، پلاگین را ریلود کند.",
    setMaxBackupsName: "حداکثر تعداد بکاپ برای هر پلاگین",
    setMaxBackupsDesc: "بکاپ‌های قدیمی‌تر از این تعداد به صورت خودکار حذف می‌شوند.",
    setIncludeDataName: "ذخیره data.json در بکاپ‌ها",
    setIncludeDataDesc: "فایل تنظیمات پلاگین هم همراه فایل‌های کد در بکاپ ذخیره شود.",
    setOpenBackupsName: "پوشه بکاپ‌ها",
    setOpenBackupsDesc: "باز کردن محل ذخیره بکاپ‌ها یا پاکسازی کامل آن‌ها.",
    btnOpenBackupsFolder: "باز کردن پوشه بکاپ‌ها",
    btnClearAllBackups: "حذف همه بکاپ‌ها",
    allBackupsCleared: "🧹 تمام بکاپ‌ها پاک شدند.",
    setExportDirName: "مسیر پیش‌فرض خروجی Release",
    setExportDirDesc: "پوشه‌ای که فایل‌های آماده انتشار در آن ذخیره می‌شوند (مثلاً ~/Downloads).",
    setExportZipName: "خروجی به صورت فایل ZIP",
    setExportZipDesc: "در صورت فعال بودن، فایل‌های Release به صورت یک فایل .zip آماده می‌شوند."
  },
  en: {
    appName: "Nabz",
    ribbonTooltip: "Nabz — Plugin Dev Hub",
    cmdOpenModal: "Open Nabz",
    cmdQuickReload: "Quick Reload Active Plugin",
    noActivePlugin: "No active plugin selected.",
    sbOpenTooltip: "Open Nabz",
    sbSelectTooltip: "Select a plugin to develop",
    sbReloadTooltip: (name) => `Quick reload ${name}`,
    managePlugins: "+ Plugins",
    closePluginList: "Close List",
    installNewPluginBtn: "+ Install ZIP",
    installModalTitle: "Install New Plugin from ZIP",
    installDropTitle: "Drag & drop plugin ZIP archive here (or click to browse)",
    installDropSub: "Must contain valid manifest.json and main.js",
    installSuccess: (name, id) => `🎉 Installed, enabled, and pinned "${name}" (${id}).`,
    installMissingFiles: "❌ ZIP archive must contain valid manifest.json and main.js.",
    selectPluginsTitle: "Pin the plugins you are developing:",
    searchPlaceholder: "Search plugin name or ID...",
    add: "Pin",
    remove: "Unpin",
    selfTag: "Nabz Self",
    save: "Save",
    manifestNotFound: "Plugin folder or manifest.json not found.",
    repoNotSet: "No repo or release URL set",
    editLink: "Edit Links",
    close: "Close",
    repoUrlLabel: "Repo URL:",
    releaseUrlLabel: "Release URL (optional):",
    communityUrlLabel: "Community URL:",
    repoPlaceholder: "github.com/username/repo-name",
    releasePlaceholder: "github.com/user/repo/releases/latest",
    communityPlaceholder: "obsidian.md/plugins?id=plugin-id",
    clear: "Clear",
    saveAndCheckGh: "Save & Check GitHub",
    linksSaved: "✅ Links saved.",
    checkingGh: "Checking...",
    ghErrorShort: "GH: Error",
    ghCheckTooltip: "Check GitHub version & file parity",
    ghVersionNotice: (v, src) => `🌐 GitHub version: v${v} (${src})`,
    ghSourceTooltip: (src) => `Source: ${src} — Click to open`,
    ghNoUrl: "No URL configured",
    ghInvalidUrl: "Invalid GitHub URL format",
    ghNotFound: "No version found on GitHub",
    ghFetchError: "Failed to connect to GitHub",
    // Repo vs Release sync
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
    // Community & Stats
    btnCommunity: "Obsidian Community",
    btnPluginInfo: "Stats & Info",
    infoModalTitle: (name) => `Plugin Stats & Details: ${name}`,
    infoLoadingStats: "Fetching download stats from Obsidian Community registry...",
    infoDownloadsTotal: "Total Obsidian Downloads:",
    infoNotInStore: "This plugin is not listed in the official Obsidian Community directory yet.",
    infoAuthor: "Author:",
    infoMinApp: "Min App Version:",
    infoLocalVer: "Installed Version:",
    infoGhVer: "GitHub Version:",
    infoStoreVer: "Community Registry Version:",
    infoDescription: "Description:",
    infoLocalFiles: "Files in Local Plugin Folder:",
    // Dropzone & Actions
    dropTitle: "Drag & drop updated files or a ZIP archive here",
    dropSub: "main.js • styles.css • manifest.json • *.zip (or click to browse)",
    chkBackupOnDrop: "Auto-backup current files before replacing",
    chkReloadOnDrop: "Auto-reload plugin after replacing",
    btnReload: "Reload Plugin",
    btnSettings: "Plugin Settings",
    btnFolder: "Open Folder",
    btnNewRelease: "New Release",
    btnExportRelease: "Export Release",
    btnEditData: "Edit data.json",
    btnManualBackup: "Manual Backup",
    btnResetData: "Reset data.json",
    reloadedNotice: (id, ms) => `✅ Reloaded "${id}" (${ms}ms)`,
    reloadError: (msg) => `❌ Reload error: ${msg}`,
    replacedNotice: (files) => `📥 Replaced: ${files}`,
    readExtractError: (name, msg) => `❌ Error reading ${name}: ${msg}`,
    writeError: (name) => `❌ Failed to write ${name}`,
    versionSaved: (v) => `🚀 Version saved as ${v}.`,
    manualBackupSaved: "💾 Manual backup saved.",
    backupNotFound: "❌ Backup folder not found.",
    restoredNotice: (v) => `⏪ Restored version ${v}.`,
    backupsTitle: (n) => `Version Backups (${n})`,
    quickRollback: "⏪ Rollback to Latest Backup",
    noBackups: "No backups saved for this plugin yet.",
    filesCount: (n) => `(${n} files)`,
    restore: "Restore",
    delete: "Delete",
    exportSaved: (count, target) => `📦 Exported ${count} release files to ${target}.`,
    exportNone: "❌ No release files found to export.",
    dataNotFound: "No data.json exists for this plugin.",
    dataResetDone: "🗑️ data.json reset (previous copy saved in backups).",
    noLinkNotice: "No link configured.",
    cannotOpenFolder: "Cannot open folder on this OS.",
    renameTitle: "⚠️ Non-standard file name",
    renameDescBefore: "The file ",
    renameDescAfter: " is not a standard Obsidian plugin file (main.js, styles.css, manifest.json). How should it be saved?",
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
    secWorkflow: "Workflow & Drag & Drop",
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
    setPromptRenameName: "Warn on non-standard filenames",
    setPromptRenameDesc: "Ask whether to rename dropped files that aren't main.js, styles.css, or manifest.json.",
    setAutoBackupName: "Auto-backup before drop",
    setAutoBackupDesc: "Automatically snapshot current plugin files before overwriting them.",
    setAutoReloadName: "Auto-reload after drop or restore",
    setAutoReloadDesc: "Immediately reload the plugin after files are dropped or a backup is restored.",
    setMaxBackupsName: "Max backups per plugin",
    setMaxBackupsDesc: "Older backups beyond this limit are automatically pruned.",
    setIncludeDataName: "Include data.json in backups",
    setIncludeDataDesc: "Also back up the plugin's settings file alongside code files.",
    setOpenBackupsName: "Backups Storage",
    setOpenBackupsDesc: "Open the backups directory or clear all stored backups.",
    btnOpenBackupsFolder: "Open Backups Folder",
    btnClearAllBackups: "Clear All Backups",
    allBackupsCleared: "🧹 All backups cleared.",
    setExportDirName: "Default Release Export Path",
    setExportDirDesc: "Directory where release bundles are exported (e.g., ~/Downloads).",
    setExportZipName: "Export Release as ZIP",
    setExportZipDesc: "Package main.js, manifest.json, and styles.css into a single .zip file."
  }
};

class NabzDevHub extends Plugin {
  async onload() {
    await this.loadSettings();
    this.ghVersionCache = {};
    this.communityRegistryCache = null;

    this.addRibbonIcon("wrench", this.t("ribbonTooltip"), () => {
      new DevHubModal(this.app, this).open();
    });

    this.addCommand({
      id: "open-nabz-modal",
      name: "Open Nabz / باز کردن نبض",
      callback: () => new DevHubModal(this.app, this).open()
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
    if (this.statusBarEl) this.statusBarEl.empty();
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
    if (!this.settings.customRepos) this.settings.customRepos = {};
    if (!this.settings.customReleaseUrls) this.settings.customReleaseUrls = {};
    if (!this.settings.customCommunityUrls) this.settings.customCommunityUrls = {};
  }

  async saveSettings() {
    await this.saveData(this.settings);
    this.renderStatusBar();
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

  getVaultBasePath() {
    return this.app.vault.adapter.getBasePath();
  }

  getPluginsRootDir() {
    return path.join(this.getVaultBasePath(), this.app.vault.configDir, "plugins");
  }

  getPluginDir(pluginId) {
    const basePath = this.getVaultBasePath();

    const liveManifest = this.app.plugins && this.app.plugins.manifests && this.app.plugins.manifests[pluginId];
    if (liveManifest && liveManifest.dir) {
      const resolved = path.join(basePath, liveManifest.dir);
      if (fs.existsSync(resolved)) return resolved;
    }

    if (pluginId === this.manifest.id && this.manifest.dir) {
      const resolved = path.join(basePath, this.manifest.dir);
      if (fs.existsSync(resolved)) return resolved;
    }

    const directDir = path.join(this.getPluginsRootDir(), pluginId);
    if (fs.existsSync(directDir)) return directDir;

    try {
      const root = this.getPluginsRootDir();
      if (fs.existsSync(root)) {
        const dirs = fs.readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory());
        for (const d of dirs) {
          const mp = path.join(root, d.name, "manifest.json");
          if (fs.existsSync(mp)) {
            try {
              const m = JSON.parse(fs.readFileSync(mp, "utf8"));
              if (m && m.id === pluginId) {
                return path.join(root, d.name);
              }
            } catch (e) {}
          }
        }
      }
    } catch (e) {}

    return directDir;
  }

  getAllBackupsBaseDir() {
    const dir = path.join(this.getPluginDir(this.manifest.id), "backups");
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    return dir;
  }

  getBackupsRootDir(pluginId) {
    const dir = path.join(this.getAllBackupsBaseDir(), pluginId);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    return dir;
  }

  readPluginManifest(pluginId) {
    try {
      const manifestPath = path.join(this.getPluginDir(pluginId), "manifest.json");
      if (fs.existsSync(manifestPath)) {
        return JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      }
    } catch (e) {}

    if (this.app.plugins && this.app.plugins.manifests && this.app.plugins.manifests[pluginId]) {
      return this.app.plugins.manifests[pluginId];
    }
    if (pluginId === this.manifest.id) {
      return this.manifest;
    }
    return null;
  }

  getAllInstalledPlugins() {
    const map = new Map();
    const manifests = (this.app.plugins && this.app.plugins.manifests) || {};
    for (const m of Object.values(manifests)) {
      if (m && m.id) map.set(m.id, m);
    }
    if (this.manifest && this.manifest.id && !map.has(this.manifest.id)) {
      map.set(this.manifest.id, this.manifest);
    }
    return Array.from(map.values()).sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id));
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
    const manifest = activeId ? this.readPluginManifest(activeId) : null;

    const mainBtn = this.statusBarEl.createSpan({ cls: "pdh-sb-label" });
    if (manifest) {
      mainBtn.setText(`⚡ ${manifest.name} (v${manifest.version})`);
      mainBtn.setAttr("aria-label", this.t("sbOpenTooltip"));
    } else {
      mainBtn.setText(`⚡ ${this.t("appName")}`);
      mainBtn.setAttr("aria-label", this.t("sbSelectTooltip"));
    }
    mainBtn.addEventListener("click", () => {
      new DevHubModal(this.app, this).open();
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

  // --- لینک‌ها و آمار کامیونیتی ابسیدین ---

  getGitHubUrl(pluginId) {
    if (this.settings.customRepos[pluginId]) {
      return this.normalizeUrl(this.settings.customRepos[pluginId]);
    }
    const manifest = this.readPluginManifest(pluginId);
    if (!manifest) return "";
    const authorUrl = this.normalizeUrl(manifest.authorUrl || "");
    if (authorUrl.includes("github.com")) {
      const clean = authorUrl.replace(/^https?:\/\//i, "").split("/");
      if (clean.length >= 3) return authorUrl;
      if (clean.length === 2) return `${authorUrl}/${pluginId}`;
    }
    return "";
  }

  getReleaseSourceUrl(pluginId) {
    const manual = this.normalizeUrl(this.settings.customReleaseUrls[pluginId] || "");
    if (manual) return manual;
    return this.getGitHubUrl(pluginId);
  }

  getCommunityUrl(pluginId) {
    if (this.settings.customCommunityUrls[pluginId]) {
      return this.normalizeUrl(this.settings.customCommunityUrls[pluginId]);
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

  // --- بررسی نسخه گیت‌هاب و مقایسه Repo با Release ---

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

  normalizeTextForCompare(str) {
    return String(str || "").replace(/\r\n/g, "\n").trim();
  }

  async fetchGitHubVersion(pluginId) {
    const sourceUrl = this.getReleaseSourceUrl(pluginId);
    const repoUrl = this.getGitHubUrl(pluginId) || sourceUrl;
    if (!sourceUrl) {
      return { status: "no-url", error: this.t("ghNoUrl") };
    }

    const headers = {
      "Accept": "application/vnd.github+json",
      "User-Agent": "Nabz-Obsidian-Dev-Hub"
    };

    try {
      const ghMatch = (repoUrl || sourceUrl).match(/github\.com\/([^/]+)\/([^/?#]+)/i);
      const owner = ghMatch ? ghMatch[1] : null;
      const repo = ghMatch ? ghMatch[2].replace(/\.git$/i, "") : null;

      let version = null;
      let displayLink = sourceUrl;
      let sourceLabel = "";
      let releaseData = null;

      // ۱. پیدا کردن ریلیز (اگر لینک مستقیم تگ داده شده یا آخرین ریلیز)
      if (owner && repo) {
        const tagMatch = sourceUrl.match(/\/releases\/tag\/([^/?#]+)/i);
        if (tagMatch) {
          const tag = decodeURIComponent(tagMatch[1]);
          try {
            const res = await requestUrl({
              url: `https://api.github.com/repos/${owner}/${repo}/releases/tags/${encodeURIComponent(tag)}`,
              headers
            });
            releaseData = res.json;
            version = String(releaseData.tag_name || tag).replace(/^v/i, "");
            displayLink = releaseData.html_url || sourceUrl;
            sourceLabel = "Release Tag";
          } catch (e) {
            version = tag.replace(/^v/i, "");
            sourceLabel = "Tag URL";
          }
        } else {
          try {
            const res = await requestUrl({
              url: `https://api.github.com/repos/${owner}/${repo}/releases/latest`,
              headers
            });
            releaseData = res.json;
            if (releaseData && releaseData.tag_name) {
              version = String(releaseData.tag_name).replace(/^v/i, "");
              displayLink = releaseData.html_url || `https://github.com/${owner}/${repo}/releases`;
              sourceLabel = "Latest Release";
            }
          } catch (e) {}
        }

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
      }

      // ۲. خواندن فایل‌های Repo (manifest.json, main.js, styles.css) برای مقایسه با Release
      let parity = null;
      if (owner && repo) {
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
              displayLink = `https://github.com/${owner}/${repo}`;
              sourceLabel = `${repoManifestRes.branch}/manifest.json`;
            }
          } catch (e) {}
        }

        if (releaseData && Array.isArray(releaseData.assets)) {
          const findAsset = (name) => releaseData.assets.find(a => a && a.name === name);
          const relManifestAsset = findAsset("manifest.json");
          const relMainAsset = findAsset("main.js");
          const relCssAsset = findAsset("styles.css");

          const fetchAssetText = async (asset) => {
            if (!asset || !asset.browser_download_url) return null;
            try {
              const r = await requestUrl({ url: asset.browser_download_url, headers: { "User-Agent": "Nabz-Obsidian-Dev-Hub" } });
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

          // مقایسه نسخه و محتوای manifest.json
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

          // مقایسه main.js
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

          // مقایسه styles.css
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
      }

      if (!version && sourceUrl.endsWith("manifest.json")) {
        const res = await requestUrl({ url: sourceUrl, headers });
        const data = res.json || JSON.parse(res.text);
        if (data && data.version) {
          version = String(data.version).replace(/^v/i, "");
          sourceLabel = "manifest.json";
        }
      }

      if (version) {
        const result = {
          status: "ok",
          version,
          url: displayLink,
          source: sourceLabel,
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

  // --- عملیات اصلی دولوپری ---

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
    }
  }

  extractZipFiles(zipBuffer) {
    const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), "nabz-zip-"));
    const zipPath = path.join(tmpBase, "archive.zip");
    const extractDir = path.join(tmpBase, "extracted");
    fs.mkdirSync(extractDir, { recursive: true });
    fs.writeFileSync(zipPath, zipBuffer);

    try {
      try {
        execFileSync("unzip", ["-o", zipPath, "-d", extractDir], { stdio: "ignore" });
      } catch (e) {
        execFileSync("tar", ["-xf", zipPath, "-C", extractDir], { stdio: "ignore" });
      }

      let sourceDir = extractDir;
      const topEntries = fs.readdirSync(extractDir).filter(f => !f.startsWith(".") && f !== "__MACOSX");
      if (topEntries.length === 1) {
        const singlePath = path.join(extractDir, topEntries[0]);
        if (fs.statSync(singlePath).isDirectory()) {
          sourceDir = singlePath;
        }
      }

      const files = [];
      const entries = fs.readdirSync(sourceDir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name.startsWith(".") || entry.name === "__MACOSX") continue;
        if (entry.isFile()) {
          const src = path.join(sourceDir, entry.name);
          files.push({
            name: entry.name,
            buffer: fs.readFileSync(src)
          });
        }
      }
      return files;
    } finally {
      fs.rmSync(tmpBase, { recursive: true, force: true });
    }
  }

  async installNewPluginFromZip(zipBuffer) {
    const files = this.extractZipFiles(zipBuffer);
    const manifestFile = files.find(f => f.name === "manifest.json");
    const mainFile = files.find(f => f.name === "main.js");

    if (!manifestFile || !mainFile) {
      new Notice(this.t("installMissingFiles"));
      return null;
    }

    let manifestObj = null;
    try {
      manifestObj = JSON.parse(manifestFile.buffer.toString("utf8"));
    } catch (e) {
      new Notice(this.t("installMissingFiles"));
      return null;
    }

    if (!manifestObj || !manifestObj.id) {
      new Notice(this.t("installMissingFiles"));
      return null;
    }

    const pluginId = manifestObj.id;
    const targetDir = path.join(this.getPluginsRootDir(), pluginId);
    fs.mkdirSync(targetDir, { recursive: true });

    for (const f of files) {
      fs.writeFileSync(path.join(targetDir, f.name), f.buffer);
    }

    if (typeof this.app.plugins.loadManifests === "function") {
      await this.app.plugins.loadManifests();
    }
    await this.app.plugins.enablePlugin(pluginId);

    if (!this.settings.pinnedPlugins.includes(pluginId)) {
      this.settings.pinnedPlugins.push(pluginId);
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

  askFileRename(fileName) {
    return new Promise((resolve) => {
      const suggested = this.suggestStandardFileName(fileName);
      new FileRenameConfirmModal(this.app, this, fileName, suggested, resolve).open();
    });
  }

  createBackup(pluginId, label = "") {
    const pluginDir = this.getPluginDir(pluginId);
    if (!fs.existsSync(pluginDir)) return null;

    const manifest = this.readPluginManifest(pluginId);
    const version = manifest ? manifest.version : "0.0.0";
    const now = new Date();
    const pad = n => String(n).padStart(2, "0");
    const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
    const folderName = `v${version}__${stamp}${label ? "__" + label : ""}`;

    const backupDir = path.join(this.getBackupsRootDir(pluginId), folderName);
    fs.mkdirSync(backupDir, { recursive: true });

    const filesToBackup = ["main.js", "styles.css", "manifest.json", "versions.json"];
    if (this.settings.includeDataInBackup) {
      filesToBackup.push("data.json");
    }

    let copiedCount = 0;
    for (const file of filesToBackup) {
      const src = path.join(pluginDir, file);
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, path.join(backupDir, file));
        copiedCount++;
      }
    }

    if (copiedCount === 0) {
      fs.rmSync(backupDir, { recursive: true, force: true });
      return null;
    }

    this.pruneOldBackups(pluginId);
    return folderName;
  }

  listBackups(pluginId) {
    const root = this.getBackupsRootDir(pluginId);
    if (!fs.existsSync(root)) return [];

    return fs.readdirSync(root, { withFileTypes: true })
      .filter(d => d.isDirectory())
      .map(d => {
        const fullPath = path.join(root, d.name);
        const stat = fs.statSync(fullPath);
        const parts = d.name.split("__");
        const files = fs.readdirSync(fullPath);
        return {
          name: d.name,
          version: parts[0] || "?",
          dateStr: (parts[1] || "").replace("_", " ").replace(/-/g, "/").replace(/\/(\d\d)\/(\d\d)$/, ":$1:$2"),
          path: fullPath,
          mtime: stat.mtimeMs,
          files
        };
      })
      .sort((a, b) => b.mtime - a.mtime);
  }

  pruneOldBackups(pluginId) {
    const max = Math.max(1, Number(this.settings.maxBackupsPerPlugin) || 10);
    const backups = this.listBackups(pluginId);
    if (backups.length > max) {
      const toDelete = backups.slice(max);
      for (const b of toDelete) {
        fs.rmSync(b.path, { recursive: true, force: true });
      }
    }
  }

  async restoreBackup(pluginId, backupName) {
    const backupDir = path.join(this.getBackupsRootDir(pluginId), backupName);
    const pluginDir = this.getPluginDir(pluginId);
    if (!fs.existsSync(backupDir)) {
      new Notice(this.t("backupNotFound"));
      return false;
    }

    const files = fs.readdirSync(backupDir);
    for (const file of files) {
      fs.copyFileSync(path.join(backupDir, file), path.join(pluginDir, file));
    }

    new Notice(this.t("restoredNotice", backupName.split("__")[0]));
    if (this.settings.autoReloadOnDrop) {
      await this.reloadPlugin(pluginId);
    } else {
      this.renderStatusBar();
    }
    return true;
  }

  deleteBackup(pluginId, backupName) {
    const backupDir = path.join(this.getBackupsRootDir(pluginId), backupName);
    if (fs.existsSync(backupDir)) {
      fs.rmSync(backupDir, { recursive: true, force: true });
    }
  }

  clearAllBackups() {
    const base = this.getAllBackupsBaseDir();
    if (fs.existsSync(base)) {
      fs.rmSync(base, { recursive: true, force: true });
      fs.mkdirSync(base, { recursive: true });
    }
    new Notice(this.t("allBackupsCleared"));
  }

  saveVersion(pluginId, newVersion) {
    const pluginDir = this.getPluginDir(pluginId);
    const manifestPath = path.join(pluginDir, "manifest.json");
    if (!fs.existsSync(manifestPath)) {
      new Notice(this.t("manifestNotFound"));
      return false;
    }

    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    manifest.version = newVersion;
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, "\t") + "\n", "utf8");

    const versionsPath = path.join(pluginDir, "versions.json");
    if (fs.existsSync(versionsPath)) {
      try {
        const versions = JSON.parse(fs.readFileSync(versionsPath, "utf8"));
        versions[newVersion] = manifest.minAppVersion || "1.0.0";
        fs.writeFileSync(versionsPath, JSON.stringify(versions, null, "\t") + "\n", "utf8");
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
    try {
      const { shell } = require("electron");
      shell.openExternal(clean);
    } catch (e) {
      window.open(clean, "_blank");
    }
  }

  openPathInOS(targetPath) {
    try {
      const { shell } = require("electron");
      shell.openPath(targetPath);
    } catch (e) {
      new Notice(this.t("cannotOpenFolder"));
    }
  }

  openPluginSettings(pluginId) {
    this.app.setting.open();
    setTimeout(() => {
      this.app.setting.openTabById(pluginId);
    }, 60);
  }

  resolveExportBaseDir() {
    let raw = (this.settings.exportDir || "~/Downloads").trim();
    if (raw.startsWith("~")) {
      raw = path.join(os.homedir(), raw.slice(1));
    }
    return raw;
  }

  exportReleaseBundle(pluginId) {
    const pluginDir = this.getPluginDir(pluginId);
    const manifest = this.readPluginManifest(pluginId);
    const version = manifest ? manifest.version : "0.0.0";
    const baseDir = this.resolveExportBaseDir();
    const bundleName = `${pluginId}-v${version}`;
    const outDir = path.join(baseDir, bundleName);

    const releaseFiles = ["main.js", "manifest.json", "styles.css"];
    const existing = releaseFiles.filter(f => fs.existsSync(path.join(pluginDir, f)));

    if (existing.length === 0) {
      new Notice(this.t("exportNone"));
      return;
    }

    fs.mkdirSync(baseDir, { recursive: true });

    if (this.settings.exportAsZip) {
      const zipPath = path.join(baseDir, `${bundleName}.zip`);
      try {
        if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
        execFileSync("zip", ["-j", zipPath, ...existing.map(f => path.join(pluginDir, f))], { stdio: "ignore" });
        new Notice(this.t("exportSaved", existing.length, `${bundleName}.zip`));
        this.openPathInOS(baseDir);
        return;
      } catch (e) {
        console.warn("[Nabz] zip export failed, falling back to folder:", e);
      }
    }

    fs.mkdirSync(outDir, { recursive: true });
    for (const file of existing) {
      fs.copyFileSync(path.join(pluginDir, file), path.join(outDir, file));
    }
    new Notice(this.t("exportSaved", existing.length, bundleName));
    this.openPathInOS(outDir);
  }

  resetPluginData(pluginId) {
    const dataPath = path.join(this.getPluginDir(pluginId), "data.json");
    if (!fs.existsSync(dataPath)) {
      new Notice(this.t("dataNotFound"));
      return;
    }
    const backupName = `data.backup.${Date.now()}.json`;
    fs.copyFileSync(dataPath, path.join(this.getBackupsRootDir(pluginId), backupName));
    fs.unlinkSync(dataPath);
    new Notice(this.t("dataResetDone"));
  }
}

// ======================================================
// مودال نصب پلاگین جدید از فایل ZIP
// ======================================================
class InstallNewPluginModal extends Modal {
  constructor(app, plugin, onInstalled) {
    super(app);
    this.plugin = plugin;
    this.onInstalled = onInstalled;
  }

  onOpen() {
    const { contentEl } = this;
    const t = (k, ...a) => this.plugin.t(k, ...a);
    this.modalEl.addClass("pdh-confirm-modal");
    contentEl.addClass(this.plugin.isRTL() ? "pdh-rtl" : "pdh-ltr");

    contentEl.createEl("h3", { text: t("installModalTitle") });

    const zone = contentEl.createDiv({ cls: "pdh-dropzone" });
    const iconEl = zone.createDiv({ cls: "pdh-drop-icon" });
    setIcon(iconEl, "package-plus");
    zone.createDiv({ cls: "pdh-drop-title", text: t("installDropTitle") });
    zone.createDiv({ cls: "pdh-drop-sub", text: t("installDropSub") });

    const fileInput = zone.createEl("input", {
      type: "file",
      cls: "pdh-hidden-input"
    });
    fileInput.accept = ".zip";

    zone.addEventListener("click", () => fileInput.click());

    const processZip = async (fileList) => {
      if (!fileList || fileList.length === 0) return;
      const file = fileList[0];
      try {
        const buf = Buffer.from(await file.arrayBuffer());
        const installedId = await this.plugin.installNewPluginFromZip(buf);
        if (installedId) {
          this.close();
          if (this.onInstalled) this.onInstalled(installedId);
        }
      } catch (e) {
        console.error("[Nabz] Install error:", e);
        new Notice(t("readExtractError", file.name, e.message));
      }
    };

    fileInput.addEventListener("change", () => processZip(fileInput.files));
    zone.addEventListener("dragover", (e) => { e.preventDefault(); zone.addClass("is-dragover"); });
    zone.addEventListener("dragleave", (e) => { e.preventDefault(); zone.removeClass("is-dragover"); });
    zone.addEventListener("drop", async (e) => {
      e.preventDefault();
      zone.removeClass("is-dragover");
      await processZip(e.dataTransfer.files);
    });
  }

  onClose() {
    this.contentEl.empty();
  }
}

// ======================================================
// مودال مشخصات و آمار دانلود پلاگین
// ======================================================
class PluginStatsModal extends Modal {
  constructor(app, plugin, pluginId) {
    super(app);
    this.plugin = plugin;
    this.pluginId = pluginId;
  }

  async onOpen() {
    const { contentEl } = this;
    const t = (k, ...a) => this.plugin.t(k, ...a);
    this.modalEl.addClass("pdh-modal");
    contentEl.addClass(this.plugin.isRTL() ? "pdh-rtl" : "pdh-ltr");

    const manifest = this.plugin.readPluginManifest(this.pluginId) || { id: this.pluginId, name: this.pluginId };
    const ghInfo = this.plugin.ghVersionCache[this.pluginId];
    const pluginDir = this.plugin.getPluginDir(this.pluginId);

    contentEl.createEl("h3", { text: t("infoModalTitle", manifest.name || this.pluginId) });

    const statsCard = contentEl.createDiv({ cls: "pdh-stats-card" });
    statsCard.setText(t("infoLoadingStats"));

    // جدول مشخصات فنی
    const grid = contentEl.createDiv({ cls: "pdh-specs-grid" });
    const addSpec = (label, val, isLtr = false) => {
      const row = grid.createDiv({ cls: "pdh-spec-row" });
      row.createSpan({ cls: "pdh-spec-label", text: label });
      row.createSpan({ cls: `pdh-spec-val ${isLtr ? "pdh-ltr-inline" : ""}`, text: val || "—" });
    };

    addSpec(t("infoAuthor"), manifest.author);
    addSpec(t("infoLocalVer"), `v${manifest.version || "?"}`, true);
    addSpec(t("infoMinApp"), manifest.minAppVersion || "—", true);
    addSpec(t("infoGhVer"), ghInfo && ghInfo.status === "ok" ? `v${ghInfo.version}` : "—", true);

    if (manifest.description) {
      const descBox = contentEl.createDiv({ cls: "pdh-spec-desc-box" });
      descBox.createDiv({ cls: "pdh-spec-label", text: t("infoDescription") });
      descBox.createDiv({ cls: "pdh-spec-desc-text", text: manifest.description });
    }

    // فایل‌های موجود در پوشه لوکال
    if (fs.existsSync(pluginDir)) {
      const filesBox = contentEl.createDiv({ cls: "pdh-spec-files-box" });
      filesBox.createDiv({ cls: "pdh-spec-label", text: t("infoLocalFiles") });
      const chips = filesBox.createDiv({ cls: "pdh-file-chips" });
      const entries = fs.readdirSync(pluginDir, { withFileTypes: true }).filter(e => e.isFile());
      for (const f of entries) {
        const stat = fs.statSync(path.join(pluginDir, f.name));
        const kb = (stat.size / 1024).toFixed(1);
        chips.createSpan({ cls: "pdh-file-chip", text: `${f.name} (${kb} KB)` });
      }
    }

    // دریافت آمار از گیت‌هاب رسمی ابسیدین
    const reg = await this.plugin.fetchCommunityRegistryData(this.pluginId);
    if (!contentEl.isConnected) return;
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

  onClose() {
    this.contentEl.empty();
  }
}

// ======================================================
// مودال هشدار و تغییر نام فایل غیراستاندارد
// ======================================================
class FileRenameConfirmModal extends Modal {
  constructor(app, plugin, originalName, suggestedName, onResolve) {
    super(app);
    this.plugin = plugin;
    this.originalName = originalName;
    this.suggestedName = suggestedName;
    this.onResolve = onResolve;
    this.resolved = false;
  }

  finish(result) {
    if (this.resolved) return;
    this.resolved = true;
    this.close();
    this.onResolve(result);
  }

  onOpen() {
    const { contentEl } = this;
    this.modalEl.addClass("pdh-confirm-modal");
    contentEl.addClass(this.plugin.isRTL() ? "pdh-rtl" : "pdh-ltr");

    contentEl.createEl("h3", { text: this.plugin.t("renameTitle") });

    const desc = contentEl.createDiv({ cls: "pdh-confirm-desc" });
    desc.createSpan({ text: this.plugin.t("renameDescBefore") });
    desc.createEl("code", { cls: "pdh-code-ltr", text: this.originalName });
    desc.createSpan({ text: this.plugin.t("renameDescAfter") });

    const inputRow = contentEl.createDiv({ cls: "pdh-rename-input-row" });
    inputRow.createSpan({ text: this.plugin.t("newNameLabel") });
    const nameInput = inputRow.createEl("input", {
      type: "text",
      cls: "pdh-input-ltr",
      value: this.suggestedName
    });

    const btns = contentEl.createDiv({ cls: "pdh-confirm-btns" });

    const renameBtn = btns.createEl("button", {
      cls: "mod-cta",
      text: this.plugin.t("saveAsNew", this.suggestedName)
    });
    nameInput.addEventListener("input", () => {
      const val = nameInput.value.trim() || this.originalName;
      renameBtn.setText(this.plugin.t("saveAsNew", val));
    });
    renameBtn.addEventListener("click", () => {
      const val = nameInput.value.trim();
      this.finish(val || this.originalName);
    });

    const keepBtn = btns.createEl("button", {
      text: this.plugin.t("keepOriginal", this.originalName)
    });
    keepBtn.addEventListener("click", () => {
      this.finish(this.originalName);
    });

    const skipBtn = btns.createEl("button", {
      cls: "is-danger-subtle",
      text: this.plugin.t("skipFile")
    });
    skipBtn.addEventListener("click", () => {
      this.finish(null);
    });
  }

  onClose() {
    this.contentEl.empty();
    if (!this.resolved) {
      this.resolved = true;
      this.onResolve(null);
    }
  }
}

// ======================================================
// مودال اصلی نبض
// ======================================================
class DevHubModal extends Modal {
  constructor(app, plugin) {
    super(app);
    this.plugin = plugin;
    this.showPinManager = false;
    this.showRepoEditor = false;
    this.showParityDetails = false;
    this.draftVersionParts = null;
    this.draftPluginId = null;
    this.isFetchingGh = false;
  }

  onOpen() {
    this.modalEl.addClass("pdh-modal");
    this.render();
    this.autoCheckGitHubIfNeeded();
  }

  onClose() {
    this.contentEl.empty();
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
    if (!this.plugin.getReleaseSourceUrl(activeId)) return;
    if (this.plugin.ghVersionCache[activeId]) return;

    this.isFetchingGh = true;
    this.render();
    await this.plugin.fetchGitHubVersion(activeId);
    this.isFetchingGh = false;
    if (this.contentEl.isConnected) {
      this.render();
    }
  }

  render() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.removeClass("pdh-rtl", "pdh-ltr");
    contentEl.addClass(this.plugin.isRTL() ? "pdh-rtl" : "pdh-ltr");

    const t = (k, ...a) => this.plugin.t(k, ...a);
    const pinned = this.plugin.settings.pinnedPlugins;
    let activeId = this.plugin.settings.activePluginId;

    if ((!activeId || !this.plugin.readPluginManifest(activeId)) && pinned.length > 0) {
      activeId = pinned[0];
      this.plugin.settings.activePluginId = activeId;
      this.plugin.saveSettings();
    }

    // --- هدر ---
    const header = contentEl.createDiv({ cls: "pdh-header" });
    header.createEl("h2", { text: t("appName") });

    const headerActions = header.createDiv({ cls: "pdh-header-actions" });

    const langBtn = headerActions.createEl("button", {
      cls: "pdh-btn-ghost pdh-lang-btn",
      text: this.plugin.isRTL() ? "EN" : "فا"
    });
    langBtn.setAttr("aria-label", "Switch Language / تغییر زبان");
    langBtn.addEventListener("click", async () => {
      this.plugin.settings.language = this.plugin.isRTL() ? "en" : "fa";
      await this.plugin.saveSettings();
      this.render();
    });

    const installNewBtn = headerActions.createEl("button", {
      cls: "pdh-btn-ghost",
      text: t("installNewPluginBtn")
    });
    installNewBtn.addEventListener("click", () => {
      new InstallNewPluginModal(this.app, this.plugin, (newId) => {
        this.draftPluginId = null;
        this.render();
        this.autoCheckGitHubIfNeeded();
      }).open();
    });

    const pinToggleBtn = headerActions.createEl("button", {
      cls: "pdh-btn-ghost",
      text: this.showPinManager ? t("closePluginList") : t("managePlugins")
    });
    pinToggleBtn.addEventListener("click", () => {
      this.showPinManager = !this.showPinManager;
      this.render();
    });

    if (this.showPinManager || pinned.length === 0) {
      this.renderPinManager(contentEl);
      if (pinned.length === 0) return;
    }

    // --- تب‌های پلاگین‌های پین‌شده ---
    const tabsEl = contentEl.createDiv({ cls: "pdh-tabs" });
    for (const id of pinned) {
      const m = this.plugin.readPluginManifest(id);
      if (!m) continue;
      const tab = tabsEl.createEl("button", {
        cls: `pdh-tab ${id === activeId ? "is-active" : ""}`,
        text: m.name
      });
      tab.createSpan({ cls: "pdh-tab-ver", text: `v${m.version}` });
      tab.addEventListener("click", async () => {
        this.plugin.settings.activePluginId = id;
        this.showRepoEditor = false;
        this.showParityDetails = false;
        this.draftPluginId = null;
        this.draftVersionParts = null;
        await this.plugin.saveSettings();
        this.render();
        this.autoCheckGitHubIfNeeded();
      });
    }

    if (!activeId) return;
    const manifest = this.plugin.readPluginManifest(activeId);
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

    // --- نوار اطلاعات و کنترل دستی نسخه ---
    const infoBar = contentEl.createDiv({ cls: "pdh-info-bar" });
    const meta = infoBar.createDiv({ cls: "pdh-meta" });
    meta.createSpan({ cls: "pdh-plugin-id", text: manifest.id });
    if (activeId === this.plugin.manifest.id) {
      meta.createSpan({ cls: "pdh-self-tag", text: t("selfTag") });
    }

    const versionControl = infoBar.createDiv({ cls: "pdh-ver-control" });
    const labels = ["Major", "Minor", "Patch"];

    this.draftVersionParts.forEach((num, idx) => {
      const seg = versionControl.createDiv({ cls: "pdh-ver-seg" });
      seg.setAttr("aria-label", labels[idx]);

      const minusBtn = seg.createEl("button", { cls: "pdh-ver-step", text: "−" });
      minusBtn.addEventListener("click", () => {
        if (this.draftVersionParts[idx] > 0) {
          this.draftVersionParts[idx] -= 1;
          this.render();
        }
      });

      seg.createSpan({ cls: "pdh-ver-num", text: String(num) });

      const plusBtn = seg.createEl("button", { cls: "pdh-ver-step", text: "+" });
      plusBtn.addEventListener("click", () => {
        this.draftVersionParts[idx] += 1;
        this.render();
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
    saveVerBtn.addEventListener("click", () => {
      if (this.plugin.saveVersion(activeId, draftStr)) {
        this.render();
      }
    });

    // --- نوار لینک گیت‌هاب، نسخه آنلاین و تطابق Repo با Release ---
    const ghUrl = this.plugin.getGitHubUrl(activeId);
    const manualReleaseUrl = this.plugin.normalizeUrl(this.plugin.settings.customReleaseUrls[activeId] || "");
    const communityUrl = this.plugin.getCommunityUrl(activeId);
    const ghInfo = this.plugin.ghVersionCache[activeId];

    const repoBar = contentEl.createDiv({ cls: "pdh-repo-bar" });
    const ghIcon = repoBar.createSpan({ cls: "pdh-btn-icon" });
    setIcon(ghIcon, "github");

    const displayUrl = ghUrl || manualReleaseUrl;
    if (displayUrl) {
      const link = repoBar.createEl("span", {
        cls: "pdh-repo-link",
        text: this.plugin.formatDisplayUrl(displayUrl)
      });
      link.setAttr("aria-label", displayUrl);
      link.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.plugin.openExternal(displayUrl);
      });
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
        this.plugin.openExternal(ghInfo.url || displayUrl);
      });

      // نشانگر تطابق Repo و Release
      if (ghInfo.parity && ghInfo.parity.hasRelease) {
        const pBadge = repoBar.createEl("span", {
          cls: `pdh-gh-badge ${ghInfo.parity.allOk ? "is-synced" : "is-diff"}`,
          text: ghInfo.parity.allOk ? "Repo=Rel ✓" : "Repo≠Rel !"
        });
        pBadge.addEventListener("click", () => {
          this.showParityDetails = !this.showParityDetails;
          this.render();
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
      this.render();
      const res = await this.plugin.fetchGitHubVersion(activeId);
      this.isFetchingGh = false;
      if (res.status === "ok") {
        new Notice(t("ghVersionNotice", res.version, res.source));
      } else {
        new Notice(`⚠️ ${res.error}`);
      }
      this.render();
    });

    const editRepoBtn = repoBar.createEl("button", {
      cls: "pdh-btn-sm",
      text: this.showRepoEditor ? t("close") : t("editLink")
    });
    editRepoBtn.addEventListener("click", () => {
      this.showRepoEditor = !this.showRepoEditor;
      this.render();
    });

    // کارت جزئیات تطابق Repo و Release
    if (ghInfo && ghInfo.status === "ok" && ghInfo.parity && (this.showParityDetails || !ghInfo.parity.allOk)) {
      this.renderParityBox(contentEl, ghInfo.parity);
    }

    // ویرایشگر لینک‌ها (Repo + Release + Obsidian Community)
    if (this.showRepoEditor) {
      const repoBox = contentEl.createDiv({ cls: "pdh-repo-editor-box" });

      const makeUrlRow = (label, placeholder, val) => {
        const row = repoBox.createDiv({ cls: "pdh-repo-row" });
        row.createSpan({ cls: "pdh-repo-label", text: label });
        const inp = row.createEl("input", {
          type: "text",
          cls: "pdh-input-ltr",
          placeholder,
          value: this.plugin.formatDisplayUrl(val)
        });
        inp.addEventListener("focus", () => inp.select());
        const clr = row.createEl("button", { cls: "pdh-btn-sm", text: "✕" });
        clr.setAttr("aria-label", t("clear"));
        clr.addEventListener("click", () => { inp.value = ""; inp.focus(); });
        return inp;
      };

      const repoInput = makeUrlRow(t("repoUrlLabel"), t("repoPlaceholder"), ghUrl);
      const relInput = makeUrlRow(t("releaseUrlLabel"), t("releasePlaceholder"), manualReleaseUrl);
      const commInput = makeUrlRow(t("communityUrlLabel"), t("communityPlaceholder"), communityUrl);

      const saveRow = repoBox.createDiv({ cls: "pdh-repo-save-row" });
      const saveBtn = saveRow.createEl("button", { cls: "mod-cta", text: t("saveAndCheckGh") });
      saveBtn.addEventListener("click", async () => {
        const cleanRepo = this.plugin.normalizeUrl(repoInput.value);
        const cleanRel = this.plugin.normalizeUrl(relInput.value);
        const cleanComm = this.plugin.normalizeUrl(commInput.value);
        this.plugin.settings.customRepos[activeId] = cleanRepo;
        this.plugin.settings.customReleaseUrls[activeId] = cleanRel;
        this.plugin.settings.customCommunityUrls[activeId] = cleanComm;
        delete this.plugin.ghVersionCache[activeId];
        await this.plugin.saveSettings();
        this.showRepoEditor = false;
        new Notice(t("linksSaved"));
        if (cleanRepo || cleanRel) {
          this.isFetchingGh = true;
          this.render();
          await this.plugin.fetchGitHubVersion(activeId);
          this.isFetchingGh = false;
        }
        this.render();
      });
    }

    // --- ناحیه Drag & Drop ---
    this.renderDropzone(contentEl, activeId);

    // --- گزینه‌های سریع (تیک‌ها) ---
    const checksRow = contentEl.createDiv({ cls: "pdh-checks-row" });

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

    // --- دکمه‌های ابزاری ---
    const actionsGrid = contentEl.createDiv({ cls: "pdh-actions-grid" });

    this.addActionBtn(actionsGrid, "refresh-cw", t("btnReload"), "is-primary", async () => {
      const isSelf = activeId === this.plugin.manifest.id;
      if (isSelf) this.close();
      await this.plugin.reloadPlugin(activeId);
      if (!isSelf) this.render();
    });

    this.addActionBtn(actionsGrid, "settings", t("btnSettings"), "", () => {
      this.close();
      this.plugin.openPluginSettings(activeId);
    });

    this.addActionBtn(actionsGrid, "folder-open", t("btnFolder"), "", () => {
      this.plugin.openPathInOS(this.plugin.getPluginDir(activeId));
    });

    this.addActionBtn(actionsGrid, "globe", t("btnCommunity"), "", () => {
      this.plugin.openExternal(communityUrl);
    });

    this.addActionBtn(actionsGrid, "bar-chart-2", t("btnPluginInfo"), "", () => {
      new PluginStatsModal(this.app, this.plugin, activeId).open();
    });

    this.addActionBtn(actionsGrid, "tag", t("btnNewRelease"), "", () => {
      if (ghUrl) {
        this.plugin.openExternal(`${ghUrl}/releases/new?tag=${manifest.version}`);
      } else {
        this.showRepoEditor = true;
        this.render();
      }
    });

    this.addActionBtn(actionsGrid, "package", t("btnExportRelease"), "", () => {
      this.plugin.exportReleaseBundle(activeId);
    });

    this.addActionBtn(actionsGrid, "file-json", t("btnEditData"), "", () => {
      new DataJsonModal(this.app, this.plugin, activeId).open();
    });

    this.addActionBtn(actionsGrid, "archive", t("btnManualBackup"), "", () => {
      const name = this.plugin.createBackup(activeId, "manual");
      if (name) {
        new Notice(t("manualBackupSaved"));
        this.render();
      }
    });

    this.addActionBtn(actionsGrid, "trash-2", t("btnResetData"), "is-danger-subtle", () => {
      this.plugin.resetPluginData(activeId);
      this.render();
    });

    // --- تاریخچه بکاپ‌ها و بازگردانی ---
    this.renderBackupsSection(contentEl, activeId);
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
    const box = container.createDiv({ cls: "pdh-pin-box" });
    box.createEl("div", { cls: "pdh-section-title", text: t("selectPluginsTitle") });

    const searchInput = box.createEl("input", {
      type: "text",
      cls: "pdh-search-input",
      placeholder: t("searchPlaceholder")
    });

    const listEl = box.createDiv({ cls: "pdh-pin-list" });
    const allPlugins = this.plugin.getAllInstalledPlugins();

    const drawList = (filter = "") => {
      listEl.empty();
      const q = filter.toLowerCase().trim();
      const filtered = allPlugins.filter(p =>
        !q || (p.name || "").toLowerCase().includes(q) || (p.id || "").toLowerCase().includes(q)
      );

      for (const p of filtered) {
        const isPinned = this.plugin.settings.pinnedPlugins.includes(p.id);
        const item = listEl.createDiv({ cls: `pdh-pin-item ${isPinned ? "is-pinned" : ""}` });

        const info = item.createDiv({ cls: "pdh-pin-info" });
        const nameRow = info.createDiv({ cls: "pdh-pin-name-row" });
        nameRow.createSpan({ cls: "pdh-pin-name", text: p.name || p.id });
        if (p.id === this.plugin.manifest.id) {
          nameRow.createSpan({ cls: "pdh-self-tag", text: t("selfTag") });
        }
        info.createSpan({ cls: "pdh-pin-id", text: `${p.id} • v${p.version}` });

        const toggleBtn = item.createEl("button", {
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
          }
          await this.plugin.saveSettings();
          this.render();
          this.autoCheckGitHubIfNeeded();
        });
      }
    };

    searchInput.addEventListener("input", () => drawList(searchInput.value));
    drawList();
  }

  renderDropzone(container, pluginId) {
    const t = (k, ...a) => this.plugin.t(k, ...a);
    const zone = container.createDiv({ cls: "pdh-dropzone" });
    const iconEl = zone.createDiv({ cls: "pdh-drop-icon" });
    setIcon(iconEl, "upload-cloud");
    zone.createDiv({ cls: "pdh-drop-title", text: t("dropTitle") });
    zone.createDiv({ cls: "pdh-drop-sub", text: t("dropSub") });

    const fileInput = zone.createEl("input", {
      type: "file",
      cls: "pdh-hidden-input"
    });
    fileInput.multiple = true;

    zone.addEventListener("click", () => fileInput.click());

    const handleFiles = async (fileList) => {
      if (!fileList || fileList.length === 0) return;

      const incomingFiles = [];
      for (const file of Array.from(fileList)) {
        try {
          const arrayBuffer = await file.arrayBuffer();
          const buffer = Buffer.from(arrayBuffer);
          if (file.name.toLowerCase().endsWith(".zip")) {
            const extracted = this.plugin.extractZipFiles(buffer);
            incomingFiles.push(...extracted);
          } else {
            incomingFiles.push({ name: file.name, buffer });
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
          filesToWrite.push({ targetName: item.name, buffer: item.buffer });
        } else {
          const chosenName = await this.plugin.askFileRename(item.name);
          if (chosenName) {
            filesToWrite.push({ targetName: chosenName, buffer: item.buffer });
          }
        }
      }

      if (filesToWrite.length === 0) return;

      if (this.plugin.settings.autoBackupOnDrop) {
        this.plugin.createBackup(pluginId);
      }

      const targetDir = this.plugin.getPluginDir(pluginId);
      const copied = [];

      for (const f of filesToWrite) {
        try {
          fs.writeFileSync(path.join(targetDir, f.targetName), f.buffer);
          copied.push(f.targetName);
        } catch (err) {
          console.error("[Nabz] Write error:", err);
          new Notice(t("writeError", f.targetName));
        }
      }

      if (copied.length > 0) {
        this.draftPluginId = null;
        new Notice(t("replacedNotice", copied.join(", ")));
        if (this.plugin.settings.autoReloadOnDrop) {
          const isSelf = pluginId === this.plugin.manifest.id;
          if (isSelf) this.close();
          await this.plugin.reloadPlugin(pluginId);
          if (!isSelf) this.render();
        } else {
          this.plugin.renderStatusBar();
          this.render();
        }
      }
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

  renderBackupsSection(container, pluginId) {
    const t = (k, ...a) => this.plugin.t(k, ...a);
    const backups = this.plugin.listBackups(pluginId);
    const section = container.createDiv({ cls: "pdh-backups-section" });

    const header = section.createDiv({ cls: "pdh-backups-header" });
    header.createSpan({ cls: "pdh-section-title", text: t("backupsTitle", backups.length) });

    if (backups.length > 0) {
      const quickRollback = header.createEl("button", {
        cls: "pdh-btn-sm pdh-rollback-btn",
        text: t("quickRollback")
      });
      quickRollback.addEventListener("click", async () => {
        const isSelf = pluginId === this.plugin.manifest.id;
        if (isSelf) this.close();
        await this.plugin.restoreBackup(pluginId, backups[0].name);
        if (!isSelf) {
          this.draftPluginId = null;
          this.render();
        }
      });
    }

    if (backups.length === 0) {
      section.createDiv({ cls: "pdh-empty-sm", text: t("noBackups") });
      return;
    }

    const list = section.createDiv({ cls: "pdh-backups-list" });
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
        if (isSelf) this.close();
        await this.plugin.restoreBackup(pluginId, b.name);
        if (!isSelf) {
          this.draftPluginId = null;
          this.render();
        }
      });

      const delBtn = btns.createEl("button", { cls: "pdh-btn-sm is-danger-subtle", text: t("delete") });
      delBtn.addEventListener("click", () => {
        this.plugin.deleteBackup(pluginId, b.name);
        this.render();
      });
    }
  }
}

class DataJsonModal extends Modal {
  constructor(app, plugin, pluginId) {
    super(app);
    this.plugin = plugin;
    this.pluginId = pluginId;
  }

  onOpen() {
    const { contentEl } = this;
    const t = (k, ...a) => this.plugin.t(k, ...a);
    this.modalEl.addClass("pdh-modal");
    contentEl.addClass(this.plugin.isRTL() ? "pdh-rtl" : "pdh-ltr");

    const dataPath = path.join(this.plugin.getPluginDir(this.pluginId), "data.json");
    let rawContent = "{}";

    if (fs.existsSync(dataPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(dataPath, "utf8"));
        rawContent = JSON.stringify(parsed, null, 2);
      } catch (e) {
        rawContent = fs.readFileSync(dataPath, "utf8");
      }
    }

    contentEl.createEl("h3", { text: t("dataModalTitle", this.pluginId) });

    const textarea = contentEl.createEl("textarea", {
      cls: "pdh-json-editor",
      text: rawContent
    });
    textarea.value = rawContent;

    const footer = contentEl.createDiv({ cls: "pdh-json-footer" });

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
        fs.writeFileSync(dataPath, JSON.stringify(parsed, null, 2) + "\n", "utf8");
        new Notice(t("dataSaved"));
        this.close();
        await this.plugin.reloadPlugin(this.pluginId);
      } catch (e) {
        new Notice(t("jsonError", e.message));
      }
    });
  }

  onClose() {
    this.contentEl.empty();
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
          this.display();
        }));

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

    new Setting(containerEl)
      .setName(t("setAutoGhName"))
      .setDesc(t("setAutoGhDesc"))
      .addToggle(toggle => toggle
        .setValue(this.plugin.settings.autoCheckGitHubOnOpen)
        .onChange(async (value) => {
          this.plugin.settings.autoCheckGitHubOnOpen = value;
          await this.plugin.saveSettings();
        }));

    containerEl.createEl("h3", { cls: "pdh-settings-heading", text: t("secWorkflow") });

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

    new Setting(containerEl)
      .setName(t("setOpenBackupsName"))
      .setDesc(t("setOpenBackupsDesc"))
      .addButton(btn => btn
        .setButtonText(t("btnOpenBackupsFolder"))
        .onClick(() => {
          this.plugin.openPathInOS(this.plugin.getAllBackupsBaseDir());
        }))
      .addButton(btn => btn
        .setButtonText(t("btnClearAllBackups"))
        .setWarning()
        .onClick(() => {
          this.plugin.clearAllBackups();
        }));

    containerEl.createEl("h3", { cls: "pdh-settings-heading", text: t("secExport") });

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
  }
}

module.exports = NabzDevHub;
