const express = require('express')

// Public pages for the app's Google sign-in screen. Keep the wording the same
// as the app's own: client/lib/core/constants/si_strings.dart
const CONTACT = 'adzceptsoftware@gmail.com'
const UPDATED = '24 December 2026'

const STYLE = `
*{box-sizing:border-box}
body{margin:0;background:#fbf8ef;color:#17301a;font:17px/1.65 Poppins,"Noto Sans Sinhala",system-ui,sans-serif;overflow-wrap:anywhere}
header{background:#1b5e20;color:#fff;padding:28px 24px 56px}
header>div,main,footer{margin:0 auto}
header>div{max-width:720px}
main,footer{max-width:768px}
nav{display:flex;flex-wrap:wrap;gap:4px 24px;margin-bottom:56px}
nav a{color:#fff;padding:10px 0;text-decoration:none}
nav a:first-child{font-weight:700;margin-right:auto}
nav a[aria-current]{border-bottom:3px solid #f2c14e}
h1{font-size:42px;font-size:clamp(38px,10vw,72px);line-height:1.05;letter-spacing:-.02em;margin:0;font-weight:800}
header p{margin:16px 0 0;font-size:20px}
main{padding:40px 24px 24px}
h2{font-size:28px;line-height:1.3;margin:56px 0 8px;font-weight:800}
h3{font-size:20px;margin:32px 0 8px}
ul{padding-left:22px;margin:0}
li{margin:8px 0}
footer{padding:32px 24px 56px;border-top:3px solid #1b5e20}
footer a{color:#1b5e20;font-weight:700;display:inline-block;padding:10px 0}`

