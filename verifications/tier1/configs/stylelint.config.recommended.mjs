// verifications/tier1/configs/stylelint.config.recommended.mjs
// Drop-in recommended Stylelint config replacing retired check-design-tokens.mjs (which had RCE via new Function()).

export default {
  extends: ["stylelint-config-standard"],
  rules: {
    "color-no-hex": true,
    "color-named": "never",
    "declaration-property-value-disallowed-list": {
      "/^(color|background-color|border-color|fill|stroke)$/": [
        "/^rgb\\(/i",
        "/^hsl\\(/i",
      ],
    },
    "custom-property-pattern": "^[a-z][a-z0-9-]*$",
  },
};
