/* Champions Calc extensions: Stat Point (SP) presets and limit checks.
 *
 * Champions rules: at most 32 SP in one stat, 66 SP in total.
 * A preset overwrites the whole spread: two stats get 32 and the 2 leftover points go to a fixed
 * third stat. Presets never touch the nature.
 */
(function () {
	'use strict';

	var Ext = window.Ext;
	var STATS = ['hp', 'at', 'df', 'sa', 'sd', 'sp'];
	var MAX_STAT = 32;
	var MAX_TOTAL = 66;

	var PRESETS = [
		{label: 'HP/Def', sps: {hp: 32, df: 32, sd: 2}},
		{label: 'HP/SpD', sps: {hp: 32, sd: 32, df: 2}},
		{label: 'Atk/Spe', sps: {at: 32, sp: 32, hp: 2}},
		{label: 'SpA/Spe', sps: {sa: 32, sp: 32, hp: 2}},
		{label: 'HP/Atk', sps: {hp: 32, at: 32, df: 2}},
		{label: 'HP/SpA', sps: {hp: 32, sa: 32, sd: 2}},
		{label: 'Reset', sps: {}}
	];
	var STAT_NAMES = {hp: 'HP', at: 'Atk', df: 'Def', sa: 'SpA', sd: 'SpD', sp: 'Spe'};

	function spInput($poke, stat) {
		return $poke.find('.' + stat + ' input.sps');
	}

	function describe(preset) {
		var parts = STATS.filter(function (s) { return preset.sps[s]; }).map(function (s) {
			return preset.sps[s] + ' ' + STAT_NAMES[s];
		});
		return parts.length ? 'Set SPs to ' + parts.join(' / ') + ' (nature unchanged)' : 'Set all SPs to 0';
	}

	function applyPreset($poke, preset) {
		STATS.forEach(function (stat) {
			spInput($poke, stat).val(preset.sps[stat] || 0);
		});
		// Let upstream recompute each stat, the SP total and the damage results.
		STATS.forEach(function (stat) {
			spInput($poke, stat).trigger('change');
		});
	}

	function validate($poke) {
		var total = 0;
		STATS.forEach(function (stat) {
			var $input = spInput($poke, stat);
			var value = ~~$input.val();
			total += value;
			var bad = value > MAX_STAT || value < 0;
			$input.toggleClass('ext-over', bad);
			$input.attr('title', bad ? 'Each stat can have 0–' + MAX_STAT + ' SPs' : null);
		});

		var $total = $poke.find('.totalsps span.sps');
		var $limit = $poke.find('.ext-sp-limit');
		if (!$limit.length) $limit = $('<span class="ext-sp-limit"></span>').insertAfter($total);
		var over = total - MAX_TOTAL;
		$total.toggleClass('ext-over', over > 0);
		$limit.toggleClass('ext-over', over > 0);
		$limit.text(' / ' + MAX_TOTAL + (over > 0 ? ' (' + over + ' over)' : over < 0 ? ' (' + -over + ' left)' : ''));
	}

	function addPresetBar($poke) {
		var $bar = $('<div class="ext-sp-presets"><span class="ext-sp-presets-label">SP presets</span></div>');
		PRESETS.forEach(function (preset) {
			var $button = $('<button type="button" class="ext-sp-preset"></button>')
				.text(preset.label)
				.attr('title', describe(preset))
				.on('click', function () { applyPreset($poke, preset); });
			$bar.append($button);
		});
		$poke.find('.totalsps').closest('.info-group').append($bar);
	}

	$(document).ready(function () {
		$('.poke-info').each(function () {
			var $poke = $(this);
			addPresetBar($poke);
			validate($poke);
		});
		// Delegated, so it runs after upstream's own handlers have updated the values.
		$(document).on('change keyup', '.poke-info', function (event) {
			validate($(event.target).closest('.poke-info'));
		});
	});

	Ext.SP = {MAX_STAT: MAX_STAT, MAX_TOTAL: MAX_TOTAL, PRESETS: PRESETS};
})();