const PAGES = {
  '/': {
    title: 'ricemill',
    subtitle: 'Rice mill management',
    english: `<p>ricemill is a management app for rice mills. It keeps paddy purchases, milling, rice sales, stock, payments, expenses and reports in one place.</p>`,
    sinhala: `<p>ricemill යනු වී මෝල් සඳහා වූ කළමනාකරණ යෙදුමකි. වී මිලදී ගැනීම, කෙටීම, සහල් විකිණීම, තොග, ගෙවීම්, වියදම් සහ වාර්තා එකම තැනක පවත්වාගෙන යා හැක.</p>`
  },
  '/privacy': {
    title: 'Privacy Policy',
    subtitle: 'පෞද්ගලිකත්ව ප්‍රතිපත්තිය',
    english: `<h3>What we collect</h3>
<ul><li>Your name, phone number, email and company details.</li><li>The business records you enter: customers, transactions, stock, payments and expenses.</li><li>If you sign in with Google, your Google name and email.</li></ul>
<h3>How it is used</h3>
<ul><li>Only to provide this service. We do not sell it.</li><li>Your records can be seen only by your company’s users and by the administrators who run the service.</li><li>Prices and listings you publish in the marketplace, with your contact details, are visible to other companies.</li></ul>
<h3>Security</h3>
<ul><li>Data is sent over an encrypted connection (HTTPS) and stored on our server and with our database provider. Passwords are never stored in readable form.</li></ul>
<p>You can ask the ricemill support team to correct or delete your data.</p>
<h3>Deleting your account and data</h3>
<p>To have your account and data deleted:</p>
<ul><li>The owner of your company contacts the ricemill support team.</li><li>Give the company name and the registered phone number.</li><li>After we confirm the owner, the account and its data are deleted.</li></ul>
<p>Records that the law requires may be kept for as long as needed. Deleted data cannot be restored.</p>`,
    sinhala: `<h3>අප රැස් කරන දත්ත</h3>
<ul><li>ඔබේ නම, දුරකථන අංකය, විද්‍යුත් තැපෑල සහ සමාගමේ විස්තර.</li><li>ඔබ ඇතුළත් කරන ව්‍යාපාරික වාර්තා: ගනුදෙනුකරුවන්, ගනුදෙනු, තොග, ගෙවීම් සහ වියදම්.</li><li>Google මගින් ඇතුළු වන්නේ නම්, ඔබේ Google නම සහ විද්‍යුත් තැපෑල.</li></ul>
<h3>භාවිතය</h3>
<ul><li>මෙම දත්ත භාවිත කරන්නේ යෙදුමේ සේවාව ලබා දීමට පමණි. අපි ඒවා විකුණන්නේ නැත.</li><li>ඔබේ වාර්තා දැකිය හැක්කේ ඔබේ සමාගමේ පරිශීලකයින්ට සහ සේවාව පවත්වාගෙන යන පරිපාලකයින්ට පමණි.</li><li>ඔබ වෙළඳපොළේ පළ කරන මිල සහ දැන්වීම්, ඔබේ සම්බන්ධතා විස්තර සමඟ, අනෙක් සමාගම්වලට පෙනේ.</li></ul>
<h3>ආරක්ෂාව</h3>
<ul><li>දත්ත සංකේතනය කළ සම්බන්ධතාවක් (HTTPS) හරහා යවනු ලබන අතර අපගේ සේවාදායකයේ සහ දත්ත සමුදා සැපයුම්කරු ළඟ ගබඩා වේ. මුරපද කියවිය හැකි ආකාරයෙන් ගබඩා නොකෙරේ.</li></ul>
<p>ඔබට ඔබේ දත්ත නිවැරදි කිරීමට හෝ මකා දැමීමට ricemill සහාය කණ්ඩායමෙන් ඉල්ලිය හැක.</p>
<h3>ගිණුම සහ දත්ත මකා දැමීම</h3>
<p>ඔබේ ගිණුම සහ දත්ත මකා දැමීමට:</p>
<ul><li>ඔබේ සමාගමේ හිමිකරු ricemill සහාය කණ්ඩායම අමතන්න.</li><li>සමාගමේ නම සහ ලියාපදිංචි දුරකථන අංකය ලබා දෙන්න.</li><li>හිමිකරු බව තහවුරු කළ පසු ගිණුම සහ දත්ත මකා දමනු ලැබේ.</li></ul>
<p>නීතියෙන් තබා ගත යුතු වාර්තා අවශ්‍ය කාලය තුළ තබා ගත හැක. මකා දැමූ දත්ත නැවත ලබා ගත නොහැක.</p>`
  },
  '/terms': {
    title: 'Terms &amp; Conditions',
    subtitle: 'නියම සහ කොන්දේසි',
    english: `<ul><li>You are responsible for keeping your account and password safe.</li><li>You must make sure that the weights, prices and payments you enter are correct.</li><li>Reports help with business decisions but do not replace an accountant’s advice.</li><li>Each company is responsible for what it publishes in the marketplace.</li><li>Accounts used unlawfully or abusively may be suspended.</li></ul>`,
    sinhala: `<ul><li>ඔබේ ගිණුම සහ මුරපදය ආරක්ෂා කර ගැනීම ඔබේ වගකීමකි.</li><li>ඔබ ඇතුළත් කරන බර, මිල සහ ගෙවීම් නිවැරදි බව ඔබ තහවුරු කරගත යුතුය.</li><li>වාර්තා ව්‍යාපාරික තීරණවලට සහාය පිණිස වන අතර, ගිණුම්කරුවෙකුගේ උපදෙස් වෙනුවට භාවිත නොකළ යුතුය.</li><li>වෙළඳපොළේ දැන්වීම් සඳහා ඒවා පළ කරන සමාගම වගකිව යුතුය.</li><li>නීති විරෝධී හෝ අනිසි භාවිතයේදී ගිණුම අත්හිටුවිය හැක.</li></ul>`
  }
}

const link = (path, label, here) => `<a href="${path}"${path === here ? ' aria-current="page"' : ''}>${label}</a>`

const render = (path, { title, subtitle, english, sinhala }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${path === '/' ? 'ricemill: rice mill management' : `${title} | ricemill`}</title>
<style>${STYLE}</style>
</head>
<body>
<header><div>
<nav>${link('/', 'ricemill', path)}${link('/privacy', 'Privacy', path)}${link('/terms', 'Terms', path)}</nav>
<h1>${title}</h1>
<p>${subtitle}</p>
</div></header>
<main>
${english}
<section lang="si">
<h2>සිංහල</h2>
${sinhala}
</section>
</main>
<footer>
<div>Questions, or to correct or delete your data:</div>
<a href="mailto:${CONTACT}">${CONTACT}</a>
<div>Last updated ${UPDATED}</div>
</footer>
</body>
</html>`

const router = express.Router()
for (const [path, page] of Object.entries(PAGES)) {
  const html = render(path, page)
  router.get(path, (req, res) => res.set('Cache-Control', 'public, max-age=3600').type('html').send(html))
}

module.exports = router
