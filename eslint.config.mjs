// npm run lint. Errors only: a rule is here because breaking it is a bug or shuts somebody out, not for style.
import js from '@eslint/js'; import react from 'eslint-plugin-react'; import hooks from 'eslint-plugin-react-hooks'; import a11y from 'eslint-plugin-jsx-a11y'; import globals from 'globals';
export default [
  { ignores: ['node_modules/**', '**/dist/**', 'dist-electron/**', 'data/**'] },
  js.configs.recommended,
  { files: ['**/*.{js,jsx,cjs,mjs}'],
    linterOptions: { reportUnusedDisableDirectives: false },
    languageOptions: { ecmaVersion: 'latest', parserOptions: { ecmaFeatures: { jsx: true } }, globals: { ...globals.browser, ...globals.node, __APP_VERSION__: 'readonly' } },
    plugins: { react, 'react-hooks': hooks, 'jsx-a11y': a11y }, settings: { react: { version: '19' } },
    rules: {
      'react/jsx-uses-vars': 2, 'react/jsx-uses-react': 2, 'react/jsx-key': 2, 'react/jsx-no-undef': 2, 'react/no-unknown-property': 2, 'react/jsx-no-target-blank': 2, 'react/no-danger': 2, 'react-hooks/rules-of-hooks': 2,
      'no-unused-vars': [2, { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none', ignoreRestSiblings: true, args: 'none', destructuredArrayIgnorePattern: '^_' }], 'no-control-regex': 0, 'no-regex-spaces': 0, 'no-irregular-whitespace': 0,
      // accessibility: names for screen readers, valid roles. Labels are linked to their boxes while the app runs (web/src/labels.js), which a static check cannot see
      'jsx-a11y/alt-text': 2, 'jsx-a11y/aria-props': 2, 'jsx-a11y/aria-proptypes': 2, 'jsx-a11y/aria-role': 2, 'jsx-a11y/aria-unsupported-elements': 2, 'jsx-a11y/heading-has-content': 2, 'jsx-a11y/iframe-has-title': 2, 'jsx-a11y/no-redundant-roles': 2, 'jsx-a11y/role-has-required-aria-props': 2, 'jsx-a11y/role-supports-aria-props': 2, 'jsx-a11y/tabindex-no-positive': 2, 'jsx-a11y/no-distracting-elements': 2,
    } },
  { files: ['**/*.cjs'], languageOptions: { sourceType: 'commonjs' } },
];
