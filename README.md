# نبض | Nabz Dev Hub

**A bilingual desktop workspace for plugin development and maintenance.**  
**یک میزکار دوزبانه برای توسعه، به‌روزرسانی و نگهداری پلاگین‌ها**

[فارسی](#راهنمای-فارسی) · [English](#english-guide)

---

## What is Nabz?

Nabz helps plugin developers manage the repetitive parts of their workflow from one place. Pin the plugins you are working on, replace files by dragging them into the app, check versions on GitHub, adjust semantic versions, create local backups, roll back to a previous copy, and prepare release files.

Nabz is a **desktop-only** plugin. It uses local filesystem access and desktop integration to work with installed plugin folders.

### Features at a glance

- **Multi-plugin workspace:** pin the installed plugins you are currently developing and switch between them.
- **Drag & Drop updates:** drop individual files or a ZIP archive to replace files in the selected plugin.
- **ZIP extraction:** extract the files from a release archive before installing them.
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

> **Important:** Nabz is currently marked as desktop-only. It is not intended to run on mobile.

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

**ZIP behavior:** Nabz extracts files from the archive and processes the files found at the archive's top level (including a single enclosing folder). Keep the release files together at the archive root or inside one enclosing folder.

### 5. Backup and rollback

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

### 6. Action buttons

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

### 7. Exporting a release bundle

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

**A dropped ZIP does not update the plugin**

- Confirm that the archive contains the plugin files at its root or inside one enclosing folder.
- Make sure the archive is a valid ZIP and that the desktop environment has a compatible extraction utility available.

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

- **Platform:** desktop only (`isDesktopOnly: true`).
- **Minimum application version:** 1.4.0.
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

نبض یک میزکار دوزبانه برای توسعه‌دهندگان پلاگین است. با آن می‌توانی پلاگین‌های در حال توسعه را در یک فهرست نگه داری، فایل‌های جدید را با کشیدن و رها کردن جایگزین کنی، نسخه GitHub را بررسی کنی، شماره نسخه را تغییر بدهی، از فایل‌ها بکاپ بگیری و در صورت نیاز به نسخه قبلی برگردی.

نبض **فقط برای نسخه دسکتاپ** طراحی شده و برای کار با فایل‌های پلاگین به دسترسی فایل‌سیستم نیاز دارد.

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

در فایل ZIP بهتر است فایل‌های اصلی در ریشه آرشیو یا داخل یک پوشه واحد قرار داشته باشند.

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

## مشخصات فنی

- پلتفرم: دسکتاپ
- حداقل نسخه برنامه: 1.4.0
- اتصال اینترنت: برای بررسی نسخه GitHub لازم است
- عملیات جایگزینی، بکاپ، بازگردانی و خروجی روی فایل‌های محلی انجام می‌شوند
- نبض به‌روزرسانی‌ها را خودکار نصب و Release را خودکار منتشر نمی‌کند
- بکاپ‌ها محلی هستند و جایگزین نسخه پشتیبان جداگانه نیستند

---

**Developed by Saeed Ghobadi**  
[GitHub Repository](https://github.com/singhaf9270/nabz-dev-hub)
