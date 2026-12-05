//
// SECTION 0: LIGHT/DARK THEME
//
// Apply a previously chosen theme as early as possible so the page doesn't
// flash. With no saved choice, the CSS prefers-color-scheme block handles the
// device default (no JS needed). The nav toggle (in navigation.html) writes the
// choice to localStorage.
(function themeToggleSetup() {
    var root = document.documentElement;
    // Apply a saved choice early to avoid a flash (device default handled by CSS).
    try {
        var saved = localStorage.getItem('theme');
        if (saved === 'dark' || saved === 'light') root.setAttribute('data-theme', saved);
    } catch (e) {}

    var mq = window.matchMedia('(prefers-color-scheme: dark)');
    // Any theme flip (nav toggle, floating toggle, device setting) puts every
    // element on one short fade for a moment; see html.theme-switching in style.css.
    function markThemeSwitch() {
        root.classList.add('theme-switching');
        clearTimeout(markThemeSwitch.t);
        markThemeSwitch.t = setTimeout(function () { root.classList.remove('theme-switching'); }, 300);
    }
    new MutationObserver(markThemeSwitch).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    mq.addEventListener('change', markThemeSwitch);
    function effective() {
        var a = root.getAttribute('data-theme');
        if (a === 'dark' || a === 'light') return a;
        return mq.matches ? 'dark' : 'light';
    }
    // On pages without the site nav (e.g. italki lesson pages), add a floating
    // toggle. Pages that have <trevorkafka-nav> use the nav toggle instead.
    function addFloatingToggle() {
        if (document.querySelector('trevorkafka-nav')) return;
        if (document.getElementById('theme-toggle-float') || !document.body) return;
        var btn = document.createElement('button');
        btn.id = 'theme-toggle-float';
        btn.type = 'button';
        btn.setAttribute('aria-label', 'Toggle dark mode');
        btn.style.cssText = 'position:fixed;top:14px;right:14px;z-index:1000;width:42px;height:42px;border-radius:50%;border:1px solid var(--surface-border);background:var(--color3);color:var(--color1);cursor:pointer;box-shadow:1px 1px 10px var(--shadow);font-size:18px;display:flex;align-items:center;justify-content:center;padding:0;margin:0;';
        // Same spin + cross-fade as the nav toggle (snippets/navigation.html):
        // two glyphs stack in .tt-icon, which rotates 180° per click.
        var host = document.createElement('span');
        host.className = 'tt-icon';
        btn.appendChild(host);
        function glyph(dark) {
            return '<i class="fa-solid ' + (dark ? 'fa-sun' : 'fa-moon') + ' fa-fw"></i>';
        }
        function updateIcon() {
            var g = host.querySelector('.tt-glyph');
            if (!g) { g = document.createElement('span'); g.className = 'tt-glyph'; host.appendChild(g); }
            g.innerHTML = glyph(effective() === 'dark');
        }
        var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        // Moon (light mode) rests upright at even multiples of 180°.
        var rot = effective() === 'dark' ? 180 : 0;
        btn.addEventListener('click', function () {
            var next = effective() === 'dark' ? 'light' : 'dark';
            root.setAttribute('data-theme', next);
            try { localStorage.setItem('theme', next); } catch (e) {}
            if (reduceMotion) { updateIcon(); return; }
            rot += 180;
            host.style.transform = 'rotate(' + rot + 'deg)';
            var old = host.querySelector('.tt-glyph');
            var g = document.createElement('span');
            g.className = 'tt-glyph';
            g.style.opacity = '0';
            g.innerHTML = glyph(next === 'dark');
            host.appendChild(g);
            void g.offsetWidth;   // reflow so the opacity transition runs
            g.style.opacity = '1';
            if (old) old.style.opacity = '0';
            setTimeout(function () { if (old && old.parentNode) old.parentNode.removeChild(old); }, 400);
        });
        mq.addEventListener('change', function () {
            if (!root.getAttribute('data-theme')) updateIcon();
        });
        document.body.appendChild(btn);
        updateIcon();
        // Set the initial rotation without animating.
        if (!reduceMotion && rot) {
            host.style.transition = 'none';
            host.style.transform = 'rotate(' + rot + 'deg)';
            void host.offsetWidth;
            host.style.transition = '';
        }
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', addFloatingToggle);
    } else {
        addFloatingToggle();
    }
})();

