# ARCHITECTURE.md — Converter (Windows Desktop)

هذا الملف هو المرجع المعماري الموحد للبرنامج. يجب قراءته قبل أي تعديل أو ميزة جديدة، وتحديثه عند تغيير أي عقد أو مسار بيانات أو مرحلة تنفيذ.

---

## 1. الرؤية والقيود الأساسية

- **المنصة:** برنامج Windows Desktop يعمل محليًا (**Offline-first**) ويُسلَّم كـ Installer بصيغة `.exe` (NSIS).
- **الخصوصية:** ملفات المستخدم لا تغادر جهازه أبدًا. لا حسابات، لا خوادم سحابية، لا Telemetry.
- **الاستثناءات الشبكية المسموحة فقط (بموافقة المستخدم):**
  1. فحص التحديثات وتنزيلها عبر `electron-updater` (مع خيار إيقاف الفحص التلقائي).
  2. تنزيل المكونات الاختيارية/الثقيلة عند أول استخدام بموافقة صريحة (FFmpeg LGPL، موديل BiRefNet lite)، مع بديل الاستيراد اليدوي من ملف محلي.
- **التراخيص:** ممنوع أي مكتبة أو أداة أو موديل برخصة **GPL** أو **AGPL** أو **Non-Commercial**. توثّق جميع التراخيص في `THIRD_PARTY_LICENSES.md`.

---

