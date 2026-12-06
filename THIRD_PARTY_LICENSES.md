# THIRD_PARTY_LICENSES.md

يوضح هذا الملف جميع المكتبات والمكونات الخارجية المستخدمة في **Converter** وتراخيصها المعتمدة.
لا يحتوي هذا المشروع على أي مكتبة أو أداة أو موديل برخصة **GPL** أو **AGPL** أو **Non-Commercial**.

| المكتبة / المكون | الغرض | الترخيص | ملاحظات الامتثال |
|---|---|---|---|
| `electron` | إطار سطح المكتب | MIT | مضمّن عبر electron-builder |
| `react`, `react-dom` | واجهة المستخدم | MIT | — |
| `vite`, `electron-vite`, `tailwindcss` | البناء والتنسيق | MIT | أدوات بناء |
| `@radix-ui/react-*` | مكونات واجهة قابلة للوصول | MIT | — |
| `lucide-react` | الأيقونات | ISC | — |
| `motion` | الحركة الخفيفة | MIT | تحترم `prefers-reduced-motion` |
| `@dnd-kit/*` | السحب لإعادة الترتيب | MIT | — |
| `@tanstack/react-virtual` | القوائم الافتراضية الطويلة | MIT | — |
| `zustand`, `zod` | الحالة والتحقق من العقود | MIT | — |
| `@fontsource/inter`, `@fontsource/ibm-plex-sans-arabic` | الخطوط المضمنة محليًا | SIL OFL 1.1 | مضمنة offline داخل الحزمة |
| `sharp` | معالجة الصور وSVG | Apache-2.0 | يرتبط ديناميكيًا بـ `libvips` (LGPL-3.0) |
| `bmp-js` | قراءة ملفات BMP | MIT | — |
| `png-to-ico` | تحويل PNG إلى ICO | MIT | — |
| `@neplex/vectorizer` | تحويل PNG/JPG إلى SVG (VTracer) | MIT | — |
| `pdf-lib` | إنشاء ودمج وتعديل PDF | MIT | — |
| `pdfjs-dist` | قراءة وتصيير PDF في نافذة مخفية | Apache-2.0 | — |
| `xlsx` (`vendor/xlsx-0.20.3.tgz`) | جداول Excel / CSV / ODS | Apache-2.0 | نسخة مثبتة من `cdn.sheetjs.com` في `vendor/` |
| `mammoth` | تحويل DOCX إلى HTML/TXT | BSD-2-Clause | — |
| `marked` | تحويل Markdown إلى HTML | MIT | تشغيل بدون JS أو شبكة |
| `yazl`, `yauzl` | ضغط وفك ZIP بتدفق آمن | MIT | UTF-8 وحماية Zip Slip |
| `fonteditor-core`, `wawoff2` | تحويل الخطوط TTF/OTF/WOFF/WOFF2 | MIT | — |
| `chokidar` | مراقبة الفولدرات | MIT | — |
| `onnxruntime-node` | تشغيل موديل إزالة الخلفية محليًا | MIT | DirectML (Windows) مع تراجع تلقائي لـ CPU |
| `assimpjs` | تحويل صيغ 3D (WASM) | MIT | يستند إلى Assimp (BSD-3-Clause) |
| `three` | معاينة وتصدير نماذج 3D وقراءة 3MF | MIT | — |
| `electron-updater`, `electron-builder` | التحديثات والتغليف NSIS | MIT | — |
| `vitest`, `eslint`, `typescript` | الاختبار والتدقيق | MIT / Apache-2.0 | أدوات تطوير |

## مكونات خارجية اختيارية (تُنزّل بموافقة المستخدم أو تُكتشف محليًا)

### 1. FFmpeg و ffprobe (بناء LGPL فقط)
- **الترخيص:** LGPL v2.1 / v3.0 فقط (**بدون** `--enable-gpl`، **بدون** `--enable-nonfree`، **بدون** `libx264` أو `libx265`).
- **إعدادات البناء المطلوبة للنسخة الموزعة (مثل BtbN `win64-lgpl`):**
  - `--enable-shared` أو ملفات تنفيذية منفصلة مع إرفاق نص رخصة LGPL وإعدادات البناء (`ffmpeg -buildconf`) ورابط الكود المصدري المطابق للإصدار (`https://github.com/BtbN/FFmpeg-Builds` و`https://ffmpeg.org/releases/`).
- **تنبيه براءات الاختراع:** استخدام ترميزات مثل **H.264 (AVC)** و**AAC** في توزيع تجاري قد يخضع لمتطلبات براءات اختراع (مثل Via LA) حسب حجم المبيعات والنطاق الجغرافي. الصيغ الحرة مثل `WebM (VP9/Opus)` و`FLAC` و`WAV` لا تخضع لبراءات H.264/AAC.

### 2. موديل إزالة الخلفية: BiRefNet lite (ONNX)
- **الموديل المعتمد:** `ZhengPeng7/BiRefNet_lite` / تحويل ONNX من `onnx-community/BiRefNet_lite`.
- **الترخيص:** MIT License (يُتحقق من ملف `LICENSE` وبصمة `SHA-256` قبل الحفظ المحلي).
- **ممنوع تمامًا:** موديلات BRIA RMBG (غير تجارية).

### 3. LibreOffice Headless (اختياري)
- **الترخيص:** MPL-2.0 (لا يُضمّن داخل الـ installer؛ يتم اكتشافه تلقائيًا على جهاز المستخدم أو تحديد مسار `soffice.exe` يدويًا).

> Note (2026): FFmpeg (LGPL), BiRefNet lite (MIT) and LibreOffice (MPL-2.0) are bundled inside the Trosi installer under resources/components/ and run fully offline; their license texts ship next to the binaries.
