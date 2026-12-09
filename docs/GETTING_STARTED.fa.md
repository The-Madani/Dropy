<div dir="rtl" align="right">

<h1 dir="rtl" align="right">نصب و شروع سریع</h1>

<p dir="rtl" align="right">
نسخهٔ موردنظرت را از <strong><a href="https://github.com/The-Madani/Dropy/releases/latest">صفحهٔ انتشارهای <span dir="ltr">Dropy</span></a></strong> بگیر. <a href="GETTING_STARTED.md">راهنمای انگلیسی</a> هم در دسترس است.
</p>

<h2 dir="rtl" align="right">پیش از شروع</h2>

<ul dir="rtl" align="right">
  <li>برنامه را روی هر دو دستگاه نصب کن و تا پایان انتقال باز نگه دار.</li>
  <li>هر دو دستگاه را به یک شبکهٔ محلیِ قابل‌دسترسی وصل کن. برای انتقال محلی اینترنت لازم نیست.</li>
  <li>دستگاه‌ها را جفت کن، کد امنیتی را مقایسه کن و هر فایل دریافتی را جداگانه بپذیر.</li>
</ul>

<h2 dir="rtl" align="right">۱. دانلود و نصب</h2>

<h3 dir="rtl" align="right">لینوکس، معماری <span dir="ltr">x64</span></h3>

<p dir="rtl" align="right">یکی از بسته‌های صفحهٔ انتشار را بر اساس توزیعت انتخاب کن. نام سیستم‌عامل در اسم همهٔ فایل‌های نصب آمده است: <code dir="ltr">Linux</code>، <code dir="ltr">Windows</code>، <code dir="ltr">macOS</code> یا <code dir="ltr">Android</code>.</p>

<h4 dir="rtl" align="right">فایل <span dir="ltr">AppImage</span></h4>

<p dir="rtl">پس از دانلود، اجازهٔ اجرا بده و فایل را باز کن:</p>

<div dir="ltr" align="left">

```sh
chmod +x Dropy_1.0.0_Linux_amd64.AppImage
./Dropy_1.0.0_Linux_amd64.AppImage
```

</div>

<h4 dir="rtl" align="right">دبیان یا اوبونتو</h4>

<p dir="rtl">فایل <code dir="ltr">deb</code> را با نصب‌کننده باز کن یا این دستور را اجرا کن:</p>

<div dir="ltr" align="left">

```sh
sudo apt install ./Dropy_1.0.0_Linux_amd64.deb
```

</div>

<h4 dir="rtl" align="right">فدورا و توزیع‌های مبتنی بر <span dir="ltr">RPM</span></h4>

<p dir="rtl">فایل را با نصب‌کننده باز کن یا بنویس:</p>

<div dir="ltr" align="left">

```sh
sudo dnf install ./Dropy_1.0.0_Linux_x86_64.rpm
```

</div>

<p dir="rtl" align="right">بسته‌های لینوکس به کتابخانهٔ سیستمی <code dir="ltr">WebKitGTK 4.1</code> نیاز دارند؛ ممکن است لازم باشد آن را از مخزن توزیعت نصب کنی.</p>

<h3 dir="rtl" align="right">ویندوز، معماری <span dir="ltr">x64</span></h3>

<p dir="rtl" align="right">فایل <code dir="ltr">Dropy_1.0.0_Windows_x64-setup.exe</code> یا <code dir="ltr">Dropy_1.0.0_Windows_x64_en-US.msi</code> را دانلود و اجرا کن. برای نصب معمولی فایل <code dir="ltr">EXE</code> را انتخاب کن؛ هر دو همان برنامه را نصب می‌کنند. بسته، محیط <code dir="ltr">WebView2</code> را هم دارد. چون گواهی ناشرِ موردتأیید فروشگاه ندارد، ویندوز ممکن است هشدار <code dir="ltr">SmartScreen</code> نشان بدهد؛ برای نصب، محافظت ویندوز را خاموش نکن.</p>

<h3 dir="rtl" align="right">مک</h3>

<p dir="rtl" align="right">فایل <code dir="ltr">Dropy_1.0.0_macOS_aarch64.dmg</code> را برای مک‌های <span dir="ltr">Apple Silicon</span> و <code dir="ltr">Dropy_1.0.0_macOS_x64.dmg</code> را برای مک‌های اینتل بگیر. فایل را باز کن و برنامه را به پوشهٔ <span dir="ltr">Applications</span> بکش. این نسخه گواهی <span dir="ltr">Apple Developer ID</span> و تأیید <span dir="ltr">notarization</span> ندارد. اگر <span dir="ltr">macOS</span> جلوی اجرا را گرفت، <span dir="ltr">Gatekeeper</span> را خاموش نکن؛ از نسخهٔ امضاشده استفاده کن، اگر در دسترس بود.</p>

<h3 dir="rtl" align="right">اندروید ۷ به بالا</h3>