// Closed <details> content doesn't get restyled when the theme flips, so on
// first open its text (notably MathJax equations) would cross-fade from the old
// theme's colors. Turn transitions off for that one open so colors snap.
(function snapColorsOnDetailsOpen() {
    document.addEventListener('click', function (e) {
        var s = e.target.closest && e.target.closest('summary');
        var d = s && s.parentElement;
        if (!d || d.tagName !== 'DETAILS' || d.open) return;
        d.classList.add('theme-snap');
        setTimeout(function () { d.classList.remove('theme-snap'); }, 100);
    }, true);
})();

//
// SECTION 0.25: FULL-HEIGHT CONTENT ABOVE THE FOOTER
//
// Wrap everything above the footer in one element that's at least a viewport
// tall (see #above-footer in style.css). On short pages this keeps the footer
// just below the fold, so it's only revealed on scroll. Runs synchronously —
// script.js is deferred, so the DOM (including <trevorkafka-footer>) is parsed.
(function padAboveFooter() {
    var footer = document.querySelector('body > trevorkafka-footer, body > footer');
    if (!footer || document.getElementById('above-footer')) return;
    var wrap = document.createElement('div');
    wrap.id = 'above-footer';
    // Collect every body child before the footer, except the fixed nav.
    var node = document.body.firstChild;
    var toMove = [];
    while (node && node !== footer) {
        var isNav = node.nodeType === 1 && node.tagName.toLowerCase() === 'trevorkafka-nav';
        if (!isNav) toMove.push(node);
        node = node.nextSibling;
    }
    document.body.insertBefore(wrap, footer);
    toMove.forEach(function (n) { wrap.appendChild(n); });
})();

//
// SECTION 0.5: CLOUDFLARE WEB ANALYTICS (cookieless, privacy-friendly)
//
// Injected here so every page that loads script.js is tracked automatically,
// without pasting the beacon into each HTML file. Cloudflare's beacon reads the
// token from the data-cf-beacon attribute on its own <script> element.
(function loadCloudflareAnalytics() {
    var s = document.createElement('script');
    s.defer = true;
    s.src = 'https://static.cloudflareinsights.com/beacon.min.js';
    s.setAttribute('data-cf-beacon', '{"token": "389e2db315b8432fbe6d5844de5f490e"}');
    document.head.appendChild(s);
})();

//
// SECTION 1: CUSTOM HTML TAG REPLACEMENTS
//

//navigation bar HTML insertion and addition of "active-link" class to current page for styling purposes
$('trevorkafka-nav').load('/snippets/navigation.html', function() {
        // the headshot in the left end: the bar's height inside its border (where the photo is placed from), for its size and the name's room
        var bar = document.querySelector('.navbar.nav-has-photo');
        if (bar) {
            var setH = function () { var b = parseFloat(getComputedStyle(bar).borderTopWidth) || 0; bar.style.setProperty('--nav-h', (bar.getBoundingClientRect().height - 2 * b) + 'px'); };
            // the photo only while the links fit on one line: tried with it, and left out if they'd
            // wrap (a linked visitor's bar has more links), so the bar never grows for it
            var links = function () { return [].filter.call(bar.querySelectorAll('.flexcontainer > a, .flexcontainer > .nav-dropdown'), function (e) { return e.offsetParent && getComputedStyle(e).position !== 'absolute'; }); };
            var wraps = function () { var l = links(); if (l.length < 2) return false; var t = l[0].getBoundingClientRect().top; return l.some(function (e) { return Math.abs(e.getBoundingClientRect().top - t) > 4; }); };
            // still two lines without it (a narrow phone): the light/dark circle keeps the one-line size,
            // centred in the right end, rather than growing with the bar
            var oneLine = 0;
            var fit = function () {
                bar.classList.remove('nav-photo-off', 'nav-wrapped'); bar.style.removeProperty('--nav-h1');
                if (wraps()) bar.classList.add('nav-photo-off');
                var w = wraps(); bar.classList.toggle('nav-wrapped', w);
                setH();
                var cur = parseFloat(bar.style.getPropertyValue('--nav-h')) || 0;
                if (!w) oneLine = cur;
                else { var l = links()[0], cs = getComputedStyle(bar.querySelector('.navbar-elements') || bar); bar.style.setProperty('--nav-h1', (oneLine || (l ? l.getBoundingClientRect().height + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) : cur)) + 'px'); }
            };
            fit();
            if (window.ResizeObserver) new ResizeObserver(setH).observe(bar);
            var fq = 0, queueFit = function () { clearTimeout(fq); fq = setTimeout(fit, 30); };
            window.addEventListener('resize', queueFit);
            if (window.MutationObserver) new MutationObserver(queueFit).observe(bar.querySelector('.navbar-elements') || bar, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'href'] });
            if (document.fonts && document.fonts.ready) document.fonts.ready.then(queueFit);
            // (and whenever the links' own box changes size: a late web font, a link swapped in)
            var fc = bar.querySelector('.flexcontainer');
            if (fc && window.ResizeObserver) new ResizeObserver(queueFit).observe(fc);
            if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', queueFit);
        }
        // Bare "/" (e.g. www.trevorkafka.com with no /index.html) yields an empty
        // page name, so treat that as the homepage.
        var id = window.location.pathname.split("/").pop().split(".")[0] || "index";
        if (id) {
            var $active = $("#" + id);
            $active.addClass("active-link");
            // If the current page lives in the Students dropdown, also highlight
            // the top-level "Students" trigger, like the other navbar links.
            if ($active.closest(".nav-dropdown-menu").length) {
                $(".nav-dropdown-trigger").addClass("active-link");
            }
        }
    });

