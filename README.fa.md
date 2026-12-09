<div dir="rtl" align="right">

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/brand/dropy-dark.svg" />
  <img src="assets/brand/dropy.svg" alt="Dropy؛ انتقال مستقیم میان دستگاه‌های نزدیک" width="112" height="112" />
</picture>

# Dropy

### فایل‌های تو؛ کمی نزدیک‌تر.

**فایل‌ها را مستقیم بین دستگاه‌های نزدیک خودت بفرست.**<br />
بدون حساب کاربری، فضای ابری یا نیاز به سرور عمومی برای انتقال محلی.

<span dir="ltr"><a href="README.md">English</a></span> · **فارسی**

[![وضعیت بررسی](https://img.shields.io/github/actions/workflow/status/The-Madani/Dropy/check.yml?branch=main&label=%D8%A8%D8%B1%D8%B1%D8%B3%DB%8C&style=flat-square)](https://github.com/The-Madani/Dropy/actions/workflows/check.yml)
[![نسخهٔ ۱٫۰٫۰](https://img.shields.io/badge/%D9%86%D8%B3%D8%AE%D9%87-%DB%B1%D9%AB%DB%B0%D9%AB%DB%B0-087f6d?style=flat-square)](https://github.com/The-Madani/Dropy/releases/latest)
[![مجوز](https://img.shields.io/badge/%D9%85%D8%AC%D9%88%D8%B2-GPL--3.0--only-087f6d?style=flat-square)](LICENSE)

[راهنمای نصب و شروع سریع](docs/GETTING_STARTED.fa.md) · [روش کار](#how-it-works) · [امنیت و حریم خصوصی](#security-and-privacy) · [دربارهٔ پروژه](#about)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/workspace-fa-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/workspace-fa-light.png" />
  <img src="docs/assets/workspace-fa-light.png" alt="نمای تازه‌ای از محیط انتقال Dropy به فارسی؛ بدون دستگاه متصل یا انتقال نمونه." width="1440" />
</picture>

<p dir="rtl" align="center"><sub>تصویر تازه از رابط مرورگریِ توسعه است، نه از نسخهٔ بومیِ انتشار. دعوت زنده یا انتقال ساختگی در تصویر نیست.</sub></p>

<h2 id="summary" dir="rtl" align="right">خلاصه</h2>

<p dir="rtl" align="right">
برنامهٔ <span dir="ltr">Dropy</span> فایل، متن و لینک را بین دستگاه‌هایی جابه‌جا می‌کند که در یک شبکهٔ محلیِ قابل‌دسترسی هستند. کامپیوتر می‌تواند با کابل شبکه و گوشی با وای‌فایِ همان مودم وصل باشد؛ مودم برای انتقال لازم نیست اینترنت داشته باشد. هماهنگ‌کنندهٔ کوچکی که داخل برنامه است، دستگاه‌ها را برای اتصال مستقیم پیدا و جفت می‌کند.
</p>

<p dir="rtl" align="right">
برای استفاده از <span dir="ltr">Dropy</span> حساب کاربری، فضای ابری یا اشتراک لازم نیست. اینترنت ممکن است فقط برای دریافت برنامه لازم باشد؛ جفت‌شدن و انتقال فایل برای کار در شبکهٔ خودت طراحی شده‌اند.
</p>

<h2 id="download-and-install" dir="rtl" align="right">دریافت و نصب</h2>

<p dir="rtl" align="right">
نسخهٔ فعلی را از <a href="https://github.com/The-Madani/Dropy/releases/latest">صفحهٔ انتشارها</a> بگیر. برای آموزش نصب هر سیستم‌عامل و اولین انتقال، <a href="docs/GETTING_STARTED.fa.md">راهنمای نصب و شروع سریع</a> را ببین.
</p>

<h3 dir="rtl" align="right">لینوکس</h3>

<ul dir="rtl" align="right">
  <li>بستهٔ <code dir="ltr">.AppImage</code>، <code dir="ltr">.deb</code> یا <code dir="ltr">.rpm</code> را بر اساس توزیعت انتخاب کن. ممکن است کتابخانهٔ <code dir="ltr">WebKitGTK 4.1</code> لازم باشد.</li>
  <li>برای اجرای <code dir="ltr">AppImage</code>، اجازهٔ اجرا بده و فایل را باز کن. بستهٔ <code dir="ltr">deb</code> یا <code dir="ltr">rpm</code> را با نصب‌کنندهٔ معمول توزیعت نصب کن.</li>
</ul>

<h3 dir="rtl" align="right">ویندوز</h3>

<p dir="rtl" align="right">
نصب‌کنندهٔ <code dir="ltr">.exe</code> یا <code dir="ltr">.msi</code> را اجرا کن. نصب‌کننده <span dir="ltr">WebView2</span> را هم همراه خود دارد.
</p>

<h3 dir="rtl" align="right">مک</h3>

<p dir="rtl" align="right">
برای مک‌های <span dir="ltr">Apple Silicon</span> یا اینتل، فایل <code dir="ltr">.dmg</code> هم‌معماری را بگیر و برنامه را به پوشهٔ <span dir="ltr">Applications</span> بکش. این بسته‌ها گواهی ناشر فروشگاهی و تأیید رسمی <span dir="ltr">macOS</span> ندارند؛ اگر سیستم جلوی اجرا را گرفت، محافظت آن را خاموش نکن.
</p>

<h3 dir="rtl" align="right">اندروید</h3>

<p dir="rtl" align="right">
فقط فایل <code dir="ltr">Dropy_1.0.0_Android_7plus_arm32-arm64.apk</code> را نصب کن؛ این نسخه برای اندروید ۷ به بالا و پردازنده‌های <span dir="ltr">ARM32</span> و <span dir="ltr">ARM64</span> ساخته شده و با کلید انتشار امضا شده است. پیش‌نمایش <span dir="ltr">debug</span> برای انتشار نیست و با نسخهٔ انتشار جایگزین نمی‌شود. هشدار <span dir="ltr">Play Protect</span> یا نصب از منبع ناشناس ممکن است نمایش داده شود؛ محافظت اندروید را خاموش نکن.
</p>

<h2 id="verify-download" dir="rtl" align="right">بررسی فایل دریافت‌شده</h2>

<p dir="rtl" align="right">
فایل‌های انتشار همراه <code dir="ltr">SHA256SUMS</code> هستند. آن را کنار بستهٔ دانلودشده بگذار و در لینوکس دستور زیر را اجرا کن؛ فایل‌های دانلودنشده نادیده گرفته می‌شوند:
</p>

<div dir="ltr" align="left">

```sh
sha256sum --ignore-missing -c SHA256SUMS
```

</div>

<p dir="rtl" align="right">
در ویندوز می‌توانی مقدار فایل را با دستور <code dir="ltr">Get-FileHash</code> بررسی و با خط هم‌نام در <code dir="ltr">SHA256SUMS</code> مقایسه کنی. اگر <span dir="ltr">checksum</span> یکسان نبود، فایل را نصب نکن.
</p>

<h2 id="features" dir="rtl" align="right">چه کارهایی می‌شود کرد؟</h2>

<ul dir="rtl" align="right">
  <li>ارسال یک یا چند فایل، حتی فایل‌های بزرگ، به‌همراه متن و لینک.</li>
  <li>جفت‌شدن با دعوت <span dir="ltr">QR</span> یا آدرس محلی و کد اتصال.</li>
  <li>تأیید دستگاه پیش از اتصال و تأیید هر فایل دریافتی پیش از انتقال محتوایش.</li>
  <li>ادامهٔ بعضی انتقال‌های قطع‌شده، تا وقتی هر دو برنامه و همان نشست باز باشند.</li>
  <li>رابط فارسی و انگلیسی، چیدمان راست‌به‌چپ و تم روشن، تاریک یا هماهنگ با سیستم.</li>
  <li>انتقال مستقیم در شبکهٔ محلی؛ هماهنگ‌کننده محتوای فایل را عبور نمی‌دهد.</li>
</ul>

<p dir="rtl" align="right">
سرعت فایل بزرگ به هر دو دستگاه، کیفیت وای‌فای یا اترنت، تداخل شبکه و سرعت حافظه وابسته است. بهینه‌سازی‌های اخیر سربار هر قطعه را کم کرده‌اند؛ سرعت مشخصی تضمین نمی‌شود.
</p>

<h2 id="how-it-works" dir="rtl" align="right">روش کار</h2>

<ol dir="rtl" align="right">
  <li><span dir="ltr">Dropy</span> را روی هر دو دستگاه نصب و آن‌ها را به یک شبکهٔ محلیِ قابل‌دسترسی وصل کن.</li>
  <li>در یکی از دستگاه‌ها بخش «افزودن دستگاه ← <span dir="ltr">QR</span> این دستگاه» را باز کن.</li>
  <li>در دستگاه دیگر دعوت را اسکن کن یا آدرس محلی میزبان و کد اتصال را وارد کن. کشف خودکار شبکه اختیاری است.</li>
  <li>درخواست اتصال را بپذیر و کد امنیتی شش‌رقمی هر دو دستگاه را با هم مقایسه کن.</li>
  <li>فرستنده فایل‌ها را انتخاب می‌کند و گیرنده پیش از دریافت هر فایل آن را تأیید می‌کند.</li>
</ol>

<p dir="rtl" align="right">
شبکهٔ مهمانِ جداشده، فایروال، <span dir="ltr">VPN</span> یا بعضی هات‌اسپات‌ها ممکن است اتصال مستقیم را مسدود کنند. اگر اسکن دعوت ممکن نبود، آدرس محلی و کد میزبان را امتحان کن.
</p>

<h2 id="security-and-privacy" dir="rtl" align="right">امنیت و حریم خصوصی</h2>

<ul dir="rtl" align="right">
  <li>انتقال اپ‌های بومی با <span dir="ltr">TLS 1.3</span> و محیط توسعهٔ مرورگری با <span dir="ltr">WebRTC/DTLS</span> رمزگذاری می‌شود.</li>
  <li>پیش از فرستادن فایل حساس، کد امنیتی شش‌رقمی دستگاه مقابل را مقایسه کن.</li>
  <li>محتوای فایل مستقیم بین دو دستگاه می‌رود. هماهنگ‌کننده نام دستگاه، دعوت و فرادادهٔ اتصال را می‌بیند، نه فایل‌ها را؛ اطلاعات کشف دستگاه در شبکهٔ محلی قابل‌مشاهده‌اند.</li>
  <li>دریافت فایل نیاز به تأیید دارد. فایل دریافتی ابتدا در فضای موقت خصوصی نوشته و بررسی می‌شود.</li>
  <li>تاریخچهٔ محلی فقط فراداده را نگه می‌دارد؛ محتوای فایل ذخیره نمی‌شود و متن در حافظهٔ همان نشست می‌ماند.</li>
</ul>

<p dir="rtl" align="right">
دعوت <span dir="ltr">QR</span> گواهی هماهنگ‌کننده را مشخص می‌کند. اتصال دستی و کشف شبکه در نخستین اتصال به میزبان اعتماد می‌کنند؛ به‌ویژه بار اول کد امنیتی دو دستگاه را با دقت مقایسه کن. ارائه‌دهنده‌های سند در اندروید نوشتن اتمی را تضمین نمی‌کنند؛ خطای ذخیره ممکن است سند ناقصی باقی بگذارد.
</p>

<p dir="rtl" align="right">
این نسخه برای دستگاه‌هایی در یک شبکهٔ قابل‌دسترسی است. انتقال اینترنتی میان شبکه‌های جدا، فضای ابری، ادامهٔ کار پس از بستن یا راه‌اندازی دوبارهٔ برنامه، بلوتوث، <span dir="ltr">USB</span>، <span dir="ltr">Wi-Fi Direct</span>، <span dir="ltr">iOS</span> و اتصال مرورگر به اپ بومی پشتیبانی نمی‌شوند.
</p>

<h2 id="troubleshooting" dir="rtl" align="right">اگر مشکلی پیش آمد</h2>

<ul dir="rtl" align="right">
  <li>هنگام جفت‌شدن و انتقال، هر دو برنامه را باز نگه دار.</li>
  <li>مطمئن شو هر دو دستگاه در یک شبکه‌اند و وای‌فای مهمان جداسازی دستگاه‌ها ندارد.</li>
  <li>اگر سیستم‌عامل پرسید، ارتباط برنامه را در فایروال شبکهٔ خصوصی مجاز کن.</li>
  <li>پیش از ارسال، کد شش‌رقمی هر دو صفحه را تطبیق بده.</li>
  <li>برای انتقال کند، قدرت سیگنال، شلوغی مودم، حالت کم‌مصرف و فضای ذخیره‌سازی را بررسی کن.</li>
  <li>در اندروید مقصدی با فضای کافی انتخاب کن؛ ارائه‌دهندهٔ اسناد ممکن است محدودیت نوشتن خودش را داشته باشد.</li>
</ul>

<h2 id="development" dir="rtl" align="right">توسعه</h2>

محیط مرورگری برای توسعه و تست خودکار است، نه نسخهٔ بومی. راهنمای [توسعهٔ بومی](docs/NATIVE_DEVELOPMENT.md)، [تست اندروید](docs/ANDROID_TESTING.md) و [بسته‌های دسکتاپ](docs/DESKTOP_PACKAGES.md) جزئیات فنی را دارند.

<div dir="ltr" align="left">

```sh
npm ci
npm run dev
npm run check
npm run build
npm run test:e2e
```

</div>

تست خودکار شامل انتقال مرورگر به مرورگر، فایل ۱۴۰ مگابایتی و ادامه پس از قطع آزمایشی است؛ جای تست روی دستگاه واقعی را نمی‌گیرد.

<h2 id="about" dir="rtl" align="right">دربارهٔ پروژه</h2>

<ul dir="rtl" align="right">
  <li><b>نسخه:</b> ۱٫۰٫۰؛ نخستین انتشار عمومی.</li>
  <li><b>هدف دانلود:</b> <span dir="ltr">Linux x64</span>، <span dir="ltr">Windows x64</span>، <span dir="ltr">macOS</span> برای اینتل و <span dir="ltr">Apple Silicon</span>، و اندروید ۷ به بالا برای <span dir="ltr">ARM32/ARM64</span>.</li>
  <li><b>پشتیبانی نمی‌شود:</b> <span dir="ltr">iOS</span>، انتقال ابری و انتقال اینترنتی میان شبکه‌های جدا.</li>
  <li><b>مجوز:</b> <a href="LICENSE"><span dir="ltr">GPL-3.0-only</span></a>.</li>
</ul>

<p dir="rtl" align="right">
ساخت بسته و تست خودکار به‌معنای تأیید همهٔ دستگاه‌ها و سیستم‌عامل‌ها نیست. اندروید به نسخهٔ به‌روز <span dir="ltr">WebView</span> نیاز دارد.
</p>

<p dir="rtl" align="right">
<a href="docs/ARCHITECTURE.md">معماری</a> · <a href="docs/ROADMAP.md">نقشهٔ راه</a> · <a href="SECURITY.md">سیاست امنیتی</a> · <a href="https://github.com/The-Madani/Dropy/issues">گزارش مشکل</a>
</p>

<div align="center">

<p dir="rtl"><strong><span dir="ltr">Dropy</span> نرم‌افزار آزاد است.</strong> وابستگی‌ها و فونت‌های <span dir="ltr">Manrope</span> و وزیرمتن مجوزهای خود را دارند.</p>

<sub>برای فاصلهٔ بین دستگاه‌های تو.</sub>

</div>

</div>
