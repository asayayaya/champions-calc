/* Champions Calc extensions: core. Loaded after all of upstream's scripts, before sets.js and sp.js.
 *
 * Exposes window.Ext:
 *   Ext.status            build/regulation info embedded at build time (see tools/build.mjs)
 *   Ext.getFormat()       'Singles' | 'Doubles', the site-wide format (remembered in localStorage)
 *   Ext.setFormat(f)      change it; updates the field and notifies listeners
 *   Ext.onFormatChange(fn)
 */
(function () {
	'use strict';

	var Ext = window.Ext = window.Ext || {};
	Ext.status = window.EXT_STATUS || null;

	// ---- Site-wide Singles / Doubles ----
	var FORMAT_KEY = 'ext.format';
	// Shown as the metagame (VGC / BSS) so it isn't confused with the field's Singles/Doubles
	// radio, which only changes the damage mechanics.
	var FORMATS = [
		{value: 'Doubles', label: 'VGC', title: 'VGC: official Doubles. Sets and teams for VGC.'},
		{value: 'Singles', label: 'BSS', title: 'BSS: official Singles (Battle Stadium Singles). Sets and teams for BSS.'}
	];
	var listeners = [];

	Ext.getFormat = function () {
		return localStorage.getItem(FORMAT_KEY) === 'Singles' ? 'Singles' : 'Doubles';
	};
	Ext.onFormatChange = function (fn) {
		listeners.push(fn);
	};
	Ext.setFormat = function (format) {
		localStorage.setItem(FORMAT_KEY, format);
		renderFormatToggle();
		applyFormatToField();
		listeners.forEach(function (fn) { fn(format); });
	};

	// The field's own Singles/Doubles radio stays usable for one-off checks; the site-wide format
	// only sets it when the page loads and whenever the site-wide format changes.
	function applyFormatToField() {
		if (!window.jQuery) return; // team builder page: no calc field
		var id = Ext.getFormat() === 'Doubles' ? '#doubles-format' : '#singles-format';
		$(id).prop('checked', true).change();
	}

	function renderFormatToggle() {
		var slot = document.getElementById('ext-format');
		if (!slot) return;
		slot.textContent = '';
		FORMATS.forEach(function (format) {
			var button = el('button', 'ext-format-btn', format.label);
			button.type = 'button';
			button.title = format.title +
				' Switching also sets the field below; you can still flip the field on its own for a one-off calc.';
			button.setAttribute('role', 'radio');
			var active = format.value === Ext.getFormat();
			button.setAttribute('aria-checked', String(active));
			if (active) button.className += ' ext-format-active';
			button.addEventListener('click', function () {
				if (format.value !== Ext.getFormat()) Ext.setFormat(format.value);
			});
			slot.appendChild(button);
		});
	}

	// ---- Data freshness: header badge + warning banner when the engine lags a new regulation ----
	function formatDate(iso) {
		var d = new Date(iso.length === 10 ? iso + 'T00:00:00Z' : iso);
		return d.toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'});
	}

	function el(tag, className, text) {
		var node = document.createElement(tag);
		if (className) node.className = className;
		if (text) node.textContent = text;
		return node;
	}
	Ext.el = el;

	function renderStatus(status) {
		var slot = document.getElementById('ext-status');
		if (slot) {
			slot.textContent = '';
			slot.appendChild(el('span', 'ext-reg', 'Reg ' + status.regulation));
			slot.appendChild(document.createTextNode(
				'Engine updated ' + formatDate(status.engineUpdatedAt) + ' · Checked ' + formatDate(status.builtAt)
			));
			slot.title = 'Calc engine: smogon/damage-calc @ ' + status.upstream.commit.slice(0, 7) +
				'\nSite built: ' + status.builtAt;
		}
		if (status.engineMayBeOutdated) {
			var banner = el('div', 'ext-banner ext-banner-warn',
				'Reg ' + status.regulation + ' started on ' + formatDate(status.regulationSince) +
				', but the calc engine was last updated on ' + formatDate(status.engineUpdatedAt) +
				'. Damage numbers may not reflect this regulation’s balance changes yet.');
			var header = document.querySelector('header.ext-header');
			header.parentNode.insertBefore(banner, header.nextSibling);
		}
	}

	// ---- Theme: follow the calc's own dark-theme setting (the menu at the bottom of the calc) ----
	function syncTheme() {
		var sheet = document.getElementById('dark-theme-styles');
		var pref = localStorage.getItem('darkTheme');
		var dark = sheet ? !sheet.disabled :
			pref === 'true' || (pref !== 'false' && window.matchMedia('(prefers-color-scheme: dark)').matches);
		document.documentElement.classList.toggle('ext-dark', dark);
	}
	var themeToggle = document.getElementById('dark-theme-toggle');
	if (themeToggle) themeToggle.addEventListener('change', function () { setTimeout(syncTheme, 0); });
	syncTheme();

	renderFormatToggle();
	if (Ext.status) renderStatus(Ext.status);

	// Upstream's own ready handler (registered earlier, so it runs first) resets the field to Singles.
	if (window.jQuery) $(document).ready(applyFormatToField);
})();
