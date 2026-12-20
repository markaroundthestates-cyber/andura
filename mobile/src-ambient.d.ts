// Ambient declarations for web-only dynamic imports & window flags referenced by
// shared `../src/react/lib/*` modules when typechecking inside `mobile/`.
interface Window {
  _suppressFirebaseSync?: boolean;
}

declare module 'firebase/app';
declare module 'firebase/messaging';
