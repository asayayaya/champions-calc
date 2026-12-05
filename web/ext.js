/* Champions Calc extensions. Loaded after all of upstream's scripts. */
(function () {
	'use strict';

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

	// ---- Data freshness: header badge + warning banner when the engine lags a new regulation ----
	function showStatus(status) {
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

	fetch('./ext/status.json', {cache: 'no-store'})
		.then(function (res) { return res.ok ? res.json() : null; })
		.then(function (status) { if (status) showStatus(status); })
		.catch(function () { /* status is informational only */ });
})();
