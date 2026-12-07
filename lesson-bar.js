// Next-lesson bar: a fixed bar across the top of the page for students and
// parents who have signed in with an emailed link ("Next lesson on Thu, Nov 6
// at 4:00 PM for 60 min", a countdown under 24 hours, and a Zoom button from
// 30 minutes before). Signed in with no lessons booked, it has a
// button to the availability page instead. Signed out, nothing shows.
//
// The sign-in box goes wherever the page has <div id="next-lesson-box"></div>
// (login.html). The backend is the "Student sign-in" Apps Script web app.
//
// Signed in, a "Contact me" tab sits on the right edge of the same pages. Its
// phone number comes only from the signed-in answer, scrambled, and is drawn
// as a picture, so it's never text in the site's files or the page.
//
// Signed in, the availability calendar (snippets/availability.html, on the home
// page and availability.html) also shows the family's own lessons, like the
// portal draft does: blocks over the week, a dot on the mini calendar's days.
//
// Signed in, on a student's birthday the pages get birthday decorations (see
// "birthday decorations" below).
//
// Previews without signing in: ?lessonbar=sample | soon | live | family | today | none | loading | stale | birthday
(function () {
	var API = 'https://script.google.com/macros/s/AKfycbz0z19vvsQdhKimWMDE9T2rO-bX88sMF_DhYBMal9B7enM4x6WSHoNzjacXZPrml7X3/exec';   // the Apps Script web app's /exec URL; empty: only ?lessonbar previews work
	var TOKEN_KEY = 'tk-lesson-token', DATA_KEY = 'tk-lesson-bar', HEIGHT_KEY = 'tk-lesson-bar-h';
	var REFRESH_MS = 5 * 60 * 1000;   // ask again this often, and on page loads after this long
	var ZOOM_OPENS_MS = 30 * 60 * 1000;
	var STALE_MS = 15 * 60 * 1000;   // a saved answer older than this isn't shown as fact
	var RECHECK_MS = 60 * 1000;      // back on the page after this long: ask again
	var MANUAL_GAP_MS = 10 * 1000;   // the refresh button works this often
	// Signed in, the navbar's Login becomes Book Lessons (lessons.html), and the booking extras show
	var BOOK_LIVE = true;

	var store = {
		get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
		set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
		del: function (k) { try { localStorage.removeItem(k); } catch (e) {} },
	};
	var params = new URLSearchParams(location.search);
	var preview = params.get('lessonbar');
	// the Book page (lessons.html, <html data-lb-page="book">) draws the family's
	// lessons on its own calendar and is where booking happens: no calendar hook,
	// no "Browse Availability" button there
	var BOOK_PAGE = document.documentElement.getAttribute('data-lb-page') === 'book';
	var fed = null;   // a page's own (sample) data, from lessonBar.feed()
	var state = { data: null, at: 0, failed: false, busy: false, manualAt: 0 };   // data: { email, students, next: {start, end, student} | null, lessons: [{start, end, student}], zoom }

	// ---------- styles ----------
	var css = ''
		+ ':root { --lb-h: 0px; }'
		+ '.lesson-bar { position: fixed; top: 0; left: 0; right: 0; z-index: 110; min-height: 46px; box-sizing: border-box;'
		+ ' display: flex; align-items: center; justify-content: center; gap: 10px; padding: 6px 24px;'
		+ ' background: #3C303E; color: #F5EEE2; font-size: 0.95em; line-height: 1.2; white-space: nowrap; overflow: hidden; }'
		+ '.lesson-bar[hidden] { display: none; }'
		+ '.lesson-bar .lb-row { display: flex; align-items: baseline; gap: 0 0.3em; }'
		+ '.lesson-bar .lb-end::after { content: "."; font-family: Arial, sans-serif; font-size: calc(1em / 1.1); color: #F5EEE2; }'
		+ '.lesson-bar .lb-plain .lb-end::after { content: none; }'
		+ '.lesson-bar a.lb-portal { color: #FB8C73; text-decoration: underline; }'
		+ '.lesson-bar .lb-meta { position: absolute; right: 14px; top: 50%; transform: translateY(-50%); display: flex; align-items: center; gap: 8px; font-size: 0.72em; }'
		+ '.lesson-bar .lb-ago { opacity: 0.65; }'
		+ '.lesson-bar .lb-refresh, .lesson-bar .lb-refresh:hover { margin: 0; padding: 0; border: 0; background: none; color: inherit; font-size: 1.18em; line-height: 1; cursor: pointer; opacity: 0.65; }'
		+ '.lesson-bar .lb-refresh:hover { opacity: 1; }'
		+ '.lesson-bar .lb-refresh i { min-width: 0; }'
		+ '.lesson-bar .lb-date, .lesson-bar .lb-count { font-family: Freeman, sans-serif; font-size: 1.1em; color: #FB8C73; }'
		+ '.lesson-bar .lb-count { font-variant-numeric: tabular-nums; }'
		+ '.lesson-bar .lb-u { font-size: 0.72em; margin-left: 1px; }'
		+ '.lesson-bar .lb-btn { flex: none; display: inline-flex; align-items: center; gap: 6px; height: 24px; box-sizing: border-box; padding: 0 12px;'
		+ ' border-radius: 999px; border: 1.5px solid transparent; color: #fff; font-weight: bold; line-height: 1; text-decoration: none; font-size: 0.9em; transition: filter 0.2s; }'
		+ '.lesson-bar .lb-btn:hover { filter: brightness(1.1); color: #fff; }'
		+ '.lesson-bar .lb-btn i { min-width: 0; }'
		+ '.lesson-bar .lb-zoom { background: #2D8CFF; }'
		+ '.lesson-bar .lb-browse { background: var(--button-bg, #b3462f); color: var(--button-text, #FFF6EC); border: none; border-radius: 7px; text-shadow: 1px 1px 2px rgba(0,0,0,0.6); box-shadow: 2px 2px 3px var(--shadow, rgba(0,0,0,0.25)); transition: background-color 0.2s; }'
		+ '.lesson-bar .lb-browse:hover { background: var(--button-bg-hover, #a8412b); color: var(--button-text, #FFF6EC); filter: none; }'
		+ '.lesson-bar .lb-tshort, .lesson-bar .lb-a8, .lesson-bar .lb-mshort, .lesson-bar .lb-a6 { display: none; }'
		// "No upcoming lessons": the button says just "Availability" at f6, before going icon-only at f7
		+ '.lesson-bar[data-fit="f6"] .lb-a6 { display: inline; }'
		+ '.lesson-bar[data-fit="f1"] .lb-f1,'
		+ '.lesson-bar[data-fit="f2"] :is(.lb-f1, .lb-f2),'
		+ '.lesson-bar[data-fit="f3"] :is(.lb-f1, .lb-f2, .lb-f3),'
		+ '.lesson-bar[data-fit="f4"] :is(.lb-f1, .lb-f2, .lb-f3, .lb-mlong),'
		+ '.lesson-bar[data-fit="f5"] :is(.lb-f1, .lb-f2, .lb-f3, .lb-mlong, .lb-f5),'
		+ '.lesson-bar[data-fit="f6"] :is(.lb-f1, .lb-f2, .lb-f3, .lb-mlong, .lb-f5, .lb-tfull),'
		+ '.lesson-bar[data-fit="f7"] :is(.lb-f1, .lb-f2, .lb-f3, .lb-mlong, .lb-f5, .lb-tfull, .lb-f7),'
		+ '.lesson-bar[data-fit="f8"] :is(.lb-f1, .lb-f2, .lb-f3, .lb-mlong, .lb-f5, .lb-tfull, .lb-f7, .lb-f8) { display: none; }'
		+ '.lesson-bar:is([data-fit="f6"], [data-fit="f7"], [data-fit="f8"]) .lb-tshort, .lesson-bar[data-fit="f8"] .lb-a8,'
		+ '.lesson-bar:is([data-fit="f4"], [data-fit="f5"], [data-fit="f6"], [data-fit="f7"], [data-fit="f8"]) .lb-mshort { display: inline; }'
		+ '@media (max-width: 640px) { .navbar .lb-my { display: none; } }'   // the navbar's "My Class Notes" as "Class Notes" on phones, for room
		+ '@media (max-width: 640px) { .lesson-bar { min-height: 42px; padding: 6px 14px; font-size: 0.85em; gap: 8px; } .lesson-bar .lb-btn { padding: 0 10px; } }'
		+ ':root[data-theme="dark"] .lesson-bar { border-bottom: 1px solid #ffffff24; }'
		+ '@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) .lesson-bar { border-bottom: 1px solid #ffffff24; } }'
		+ 'body.has-lesson-bar { padding-top: var(--lb-h); }'
		+ 'body.has-lesson-bar .navbar { top: calc(20px + var(--lb-h)); }'
		+ 'html.lb-early body { padding-top: var(--lb-h); }'
		+ 'html.lb-early body .navbar { top: calc(20px + var(--lb-h)); }'
		+ 'html.lb-early body::before { content: ""; position: fixed; top: 0; left: 0; right: 0; height: var(--lb-h); background: #3C303E; z-index: 109; }'
		// signed in: My Class Notes takes Get Started's place in the navbar (navNotes)
		+ 'html.lb-linked .navbar #call:not([data-lb-href]) { visibility: hidden; }'
		+ 'html.lb-linked .navbar .nav-dropdown-menu #mynotes { display: none; }'
		+ 'html.lb-linked.lb-book .navbar #login:not([data-lb-href]) { visibility: hidden; }'
		// its text gets the hero's pink-to-coral gradient (.color in style.css, set in navNotes)
		// the sign-in box on login.html
		+ '#next-lesson-box { scroll-margin-top: 140px; margin: 0 0 1em; padding: 16px 20px; border: 1.5px solid var(--surface-border); border-radius: 20px; background: var(--color3); line-height: 1.45; box-shadow: 1px 1px 10px var(--tint-4, #00000020); }'
		+ ':root[data-theme="dark"] #next-lesson-box { box-shadow: none; }'
		+ '@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) #next-lesson-box { box-shadow: none; } }'
		+ '#next-lesson-box h3 { margin: 0 0 6px; font-size: 1.1em; }'
		+ '#next-lesson-box h3.ls-head { display: flex; align-items: center; gap: 12px; margin-bottom: 8px; }'
		+ '#next-lesson-box .ls-photo { flex: none; width: 52px; height: 52px; }'
		+ '@media (max-width: 480px) { #next-lesson-box .ls-photo { width: 42px; height: 42px; } #next-lesson-box h3.ls-head { gap: 10px; } }'
		+ '#next-lesson-box .ls-beta { background: #d9e6f5; color: #1f5a96; font-family: Arial, sans-serif; font-size: 70%; font-weight: bold; letter-spacing: 0.05em; padding: 1px 7px; border-radius: 999px; vertical-align: middle; margin-left: 4px; white-space: nowrap; }'
		+ ':root[data-theme="dark"] #next-lesson-box .ls-beta { background: #1f3550; color: #9cc6f2; }'
		+ '@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) #next-lesson-box .ls-beta { background: #1f3550; color: #9cc6f2; } }'
		+ '#next-lesson-box p { margin: 6px 0; font-size: 14px; line-height: 21px; }'
		+ '#next-lesson-box form { display: flex; justify-content: center; gap: 8px; flex-wrap: wrap; margin-top: 10px; }'
		+ '#next-lesson-box input { flex: 1 1 200px; min-width: 0; font-family: Freeman, sans-serif; font-size: 20px; color: var(--color1); background-color: var(--tint-1); border: 1px solid var(--color1); border-radius: 999px; padding: 11px 14px; }'
		+ '#next-lesson-box input::placeholder { color: var(--color1); opacity: 0.5; }'
		+ '#next-lesson-box button { font: inherit; font-weight: bold; cursor: pointer; background: var(--button-bg); color: var(--button-text, #fff); }'
		+ '#next-lesson-box button:hover { background: var(--button-bg-hover); }'
		+ '#next-lesson-box button:disabled { opacity: 0.6; cursor: default; }'
		+ '#next-lesson-box .ls-link { background: none; color: var(--link, inherit); padding: 0; font-weight: normal; text-decoration: underline; }'
		+ '#next-lesson-box .ls-link:hover { background: none; }'
		+ '#next-lesson-box .ls-acct { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px 12px; margin: 6px 0; }'
		+ '#next-lesson-box .ls-acct .ls-link { flex: none; margin: 0; font-size: 13px; }'
		+ '#next-lesson-box .ls-err { color: #d4553f; }'
		+ '#next-lesson-box a.ls-book { display: inline-flex; align-items: center; gap: 6px; margin: 2px 0 4px; padding: 8px 16px; border-radius: 999px; background: var(--button-bg); color: var(--button-text, #fff); font-weight: bold; text-decoration: none; transition: background 0.2s; }'
		+ '#next-lesson-box a.ls-book:hover { background: var(--button-bg-hover); color: var(--button-text, #fff); }'
		+ '#next-lesson-box a.ls-book i { min-width: 0; }'
		+ '#next-lesson-box .ls-feedback { margin-top: 10px; }'
		+ '#next-lesson-box p.ls-status { font-size: 12px; line-height: 18px; opacity: 0.65; }'
		+ '#next-lesson-box.ls-shut { cursor: pointer; }'
		+ '#next-lesson-box .ls-go { margin: 0; color: var(--defaultlink); }'
		+ '#next-lesson-box .ls-go i { min-width: 0; font-size: 0.75em; }'
		+ '#next-lesson-box #ls-bonus { margin: 4px 0 0; padding-left: 20px; }'
		+ '#next-lesson-box #ls-bonus li { margin: 3px 0; font-size: 14px; line-height: 21px; }'
		+ '#next-lesson-box .ls-extras { margin: 4px 0 10px; padding-left: 20px; text-align: left; }'
		+ '#next-lesson-box .ls-extras li { margin: 3px 0; font-size: 14px; line-height: 21px; }'
		+ '#next-lesson-box .ls-opening { animation: ls-open 0.2s ease-out; }'
		+ '@keyframes ls-open { from { opacity: 0; transform: translateY(-6px); } }'
		+ '#next-lesson-box .ls-who { display: inline-flex; align-items: center; gap: 5px; max-width: 100%; font-size: 13px; box-sizing: border-box; padding: 3px 4px 3px 9px; border: 1px solid var(--tint-3); border-radius: 999px; background: var(--tint-1); overflow-wrap: anywhere; }'
		+ '#next-lesson-box .ls-on { flex: none; display: inline-flex; align-items: center; gap: 3px; padding: 1px 6px; border-radius: 999px; background: #3a9d5d; color: #fff; font-family: Arial, sans-serif; font-size: 11px; font-weight: bold; }'
		+ '#next-lesson-box .ls-on i { min-width: 0; }'
		+ '#next-lesson-box .ls-on .ls-tb { display: block; width: 13px; height: 13px; margin: -1px 0 -1px -5px; }'   // the TutorBird bird in place of the tick
		// dark mode: deep green with near-white text (about 7.5:1; white on the light-mode green is too faint there)
		+ ':root[data-theme="dark"] #next-lesson-box .ls-on { background: #1f5f32; color: #f2fff5; }'
		+ '@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) #next-lesson-box .ls-on { background: #1f5f32; color: #f2fff5; } }'
		+ '#next-lesson-box .ls-warn { font-size: 0.85em; font-weight: bold; color: #b02a1e; }'
		+ ':root[data-theme="dark"] #next-lesson-box .ls-warn { color: #ff9a8c; }'
		+ '@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) #next-lesson-box .ls-warn { color: #ff9a8c; } }'
		// the family's lessons on the availability calendar (as on the portal draft)
		+ '.lb-mine { position: absolute; left: 1px; right: 0; z-index: 3; display: flex; align-items: center; padding: 0; overflow: hidden; pointer-events: none;'
		+ ' background: var(--button-bg); color: var(--button-text); font-size: 10px; line-height: 1.2; white-space: nowrap; text-align: center; }'
		+ '.lb-mine > span { flex: 1 1 auto; min-width: 0; overflow: hidden; padding: 0 1px; align-self: stretch; display: flex; align-items: center; justify-content: center; }'
		+ '.lb-mine > span:first-child { flex: 0 0 66%; }'
		+ '.lb-mine > span:only-child { flex: 1 1 auto; }'
		+ '@media (min-width: 900px) { .lb-mine > span:first-child { flex-basis: 56%; } }'
		+ '.lb-mine > .lb-mine-len { flex: 1 1 0; align-self: center; }'
		+ '.lb-mine > .lb-mine-len.is-stack { flex-direction: column; line-height: 1.05; }'
		+ '.lb-mine .lb-mine-unit { font-size: 0.85em; }'
		+ '.lb-mine.is-col { flex-direction: column; justify-content: center; line-height: 1.1; } .lb-mine.is-col > span { flex: none !important; align-self: stretch; }'
		+ '.lb-mine.is-past { background: var(--tint-4); color: var(--color1); opacity: 0.8; }'
		+ '.legend-swatch.lb-mine-key { background: var(--button-bg); }'
		+ '.mini-cal-day .lb-mini-dot { position: absolute; left: 50%; bottom: 1px; width: 4px; height: 4px; margin-left: -2px; border-radius: 50%; background: var(--button-bg); pointer-events: none; }'
		+ '#next-lesson-box .ls-diagram { display: block; width: 100%; max-width: 280px; height: auto; margin: 10px auto; }'
		// the contact tab on the right edge, and the panel it opens
		// (a page with its own side tab moves this one with --lb-ct-top, and sets body.lb-panel-open
		// while its own panel is open: this tab steps aside then; body.lb-ct-open is the reverse)
		+ '.ct-tab { position: fixed; right: 0; top: var(--lb-ct-top, 50%); z-index: 100; transform: translateY(-50%) rotate(180deg); writing-mode: vertical-rl; transform-origin: center; white-space: nowrap;'
		+ ' font: inherit; font-weight: bold; letter-spacing: 0.05em; cursor: pointer; border: none; margin: 0; padding: 14px 8px; border-radius: 0 8px 8px 0;'
		+ ' background: var(--button-bg); color: var(--button-text, #fff); box-shadow: 1px -1px 8px var(--shadow, #00000030);'
		+ ' transition: background var(--transitiontime, 0.2s), transform 0.3s cubic-bezier(0.32, 0.72, 0, 1); }'
		+ '.ct-tab[hidden] { display: none; }'
		+ '.ct-tab.is-away, body.lb-panel-open .ct-tab:not(.is-open) { transform: translate(calc(100% + 12px), -50%) rotate(180deg); pointer-events: none; }'
		+ '.ct-tab:hover { background: var(--button-bg-hover); }'
		// open, the tab slides in with the panel, on its left edge
		+ '.ct-tab.is-open { transform: translate(calc(-1 * min(300px, 100vw - 32px)), -50%) rotate(180deg); }'
		// open, no shadow on the seam: the tab sits over the panel's shadow and casts none toward it
		// (the tab is turned 180°, so its own left edge faces the panel)
		+ '.ct-tab.is-open { z-index: 102; clip-path: inset(-20px -20px -20px 0); }'
		+ '.ct-tab:focus:not(:focus-visible) { outline: none; }'
		+ '.ct-tab i { display: inline-block; min-width: 0; transform: rotate(90deg); margin-bottom: 6px; }'
		// the headshot beside the panel's heading
		+ '.ct-panel h3 { display: flex; align-items: center; gap: 10px; }'
		// centred over the 18px icon column below: (40 - 18) / 2 = 11px out to the left
		+ '.ct-panel h3 img { flex: none; width: 40px; height: 40px; margin-left: -11px; border-radius: 50%; object-fit: cover; }'
		+ '.ct-panel { position: fixed; right: 0; top: var(--lb-ct-top, 50%); z-index: 101; transform: translate(105%, -50%); box-sizing: border-box; width: min(300px, calc(100vw - 32px)); padding: 18px;'
		+ ' border-radius: 12px 0 0 12px; background: var(--color3); color: var(--color1); box-shadow: -2px 2px 16px var(--shadow, #00000030);'
		+ ' border: 1px solid var(--surface-border); border-right: none; line-height: 1.4; transition: transform 0.3s cubic-bezier(0.32, 0.72, 0, 1), visibility 0.3s; visibility: hidden; }'
		+ '.ct-panel.open { transform: translate(0, -50%); visibility: visible; }'
		// as tall as the tab, which joins its left edge: one shape, rounded only on the tab's outer corners
		+ '.ct-panel { display: flex; flex-direction: column; justify-content: center; padding-top: 10px; padding-bottom: 10px; border-radius: 0; border-left: none; }'
		+ '.ct-panel h3 { margin-bottom: 6px; }'
		+ '.ct-panel .ct-row { margin: 4px 0; }'
		+ '.ct-panel .ct-row:last-child { margin-bottom: 0; }'
		+ '.ct-panel h3 { margin: 0 0 12px; font-family: Freeman, sans-serif; font-weight: normal; font-size: 1.3em; }'
		+ '.ct-panel .ct-x { position: absolute; top: 8px; right: 10px; margin: 0; padding: 2px 6px; border: none; background: none; cursor: pointer; font-size: 1.4em; line-height: 1; color: var(--color1); opacity: 0.6; }'
		+ '.ct-panel .ct-x:hover { opacity: 1; background: none; }'
		+ '.ct-panel .ct-row { display: flex; align-items: center; gap: 10px; margin: 8px 0; }'
		+ '.ct-panel .ct-row > i { flex: none; width: 18px; min-width: 0; text-align: center; opacity: 0.7; }'
		// the number is plain text, and a link (to start a text) only on phones
		+ '.ct-panel .ct-pick { margin: 0; padding: 0; border: none; background: none; color: var(--color1); font: inherit; cursor: text; text-align: left; position: relative; }'
		+ '.ct-panel .ct-pick:hover { background: none; }'
		+ '.ct-panel .ct-pick.is-link { color: var(--defaultlink, inherit); cursor: pointer; }'
		+ '.ct-panel .ct-pick.is-link:hover { text-decoration: underline; }'
		+ '.ct-panel canvas { display: block; }'
		+ '.ct-panel .ct-note { font-size: 0.85em; opacity: 0.7; white-space: nowrap; }'
		+ '.ct-panel .ct-copy { flex: none; margin: 0 0 0 auto; padding: 4px 6px; border: none; border-radius: 6px; background: none; color: var(--color1); font: inherit; font-size: 0.9em; line-height: 1; cursor: pointer; opacity: 0.6; position: relative; }'
		+ '.ct-panel .ct-copy:hover { opacity: 1; background: var(--tint-2); }'
		+ '.ct-panel .ct-copy i { min-width: 0; }'
		+ '.ct-panel .ct-copy .ct-done { left: auto; right: 0; }'
		+ '.ct-panel .ct-done { position: absolute; left: 0; bottom: 100%; padding: 2px 8px; border-radius: 6px; background: #3C303E; color: #F5EEE2; font-size: 12px; white-space: nowrap; }'
		// the Students menu's Book Lessons: the calendar icon in the same gradient as the
		// words, one gradient across both (the icon is a mask filled with the part of the
		// gradient under it; lbGradIcon lines that part up)
		+ '#next-lesson-box .ls-nav-name { font-family: freeman, sans-serif; font-size: 1.08em; letter-spacing: 0.01em; text-decoration: none; }'
		+ '#next-lesson-box a.ls-nav-name:hover { text-decoration: underline; text-decoration-color: rgb(175, 0, 105); }'
		+ '.lb-grad { display: inline-block; }'
		+ '.lb-grad .lb-ico { display: inline-block; width: 1.25em; height: 1em; vertical-align: -0.125em; background-image: linear-gradient(330deg, var(--color2), rgb(175, 0, 105)); background-repeat: no-repeat;'
		+ ' -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 448 512%27%3E%3Cpath d=%27M128 0c17.7 0 32 14.3 32 32V64H288V32c0-17.7 14.3-32 32-32s32 14.3 32 32V64h48c26.5 0 48 21.5 48 48v48H0V112C0 85.5 21.5 64 48 64H96V32c0-17.7 14.3-32 32-32zM0 192H448V464c0 26.5-21.5 48-48 48H48c-26.5 0-48-21.5-48-48V192zM329 305c9.4-9.4 9.4-24.6 0-33.9s-24.6-9.4-33.9 0l-95 95-47-47c-9.4-9.4-24.6-9.4-33.9 0s-9.4 24.6 0 33.9l64 64c9.4 9.4 24.6 9.4 33.9 0L329 305z%27/%3E%3C/svg%3E") center / contain no-repeat; mask: url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 448 512%27%3E%3Cpath d=%27M128 0c17.7 0 32 14.3 32 32V64H288V32c0-17.7 14.3-32 32-32s32 14.3 32 32V64h48c26.5 0 48 21.5 48 48v48H0V112C0 85.5 21.5 64 48 64H96V32c0-17.7 14.3-32 32-32zM0 192H448V464c0 26.5-21.5 48-48 48H48c-26.5 0-48-21.5-48-48V192zM329 305c9.4-9.4 9.4-24.6 0-33.9s-24.6-9.4-33.9 0l-95 95-47-47c-9.4-9.4-24.6-9.4-33.9 0s-9.4 24.6 0 33.9l64 64c9.4 9.4 24.6 9.4 33.9 0L329 305z%27/%3E%3C/svg%3E") center / contain no-repeat; }'
		// loading, on any page that has this file: three pulsing dots after the words
		// (.lb-dots), and a shimmering placeholder where the shape is known (.lb-skel)
		+ '.lb-dots { display: inline-flex; gap: 3px; margin-left: 5px; vertical-align: middle; }'
		+ '.lb-dots i { width: 5px; height: 5px; border-radius: 50%; background: var(--button-bg, #d46a53); animation: lb-dot 1.1s ease-in-out infinite; }'
		+ '.lb-dots i:nth-child(2) { animation-delay: 0.15s; } .lb-dots i:nth-child(3) { animation-delay: 0.3s; }'
		+ '@keyframes lb-dot { 0%, 80%, 100% { opacity: 0.25; transform: translateY(0); } 40% { opacity: 1; transform: translateY(-3px); } }'
		+ '.lb-skel { display: block; border-radius: 6px; background: linear-gradient(90deg, var(--tint-2, #0000000f) 0%, var(--tint-1, #00000008) 40%, var(--tint-2, #0000000f) 80%) 0 0 / 300% 100%; animation: lb-shimmer 1.4s linear infinite; }'
		+ '@keyframes lb-shimmer { from { background-position: 100% 0; } to { background-position: 0 0; } }'
		+ '@media (prefers-reduced-motion: reduce) { .lb-dots i { animation: lb-fade 2s ease-in-out infinite; transform: none; } .lb-skel { animation: lb-fade 2s ease-in-out infinite; background: var(--tint-2, #0000000f); } }'
		+ '@keyframes lb-fade { 50% { opacity: 0.5; } }'
		// the Unlink check: a small popup over a dimmed page, like the site's others
		+ '.lb-confirm { position: fixed; inset: 0; z-index: 400; display: flex; align-items: center; justify-content: center; padding: 16px; background: #0000008c; }'
		+ '.lb-confirm-card { box-sizing: border-box; width: 100%; max-width: 380px; padding: 20px 22px; border-radius: 12px; background: var(--color3); color: var(--color1); box-shadow: 0 10px 40px #00000059; }'
		+ '.lb-confirm-card h3 { margin: 0 0 0.5em; font-family: Freeman, sans-serif; font-weight: normal; }'
		+ '.lb-confirm-card p { margin: 0 0 1em; line-height: 1.45; }'
		+ '.lb-confirm-btns { display: flex; justify-content: flex-end; gap: 10px; flex-wrap: wrap; }'
		+ '.lb-confirm-btns button { margin: 0; padding: 8px 18px; border-radius: 999px; font: inherit; font-weight: bold; cursor: pointer; }'
		+ '.lb-confirm-no { background: none; color: var(--color1); border: 1px solid var(--color4); }'
		+ '.lb-confirm-no:hover { background: var(--tint-2); }'
		+ '.lb-confirm-yes { background: var(--button-bg); color: var(--button-text, #fff); border: 1px solid var(--button-bg); }'
		+ '.lb-confirm-yes:hover { background: var(--button-bg-hover); border-color: var(--button-bg-hover); }'
		+ '@media print { .ct-tab, .ct-panel { display: none; } }';
	var styleEl = document.createElement('style');
	styleEl.textContent = css;
	document.head.appendChild(styleEl);

	// this file runs in the head, before the first paint, but the bar needs the
	// body: until then a plain strip holds its place, so the page doesn't jump
	function cached() {
		try { var c = JSON.parse(store.get(DATA_KEY)); return c && c.data ? c : null; } catch (e) { return null; }
	}
	if (!preview && token() && cached()) {
		document.documentElement.classList.add('lb-early');
		document.documentElement.style.setProperty('--lb-h', (Number(store.get(HEIGHT_KEY)) || (innerWidth <= 640 ? 42 : 46)) + 'px');
	}

	// ---------- backend ----------
	function call(action, args) {
		if (!API) return Promise.reject(new Error('no API'));
		var q = new URLSearchParams(args || {});
		q.set('action', action);
		return fetch(API + '?' + q.toString(), { cache: 'no-store' }).then(function (r) {
			if (!r.ok) throw new Error('HTTP ' + r.status);
			return r.json();
		});
	}

	// made-up data for ?lessonbar=…
	function sample(kind) {
		var now = Date.now(), at = function (min, len) { return { start: new Date(now + min * 60e3).toISOString(), end: new Date(now + (min + len) * 60e3).toISOString(), student: 'Ava Sample' }; };
		// a made-up number: previews are public
		var base = { email: 'parent@example.com', students: ['Ava Sample'], zoom: 'https://zoom.us/', contact: { email: 'tutor@trevorkafka.com', p: btoa('0010105555'), note: 'text only' } , lessons: [] };
		// a few on the calendar too: 4 PM local every 3 days for two weeks
		for (var k = 1; k <= 14; k += 3) {
			var s0 = new Date(); s0.setDate(s0.getDate() + k); s0.setHours(16, 0, 0, 0);
			base.lessons.push({ start: s0.toISOString(), end: new Date(s0.getTime() + 60 * 60e3).toISOString(), student: 'Ava Sample' });
		}
		if (kind === 'none') return Object.assign(base, { next: null, lessons: [] });
		if (kind === 'loading') return { loading: true };
		if (kind === 'soon') return Object.assign(base, { next: at(20, 60) });
		if (kind === 'today') return Object.assign(base, { next: at(200, 60) });
		if (kind === 'live') return Object.assign(base, { next: at(-15, 60) });
		var withNext = function (n) { if (n) base.lessons.unshift(n); return Object.assign(base, { next: n }); };
		if (kind === 'family') { base.students = ['Ava Sample', 'Leo Sample']; return withNext(at(3 * 1440 + 125, 90)); }
		if (kind === 'birthday') { var td = new Date(); base.birthdays = [{ first: 'Ava', md: ('0' + (td.getMonth() + 1)).slice(-2) + '-' + ('0' + td.getDate()).slice(-2) }]; }
		return withNext(at(3 * 1440 + 65, 60));
	}

	function token() { return store.get(TOKEN_KEY); }

	// other scripts on the page (mynotes.html) can ask who is signed in:
	// window.lessonBar.info() and the 'lessonbar:change' event on document
	function info() {
		var d = state.data;
		return { signedIn: !!(preview || token()), preview: preview || null, students: d && d.students ? d.students.slice() : null, failed: state.failed };
	}
	function announce() {
		try { paintBirthday(); bdChip(); } catch (e) {}
		try { navNotes(); } catch (e) {}
		try { document.dispatchEvent(new CustomEvent('lessonbar:change', { detail: info() })); } catch (e) {}
	}
	// other scripts can also show their own (sample) data in the bar, as a preview:
	// lessonBar.feed({ email, students, next: {start, end, student} | null, lessons, zoom });
	// and sign out (the Book page's Unlink): lessonBar.signOut()
	function feed(d) { fed = d; if (!preview) preview = 'page'; return refresh(); }
	window.lessonBar = { info: info, feed: feed, signOut: function () { signOut(); }, confirmUnlink: function (go, from) { confirmUnlink(go, from); } };

	// signed in, the navbar's intro call link ("Get Started", call.html) becomes
	// My Class Notes; signed out, it goes back. The navbar loads after this
	// script (snippets/navigation.html): watch for it and swap the moment it's
	// added, before it's painted, so Get Started never flashes. The lb-linked
	// class also hides it (and takes My Class Notes out of the Students menu).
	var navWatch = null;
	function navNotes() {
		var on = info().signedIn;
		document.documentElement.classList.toggle('lb-linked', on);
		document.documentElement.classList.toggle('lb-book', BOOK_LIVE);
		var a = document.querySelector('.navbar #call');
		if (!a) {
			if (!navWatch && window.MutationObserver) {
				navWatch = new MutationObserver(function () { if (document.querySelector('.navbar #call')) { navWatch.disconnect(); navWatch = null; navNotes(); } });
				navWatch.observe(document.documentElement, { childList: true, subtree: true });
			}
			return;
		}
		var page = location.pathname.split('/').pop().split('.')[0] || 'index';
		if (!a.dataset.lbHref) { a.dataset.lbHref = a.getAttribute('href'); a.dataset.lbText = a.innerHTML; }
		a.setAttribute('href', on ? '/mynotes.html' : a.dataset.lbHref);
		a.innerHTML = on ? '<span class="color"><span class="lb-my">My </span>Class Notes</span>' : a.dataset.lbText;   // "Class Notes" on phones (.lb-my)
		a.classList.toggle('active-link', page === (on ? 'mynotes' : 'call'));
		// on mynotes.html the highlight moves from Students to this link
		var t = page === 'mynotes' && document.querySelector('.navbar .nav-dropdown-trigger');
		if (t) t.classList.toggle('active-link', !on);
		// Login -> Book Lessons, the same way
		var b = BOOK_LIVE && document.querySelector('.navbar #login');
		if (b) {
			if (!b.dataset.lbHref) { b.dataset.lbHref = b.getAttribute('href'); b.dataset.lbText = b.innerHTML; }
			b.setAttribute('href', on ? '/lessons.html' : b.dataset.lbHref);
			b.innerHTML = on ? '<span class="color">Book Lessons</span>' : b.dataset.lbText;   // multicolour, like My Class Notes
			b.classList.toggle('active-link', page === (on ? 'lessons' : 'login'));
		}
		// and in the Students menu, Tutoring Availability -> Book Lessons (multicolour too)
		var av = BOOK_LIVE && document.querySelector('.navbar #availability');
		if (av) {
			if (!av.dataset.lbHref) { av.dataset.lbHref = av.getAttribute('href'); av.dataset.lbText = av.innerHTML; }
			av.setAttribute('href', on ? '/lessons.html' : av.dataset.lbHref);
			av.innerHTML = on ? '<span class="lb-grad color"><span class="lb-ico" aria-hidden="true"></span> Book Lessons</span>' : av.dataset.lbText;
			if (on) lbGradIcon(av);
			av.classList.toggle('active-link', page === (on ? 'lessons' : 'availability'));
		}
	}
	// the icon's share of the gradient: the whole link's gradient box, shifted to where the
	// icon sits in it (again whenever the menu opens, as the fonts may have changed it)
	function lbGradIcon(a) {
		var paint = function () {
			var g = a.querySelector('.lb-grad'), ic = g && g.querySelector('.lb-ico');
			if (!ic) return;
			var gr = g.getBoundingClientRect(), ir = ic.getBoundingClientRect();
			if (!gr.width) return;
			ic.style.backgroundSize = gr.width + 'px ' + gr.height + 'px';
			ic.style.backgroundPosition = (gr.left - ir.left) + 'px ' + (gr.top - ir.top) + 'px';
		};
		paint();
		if (!a.dataset.lbGrad) {
			a.dataset.lbGrad = '1';
			var dd = a.closest('.nav-dropdown') || a.parentNode;
			dd.addEventListener('mouseenter', paint);
			dd.addEventListener('focusin', paint);
			if (document.fonts) document.fonts.ready.then(paint);
			window.addEventListener('resize', paint);
		}
	}
	if (preview || token()) navNotes();

	// e.g. "Chrome on Android", for the sign-in list
	function deviceName() {
		var ua = navigator.userAgent;
		var browser = /Edg/.test(ua) ? 'Edge' : /OPR|Opera/.test(ua) ? 'Opera' : /Firefox|FxiOS/.test(ua) ? 'Firefox' :
			/Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'Browser';
		var os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' :
			/Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? (navigator.maxTouchPoints > 1 ? 'iPad' : 'Mac') :
			/CrOS/.test(ua) ? 'Chromebook' : /Linux/.test(ua) ? 'Linux' : 'unknown device';
		return browser + ' on ' + os;
	}

	function signedOut() {
		store.del(TOKEN_KEY); store.del(DATA_KEY); store.del(HEIGHT_KEY);
		state.data = null; state.at = 0;
		render(); renderBox(); announce(); paintCalendar();
	}

	function refresh(fresh) {
		if (preview) {
			state.data = fed || sample(preview); state.failed = preview === 'stale';
			// signed in for real in this browser: the preview shows the real contact details
			var real = cached();
			if (real && real.data.contact && state.data.contact) state.data.contact = real.data.contact;
			state.at = state.failed ? 1 : Date.now();
			render(); renderBox(); meta(); announce(); paintCalendar();
			return Promise.resolve();
		}
		var t = token();
		if (!t) return Promise.resolve();
		state.busy = true; meta();
		var args = { token: t };
		if (fresh) args.fresh = '1';
		return call('next', args).then(function (d) {
			if (d.error === 'signed-out') { signedOut(); return; }
			if (d.error) { state.failed = true; return; }
			state.data = d; state.at = Date.now(); state.failed = false;
			store.set(DATA_KEY, JSON.stringify({ at: state.at, data: d }));
			render(); renderBox(); paintCalendar();
		}).catch(function () { state.failed = true; /* offline or backend down: keep what's showing */ }).then(function () {
			state.busy = false; announce();
			if (state.data) render();
			meta();
		});
	}

	// ---------- the bar ----------
	var bar;
	var fmtDate = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
	// 24-hour when the lessons page's Settings say so (window.TK_SETTINGS, set there before this loads)
	var fmtTime = new Intl.DateTimeFormat('en-US', (window.TK_SETTINGS || {}).time === '24' ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : { hour: 'numeric', minute: '2-digit' });
	function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
	function shortTime(d) { return fmtTime.format(d).replace(/\s?([AP])M$/, function (m, a) { return a.toLowerCase(); }); }
	// AM/PM (or a/p) as small as the countdown's h, m and s
	function timeHtml(t) { return esc(t).replace(/\s?([AaPp]M?)$/, '<span class="lb-u">$1</span>'); }

	function ensureBar() {
		if (bar) return;
		bar = document.createElement('div');
		bar.className = 'lesson-bar'; bar.id = 'lesson-bar'; bar.setAttribute('role', 'status'); bar.hidden = true;
		document.body.insertBefore(bar, document.body.firstChild);
		new ResizeObserver(function () {
			document.documentElement.style.setProperty('--lb-h', bar.hidden ? '0px' : Math.ceil(bar.offsetHeight) + 'px');
			if (!bar.hidden) store.set(HEIGHT_KEY, Math.ceil(bar.offsetHeight));
		}).observe(bar);
		addEventListener('resize', function () { if (!bar.hidden) { fit(); meta(); } });
		if (document.fonts) document.fonts.ready.then(function () { if (!bar.hidden) fit(); });
	}

	function render() {
		ensureBar();
		renderContact();
		var d = state.data;
		var n = d && d.next && { start: new Date(d.next.start), end: new Date(d.next.end), student: d.next.student };
		if (n && n.end <= Date.now()) { n = null; if (!preview && Date.now() - state.at > 30e3) { state.at = Date.now(); refresh(); } }
		var on = !!d;
		bar.hidden = !on;
		document.body.classList.toggle('has-lesson-bar', on);
		document.documentElement.classList.remove('lb-early');
		document.documentElement.style.setProperty('--lb-h', on ? Math.ceil(bar.offsetHeight) + 'px' : '0px');
		if (!on) { bar.dataset.key = ''; return; }

		// old and can't be checked: better no lesson than a wrong one
		if (state.failed && Date.now() - state.at >= STALE_MS) {
			if (bar.dataset.key !== 'failed') {
				bar.dataset.key = 'failed';
				bar.classList.add('is-none');
				bar.innerHTML = '<span class="lb-row lb-plain"><span><span class="lb-f8">Can’t check your schedule right now. Please see the </span><span class="lb-a8">See the </span><a class="lb-portal" href="/login.html">Portal Login</a>.</span></span>';
				bar.dataset.fit = '';
			}
			if (!bar.dataset.fit || bar.scrollWidth > bar.clientWidth) fit();
			return;
		}

		if (!n) {
			bar.classList.add('is-none');
			if (d.loading) {
				if (bar.dataset.key !== 'loading') {
					bar.dataset.key = 'loading';
					bar.innerHTML = '<span class="lb-row lb-plain"><span>Fetching your next lesson<span class="lb-dots" aria-hidden="true"><i></i><i></i><i></i></span></span></span>';
					bar.dataset.fit = '';
				}
			} else if (bar.dataset.key !== 'none') {
				bar.dataset.key = 'none';
				bar.innerHTML = '<span class="lb-row"><span><span class="lb-f8">You have no</span><span class="lb-a8">No</span> upcoming lessons<span class="lb-f5"> in the next 90 days</span></span></span>'
					// (none on the Book page itself; with booking live, a way to book instead of browse)
					+ (BOOK_PAGE ? '' : BOOK_LIVE ? '<a class="lb-btn lb-browse" href="/lessons.html"><i class="fa-solid fa-calendar-check"></i><span class="lb-tfull">Book Lessons</span><span class="lb-a6">Book</span></a>'
						: '<a class="lb-btn lb-browse" href="/availability.html"><i class="fa-solid fa-calendar-days"></i><span class="lb-tfull">Browse Availability</span><span class="lb-a6">Availability</span></a>');
				bar.dataset.fit = '';
			}
			if (!bar.dataset.fit || bar.scrollWidth > bar.clientWidth) fit();
			return;
		}
		bar.classList.remove('is-none');
		var now = Date.now(), live = n.start <= now;
		var left = (live ? n.end : n.start) - now;
		var zoomOn = !!d.zoom && (live || left <= ZOOM_OPENS_MS);
		var t0 = new Date(); t0.setHours(0, 0, 0, 0);
		var n0 = new Date(n.start); n0.setHours(0, 0, 0, 0);
		var days = Math.round((n0 - t0) / 864e5);
		var when = days === 0 ? 'today' : days === 1 ? 'tomorrow' : null;
		// a parent with more than one student: whose lesson it is ("for Max is today": while there's
		// room, the "is" keeps the name and "today" from running together)
		var who = d.students && d.students.length > 1 && n.student ? n.student.split(/\s+/)[0] : '';
		var key = [n.start.getTime(), n.end.getTime(), who, zoomOn && d.zoom, live, days].join('|');
		if (bar.dataset.key !== key) {
			bar.dataset.key = key;
			var zoom = zoomOn ? '<a class="lb-btn lb-zoom" href="' + esc(d.zoom) + '" target="_blank" rel="noopener"><i class="fa-solid fa-video"></i><span class="lb-f7">Zoom</span></a>' : '';
			var mins = Math.round((n.end - n.start) / 60e3);
			var name = '<span class="lb-date">' + esc(who) + '</span>';
			bar.innerHTML = '<span class="lb-row">' + (live
				? '<span><span class="lb-f8">' + (who ? name + '’s lesson' : 'Lesson') + ' in progress,</span><span class="lb-a8">' + (who ? name + ':' : 'In progress,') + '</span></span><span class="lb-in">ends in</span><span class="lb-count"></span>'
				: '<span><span class="lb-f8">Next lesson' + (who ? ' for ' + name : '') + '</span><span class="lb-a8">' + (who ? name : 'Next') + ':</span>' + (when ? (who ? '<span class="lb-f2"> is</span>' : '') : '<span class="lb-f2"> on</span>') + '</span>'
					+ '<span class="lb-date">' + esc(when || fmtDate.format(n.start)) + '</span>'
					+ (when ? '' : '<span class="lb-f1">(in ' + days + ' days)</span>')
					+ '<span>at</span><span class="lb-date"><span class="lb-tfull">' + timeHtml(fmtTime.format(n.start)) + '</span><span class="lb-tshort">' + timeHtml(shortTime(n.start)) + '</span></span>'
					+ '<span class="lb-f5">for</span><span class="lb-date lb-f5">' + mins + '<span class="lb-u lb-mlong">min</span><span class="lb-u lb-mshort">m</span></span><span class="lb-in" hidden>in</span><span class="lb-count" hidden></span>')
				+ '</span>' + zoom;
			bar.dataset.fit = '';
		}
		var inEl = bar.querySelector('.lb-in'), count = bar.querySelector('.lb-count');
		if (left < 864e5) {
			var sec = Math.floor(left / 1000);
			var h = Math.floor(sec / 3600); sec -= h * 3600;
			var m = Math.floor(sec / 60); sec -= m * 60;
			var p = function (v) { return String(v).padStart(2, '0'); }, u = function (x) { return '<span class="lb-u">' + x + '</span>'; };
			var was = count.hidden;
			inEl.hidden = count.hidden = false;
			count.innerHTML = p(h) + u('h') + ' ' + p(m) + u('m') + '<span class="lb-f3"> ' + p(sec) + u('s') + '</span>';
			if (was) bar.dataset.fit = '';
		} else inEl.hidden = count.hidden = true;
		if (!bar.dataset.fit || bar.scrollWidth > bar.clientWidth) fit();
	}

	// ---------- the contact tab ----------
	var ct = { tab: null, panel: null, key: '' };

	// the number, unscrambled only when it's drawn or used
	function phoneDigits(c) { try { return atob(c.p).replace(/\D/g, '').split('').reverse().join(''); } catch (e) { return ''; } }
	// with the US country code: "+1 (xxx) xxx-xxxx" shown, "+1 xxx-xxx-xxxx" copied (pastes into any phone)
	function phoneText(d) { return d.length === 10 ? '+1 (' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6) : d; }
	function phoneCopy(d) { return d.length === 10 ? '+1 ' + d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6) : d; }

	function renderContact() {
		var c = state.data && state.data.contact;
		if (!c) { if (ct.tab) { ct.tab.hidden = true; openContact(false); } return; }
		if (!ct.tab) {
			ct.tab = document.createElement('button');
			ct.tab.type = 'button'; ct.tab.className = 'ct-tab'; ct.tab.setAttribute('aria-expanded', 'false'); ct.tab.setAttribute('aria-controls', 'ct-panel');
			ct.tab.innerHTML = '<i class="fa-solid fa-message"></i>Contact me';
			ct.panel = document.createElement('div');
			ct.panel.className = 'ct-panel'; ct.panel.id = 'ct-panel'; ct.panel.setAttribute('role', 'dialog'); ct.panel.setAttribute('aria-labelledby', 'ct-title');
			document.body.appendChild(ct.tab); document.body.appendChild(ct.panel);
			ct.tab.addEventListener('click', function () { openContact(!ct.panel.classList.contains('open')); });
			ct.panel.addEventListener('click', function (e) {
				if (e.target.closest('.ct-x')) openContact(false);
				var pick = e.target.closest('.ct-pick');
				if (pick) usePhone(pick);
				var cp = e.target.closest('.ct-copy'), c = state.data && state.data.contact;
				if (cp && c) copyText(cp, cp.dataset.copy === 'phone' ? phoneCopy(phoneDigits(c)) : c.email);
			});
			document.addEventListener('keydown', function (e) { if (e.key === 'Escape') openContact(false); });
			document.addEventListener('pointerdown', function (e) { if (ct.panel.classList.contains('open') && !ct.panel.contains(e.target) && !ct.tab.contains(e.target)) openContact(false); });
			watchAway();
		}
		ct.tab.hidden = false;
		var key = [c.email, c.p, c.note].join('|');
		if (ct.key === key) return;
		ct.key = key;
		ct.panel.innerHTML = '<h3 id="ct-title"><img src="/media/TK%20indonesia.png" alt="" width="40" height="40">Contact Trevor</h3>'
			+ '<div class="ct-row"><i class="fa-solid fa-envelope"></i><a href="mailto:' + esc(c.email) + '">' + esc(c.email) + '</a>' + COPY_BTN('email', 'Copy email address') + '</div>'
			+ (c.p ? '<div class="ct-row"><i class="fa-solid fa-mobile-screen-button"></i><button type="button" class="ct-pick' + (touch() ? ' is-link' : '') + '" aria-label="Phone number, text only' + (touch() ? ': opens your messages app' : '') + '"' + (touch() ? '' : ' tabindex="-1"') + '><canvas></canvas></button>'
				+ (c.note ? '<span class="ct-note">(' + esc(c.note) + ')</span>' : '') + COPY_BTN('phone', 'Copy phone number') + '</div>' : '');
		if (ct.panel.classList.contains('open')) drawPhone();
		queueAway();
	}

	function touch() { return matchMedia('(pointer: coarse)').matches; }

	// drawn at open, in the panel's own font and colours (which follow the theme)
	function drawPhone() {
		var cv = ct.panel.querySelector('canvas'), c = state.data && state.data.contact;
		if (!cv || !c) return;
		var cs = getComputedStyle(cv.parentNode), text = phoneText(phoneDigits(c));
		var font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily, size = parseFloat(cs.fontSize), r = devicePixelRatio || 1;
		var g = cv.getContext('2d');
		g.font = font;
		var w = Math.ceil(g.measureText(text).width) + 2, h = Math.ceil(size * 1.4);
		cv.width = w * r; cv.height = h * r; cv.style.width = w + 'px'; cv.style.height = h + 'px';
		g.scale(r, r); g.font = font; g.fillStyle = cs.color; g.textBaseline = 'middle';
		g.fillText(text, 1, h / 2);
	}

	function COPY_BTN(what, label) { return '<button type="button" class="ct-copy" data-copy="' + what + '" aria-label="' + label + '" title="Copy"><i class="fa-regular fa-copy"></i></button>'; }

	// phones: start a text (elsewhere the copy button is the way)
	function usePhone(pick) {
		var d = phoneDigits(state.data.contact);
		if (!d) return;
		if (touch()) location.href = 'sms:+1' + d;
	}

	// copies, with a small "Copied" note over the button that was used
	function copyText(btn, text) {
		var done = function (msg) {
			var tip = btn.querySelector('.ct-done') || btn.appendChild(document.createElement('span'));
			tip.className = 'ct-done'; tip.textContent = msg;
			clearTimeout(btn.tipTimer); btn.tipTimer = setTimeout(function () { tip.remove(); }, 1500);
		};
		if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { done('Copied'); }, function () { done('Couldn’t copy'); });
		else done('Couldn’t copy');
	}

	function openContact(on) {
		if (!ct.panel) return;
		// one side panel at a time: the page's own (lessons.html's Feedback) closes when this opens
		if (on) document.dispatchEvent(new CustomEvent('lb-panel', { detail: 'contact' }));
		document.body.classList.toggle('lb-ct-open', !!on);
		ct.panel.classList.toggle('open', on);
		ct.tab.setAttribute('aria-expanded', on);
		ct.tab.classList.toggle('is-open', on);
		if (on) ct.tab.classList.remove('is-away');
		// the same height: the tab's, or the panel's own if its text needs more
		ct.tab.style.height = ct.panel.style.height = '';
		if (on) {
			drawPhone();   // the canvas starts at 300 × 150: draw before measuring
			var h = Math.ceil(Math.max(ct.tab.getBoundingClientRect().height, ct.panel.getBoundingClientRect().height));   // offsetHeight rounds down: one pixel short wraps the label
			ct.tab.style.height = ct.panel.style.height = h + 'px';
		}
		if (on) drawPhone();
		queueAway();
	}

	// slide the tab off the edge while it would sit over something that runs to
	// the right edge of the screen: a picture, a video, a table, or a block with
	// its own background or border. Measured where the tab would be, unmoved.
	var awayQueued = false;
	document.addEventListener('lb-panel', function (e) { if (e.detail !== 'contact' && ct.panel && ct.panel.classList.contains('open')) openContact(false); });
	function queueAway() { if (!awayQueued && ct.tab) { awayQueued = true; requestAnimationFrame(checkAway); } }
	var MEDIA = /^(IMG|VIDEO|IFRAME|CANVAS|SVG|PICTURE|EMBED|OBJECT|TABLE)$/i;
	function solid(el) {
		if (MEDIA.test(el.tagName)) return true;
		var cs = getComputedStyle(el);
		if (cs.backgroundImage !== 'none') return true;
		var bg = cs.backgroundColor;
		if (bg && bg !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(bg)) return true;
		if (parseFloat(cs.borderTopWidth) || parseFloat(cs.borderBottomWidth)) return true;
		return (cs.overflowX === 'auto' || cs.overflowX === 'scroll') && el.scrollWidth > el.clientWidth;
	}
	function checkAway() {
		awayQueued = false;
		var tab = ct.tab;
		if (!tab || tab.hidden) return;
		// where the tab rests, whatever it's sliding to (layout sizes ignore the transform)
		// (an empty fixed marker at the tab's anchor: the right edge, halfway down)
		if (!ct.mark) { ct.mark = document.createElement('span'); ct.mark.style.cssText = 'position: fixed; right: 0; top: var(--lb-ct-top, 50%); width: 0; height: 0; pointer-events: none; visibility: hidden;'; document.body.appendChild(ct.mark); }
		var m = ct.mark.getBoundingClientRect(), w = tab.offsetWidth, h = tab.offsetHeight;
		var t = { left: m.right - w, width: w, height: h, top: m.top - h / 2, bottom: m.top + h / 2 };
		var l = t.left, hit = false;
		var skip = [document.documentElement, document.body, tab, ct.panel, bar];
		// points down the tab's left edge and middle, a little past each end
		for (var y = t.top - 6; y <= t.bottom + 6 && !hit; y += (t.height + 12) / 8) {
			[l + 2, l + t.width / 2].forEach(function (x) {
				if (hit) return;
				var els = document.elementsFromPoint(x, y);
				for (var i = 0; i < els.length && !hit; i++) {
					var el = els[i];
					if (skip.indexOf(el) >= 0 || tab.contains(el) || ct.panel.contains(el) || bar && bar.contains(el)) continue;
					if (el.closest('.navbar, footer, trevorkafka-footer') || getComputedStyle(el).position === 'fixed') continue;   // (the footer: the tab stays over it)
					// only things that run to the right edge of the screen (videos, calendars), not ones the tab merely sits over
					if (el.getBoundingClientRect().right < m.right - 2) continue;
					hit = solid(el);
				}
			});
		}
		tab.classList.toggle('is-away', hit && !ct.panel.classList.contains('open'));
	}
	function watchAway() {
		addEventListener('scroll', queueAway, { passive: true });
		addEventListener('resize', queueAway);
		addEventListener('load', queueAway);
		// (the bar's countdown changes every second: not a reason to look again)
		new MutationObserver(function (recs) { if (recs.some(function (r) { return !(bar && bar.contains(r.target)) && !(ct.panel && ct.panel.contains(r.target)); })) queueAway(); }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'class', 'style'] });
	}

	function updated() {
		var mins = Math.floor((Date.now() - state.at) / 60e3);
		return mins < 1 ? 'Updated just now' : 'Updated ' + mins + ' min ago';
	}

	// the bar's far-right note again, in the sign-in box, for screens too narrow for it
	function boxStatus() {
		var el = document.querySelector('#next-lesson-box .ls-status');
		if (!el) return;
		var lesson = state.data && state.data.next, known = state.at > 1;
		el.textContent = (lesson ? zoneName(new Date(lesson.start)) + (known ? ' · ' : '') : '') + (known ? updated() : '');
	}

	// e.g. "in America/New_York (UTC-5)", with the offset on the lesson's own date
	function zoneName(date) {
		var off = -date.getTimezoneOffset(), abs = Math.abs(off), m = abs % 60;
		return 'in ' + Intl.DateTimeFormat().resolvedOptions().timeZone + ' (UTC' + (off < 0 ? '-' : '+') + Math.floor(abs / 60) + (m ? ':' + String(m).padStart(2, '0') : '') + ')';
	}

	// how old the answer is and a refresh button, at the far right. Positioned out
	// of the flow so nothing else moves, and only shown where there's room.
	function meta() {
		if (!bar || bar.hidden) return;
		var box = bar.querySelector('.lb-meta');
		if (!box) {
			box = document.createElement('span');
			box.className = 'lb-meta';
			box.innerHTML = '<span class="lb-ago"><span class="lb-zone"></span><span class="lb-when"></span></span><button type="button" class="lb-refresh" aria-label="Refresh next lesson" title="Refresh"><i class="fa-solid fa-arrows-rotate"></i></button>';
			bar.appendChild(box);
			box.querySelector('button').addEventListener('click', function () {
				if (Date.now() - state.manualAt < MANUAL_GAP_MS) return;
				state.manualAt = Date.now();
				refresh(true);
			});
		}
		var ago = box.querySelector('.lb-ago');
		var zone = box.querySelector('.lb-zone'), lesson = state.data && state.data.next;
		box.querySelector('.lb-when').textContent = updated();
		zone.textContent = lesson ? zoneName(new Date(lesson.start)) + ' · ' : '';
		// the icon, looked up each time: Font Awesome's script swaps the <i> for an <svg>
		var icon = box.querySelector('.lb-refresh i, .lb-refresh svg');
		if (icon) icon.classList.toggle('fa-spin', state.busy);
		var end = 0;
		Array.prototype.forEach.call(bar.children, function (c) { if (c !== box) end = Math.max(end, c.getBoundingClientRect().right); });
		var room = function () { return box.getBoundingClientRect().left >= end + 12; };
		box.hidden = false;
		ago.hidden = !state.at || state.at === 1;
		zone.hidden = !lesson;
		if (!room()) zone.hidden = true;
		if (!room()) ago.hidden = true;
		if (!room()) box.hidden = true;
	}

	// one line always: drop the optional pieces in order until it fits, then put
	// the full stop after whatever now ends the sentence
	function fit() {
		for (var lvl = 0; lvl <= 8; lvl++) {
			bar.dataset.fit = 'f' + lvl;
			bar.querySelectorAll('.lb-end').forEach(function (x) { x.classList.remove('lb-end'); });
			var vis = Array.prototype.filter.call(bar.querySelectorAll('.lb-row > span'), function (x) { return !x.hidden && x.offsetWidth; });
			if (vis.length) vis[vis.length - 1].classList.add('lb-end');
			if (bar.scrollWidth <= bar.clientWidth) break;
		}
	}

	// ---------- the sign-in box (login.html) ----------
	var box = { mode: null, email: '', msg: '', open: false, anim: false };   // mode: form | sent | redeeming | signedin

	// a page of the site with the bar across the top, for the sign-in box
	var BAR_DIAGRAM = '<svg class="ls-diagram" viewBox="0 0 280 86" role="img" aria-label="The home page of this site with a dark bar across the very top, above the menu and page title, showing the next lesson and a Zoom link">'
		+ '<rect x="1" y="1" width="278" height="84" rx="8" fill="var(--color3)" stroke="var(--tint-5)" stroke-width="1.5"/>'
		+ '<path d="M1 24V9a8 8 0 0 1 8-8h262a8 8 0 0 1 8 8v15z" fill="#3C303E"/>'
		+ '<text x="24" y="16" font-family="Arial, sans-serif" font-size="10" fill="#F5EEE2">Next lesson <tspan fill="#FB8C73" font-weight="bold">Tuesday</tspan> at <tspan fill="#FB8C73" font-weight="bold">4:00 PM</tspan></text>'
		+ '<rect x="205" y="6" width="48" height="13" rx="6.5" fill="#2D8CFF"/>'
		+ '<text x="229" y="16" text-anchor="middle" font-family="Arial, sans-serif" font-size="9" font-weight="bold" fill="#fff">Zoom</text>'
		+ '<defs><linearGradient id="ls-title" gradientUnits="userSpaceOnUse" x1="54" y1="0" x2="172" y2="0"><stop offset="0" style="stop-color: rgb(175, 0, 105)"/><stop offset="1" style="stop-color: var(--color2)"/></linearGradient><filter id="ls-blur" x="-5%" y="-10%" width="110%" height="120%"><feGaussianBlur stdDeviation="0.7"/></filter></defs>'
		+ '<g opacity="0.25" filter="url(#ls-blur)"><rect x="14" y="31" width="252" height="19" rx="9.5" fill="var(--color3)" stroke="var(--tint-5)"/>'
		+ '<rect x="22" y="34" width="60" height="13" rx="6.5" fill="var(--tint-3)"/>'
		+ '<g font-family="Freeman, sans-serif" font-size="9" fill="currentColor" text-anchor="middle"><text x="52" y="44">Trevor Kafka</text><text x="118" y="44">Get Started</text><text x="176" y="44">Students</text><text x="228" y="44">Login</text></g>'
		+ '<text x="140" y="71" text-anchor="middle" font-family="Freeman, sans-serif" font-size="12" fill="currentColor">Online <tspan fill="url(#ls-title)">Math &amp; Physics Tutoring</tspan> with Trevor Kafka</text></g>'
		+ '</svg>';

	function renderBox() {
		var el = document.getElementById('next-lesson-box');
		if (!el) return;
		var mode = box.mode || (state.data || token() ? 'signedin' : 'form');
		// signed out, the box stays shut until someone opens it; an error needs to be seen.
		// With BOOK_LIVE it's always open: the intro and the email field together (the
		// "Let's do it!" step, .ls-shut and data-ls="toggle" are then unused, and can go
		// once BOOK_LIVE is on for good)
		var open = BOOK_LIVE || mode !== 'form' || box.open || !!box.msg;
		// with booking on this site (BOOK_LIVE), the box is the way in to it; the
		// next-lesson preview becomes one of the bonus features
		var title = BOOK_LIVE ? '<i class="fa-solid fa-calendar-check"></i> Book lessons here<span class="ls-beta">beta</span>'
			: '<i class="fa-solid fa-clock"></i> Next lesson preview<span class="ls-beta">beta</span>';
		// with booking, Trevor's headshot beside the heading
		var html = BOOK_LIVE ? '<h3 class="ls-head"><img class="photo round ls-photo" src="/media/TK%20headshot%202026.png" alt="Trevor Kafka" width="130" height="130" onerror="this.hidden = true"><span>' + title + '</span></h3>'
			: '<h3>' + title + '</h3>';
		if (mode === 'redeeming') html += '<p>Linking your account…</p>';
		else if (mode === 'sent') {
			html += '<p>Check your email. If <strong>' + esc(box.email) + '</strong> is on file for a student or parent, a magic link is on its way. It works once, within 30 minutes.</p>'
				+ '<p><button type="button" class="ls-link" data-ls="again">Use a different email</button></p>';
		} else if (mode === 'signedin') {
			var who = state.data && state.data.email;
			html += '<div class="ls-acct">' + (who ? '<span class="ls-who"><strong>' + esc(who) + '</strong><span class="ls-on" title="Linked to TutorBird"><img class="ls-tb" src="/media/referral/tutorbird.png" alt="" width="12" height="12">linked</span></span>' : '<span>Linked.</span>')
				+ '<button type="button" class="ls-link" data-ls="signout">Unlink</button></div>'
				+ (BOOK_LIVE ? '<p>You’re signed in. Book, reschedule or cancel lessons on the Book page, and choose how long each lesson is.</p>'
					+ '<p><a class="ls-book" href="/lessons.html"><i class="fa-solid fa-calendar-check"></i> Book lessons</a></p>'
					: '<p>You can now see your upcoming lessons at the top of the screen.</p>')
				+ '<p><button type="button" class="ls-link ls-go" data-ls="bonus" aria-expanded="' + !!box.bonus + '" aria-controls="ls-bonus">Bonus features <i class="fa-solid fa-chevron-' + (box.bonus ? 'up' : 'down') + '"></i></button></p>'
				+ '<ul id="ls-bonus"' + (box.bonus ? (box.anim ? ' class="ls-opening"' : '') : ' hidden') + '>'
				+ (BOOK_LIVE ? '<li>Next lesson preview at the top of every page.</li>'
					+ '<li>A waitlist on the <a href="/lessons.html">Book Lessons</a> page: tell me the times you’d like, and I’ll let you know if one opens up.</li>' : '')
				+ '<li>A Zoom link will appear in the bar at the top of the screen 30 minutes before your lesson starts.</li>'
				+ '<li>Your upcoming scheduled lessons show on the <a href="/availability.html">availability calendar</a>.</li>'
				+ '<li>A Contact Me tab will appear on the side of the page.</li>'
				+ '<li>Links to your files at <a href="/mynotes.html" class="ls-nav-name"><span class="color">My Class Notes</span></a> will be available automatically (no need to enter your name), and <span class="ls-nav-name color">My Class Notes</span> replaces the Get Started button at the top of the page.</li>'
				+ (BOOK_LIVE ? '<li>A <span class="ls-nav-name color">Book Lessons</span> link replaces the Login link at the top of the page (and Tutoring Availability in the Students menu).</li>' : '')
				+ '<li>A special surprise on your birthday (for those with a birthday on file).</li>'
				+ '</ul>';
		} else {
			html += (BOOK_LIVE ? '<p>An easier way to book lessons. Sign in with the same email you use for TutorBird, then book, reschedule or cancel lessons right here on trevorkafka.com by picking a time on the calendar. Everything still goes through TutorBird, so nothing else changes.</p>'
					// what else signing in gives, folded away like the Bonus features once signed in
					+ '<p><button type="button" class="ls-link ls-go" data-ls="bonus" aria-expanded="' + !!box.bonus + '" aria-controls="ls-bonus">What else signing in gives you <i class="fa-solid fa-chevron-' + (box.bonus ? 'up' : 'down') + '"></i></button></p>'
					+ '<ul id="ls-bonus" class="ls-extras' + (box.bonus && box.anim ? ' ls-opening' : '') + '"' + (box.bonus ? '' : ' hidden') + '>'
					+ '<li>Your choice of lesson length each time you book.</li>'
					+ '<li>A weekly calendar view of my open times, so you can see the whole week at a glance.</li>'
					+ '<li>Easy booking of recurring lessons: the same time every week, in one go.</li>'
					+ '<li>A waitlist: tell me the times you’d like, and I’ll let you know if one opens up.</li>'
					+ '<li>Your next lesson shown at the top of every page, with its Zoom link 30 minutes before it starts.</li>'
					+ '<li>Your files on the <a href="/mynotes.html">My Class Notes</a> page linked automatically, with no need to enter your name.</li>'
					+ '<li>Your upcoming lessons shown on the <a href="/availability.html">availability calendar</a>.</li>'
					+ '<li>Quick links at the top of the page: My Class Notes in place of Get Started, and Book Lessons in place of Login.</li>'
					+ '<li>A Contact Me tab on the side of the page.</li>'
					+ '<li>A special surprise on your birthday (for those with a birthday on file).</li>'
					+ '</ul>'
				: '<p>Show your next lesson in the next 90 days at the top of the main pages on trevorkafka.com, even without being logged into the student portal.</p>')
				+ (open ? '' : '<p><button type="button" class="ls-link ls-go" data-ls="toggle" aria-expanded="false" aria-controls="ls-more">Let’s do it! <i class="fa-solid fa-chevron-down"></i></button></p>')
				+ '<div id="ls-more"' + (open ? (box.anim ? ' class="ls-opening"' : '') : ' hidden') + '>' + (open ? (BOOK_LIVE ? '<p>Enter the email you use for TutorBird, then open the magic link it sends you to sign in.</p>'
					: '<p>To link this website to your student portal account, enter the email you use for the student portal and check your email for a magic link.</p><p class="ls-warn"><i class="fa-solid fa-triangle-exclamation"></i> This is separate from the Portal Login. You cannot schedule lessons here.</p>'
				+ BAR_DIAGRAM)
				+ (box.msg ? '<p class="ls-err">' + esc(box.msg) + '</p>' : '')
				+ '<form><input type="email" name="email" required autocomplete="email" placeholder="Email address" aria-label="Email address" value="' + esc(box.email) + '"><button type="submit">Send magic link</button></form>' : '') + '</div>';
		}
		if (open) html += '<p class="ls-feedback">Feedback? Email me at <span class="tooltip"><a onclick="copyEmail()" onmouseout="outFunc()">tutor@trevorkafka.com</a><span class="tooltiptext">Copy to clipboard</span></span></p>';
		if (mode === 'signedin') html += '<p class="ls-status"></p>';
		el.innerHTML = html;
		boxStatus();
		el.classList.toggle('ls-shut', !open);
		box.anim = false;
	}

	document.addEventListener('submit', function (e) {
		var form = e.target.closest && e.target.closest('#next-lesson-box form');
		if (!form) return;
		e.preventDefault();
		var email = form.email.value.trim(), btn = form.querySelector('button');
		box.email = email; box.msg = '';
		btn.disabled = true; btn.textContent = 'Sending…';
		if (preview) { box.mode = 'sent'; renderBox(); return; }
		call('request', { email: email, origin: location.origin }).then(function (d) {
			if (d.error === 'email') { box.msg = 'That doesn’t look like an email address.'; box.mode = 'form'; }
			else if (d.error) { box.msg = 'Something went wrong. Please try again in a minute.'; box.mode = 'form'; }
			else box.mode = 'sent';
			renderBox();
		}).catch(function () { box.msg = 'Couldn’t reach the server. Please try again in a minute.'; box.mode = 'form'; renderBox(); });
	});

	document.addEventListener('click', function (e) {
		var b = e.target.closest && e.target.closest('#next-lesson-box [data-ls]');
		// shut, the whole box is the way in
		if (!b && e.target.closest && e.target.closest('#next-lesson-box.ls-shut')) { box.open = box.anim = true; renderBox(); return; }
		if (!b) return;
		if (b.dataset.ls === 'again') { box.mode = 'form'; box.msg = ''; box.open = true; renderBox(); }
		if (b.dataset.ls === 'bonus') {
			box.bonus = !box.bonus; box.anim = box.bonus;
			renderBox();
			document.querySelector('#next-lesson-box [data-ls="bonus"]').focus();
		}
		if (b.dataset.ls === 'toggle') {
			box.open = box.anim = true;
			renderBox();
			document.querySelector('#next-lesson-box input').focus();
		}
		if (b.dataset.ls === 'signout') confirmUnlink(signOut, b);
	});
	// Unlink asks first (here and on the Book page, through lessonBar.confirmUnlink):
	// what stops working until the email is linked again. Cancel is the default.
	function confirmUnlink(go, from) {
		var old = document.getElementById('lb-unlink'); if (old) old.remove();
		var wrap = document.createElement('div');
		wrap.id = 'lb-unlink'; wrap.className = 'lb-confirm';
		wrap.innerHTML = '<div class="lb-confirm-card" role="alertdialog" aria-modal="true" aria-labelledby="lb-unlink-t" aria-describedby="lb-unlink-d">'
			+ '<h3 id="lb-unlink-t">Unlink this browser?</h3>'
			+ '<p id="lb-unlink-d">' + (BOOK_LIVE
				? 'You won’t see your upcoming lessons here or be able to book lessons directly on trevorkafka.com until you link your email again.'
				: 'You won’t see your next lesson at the top of the page or get the bonus features until you link your email again.')
			+ ' Your TutorBird account isn’t affected.</p>'
			+ '<div class="lb-confirm-btns"><button type="button" class="lb-confirm-no">Cancel</button><button type="button" class="lb-confirm-yes">Unlink</button></div></div>';
		document.body.appendChild(wrap);
		var close = function () { wrap.remove(); document.removeEventListener('keydown', key, true); if (from && from.focus) from.focus({ preventScroll: true }); };
		var key = function (e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
		document.addEventListener('keydown', key, true);
		wrap.addEventListener('click', function (e) { if (e.target === wrap) close(); });
		wrap.querySelector('.lb-confirm-no').addEventListener('click', close);
		wrap.querySelector('.lb-confirm-yes').addEventListener('click', function () { close(); go(); });
		wrap.querySelector('.lb-confirm-no').focus();
	}
	// Unlink, here or on the Book page
	function signOut() {
		var t = token();
		if (t) call('signout', { token: t }).catch(function () {});
		box.mode = 'form'; box.email = ''; box.msg = '';
		if (preview) { preview = null; fed = null; state.data = null; render(); renderBox(); navNotes(); return; }
		signedOut();
	}

	// the announcement links to the box: the portal login loads after the first
	// jump and pushes it down, so hold it in view until the visitor takes over
	function pinBox() {
		var el = document.getElementById('next-lesson-box'), ticks = 0;
		if (!el || location.hash !== '#next-lesson-box') return;
		var ends = ['wheel', 'touchmove', 'keydown', 'pointerdown'];
		function stop() {
			clearInterval(pin);
			ends.forEach(function (ev) { removeEventListener(ev, stop); });
		}
		var pin = setInterval(function () {
			el.scrollIntoView({ block: 'start' });
			if (++ticks >= 40) stop();
		}, 200);
		ends.forEach(function (ev) { addEventListener(ev, stop, { passive: true }); });
	}

	// ---------- the family's lessons on the availability calendar ----------
	// snippets/availability.html is loaded into the page by script.js; its
	// functions are page globals. Wrapping its render() and renderMiniCal() puts
	// the lessons back after every redraw (week change, refresh, lesson length).
	var calHooked = false, calKey = '';
	function myLessons() {
		var d = state.data;
		if (!d || !token() && !preview || !Array.isArray(d.lessons)) return [];
		return d.lessons.map(function (l) { return { start: new Date(l.start), end: new Date(l.end), student: l.student }; });
	}
	function hookCalendar() {
		if (BOOK_PAGE) return false;
		if (calHooked || typeof window.render !== 'function' || typeof window.renderWeek !== 'function' || !document.querySelector('.legend-keys')) return false;
		calHooked = true;
		var original = window.render;
		window.render = function (root, days, grid, loading) {
			original.apply(this, arguments);
			if (!loading) drawWeek(root, days);
		};
		if (typeof window.renderMiniCal === 'function') {
			var mini = window.renderMiniCal;
			window.renderMiniCal = function () { mini.apply(this, arguments); drawMini(); };
		}
		// the days drawn in beside the week while it's dragged
		document.addEventListener('weekdragdays', function (e) {
			drawWeek(e.detail.root, e.detail.days, e.detail.track.querySelectorAll(':scope > .calendar-week-day'));
		});
		calKey = '';
		paintCalendar();
		return true;
	}
	// redraw only when the lessons changed
	function paintCalendar() {
		if (!calHooked) return;
		var lessons = myLessons(), key = JSON.stringify(lessons);
		if (key === calKey) return;
		calKey = key;
		legend(lessons.length > 0);
		window.renderWeek();
	}
	// "Booked by you" in the key, and the plain "Booked" becomes "Booked by others"
	function legend(on) {
		var keys = document.querySelector('.legend-keys');
		if (!keys) return;
		var busy = keys.querySelector('.legend-swatch.busy'), label = busy && busy.nextSibling;
		if (label && label.nodeType === 3) label.textContent = on ? 'Booked by others' : 'Booked';
		var mine = keys.querySelector('.lb-mine-key');
		if (on && !mine) keys.insertAdjacentHTML('beforeend', '<span><span class="legend-swatch lb-mine-key"></span>Booked by you</span>');
		if (!on && mine) mine.parentNode.remove();
	}
	function drawWeek(root, days, colsIn) {
		var lessons = myLessons();
		if (!lessons.length || !root) return;
		var cols = colsIn || root.querySelectorAll('.calendar-body .calendar-week-day');
		var c = (root.dataset.containers || '0,48').split(',').map(Number), startC = c[0], endC = c[1];
		var SLOT_PX = 8;   // 15 minutes, as in the snippet
		var family = state.data.students && state.data.students.length > 1;
		var range = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }), calTime = range;
		days.forEach(function (day, di) {
			var col = cols[di];
			if (!col) return;
			var dayStart = day.getTime(), dayEnd = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime();
			lessons.forEach(function (l) {
				if (l.end <= dayStart || l.start >= dayEnd) return;
				var s = new Date(Math.max(l.start, dayStart)), e = new Date(Math.min(l.end, dayEnd));
				var sMin = s.getHours() * 60 + s.getMinutes();
				var eMin = e.getTime() === dayEnd ? 1440 : e.getHours() * 60 + e.getMinutes();
				var top = (sMin / 15 - startC * 2) * SLOT_PX;
				var bottom = Math.min((eMin / 15 - startC * 2) * SLOT_PX, (endC - startC) * 2 * SLOT_PX);
				if (bottom <= 0 || top >= bottom) return;
				var b = document.createElement('div');
				b.className = 'lb-mine' + (l.end < Date.now() ? ' is-past' : '');
				b.style.top = Math.max(0, top) + 'px';
				b.style.height = (bottom - Math.max(0, top)) + 'px';
				b.title = (family && l.student ? l.student.split(/\s+/)[0] + ': ' : '') + range.formatRange(l.start, l.end);
				col.appendChild(b);
				// the fullest version that fits: "4:00p 60 min" on one line, "60" over
				// "min", smaller type, then "60", then only the time
				var len = Math.round((l.end - l.start) / 60000), t0 = esc(calTime.format(l.start));   // as in the calendar's time columns
				var one = '<span class="lb-mine-len">' + len + ' min</span>';
				var stack = '<span class="lb-mine-len is-stack"><span>' + len + '</span><span class="lb-mine-unit">min</span></span>';
				var bare = '<span class="lb-mine-len">' + len + '</span>';
				// narrow columns: the time over "60 min"
				var tries = [[one, 12], [stack, 12], [one], [stack], [one, 10, 1], [one, 9, 1], [one, 8, 1], [stack, 9], [stack, 8.5], [stack, 8], [bare], [bare, 9], [bare, 8.5], [bare, 8], [''], ['', 9], ['', 8]];
				for (var i = 0; i < tries.length; i++) {
					b.style.fontSize = tries[i][1] ? tries[i][1] + 'px' : '';
					b.classList.toggle('is-col', !!tries[i][2]);
					b.innerHTML = '<span><b>' + t0 + '</b></span>' + tries[i][0];
					if (b.scrollHeight <= b.clientHeight + 0.5 && Array.prototype.every.call(b.children, function (x) { return x.scrollWidth <= x.clientWidth && x.scrollHeight <= x.clientHeight + 0.5; })) break;
				}
			});
		});
	}
	// a dot under each mini calendar day with a lesson
	function drawMini() {
		var el = document.getElementById('mini-cal'), lessons = myLessons();
		if (!el || !lessons.length) return;
		var today = new Date(); today.setHours(0, 0, 0, 0);
		el.querySelectorAll('.mini-cal-day[data-day]').forEach(function (cell) {
			var d0 = new Date(today); d0.setDate(today.getDate() + Number(cell.dataset.day));
			var d1 = new Date(d0); d1.setDate(d0.getDate() + 1);
			var n = lessons.filter(function (l) { return l.start < d1 && l.end > d0; }).length;
			if (!n) return;
			cell.insertAdjacentHTML('beforeend', '<span class="lb-mini-dot"></span>');
			cell.title = n === 1 ? 'You have a lesson this day' : 'You have ' + n + ' lessons this day';
		});
	}
	// script.js loads the snippet with jQuery; its scripts have run by the time ajaxComplete fires
	if (window.jQuery) jQuery(document).ajaxComplete(function (e, xhr, opts) { if (/availability\.html/.test(opts.url)) hookCalendar(); });

	// ---------- birthday decorations ----------
	// On a family's student's birthday (the visitor's own date; Feb 29 birthdays
	// on Feb 28 in other years): a pennant garland under the navbar, balloons in
	// wide side margins (tap to pop), a birthday card with confetti once a day per
	// browser, and a "Happy birthday" chip by the bar that reopens the card.
	// Birthdays come from `next` as [{ first, md: "MM-DD" }], never with a year.
	var BD_COLORS = ['#FB7F64', '#AF0069', '#F2B33D', '#3BA99C', '#5B8DEF', '#9B6BD3'];
	var BD_CARD_KEY = 'tk-bday-card';
	var bd = { who: '', els: [], chip: null, cv: null, ctx: null, bits: [], running: false, hooked: false };
	var bdCss = ''
		+ '.bd-garland { position: absolute; left: 0; right: 0; top: 0; height: 90px; z-index: 5; pointer-events: none; overflow: visible; }'
		+ 'body.bd-on.has-lesson-bar { padding-top: calc(var(--lb-h) + 50px); }'
		+ '@media (max-width: 599px) { body.bd-on.has-lesson-bar { padding-top: calc(var(--lb-h) + 34px); } }'
		+ '.bd-garland svg { display: block; width: 100%; height: 100%; overflow: visible; }'
		+ '.bd-flag { transform-box: fill-box; transform-origin: 50% 0; animation: bd-sway 3.2s ease-in-out infinite alternate; }'
		+ '@keyframes bd-sway { from { transform: rotate(var(--r)) rotate(-4deg); } to { transform: rotate(var(--r)) rotate(4deg); } }'
		+ '.bd-flag text { font-family: Freeman, sans-serif; font-size: 19px; fill: #fff; paint-order: stroke; stroke: rgba(0,0,0,0.18); stroke-width: 2px; }'
		+ '.bd-balloons { position: fixed; bottom: 0; z-index: 104; width: 0; height: 0; }'
		+ '.bd-balloons.left { left: 0; } .bd-balloons.right { right: 0; }'
		+ '.bd-balloon { position: absolute; bottom: 0; width: 46px; cursor: pointer; animation: bd-rise 2.6s cubic-bezier(.2,.7,.3,1) both, bd-bob 4s ease-in-out 2.6s infinite alternate; }'
		+ '.bd-balloon svg { display: block; width: 100%; overflow: visible; }'
		+ '.bd-balloon.pop { animation: bd-pop 0.18s ease-out forwards; }'
		+ '@keyframes bd-rise { from { transform: translateY(110vh); } to { transform: translateY(0); } }'
		+ '@keyframes bd-bob { from { transform: translateY(0) rotate(-3deg); } to { transform: translateY(-14px) rotate(3deg); } }'
		+ '@keyframes bd-pop { to { transform: scale(1.5); opacity: 0; } }'
		+ '.bd-chip { position: fixed; left: 14px; top: calc(var(--lb-h) / 2); transform: translateY(-50%); z-index: 111; display: inline-flex; align-items: center; gap: 6px;'
		+ ' margin: 0; padding: 3px 11px; border: 0; border-radius: 999px; cursor: pointer; font: inherit; font-size: 0.85em; font-weight: bold; line-height: 1.3; color: #3C303E;'
		+ ' background: linear-gradient(90deg, #F2B33D, #FB8C73); white-space: nowrap; }'
		+ '.bd-chip:hover { filter: brightness(1.08); }'
		+ '.bd-chip[hidden] { display: none; }'
		+ '@media (max-width: 999px) { .bd-chip { display: none; } }'
		+ '.bd-veil { position: fixed; inset: 0; z-index: 200; display: grid; place-items: center; padding: 16px; background: rgba(20, 14, 22, 0.45); animation: bd-fade 0.3s both; }'
		+ '@keyframes bd-fade { from { opacity: 0; } }'
		+ '.bd-card { position: relative; width: min(380px, 100%); box-sizing: border-box; padding: 26px 24px 22px; border-radius: 22px; text-align: center;'
		+ ' background: var(--color3, #F5EEE2); color: var(--color1, #3C303E); box-shadow: 0 18px 50px rgba(0,0,0,0.35); animation: bd-in 0.5s cubic-bezier(.2,1.4,.4,1) both; overflow: hidden; }'
		+ ':root[data-theme="dark"] .bd-card { box-shadow: 0 0 0 1px #ffffff26, 0 18px 50px rgba(0,0,0,0.6); }'
		+ '@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) .bd-card { box-shadow: 0 0 0 1px #ffffff26, 0 18px 50px rgba(0,0,0,0.6); } }'
		+ '@keyframes bd-in { from { transform: scale(0.6) rotate(-4deg); opacity: 0; } }'
		+ '.bd-card::before { content: ""; position: absolute; inset: 0 0 auto; height: 8px; background: repeating-linear-gradient(90deg, #FB7F64 0 24px, #F2B33D 24px 48px, #3BA99C 48px 72px, #5B8DEF 72px 96px, #AF0069 96px 120px); }'
		+ '.bd-card h2 { margin: 6px 0 8px; font-family: Freeman, sans-serif; font-weight: normal; font-size: 2.1em; line-height: 1.1;'
		+ ' background: linear-gradient(90deg, rgb(175, 0, 105), #FB7F64); -webkit-background-clip: text; background-clip: text; color: transparent; }'
		+ '.bd-card p { margin: 0 0 6px; font-size: 1.02em; line-height: 1.45; }'
		+ '.bd-card .bd-sig { font-family: Freeman, sans-serif; font-size: 1.15em; opacity: 0.8; margin-top: 10px; }'
		+ '.bd-card button { margin-top: 14px; padding: 8px 22px; border: 0; border-radius: 999px; background: #3C303E; color: #F5EEE2; font: inherit; font-weight: bold; cursor: pointer; }'
		+ ':root[data-theme="dark"] .bd-card button { background: #FB7F64; color: #110E14; }'
		+ '@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) .bd-card button { background: #FB7F64; color: #110E14; } }'
		+ '.bd-flame { transform-box: fill-box; transform-origin: 50% 100%; animation: bd-flick 0.5s ease-in-out infinite alternate; }'
		+ '@keyframes bd-flick { from { transform: scale(1, 1) rotate(-3deg); } to { transform: scale(0.85, 1.12) rotate(3deg); } }'
		+ '.bd-confetti { position: fixed; inset: 0; z-index: 201; pointer-events: none; }'
		+ '@media (prefers-reduced-motion: reduce) { .bd-flag, .bd-balloon, .bd-flame, .bd-card, .bd-veil { animation: none !important; } }';

	function bdStill() { return matchMedia('(prefers-reduced-motion: reduce)').matches; }
	function bdToday() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
	// first names of the family's students whose birthday is today
	function bdNames() {
		var d = state.data, list = d && !d.loading && d.birthdays;
		if (!list || !list.length) return [];
		var now = new Date(), md = bdToday().slice(5), y = now.getFullYear();
		var leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
		return list.filter(function (b) { return b.md === md || (!leap && b.md === '02-29' && md === '02-28'); })
			.map(function (b) { return b.first; }).filter(function (n, i, a) { return a.indexOf(n) === i; });
	}

	function paintBirthday() {
		var names = bdNames();
		var who = names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0] || '';
		if (who === bd.who) return;
		bdOff();
		bd.who = who;
		if (who) bdOn();
	}

	function bdOff() {
		bd.els.forEach(function (el) { el.remove(); }); bd.els = []; bd.chip = null;
		document.body.classList.remove('bd-on');
	}

	function bdOn() {
		if (!document.getElementById('bd-style')) {
			var st = document.createElement('style'); st.id = 'bd-style'; st.textContent = bdCss; document.head.appendChild(st);
		}
		if (!bd.hooked) {
			bd.hooked = true;
			addEventListener('resize', function () { if (bd.who) { bdGarland(); bdBalloons(); } });
			addEventListener('load', function () { if (bd.who) bdPlaceGarland(); });
		}
		document.body.classList.add('bd-on');
		var g = document.createElement('div'); g.className = 'bd-garland'; g.id = 'bd-garland'; g.setAttribute('aria-hidden', 'true');
		document.body.appendChild(g); bd.els.push(g);
		bdGarland(); bdBalloons();
		var c = document.createElement('button'); c.type = 'button'; c.className = 'bd-chip';
		c.innerHTML = '🎂 <span>Happy birthday, ' + esc(bd.who) + '!</span>';
		c.addEventListener('click', bdCard);
		document.body.appendChild(c); bd.els.push(c); bd.chip = c;
		bdChip();
		// the card opens by itself once a day in each browser (always in the preview)
		if (preview || store.get(BD_CARD_KEY) !== bdToday()) {
			store.set(BD_CARD_KEY, bdToday());
			setTimeout(function () { if (bd.who) bdCard(); }, 900);
		}
	}

	// the chip shows only while the bar does
	function bdChip() { if (bd.chip) bd.chip.hidden = !bar || bar.hidden; }

	// just under the (fixed) navbar, in the page, so it scrolls away under the navbar
	function bdPlaceGarland() {
		var g = document.getElementById('bd-garland'), nav = document.querySelector('.navbar');
		if (!g) return;
		if (!nav) return void setTimeout(bdPlaceGarland, 100);
		g.style.top = nav.getBoundingClientRect().bottom + (getComputedStyle(nav).position === 'fixed' ? 0 : scrollY) + 4 + 'px';
	}

	function bdGarland() {
		var g = document.getElementById('bd-garland');
		if (!g) return;
		bdPlaceGarland();
		var W = document.documentElement.clientWidth, sag = W < 600 ? 10 : 16, step = W < 600 ? 24 : 38;
		var word = W >= 560 ? 'HAPPY BIRTHDAY' : '';
		var n = Math.max(2, Math.floor((W - 20) / step)), first = Math.round((n - word.length) / 2);
		var svg = '<svg viewBox="0 0 ' + W + ' 90" preserveAspectRatio="none"><path d="M0 6 Q' + W / 2 + ' ' + (6 + 2 * sag) + ' ' + W + ' 6" fill="none" stroke="#8a7a6a" stroke-width="1.5"/>';
		for (var i = 0; i < n; i++) {
			var x = 10 + step * (i + 0.5) + ((W - 20) - n * step) / 2, t = x / W, y = 6 + 4 * sag * t * (1 - t);
			var ang = Math.atan2(4 * sag * (1 - 2 * t) / W, 1) * 180 / Math.PI;
			var ch = word && i >= first ? word.charAt(i - first) : '';
			if (ch === ' ') continue;
			var w = step - 5, h = w * 1.1;
			svg += '<g class="bd-flag" style="--r:' + ang.toFixed(1) + 'deg; animation-delay:' + (-(i * 0.37) % 3.2).toFixed(2) + 's">'
				+ '<path d="M' + (x - w / 2) + ' ' + y + ' L' + (x + w / 2) + ' ' + y + ' L' + x + ' ' + (y + h) + 'Z" fill="' + BD_COLORS[i % BD_COLORS.length] + '"/>'
				+ (ch ? '<text x="' + x + '" y="' + (y + h * 0.5) + '" text-anchor="middle">' + ch + '</text>' : '')
				+ '</g>';
		}
		g.innerHTML = svg + '</svg>';
	}

	// only where the side margins have room for them
	function bdBalloons() {
		bd.els = bd.els.filter(function (el) { if (el.classList.contains('bd-balloons')) { el.remove(); return false; } return true; });
		var W = document.documentElement.clientWidth;
		if ((W - Math.min(1000, W)) / 2 < 80) return;
		var one = function (c, h) {
			return '<svg viewBox="0 0 46 ' + (h + 60) + '"><path d="M23 58 C 20 ' + (58 + h * 0.3) + ', 27 ' + (58 + h * 0.6) + ', 22 ' + (58 + h) + '" stroke="#8a7a6a" stroke-width="1.2" fill="none"/>'
				+ '<ellipse cx="23" cy="28" rx="21" ry="26" fill="' + c + '"/><path d="M19 56 L27 56 L23 51Z" fill="' + c + '"/>'
				+ '<ellipse cx="15" cy="17" rx="4.5" ry="8" fill="#fff" opacity="0.35" transform="rotate(25 15 17)"/></svg>';
		};
		[['left', [[0, 150, 14], [3, 210, 44], [2, 120, 70]]], ['right', [[4, 180, 18], [1, 120, 46], [5, 230, 72]]]].forEach(function (side, si) {
			var g = document.createElement('div'); g.className = 'bd-balloons ' + side[0]; g.setAttribute('aria-hidden', 'true');
			side[1].forEach(function (b, k) {
				var el = document.createElement('div'); el.className = 'bd-balloon'; el.title = 'Pop!';
				el.style[side[0]] = b[2] - 23 + 'px';
				el.style.animationDelay = (k * 0.25 + si * 0.1) + 's, ' + (2.6 + k * 0.7) + 's';
				el.innerHTML = one(BD_COLORS[b[0]], b[1]);
				el.addEventListener('click', function (e) { el.classList.add('pop'); bdBurst(e.clientX, e.clientY, 40); setTimeout(function () { el.remove(); }, 200); });
				g.appendChild(el);
			});
			document.body.appendChild(g); bd.els.push(g);
		});
	}

	var BD_CAKE = '<svg width="120" height="104" viewBox="0 0 120 104" aria-hidden="true">'
		+ '<ellipse cx="60" cy="98" rx="50" ry="5" fill="#000" opacity="0.08"/>'
		+ '<rect x="16" y="58" width="88" height="38" rx="8" fill="#AF0069"/>'
		+ '<rect x="24" y="30" width="72" height="32" rx="8" fill="#FB7F64"/>'
		+ '<path d="M24 40 q9 10 18 0 q9 10 18 0 q9 10 18 0 q9 10 18 0 V38 H24Z" fill="#F5EEE2"/>'
		+ '<path d="M16 68 q11 10 22 0 q11 10 22 0 q11 10 22 0 q11 10 22 0 V66 H16Z" fill="#F5EEE2"/>'
		+ [40, 60, 80].map(function (x, i) {
			return '<rect x="' + (x - 3) + '" y="12" width="6" height="19" rx="2" fill="' + ['#5B8DEF', '#F2B33D', '#3BA99C'][i] + '"/>'
				+ '<path class="bd-flame" style="animation-delay:-' + i * 0.17 + 's" d="M' + x + ' 0 C ' + (x + 6) + ' 6, ' + (x + 4) + ' 11, ' + x + ' 11 C ' + (x - 4) + ' 11, ' + (x - 6) + ' 6, ' + x + ' 0Z" fill="#F2B33D"/>';
		}).join('')
		+ '</svg>';

	function bdCard() {
		if (document.querySelector('.bd-veil')) return;
		var v = document.createElement('div'); v.className = 'bd-veil';
		v.innerHTML = '<div class="bd-card" role="dialog" aria-modal="true" aria-label="Happy birthday">' + BD_CAKE
			+ '<h2>Happy birthday, ' + esc(bd.who) + '!</h2>'
			+ '<p>Wishing you a wonderful day and a great year ahead.</p>'
			+ '<p class="bd-sig">– Trevor</p>'
			+ '<button type="button">Thanks!</button></div>';
		document.body.appendChild(v);
		var btn = v.querySelector('button');
		var close = function () { v.remove(); removeEventListener('keydown', key); };
		var key = function (e) { if (e.key === 'Escape') close(); };
		v.addEventListener('click', function (e) { if (e.target === v || e.target === btn) close(); });
		addEventListener('keydown', key);
		btn.focus({ preventScroll: true });
		var r = v.querySelector('.bd-card').getBoundingClientRect();
		setTimeout(function () { bdBurst(innerWidth / 2, r.top + 20, 160); }, 250);
	}

	function bdBurst(x, y, count) {
		if (bdStill()) return;
		if (!bd.cv) { bd.cv = document.createElement('canvas'); bd.cv.className = 'bd-confetti'; bd.cv.setAttribute('aria-hidden', 'true'); bd.ctx = bd.cv.getContext('2d'); }
		if (!bd.cv.isConnected) document.body.appendChild(bd.cv);
		bd.cv.width = innerWidth; bd.cv.height = innerHeight;
		for (var i = 0; i < count; i++) {
			var a = Math.random() * Math.PI * 2, s = 3 + Math.random() * 9;
			bd.bits.push({ x: x, y: y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 6, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, w: 6 + Math.random() * 5, h: 3 + Math.random() * 4, c: BD_COLORS[i % BD_COLORS.length], life: 0 });
		}
		if (!bd.running) { bd.running = true; requestAnimationFrame(bdTick); }
	}
	function bdTick() {
		var cv = bd.cv, ctx = bd.ctx;
		ctx.clearRect(0, 0, cv.width, cv.height);
		bd.bits = bd.bits.filter(function (b) { return b.life < 160 && b.y < cv.height + 20; });
		bd.bits.forEach(function (b) {
			b.life++; b.vy += 0.25; b.vx *= 0.985; b.vy *= 0.985; b.x += b.vx; b.y += b.vy; b.r += b.vr;
			ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.r); ctx.globalAlpha = Math.min(1, (160 - b.life) / 40);
			ctx.fillStyle = b.c; ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h * Math.abs(Math.cos(b.life * 0.15))); ctx.restore();
		});
		if (bd.bits.length) requestAnimationFrame(bdTick); else { bd.running = false; cv.remove(); }
	}

	// ---------- start ----------
	function start() {
		var code = params.get('signin');
		if (code) {
			// take the code out of the address bar, so it isn't bookmarked or shared
			params.delete('signin');
			history.replaceState(null, '', location.pathname + (params.toString() ? '?' + params : '') + location.hash);
			box.mode = 'redeeming'; renderBox();
			call('redeem', { code: code, device: deviceName() }).then(function (d) {
				if (d.token) { store.set(TOKEN_KEY, d.token); box.mode = 'signedin'; state.data = { email: d.email, loading: true }; render(); return refresh(); }
				box.mode = 'form';
				box.msg = 'That magic link has expired or was already used. Enter your email for a new one.';
			}).catch(function () { box.mode = 'form'; box.msg = 'Couldn’t reach the server to link your account. Please open the link again in a minute.'; })
				.then(function () { renderBox(); });
		} else renderBox();

		if (preview) refresh();
		else if (token()) {
			// show the last answer straight away, then check for a newer one
			var c = cached();
			var fresh = c && Date.now() - c.at < STALE_MS;
			state.data = fresh ? c.data : { email: c && c.data.email, loading: true };
			state.at = fresh ? c.at : 0;
			render(); renderBox(); announce();
			if (!code && Date.now() - state.at > 60e3) refresh();
		}
		hookCalendar();   // in case the calendar loaded first
		setInterval(function () { if (state.data) { render(); meta(); boxStatus(); } }, 1000);
		// timers stop while a tab is hidden or a device sleeps: look again on the way back
		function back() {
			if (preview || !token() || document.hidden || Date.now() - state.at < RECHECK_MS) return;
			if (state.data && Date.now() - state.at >= STALE_MS) { state.data = { email: state.data.email, loading: true }; render(); }
			refresh();
		}
		document.addEventListener('visibilitychange', back);
		['focus', 'pageshow', 'online'].forEach(function (ev) { addEventListener(ev, back); });
		setInterval(function () { if (token() || preview) refresh(); }, REFRESH_MS);
		pinBox();
	}
	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
	else start();
})();