//other replacements
$('trevorkafka-email').load('/snippets/email.html')
$('trevorkafka-footer').load('/snippets/footer.html', function() {
        var y = document.getElementById('footer-year');
        if (y) y.textContent = new Date().getFullYear();
    })
$('trevorkafka-announcement').load('/snippets/announcement.html')
$(`trevorkafka-availability`).load('/snippets/availability.html')

//
// SECTION 2: SPECIFIC-USE FUNCTIONS
//

//FADE SLIDE INS
// adapted from https://blog.hubspot.com/website/css-fade-in

$(document).on("scroll", function() {
  var pageTop = $(document).scrollTop();
  var pageBottom = pageTop + $(window).height();
  var fades = $(".fade");

  for (var i = 0; i < fades.length; i++) {
    var fade = fades[i];
    if ($(fade).position().top < pageBottom) {
      $(fade).addClass("visible");
    }
  }
});

// SUMMARY/DETAILS: FAQ panels open/close with a smooth height+fade animation,
// and only one panel stays open at a time.
// (Native <details> can't be transitioned, so the summary click is intercepted
// and the content div is animated via the Web Animations API before the open
// state actually flips. Keyboard/other toggles fall back to an instant switch.)

const All_Details = document.querySelectorAll('div.FAQ > details');
const FAQ_ANIM_MS = 260;
const FAQ_REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// The open/close STATE is driven by a timer (which always runs, even in a
// backgrounded tab), so a panel can never get stuck; the Web Animations pass is
// purely visual polish that plays when the page is actually being painted.
// We animate the <details> element's own height (not a single content child),
// so panels work regardless of how their content is structured — some have one
// wrapper div, others have several loose children after the summary.
function faqCleanup(det, anim) {
  if (anim) anim.cancel();
  det.style.overflow = '';
  det.style.height = '';
  delete det.dataset.faqBusy;
}

function faqOpen(det) {
  if (FAQ_REDUCED) { det.open = true; return; }
  const startH = det.offsetHeight;   // collapsed height (summary only)
  det.open = true;
  const endH = det.offsetHeight;     // expanded height (summary + content)
  det.dataset.faqBusy = 'open';
  det.style.overflow = 'hidden';
  const anim = det.animate(
    [{ height: startH + 'px' }, { height: endH + 'px' }],
    { duration: FAQ_ANIM_MS, easing: 'ease', fill: 'forwards' }
  );
  clearTimeout(det._faqTimer);
  det._faqTimer = setTimeout(() => faqCleanup(det, anim), FAQ_ANIM_MS);
}

function faqClose(det) {
  if (FAQ_REDUCED) { det.open = false; return; }
  const summary = det.querySelector('summary');
  const startH = det.offsetHeight;                       // expanded height
  const endH = summary ? summary.offsetHeight : 0;       // collapsed target
  det.dataset.faqBusy = 'close';
  det.style.overflow = 'hidden';
  const anim = det.animate(
    [{ height: startH + 'px' }, { height: endH + 'px' }],
    { duration: FAQ_ANIM_MS, easing: 'ease', fill: 'forwards' }
  );
  clearTimeout(det._faqTimer);
  det._faqTimer = setTimeout(() => { det.open = false; faqCleanup(det, anim); }, FAQ_ANIM_MS);
}

