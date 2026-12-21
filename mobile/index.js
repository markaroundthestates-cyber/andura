// JS entry. Polyfills first (shared src/ modules expect localStorage), then the
// crash log (so an error from here on is kept), then the background Health Connect
// task so a headless launch by Android's job scheduler finds it defined, then the
// expo-router app.
import './lib/nativePolyfills';
import { installCrashLog } from './lib/crashLog';
import './lib/backgroundHealth';
import 'expo-router/entry';

installCrashLog();
