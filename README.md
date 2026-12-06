# Trosi (توريسي) — محوّل الملفات المحلي لنظام Windows

برنامج سطح مكتب لنظام Windows (مبني بـ **Electron + TypeScript + React**) لتحويل الملفات محليًا بالكامل (**Offline**). ملفاتك لا تغادر جهازك أبدًا، ولا يوجد حساب أو تتبع (Telemetry).

**المطوّر:** Mohamed Mohamed Mohamed Mostafa Mohamed Rowash — GitHub: [`rawasheditor630-prog`](https://github.com/rawasheditor630-prog)

## متطلبات التشغيل والبناء على Windows 10/11

1. **Node.js 22 LTS** و**Git**.
2. لتثبيت الحزم بنفس الإصدارات المثبتة في `package-lock.json`:
   ```powershell
   npm ci
   ```
3. لتشغيل البرنامج في وضع تطوير سطح المكتب (Electron):
   ```powershell
   npm run dev:electron
   ```
4. لتشغيل الفحوصات والاختبارات:
   ```powershell
   npm run typecheck
   npm run lint
   npm test
   ```
5. لبناء ملف التثبيت `.exe` (NSIS):
   ```powershell
   npm run build:win
   ```
   سيُنشأ ملف التثبيت في `dist-installer/Trosi-Setup-1.0.0.exe`.

## استخدام سطر الأوامر (CLI)

بعد التثبيت (أو أثناء التطوير عبر `npm run cli -- ...`):
```powershell
npm run cli -- --input photo.png --to webp --quality 85
npm run cli -- --input ./docs --to pdf --recursive
npm run cli -- --list
```

## ملاحظات مهمة لنظام Windows

### تحذير Windows SmartScreen
عند بناء ملف التثبيت بدون شهادة توقيع رقمي (Code Signing Certificate)، سيعرض Windows تحذير **Windows protected your PC (SmartScreen)** عند تشغيل الـ `.exe` لأول مرة.
- للتجربة المحلية: اضغط **More info** ثم **Run anyway**.
- للنشر العام وتفعيل التوقيع التلقائي لـ `electron-updater` والقائمة الرئيسية لـ Windows 11 (`IExplorerCommand` + Sparse Package): وقّع ملف التثبيت بشهادة Code Signing موثوقة (مثل Azure Artifact Signing أو شهادة OV/EV).

### قائمة كليك يمين في Windows 11
- يسجّل الـ installer قوائم كليك يمين تحت `HKCU` (للمستخدم الحالي فقط) ويحذفها بالكامل عند إزالة التثبيت (Uninstall).
- في Windows 11 تظهر قوائم Registry داخل **"Show more options"**.

### التحديثات التلقائية
- يُحدَّد مصدر التحديث في ملف واحد فقط: `build/update-config.json`.
- لا يضع البرنامج أي مفتاح خاص أو Token داخل الكود.
- لا يثبّت أي تحديث بدون موافقتك، ولا أثناء تشغيل أي مهمة تحويل.
- تُحفظ الإعدادات والسجل وملفات الـ Presets في مجلد بيانات المستخدم (`%APPDATA%\Trosi`) حتى لا تضيع بعد التحديث.

## النشر والتحديثات عبر GitHub

- حساب المطوّر على GitHub هو `rawasheditor630-prog` مضبوط في `build/update-config.json` (`owner`) وفي `electron-builder.yml` (`publish.owner`) — المستودع هو [`trosi`](https://github.com/rawasheditor630-prog/trosi).
- لبناء المثبت محليًا بدون نشر: `npm run build:win` (الناتج في `dist-installer/Trosi-Setup-<version>.exe`)، ويتضمن المثبت مكونات FFmpeg وBiRefNet وLibreOffice من مجلد `resources/components/` (مستثنى من Git لضخامته).
- للنشر: ادفع تاج إصدار مثل `v1.0.1` إلى GitHub؛ سينفّذ GitHub Actions (`.github/workflows/release.yml`) تنزيل المكونات وبناء المثبت ونشره مع ملفات التحديث في Releases تلقائيًا.
- التحديثات داخل البرنامج تتحقق من GitHub Releases ولا تُنزَّل أو تُثبَّت إلا بموافقتك، ولا تُثبَّت أثناء تشغيل تحويل.
- ترخيص كود البرنامج نفسه في ملف `LICENSE` (Source-Available Non-Commercial) بنسختين: [`LICENSE-EN.md`](LICENSE-EN.md) بالإنجليزية و[`LICENSE-AR.md`](LICENSE-AR.md) بالعربية: يمكن تنزيله وتطويره وتوزيعه مجانًا دون بيع أو استغلال تجاري، مع بقاء تراخيص المكونات المضمّنة كما هي في `THIRD_PARTY_LICENSES.md`.