// Other <details> (e.g. "Show intermediate steps" in articles) get a softer,
// Apple-style ease: the height glides with a decelerating curve while the
// content fades and drifts into place. Each panel opens independently.
const SMOOTH_MS = 450;
const SMOOTH_EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';

function smoothToggle(det) {
  const opening = !det.open;
  const startH = det.offsetHeight;
  det.open = true;
  const openH = det.offsetHeight;
  det.open = false;
  const closedH = det.offsetHeight;   // measured closed, since summary styling differs when open
  det.open = true;
  const content = [...det.children].filter(el => el.tagName !== 'SUMMARY');
  det.dataset.smoothBusy = '1';
  det.style.overflow = 'hidden';
  const anims = [det.animate(
    [{ height: startH + 'px' }, { height: (opening ? openH : closedH) + 'px' }],
    { duration: SMOOTH_MS, easing: SMOOTH_EASE, fill: 'forwards' }
  )];
  content.forEach(el => anims.push(el.animate(
    opening
      ? [{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }]
      : [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-6px)' }],
    { duration: opening ? SMOOTH_MS : SMOOTH_MS * 0.6, easing: SMOOTH_EASE, fill: 'forwards' }
  )));
  clearTimeout(det._smoothTimer);
  det._smoothTimer = setTimeout(() => {
    if (!opening) det.open = false;
    anims.forEach(a => a.cancel());
    det.style.overflow = '';
    delete det.dataset.smoothBusy;
  }, SMOOTH_MS);
}

document.querySelectorAll('details').forEach(det => {
  if (det.matches('div.FAQ > details')) return;   // FAQ panels have their own accordion below
  const summary = det.querySelector('summary');
  if (!summary || FAQ_REDUCED) return;
  summary.addEventListener('click', function (e) {
    e.preventDefault();
    if (!det.dataset.smoothBusy) smoothToggle(det);
  });
});

All_Details.forEach(det => {
  const summary = det.querySelector('summary');
  if (!summary) return;

  summary.addEventListener('click', function (e) {
    e.preventDefault();
    if (det.dataset.faqBusy) return;   // ignore clicks mid-animation
    if (det.open) {
      faqClose(det);
    } else {
      All_Details.forEach(other => { if (other !== det && other.open) faqClose(other); });
      faqOpen(det);
    }
  });

  // Keep "one open at a time" for opens that bypass the click handler
  // (keyboard, or a link that sets .open directly).
  det.addEventListener('toggle', function () {
    if (det.dataset.faqBusy || !det.open) return;
    All_Details.forEach(other => { if (other !== det && other.open) faqClose(other); });
  });
});

// If the page is loaded with a #hash pointing at an FAQ panel (e.g. a cross-page
// link to a specific question), open that panel and bring it into view.
function openFaqFromHash() {
  const id = decodeURIComponent(location.hash.slice(1));
  if (!id) return null;
  const el = document.getElementById(id);
  if (!el || el.tagName !== 'DETAILS' || !el.closest('div.FAQ')) return null;
  if (!el.open) faqOpen(el);
  el.scrollIntoView({ block: 'start' });   // respects scroll-margin-top; instant so re-pins don't drift
  return el;
}

// Content above the FAQ (nav, announcement, the availability calendar, the
// TutorBird widget) loads asynchronously and pushes the target down after the
// first scroll. Re-pin every 200ms until the target's position holds steady,
// but stop immediately if the visitor starts scrolling themselves.
let faqPinTimer = null;
function pinFaqFromHash() {
  if (faqPinTimer) { clearInterval(faqPinTimer.iv); faqPinTimer.stop(); }
  const first = openFaqFromHash();
  if (!first) return;

  let last = -1, stable = 0, ticks = 0;
  function stop() {
    window.removeEventListener('wheel', stop);
    window.removeEventListener('touchmove', stop);
    window.removeEventListener('keydown', onKey);
    if (faqPinTimer) { clearInterval(faqPinTimer.iv); faqPinTimer = null; }
  }
  function onKey(e) {
    if (['ArrowUp','ArrowDown','PageUp','PageDown','Home','End',' ','Spacebar'].indexOf(e.key) !== -1) stop();
  }
  window.addEventListener('wheel', stop, { passive: true });
  window.addEventListener('touchmove', stop, { passive: true });
  window.addEventListener('keydown', onKey);

  const iv = setInterval(function () {
    const el = openFaqFromHash();
    if (!el) { stop(); return; }
    const top = Math.round(el.getBoundingClientRect().top);
    if (top === last) { if (++stable >= 3) stop(); }
    else { stable = 0; last = top; }
    if (++ticks > 25) stop();   // ~5s hard cap
  }, 200);
  faqPinTimer = { iv: iv, stop: stop };
}

