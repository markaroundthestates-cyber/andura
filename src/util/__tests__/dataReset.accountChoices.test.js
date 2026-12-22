// Language and character theme: a reset by the same user keeps them, a sign-out or another
// account takes them off the phone.
import { describe, it, expect, beforeEach } from 'vitest';
import { clearUserDataKeys, wipeUserDataOnLogout, enforceDataOwner } from '../dataReset.js';
import { ACCOUNT_CHOICE_KEYS, PRESERVE_ON_RESET_KEYS } from '../dataRegistry.js';
import { setLocale, getCurrentLocale } from '../../i18n/index.js';
import { DB } from '../../db.js';

const left = () => [...ACCOUNT_CHOICE_KEYS, 'sf.locale'].filter((k) => localStorage.getItem(k) !== null);

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('data-owner-uid', 'uid-a');
  setLocale('ro');
  DB.set('andura-skin', { id: 'toji', mode: 'full' });
  localStorage.setItem('sync-lww-ts', JSON.stringify({ 'app-locale': 5, 'andura-skin': 6, 'bf-override': 7 }));
});

describe('account choices on a wipe', () => {
  it('a reset keeps every one of them, with its write time and no other', () => {
    for (const k of ACCOUNT_CHOICE_KEYS) expect(PRESERVE_ON_RESET_KEYS).toContain(k);
    clearUserDataKeys();
    expect(left()).toHaveLength(3);
    expect(DB.get('sync-lww-ts')).toEqual({ 'app-locale': 5, 'andura-skin': 6 });
  });

  it('a sign-out takes them off, and the screen goes back to the phone language', async () => {
    await wipeUserDataOnLogout();
    expect(left()).toEqual([]);
    expect(localStorage.getItem('sync-lww-ts')).toBeNull();
    expect(getCurrentLocale()).toBe('en');
  });

  it('another account takes them off, the same one does not', async () => {
    await enforceDataOwner('uid-a');
    expect(left()).toHaveLength(3);
    await enforceDataOwner('uid-b');
    expect(left()).toEqual([]);
    expect(getCurrentLocale()).toBe('en');
  });
});
