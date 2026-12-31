# Changelog

## [8.34.3](https://github.com/sidorares/ntk/compare/v8.34.2...v8.34.3) (2026-12-31)


### Bug Fixes

* **text:** a font that computes in its rules no longer runs out of memory ([#697](https://github.com/sidorares/ntk/issues/697)) ([fb4e138](https://github.com/sidorares/ntk/commit/fb4e138be86c8b4170678d564ecbe145bb1dc8cc))

## [8.34.2](https://github.com/sidorares/ntk/compare/v8.34.1...v8.34.2) (2026-12-31)


### Bug Fixes

* **text:** a font that runs a program in its rules draws its output ([#695](https://github.com/sidorares/ntk/issues/695)) ([b4e95e7](https://github.com/sidorares/ntk/commit/b4e95e7c4cf35bc00c24510fdf2e1831fbef6ece))

## [8.34.1](https://github.com/sidorares/ntk/compare/v8.34.0...v8.34.1) (2026-12-30)


### Bug Fixes

* **text:** a face with large reverse chaining lookups shapes without gigabytes of memory ([#693](https://github.com/sidorares/ntk/issues/693)) ([1c4da27](https://github.com/sidorares/ntk/commit/1c4da27cdf28c2ccbd6b623b7935c8d375c858d0))

## [8.34.0](https://github.com/sidorares/ntk/compare/v8.33.4...v8.34.0) (2026-12-30)


### Features

* setCursor takes a picture, and every CSS cursor keyword is a name ([#691](https://github.com/sidorares/ntk/issues/691)) ([5a393d4](https://github.com/sidorares/ntk/commit/5a393d4fe1a0547e2805f2203e42a5eae6ef1c7f))

## [8.33.4](https://github.com/sidorares/ntk/compare/v8.33.3...v8.33.4) (2026-12-28)


### Bug Fixes

* **text:** Chinese and Korean fall back to a font of their own language ([#689](https://github.com/sidorares/ntk/issues/689)) ([b1c8b76](https://github.com/sidorares/ntk/commit/b1c8b76d77e7ed13126932ba09d62f061c431e4b)), refs [#687](https://github.com/sidorares/ntk/issues/687)
* **text:** no box for an unseen character in a font with no space ([#686](https://github.com/sidorares/ntk/issues/686)) ([4a8a06a](https://github.com/sidorares/ntk/commit/4a8a06a9176080b3fe0f5c7f8f7228e8672a45d4)), refs [#685](https://github.com/sidorares/ntk/issues/685)

## [8.33.3](https://github.com/sidorares/ntk/compare/v8.33.2...v8.33.3) (2026-12-28)


### Bug Fixes

* **text:** a font that runs programs shapes faster, and a deleted glyph keeps its characters ([#684](https://github.com/sidorares/ntk/issues/684)) ([ffdd135](https://github.com/sidorares/ntk/commit/ffdd13505c2a261541446de3cae659a76e68ed2c))
* **text:** letters are kerned across a soft hyphen or a joiner ([#683](https://github.com/sidorares/ntk/issues/683)) ([1ee596a](https://github.com/sidorares/ntk/commit/1ee596a79b96664ffcf2f70b5c8a53f3a42bab5c)), refs [#679](https://github.com/sidorares/ntk/issues/679)
* **text:** letters around a soft hyphen are ligated where no line ends on it ([#681](https://github.com/sidorares/ntk/issues/681)) ([0153ae4](https://github.com/sidorares/ntk/commit/0153ae4bedf9f363f759c9faebc19a828baf422f))
* **text:** the caret spreads a cluster over the glyphs after it that carry no characters ([#670](https://github.com/sidorares/ntk/issues/670)) ([3c143c6](https://github.com/sidorares/ntk/commit/3c143c6a1853c482c22d70a17697efe9c0b4afe0))

## [8.33.2](https://github.com/sidorares/ntk/compare/v8.33.1...v8.33.2) (2026-12-28)


### Bug Fixes

* **text:** a Bengali vowel and its ya-phala are one letter ([#677](https://github.com/sidorares/ntk/issues/677)) ([757c10f](https://github.com/sidorares/ntk/commit/757c10f01a996abe6a12b2a9d4644ec2b2b1783b))
* **text:** a joiner between letters leaves them in the rules of their font ([#680](https://github.com/sidorares/ntk/issues/680)) ([0d8375b](https://github.com/sidorares/ntk/commit/0d8375bab37a5e9e8a5077c5e7b1d2c5dd5a6829)), refs [#672](https://github.com/sidorares/ntk/issues/672)
* **text:** a mark on a space stays on it when the space is spaced apart ([#676](https://github.com/sidorares/ntk/issues/676)) ([b997bc0](https://github.com/sidorares/ntk/commit/b997bc08d1939ca5ad25796ddc76266360e97aca))
* **text:** a word is one word across a character that is not seen ([#675](https://github.com/sidorares/ntk/issues/675)) ([23df6a4](https://github.com/sidorares/ntk/commit/23df6a44530e1a7e204ab1a399ee848fa86dd1ac))

## [8.33.1](https://github.com/sidorares/ntk/compare/v8.33.0...v8.33.1) (2026-12-27)


### Bug Fixes

* **image:** a JPEG has the pixels libjpeg makes of it ([#667](https://github.com/sidorares/ntk/issues/667)) ([892536b](https://github.com/sidorares/ntk/commit/892536b86983bd1813527f756f224ab1311dc456))

## [8.33.0](https://github.com/sidorares/ntk/compare/v8.32.2...v8.33.0) (2026-12-27)


### Features

* require Node 20.19, and test on 22, 24 and 26 ([#665](https://github.com/sidorares/ntk/issues/665)) ([f1f4e52](https://github.com/sidorares/ntk/commit/f1f4e525c4023e116d816e08eef518a42440ff05))

## [8.32.2](https://github.com/sidorares/ntk/compare/v8.32.1...v8.32.2) (2026-12-27)


### Bug Fixes

* **text:** shape and draw what fontkit 2.0.4-windowkit.7 does ([#662](https://github.com/sidorares/ntk/issues/662)) ([fbccd34](https://github.com/sidorares/ntk/commit/fbccd34de62b4cc36f156e01dfb62069bf6c95d6))

## [8.32.1](https://github.com/sidorares/ntk/compare/v8.32.0...v8.32.1) (2026-12-26)


### Features

* **svg:** vector-effect: non-scaling-stroke ([#608](https://github.com/sidorares/ntk/issues/608)) ([6782d8d](https://github.com/sidorares/ntk/commit/6782d8d7cea8c04788b76b54fdb527f4bb0b0791)), refs [#595](https://github.com/sidorares/ntk/issues/595)


### Bug Fixes

* **text:** a list of families is gone through in order, loaded or installed ([#658](https://github.com/sidorares/ntk/issues/658)) ([38ac8fe](https://github.com/sidorares/ntk/commit/38ac8fe28c92e52e3e49d6a181f8c7d1bf528530)), refs [#646](https://github.com/sidorares/ntk/issues/646)
* **text:** text in a CFF font with FDSelect before CharStrings is drawn ([#659](https://github.com/sidorares/ntk/issues/659)) ([e256bb6](https://github.com/sidorares/ntk/commit/e256bb6fef8dc53b18bdc6172a3d186484527668)), refs [#648](https://github.com/sidorares/ntk/issues/648)

## [8.32.0](https://github.com/sidorares/ntk/compare/v8.31.0...v8.32.0) (2026-12-26)


### Features

* **svg:** baseline-shift moves a span of text ([#643](https://github.com/sidorares/ntk/issues/643)) ([70281cb](https://github.com/sidorares/ntk/commit/70281cb5898918c8bee2a49746fbbe0f71db3d2b)), refs [#642](https://github.com/sidorares/ntk/issues/642)
* **text:** a withinLine span's letter spacing is left off where a line ends ([#635](https://github.com/sidorares/ntk/issues/635)) ([3db0d7b](https://github.com/sidorares/ntk/commit/3db0d7bacc42283dcc6af8d0701f965e6427bbb9)), refs [#634](https://github.com/sidorares/ntk/issues/634)
* **text:** draw a colour font's glyphs as their layers, in a palette a run names ([#605](https://github.com/sidorares/ntk/issues/605)) ([a2aba1b](https://github.com/sidorares/ntk/commit/a2aba1b659c716c0957b7f76a4a47ec8201ae13c))
* **text:** justify shares a line's room out between Chinese and Japanese letters ([#631](https://github.com/sidorares/ntk/issues/631)) ([7b611b2](https://github.com/sidorares/ntk/commit/7b611b2b68ef4f51d16c667f74e8b3cd196cbf89)), refs [#630](https://github.com/sidorares/ntk/issues/630)
* **text:** privateUseFallback: false keeps private-use characters to the families named ([#620](https://github.com/sidorares/ntk/issues/620)) ([6da4559](https://github.com/sidorares/ntk/commit/6da4559d8757566ee8f153b1b6a8b57b3810d898)), refs [#616](https://github.com/sidorares/ntk/issues/616)


### Bug Fixes

* **drawImage:** an image a transform puts on whole pixels is its own colour out to its edge ([#641](https://github.com/sidorares/ntk/issues/641)) ([3e9ea8d](https://github.com/sidorares/ntk/commit/3e9ea8d27316940dd00edf82e7b69ebc932a863c)), refs [#640](https://github.com/sidorares/ntk/issues/640)
* **image:** a JPEG's colours are rounded to the nearest, as libjpeg has them ([#645](https://github.com/sidorares/ntk/issues/645)) ([5a21bab](https://github.com/sidorares/ntk/commit/5a21bab3ad94a190310959cd6128b686e8b65cf9)), refs [#644](https://github.com/sidorares/ntk/issues/644)
* **path:** path data after a close that is no command ends the path ([#607](https://github.com/sidorares/ntk/issues/607)) ([24a4909](https://github.com/sidorares/ntk/commit/24a490988b851a0116dfcc1f1df8762088be86ce)), refs [#591](https://github.com/sidorares/ntk/issues/591)
* **svg:** a context-fill that is a pattern is drawn, laid as on its context element ([#652](https://github.com/sidorares/ntk/issues/652)) ([e4cfcf1](https://github.com/sidorares/ntk/commit/e4cfcf1f317d11adb3f9b4176cbcb5b066e85da4))
* **svg:** a mark cut by several shapes hides what is under it in a luminance mask ([#609](https://github.com/sidorares/ntk/issues/609)) ([74885c5](https://github.com/sidorares/ntk/commit/74885c5c12901928c2423f74afa24d56ac84d399)), refs [#596](https://github.com/sidorares/ntk/issues/596)
* **svg:** a marker where a path turns straight back is turned as Chrome and Firefox turn it ([#656](https://github.com/sidorares/ntk/issues/656)) ([8a001e0](https://github.com/sidorares/ntk/commit/8a001e0cce0568115dd11b308346a1c5e79fcac8))
* **text:** a decomposed letter is set in the face that has it as one character ([#611](https://github.com/sidorares/ntk/issues/611)) ([6055b16](https://github.com/sidorares/ntk/commit/6055b161fe5571a8be865203f3aed4dca2611af8)), refs [#604](https://github.com/sidorares/ntk/issues/604)
* **text:** a face that asks for its typographic metrics has its lines made from them ([#619](https://github.com/sidorares/ntk/issues/619)) ([d0b4942](https://github.com/sidorares/ntk/commit/d0b494223118ba6cf6623dfcc2ab3c1c6b0f7b97)), refs [#615](https://github.com/sidorares/ntk/issues/615)
* **text:** a glyph's coverage is truncated to 256ths, as FreeType has it ([#603](https://github.com/sidorares/ntk/issues/603)) ([2943de3](https://github.com/sidorares/ntk/commit/2943de33933fcadca3b58d35814aa0e694110648))
* **text:** a letter and its marks are the one glyph the face has for them, and Hangul in jamo its syllables ([#654](https://github.com/sidorares/ntk/issues/654)) ([a5c1dad](https://github.com/sidorares/ntk/commit/a5c1dadc9ea932818f44fac991a2131879a80e77)), refs [#653](https://github.com/sidorares/ntk/issues/653)
* **text:** a ligature runs across spans shaped alike ([#633](https://github.com/sidorares/ntk/issues/633)) ([2fc12aa](https://github.com/sidorares/ntk/commit/2fc12aa65b84cd1b01327724ee968ae917e18c47)), refs [#632](https://github.com/sidorares/ntk/issues/632)
* **text:** a line fitted a span at a time ends where its glyphs do, however it is cut into spans ([#606](https://github.com/sidorares/ntk/issues/606)) ([69930de](https://github.com/sidorares/ntk/commit/69930debd7ac1a6f8feabee2bd7c466f80cc5796))
* **text:** a line may break after any space, whatever comes next ([#639](https://github.com/sidorares/ntk/issues/639)) ([215c0ea](https://github.com/sidorares/ntk/commit/215c0ea836ee6618ddc15ebcccc466c467b0e2b8)), refs [#638](https://github.com/sidorares/ntk/issues/638)
* **text:** a no-break space, a tab or a non-breaking hyphen a font has no glyph for is its space or its hyphen, where it was the missing glyph or another font's ([#650](https://github.com/sidorares/ntk/issues/650)) ([f99d7ec](https://github.com/sidorares/ntk/commit/f99d7eca729bf9eae2917bda5d4bd4dc77890bf7)), refs [#649](https://github.com/sidorares/ntk/issues/649)
* **text:** a soft hyphen on a justified line is no word separator ([#637](https://github.com/sidorares/ntk/issues/637)) ([c96595e](https://github.com/sidorares/ntk/commit/c96595e5beafdabfc7cded82ebc390e1c8df265c)), refs [#636](https://github.com/sidorares/ntk/issues/636)
* **text:** a space after a character of a fallback face is the primary font's ([#623](https://github.com/sidorares/ntk/issues/623)) ([1707cda](https://github.com/sidorares/ntk/commit/1707cdac466ad0d926a343abdfbea15dc422c4f6))
* **text:** a span shaped apart keeps the kerning between its own words ([#625](https://github.com/sidorares/ntk/issues/625)) ([73a36df](https://github.com/sidorares/ntk/commit/73a36dfe010c0a68ebd8281f81e8c5bd0773d775)), refs [#624](https://github.com/sidorares/ntk/issues/624)
* **text:** a tab that hangs is not counted where a line is filled ([#617](https://github.com/sidorares/ntk/issues/617)) ([8a952ef](https://github.com/sidorares/ntk/commit/8a952eff777a3bce22d4d763ef6b77c62be2ffcf)), refs [#598](https://github.com/sidorares/ntk/issues/598)
* **text:** a variable face is set and kerned at the point asked for ([#622](https://github.com/sidorares/ntk/issues/622)) ([9e57f61](https://github.com/sidorares/ntk/commit/9e57f6168a9a4c7d707855e00181913767b5497d)), refs [#613](https://github.com/sidorares/ntk/issues/613)
* **text:** a word of a joining script keeps its forms where a line cuts it, and across a soft hyphen ([#629](https://github.com/sidorares/ntk/issues/629)) ([8799556](https://github.com/sidorares/ntk/commit/8799556ecac92e29f56adfb95be8ec7dfbcf6dcc)), refs [#628](https://github.com/sidorares/ntk/issues/628)
* **text:** letter spacing goes after a letter and the marks on it ([#627](https://github.com/sidorares/ntk/issues/627)) ([d5773f8](https://github.com/sidorares/ntk/commit/d5773f8ab9de0f9e97b9767303d424fe6e29c310)), refs [#626](https://github.com/sidorares/ntk/issues/626)
* **text:** liga off leaves an AAT face's required ligatures alone ([#618](https://github.com/sidorares/ntk/issues/618)) ([d63ca9f](https://github.com/sidorares/ntk/commit/d63ca9fa1d9d2ba8399b7f847fdad244385701d7)), refs [#614](https://github.com/sidorares/ntk/issues/614)
* **text:** ligatures, contexts and kerning reach across a space ([#610](https://github.com/sidorares/ntk/issues/610)) ([54c0c5b](https://github.com/sidorares/ntk/commit/54c0c5bfe9c6b66cd93d9113ecbebab8c0f0590e)), refs [#594](https://github.com/sidorares/ntk/issues/594)
* **text:** text in a face with a reverse chaining substitution is shaped ([#621](https://github.com/sidorares/ntk/issues/621)) ([564c478](https://github.com/sidorares/ntk/commit/564c47862dbdb3f7e5b5453ecafd27ee10ab20ce)), refs [#612](https://github.com/sidorares/ntk/issues/612)

## [8.31.0](https://github.com/sidorares/ntk/compare/v8.30.6...v8.31.0) (2026-12-26)


### Features

* **text:** whole-pixel line metrics, as Blink rounds them ([#601](https://github.com/sidorares/ntk/issues/601)) ([72f46e6](https://github.com/sidorares/ntk/commit/72f46e6a44d11713c010a53974f307b9cee7a500))

## [8.30.6](https://github.com/sidorares/ntk/compare/v8.30.5...v8.30.6) (2026-12-23)


### Bug Fixes

* **text:** the spaces a line ends on hang across the spans they are in ([#599](https://github.com/sidorares/ntk/issues/599)) ([40c9b85](https://github.com/sidorares/ntk/commit/40c9b85965087b1260408fcabf023f88df759d05))

## [8.30.5](https://github.com/sidorares/ntk/compare/v8.30.4...v8.30.5) (2026-12-15)


### Bug Fixes

* WM_NAME carries a title past Latin-1 as COMPOUND_TEXT ([#589](https://github.com/sidorares/ntk/issues/589)) ([7fe64f7](https://github.com/sidorares/ntk/commit/7fe64f7d3a4ffff9850adaa5649fab65295ca91d))

## [8.30.4](https://github.com/sidorares/ntk/compare/v8.30.3...v8.30.4) (2026-12-11)


### Bug Fixes

* **context:** send gradient stops straight, as RENDER reads them ([#585](https://github.com/sidorares/ntk/issues/585)) ([a735293](https://github.com/sidorares/ntk/commit/a735293860fac183f28903cb118e59477b64af91))

## [8.30.3](https://github.com/sidorares/ntk/compare/v8.30.2...v8.30.3) (2026-12-01)


### Bug Fixes

* **text:** an alternate substitution picks the alternate its feature's value names ([#582](https://github.com/sidorares/ntk/issues/582)) ([9bbf6f4](https://github.com/sidorares/ntk/commit/9bbf6f48d8941810f8c91cff0dcf3fa997839d36))

## [8.30.2](https://github.com/sidorares/ntk/compare/v8.30.1...v8.30.2) (2026-11-30)


### Bug Fixes

* **text:** a raster glyph's ascender lands on a whole pixel, so a glyph's top meets a box drawn to the same edge ([#580](https://github.com/sidorares/ntk/issues/580)) ([d3adee5](https://github.com/sidorares/ntk/commit/d3adee51d9d18084d7b2e447e5e17b84d6da04a7))

## [8.30.1](https://github.com/sidorares/ntk/compare/v8.30.0...v8.30.1) (2026-11-28)


### Bug Fixes

* **text:** the soft hyphen a line wraps at is left out of the line again, and the space before one kept ([#578](https://github.com/sidorares/ntk/issues/578)) ([ca21893](https://github.com/sidorares/ntk/commit/ca21893d84abc600040f810ebf6cef8b4edc24e7))

## [8.30.0](https://github.com/sidorares/ntk/compare/v8.29.2...v8.30.0) (2026-11-28)


### Features

* **text:** a line that wraps at a soft hyphen ends in a hyphen, which it has room for ([#575](https://github.com/sidorares/ntk/issues/575)) ([cb2b3f4](https://github.com/sidorares/ntk/commit/cb2b3f4f7948d61800285b8088118b37ace37f3a))


### Bug Fixes

* **text:** a character of the supplementary planes has the bidi level its class gives it ([#574](https://github.com/sidorares/ntk/issues/574)) ([bfed130](https://github.com/sidorares/ntk/commit/bfed130443c5e1ac53a8727268ab691c647fa13f))
* **text:** a right-to-left run of a face with no shaping tables is in visual order ([#573](https://github.com/sidorares/ntk/issues/573)) ([c2feef2](https://github.com/sidorares/ntk/commit/c2feef21a8eb03ee4619d49362ab82f3489ca079))
* **text:** a space before a zero-width space is in its line, and only the spaces after the last character hang ([#576](https://github.com/sidorares/ntk/issues/576)) ([95d70c5](https://github.com/sidorares/ntk/commit/95d70c55969a366f2b33670c5f737f771aebb2f7))

## [8.29.2](https://github.com/sidorares/ntk/compare/v8.29.1...v8.29.2) (2026-11-21)


### Bug Fixes

* **text:** a fallback takes no registered face the family list does not name ([#571](https://github.com/sidorares/ntk/issues/571)) ([76652ed](https://github.com/sidorares/ntk/commit/76652edf128411cadf10ffdfef519db853b05aae))

## [8.29.1](https://github.com/sidorares/ntk/compare/v8.29.0...v8.29.1) (2026-11-20)


### Bug Fixes

* **text:** a right-to-left run draws a character with a mirrored form as it (UAX[#9](https://github.com/sidorares/ntk/issues/9) rule L4) ([#569](https://github.com/sidorares/ntk/issues/569)) ([2a453d6](https://github.com/sidorares/ntk/commit/2a453d6b8d873a72b1cb7eab4e39b8c3b4f15647))

## [8.29.0](https://github.com/sidorares/ntk/compare/v8.28.0...v8.29.0) (2026-11-09)


### Features

* **2d:** globalCompositeOperation takes the blend modes, multiply to luminosity, where the server has RENDER 0.11 ([#567](https://github.com/sidorares/ntk/issues/567)) ([6b265c1](https://github.com/sidorares/ntk/commit/6b265c172cd9ff03040fba01a9d4204bb5233387))

## [8.28.0](https://github.com/sidorares/ntk/compare/v8.27.0...v8.28.0) (2026-11-03)


### Features

* **svg:** context-fill and context-stroke paint what a marker or a use is drawn for ([#562](https://github.com/sidorares/ntk/issues/562)) ([ddcfef2](https://github.com/sidorares/ntk/commit/ddcfef2955ea8098267d5197488ff4f5261eb870))

## [8.27.0](https://github.com/sidorares/ntk/compare/v8.26.2...v8.27.0) (2026-11-03)


### Features

* **svg:** a pattern fills a shape with its tile ([#560](https://github.com/sidorares/ntk/issues/560)) ([ba69670](https://github.com/sidorares/ntk/commit/ba69670eed71fc1bd4f32aad29c3730675a33ddf))

## [8.26.2](https://github.com/sidorares/ntk/compare/v8.26.1...v8.26.2) (2026-10-29)


### Bug Fixes

* **text:** a feature asked for applies to every glyph, numr and dnom too ([#556](https://github.com/sidorares/ntk/issues/556)) ([bf2de75](https://github.com/sidorares/ntk/commit/bf2de75d9f7e613566112d2e2c875ccb1a53646d))

## [8.26.1](https://github.com/sidorares/ntk/compare/v8.26.0...v8.26.1) (2026-10-29)


### Bug Fixes

* **svg:** currentcolor and none are paint keywords in any case ([#554](https://github.com/sidorares/ntk/issues/554)) ([ab42057](https://github.com/sidorares/ntk/commit/ab42057077fdc798c6520ced13c84173712bacfd))

## [8.26.0](https://github.com/sidorares/ntk/compare/v8.25.0...v8.26.0) (2026-10-24)


### Features

* **svg:** a foreignObject is handed to the caller to draw, where the drawing reaches it ([#549](https://github.com/sidorares/ntk/issues/549)) ([a41df75](https://github.com/sidorares/ntk/commit/a41df75258a70a666131720f44089c745d80159a))

## [8.25.0](https://github.com/sidorares/ntk/compare/v8.24.0...v8.25.0) (2026-10-22)


### Features

* **svg:** stroke-dasharray and stroke-dashoffset dash a stroke ([#548](https://github.com/sidorares/ntk/issues/548)) ([b4bbd38](https://github.com/sidorares/ntk/commit/b4bbd387fb9d897c037d3f1e7acf2a9c32ce51e9))


### Bug Fixes

* **test:** a stray X error no longer holds smoke.test.js open for six hours ([#546](https://github.com/sidorares/ntk/issues/546)) ([c38ce15](https://github.com/sidorares/ntk/commit/c38ce15ef282ed0c0315bc133632cc4f485f58bd))

## [8.24.0](https://github.com/sidorares/ntk/compare/v8.23.4...v8.24.0) (2026-10-22)


### Features

* **xv:** openVideoPort puts a YCbCr frame through an Xv adaptor into a VideoTarget, a redirected window nothing shows, since no textured adaptor draws into a pixmap ([#544](https://github.com/sidorares/ntk/issues/544)) ([e488582](https://github.com/sidorares/ntk/commit/e488582fff14750a08ce3569dcb2ff1ef176489f))

## [8.23.4](https://github.com/sidorares/ntk/compare/v8.23.3...v8.23.4) (2026-10-22)


### Bug Fixes

* an unknown fill or stroke style says what it was given and what is taken, and where a null comes from ([#542](https://github.com/sidorares/ntk/issues/542)) ([79db5a1](https://github.com/sidorares/ntk/commit/79db5a158089c5a8ac5ff65b2d4022b342497b33))

## [8.23.3](https://github.com/sidorares/ntk/compare/v8.23.2...v8.23.3) (2026-10-05)


### Performance Improvements

* **text:** a pair across a spaced-out span is kerned once, whatever its spacing, where a justified line's every pair was shaped again at every width it was laid out at ([#538](https://github.com/sidorares/ntk/issues/538)) ([bd7bf9c](https://github.com/sidorares/ntk/commit/bd7bf9cd9dfec19025c87dc09505256771a54820))

## [8.23.2](https://github.com/sidorares/ntk/compare/v8.23.1...v8.23.2) (2026-10-05)


### Performance Improvements

* **context:** a path clip's coverage is rasterized here and its mask kept across restores, so rows cut to rounded rectangles cost Xwayland 1.2 ms a frame where they cost 53 ([#536](https://github.com/sidorares/ntk/issues/536)) ([0d5e155](https://github.com/sidorares/ntk/commit/0d5e155e278ffb8956319fdafdbda4a1318e1fac))

## [8.23.1](https://github.com/sidorares/ntk/compare/v8.23.0...v8.23.1) (2026-10-05)


### Performance Improvements

* **context:** a picture keeps what a draw read it through, so a surface drawn a tile at a time costs two requests a tile where it cost five ([#534](https://github.com/sidorares/ntk/issues/534)) ([b69f80f](https://github.com/sidorares/ntk/commit/b69f80f87bcb90bc9a18d005cb97964c789aa782))

## [8.23.0](https://github.com/sidorares/ntk/compare/v8.22.0...v8.23.0) (2026-10-04)


### Features

* **text:** `justify` sets a layout's lines to fill its width, sharing what each leaves among its word separators after the lines are broken, so a paragraph justified again at another width is not shaped again ([#531](https://github.com/sidorares/ntk/issues/531)) ([de3f4e9](https://github.com/sidorares/ntk/commit/de3f4e93a51b903eb38b83e91639422c7197fd88))


### Bug Fixes

* **text:** an empty text laid out right-to-left is a right-to-left paragraph, so the caret of an empty rtl field sits at its right edge, where the line and its caret were set at the left ([#533](https://github.com/sidorares/ntk/issues/533)) ([515ea65](https://github.com/sidorares/ntk/commit/515ea65ffdb3afa2ddaad87f22a9de9fabe61551))

## [8.22.0](https://github.com/sidorares/ntk/compare/v8.21.1...v8.22.0) (2026-10-03)


### Features

* **svg:** a clip-path cuts what it is on to its clipPath, through a use in it as Illustrator writes one, where every clip path was skipped and a drawing spilled out of its circles ([#529](https://github.com/sidorares/ntk/issues/529)) ([d36e27f](https://github.com/sidorares/ntk/commit/d36e27f6c71b0a4eff8797c09d9b58057adfe0cc))

## [8.21.1](https://github.com/sidorares/ntk/compare/v8.21.0...v8.21.1) (2026-10-03)


### Bug Fixes

* **svg:** a marker inside something display: none is drawn nowhere, and one that is display: none itself is drawn, as Chrome and WebKit have it, where a hidden marker was skipped and one in a hidden defs was drawn ([#526](https://github.com/sidorares/ntk/issues/526)) ([ae9d5f3](https://github.com/sidorares/ntk/commit/ae9d5f3379885b53ba4839410593257cb7dab147))

## [8.21.0](https://github.com/sidorares/ntk/compare/v8.20.0...v8.21.0) (2026-10-02)


### Features

* **svg:** a path, line, polyline or polygon draws the markers its marker-start, marker-mid and marker-end name, at its vertices and turned the way the path runs, where every marker was skipped and an arrow was drawn as a bare line ([#525](https://github.com/sidorares/ntk/issues/525)) ([fa1b043](https://github.com/sidorares/ntk/commit/fa1b043e8069ef89b9cd3fececc812c2f81c54f2))
* **svg:** a text is laid out with its tspans, each chunk anchored where its text ends up, and a mask cuts what it masks, where a text was drawn as one string and a mask was skipped ([#523](https://github.com/sidorares/ntk/issues/523)) ([82dff76](https://github.com/sidorares/ntk/commit/82dff76a38e963fc6f95280ae8aa0c36bb420c4f))

## [8.20.0](https://github.com/sidorares/ntk/compare/v8.19.0...v8.20.0) (2026-10-02)


### Features

* **image:** a JPEG decodes the way up its EXIF Orientation says, as a browser shows it, where a phone photo came out on its side ([#521](https://github.com/sidorares/ntk/issues/521)) ([79484aa](https://github.com/sidorares/ntk/commit/79484aa7fc52254014039dbdbbe45981d0fadc20))

## [8.19.0](https://github.com/sidorares/ntk/compare/v8.18.1...v8.19.0) (2026-10-02)


### Features

* **text:** ctx.fadesGlyphs tells a renderer that the context's text fades with globalAlpha ([#511](https://github.com/sidorares/ntk/issues/511)) ([92d693a](https://github.com/sidorares/ntk/commit/92d693aa421880baec658e47b8a58a36faca5b3c))
* **text:** drawGlyphs and drawTraps take a colour for their source, painted with a solid the app frees as colours change ([#517](https://github.com/sidorares/ntk/issues/517)) ([ca2ac39](https://github.com/sidorares/ntk/commit/ca2ac39daa961dd7946f05d7c62f5ff04693cb34))


### Bug Fixes

* **2d:** a crop drawn turned, skewed or off the pixel grid is the crop, and nothing beside it ([#518](https://github.com/sidorares/ntk/issues/518)) ([5a41676](https://github.com/sidorares/ntk/commit/5a416763284bf02f83d1c9624f69f2dfa52e34b4))
* **2d:** copy and the other ops that clear change nothing outside the clip ([#520](https://github.com/sidorares/ntk/issues/520)) ([76cc27b](https://github.com/sidorares/ntk/commit/76cc27bc17933c49fd21c81aa20aac0a48f1f16a))
* **2d:** coverage drawn under a transform is painted in the fill style, not black ([#519](https://github.com/sidorares/ntk/issues/519)) ([18bf4e7](https://github.com/sidorares/ntk/commit/18bf4e78d0aad7a48a0fb3799c759e553ea93e4b))
* **2d:** drawImage of another 2d context draws where the call says, cropped, scaled and composited as it asks ([#515](https://github.com/sidorares/ntk/issues/515)) ([ef350ce](https://github.com/sidorares/ntk/commit/ef350ce60c600a39495bcd548afb67d8d8bfb820))
* **canvas:** the solids a colour style paints with are kept in an LRU and freed, so an animated colour holds a bounded number of them ([#516](https://github.com/sidorares/ntk/issues/516)) ([0cf6375](https://github.com/sidorares/ntk/commit/0cf63752ac89f670a62b63c04fbcbb010bea4283))
* **canvas:** the solids globalAlpha is folded into are kept in an LRU and freed, so an animated fade holds a bounded number of them ([#513](https://github.com/sidorares/ntk/issues/513)) ([587a21e](https://github.com/sidorares/ntk/commit/587a21e1e4e2cd09c69fde97896b47b85b5fc03b))
* **text:** fillText and TextLayout.draw take globalCompositeOperation, and an op like copy clears the box round the text as a fill clears its own ([#514](https://github.com/sidorares/ntk/issues/514)) ([1ffb4e9](https://github.com/sidorares/ntk/commit/1ffb4e97004034b048878b54494abbbc621212be))

## [8.18.1](https://github.com/sidorares/ntk/compare/v8.18.0...v8.18.1) (2026-10-02)


### Bug Fixes

* **text:** text drawn through the 2d context fades with globalAlpha, as fills and strokes do ([#509](https://github.com/sidorares/ntk/issues/509)) ([b1eda21](https://github.com/sidorares/ntk/commit/b1eda21ddcdd7c80895ea9e06ab154dce327698a))


### Performance Improvements

* **raster:** Precise masks and trapezoids cost less, with the same bytes ([#508](https://github.com/sidorares/ntk/issues/508)) ([bfc0a70](https://github.com/sidorares/ntk/commit/bfc0a70378da3c6040f94d07efb99b5730ba4751))

## [8.18.0](https://github.com/sidorares/ntk/compare/v8.17.8...v8.18.0) (2026-10-02)


### Features

* **raster:** a mask drawn here is the server's to the byte, so the route a drawing takes never shows ([#507](https://github.com/sidorares/ntk/issues/507)) ([ac95874](https://github.com/sidorares/ntk/commit/ac95874f4d7cacec5b6c34d6f67c08d9f1578a81))


### Bug Fixes

* ntk/package.json resolves, for tools that read a dependency's version ([#506](https://github.com/sidorares/ntk/issues/506)) ([579ee0c](https://github.com/sidorares/ntk/commit/579ee0c35b7ec6114266f3b5a6d5c842b80fe644))
* **raster:** a fill that crosses itself is cut at its crossings, so the server's trapezoids fill it as ntk's rasterizer does ([#505](https://github.com/sidorares/ntk/issues/505)) ([b852e3d](https://github.com/sidorares/ntk/commit/b852e3d21cfb8262cdd59b94101d9e84670a85ea))


### Performance Improvements

* **text:** a WOFF2 decompresses with the runtime's own Brotli, through the fork's setBrotliDecompressor ([#504](https://github.com/sidorares/ntk/issues/504)) ([4dd4474](https://github.com/sidorares/ntk/commit/4dd44747708cc9f4653413e0565d67ca839e461a))
* **text:** brotli's static dictionary loads with the first WOFF2, not with ntk ([#501](https://github.com/sidorares/ntk/issues/501)) ([175696d](https://github.com/sidorares/ntk/commit/175696d5bdc28e332c247c2c8891e3e42767bfb8))
* **text:** ntk runs the windowkit fork of fontkit from a build it carries, so a face's first shaping decodes its structs without Object.defineProperties ([#503](https://github.com/sidorares/ntk/issues/503)) ([1d2969b](https://github.com/sidorares/ntk/commit/1d2969b61ea89145089dd8a3a5d229f664ec941a)), closes [#437](https://github.com/sidorares/ntk/issues/437)

## [8.17.8](https://github.com/sidorares/ntk/compare/v8.17.7...v8.17.8) (2026-10-02)


### Bug Fixes

* **fonts:** ntk loads in a page that is not cross-origin isolated ([#499](https://github.com/sidorares/ntk/issues/499)) ([b2ba6bb](https://github.com/sidorares/ntk/commit/b2ba6bb80753efcb5929f011026f07fbda35b1ef))

## [8.17.7](https://github.com/sidorares/ntk/compare/v8.17.6...v8.17.7) (2026-10-01)


### Bug Fixes

* **svg:** a switch draws the first of its children whose conditions hold, where it drew nothing ([#497](https://github.com/sidorares/ntk/issues/497)) ([2b99f0c](https://github.com/sidorares/ntk/commit/2b99f0c7fc93fbce108c28334a92c3e514f44073))
* **text:** a face loaded with app.fonts.load picks the weight CSS picks, as the font sources do, so 520 between a regular and a bold is the bold ([#496](https://github.com/sidorares/ntk/issues/496)) ([d94bef6](https://github.com/sidorares/ntk/commit/d94bef64d0819a9572606b297afe43430c5cce8b))

## [8.17.6](https://github.com/sidorares/ntk/compare/v8.17.5...v8.17.6) (2026-10-01)


### Bug Fixes

* **text:** a font source of files picks the weight CSS picks, as fontconfig's does, so 520 between a regular and a bold is the bold ([#494](https://github.com/sidorares/ntk/issues/494)) ([eec4015](https://github.com/sidorares/ntk/commit/eec40158ccdce5c09b2514d5504fa834b83ad5ae))

## [8.17.5](https://github.com/sidorares/ntk/compare/v8.17.4...v8.17.5) (2026-10-01)


### Bug Fixes

* **context2d:** a gradient or pattern drawn small far across a window is drawn, sampled from where its own origin lands ([#491](https://github.com/sidorares/ntk/issues/491)) ([03954f5](https://github.com/sidorares/ntk/commit/03954f5f2e37c1fa36a4d6811a71e61e5deb7e87))
* **text:** a font weight is the face CSS picks, looking in its direction first, so 520 in Arial is the bold ([#493](https://github.com/sidorares/ntk/issues/493)) ([646d236](https://github.com/sidorares/ntk/commit/646d2368ed8d6fa76098402e6498017268a65747))

## [8.17.4](https://github.com/sidorares/ntk/compare/v8.17.3...v8.17.4) (2026-09-30)


### Bug Fixes

* **context2d:** a thumbnail drawn under a transform far across a window is drawn instead of throwing ([#486](https://github.com/sidorares/ntk/issues/486)) ([7a16b1c](https://github.com/sidorares/ntk/commit/7a16b1ce3e511810c908262d31163da06910f95c))
* **svg:** a hidden shape is not drawn, an opacity in a style is read, and a nested svg is a viewport of its own ([#487](https://github.com/sidorares/ntk/issues/487)) ([13600c8](https://github.com/sidorares/ntk/commit/13600c8c76cb340deefa28ae43724b88affa554d))

## [8.17.3](https://github.com/sidorares/ntk/compare/v8.17.2...v8.17.3) (2026-09-30)


### Bug Fixes

* **deps:** fontkit comes from npm again, and a variable face in a WOFF or a WOFF2 is read as the sfnt inside it ([#485](https://github.com/sidorares/ntk/issues/485)) ([b5d5320](https://github.com/sidorares/ntk/commit/b5d5320724dc6d30dbaf5bd63faac4a50dacb48e))
* **svg:** an element that is display: none is not drawn, nor anything in it ([#483](https://github.com/sidorares/ntk/issues/483)) ([3ece30b](https://github.com/sidorares/ntk/commit/3ece30b6758ca811112463e81fcd680bc46d7edf))

## [8.17.2](https://github.com/sidorares/ntk/compare/v8.17.1...v8.17.2) (2026-09-30)


### Bug Fixes

* **svg:** a gradient takes its stops, and what it does not set, from the gradient its href names ([#481](https://github.com/sidorares/ntk/issues/481)) ([9db8108](https://github.com/sidorares/ntk/commit/9db810839bc46f85be8fdc31c9068178a6b442c0))
* **text:** a font weight between two of the hundreds goes to fontconfig on its own scale, so 450 in Arial is the regular and not the bold ([#480](https://github.com/sidorares/ntk/issues/480)) ([3973b42](https://github.com/sidorares/ntk/commit/3973b42fe230575f0811dc4761101efbbea604ea))
* **text:** a variable font is instantiated out of a WOFF or a WOFF2, where the first weight off the file's default threw ([#479](https://github.com/sidorares/ntk/issues/479)) ([b009cdd](https://github.com/sidorares/ntk/commit/b009cdd9bd3591fd5f5e37f7a8cc1ce9cfb2444e))

## [8.17.1](https://github.com/sidorares/ntk/compare/v8.17.0...v8.17.1) (2026-09-30)


### Bug Fixes

* **fontconfig:** a family name is escaped for fc-match, so a hyphen in one does not cut the list after it short ([#477](https://github.com/sidorares/ntk/issues/477)) ([2d65b8f](https://github.com/sidorares/ntk/commit/2d65b8f3d20b8acf405d2ae42f1e8a9f02ff4918))

## [8.17.0](https://github.com/sidorares/ntk/compare/v8.16.2...v8.17.0) (2026-09-30)


### Features

* **text:** a line says how far it moves the pen where text goes on after it, its trailing white space kept ([#475](https://github.com/sidorares/ntk/issues/475)) ([80b9ec8](https://github.com/sidorares/ntk/commit/80b9ec82cfe0f4ba96f7cd7514b2789008f816b4))

## [8.16.2](https://github.com/sidorares/ntk/compare/v8.16.1...v8.16.2) (2026-09-30)


### Bug Fixes

* **text:** an empty TrueType glyph has an empty box, even at the end of a WOFF's glyph table ([#473](https://github.com/sidorares/ntk/issues/473)) ([54e12ad](https://github.com/sidorares/ntk/commit/54e12adb45e64d1e60790329692878cadd2daff2))

## [8.16.1](https://github.com/sidorares/ntk/compare/v8.16.0...v8.16.1) (2026-09-29)


### Performance Improvements

* **shadows:** a rect's or a rounded rect's shadow comes from a tile made once ([#471](https://github.com/sidorares/ntk/issues/471)) ([27eccb4](https://github.com/sidorares/ntk/commit/27eccb485999f6dd3517b3761cbd4231f1fdcee1))

## [8.16.0](https://github.com/sidorares/ntk/compare/v8.15.1...v8.16.0) (2026-09-29)


### Features

* **text:** only a layout with fit: 'items' rounds its spans up to a 64th, in its widths as in its fill ([#469](https://github.com/sidorares/ntk/issues/469)) ([10489c2](https://github.com/sidorares/ntk/commit/10489c2e5d120353c75aaa5ff3813fb70789d4e8))

## [8.15.1](https://github.com/sidorares/ntk/compare/v8.15.0...v8.15.1) (2026-09-29)


### Bug Fixes

* **text:** each span of a line is rounded up to a 64th before the line is fitted ([#467](https://github.com/sidorares/ntk/issues/467)) ([b0aa038](https://github.com/sidorares/ntk/commit/b0aa038f2c4035c47655235b57ffe68c5d70399c))

## [8.15.0](https://github.com/sidorares/ntk/compare/v8.14.7...v8.15.0) (2026-09-29)


### Features

* **text:** a kernAcross span keeps its kerning, as a justified space does ([#466](https://github.com/sidorares/ntk/issues/466)) ([0178ef5](https://github.com/sidorares/ntk/commit/0178ef5f48d91302dd06e1ea5e900f36ecc8bc0a))


### Bug Fixes

* **text:** a line a hair past its width fits it, as a browser fits it ([#464](https://github.com/sidorares/ntk/issues/464)) ([2148d40](https://github.com/sidorares/ntk/commit/2148d405b8e42edd5fe418141d427f88a81a1c64))

## [8.14.7](https://github.com/sidorares/ntk/compare/v8.14.6...v8.14.7) (2026-09-29)


### Bug Fixes

* **raster:** a drawing is rasterized the same way wherever it lands ([#461](https://github.com/sidorares/ntk/issues/461)) ([24ac3cf](https://github.com/sidorares/ntk/commit/24ac3cf8df73851b4b0160dc553efb7d79df2a36))

## [8.14.6](https://github.com/sidorares/ntk/compare/v8.14.5...v8.14.6) (2026-09-29)


### Bug Fixes

* **text:** a pair kerned across a break opportunity is kerned on a line ([ea638c3](https://github.com/sidorares/ntk/commit/ea638c34d4169c679af5268293e3649c1fd548d7))
* **text:** a pair kerned across a break opportunity is kerned on a line ([#459](https://github.com/sidorares/ntk/issues/459)) ([ea638c3](https://github.com/sidorares/ntk/commit/ea638c34d4169c679af5268293e3649c1fd548d7))

## [8.14.5](https://github.com/sidorares/ntk/compare/v8.14.4...v8.14.5) (2026-09-29)


### Bug Fixes

* **context:** a destroyed context takes its listeners off its drawable ([#457](https://github.com/sidorares/ntk/issues/457)) ([b9544e7](https://github.com/sidorares/ntk/commit/b9544e7e9137ea0a1e00cb3e0889ec293e0abcf9))
* **fill:** a fractional rectangle's edges round to whole pixels, each on its own ([#456](https://github.com/sidorares/ntk/issues/456)) ([ca84c05](https://github.com/sidorares/ntk/commit/ca84c05090819bbbfaae977e471bbe5adc5aad3c))
* **path:** a rounded rectangle of no height or width keeps none of its corners ([#453](https://github.com/sidorares/ntk/issues/453)) ([8278672](https://github.com/sidorares/ntk/commit/827867226f79d3045c403c3f17a0bec8d57a31f9))
* **stroke:** a loop that ends heading the way it began is stroked closed ([#455](https://github.com/sidorares/ntk/issues/455)) ([b9b8217](https://github.com/sidorares/ntk/commit/b9b8217cd563e41f62fc338d7753194c95d913b5))
* **text:** a face with no x-height in its tables takes its x's ([#458](https://github.com/sidorares/ntk/issues/458)) ([621ffcd](https://github.com/sidorares/ntk/commit/621ffcdf013d1bed99b9d7475e607a29a8ccb3cb))

## [8.14.4](https://github.com/sidorares/ntk/compare/v8.14.3...v8.14.4) (2026-09-29)


### Bug Fixes

* **text:** each face of a font collection gets its own shared glyph page ([#451](https://github.com/sidorares/ntk/issues/451)) ([d4a12a1](https://github.com/sidorares/ntk/commit/d4a12a1692d8915f327a021a9242ec8bd5a3e3df))

## [8.14.3](https://github.com/sidorares/ntk/compare/v8.14.2...v8.14.3) (2026-09-29)


### Bug Fixes

* **color:** rgb() and hsl() in CSS Color 4's syntax, rgb() percentages as percentages, every component clamped ([#445](https://github.com/sidorares/ntk/issues/445)) ([18f7f50](https://github.com/sidorares/ntk/commit/18f7f50b135a77bff053670e13fe386a4f505bb0))
* **context2d:** a rectangle with a negative size is drawn the other way, and one that is not finite not at all ([#440](https://github.com/sidorares/ntk/issues/440)) ([8f56e13](https://github.com/sidorares/ntk/commit/8f56e136fb807c375648c1797cc0d3b616b74993))
* **context2d:** a shadow, gradient or image put past what X carries draws what it can instead of throwing ([#444](https://github.com/sidorares/ntk/issues/444)) ([13d0d50](https://github.com/sidorares/ntk/commit/13d0d506ace89200914a62a6745d2cbf37d92038))
* **context2d:** read the font shorthand ourselves — 2000px is a size, not weight 200 at size 0 ([#447](https://github.com/sidorares/ntk/issues/447)) ([7984353](https://github.com/sidorares/ntk/commit/7984353def1a14621bfdaf40664075a0eb2531c6))
* **rasterize:** an edge past the grid's border is cut there, and one with no row in it passed over ([#443](https://github.com/sidorares/ntk/issues/443)) ([76724a0](https://github.com/sidorares/ntk/commit/76724a020aee485f25b85b8f4ec011262b748a91))
* **text:** a vector glyph bigger than the surface is cut to it, instead of asking X for a mask it cannot make ([#446](https://github.com/sidorares/ntk/issues/446)) ([47a7b6a](https://github.com/sidorares/ntk/commit/47a7b6a0bf6d4ca4c1e4cbd0d1486a2a944a0ee3))


### Performance Improvements

* **context2d:** dash a stroke only where the surface can show it ([#441](https://github.com/sidorares/ntk/issues/441)) ([2e2b30d](https://github.com/sidorares/ntk/commit/2e2b30ded3a057c2721ff4fef73c74a78eb46d5c))
* **text:** answer the last font match again without looking it up ([#450](https://github.com/sidorares/ntk/issues/450)) ([b80aed5](https://github.com/sidorares/ntk/commit/b80aed5dddb081ebfe7cfb464af6a49078cf32a4))
* **text:** cut Latin text and its punctuation into clusters without a segmenter ([#448](https://github.com/sidorares/ntk/issues/448)) ([f833913](https://github.com/sidorares/ntk/commit/f833913da8700d12dbec9c1e949cb6a8d2fbe5a0))
* **text:** hand the last run's glyph page back without looking it up again ([#449](https://github.com/sidorares/ntk/issues/449)) ([fcaa742](https://github.com/sidorares/ntk/commit/fcaa742e6ebf952e119436fd579794f90e573cbd))

## [8.14.2](https://github.com/sidorares/ntk/compare/v8.14.1...v8.14.2) (2026-09-28)


### Bug Fixes

* **text:** a word across spans shaped alike is shaped as one ([#438](https://github.com/sidorares/ntk/issues/438)) ([49979a0](https://github.com/sidorares/ntk/commit/49979a04dbf181993fe2d40b8ada88fae3e286ac))

## [8.14.1](https://github.com/sidorares/ntk/compare/v8.14.0...v8.14.1) (2026-09-28)


### Bug Fixes

* **text:** a face no glyph can be made from covers nothing ([#434](https://github.com/sidorares/ntk/issues/434)) ([7dda32d](https://github.com/sidorares/ntk/commit/7dda32db23daddcdcecb9c04e115edab344cb9e3))
* **text:** a feature a 0 turns off is off in a face's kern table too ([#431](https://github.com/sidorares/ntk/issues/431)) ([b49a383](https://github.com/sidorares/ntk/commit/b49a3834ea600b135aa6ddf345e940d8350009dd))
* **text:** a letter the first family lacks is set in the families the style names next ([#433](https://github.com/sidorares/ntk/issues/433)) ([5fecee8](https://github.com/sidorares/ntk/commit/5fecee86f2c2b82c40c585f4619939ac46ae1dec))
* **text:** a mark whose anchor the face leaves out is not attached by that subtable ([#435](https://github.com/sidorares/ntk/issues/435)) ([2c73f20](https://github.com/sidorares/ntk/commit/2c73f20afeb363ab082542800191e7f9c026eb06))

## [8.14.0](https://github.com/sidorares/ntk/compare/v8.13.1...v8.14.0) (2026-09-28)


### Features

* **fonts:** a prewarm names the faces it starts, and starts them from one child ([#424](https://github.com/sidorares/ntk/issues/424)) ([853893a](https://github.com/sidorares/ntk/commit/853893a24bd1946cde21cd38009599ba2a6d9a12))
* **fonts:** FontManager#prewarm, for a family a caller knows is coming ([#423](https://github.com/sidorares/ntk/issues/423)) ([9d48e1e](https://github.com/sidorares/ntk/commit/9d48e1e4357ce6140dc44585d2eea526aa27e7a8))


### Bug Fixes

* **2d:** geometry is cut only past what the wire carries, and a stroke drops what misses the surface ([#420](https://github.com/sidorares/ntk/issues/420)) ([ea37afc](https://github.com/sidorares/ntk/commit/ea37afccaf84cab3ebffcc08824b915dacf1b507))


### Performance Improvements

* **2d:** a colour string's solid picture is found by the string ([#422](https://github.com/sidorares/ntk/issues/422)) ([a32ee42](https://github.com/sidorares/ntk/commit/a32ee428794dccdadc8edc675a31a989c67ed05a))
* **color:** a colour string is parsed once ([#421](https://github.com/sidorares/ntk/issues/421)) ([850b612](https://github.com/sidorares/ntk/commit/850b612ae53abc5b22114eaaa3e116f8a4ec4c6d))
* **fonts:** a face's match reads the head of its answer, not the chain ([#429](https://github.com/sidorares/ntk/issues/429)) ([a7d7bbd](https://github.com/sidorares/ntk/commit/a7d7bbd72738e300558bc3f004af35d7138026bd))
* **fonts:** a prewarm asks for the best face beside the chain ([#430](https://github.com/sidorares/ntk/issues/430)) ([ca15821](https://github.com/sidorares/ntk/commit/ca1582171a3c2d4fde3d17fb1bc432991e92eb53))
* **fonts:** a prewarm's answer is read when a layout asks for it ([#426](https://github.com/sidorares/ntk/issues/426)) ([6b7dc4b](https://github.com/sidorares/ntk/commit/6b7dc4b00cef2ae2ba7c9140e701701b81eac444))
* **text:** a face's mark lookups stand in empty until a run needs them ([#428](https://github.com/sidorares/ntk/issues/428)) ([5727b43](https://github.com/sidorares/ntk/commit/5727b43c9f1883635f388de01078c100c5123ea5))
* **text:** a run with no mark is shaped without mark positioning ([#425](https://github.com/sidorares/ntk/issues/425)) ([ecdba2d](https://github.com/sidorares/ntk/commit/ecdba2d63b51c70ff67ff88d91b3db838b6754e2))
* **text:** a word no cluster of which fits is not searched for a cut ([#417](https://github.com/sidorares/ntk/issues/417)) ([14fdd29](https://github.com/sidorares/ntk/commit/14fdd29e41d9003e8e0d6383d65d25b52af48ce2))
* **text:** the clusters of ASCII text are its characters ([#419](https://github.com/sidorares/ntk/issues/419)) ([a37f40f](https://github.com/sidorares/ntk/commit/a37f40f280d51b16ad1b17c6e1c41a8bc07dcb97))

## [8.13.1](https://github.com/sidorares/ntk/compare/v8.13.0...v8.13.1) (2026-09-28)


### Bug Fixes

* **2d:** geometry far past the surface is cut to it before it goes to the server ([#412](https://github.com/sidorares/ntk/issues/412)) ([8d9bd17](https://github.com/sidorares/ntk/commit/8d9bd179db4b5a2717b33f485f1720130b13e41c))
* **app:** the compositor watch makes no window and asks nothing of a closed connection ([#413](https://github.com/sidorares/ntk/issues/413)) ([52b2fad](https://github.com/sidorares/ntk/commit/52b2fada2709027bbec8094c21031f993ae2712f))


### Performance Improvements

* **text:** a layout draws only the lines the surface can show ([#415](https://github.com/sidorares/ntk/issues/415)) ([c62915a](https://github.com/sidorares/ntk/commit/c62915ade72e83b632c1995fe27193d11e7d896a))
* **text:** spans that share a style share its font and its shaping key ([#416](https://github.com/sidorares/ntk/issues/416)) ([7add4ee](https://github.com/sidorares/ntk/commit/7add4eef5d2fcd100b912e1812d7d3c6fe1ace41))

## [8.13.0](https://github.com/sidorares/ntk/compare/v8.12.13...v8.13.0) (2026-09-28)


### Features

* **text:** overflowWrap 'normal' keeps a word too long for its line whole ([#406](https://github.com/sidorares/ntk/issues/406)) ([37f35fb](https://github.com/sidorares/ntk/commit/37f35fb650e6226e96aa3652098bda08fd8b3925))
* **text:** spans that share nowrap have no break inside or between them ([#408](https://github.com/sidorares/ntk/issues/408)) ([2251050](https://github.com/sidorares/ntk/commit/2251050ae33d3f6b84960781d987e7bbb4ede47f))
* **text:** wrap: false lays a line out whole and cuts it at the width ([#409](https://github.com/sidorares/ntk/issues/409)) ([498ce2b](https://github.com/sidorares/ntk/commit/498ce2bb94afb5e9dbc4c9a6c3b795105ff60014))
* **window:** under a compositor, the fence ends frames and CopyArea blits them ([#410](https://github.com/sidorares/ntk/issues/410)) ([c24916c](https://github.com/sidorares/ntk/commit/c24916c79731da1e192a3ed0198bb338932b10c4))


### Bug Fixes

* **window:** setState sends a new size with both axes ([#411](https://github.com/sidorares/ntk/issues/411)) ([3bcec06](https://github.com/sidorares/ntk/commit/3bcec06d0bf7b0b1dbcc349b9c0ee10323563a40))

## [8.12.13](https://github.com/sidorares/ntk/compare/v8.12.12...v8.12.13) (2026-09-28)


### Bug Fixes

* **2d:** a clip rectangle of no area stays a rectangle ([#404](https://github.com/sidorares/ntk/issues/404)) ([c1e3bad](https://github.com/sidorares/ntk/commit/c1e3bad406613d60ecb1d38c4235e8c9dc88063c))

## [8.12.12](https://github.com/sidorares/ntk/compare/v8.12.11...v8.12.12) (2026-09-28)


### Bug Fixes

* **window:** the frame interval runs from a frame's start ([#401](https://github.com/sidorares/ntk/issues/401)) ([4f2980f](https://github.com/sidorares/ntk/commit/4f2980ff184a9fe2ba4717714e5859e88cb15836))

## [8.12.11](https://github.com/sidorares/ntk/compare/v8.12.10...v8.12.11) (2026-09-28)


### Bug Fixes

* **gl:** never destroy a surface while it is current ([#399](https://github.com/sidorares/ntk/issues/399)) ([4074196](https://github.com/sidorares/ntk/commit/40741967c8b6c6af82380a65384d950a3c93deac))

## [8.12.10](https://github.com/sidorares/ntk/compare/v8.12.9...v8.12.10) (2026-09-26)


### Bug Fixes

* **text:** a no-break space a line ends on keeps its room ([#397](https://github.com/sidorares/ntk/issues/397)) ([ec7766e](https://github.com/sidorares/ntk/commit/ec7766e48608bede98ab8043704ba4df75908706))
* **text:** letter spacing opens on each glyph's right in an rtl run too ([#396](https://github.com/sidorares/ntk/issues/396)) ([1770c8f](https://github.com/sidorares/ntk/commit/1770c8f458b724d3749c5792ac34a23c4a2a1e2c))

## [8.12.9](https://github.com/sidorares/ntk/compare/v8.12.8...v8.12.9) (2026-09-26)


### Bug Fixes

* **drawImage:** a scaled image is its own colour out to its edge ([#392](https://github.com/sidorares/ntk/issues/392)) ([c3522ac](https://github.com/sidorares/ntk/commit/c3522ace508edac28a79b58aa1b715a29be24459))

## [8.12.8](https://github.com/sidorares/ntk/compare/v8.12.7...v8.12.8) (2026-09-26)


### Performance Improvements

* **fonts:** fc-match is spawned by its path, and a fallback asks for its face's pattern ([#390](https://github.com/sidorares/ntk/issues/390)) ([f5d78df](https://github.com/sidorares/ntk/commit/f5d78df5451b076872f9e532441c6f1e410db08b))
* **text:** short text does not go through the paragraph cache ([#389](https://github.com/sidorares/ntk/issues/389)) ([2378c2a](https://github.com/sidorares/ntk/commit/2378c2a973c29d1e9002d9dac703a6872906f61c))

## [8.12.7](https://github.com/sidorares/ntk/compare/v8.12.6...v8.12.7) (2026-09-26)


### Performance Improvements

* **text:** a paragraph laid out at another width keeps its tokens ([#387](https://github.com/sidorares/ntk/issues/387)) ([9771e76](https://github.com/sidorares/ntk/commit/9771e7602e878fa588aabd8a4884f39926468021))

## [8.12.6](https://github.com/sidorares/ntk/compare/v8.12.5...v8.12.6) (2026-09-25)


### Bug Fixes

* **text:** a shaped glyph carries the characters it was shaped from ([#385](https://github.com/sidorares/ntk/issues/385)) ([3aefd38](https://github.com/sidorares/ntk/commit/3aefd38bf289fb651c44be1f46045378c5460020))

## [8.12.5](https://github.com/sidorares/ntk/compare/v8.12.4...v8.12.5) (2026-09-25)


### Performance Improvements

* **text:** a relayout's shaping memo hit is two lookups, nothing built ([#383](https://github.com/sidorares/ntk/issues/383)) ([2c30b8f](https://github.com/sidorares/ntk/commit/2c30b8f235229fa586fb07986c05b988423f51c0))

## [8.12.4](https://github.com/sidorares/ntk/compare/v8.12.3...v8.12.4) (2026-09-25)


### Performance Improvements

* **fonts:** a prewarm answers the first layout, and a family's faces warm together ([#381](https://github.com/sidorares/ntk/issues/381)) ([3558a2e](https://github.com/sidorares/ntk/commit/3558a2efeface4563a6fb66d2561a0d2ad532aa3))

## [8.12.3](https://github.com/sidorares/ntk/compare/v8.12.2...v8.12.3) (2026-09-25)


### Performance Improvements

* **text:** a layout reads the face once, and skips bidi for text nothing reverses ([#379](https://github.com/sidorares/ntk/issues/379)) ([bd371b8](https://github.com/sidorares/ntk/commit/bd371b8054d72728fd25eb044334ea7c76d3ddd4))

## [8.12.2](https://github.com/sidorares/ntk/compare/v8.12.1...v8.12.2) (2026-09-25)


### Bug Fixes

* **text:** a line past 16-bit coordinates draws instead of throwing ([#377](https://github.com/sidorares/ntk/issues/377)) ([66db827](https://github.com/sidorares/ntk/commit/66db827ccf018a96895a64e0af8a1588ca184025))

## [8.12.1](https://github.com/sidorares/ntk/compare/v8.12.0...v8.12.1) (2026-09-24)


### Performance Improvements

* **2d:** coverage under a clip is uploaded only where the clip reaches ([#373](https://github.com/sidorares/ntk/issues/373)) ([993c3a1](https://github.com/sidorares/ntk/commit/993c3a1e67f48a2b17e9089f1d269431b03f62f1))
* **2d:** fillRects under a non-rectangular clip is three requests, not one per rectangle ([#375](https://github.com/sidorares/ntk/issues/375)) ([d8c7498](https://github.com/sidorares/ntk/commit/d8c749843059584e1981242294ca72c4ced1f504))

## [8.12.0](https://github.com/sidorares/ntk/compare/v8.11.1...v8.12.0) (2026-09-24)


### Features

* **window:** let the fence clock keep two frames in flight ([#370](https://github.com/sidorares/ntk/issues/370)) ([45a2d49](https://github.com/sidorares/ntk/commit/45a2d49ab7b3d546c633cd947e605fce8087d005))

## [8.11.1](https://github.com/sidorares/ntk/compare/v8.11.0...v8.11.1) (2026-09-24)


### Bug Fixes

* **window:** leave Present on a server that makes its vblanks up ([#367](https://github.com/sidorares/ntk/issues/367)) ([c9cf492](https://github.com/sidorares/ntk/commit/c9cf4922b9223d2034bd4c23374ada70dba89ac2))

## [8.11.0](https://github.com/sidorares/ntk/compare/v8.10.0...v8.11.0) (2026-09-23)


### Features

* **text:** TextLayout.coverage — a layout's coverage without drawing it ([#364](https://github.com/sidorares/ntk/issues/364)) ([c443378](https://github.com/sidorares/ntk/commit/c443378c0957eab1a8285ef83b2e9ff8c21c45fa))

## [8.10.0](https://github.com/sidorares/ntk/compare/v8.9.1...v8.10.0) (2026-09-23)


### Features

* subpath exports for the pieces a non-X11 renderer uses ([#362](https://github.com/sidorares/ntk/issues/362)) ([c6fdfe2](https://github.com/sidorares/ntk/commit/c6fdfe229da5d78acd9128da299158c2a935220a))

## [8.9.1](https://github.com/sidorares/ntk/compare/v8.9.0...v8.9.1) (2026-09-18)


### Bug Fixes

* **gl:** retry a refused GBM window surface as linear — NVIDIA's EGL will not draw into a tiled one ([#359](https://github.com/sidorares/ntk/issues/359)) ([5a718e5](https://github.com/sidorares/ntk/commit/5a718e505e60e887a980bff5d0df955ac53cfc5a))

## [8.9.0](https://github.com/sidorares/ntk/compare/v8.8.2...v8.9.0) (2026-09-17)


### Features

* **text:** letterSpacing, and OpenType features that apply whatever the same word was shaped with before ([#357](https://github.com/sidorares/ntk/issues/357)) ([9cea658](https://github.com/sidorares/ntk/commit/9cea658fb8bd9e526a3d750fd4551286004239d5))

## [8.8.2](https://github.com/sidorares/ntk/compare/v8.8.1...v8.8.2) (2026-09-12)


### Bug Fixes

* **gl:** ask CGL for a stencil buffer — every stencil test passed on XQuartz ([#353](https://github.com/sidorares/ntk/issues/353)) ([4abff02](https://github.com/sidorares/ntk/commit/4abff02525c7638d99b5d2b0065847c72bb7d1ca))
* **text:** resolve sans-serif to Helvetica on macOS, not a face with full-width Cyrillic ([#354](https://github.com/sidorares/ntk/issues/354)) ([8af0711](https://github.com/sidorares/ntk/commit/8af0711b8a50ec5763b37a4077153486887edc7b))

## [8.8.1](https://github.com/sidorares/ntk/compare/v8.8.0...v8.8.1) (2026-09-11)


### Bug Fixes

* **2d:** anchor text shadows the same wherever the text is drawn ([#352](https://github.com/sidorares/ntk/issues/352)) ([00a8495](https://github.com/sidorares/ntk/commit/00a849571d8557efd3a789daeca9bcefa2503080))
* **gl:** Bun passes descriptors now, so stop reporting that it cannot ([#346](https://github.com/sidorares/ntk/issues/346)) ([8f9d396](https://github.com/sidorares/ntk/commit/8f9d396660db943d7515bcae7239f9c430ace178))
* **text:** round glyph origins the same wherever a run is drawn ([#351](https://github.com/sidorares/ntk/issues/351)) ([5737ba6](https://github.com/sidorares/ntk/commit/5737ba626dd5cc4dd79c4b48e30e78ca75a06aa6))

## [8.8.0](https://github.com/sidorares/ntk/compare/v8.7.0...v8.8.0) (2026-08-27)


### Features

* **window:** deselectInput, the inverse of selectInput ([#342](https://github.com/sidorares/ntk/issues/342)) ([c8979fd](https://github.com/sidorares/ntk/commit/c8979fd3092a1f243a243a54622ac20f4d7e15b2))


### Bug Fixes

* **gl:** answer the multisample request instead of dropping it ([#343](https://github.com/sidorares/ntk/issues/343)) ([41af955](https://github.com/sidorares/ntk/commit/41af95519dad75e0c14317adcdd7e283db083ef3))

## [8.7.0](https://github.com/sidorares/ntk/compare/v8.6.0...v8.7.0) (2026-08-26)


### Features

* **shadow:** run a wide blur on shrunk coverage ([#339](https://github.com/sidorares/ntk/issues/339)) ([5ec399e](https://github.com/sidorares/ntk/commit/5ec399ef2af678f481ce8f44c1e5fec6b68be1cd)), closes [#338](https://github.com/sidorares/ntk/issues/338)

## [8.6.0](https://github.com/sidorares/ntk/compare/v8.5.0...v8.6.0) (2026-08-26)


### Features

* **shadow:** export blurCoverage, the blur that bakes instead of re-filtering ([#336](https://github.com/sidorares/ntk/issues/336)) ([41da9f6](https://github.com/sidorares/ntk/commit/41da9f6044cd67ee92aa4d85d2fabd4e1d334c1a))

## [8.5.0](https://github.com/sidorares/ntk/compare/v8.4.1...v8.5.0) (2026-08-25)


### Features

* **text:** drive the opsz axis from the size text is set at ([#333](https://github.com/sidorares/ntk/issues/333)) ([d7d5282](https://github.com/sidorares/ntk/commit/d7d528256958f2316dc8d1f3bdaf14ab77e88725))

## [8.4.1](https://github.com/sidorares/ntk/compare/v8.4.0...v8.4.1) (2026-08-25)


### Bug Fixes

* **app:** fall back to the native display rate when RandR's answer is implausible ([#329](https://github.com/sidorares/ntk/issues/329)) ([5c6f9e9](https://github.com/sidorares/ntk/commit/5c6f9e93c646bc2b468d8d6cbf786526fcf54d86))
* **window:** answer the motion hint with QueryPointer, so it thins motion instead of stopping it ([#331](https://github.com/sidorares/ntk/issues/331)) ([9e1645c](https://github.com/sidorares/ntk/commit/9e1645c9d3a63a3f4214e50806b2fa40b0c78afa))

## [8.4.0](https://github.com/sidorares/ntk/compare/v8.3.1...v8.4.0) (2026-08-24)


### Features

* **gl:** direct rendering on macOS/XQuartz via the Apple-DRI extension ([#326](https://github.com/sidorares/ntk/issues/326)) ([da64a90](https://github.com/sidorares/ntk/commit/da64a90cb361693e1f6a1e8f6c47e420c3933cba))

## [8.3.1](https://github.com/sidorares/ntk/compare/v8.3.0...v8.3.1) (2026-08-24)


### Bug Fixes

* **window:** adopt a window without selecting events on it ([#323](https://github.com/sidorares/ntk/issues/323)) ([d2534d0](https://github.com/sidorares/ntk/commit/d2534d01f0927683bbe7d32ce364e1bb6f39c956)), closes [#322](https://github.com/sidorares/ntk/issues/322)
* **window:** adopt nothing on a closing connection, so a routed event cannot throw ([#324](https://github.com/sidorares/ntk/issues/324)) ([6535504](https://github.com/sidorares/ntk/commit/6535504e2f3ffcd2bc771283ae44ef98533b93d5)), closes [#321](https://github.com/sidorares/ntk/issues/321)

## [8.3.0](https://github.com/sidorares/ntk/compare/v8.2.0...v8.3.0) (2026-08-23)


### Features

* **2d:** clip to an XFIXES region, and put the picture clip back ([#296](https://github.com/sidorares/ntk/issues/296)) ([a8bad58](https://github.com/sidorares/ntk/commit/a8bad5873cb3cbd2ce9ade3be0488bc27660bb48))
* **app:** the four extensions a compositor needs, asked once per connection ([#301](https://github.com/sidorares/ntk/issues/301)) ([7e7689e](https://github.com/sidorares/ntk/commit/7e7689eb06013e92e1a01fe1832f0747d5e426a3)), closes [#289](https://github.com/sidorares/ntk/issues/289)
* **deps:** x11 4.0.1, and the visual to format table it decodes ([#320](https://github.com/sidorares/ntk/issues/320)) ([4e8999a](https://github.com/sidorares/ntk/commit/4e8999af2811e1bec7b5b0c94cb546ed122775fa))
* **events:** deliver extension events to the window or pixmap they name ([#305](https://github.com/sidorares/ntk/issues/305)) ([64878b7](https://github.com/sidorares/ntk/commit/64878b7f406c4679ecfedd56f8eb9a2be5ebf45a)), closes [#290](https://github.com/sidorares/ntk/issues/290)
* **pixmap:** adopt an existing id with real geometry, depth and ownership ([#304](https://github.com/sidorares/ntk/issues/304)) ([2344f3d](https://github.com/sidorares/ntk/commit/2344f3d1a68fe6c1565e2fa1507d733d2caa74ca))
* **render:** pick a picture format from the drawable's visual, not its depth ([#300](https://github.com/sidorares/ntk/issues/300)) ([caa7ab0](https://github.com/sidorares/ntk/commit/caa7ab06919e4de6e6d85945cb6291d360863a45))
* **text:** share glyphs across processes via a _NTK_GLYPHD directory ([#302](https://github.com/sidorares/ntk/issues/302)) ([49a85ee](https://github.com/sidorares/ntk/commit/49a85ee830b956f88651c098c70f78d6bd80c9c7))
* **window:** a public wait for an adopted window's geometry ([#299](https://github.com/sidorares/ntk/issues/299)) ([c691a76](https://github.com/sidorares/ntk/commit/c691a765737a1cde715327ad6ac06b84e7cdeca6))
* **window:** let an adopted window opt into a backing store and Present ([#316](https://github.com/sidorares/ntk/issues/316)) ([9710685](https://github.com/sidorares/ntk/commit/9710685390602a31dcdf69046fcf18649624fa32))


### Bug Fixes

* **svg:** apply presentation attributes on the root &lt;svg&gt; ([#310](https://github.com/sidorares/ntk/issues/310)) ([201c08a](https://github.com/sidorares/ntk/commit/201c08a1f807040be722f119fc3c666528c2a019))
* **test:** dispose of the connection a timed-out wait still receives ([#317](https://github.com/sidorares/ntk/issues/317)) ([97df026](https://github.com/sidorares/ntk/commit/97df026604070212504e1f7169b4fb084c165a4e))


### Performance Improvements

* **2d:** apply a rectangular clip by shrinking the composite box ([#312](https://github.com/sidorares/ntk/issues/312)) ([367b778](https://github.com/sidorares/ntk/commit/367b7783ce127b1c61897ecbf3c72657fbefe811))
* **2d:** bound the composite-mask fallback to the drawing's own box ([#315](https://github.com/sidorares/ntk/issues/315)) ([2b94c43](https://github.com/sidorares/ntk/commit/2b94c43803681e46e049a2f2466942cc71ee4f46))
* **2d:** the picture clip is context state, not a stamp per drawing ([#314](https://github.com/sidorares/ntk/issues/314)) ([f3b7a4b](https://github.com/sidorares/ntk/commit/f3b7a4bdc9befbf1690ed9d24572f4e5d163b2ef))
* **window:** drop no-op callbacks on void requests, memo the cursor ([#311](https://github.com/sidorares/ntk/issues/311)) ([c9a58e0](https://github.com/sidorares/ntk/commit/c9a58e0fff246029e3fb168e39a807bbbddc434b))

## [8.2.0](https://github.com/sidorares/ntk/compare/v8.1.1...v8.2.0) (2026-08-18)


### Features

* **text:** shadows for laid-out text, one coverage surface per paragraph ([#285](https://github.com/sidorares/ntk/issues/285)) ([3c33112](https://github.com/sidorares/ntk/commit/3c33112f52a7cdb74a022fa2263b1bd187fe7a93)), closes [#283](https://github.com/sidorares/ntk/issues/283)

## [8.1.1](https://github.com/sidorares/ntk/compare/v8.1.0...v8.1.1) (2026-08-18)


### Bug Fixes

* **text:** draw glyph runs through the transform, not past it ([#282](https://github.com/sidorares/ntk/issues/282)) ([cdc9f75](https://github.com/sidorares/ntk/commit/cdc9f7586839442015d41c2e96c56e89fceac4a9)), closes [#280](https://github.com/sidorares/ntk/issues/280)

## [8.1.0](https://github.com/sidorares/ntk/compare/v8.0.0...v8.1.0) (2026-08-18)


### Features

* **context2d:** shadows, with the blur run as two passes and text coverage cached ([#278](https://github.com/sidorares/ntk/issues/278)) ([3e88dfc](https://github.com/sidorares/ntk/commit/3e88dfcee2bf589bb365c30bc0bb3ccaa03b8182))
* **fonts:** an async matchSorted, so a font picker stops blocking on fc-match ([#275](https://github.com/sidorares/ntk/issues/275)) ([d5d2625](https://github.com/sidorares/ntk/commit/d5d2625bc6d278b1339acc3b0f19e9b9e0094364))
* **fonts:** fc-match answers with the family name too ([#276](https://github.com/sidorares/ntk/issues/276)) ([44c7163](https://github.com/sidorares/ntk/commit/44c716373d68383ea44bcf7171b72e2f422ac27f))


### Bug Fixes

* **context2d:** a gradient paints where the fill is, not where the window starts ([#277](https://github.com/sidorares/ntk/issues/277)) ([b55c245](https://github.com/sidorares/ntk/commit/b55c2459e8aaa76ab254c5253e6b17da93935bce))

## [8.0.0](https://github.com/sidorares/ntk/compare/v7.7.0...v8.0.0) (2026-08-16)


### ⚠ BREAKING CHANGES

* the document widgets leave, and the layout engine with them ([#269](https://github.com/sidorares/ntk/issues/269))

### Features

* the document widgets leave, and the layout engine with them ([#269](https://github.com/sidorares/ntk/issues/269)) ([4fcdc20](https://github.com/sidorares/ntk/commit/4fcdc203fc509e957beef81dffd91b385996618a))

## [7.7.0](https://github.com/sidorares/ntk/compare/v7.6.1...v7.7.0) (2026-08-14)


### Features

* **context2d:** createPattern tiles a surface as one repeating fill ([#265](https://github.com/sidorares/ntk/issues/265)) ([fd61e55](https://github.com/sidorares/ntk/commit/fd61e557787d2cfb9e179be0c1c2b51294d1510f))


### Performance Improvements

* **context2d:** a path of scattered subpaths pays for its pieces, not the box around them ([#267](https://github.com/sidorares/ntk/issues/267)) ([ce3e46b](https://github.com/sidorares/ntk/commit/ce3e46b63851f2037f3de9c2dda2ab0f2c76dee8))

## [7.6.1](https://github.com/sidorares/ntk/compare/v7.6.0...v7.6.1) (2026-08-13)


### Bug Fixes

* **context2d:** stroke same-x hairpin bursts without NaN join geometry ([#260](https://github.com/sidorares/ntk/issues/260)) ([45ce1c0](https://github.com/sidorares/ntk/commit/45ce1c0607f842881866116ae01232185ea0b682))

## [7.6.0](https://github.com/sidorares/ntk/compare/v7.5.0...v7.6.0) (2026-08-12)


### Features

* **context2d:** fillRects batches many rectangle fills into one FillRectangles request ([#256](https://github.com/sidorares/ntk/issues/256)) ([af68a8d](https://github.com/sidorares/ntk/commit/af68a8d38082f7255808a2e4d13a1675b45a9b62))
* **surface:** copyWithin — overlapping self-copy for offscreen surfaces ([#255](https://github.com/sidorares/ntk/issues/255)) ([a080e38](https://github.com/sidorares/ntk/commit/a080e38f17b5585bb9952a420108da4888a0e2c9))
* **text:** public glyph-run seam — Font.glyphIdFor and a documented drawGlyphs run contract ([#258](https://github.com/sidorares/ntk/issues/258)) ([3faabd9](https://github.com/sidorares/ntk/commit/3faabd97fef85f336f5b1f465e028e07b72d2c0b))

## [7.5.0](https://github.com/sidorares/ntk/compare/v7.4.0...v7.5.0) (2026-08-11)


### Features

* **input:** select and route XI2 device events, so a wheel reports a real delta ([#250](https://github.com/sidorares/ntk/issues/250)) ([0eee153](https://github.com/sidorares/ntk/commit/0eee153b69cc2ef75093c656537a7be6fa5a2ade))

## [7.4.0](https://github.com/sidorares/ntk/compare/v7.3.3...v7.4.0) (2026-08-11)


### Features

* **xembed:** socket and plug halves of the embedding protocol ([#248](https://github.com/sidorares/ntk/issues/248)) ([ddc39e1](https://github.com/sidorares/ntk/commit/ddc39e1d0ff9ed609a3898ccc0ad0296b39fc045))

## [7.3.3](https://github.com/sidorares/ntk/compare/v7.3.2...v7.3.3) (2026-08-10)


### Bug Fixes

* **2d:** sample the coverage scratch mask at the destination offset ([#244](https://github.com/sidorares/ntk/issues/244)) ([49d004a](https://github.com/sidorares/ntk/commit/49d004a90b72f48ffd561f3de7b9f935330ac101))

## [7.3.2](https://github.com/sidorares/ntk/compare/v7.3.1...v7.3.2) (2026-08-09)


### Bug Fixes

* **gl:** tell a runtime that cannot pass descriptors from a remote display ([#241](https://github.com/sidorares/ntk/issues/241)) ([2287d95](https://github.com/sidorares/ntk/commit/2287d956c6f81e44da1e1e55fcb6d64f60b5d201))

## [7.3.1](https://github.com/sidorares/ntk/compare/v7.3.0...v7.3.1) (2026-08-09)


### Bug Fixes

* **gl:** do not cap the optional GPU addon at one minor ([#239](https://github.com/sidorares/ntk/issues/239)) ([dec8759](https://github.com/sidorares/ntk/commit/dec87592ded70dad4b7235285dea60685f30940c))

## [7.3.0](https://github.com/sidorares/ntk/compare/v7.2.0...v7.3.0) (2026-08-09)


### Features

* **gl:** a direct rendering backend, off by default ([#237](https://github.com/sidorares/ntk/issues/237)) ([5f26475](https://github.com/sidorares/ntk/commit/5f2647556f45e78c82329b1ebc112ce65ca18d61))


### Bug Fixes

* **2d:** keep a stroke inside the path it strokes ([#234](https://github.com/sidorares/ntk/issues/234)) ([71274b7](https://github.com/sidorares/ntk/commit/71274b7c6b36b46eed079a06df167abf08fa8376)), closes [#233](https://github.com/sidorares/ntk/issues/233)

## [7.2.0](https://github.com/sidorares/ntk/compare/v7.1.0...v7.2.0) (2026-08-07)


### Features

* **text:** textRendering, so a run can name its own glyph path ([#231](https://github.com/sidorares/ntk/issues/231)) ([9d75a20](https://github.com/sidorares/ntk/commit/9d75a2098fe47c4878830de9d84b54062dfe8952))


### Bug Fixes

* **text:** an animated axis is churn, and the router could not see it ([#230](https://github.com/sidorares/ntk/issues/230)) ([a3d1a54](https://github.com/sidorares/ntk/commit/a3d1a54f1c8bb2f00467535c406b7db089ec2110))

## [7.1.0](https://github.com/sidorares/ntk/compare/v7.0.0...v7.1.0) (2026-08-07)


### Features

* **text:** variable fonts, instantiated on demand ([#227](https://github.com/sidorares/ntk/issues/227)) ([03539e9](https://github.com/sidorares/ntk/commit/03539e947f938b0bfe97beaaaeed22c91dd45971))


### Bug Fixes

* **app:** give each connection its own atom table ([#226](https://github.com/sidorares/ntk/issues/226)) ([5585aad](https://github.com/sidorares/ntk/commit/5585aad671087f4736f141ae910e94925fd2c2c5))

## [7.0.0](https://github.com/sidorares/ntk/compare/v6.7.0...v7.0.0) (2026-08-06)


### ⚠ BREAKING CHANGES

* **window:** `present: true` was opt-in and is now the default for double-buffered windows, which changes both how a frame is sent and what paces it. Pass `present: false` for the old behaviour, or `frameClock: 'fence'` to keep the old clock while still presenting.

### Features

* **app:** default the frame interval to the display's refresh rate ([#221](https://github.com/sidorares/ntk/issues/221)) ([28c73d8](https://github.com/sidorares/ntk/commit/28c73d89380f8543da62c14d7ec876765bb41586))
* **window:** present by default, and clock frames on the display ([#222](https://github.com/sidorares/ntk/issues/222)) ([a021a9f](https://github.com/sidorares/ntk/commit/a021a9f8f7d5d1fc75b352218e301a3fa1e26eb1))


### Performance Improvements

* an odd border width belongs on the rounded-stroke fast path ([#218](https://github.com/sidorares/ntk/issues/218)) ([a952e09](https://github.com/sidorares/ntk/commit/a952e096b7c39b76723c6ee4cc1404b692d46d41))
* **window:** clock frames on Present's CompleteNotify ([#220](https://github.com/sidorares/ntk/issues/220)) ([a929e62](https://github.com/sidorares/ntk/commit/a929e625029bb0ab25054cedda7d65ce110b1434))

## [6.7.0](https://github.com/sidorares/ntk/compare/v6.6.1...v6.7.0) (2026-08-06)


### Features

* recognize rounded-rect fill/stroke and emit corner glyphs + FillRectangles ([#212](https://github.com/sidorares/ntk/issues/212)) ([c33908a](https://github.com/sidorares/ntk/commit/c33908a652f911f7f40bababf08b36ef8e9d0cfe)), closes [#211](https://github.com/sidorares/ntk/issues/211)


### Bug Fixes

* a closed subpath's seam is a join, not two loose ends ([#216](https://github.com/sidorares/ntk/issues/216)) ([3bb8e32](https://github.com/sidorares/ntk/commit/3bb8e32375e572d7e0b8d19bf3b397c8170499e4))


### Performance Improvements

* flatten arcs from their own geometry instead of bisecting their cubics ([#215](https://github.com/sidorares/ntk/issues/215)) ([ca24183](https://github.com/sidorares/ntk/commit/ca24183250af0e0fe7cdf763fadd15e7067821b4)), closes [#213](https://github.com/sidorares/ntk/issues/213)

## [6.6.1](https://github.com/sidorares/ntk/compare/v6.6.0...v6.6.1) (2026-08-05)


### Bug Fixes

* **window:** the backing store cleared to white, whatever the window's background ([#209](https://github.com/sidorares/ntk/issues/209)) ([5d5e758](https://github.com/sidorares/ntk/commit/5d5e758f3059a87cff4c5579ae02304a203df801))

## [6.6.0](https://github.com/sidorares/ntk/compare/v6.5.0...v6.6.0) (2026-08-04)


### Features

* **window:** ARGB visual discovery and transparent windows ([#206](https://github.com/sidorares/ntk/issues/206)) ([67c21b5](https://github.com/sidorares/ntk/commit/67c21b5ef07276ce2b3a2212bbf314917a01b07a))

## [6.5.0](https://github.com/sidorares/ntk/compare/v6.4.0...v6.5.0) (2026-08-04)


### Features

* support Node 18.19 by reaching builtins through a version-tolerant helper ([#205](https://github.com/sidorares/ntk/issues/205)) ([9fc2e72](https://github.com/sidorares/ntk/commit/9fc2e72cf7d269c11da5b8762bf51070e7edda4d))


### Bug Fixes

* **window:** frameInFlight reports a present deferred by the inter-blit interval ([#204](https://github.com/sidorares/ntk/issues/204)) ([d604b9e](https://github.com/sidorares/ntk/commit/d604b9e1becb5636285f3d452d819a5504b9ba44))


### Performance Improvements

* **clip:** route non-rectangular clip masks through the local rasterizer ([#202](https://github.com/sidorares/ntk/issues/202)) ([59b9d89](https://github.com/sidorares/ntk/commit/59b9d895bbac6a87c3839e7eac69e8fd256aa4ee))

## [6.4.0](https://github.com/sidorares/ntk/compare/v6.3.0...v6.4.0) (2026-08-03)


### Features

* **glx:** explain why getContext('opengl') failed ([#200](https://github.com/sidorares/ntk/issues/200)) ([0139d9c](https://github.com/sidorares/ntk/commit/0139d9c45ecbf5dcdfdb3dd1f5a872104b44c141))

## [6.3.0](https://github.com/sidorares/ntk/compare/v6.2.0...v6.3.0) (2026-08-03)


### Features

* _NET_WM_SYNC_REQUEST, so window managers can pace interactive resizes ([#197](https://github.com/sidorares/ntk/issues/197)) ([84d849a](https://github.com/sidorares/ntk/commit/84d849a37641f08448e78f4fb572793563886d21))
* blit with the Present extension, opt-in per window ([#198](https://github.com/sidorares/ntk/issues/198)) ([c50fc14](https://github.com/sidorares/ntk/commit/c50fc141667a67fe7693955a0868903bb5cc6704))


### Performance Improvements

* pace discrete-event blits with a minimum inter-blit interval ([#195](https://github.com/sidorares/ntk/issues/195)) ([551817e](https://github.com/sidorares/ntk/commit/551817eb13bd39d1772cfef2d0900bf145d35ce9))

## [6.2.0](https://github.com/sidorares/ntk/compare/v6.1.0...v6.2.0) (2026-08-03)


### Features

* **window:** tag 'resize' with what actually changed ([#184](https://github.com/sidorares/ntk/issues/184)) ([#193](https://github.com/sidorares/ntk/issues/193)) ([bd309b1](https://github.com/sidorares/ntk/commit/bd309b16405e85acd47fbd27549117c19b07e41b))

## [6.1.0](https://github.com/sidorares/ntk/compare/v6.0.1...v6.1.0) (2026-08-03)


### Features

* **shm:** route bulk pixel transfers through MIT-SHM on local connections ([#191](https://github.com/sidorares/ntk/issues/191)) ([b427535](https://github.com/sidorares/ntk/commit/b42753539c578c0bf16931ff49b9549e2302f77d))

## [6.0.1](https://github.com/sidorares/ntk/compare/v6.0.0...v6.0.1) (2026-08-02)


### Performance Improvements

* **fonts:** prewarm fc-match for the default pattern off the event loop ([#189](https://github.com/sidorares/ntk/issues/189)) ([b92b806](https://github.com/sidorares/ntk/commit/b92b80670121e43a4003fb5cf5ab77e217dd6392))
* rect-only clip stacks never materialize the a8 mask ([#185](https://github.com/sidorares/ntk/issues/185)) ([25627b3](https://github.com/sidorares/ntk/commit/25627b35da61e2344b9d2cf06798ac812ced5c85))
* solid paints are one CreateSolidFill, cached per connection ([#190](https://github.com/sidorares/ntk/issues/190)) ([8a55431](https://github.com/sidorares/ntk/commit/8a554319922fc45b0351fb7808ff22f3a8ba5fee))
* **text:** LRU-evict the shaping memo and route fillText through it ([#188](https://github.com/sidorares/ntk/issues/188)) ([58faf84](https://github.com/sidorares/ntk/commit/58faf84be8458f2ece1b452f1d2937252cfc6709))
* **window:** headroom in the backing pixmap, so a drag-resize reallocates O(log) times ([#187](https://github.com/sidorares/ntk/issues/187)) ([115205d](https://github.com/sidorares/ntk/commit/115205d4465cf892a2321332b49f548c5e0d19ed))

## [6.0.0](https://github.com/sidorares/ntk/compare/v5.4.0...v6.0.0) (2026-08-02)


### ⚠ BREAKING CHANGES

* distribute leading above and below the text, not only below ([#175](https://github.com/sidorares/ntk/issues/175))

### Features

* **text:** TextLayout maxLines and ellipsis truncation ([#173](https://github.com/sidorares/ntk/issues/173)) ([d5eb6b5](https://github.com/sidorares/ntk/commit/d5eb6b56fcf59caeda1f44d810f6be5b599e462b))


### Bug Fixes

* distribute leading above and below the text, not only below ([#175](https://github.com/sidorares/ntk/issues/175)) ([50202ce](https://github.com/sidorares/ntk/commit/50202cea04f1f38aca44503eb663bd2d21ac8f3c))

## [5.4.0](https://github.com/sidorares/ntk/compare/v5.3.0...v5.4.0) (2026-08-02)


### Features

* **clipboard:** conversion timestamps, and clear() to give a selection back ([#172](https://github.com/sidorares/ntk/issues/172)) ([0f79862](https://github.com/sidorares/ntk/commit/0f79862d60b99e0da045f48969404f42e6b0c598))
* **fonts:** a font spec, for environments without fontconfig ([#167](https://github.com/sidorares/ntk/issues/167)) ([4084c93](https://github.com/sidorares/ntk/commit/4084c939a5aeb9ecc523976f84674f0eea20fc64))


### Bug Fixes

* stop leaking GCs, pixmaps and pictures from the 2d context ([#165](https://github.com/sidorares/ntk/issues/165)) ([545e450](https://github.com/sidorares/ntk/commit/545e450f4ecf27522598b739f5e1bbba97be302d))

## [5.3.0](https://github.com/sidorares/ntk/compare/v5.2.0...v5.3.0) (2026-08-02)


### Features

* a cancellable 'close' event for WM_DELETE_WINDOW ([#155](https://github.com/sidorares/ntk/issues/155)) ([d6b12f0](https://github.com/sidorares/ntk/commit/d6b12f080128792adfe4b982f34f4b56a59405f0))
* **clipboard:** INCR on the write side, required targets, any format ([#164](https://github.com/sidorares/ntk/issues/164)) ([2ced75e](https://github.com/sidorares/ntk/commit/2ced75e0fee3bc793b97c58698ff7a80133d804d))
* **clipboard:** watch a selection instead of polling it ([#163](https://github.com/sidorares/ntk/issues/163)) ([420035d](https://github.com/sidorares/ntk/commit/420035d9a9890766f7069004c6c202238cec0d16))
* setIcon/getIcon — the _NET_WM_ICON writer ([#154](https://github.com/sidorares/ntk/issues/154)) ([f08fe91](https://github.com/sidorares/ntk/commit/f08fe914f7f144daa0a2bcb78dd18ab10784c091))
* Surface, and SVG documents that take their colour from the caller ([#157](https://github.com/sidorares/ntk/issues/157)) ([c74f684](https://github.com/sidorares/ntk/commit/c74f684ec47a1b70ed0adb17ebc2a9a9908a63b4))


### Bug Fixes

* **test:** a test timeout that unrefs itself cannot fire when it matters ([#162](https://github.com/sidorares/ntk/issues/162)) ([8811235](https://github.com/sidorares/ntk/commit/88112352646077977f170ea1b0bca824026ed692))

## [5.2.0](https://github.com/sidorares/ntk/compare/v5.1.0...v5.2.0) (2026-08-01)


### Features

* publish frameInFlight, the gate for painting a discrete input now ([#148](https://github.com/sidorares/ntk/issues/148)) ([64e4108](https://github.com/sidorares/ntk/commit/64e41082094dade3c89db35fb1f33cad63758f58))

## [5.1.0](https://github.com/sidorares/ntk/compare/v5.0.0...v5.1.0) (2026-08-01)


### Features

* **context-2d:** rasterize small drawings locally, behind a pluggable seam ([#147](https://github.com/sidorares/ntk/issues/147)) ([05c46fa](https://github.com/sidorares/ntk/commit/05c46fae2a961ea1161f29d742828f466cc12b62))


### Bug Fixes

* **context-2d:** bound stroke mask work to the stroke's bounding box ([#145](https://github.com/sidorares/ntk/issues/145)) ([3e6a332](https://github.com/sidorares/ntk/commit/3e6a3326be3abd79dd1880dfc96129af161c71b4))

## [5.0.0](https://github.com/sidorares/ntk/compare/v4.3.0...v5.0.0) (2026-08-01)


### ⚠ BREAKING CHANGES

* load the layout engine without top-level await ([#143](https://github.com/sidorares/ntk/issues/143))

### Features

* load the layout engine without top-level await ([#143](https://github.com/sidorares/ntk/issues/143)) ([3ea8127](https://github.com/sidorares/ntk/commit/3ea8127190eec5b82cd3fcb6b59b4c287114cd71))
* one socket write per frame — buffer requests by default ([#141](https://github.com/sidorares/ntk/issues/141)) ([8c6e76d](https://github.com/sidorares/ntk/commit/8c6e76df34eb5efc9627238e3f0b9807b96d43d3))

## [4.3.0](https://github.com/sidorares/ntk/compare/v4.2.0...v4.3.0) (2026-08-01)


### Features

* Window.scrollRegion — server-side scroll of the backing store ([#139](https://github.com/sidorares/ntk/issues/139)) ([055028a](https://github.com/sidorares/ntk/commit/055028a2b2e231e30dbecd9b88f33f5e5523d57a))

## [4.2.0](https://github.com/sidorares/ntk/compare/v4.1.0...v4.2.0) (2026-07-31)


### Features

* setCursor('none'), a genuinely blank cursor ([#136](https://github.com/sidorares/ntk/issues/136)) ([6e69a1b](https://github.com/sidorares/ntk/commit/6e69a1bc10e925941b7cf98ea093e5a700346fbd))

## [4.1.0](https://github.com/sidorares/ntk/compare/v4.0.0...v4.1.0) (2026-07-31)


### Features

* _NET_WM_STATE beyond always-on-top, and both ways of changing it ([#132](https://github.com/sidorares/ntk/issues/132)) ([7016021](https://github.com/sidorares/ntk/commit/70160215f0a0ff284d979cdb8ddbca4ef391f92f))
* round out the ICCCM writers, and stop WM_PROTOCOLS clobbering itself ([#131](https://github.com/sidorares/ntk/issues/131)) ([cca73c3](https://github.com/sidorares/ntk/commit/cca73c3da2d3bb980db81b9f4f88c6db9b93e57c))


### Bug Fixes

* build outgoing events from objects, and reject a big-endian connection ([#130](https://github.com/sidorares/ntk/issues/130)) ([cd34931](https://github.com/sidorares/ntk/commit/cd349318c262323059e614817f2227e31cc680ef))
* follow the active keyboard layout, and stop CapsLock shifting digits ([#133](https://github.com/sidorares/ntk/issues/133)) ([7621477](https://github.com/sidorares/ntk/commit/7621477f5f0e2db43dc08d3096f18b423a76b3ce))
* implement deleteProperty, which the docs already promised ([#134](https://github.com/sidorares/ntk/issues/134)) ([8bf4ea4](https://github.com/sidorares/ntk/commit/8bf4ea4407db79b8a4a04aab8f863110e21b8d03))
* inline the keysym-to-unicode table, drop the keysym dependency ([#127](https://github.com/sidorares/ntk/issues/127)) ([97d9409](https://github.com/sidorares/ntk/commit/97d940994a5cd590bd437a55ad74652fa1840243))

## [4.0.0](https://github.com/sidorares/ntk/compare/v3.10.2...v4.0.0) (2026-07-30)


### ⚠ BREAKING CHANGES

* MarkdownView no longer renders fences tagged mermaid as diagrams, and its onInvalidate option is gone. parseMermaid and layoutMermaid are removed.

### Features

* drop mermaid diagram rendering ([#113](https://github.com/sidorares/ntk/issues/113)) ([e478c67](https://github.com/sidorares/ntk/commit/e478c67674e42f93af1bbff210b6f021ab1a0fcb))

## [3.10.2](https://github.com/sidorares/ntk/compare/v3.10.1...v3.10.2) (2026-07-30)


### Performance Improvements

* copy a region, not the box around it ([#112](https://github.com/sidorares/ntk/issues/112)) ([1dd38b2](https://github.com/sidorares/ntk/commit/1dd38b2f18d9581e2f3b225a5ae4b0b93e8e6263))
* copy only the region a frame changed, not the whole window ([#110](https://github.com/sidorares/ntk/issues/110)) ([79cd32d](https://github.com/sidorares/ntk/commit/79cd32dbe5c4fedc2d20dff8a63c7e1476057013))

## [3.10.1](https://github.com/sidorares/ntk/compare/v3.10.0...v3.10.1) (2026-07-30)


### Bug Fixes

* a squeezed markdown table column keeps its longest word whole ([#108](https://github.com/sidorares/ntk/issues/108)) ([21f824a](https://github.com/sidorares/ntk/commit/21f824a2142ca0ed1595ea38c1779eb258075abb))


### Performance Improvements

* intersect a rectangular clip without a full-surface mask ([#107](https://github.com/sidorares/ntk/issues/107)) ([d2bfb6d](https://github.com/sidorares/ntk/commit/d2bfb6d912eaa733fb1ef89c357444ad3fe94802))

## [3.10.0](https://github.com/sidorares/ntk/compare/v3.9.1...v3.10.0) (2026-07-30)


### Features

* re-record the straight-colour exports ([9fdbe38](https://github.com/sidorares/ntk/commit/9fdbe38b95f555a5c6fdd38e1f889d4ef747428e))

## [3.9.1](https://github.com/sidorares/ntk/compare/v3.9.0...v3.9.1) (2026-07-30)


### Bug Fixes

* hex alpha, and premultiply the colours XRender is given ([#100](https://github.com/sidorares/ntk/issues/100)) ([f800a2f](https://github.com/sidorares/ntk/commit/f800a2f15e0022e5abac40dccbc3dc34dd466771))

## [3.9.0](https://github.com/sidorares/ntk/compare/v3.8.0...v3.9.0) (2026-07-29)


### Features

* setProperty, the write side of the property API ([#97](https://github.com/sidorares/ntk/issues/97)) ([075ab56](https://github.com/sidorares/ntk/commit/075ab56d549da7ba8123441091bd6072b1107826))

## [3.8.0](https://github.com/sidorares/ntk/compare/v3.7.2...v3.8.0) (2026-07-29)


### Features

* window manager support — substructure payloads, property reads, frames ([#95](https://github.com/sidorares/ntk/issues/95)) ([277d3a1](https://github.com/sidorares/ntk/commit/277d3a1112a7a8b604d2e865589931ad360adc56))

## [3.7.2](https://github.com/sidorares/ntk/compare/v3.7.1...v3.7.2) (2026-07-27)


### Bug Fixes

* **text:** an empty span list is a layout, not a crash ([#93](https://github.com/sidorares/ntk/issues/93)) ([7cb9ca8](https://github.com/sidorares/ntk/commit/7cb9ca8145f0784686719f83af2e12f15027df69))

## [3.7.1](https://github.com/sidorares/ntk/compare/v3.7.0...v3.7.1) (2026-07-27)


### Bug Fixes

* **tex:** TeX boxes honour the 2d clip ([#91](https://github.com/sidorares/ntk/issues/91)) ([ac95ac8](https://github.com/sidorares/ntk/commit/ac95ac88a20dcf75205177612924afeaac40b138))

## [3.7.0](https://github.com/sidorares/ntk/compare/v3.6.0...v3.7.0) (2026-07-27)


### Features

* keyboard focus events, wnd.focus(), and pointer/keyboard grabs ([#89](https://github.com/sidorares/ntk/issues/89)) ([6fdb6a9](https://github.com/sidorares/ntk/commit/6fdb6a99649b59f93a447b312eb6327ca26c54c2))

## [3.6.0](https://github.com/sidorares/ntk/compare/v3.5.3...v3.6.0) (2026-07-27)


### Features

* **css:** export cssColor and cssLength ([#87](https://github.com/sidorares/ntk/issues/87)) ([2b49fc7](https://github.com/sidorares/ntk/commit/2b49fc77edd131bebd4ecfa373467a8d4cded8cc))
* **glx:** context tag, GLX visuals for windows, server-side visual discovery ([e523667](https://github.com/sidorares/ntk/commit/e52366708fb5d08c7b298544fec24d93ad811ed5))

## [3.5.3](https://github.com/sidorares/ntk/compare/v3.5.2...v3.5.3) (2026-07-27)


### Performance Improvements

* **2d:** bound fill and stroke mask work to the shape's bounding box ([#83](https://github.com/sidorares/ntk/issues/83)) ([5b9dafe](https://github.com/sidorares/ntk/commit/5b9dafed90cca9b8e3b5840467e588a6bbbb48b8))

## [3.5.2](https://github.com/sidorares/ntk/compare/v3.5.1...v3.5.2) (2026-07-27)


### Performance Improvements

* **2d:** server-side clip for glyphs, and one glyph batch per layout ([#81](https://github.com/sidorares/ntk/issues/81)) ([ba2cbff](https://github.com/sidorares/ntk/commit/ba2cbffbedd689a18db84b75b23d1ffbd078993b))

## [3.5.1](https://github.com/sidorares/ntk/compare/v3.5.0...v3.5.1) (2026-07-27)


### Bug Fixes

* **2d:** glyph drawing now honours the clip mask ([#79](https://github.com/sidorares/ntk/issues/79)) ([632e896](https://github.com/sidorares/ntk/commit/632e89653ac879896ab23bc24cf33d9e1d1d7f40))

## [3.5.0](https://github.com/sidorares/ntk/compare/v3.4.0...v3.5.0) (2026-07-27)


### Features

* **window:** WM_NORMAL_HINTS, WM_CLASS, _NET_WM_WINDOW_TYPE, always-on-top ([#77](https://github.com/sidorares/ntk/issues/77)) ([388542f](https://github.com/sidorares/ntk/commit/388542f68293a503fe12ecb1801b34a4330fd645))

## [3.4.0](https://github.com/sidorares/ntk/compare/v3.3.0...v3.4.0) (2026-07-26)


### Features

* onInvalidate hook for async content in standalone MarkdownView/HtmlView ([#75](https://github.com/sidorares/ntk/issues/75)) ([1658669](https://github.com/sidorares/ntk/commit/16586699fa5e249c49ad80dd0ffdf25e90000258))

## [3.3.0](https://github.com/sidorares/ntk/compare/v3.2.0...v3.3.0) (2026-07-26)


### Features

* **text:** caret positioning and hit-testing API on TextLayout ([#73](https://github.com/sidorares/ntk/issues/73)) ([7c6579d](https://github.com/sidorares/ntk/commit/7c6579d2833bf70ab5febc392987220b45ae37a3))

## [3.2.0](https://github.com/sidorares/ntk/compare/v3.1.0...v3.2.0) (2026-07-26)


### Features

* clipboard/selection API (app.clipboard.read/write) ([#69](https://github.com/sidorares/ntk/issues/69)) ([b6fe113](https://github.com/sidorares/ntk/commit/b6fe1132609a65f96e4c5028eba0beb8c8db112d))
* line dashes and round caps/joins in the 2d stroke pipeline ([#70](https://github.com/sidorares/ntk/issues/70)) ([084977b](https://github.com/sidorares/ntk/commit/084977b77850e1482a54265eaaaa0b13b0ba7399))
* mouse cursor support via the X11 cursor font ([#68](https://github.com/sidorares/ntk/issues/68)) ([df9407e](https://github.com/sidorares/ntk/commit/df9407ee0194d22dfba141c3b8a803f1f9b83f45))


### Bug Fixes

* bump x11 to ^3.1.1 ([#71](https://github.com/sidorares/ntk/issues/71)) ([24eadfa](https://github.com/sidorares/ntk/commit/24eadfa627a7a426653b56259eb5f7437e0f3b0e))
* guard setTitle/setActions request chains against a closing client ([#63](https://github.com/sidorares/ntk/issues/63)) ([1cfe9f9](https://github.com/sidorares/ntk/commit/1cfe9f9332112a8cbc098341913de916ad391673))

## [3.1.0](https://github.com/sidorares/ntk/compare/v3.0.0...v3.1.0) (2026-07-26)


### Features

* re-export the yoga-layout instance as Yoga ([#58](https://github.com/sidorares/ntk/issues/58)) ([cf1f3b9](https://github.com/sidorares/ntk/commit/cf1f3b9124666650bd6567d9c1a43e57e8efb195))
* set UTF-8 window titles via EWMH _NET_WM_NAME ([#60](https://github.com/sidorares/ntk/issues/60)) ([a260dbe](https://github.com/sidorares/ntk/commit/a260dbebcc2b9e2a8ac68f4fed8d291f106993bf))


### Bug Fixes

* forward X window attributes from createWindow args to CreateWindow ([#56](https://github.com/sidorares/ntk/issues/56)) ([f353723](https://github.com/sidorares/ntk/commit/f353723c34c3e84f569a032653395d03435618ff))

## [3.0.0](https://github.com/sidorares/ntk/compare/v2.2.0...v3.0.0) (2026-07-26)


### ⚠ BREAKING CHANGES

* the x11 dependency is now ^3.1.0 (major bump of the underlying client)
* FontFace, ctx.loadFont() and ctx.setFont() are removed; use app.fonts (FontManager), ctx.font and app.fonts.load(). measureText() now returns canvas-style TextMetrics.

### Features

* canvas 2d parity — transforms, save/restore, arcs, Path2D, fill rules, clip, globalAlpha; SvgView widget ([c62a60d](https://github.com/sidorares/ntk/commit/c62a60d6b87588114dcd52645683084ea58f1fe7))
* coalesce noisy events and pace frames to connection latency ([c174336](https://github.com/sidorares/ntk/commit/c1743367159f777c020d9dcbad7a4218ae1e5ef5))
* depend on x11 ^3.1.0 — pure-JS X server (RENDER included) + browser transports; ntk apps run headless or in the browser with no real X server ([19d7703](https://github.com/sidorares/ntk/commit/19d770384187fe6b62a83dbda51abc6fce1223a0))
* documentation website with live in-browser playground ([013b57f](https://github.com/sidorares/ntk/commit/013b57fccfd7af4618ee66350e6d05200bc189d7))
* **examples:** pelican riding a bicycle in the svg-viewer sample scene ([af40908](https://github.com/sidorares/ntk/commit/af409089ad25c98537e6a50652b697a636467584))
* HtmlView static HTML/CSS widget, PNG/JPEG images, yoga-layout ([d325529](https://github.com/sidorares/ntk/commit/d325529281f0eecd197f39bfa301c5c4311f3383))
* mermaid diagram rendering in MarkdownView (```mermaid fences) ([4e06b5a](https://github.com/sidorares/ntk/commit/4e06b5a2470cf1f6b6862bbf76a7b24cbfa3a293))
* pluggable FontSource + environment hooks (browser-bundleable lib) ([3ff6199](https://github.com/sidorares/ntk/commit/3ff61998d4e295a05af8236ae0c3ed72f3968a03))
* render GFM tables in MarkdownView ([266f3d3](https://github.com/sidorares/ntk/commit/266f3d383860bd65abaaf4b3d2c1fcecbad62e58))
* shaped text rendering, TextLayout, markdown widget, double-buffered windows ([617c1bd](https://github.com/sidorares/ntk/commit/617c1bdc583e2ce200661be3356487ea92704e32))
* SVG support in HtmlView — inline &lt;svg&gt; and &lt;img&gt; with SVG sources ([cb18d0c](https://github.com/sidorares/ntk/commit/cb18d0ca6da6f9b35445c6642ce10575e538213e))
* vector text path ([#45](https://github.com/sidorares/ntk/issues/45)), KaTeX math widget, highlighted markdown fences ([12261cd](https://github.com/sidorares/ntk/commit/12261cd8399344275578e4f847b6ed89ad1fc5a0))


### Bug Fixes

* **website:** serve playground runner as directory index ([d56ea0f](https://github.com/sidorares/ntk/commit/d56ea0f55adf7576bc6ae493bd84181a8ce125b3))