pinFaqFromHash();
window.addEventListener('hashchange', pinFaqFromHash);
window.addEventListener('load', pinFaqFromHash);

//READ MORE: cript that makes "read more" links in the blockquote section

$(document).ready(function() {
    var max = 200;
    if (window.screen.width < 900) {
    	$(".readMore").each(function() {
	        var str = $(this).text();
	        if (str.length > max) {
	            var subStr = str.substring(0, max);
	            var hiddenStr = str.substring(max, str.length);
	            $(this).empty().html(subStr);
	            $(this).append('<a href="javascript:void(0);" class="link"><span style="color:black">...</span> read more</a>');
	            $(this).append('<span class="addText">' + hiddenStr + '</span>');
	        }
	    });
	    $(".link").click(function() {
	        $(this).siblings(".addText").contents().unwrap();
	        $(this).remove();
	    });
    };
});

//MASONRY: setup (only on pages that load the Masonry plugin — calling it elsewhere would throw and kill the rest of this script)

	if ($.fn.masonry) {
		$('.grid').masonry({
			itemSelector: '.grid > div',
			columnWidth: 300,
			gutter: 20,
			fitWidth: true,
			// transitionDuration: 0
		});

		// re-pack whenever a <details> opens or closes. Panels animate their height (smoothToggle,
		// SMOOTH_MS), so also re-pack once that finishes; packing only at the start measured the
		// card mid-animation and left an opened card overlapping whatever sits below the grid.
		const repack = () => $('.grid').masonry();
		document.addEventListener('toggle', repack, true);
		document.addEventListener('click', e => {
			if (e.target.closest && e.target.closest('summary')) setTimeout(repack, (typeof SMOOTH_MS === 'number' ? SMOOTH_MS : 0) + 30);
		}, true);
	}

//MATHJAX: default config. Pages that need their own settings (e.g. /ask.html, /articles/*) define window.MathJax inline before this runs and it is respected.

	window.MathJax = window.MathJax || {
		tex: {
		    inlineMath: [['$', '$'], ['\\(', '\\)']]
		  }
	};

	//refreshes Masonry layout once MathJax is fully loaded via an annoying workaround
	window.addEventListener('load', function () {
		if ($.fn.masonry && window.MathJax && MathJax.startup && MathJax.startup.promise) {
			MathJax.startup.promise.then(() => {
				refresh = setInterval("$('.grid').masonry()",100);
				setTimeout("clearInterval(refresh)", 1000); //workaround: performs ten refreshes spaced apart by 100ms in order to enusre that the masonry layout is adjusted in accordance with the completed mathjax rendering
			});
		}
	});

//EMAIL LINK TOOLTIP STUFF

	//define function setText(text) that sets the all the tooltip texts to text
	function setText(text) {
		Array.from(document.getElementsByClassName("tooltiptext")).forEach(function (ele, index) {
			ele.innerHTML = text;
		}); 
	}

	//define a function that both copies the email address and changes the tooltip text to notify that the email has been copied
	function copyEmail() {
		var copyText = "tutor@trevorkafka.com";
		navigator.clipboard.writeText(copyText);
	  setText("Copied: " + copyText);
	}

	function copyWaitlistEmail() {
		var copyText = "tutor+waitlist@trevorkafka.com";
		navigator.clipboard.writeText(copyText);
	  setText("Copied: " + copyText);
	}

	function copyPersonalEmail() {
		var copyText = "trevor@trevorkafka.com";
		navigator.clipboard.writeText(copyText);
	  setText("Copied: " + copyText);
	}

	function copyPhone() {
		var copyText = "+19142550499";
		navigator.clipboard.writeText(copyText);
	  setText("Copied: " + copyText);
	}

	//define a function that resets the tooltip text when the mouse is no longer hovering over the email address
	function outFunc() {
		setText("Copy to clipboard");
	}

//RESIZE IFRAME HEIGHT (include onload="resizeIframe(this)" in the iframe tag)
 function resizeIframe(iframe) {
            iframe.style.height = iframe.contentWindow.document.body.scrollHeight + 'px';
        }

