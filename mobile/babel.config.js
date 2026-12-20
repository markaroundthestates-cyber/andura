// Babel — Expo SDK 52 + NativeWind v4 + Reanimated 3.
//
// - `babel-preset-expo` with `jsxImportSource: 'nativewind'` rewrites JSX so
//   `className` props flow through NativeWind's styled runtime.
// - NativeWind's CSS-interop transform (its babel-plugin) + the JSX import-source
//   rewrite are added INLINE below instead of via the `nativewind/babel` preset.
//   Reason: nativewind@4.2.4 ships react-native-css-interop@0.2.4 whose
//   `babel.js` unconditionally adds `react-native-worklets/plugin` — a package
//   that only exists for Reanimated 4. On the Expo-pinned Reanimated 3.16
//   (which bundles its own worklet runtime) that module is absent, so the
//   stock preset crashes Metro ("Cannot find module 'react-native-worklets/
//   plugin'"). We replicate the preset's two real plugins and skip the
//   Reanimated-4-only one.
// - `react-native-reanimated/plugin` MUST be last (Reanimated requirement);
//   NativeWind v4 depends on Reanimated for its animation interop.
function transformImportMetaEnv({ template }) {
  const buildEnv = template.expression(`({
    PROD: !(typeof __DEV__ !== 'undefined' && __DEV__),
    DEV: Boolean(typeof __DEV__ !== 'undefined' && __DEV__),
    MODE: (typeof __DEV__ !== 'undefined' && __DEV__) ? 'development' : 'production',
    VITE_FIREBASE_API_KEY: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
    VITE_FIREBASE_RTDB_URL: process.env.EXPO_PUBLIC_FIREBASE_RTDB_URL,
    VITE_FIREBASE_PROJECT_ID: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
    VITE_FIREBASE_MESSAGING_SENDER_ID: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    VITE_FIREBASE_APP_ID: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
    VITE_FIREBASE_VAPID_KEY: process.env.EXPO_PUBLIC_FIREBASE_VAPID_KEY,
    VITE_GOOGLE_OAUTH_CLIENT_ID: process.env.EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID,
    VITE_SENTRY_DSN: process.env.EXPO_PUBLIC_SENTRY_DSN,
  })`, { placeholderPattern: false });
  const buildMeta = template.expression(`({
    env: {
      PROD: !(typeof __DEV__ !== 'undefined' && __DEV__),
      DEV: Boolean(typeof __DEV__ !== 'undefined' && __DEV__),
      MODE: (typeof __DEV__ !== 'undefined' && __DEV__) ? 'development' : 'production',
      VITE_FIREBASE_API_KEY: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
      VITE_FIREBASE_RTDB_URL: process.env.EXPO_PUBLIC_FIREBASE_RTDB_URL,
      VITE_FIREBASE_PROJECT_ID: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
      VITE_FIREBASE_MESSAGING_SENDER_ID: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
      VITE_FIREBASE_APP_ID: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
      VITE_FIREBASE_VAPID_KEY: process.env.EXPO_PUBLIC_FIREBASE_VAPID_KEY,
      VITE_GOOGLE_OAUTH_CLIENT_ID: process.env.EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID,
      VITE_SENTRY_DSN: process.env.EXPO_PUBLIC_SENTRY_DSN,
    },
  })`, { placeholderPattern: false });
  return {
    visitor: {
      MetaProperty(path) {
        if (path.node.meta.name === 'import' && path.node.property.name === 'meta') {
          path.replaceWith(buildMeta());
        }
      },
    },
  };
}

module.exports = function (api) {
  api.cache(true);
  return {
    presets: [['babel-preset-expo', { jsxImportSource: 'nativewind' }]],
    plugins: [
      transformImportMetaEnv,
      require('react-native-css-interop/dist/babel-plugin').default,
      [
        '@babel/plugin-transform-react-jsx',
        { runtime: 'automatic', importSource: 'react-native-css-interop' },
      ],
      'react-native-reanimated/plugin',
    ],
  };
};
