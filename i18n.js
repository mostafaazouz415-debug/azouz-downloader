// Arabic is the source text; this maps it to English. test.js fails if a string is missing.
const WORDS = {
  ' إطار': ' fps', ' بسرعة ': ', ', ' ث': 's', ' جيجا': ' GB', ' د ': 'm ', ' د': 'm', ' س ': 'h ', ' فيديو': ' videos', ' ميجا': ' MB', '، ': ', ',
  'إيقاف': 'Pause', 'استكمال': 'Resume', 'افتح مكان الملف': 'Show in folder', 'اكتمل': 'Done',
  'البرنامج مقفول. افتحه من تاني.': 'The program is closed. Open it again.', 'زرار المتصفح': 'Browser button', 'زرار التحميل فوق الفيديوهات': 'Download button over videos', 'آخر خطوة، بتتعمل مرة واحدة. المتصفح بيطلب موافقتك عشان يضيف الزرار.': 'One last step, done once. The browser needs your approval to add the button.', 'افتح صفحة الإضافات': 'Open the extensions page', 'صورة بتوضح مكان الخطوات': 'Picture showing where each step is', 'م. مصطفى عزوز': 'Eng. Mostafa Azouz', 'ادعوا لوالدي ولموتى المسلمين بالرحمة': 'Please pray for mercy for my father and all departed Muslims', 'انسخ الرابط': 'Copy link', 'لو الصفحة مفتحتش، انسخ الرابط ده والصقه فوق في Chrome ودوس Enter:': 'If the page did not open, copy this link, paste it at the top of Chrome and press Enter:', 'انسخ المسار ده، والصقه في خانة Folder ودوس Select Folder.': 'Copy this path, paste it in the Folder box and press Select Folder.', 'انسخ المسار': 'Copy path', 'اتنسخ': 'Copied', 'بعدين': 'Later', 'الزرار اتضاف وشغال. افتح أي فيديو وجرّبه.': 'The button is added and working. Play any video to try it.', 'فعّل مفتاح Developer mode من فوق.': 'Turn on Developer mode at the top.', 'دوس زرار Load unpacked اللي هيظهر.': 'Press the Load unpacked button that appears.', 'تمام': 'OK', 'الأداة مقفولة. شغّلها من أيقونة Azouz Downloader وابعت الفيديو تاني.': 'The tool is closed. Open Azouz Downloader and send the video again.',
  'المتصفح منع شباك التأكيد. اسمح بالـ popups للصفحة دي وجرّب تاني.': 'The browser blocked the confirm window. Allow popups for this page and try again.',
  'الملف الأصلي': 'Original file', 'الموقع مش محددها': 'Not given by the site', 'امسح الملف': 'Delete file', 'بحسبها...': 'Checking...', 'تشيل التحميل ده وتمسح الجزء اللي نزل؟': 'Remove this download and delete the part already saved?',
  'تمسح الملف من جهازك؟ هيروح لسلة المحذوفات.': 'Delete this file? It will go to the Recycle Bin.', 'حوالي ': 'About ', 'شغّل': 'Play', 'شيل التحميل': 'Remove download',
  'شيل من القايمة بس': 'Remove from list only', 'صوت بس': 'Audio only', 'في الانتظار': 'Waiting', 'فيه لينكات مش صحيحة، راجعها. لازم تبدأ بـ https وتكون كاملة.': 'Some links are not valid. Use full links that start with https.',
  'قايمة فيها ': 'Playlist, ', 'محرك المواقع مش متثبت، فاللينكات المباشرة بس هي اللي هتشتغل. اقفل البرنامج من جنب الساعة وافتحه تاني.': 'The site engine is missing, so only direct links work. Quit the program from the clock area and open it again.',
  'مش معروفة': 'Unknown', 'مفيش تحميلات شغالة': 'No active downloads',
  'عندك مشكلة أو اقتراح؟ كلّمني:': 'Problem or suggestion? Contact me:', 'نسخ': 'Copy', 'تليجرام': 'Telegram',
  'أعلى جودة': 'Best quality', 'الجودة': 'Quality', 'الصق لينك فوق، أو كذا لينك كل واحد في سطر.': 'Paste a link above, or several links, one per line.', 'المدة': 'Length', 'المساحة': 'Size', 'المكان': 'Save to',
  'بجيب معلومات الفيديو': 'Getting video details', 'تحميل فيديو': 'Download video', 'جرّب تاني': 'Try again', 'جودة 1080': '1080p', 'جودة 480': '480p', 'جودة 720': '720p', 'حمّل': 'Download', 'صوت بس MP3': 'Audio only MP3', 'غيّر المكان': 'Change folder',
  'لأ، إلغاء': 'Cancel', 'عزوز داونلودر': 'Azouz Downloader', 'شيل': 'Remove', 'غيّر الجودة': 'Change quality', 'لينكات الفيديوهات': 'Video links', 'نسبة التحميل': 'Download progress',
  'الكل': 'All', 'بيتحمّل': 'Downloading', 'للاستكمال': 'Resumable', 'مكتمل': 'Completed', 'القوايم': 'Lists', 'التحميلات': 'Downloads', 'أزرار التحميلات': 'Download actions', 'السرعة الكلية': 'Total speed',
  'كمّل الكل': 'Resume all', 'وقّف الكل': 'Pause all', 'شيل المكتمل': 'Clear done', 'فولدر التحميلات': 'Downloads folder', 'الفولدر': 'Folder', 'المزيد': 'More', 'رتّب حسب': 'Sort by', 'دوّر في الأسماء': 'Search names', 'اقفل التنبيه': 'Dismiss',
  'الاسم': 'Name', 'الحالة': 'Status', 'السرعة': 'Speed', 'اتضاف': 'Added', 'خلص': 'Finished', 'الإجراء': 'Action', 'دلوقتي': 'now', 'متوسط': 'average', 'الصق لينك أو أكتر، كل واحد في سطر': 'Paste one or more links, one per line',
  ' كيلو': ' KB', '/ث': '/s', ' م': ' PM', ' ص': ' AM', 'النهارده': 'Today', 'امبارح': 'Yesterday',
  'نزل {x}': '{x} so far', 'فاضل {t}': '{t} left', 'فاضل {x}': '{x} to go', 'متوقف': 'Paused', 'وقف': 'Stopped', 'محفوظ {x}': '{x} saved', 'هيبدأ من الأول': 'Starts over', 'اللينك انتهى': 'Link expired', 'في {t}': 'in {t}', 'شغال {n}، في الانتظار {w}': '{n} active, {w} waiting',
  'التفاصيل': 'Details', 'اختار تحميل عشان تشوف تفاصيله': 'Select a download to see its details', 'كمّل من {p}': 'Resume from {p}', 'ابدأ من الأول': 'Start over', 'محفوظ {x} من {y}': '{x} of {y} saved', 'محفوظ {x} من {y}، هيكمّل من هنا': '{x} of {y} saved, resumes from here', 'نزل {x} من {y}': '{x} of {y} downloaded',
  'الموقع ده مش بيدعم الاستكمال، فهيبدأ من الأول.': 'This site does not support resuming, so it starts over.', 'بدأ': 'Started', 'وقت التحميل': 'Download time', 'متوسط السرعة': 'Average speed', 'أعلى سرعة': 'Top speed', 'الموقع': 'Site', 'مش متسجل': 'Not recorded', 'لسه': 'Not yet', 'متحدد {n}': '{n} selected',
  'لينك جديد': 'New link', 'الصق اللينك الجديد هنا': 'Paste the new link here', 'كمّل باللينك ده': 'Resume with this link', 'نزّله كتحميل جديد': 'Download it as a new one', 'بتأكد إنه نفس الملف...': 'Checking that it is the same file...',
  'اللينك انتهت صلاحيته. محفوظ {x} من {y}، هات لينك جديد لنفس الملف وهيكمّل عليهم.': 'The link expired. {x} of {y} are saved: add a new link to the same file to continue from there.', 'تمام، هو نفس الملف. بيكمّل من {p}.': 'It is the same file. Resuming from {p}.', 'تمام، اللينك اتغيّر.': 'Done, the link was replaced.',
  'شيل من القايمة': 'Remove from list', 'امسح الملفات': 'Delete files', 'الملف: {n}.': 'File: {n}.', 'الملف: {n}، محفوظ منه {x}.': 'File: {n}, {x} saved.', 'الملف: {n}، مساحته {x}.': 'File: {n}, {x}.', 'المساحة: {x}.': 'Size: {x}.', 'الملفات اللي خلصت هتفضل على جهازك.': 'Finished files stay on your computer.',
  'تشيل {n} وتمسح الأجزاء اللي نزلت؟': 'Remove {n} and delete the parts already saved?', 'تمسح {n} من جهازك؟ هيروحوا لسلة المحذوفات.': 'Delete {n}? They will go to the Recycle Bin.', 'تشيل كل المكتمل من القايمة؟ الملفات نفسها هتفضل على جهازك.': 'Clear all completed downloads from the list? The files stay on your computer.',
  'تحميل واحد': '1 download', 'تحميلين': '2 downloads', '{n} تحميلات': '{n} downloads', '{n} تحميل': '{n} downloads', 'ملف واحد': '1 file', 'ملفين': '2 files', '{n} ملفات': '{n} files', '{n} ملف': '{n} files',
  'مفيش تحميلات لسه.': 'No downloads yet.', 'مفيش حاجة بتتحمّل دلوقتي.': 'Nothing is downloading.', 'عندك تحميل واحد وقف قبل ما يخلص.': '1 stopped before finishing.', 'عندك {n} وقفوا قبل ما يخلصوا.': '{n} stopped before finishing.',
  'مفيش حاجة واقفة.': 'Nothing is stopped.', 'اللي توقفه أو النت يقطعه هتلاقيه هنا، ومعاه الجزء اللي نزل.': 'Anything you pause, or that loses its connection, waits here with what is already saved.', 'لسه مفيش حاجة خلصت.': 'Nothing finished yet.', 'كل تحميل يخلص هييجي هنا بتاريخه وسرعته.': 'Each finished download appears here with its date and speed.',
  'مفيش نتيجة لـ «{q}».': 'No results for "{q}".', 'دوّرنا في «{l}» بس.': 'Searched in {l} only.', 'دوّر في الكل': 'Search all',
};
// Server messages, matched anywhere because some carry a path, a code or an inner message.
const ERRORS = {
  'الملف ده المتصفح هو اللي هينزّله.': 'The browser will download this file itself.',
  'مش قادر أوصل لمكان الحفظ: ': 'Cannot reach the save folder: ', 'اللينك انتهت صلاحيته أو الموقع رفضه. افتح الصفحة تاني وابعت الفيديو من جديد.': 'The link expired or the site refused it. Open the page again and resend the video.',
  'السيرفر رد بكود ': 'the server answered with code ', 'الاتصال اتقطع': 'the connection dropped', 'التحميل وقف: ': 'Download stopped: ', '. دوس استكمال لما النت يرجع.': '. Press Resume when you are back online.',
  'محرك المواقع مش متثبت. اقفل البرنامج وافتحه تاني.': 'The site engine is missing. Quit the program and open it again.',
  'بيهانس مش بيسمح بالتحميل من لينك الصفحة. شغّل الفيديو في Chrome ودوس زرار «حمّل الفيديو» اللي فوقه.': 'Behance does not allow downloads from the page link. Play the video in Chrome and press the "Download video" button over it.',
  'الفيديو محمي بـ DRM ومش هينفع يتحمّل.': 'This video is DRM protected and cannot be downloaded.', 'المحرك وقف بكود ': 'The engine stopped with code ', 'ملقتش Chrome ولا Edge على الجهاز.': 'Chrome or Edge was not found on this computer.', 'الطلب ده خلص. ابعت الفيديو من جديد.': 'This request is finished. Send the video again.',
  'معرفتش أجيب معلومات الفيديو.': 'Could not get the video details.', 'مفيش فيديو في الصفحة دي.': 'There is no video on this page.', 'اللينك مش صحيح': 'The link is not valid', 'شباك اختيار المكان مفتوح بالفعل.': 'The folder window is already open.',
  'الملف مش موجود. غالبًا اتنقل أو اتمسح أو اتغيّر اسمه.': 'File not found. It was probably moved, deleted or renamed.', 'الملف متمسحش. اقفله لو مفتوح في برنامج تاني وجرّب تاني.': 'The file was not deleted. Close it if another program is using it and try again.',
  'الملف اتغيّر على السيرفر أو السيرفر مبقاش بيقبل الاستكمال. اللي نزل محفوظ: غيّر اللينك، أو امسح التحميل وضيفه من جديد.': 'The file changed on the server, or the server no longer allows resuming. What you downloaded is kept: change the link, or remove the download and add it again.',
  'التحميل ده خلص أو اتمسح من القايمة.': 'This download has finished or was removed from the list.',
  'التحميل ده جاي من صفحة موقع، ومينفعش أتأكد إن اللينك الجديد لنفس الفيديو. اللي نزل محفوظ زي ما هو، وضيف اللينك كتحميل جديد.': 'This download comes from a web page, so the new link cannot be checked against it. What you downloaded is untouched; add the link as a new download.',
  'اللينك الجديد مش شغال أو مش لينك ملف مباشر. اللي نزل محفوظ زي ما هو.': 'The new link does not work or is not a direct file link. What you downloaded is untouched.',
  'السيرفر ده مش بيقبل الاستكمال، فاللينك متغيّرش. اللي نزل محفوظ زي ما هو.': 'This server does not allow resuming, so the link was not changed. What you downloaded is untouched.',
  'اللينك الجديد لملف تاني غير اللي بيتحمّل، فاللينك متغيّرش. اللي نزل محفوظ زي ما هو.': 'The new link is for a different file, so the link was not changed. What you downloaded is untouched.',
};
const EN = globalThis.document?.documentElement.lang === 'en';
const T = s => (EN && Object.hasOwn(WORDS, s) ? WORDS[s] : s);
const E = s => (EN && s ? Object.entries(ERRORS).reduce((m, [a, e]) => m.replace(a, () => e), s) : s);
function tr(root) { // translate static markup once
  if (!EN) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) { const n = w.currentNode, s = n.data.trim(); if (Object.hasOwn(WORDS, s)) n.data = WORDS[s]; }
  for (const e of root.querySelectorAll('[aria-label],[title],[alt]')) for (const a of ['aria-label', 'title', 'alt']) if (e.hasAttribute(a)) e.setAttribute(a, T(e.getAttribute(a)));
}