//
// SECTION 3: LIST ITEM REFERENCES
//
// <a class="ref" href="#some-id"></a> is filled in with the number of the
// <li id="some-id"> it points to, so references renumber if the list changes.
// After following one, a floating button (bottom right) returns the reader to
// the reference they clicked; it goes away once used or once they scroll back.
var refReturnBtn = null, refReturnFrom = null;
function hideRefReturn() {
    if (refReturnBtn) refReturnBtn.classList.remove('visible');
    refReturnFrom = null;
}
function showRefReturn(link) {
    if (!refReturnBtn) {
        refReturnBtn = document.createElement('button');
        refReturnBtn.type = 'button';
        refReturnBtn.id = 'ref-return';
        refReturnBtn.innerHTML = '<i class="fa-solid fa-arrow-down" aria-hidden="true"></i> Back to reading';
        refReturnBtn.addEventListener('click', function() {
            var from = refReturnFrom;
            hideRefReturn();
            if (from) from.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
        document.body.appendChild(refReturnBtn);
        // hide once the reader is back near the link on their own
        window.addEventListener('scroll', function() {
            if (!refReturnFrom || refReturnBtn.dataset.settling) return;
            var r = refReturnFrom.getBoundingClientRect();
            if (r.top > 0 && r.bottom < window.innerHeight) hideRefReturn();
        }, { passive: true });
    }
    refReturnFrom = link;
    // ignore the scroll we're about to start toward the assumptions box
    refReturnBtn.dataset.settling = '1';
    setTimeout(function() { delete refReturnBtn.dataset.settling; }, 1200);
    refReturnBtn.classList.add('visible');
}
// A list inside [data-ref-prefix="A"] is numbered A1, A2, ... (marker and
// references alike), so it can't be confused with numbered equations.
function refLabel(li) {
    var start = parseInt(li.parentElement.getAttribute('start'), 10);
    var index = Array.prototype.indexOf.call(li.parentElement.children, li);
    var scope = li.closest('[data-ref-prefix]');
    return (scope ? scope.getAttribute('data-ref-prefix') : '') + ((isNaN(start) ? 1 : start) + index);
}
document.querySelectorAll('[data-ref-prefix] ol > li').forEach(function(li) {
    li.setAttribute('data-label', refLabel(li));
});
document.querySelectorAll('a.ref[href^="#"]').forEach(function(a) {
    var li = document.getElementById(a.getAttribute('href').slice(1));
    if (!li || li.tagName !== 'LI' || !li.parentElement) return;
    a.textContent = refLabel(li);

    // Clicking scrolls to the enclosing [data-ref-box] (or the item itself),
    // then flashes the item twice once the scroll has settled.
    a.addEventListener('click', function(e) {
        e.preventDefault();
        var target = li.closest('[data-ref-box]') || li;
        var r = target.getBoundingClientRect();
        var inView = r.top >= 0 && r.bottom <= window.innerHeight;
        var done = false;
        function flash() {
            if (done) return;
            done = true;
            li.classList.remove('ref-flash');
            void li.offsetWidth; // restart the animation if it's already running
            li.classList.add('ref-flash');
        }
        if (inView) return flash();
        showRefReturn(a);
        window.addEventListener('scrollend', flash, { once: true });
        setTimeout(flash, 1000); // browsers without scrollend
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    li.addEventListener('animationend', function() { li.classList.remove('ref-flash'); });
});

//
// SECTION 4: FULL-WIDTH SCROLLING FOR WIDE EQUATIONS
//
// A display equation wider than the text column (see style.css) is stretched
// edge to edge of the window, so its sideways scroll gets the whole screen.
(function wideEquations() {
    function fit() {
        var vw = document.documentElement.clientWidth;
        document.querySelectorAll('mjx-container[display="true"]').forEach(function(c) {
            c.classList.remove('eq-bleed');
            c.style.marginLeft = c.style.marginRight = '';
            if (c.scrollWidth <= c.clientWidth + 1) return;
            var r = c.getBoundingClientRect();
            c.classList.add('eq-bleed');
            c.style.marginLeft = -r.left + 'px';
            c.style.marginRight = -(vw - r.right) + 'px';
        });
    }
    var timer;
    window.addEventListener('resize', function() { clearTimeout(timer); timer = setTimeout(fit, 150); });
    document.addEventListener('toggle', fit, true); // equations inside a <details> only have a width once it opens
    window.addEventListener('load', function() {
        if (window.MathJax && MathJax.startup && MathJax.startup.promise) MathJax.startup.promise.then(fit);
    });
})();
