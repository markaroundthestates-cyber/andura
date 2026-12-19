// ══ Native file save / pick (export, debug log, history import) ════════════
// The PWA downloads a Blob or reads an <input type=file>; the APK writes the file to
// its cache and hands it to the share sheet (Drive, mail, Files...), and picks files
// with the system document picker. A file has no size limit, unlike sharing the JSON
// as text (the Android share intent broke above ~0.5 MB).
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';

/** Write `content` to a cache file named `filename` and open the share sheet on it. */
export async function shareTextFile(filename: string, content: string, mimeType: string): Promise<void> {
  const dir = FileSystem.cacheDirectory;
  if (!dir) throw new Error('no-cache-dir');
  const uri = `${dir}${filename.replace(/[^\w.-]/g, '_')}`;
  await FileSystem.writeAsStringAsync(uri, content, { encoding: FileSystem.EncodingType.UTF8 });
  if (!(await Sharing.isAvailableAsync())) throw new Error('share-unavailable');
  await Sharing.shareAsync(uri, { mimeType, dialogTitle: filename });
}

/** Let the user pick one or more files; their text, in pick order ([] if cancelled). */
export async function pickTextFiles(types: string[]): Promise<string[]> {
  const res = await DocumentPicker.getDocumentAsync({ type: types, multiple: true, copyToCacheDirectory: true });
  if (res.canceled || !res.assets?.length) return [];
  return Promise.all(
    res.assets.map((a) => FileSystem.readAsStringAsync(a.uri, { encoding: FileSystem.EncodingType.UTF8 })),
  );
}
