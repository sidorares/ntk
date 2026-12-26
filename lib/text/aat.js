// The features of a face shaped through AAT's `morx`.
//
// Such a face lists what can be turned on and off in it in a `feat` table,
// and HarfBuzz asks its `morx` for nothing that table does not list. fontkit
// does not look. Kokonor, macOS's Tibetan face, has no `feat`: its stacks,
// which are no option of the text's, are made by the one set of subtables a
// `liga` of `false` takes away, and they came apart into their letters, in
// letter-spaced text as well, which turns the optional ligatures off
// (issue #614).

/** The feature types a face's `feat` lists, none where it has no such table;
 *  null where it does not read, and nothing can be said. */
function listedTypes(fk) {
  try {
    return new Set((fk.feat?.featureNames ?? []).map((entry) => entry.feature));
  } catch {
    return null;
  }
}

/**
 * Has a face's `morx` take only the features its `feat` lists. Nothing for a
 * face fontkit does not shape through one.
 */
export function heedFeat(fk) {
  let morx;
  try {
    morx = fk._layoutEngine?.engine?.morxProcessor;
  } catch {
    return; // a table that does not read is the layout's to report
  }
  if (!morx || Object.hasOwn(morx, 'process')) return;
  const listed = listedTypes(fk);
  if (!listed) return;
  const process = morx.process;
  // `features` by AAT type, as fontkit's `mapOTToAAT` makes them
  morx.process = function (glyphs, features) {
    const heeded = {};
    for (const type in features) if (listed.has(Number(type))) heeded[type] = features[type];
    return process.call(this, glyphs, heeded);
  };
}
