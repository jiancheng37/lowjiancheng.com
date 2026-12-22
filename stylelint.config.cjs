module.exports = {
  rules: {
    /* no @import: one from another server (a font service, say) blanks the page until it answers */
    'at-rule-disallowed-list': ['import'],
    'at-rule-no-unknown': true,
    'block-no-empty': true,
    'color-no-invalid-hex': true,
    'declaration-block-no-duplicate-custom-properties': true,
    /* vh, then dvh for browsers that have it */
    'declaration-block-no-duplicate-properties': [true, { ignore: ['consecutive-duplicates-with-different-values'] }],
    'function-calc-no-unspaced-operator': true,
    'media-query-no-invalid': true,
    'no-invalid-double-slash-comments': true,
    'property-no-unknown': true,
    'selector-pseudo-class-no-unknown': true,
    'selector-pseudo-element-no-unknown': true,
    'unit-no-unknown': true,
  },
};
