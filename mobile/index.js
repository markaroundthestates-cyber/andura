// JS entry. Polyfills first (shared src/ modules expect localStorage), then the
// background Health Connect task so a headless launch by Android's job scheduler
// finds it defined, then the expo-router app.
import './lib/nativePolyfills';
import './lib/backgroundHealth';
import 'expo-router/entry';
