# نبض | Nabz Dev Hub

**A bilingual desktop workspace for plugin development and maintenance.**  
**یک میزکار دوزبانه برای توسعه، به‌روزرسانی و نگهداری پلاگین‌ها**

[فارسی](#راهنمای-فارسی) · [English](#english-guide)

---

## What is Nabz?

Nabz helps plugin developers manage the repetitive parts of their workflow from one place. Pin the plugins you are working on, replace files by dragging them into the app, check versions on GitHub, adjust semantic versions, create local backups, roll back to a previous copy, and prepare release files.

Nabz supports desktop and mobile workflows for plugin management. The **Source Project Builder** is desktop-only because it runs Node.js and npm commands and accesses local source folders.

### Features at a glance

- **Multi-plugin workspace:** pin the installed plugins you are currently developing and switch between them.
- **Drag & Drop updates:** drop individual files or a ZIP archive to replace files in the selected plugin.
- **ZIP extraction:** inspect and extract nested project trees, with path-traversal protection.
- **Source project builder (desktop):** detect ZIP archives containing `package.json`, install dependencies, optionally run tests, build the plugin, and install the generated files.
- **Local source workflow (desktop):** build directly from a source folder, remember its location, and rebuild/reinstall from the plugin editor.
- **Live build log:** follow install, test, build, and deployment output; cancel a running build, copy its log, or open the source folder.
- **Node/npm discovery (macOS):** add common Homebrew, NVM, Volta, and fnm locations to the build environment.
- **GitHub version checker:** check the latest GitHub Release, tag, or repository manifest and compare it with the installed version.
- **Semantic version stepper:** adjust Major, Minor, and Patch independently.
- **Automatic and manual backups:** keep recoverable copies before updates or whenever you choose.
- **Rollback:** restore any saved backup or quickly return to the newest backup.
- **Quick reload:** reload a plugin without restarting the application.
- **Release export:** prepare the standard plugin files in a folder or ZIP archive.
- **Data editor:** inspect and edit a plugin's `data.json`, format JSON, save, and reload.
- **Bilingual interface:** switch between Persian (RTL) and English (LTR).

---

## Installation

### Option 1 — Install from a release

When a packaged release is available:

1. Open the [Releases page](https://github.com/singhaf9270/nabz-dev-hub/releases).
2. Download the release ZIP or the provided plugin files.
3. If you downloaded a ZIP, extract it.
4. Copy the Nabz plugin folder into your vault's plugin directory:
   `<Vault>/.obsidian/plugins/nabz-dev-hub/`
5. Make sure the folder contains at least:
   - `main.js`
   - `manifest.json`
   - `styles.css`
6. Open the application, go to **Settings → Community plugins**, and enable **Nabz**.

### Option 2 — Install manually from the repository

1. Open the [repository](https://github.com/singhaf9270/nabz-dev-hub).
2. Download the repository source using **Code → Download ZIP**.
3. Extract the archive.
4. Copy `main.js`, `manifest.json`, and `styles.css` into:
   `<Vault>/.obsidian/plugins/nabz-dev-hub/`
5. Enable Nabz from **Settings → Community plugins**.

> **Note:** plugin management remains available on supported mobile workflows. Source-project building and local-folder selection require the desktop app; dropping a source ZIP on mobile displays guidance instead.

---

## First launch

After enabling Nabz, you can open it in either of these ways:

- Click the **wrench icon** in the left ribbon.
- Open the command palette and run **Open Nabz / باز کردن نبض**.

On first launch, the plugin list may be empty.

1. Click **Manage Plugins** (or **انتخاب / مدیریت پلاگین‌ها**).
2. Search by plugin name or plugin ID.
3. Click **Pin** to add a plugin to your workspace.
4. Repeat for other plugins you are developing.
5. Select a plugin tab to make it active.

Only installed plugins are listed. Pinning a plugin does not install it or change its files; it simply adds it to the Nabz workspace.

---

## Main workspace

### 1. Plugin tabs

Each pinned plugin appears as a tab showing its name and installed version. Select a tab to switch the active plugin.

### 2. Version stepper

The version control contains three independent parts:

- **Major** — the first number, for incompatible or breaking changes.
- **Minor** — the second number, for backward-compatible features.
- **Patch** — the third number, for backward-compatible fixes.

Use **+** and **−** to adjust each part. Click **Save** to write the new version into the selected plugin's `manifest.json`.

If the plugin has a `versions.json` file, Nabz also adds or updates the matching version entry using the plugin's `minAppVersion`.

Example: `1.4.2` → increase Patch → `1.4.3`.

> The stepper changes the local manifest. It does not create a Git commit, tag, or GitHub release automatically.

### 3. GitHub version checker

Nabz can compare the installed version with a version published on GitHub.

To configure a source:

1. Select the plugin.
2. Click **Edit Link**.
3. Enter the repository URL in **Repo URL**.
4. Optionally enter a more specific source in **Release URL**.
5. Click **Save & Check GitHub Version**.

Supported source formats include:

- A repository URL, such as `https://github.com/owner/repository`
- A specific release tag URL, such as `https://github.com/owner/repository/releases/tag/1.2.0`
- A direct URL to a `manifest.json` file

When a repository URL is used, Nabz checks for a latest GitHub Release first, then repository tags, and finally the `manifest.json` on the `main` or `master` branch. A direct manifest URL is read as a version source.

The version badge indicates whether the online version matches the installed version. Click the refresh icon to check again. Click the version/source badge to open its source page.

**Automatic checking:** when enabled, Nabz checks the configured source when its workspace opens or when you switch plugin tabs.

**Note:** the checker reads version information. It does not download or install updates automatically.

### 4. Drag & Drop updates

The drop zone accepts individual files and ZIP archives.

1. Select the plugin you want to update.
2. Drag the new files into the drop zone, or click the zone to browse for files.
3. If a filename is not one of the recognized standard names, Nabz can ask whether to rename it, keep its original name, or skip it.
4. If automatic backup is enabled, Nabz saves a backup before replacing files.
5. The selected files are copied into the plugin folder.
6. If automatic reload is enabled, Nabz reloads the plugin after replacement.

Recognized filenames:

| File | Purpose |
| --- | --- |
| `main.js` | Plugin code |
| `styles.css` | Plugin styles |
| `manifest.json` | Plugin metadata and version |
| `versions.json` | Supported application-version map |
| `data.json` | Plugin data/settings |

For other filenames, the rename dialog suggests a standard name based on the file extension. Review the suggested name before confirming.

**ZIP behavior:** Nabz can inspect the complete nested archive tree. Release archives containing ready-to-install plugin files can still be processed directly. If an archive contains a source project (for example, `package.json` and source files but no ready-built `main.js`), the desktop Source Project Builder can install dependencies and build it before installation. ZIP paths are validated to block unsafe traversal paths.

### 5. Source project builder (desktop)

Nabz can turn a plugin source project into an installable plugin without requiring you to build it manually first.

**Build automatically from a ZIP**

1. Open **+ Install Plugin** or use the drop zone of an active plugin.
2. Drop a source ZIP containing `package.json` and source files. A source project is detected when it does not already contain a ready-built `main.js`.
3. Nabz extracts the complete folder tree (including directories such as `src/` and files such as `tsconfig.json` and `esbuild.config.mjs`) into the configured build workspace.
4. On desktop, Nabz runs `npm install`, optionally `npm test`, and `npm run build`.
5. The generated `main.js`, `manifest.json`, and `styles.css` are installed or used to replace the selected plugin, which is then activated/reloaded as appropriate.

**Build from a local source folder**

In **+ Install Plugin**, choose or enter a local source-folder path to build and install it directly. Nabz remembers the source path for installed plugins. In **Editor & Files**, use **Build & Reinstall** to repeat the workflow or **Source Folder** to open the project in your file manager/editor.

**Live build log**

The build panel shows the current step and live terminal output. You can cancel a running build, copy the log, or open the source folder. The panel is responsive; mobile users receive a desktop-only guidance message for source builds.

**macOS Node/npm discovery**

Electron apps may not inherit the same shell `PATH` as Terminal. Nabz checks common locations such as `/opt/homebrew/bin`, `/usr/local/bin`, NVM version directories, `~/.volta/bin`, and `~/.fnm`. You can also specify custom Node/npm paths in settings and use **Test Node & npm** to verify the environment.

### 6. Backup and rollback

Nabz stores backups separately for each plugin inside its own data directory.

A backup can include:

- `main.js`
- `styles.css`
- `manifest.json`
- `versions.json`
- `data.json` only when **Include data.json in backups** is enabled

Backups are created in these situations:

- Before a Drag & Drop replacement when **Auto-backup before replacing** is enabled.
- When you click **Manual Backup**.
- Before a restore only if you create a manual backup yourself; restoring copies the selected snapshot over the current files.

To restore a backup:

1. Find it in the **Backups** section.
2. Click **Restore**.
3. Nabz copies the saved files back to the plugin folder.
4. If automatic reload is enabled, the plugin is reloaded.

Use **Rollback to Latest Backup** to restore the newest saved snapshot in one step. Use **Delete** to remove an individual backup.

The maximum number of backups per plugin is configurable. When the limit is exceeded, older snapshots are removed automatically. Set a higher limit if you need to retain more history.

> **Good practice:** before restoring or deleting backups, consider making a manual backup of the current working state.

### 7. Action buttons

| Action | What it does |
| --- | --- |
| **Reload Plugin** | Disables and enables the selected plugin to reload it. |
| **Plugin Settings** | Opens the selected plugin's settings tab. |
| **Open Folder** | Opens the selected plugin's local folder. |
| **New Release** | Opens the repository's GitHub new-release page, prefilled with the local version as the tag when a repository is configured. |
| **Export Release** | Copies the release files to the configured export location, as a folder or ZIP. |
| **Edit data.json** | Opens the JSON editor for the selected plugin. |
| **Manual Backup** | Creates a backup snapshot immediately. |
| **Reset data.json** | Saves the current file as a dated, restorable backup shown in the Backups section, removes the active `data.json`, and reloads the plugin. |

### 8. Exporting a release bundle

Use **Export Release** to prepare files for publishing.

By default, Nabz exports to `~/Downloads`. The output is named using the plugin ID and version, for example:

- Folder: `plugin-id-v1.2.3/`
- ZIP: `plugin-id-v1.2.3.zip`

The export includes the available standard release files:

- `main.js`
- `manifest.json`
- `styles.css`

To change the export location or ZIP behavior, open **Settings → Nabz** and adjust the **Release Export** options.

Exporting only prepares files locally. To publish a release, upload the bundle to your repository's GitHub Releases page.

---

## Settings

Open **Settings → Nabz** to configure the following options.

### General & Interface

| Setting | Description |
| --- | --- |
| Interface Language | Switch between English and Persian. |
| Show in Status Bar | Show the active plugin name and version in the status bar. |
| Status Bar Quick Reload Button | Show a reload icon beside the active plugin in the status bar. |
| Auto-check GitHub version | Check the configured online version when opening Nabz or switching tabs. |

### Workflow & Drag & Drop

| Setting | Description |
| --- | --- |
| Warn on non-standard filenames | Ask how to handle filenames that are not recognized standard plugin files. |
| Auto-backup before replacing | Create a snapshot before replacing files. |
| Auto-reload after drop or restore | Reload the selected plugin after a file replacement or restore. |

The main workspace also has quick checkboxes for automatic backup and automatic reload.

### Source Build & Automation (desktop)

| Setting | Description |
| --- | --- |
| Auto-build source ZIPs | Enable or disable automatic building when a source-project ZIP is detected. |
| Build/extraction directory | Choose the workspace used to extract and build source archives; the default is `~/Nabz-Builds`. |
| Keep source after build | Retain extracted source projects for editing in VS Code and faster rebuilds. |
| Run `npm test` before install | Optionally run the project's test script before building/installing. |
| Custom Node/npm paths | Override the discovered Node.js and npm executables. |
| Test Node & npm | Check that the configured build environment is available and display detected versions. |

### Backups & Rollback

| Setting | Description |
| --- | --- |
| Max backups per plugin | Keep between 1 and 30 snapshots per plugin. |
| Include data.json in backups | Include the plugin's data/settings file in normal snapshots. |
| Open Backups Folder | Open the directory where Nabz stores snapshots. |
| Clear All Backups | Delete all snapshots managed by Nabz. |

**Clear All Backups is destructive.** Make sure you no longer need the stored snapshots before using it.

### Release Export

| Setting | Description |
| --- | --- |
| Default Release Export Path | Choose the folder used for exported release bundles. Supports `~` for the home directory. |
| Export Release as ZIP | Export the bundle as a ZIP archive instead of a folder. |

---

## Commands and status bar

Nabz registers these commands:

- **Open Nabz / باز کردن نبض** — open the developer workspace.
- **Quick Reload Active Plugin / ریلود سریع پلاگین فعال** — reload the currently selected plugin.

If the status bar is enabled, it displays the active plugin name and version. Clicking the label opens Nabz; the adjacent refresh icon reloads the active plugin.

---

## Troubleshooting

**A plugin does not appear in the plugin picker**

- Confirm that it is installed and enabled.
- Check that its plugin folder contains a valid `manifest.json` with an `id`.

**GitHub version cannot be found**

- Check that the repository URL is correct and public.
- Confirm that the repository contains a release, tag, or a `manifest.json` on `main` or `master`.
- For a private or non-standard source, use a direct manifest URL if it is accessible without authentication.
- Use the refresh button to retry.

**A source ZIP does not build**

- Confirm that it contains a valid `package.json` and a build script named `build`.
- Check that Node.js and npm are installed; use **Test Node & npm** in Nabz settings.
- Review the live build log for dependency, test, or build errors.
- Source builds require the desktop app.

**A ready-to-install ZIP does not update the plugin**

- Confirm that the archive contains `main.js` and `manifest.json` at its root or within a single enclosing folder.
- Make sure the archive is a valid ZIP.

**The plugin does not reflect replaced files**

- Enable **Auto-reload after drop or restore**, or click **Reload Plugin** manually.
- If you replaced Nabz itself, the workspace closes before the reload so the plugin can safely reload.

**Export as ZIP fails**

- Switch off **Export Release as ZIP** and export as a folder, or check that the desktop environment provides the `zip` command.

**A backup is missing**

- Check the configured backup storage folder.
- Remember that automatic pruning removes snapshots older than the configured maximum.
- `data.json` is excluded from normal snapshots unless its setting is enabled.

---

## Compatibility and notes

- **Platform:** desktop and mobile plugin-management workflows; source-project building is desktop-only.

- **Minimum application version:** 1.5.0.
- **Network:** GitHub version checks require an internet connection.
- **Local access:** file replacement, backups, restore, and export operate on local plugin folders.
- Nabz does not automatically install GitHub updates or publish releases.
- Keep a separate copy of important work; backups are stored locally and are not a cloud backup.

## Development

The repository contains the runtime files:

- `main.js` — plugin logic and UI
- `manifest.json` — plugin metadata
- `styles.css` — interface styling

To test changes, update the corresponding files in the local plugin folder and reload the plugin.

## License

See the repository's license information.

---

# راهنمای فارسی

## نبض چیست؟

نبض یک میزکار دوزبانه برای توسعه‌دهندگان پلاگین است. با آن می‌توانی پلاگین‌های در حال توسعه را مدیریت کنی، فایل‌ها را جایگزین کنی، نسخه GitHub را بررسی کنی، بکاپ بگیری و به نسخه قبلی برگردی. مدیریت پلاگین در گردش‌کارهای پشتیبانی‌شده دسکتاپ و موبایل در دسترس است؛ اما ساخت پروژه سورس به Node.js، npm و دسترسی به پوشه‌های محلی نیاز دارد و فقط در دسکتاپ انجام می‌شود.

## نصب

1. فایل‌های پلاگین را از بخش [Releases](https://github.com/singhaf9270/nabz-dev-hub/releases) دریافت کن؛ اگر هنوز بسته انتشار آماده‌ای وجود ندارد، از **Code → Download ZIP** در مخزن استفاده کن.
2. فایل ZIP را استخراج کن.
3. پوشه‌ای با نام `nabz-dev-hub` در مسیر زیر بساز:
   `<Vault>/.obsidian/plugins/nabz-dev-hub/`
4. فایل‌های `main.js`، `manifest.json` و `styles.css` را داخل آن قرار بده.
5. برنامه را باز کن و از مسیر **Settings → Community plugins** پلاگین نبض را فعال کن.

## اجرای نبض و افزودن پلاگین‌ها

برای باز کردن نبض، روی آیکون آچار در نوار کناری کلیک کن یا از Command Palette دستور **Open Nabz** را اجرا کن.

در اولین اجرا:

1. روی **Manage Plugins** بزن.
2. نام یا شناسه پلاگین موردنظرت را جستجو کن.
3. با دکمه **Pin** آن را به فهرست اضافه کن.
4. برای هر پلاگین دیگری که توسعه می‌دهی همین کار را تکرار کن.
5. با انتخاب تب هر پلاگین، آن را به‌عنوان پلاگین فعال انتخاب کن.

این فهرست فقط پلاگین‌های نصب‌شده را نشان می‌دهد؛ Pin کردن به معنی نصب پلاگین نیست.

## به‌روزرسانی فایل‌ها با Drag & Drop

1. ابتدا تب پلاگین موردنظر را انتخاب کن.
2. فایل‌های جدید یا فایل ZIP را داخل کادر مشخص‌شده بکش و رها کن. با کلیک روی کادر نیز می‌توانی فایل‌ها را انتخاب کنی.
3. اگر نام فایل استاندارد نباشد، پنجره‌ای باز می‌شود تا نام پیشنهادی را تأیید کنی، نام اصلی را نگه داری یا فایل را رد کنی.
4. در صورت فعال بودن بکاپ خودکار، قبل از جایگزینی فایل‌ها یک نسخه پشتیبان ذخیره می‌شود.
5. فایل‌های انتخاب‌شده در پوشه پلاگین جایگزین می‌شوند.
6. در صورت فعال بودن ریلود خودکار، پلاگین دوباره بارگذاری می‌شود.

نام‌های استاندارد عبارت‌اند از:

- `main.js` — کد اصلی
- `styles.css` — استایل‌ها
- `manifest.json` — مشخصات و شماره نسخه
- `versions.json` — نسخه‌های سازگار
- `data.json` — داده‌ها و تنظیمات پلاگین

نبض اکنون ساختار کامل و تو‌در‌توی ZIP را نیز می‌خواند و مسیرهای ناامن را برای جلوگیری از خروج از پوشه استخراج رد می‌کند. اگر ZIP شامل فایل‌های آماده پلاگین باشد، آن‌ها نصب می‌شوند. اگر آرشیو شامل سورس پروژه، `package.json` و فایل‌های کد باشد و `main.js` آماده نداشته باشد، می‌توان آن را در دسکتاپ به‌صورت خودکار بیلد کرد.

## بررسی نسخه GitHub

1. پلاگین را انتخاب کن.
2. روی **Edit Link** بزن.
3. آدرس مخزن را در قسمت **Repo URL** وارد کن.
4. در صورت نیاز، آدرس دقیق‌تر Release یا فایل `manifest.json` را در قسمت **Release URL** قرار بده.
5. روی **Save & Check GitHub Version** کلیک کن.

نبض ابتدا آخرین Release، سپس Tagها و در نهایت فایل manifest شاخه‌های `main` و `master` را بررسی می‌کند. اگر آدرس مستقیم manifest وارد شود، نسخه از همان فایل خوانده می‌شود.

این قابلیت فقط شماره نسخه را بررسی می‌کند و به‌روزرسانی را به‌صورت خودکار دانلود یا نصب نمی‌کند.

## تغییر شماره نسخه

شماره نسخه از سه بخش تشکیل شده است:

- **Major:** عدد اول؛ برای تغییرات ناسازگار و اساسی
- **Minor:** عدد دوم؛ برای افزودن قابلیت‌های سازگار
- **Patch:** عدد سوم؛ برای اصلاح باگ‌ها و تغییرات کوچک

با دکمه‌های + و − هر بخش را تغییر بده و سپس **Save** را بزن. شماره نسخه در `manifest.json` ذخیره می‌شود. اگر `versions.json` وجود داشته باشد، ورودی نسخه جدید نیز در آن ثبت یا به‌روزرسانی می‌شود.

توجه: تغییر نسخه به‌تنهایی هیچ Commit، Tag یا Releaseای در GitHub ایجاد نمی‌کند.

## ساخت و نصب پروژه سورس (فقط دسکتاپ)

نبض می‌تواند پروژه سورس پلاگین را مستقیماً به نسخه قابل نصب تبدیل کند.

**بیلد خودکار از ZIP**

1. در بخش **+ نصب پلاگین** یا Dropzone پلاگین فعال، فایل ZIP سورس را رها کن.
2. اگر آرشیو دارای `package.json` و فایل‌های سورس باشد و `main.js` آماده نداشته باشد، نبض آن را به‌عنوان پروژه سورس تشخیص می‌دهد.
3. ساختار کامل پوشه‌ها، از جمله `src/` و فایل‌هایی مانند `tsconfig.json` و `esbuild.config.mjs` استخراج و تحلیل می‌شود.
4. نبض در دسکتاپ دستورهای `npm install`، در صورت فعال بودن `npm test` و سپس `npm run build` را اجرا می‌کند.
5. فایل‌های خروجی `main.js`، `manifest.json` و `styles.css` نصب یا جایگزین می‌شوند و پلاگین فعال/ریلود می‌شود.

**بیلد از پوشه سورس محلی**

در صفحه **+ نصب پلاگین** می‌توانی مسیر پوشه سورس را انتخاب یا وارد کنی و مستقیم بیلد و نصب کنی. مسیر سورس هر پلاگین ذخیره می‌شود؛ در بخش **ادیتور و فایل‌ها** نیز دکمه **بیلد و نصب مجدد** برای اجرای دوباره فرایند و **پوشه سورس** برای بازکردن پوشه در دسترس است.

**لاگ زنده بیلد**

پنل بیلد، مرحله جاری و خروجی زنده ترمینال را نمایش می‌دهد. امکان توقف بیلد، کپی لاگ و بازکردن پوشه سورس وجود دارد. رابط پنل واکنش‌گراست؛ در موبایل برای عملیات ساخت سورس پیام راهنمای دسکتاپ نمایش داده می‌شود.

**شناسایی Node و npm در macOS**

چون Electron ممکن است PATH ترمینال را دریافت نکند، نبض مسیرهای رایج Homebrew، NVM، Volta و fnm را بررسی می‌کند. همچنین می‌توان مسیر سفارشی Node/npm را تعیین کرد و با گزینه **تست Node و npm** آماده‌بودن محیط را سنجید.

## بکاپ و بازگردانی

نبض می‌تواند از فایل‌های زیر بکاپ بگیرد:

- `main.js`
- `styles.css`
- `manifest.json`
- `versions.json`
- `data.json` در صورت فعال بودن گزینه مربوطه

سه روش برای ساخت بکاپ وجود دارد:

- **بکاپ خودکار:** پیش از جایگزینی فایل‌ها
- **Manual Backup:** با فشردن دکمه بکاپ دستی
- **بازگردانی:** انتخاب یکی از نسخه‌های ذخیره‌شده و فشردن Restore

برای برگشت سریع به آخرین نسخه، از **Rollback to Latest Backup** استفاده کن. هر بکاپ را نیز می‌توان جداگانه حذف کرد.

تعداد بکاپ‌های نگهداری‌شده برای هر پلاگین از تنظیمات قابل تغییر است. وقتی تعداد از سقف تعیین‌شده بیشتر شود، نسخه‌های قدیمی‌تر به‌صورت خودکار حذف می‌شوند.

پیشنهاد می‌شود قبل از بازگردانی یا پاک‌کردن بکاپ‌ها، از وضعیت فعلی یک نسخه دستی تهیه کنی.

## خروجی گرفتن برای انتشار

دکمه **Export Release** فایل‌های استاندارد موجود را در مسیر خروجی کپی می‌کند:

- `main.js`
- `manifest.json`
- `styles.css`

نام پوشه یا فایل ZIP بر اساس شناسه و نسخه پلاگین ساخته می‌شود؛ برای مثال:

`plugin-id-v1.2.3`

مسیر پیش‌فرض خروجی `~/Downloads` است. برای تغییر مسیر یا فعال‌کردن خروجی ZIP به **Settings → Nabz → Release Export** برو.

خروجی گرفتن فقط فایل‌ها را آماده می‌کند؛ برای انتشار رسمی باید بسته را در صفحه GitHub Releases مخزن خود بارگذاری کنی.

## ویرایش و ریست data.json

- **Edit data.json:** محتوای فایل را نمایش می‌دهد؛ می‌توانی JSON را مرتب‌سازی کنی و پس از ذخیره، پلاگین را ریلود کنی.
- **Reset data.json:** یک کپی زمان‌دار از فایل فعلی در محل بکاپ‌ها نگه می‌دارد و فایل فعال را حذف می‌کند.

پیش از ریست کردن، مطمئن شو اطلاعات موردنیازت را نگه داشته‌ای.

## تنظیمات

از مسیر **Settings → Nabz** می‌توانی موارد زیر را تغییر بدهی:

**عمومی و رابط کاربری**
- زبان فارسی یا انگلیسی
- نمایش نام و نسخه پلاگین فعال در Status Bar
- نمایش دکمه ریلود در Status Bar
- بررسی خودکار نسخه GitHub

**گردش کار**
- هشدار برای نام فایل‌های غیراستاندارد
- بکاپ خودکار پیش از جایگزینی
- ریلود خودکار پس از جایگزینی یا بازگردانی

**بکاپ**
- حداکثر تعداد بکاپ برای هر پلاگین (۱ تا ۳۰)
- افزودن یا عدم افزودن `data.json` به بکاپ‌ها
- باز کردن پوشه بکاپ‌ها
- پاک کردن تمام بکاپ‌ها

**خروجی انتشار**
- تعیین مسیر پیش‌فرض خروجی
- انتخاب خروجی پوشه‌ای یا ZIP

## دستورات

- **Open Nabz:** باز کردن میزکار نبض
- **Quick Reload Active Plugin:** ریلود سریع پلاگین فعال

## عیب‌یابی

**پلاگین در فهرست نمایش داده نمی‌شود:** بررسی کن نصب و فعال باشد و فایل `manifest.json` معتبر داشته باشد.

**نسخه GitHub پیدا نمی‌شود:** آدرس مخزن را بررسی کن و مطمئن شو Release، Tag یا فایل manifest در شاخه اصلی وجود دارد. سپس دوباره دکمه بررسی نسخه را بزن.

**فایل ZIP نصب نمی‌شود:** فایل‌ها را در ریشه ZIP یا داخل یک پوشه واحد قرار بده و از معتبر بودن آرشیو مطمئن شو.

**تغییرات اعمال نمی‌شوند:** ریلود خودکار را فعال کن یا از دکمه **Reload Plugin** استفاده کن.

**خروجی ZIP ساخته نمی‌شود:** خروجی پوشه‌ای را انتخاب کن یا وجود ابزار `zip` در سیستم دسکتاپ را بررسی کن.

## ساخت و بیلد خودکار سورس در تنظیمات

در بخش تنظیمات نبض، قسمت **ساخت و بیلد خودکار سورس (دسکتاپ)** این گزینه‌ها را دارد:

- فعال یا غیرفعال‌کردن بیلد خودکار ZIPهای سورس
- تعیین مسیر استخراج و بیلد؛ مقدار پیش‌فرض `~/Nabz-Builds` است
- نگهداری پوشه سورس پس از بیلد برای ویرایش در VS Code و بیلد مجدد سریع
- اجرای اختیاری `npm test` پیش از نصب
- تعیین مسیر سفارشی Node و npm
- اجرای **تست Node و npm** برای نمایش نسخه‌های شناسایی‌شده و بررسی آماده‌بودن محیط

## مشخصات فنی

- پلتفرم: مدیریت پلاگین در دسکتاپ و گردش‌کارهای پشتیبانی‌شده موبایل؛ بیلد سورس فقط دسکتاپ
- حداقل نسخه برنامه: 1.5.0
- اتصال اینترنت: برای بررسی نسخه GitHub لازم است
- عملیات جایگزینی، بکاپ، بازگردانی و خروجی روی فایل‌های محلی انجام می‌شوند
- نبض به‌روزرسانی‌ها را خودکار نصب و Release را خودکار منتشر نمی‌کند
- بکاپ‌ها محلی هستند و جایگزین نسخه پشتیبان جداگانه نیستند

---

**Developed by Saeed Ghobadi**  
[GitHub Repository](https://github.com/singhaf9270/nabz-dev-hub)
