/* Champions Calc extensions: which sets the Pokémon search dropdown offers.
 *
 * Upstream's Champions set list mixes Smogon OU, VGC and BSS, both analysis sets (written by
 * Smogon authors) and "Showdown Usage" sets (built from ladder statistics), often for an older
 * regulation. We show only:
 *   - your imported sets (and later, your team builder sets)
 *   - usage sets for the site-wide format (Doubles = VGC, Singles = BSS)
 *     - for the current regulation if upstream has them for that Pokémon,
 *     - otherwise the previous regulation's, labelled "from Reg X"
 *   - the Blank Set
 *
 * Upstream code calls the global functions getSetOptions() and getFirstValidSetOption() by name,
 * so replacing them here changes every list upstream builds.
 */
(function () {
	'use strict';

	var Ext = window.Ext;
	var SET_NAME = {
		Doubles: /^VGC \d{4} Reg ([A-Z]-[A-Z]) (.+)$/,
		Singles: /^BSS Reg ([A-Z]-[A-Z]) (.+)$/
	};
	var USAGE = 'Showdown Usage';

	function currentRegulation() {
		return Ext.status ? Ext.status.regulation : null;
	}

	// Returns {regulation} for a usage set of the given format, or null for anything else.
	function parseUsageSet(setName, format) {
		var m = SET_NAME[format].exec(setName);
		if (!m || m[2] !== USAGE) return null;
		return {regulation: m[1]};
	}

	Ext.usageSetLabel = function (regulation) {
		return regulation === currentRegulation() ?
			'Usage Composite' :
			'Usage Composite · from Reg ' + regulation;
	};

	function filterOptions(options) {
		var format = Ext.getFormat();
		var current = currentRegulation();

		// Which Pokémon have a usage set for the current regulation (then older ones are hidden)
		var hasCurrent = {};
		options.forEach(function (option) {
			if (!option.set || option.isCustom) return;
			var usage = parseUsageSet(option.set, format);
			if (usage && usage.regulation === current) hasCurrent[option.pokemon] = true;
		});

		return options.filter(function (option) {
			if (!option.set || option.set === 'Blank Set' || option.isCustom) return true;
			var usage = parseUsageSet(option.set, format);
			if (!usage) return false;
			if (usage.regulation !== current && hasCurrent[option.pokemon]) return false;
			// Relabel for display only: `id` keeps the real set name that upstream loads the set by.
			option.set = Ext.usageSetLabel(usage.regulation);
			option.text = option.pokemon + ' (' + option.set + ')';
			return true;
		});
	}

	var upstreamGetSetOptions = window.getSetOptions;
	window.getSetOptions = function () {
		var options = upstreamGetSetOptions.apply(this, arguments);
		if ($('#randoms').prop('checked')) return options;
		return filterOptions(options);
	};

	// If a format has no usage sets at all, fall back to the first Blank Set instead of crashing.
	var upstreamGetFirstValidSetOption = window.getFirstValidSetOption;
	window.getFirstValidSetOption = function () {
		var option = upstreamGetFirstValidSetOption.apply(this, arguments);
		if (option) return option;
		var options = window.getSetOptions();
		for (var i = 0; i < options.length; i++) {
			if (options[i].id) return options[i];
		}
		return undefined;
	};
})();