<p dir="rtl" align="right">فقط فایل <strong><code dir="ltr">Dropy_1.0.0_Android_7plus_arm32-arm64.apk</code></strong> را نصب کن. این <span dir="ltr">APK</span> برای پردازنده‌های <code dir="ltr">ARM32</code> و <code dir="ltr">ARM64</code> است و با کلید انتشار <span dir="ltr">Dropy</span> امضا شده. ممکن است اندروید اجازهٔ نصب از فایل‌منیجر یا مرورگر را بخواهد؛ <span dir="ltr">Play Protect</span> هم ممکن است ناشر ناشناس را بررسی کند. پیش‌نمایش <code dir="ltr">debug</code> را به‌جای نسخهٔ انتشار نصب نکن و <span dir="ltr">Play Protect</span> را خاموش نکن.</p>

<h2 dir="rtl" align="right">۲. بررسی فایل دانلودشده</h2>

<p dir="rtl" align="right">در صفحهٔ انتشار فایل <code dir="ltr">SHA256SUMS</code> هم قرار دارد. آن را کنار بستهٔ دانلودشده بگذار و در لینوکس دستور زیر را اجرا کن. این دستور فایل‌های دانلودنشده را نادیده می‌گیرد:</p>

<div dir="ltr" align="left">

```sh
sha256sum --ignore-missing -c SHA256SUMS
```

</div>

<p dir="rtl" align="right">در ویندوز مقدار فایل را با <span dir="ltr">PowerShell</span> بگیر و با خط هم‌نام در <code dir="ltr">SHA256SUMS</code> مقایسه کن:</p>

<div dir="ltr" align="left">

```powershell
Get-FileHash .\Dropy_1.0.0_Windows_x64-setup.exe -Algorithm SHA256
```

</div>

<p dir="rtl" align="right">اگر مقدارها یکسان نبودند، فایل را پاک و دوباره از صفحهٔ انتشار بگیر.</p>

<h2 dir="rtl" align="right">۳. جفت‌کردن دستگاه‌ها</h2>

<ol dir="rtl" align="right">
  <li>برنامه را روی هر دو دستگاه باز کن و مطمئن شو در یک شبکهٔ محلی هستند.</li>
  <li>در دستگاه میزبان، بخش «افزودن دستگاه ← <span dir="ltr">QR</span> این دستگاه» را باز کن.</li>
  <li>در دستگاه دوم دعوت را داخل برنامه اسکن کن. اگر دوربین در دسترس نیست، آدرس محلی و کد اتصال میزبان را وارد کن. کشف خودکار شبکه اختیاری است.</li>
  <li>درخواست اتصال را در دستگاه میزبان بپذیر.</li>
  <li>کد امنیتی شش‌رقمی هر دو صفحه را مقایسه کن. اگر کدها یکسان نیستند، قطع کن و دوباره جفت شو.</li>
</ol>

<h2 dir="rtl" align="right">۴. فرستادن و دریافت فایل</h2>

<p dir="rtl" align="right">در دستگاه فرستنده <strong>ارسال فایل</strong> را بزن و یک یا چند فایل انتخاب کن. دستگاه مقابل درخواست دریافت را نشان می‌دهد؛ گیرنده باید آن را بپذیرد تا محتوای فایل منتقل شود. تا پایان کار هر دو برنامه را باز نگه دار. فایل دریافتی پیش از انتخاب مقصد بررسی می‌شود.</p>

<p dir="rtl" align="right">برای متن یا لینک، گزینهٔ <strong>متن یا لینک</strong> را بزن؛ گیرنده آن را جداگانه می‌بیند و می‌پذیرد.</p>

<h2 dir="rtl" align="right">اگر دستگاه‌ها وصل نمی‌شوند</h2>

<ul dir="rtl" align="right">
  <li>بررسی کن هر دو دستگاه در یک شبکه باشند؛ وای‌فای مهمان ممکن است دستگاه‌ها را از هم جدا کند.</li>
  <li>تنظیمات <span dir="ltr">VPN</span> و فایروال را بررسی کن. اگر سیستم پرسید، ارتباط برنامه را در شبکهٔ خصوصی مجاز کن.</li>
  <li>اگر کشف شبکه یا اسکن دعوت کار نکرد، آدرس محلی و کد میزبان را وارد کن.</li>
  <li>هنگام جفت‌شدن و انتقال، هر دو برنامه را باز نگه دار.</li>
  <li>سرعت فایل بزرگ به کیفیت وای‌فای، تداخل، توان دستگاه و فضای ذخیره‌سازی وابسته است. اترنت یا شبکهٔ خلوت‌تر ممکن است کمک کند.</li>
</ul>

<h2 dir="rtl" align="right">محدودیت‌های مهم</h2>

<p dir="rtl" align="right">
فایل‌ها مستقیم در شبکهٔ محلی جابه‌جا می‌شوند و فضای ابری یا انتقال‌دهندهٔ اینترنتی وجود ندارد. ادامهٔ انتقال فقط در همان نشستِ باز ممکن است و با بستن یا راه‌اندازی دوبارهٔ برنامه ادامه پیدا نمی‌کند. اگر ذخیره‌سازی در اندروید شکست بخورد، ارائه‌دهندهٔ اسناد ممکن است فایل ناقصی باقی بگذارد. بسته و تست خودکار، سازگاری با همهٔ دستگاه‌ها را تضمین نمی‌کنند؛ بستهٔ مک تأیید رسمی <span dir="ltr">notarization</span> ندارد و بستهٔ ویندوز گواهی ناشر موردتأیید فروشگاه ندارد.
</p>

</div>
