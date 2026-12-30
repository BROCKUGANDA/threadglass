// THREADGLASS no longer ships Firestore security rules, so the Firebase
// security-rules ESLint plugin was removed. This config keeps global ignores;
// TypeScript correctness is enforced by `npm run lint` (tsc --noEmit).
export default [
  {
    ignores: [
      'dist/**/*',
      'node_modules/**/*',
      'video/**/node_modules/**',
      '.sisyphus/**',
      '.playwright-mcp/**',
    ],
  },
];
