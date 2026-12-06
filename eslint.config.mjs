import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

const converterDirectories = [
  'image',
  'pdf',
  'vector',
  'media',
  'frames',
  'spreadsheet',
  'document',
  'archive',
  'font',
  'background',
  'model3d',
];

const converterIsolationRules = converterDirectories.map((dir) => ({
  files: [`src/converters/${dir}/**/*.ts`],
  rules: {
    'no-restricted-imports': [
      'error',
      {
        patterns: converterDirectories
          .filter((other) => other !== dir)
          .flatMap((other) => [
            {
              group: [`../${other}`, `../${other}/*`, `@converters/${other}`, `@converters/${other}/*`],
              message: `Converters must stay isolated. Move shared utilities to src/shared/ instead of importing from "${other}".`,
            },
          ]),
      },
    ],
  },
}));

export default tseslint.config(
  {
    ignores: ['out/**', 'dist/**', 'dist-installer/**', 'node_modules/**', 'vendor/**', 'tests/fixtures/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/renderer/**/*.{ts,tsx}'],
    plugins: {
      'react-hooks': reactHooks,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@converters/*', '**/converters/*'],
              message: 'Renderer UI must never import converter internals directly; read capabilities via IPC registry.',
            },
          ],
        },
      ],
    },
  },
  ...converterIsolationRules,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'error',
    },
  }
);