## 2. البنية متعددة العمليات (Electron Process Architecture)

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ Main Process (src/main/)                                                │
│  ├── Window Manager: Main Window / Floating Drop Window / Mini Progress │
│  ├── Hidden Offscreen Window: pdfjs-dist, Markdown printToPDF (No Net)  │
│  ├── System Tray & Global Shortcut Manager                              │
│  ├── Single-Instance Lock + Multi-File Batch Aggregator (Context Menu)  │
│  ├── CLI Dispatcher (converter-cli shim -> headless batch execution)    │
│  ├── IPC Router (src/main/ipc/*) <-- كل رسالة متحقق منها عبر Zod       │
│  └── Services (src/main/services/):                                     │
│       ├── scanner.ts          (فحص الملفات/الفولدرات عبر File Signature)│
│       ├── job-queue.ts        (جدولة متوازية حسب CPU/RAM + إلغاء)       │
│       ├── hardware.ts         (كشف CPU/RAM واختبار encoders فعليًا)     │
│       ├── settings.ts         (الإعدادات، Presets، مسارات آمنة)          │
│       ├── component-manager.ts(تنزيل/استيراد المكونات الثقيلة + SHA256) │
│       ├── watcher.ts          (مراقبة الفولدرات ومنع التكرار اللانهائي) │
│       ├── updater.ts          (electron-updater بدون تثبيت أثناء عمل)    │
│       └── shell-integration.ts(كليك يمين Windows + قمع فوق Fullscreen)   │
└───────────────────────────┬──────────────────────────┬──────────────────┘
                            │ IPC (Zod-validated)      │ Worker Threads / Child Process
                            ▼                          ▼
┌──────────────────────────────────────┐  ┌──────────────────────────────────────┐
│ Preload (src/preload/)               │  │ Workers & External Binaries          │
│  - contextIsolation: true            │  │  - src/workers/* (sharp, pdf-lib,    │
│  - sandbox: true                     │  │    SheetJS, fonts, zip, onnx, 3D)    │
│  - nodeIntegration: false            │  │  - External LGPL binaries:           │
│  - webUtils.getPathForFile (DnD)     │  │    ffmpeg.exe / ffprobe.exe          │
│  - API محدودة: window.converterApi   │  │  - Optional external: soffice.exe    │
└───────────────────────────┬──────────┘  └──────────────────────────────────────┘
                            │
                            ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ Renderer Process (src/renderer/) — React + Vite + Zustand + Radix       │
│  - لا يعرف تفاصيل أي محوّل؛ يقرأ القدرات والإعدادات من Registry عبر IPC │
│  - RTL عربي افتراضي + LTR إنجليزي (كل النصوص من i18n)                   │
│  - التصميم من styles/tokens.css فقط (بلا emoji/shadow/glow/gradient)    │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 3. هيكل المجلدات والمسؤوليات

```text
src/
  main/
    index.ts                  نقطة الدخول، Single-Instance Lock، دورة حياة التطبيق
    windows/                  main-window, floating-window, progress-window, hidden-window
    ipc/                      ملف مستقل لكل مجموعة قنوات (system, settings, convert, media, watcher, updates)
    services/                 scanner, job-queue, hardware, settings, component-manager, watcher, updater, shell-integration
  preload/
    index.ts                  تعريض window.converterApi بأمان مع webUtils.getPathForFile
  renderer/
    app/                      التخطيط العام، التنقل، اختصارات لوحة المفاتيح، السمات
    features/                 convert, folder, pdf, video-frames, background, model3d, watcher, presets, history, settings, floating
    components/ui/            مكونات مشتركة مبنية على Radix UI + tokens.css
    styles/tokens.css         كل الألوان والمقاسات والزوايا (Light/Dark)
    i18n/                     ar.json, en.json
  converters/
    registry.ts               سجل المحولات المركزي (الواجهة تقرأ القدرات منه فقط)
    image/                    sharp, bmp-js, png-to-ico
    vector/                   SVG->Image (sharp+fontconfig), Image->SVG (@neplex/vectorizer)
    pdf/                      pdf-lib + pdfjs-dist (نافذة مخفية)
    media/                    صوت وفيديو عبر FFmpeg/ffprobe LGPL
    frames/                   فيديو إلى صور + قوالب الأسماء + فحص المساحة
    spreadsheet/              SheetJS (vendor/xlsx-0.20.3.tgz)
    document/                 mammoth, marked+printToPDF, LibreOffice اختياري
    archive/                  ضغط وفك ZIP (yazl/yauzl مع حماية Zip Slip وUTF-8)
    font/                     TTF, OTF, WOFF, WOFF2 (fonteditor-core + wawoff2)
    background/               onnxruntime-node (DirectML -> CPU) + BiRefNet lite (MIT)
    model3d/                  assimpjs + three.js (بما فيها قراءة 3MF)
  workers/                    تنفيذ المهام الثقيلة خارج الخيط الرئيسي مع دعم الإلغاء
  shared/                     أنواع العقود، مخططات Zod، أداة المسارات الطويلة، ترقيم المخرجات، الترتيب الطبيعي
cli/                          غلاف سطر الأوامر لإرسال المهام وعرض التقدم وأكواد الخروج في PowerShell/CMD
build/                        إعدادات NSIS، ملفات التسجيل للـ Registry، أيقونات، fonts.conf
vendor/                       نسخة محلية من xlsx-0.20.3.tgz
tests/
  fixtures/                   ملفات عينة حقيقية لكل صيغة مدعومة
```

---

## 4. قواعد العزل والأمان

1. **استقلالية المحولات:** كل محوّل يصدّر `ConverterManifest` (`id`, `category`, `inputs`, `outputs`, `optionsSchema`, `concurrencyClass`, `requiresComponent`, `convert`). ممنوع استيراد أي محوّل من محوّل آخر (مفروض عبر قاعدة ESLint `no-restricted-imports`).
2. **الأمان في Electron:**
   - `contextIsolation: true` و`sandbox: true` و`nodeIntegration: false` على كل النوافذ.
   - التحقق من كل حمولة IPC بالاتجاهين عبر **Zod**.
   - تعطيل الشبكة تمامًا في النوافذ المخفية (`session.webRequest.onBeforeRequest`)، وتعطيل JS عند معالجة HTML/Markdown، وتنظيف SVG من السكربتات والموارد الخارجية قبل التحويل.
   - حماية فك ضغط ZIP من هجمات Path Traversal (`Zip Slip`).
3. **سلامة ملفات المستخدم:**
   - ممنوع تعديل أو حذف الملف الأصلي.
   - عدم الكتابة فوق أي ملف أو فولدر موجود (إضافة ترقيم تلقائي آمن).
   - تنظيف أسماء الملفات والفولدرات من الأحرف الممنوعة في Windows (`<>:"/\|?*` والأسماء المحجوزة `CON/PRN/AUX/NUL/COM1..`).
   - دعم المسارات العربية والطويلة (`\\?\` عند الحاجة).
4. **إدارة الموارد والتوازي:**
   - المهام الخفيفة/المتوسطة: توازي ديناميكي حسب عدد الأنوية والذاكرة المتاحة.
   - المهام الثقيلة (`media`, `frames`, `background`, `model3d`): مهمة واحدة في كل مرة لمنع استهلاك الذاكرة أو الانهيار.
   - فحص المساحة الفارغة على القرص قبل تحويل الفيديو إلى صور أو المخرجات الضخمة.

---

## 5. التصميم والواجهة

- طابع هادئ ونظيف بروح Apple، يتبع وضع Windows افتراضيًا (Light/Dark) عبر `tokens.css`.
- **ممنوعات صارمة:** لا emoji، لا glow، لا drop shadow، لا gradients، لا glassmorphism.
- **الخطوط المضمنة محليًا:** `Inter` للإنجليزي و`IBM Plex Sans Arabic` للعربي.
- **النوافذ الثلاث:**
  1. **النافذة الرئيسية:** Sidebar + مساحة سحب وإفلات/قائمة ملفات (TanStack Virtual + dnd-kit) + بانل إعدادات ديناميكي من الـ Registry + شريط تقدم سفلي.
  2. **النافذة العائمة (Always on Top):** نافذة مدمجة تُفتح من الـ Tray أو باختصار كيبورد قابل للتغيير، لا تسرق التركيز (`showInactive`)، وتُخفى تلقائيًا عند وجود تطبيق بملء الشاشة عبر Win32 `SHQueryUserNotificationState`.
  3. **نافذة التقدم المصغّرة (لكليك يمين Windows):** تعرض تقدم الدفعة وزر الإلغاء وإشعار الانتهاء دون فتح النافذة الرئيسية.

---

## 6. التكامل مع Windows والتحديثات

- **كليك يمين Windows (المرحلة الأولى — Registry لكل مستخدم):**
  - التسجيل تحت `HKCU\Software\Classes` عبر سكربت NSIS وإزالته بالكامل عند Uninstall.
  - تجميع استدعاءات الملفات المتعددة (15+ ملفًا) داخل دفعة واحدة عبر `SingleInstanceLock` + نافذة تجميع زمنية قصيرة (مع توضيح حد 15 ملفًا في Explorer وآلية `MultiSelectModel`).
- **كليك يمين Windows 11 الرئيسي (`IExplorerCommand` + Sparse Package):**
  - مؤجل لما بعد موافقة المستخدم على تكلفة ومتطلبات شهادة التوقيع الرقمي (Code Signing).
- **التحديثات التلقائية (`electron-updater`):**
  - مصدر التحديث معزول في ملف إعدادات واحد (يبدأ بـ GitHub Releases).
  - لا تثبيت بدون موافقة المستخدم، ولا أثناء تشغيل أي مهمة تحويل.
  - حفظ الإعدادات والسجل والـ Presets في `app.getPath('userData')` خارج مجلد التثبيت حتى لا تضيع عند التحديث.
  - التحقق من توقيع التحديث دون تخزين أي مفتاح خاص أو Token داخل الكود.

---

## 7. خطة المراحل المحدثة (الترتيب المعتمد)

> **الحالة الحالية:** قبل بدء كود المرحلة 0 (بانتظار الموافقة على التعديلات المعمارية والتعارضات).

| المرحلة | المحتوى | شرط الانتهاء |
|---|---|---|
| **0** | الهيكل، التصميم، `registry`، `AGENTS.md`، `ARCHITECTURE.md`، إعداد `electron-builder` (NSIS) | `typecheck` + `lint` + `test` + `build` تنجح، والـ `.exe` يتثبت ويفتح على Windows |
| **1** | الصور (`sharp`, `bmp-js`)، `SVG -> صورة` (مع خطوط عربية)، `PNG -> ICO`، السحب والإفلات | كل تحويل له اختبار ناجح بـ fixture حقيقي |
| **2** | تحويل الفولدر (فحص file signature، هيكل المخرجات، دمج صور بـ PDF وترتيب طبيعي) وأدوات PDF | فولدر مختلط يتحول بتقرير صحيح (نجح/فشل/تخطي) |
| **أ** | الصوت والفيديو عبر FFmpeg/ffprobe LGPL (بما فيها مدير تنزيل المكونات الاختيارية + اختبار encoders الجهاز فعليًا + progress وإلغاء) | تحويلات صوت/فيديو/GIF واستخراج صوت مختبرة فعليًا مع إلغاء سليم |
| **ب** | الفيديو إلى صور (frames)، تقدير العدد والحجم وفحص مساحة القرص، قوالب الأسماء والفولدرات وإعادة التسمية بعد التحويل | استخراج frames بمعدلات مختلفة (مع تنبيه التكرار وخيار interpolation المنفصل) واختبار الأسماء العربية/الممنوعة |
| **ج** | كليك يمين Windows (المرحلة الأولى عبر Registry + تجميع 15+ ملفًا + نافذة تقدم مصغّرة) والنافذة العائمة (Always on top + Tray + اختصار + احترام Fullscreen) | تحويل دفعة 15+ ملفًا من كليك يمين في دفعة واحدة، وعمل النافذة العائمة بدون سرقة التركيز |
| **د** | التحديثات التلقائية عبر `electron-updater` + ملف مصدر تحديث واحد + حماية المهام الجارية وتوقيع التحديث | اختبار تحديث حقيقي من نسخة مثبتة إلى نسخة أحدث دون فقدان الإعدادات أو السجل |
| **هـ** | مراقبة فولدر (منع التحويل المكرر)، Presets محفوظة، CLI، ضغط/فك ZIP، تحويل الخطوط (`TTF/OTF/WOFF/WOFF2`)، تنزيل المكونات الثقيلة عند الحاجة | اختبارات فعلية لكل ميزة (بما فيها ملفات بأسماء عربية وخطوط عربية) |
| **3** | الجداول (`SheetJS` من `vendor/`) والمستندات (`mammoth`, `marked + printToPDF`, `LibreOffice` اختياري) | ملف Excel عربي يتحول لـ CSV (UTF-8 BOM) وغيره بدون تلف النص |
| **4** | `PNG/JPG -> SVG` (`@neplex/vectorizer`) وإزالة الخلفية (`onnxruntime-node` + `BiRefNet lite` MIT مع DirectML -> CPU) | تعمل على CPU تلقائيًا حتى بدون GPU، مع معاينة قبل/بعد |
| **5** | 3D مع المعاينة (`assimpjs` + `three.js`) **شاملًا قراءة 3MF** والملفات المصاحبة (`.mtl` والخامات) | ملفات العينة (بما فيها 3MF) تُحوّل وتفتح في برنامج 3D خارجي |
| **6** | المراجعة النهائية، تدقيق الأمان والتراخيص، وبناء الـ installer النهائي | تثبيت وتجربة وتحديث على جهاز Windows نظيف |
