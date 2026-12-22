// ══ APARATE LIPSA (RN port, route '/app/antrenor/aparate-lipsa') ══════════
// RN twin of src/react/routes/screens/antrenor/AparateLipsa.tsx. Permanent
// missing-equipment picker (home gym / sala mica) — distinct from EquipmentSwap
// (temporarily busy). The selection persists durably via
// scheduleAdapter.saveMissingEquipment (kv-backed wv2-missing-equipment) so
// getDailyWorkout filters/substitutes exercises needing absent equipment on the
// next composition. ALL store/engine logic kept 1:1: hydrate from
// getMissingEquipment, origin-aware save (from:'workout' → workout-preview with
// the just-selected items mapped to coarse types via translateMissingToCoarse;
// else → Cont). Web read location.state.from → RN reads the `from` param. The
// 11 EQUIPMENT_ITEMS keep the Slice 1.7 LOCKED naming order (+ Smith, web parity).
// Below the checklist, the PWA's per-EXERCISE memory: "+ Adauga exercitiu" (a
// typeahead over the CORE_AUTO library by display name) and the list of exercises
// already excluded (written by the in-session "Aparat lipsa" confirm) with
// "Scoate" to make one available again. testIDs kept (aparate-lipsa / -back /
// aparate-save + per-item testID, equip-missing-* as on the web).

import { useMemo, useRef, useState } from 'react';
import { View, Text, ScrollView, TextInput } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Check, Plus, X } from 'lucide-react-native';
import { gotoPath } from '../../../lib/nav';
import { SubHeader } from '../../../components/SubHeader';
import { PressScale } from '../../../components/Press';
import { PulseButton } from '../../../components/pulse/PulseButton';
import {
  getMissingEquipment,
  saveMissingEquipment,
  getMissingEquipmentExercises,
  removeMissingEquipmentExercise,
} from '../../../../src/engine/schedule/scheduleAdapter.js';
import { EXERCISE_METADATA } from '../../../../src/engine/exerciseLibrary.js';
import { translateMissingToCoarse } from '../../../../src/engine/equipmentMap.js';
import { liftMatches, toExerciseDisplay } from '../../../../src/react/lib/exerciseDisplay';
import { excludeExercise, exclusionNotes } from '../../../../src/react/lib/excludeExercise';
import { useTheme } from '../../../lib/theme';
import { radius, withAlpha } from '../../../lib/tokens';
import { t } from '../../../../src/i18n/index.js';

interface EquipmentItem {
  id: string;
}

// Slice 1.7 LOCKED naming order verbatim. Labels flow through i18n.
const EQUIPMENT_ITEMS: readonly EquipmentItem[] = [
  { id: 'banca-inclinata' },
  { id: 'banca-plana' },
  { id: 'bara-halterelor' },
  { id: 'gantere' },
  { id: 'aparat-cablu' },
  { id: 'power-rack' },
  { id: 'smith' },
  { id: 'leg-press' },
  { id: 'aparat-extensii' },
  { id: 'aparat-tractiuni' },
  { id: 'banda-elastica' },
];

interface AddOption {
  engineName: string;
  display: string;
}

// The library by display name (the Biblioteca's CORE_AUTO set), sorted. Built on
// the first search, not on mount: ~650 names are wasted work on the A13 for a user
// who only ticks the checklist.
function buildAddOptions(): AddOption[] {
  const out: AddOption[] = [];
  for (const [engineName, meta] of Object.entries(EXERCISE_METADATA)) {
    if ((meta as { status?: string }).status !== 'CORE_AUTO') continue;
    out.push({ engineName, display: toExerciseDisplay(engineName).name });
  }
  out.sort((a, b) => a.display.localeCompare(b.display));
  return out;
}

export default function AparateLipsa({ embedded = false }: { embedded?: boolean } = {}): React.JSX.Element {
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ from?: string }>();
  // Origin discriminator: workout flow (CevaNuMerge) passes from:'workout' →
  // save returns to workout-preview for immediate session adapt. Cont/settings
  // entry passes nothing → save returns to Cont.
  const from = params.from;
  // Hydrate from persistence — the previous selection survives reload.
  const [opened] = useState(() => getMissingEquipment());
  const [missing, setMissing] = useState<Set<string>>(() => new Set(opened));

  // Per-EXERCISE equipment-missing memory (EN canonical names). A remembered
  // exercise stays out of future sessions until removed here (= got the machine).
  const [missingExercises, setMissingExercises] = useState<readonly string[]>(() => getMissingEquipmentExercises());

  const notes = exclusionNotes();

  function removeExercise(engineName: string): void {
    setMissingExercises(removeMissingEquipmentExercise(engineName));
  }

  // Proactive add: typeahead on the display name, capped at 8 matches, nothing for
  // an empty query; an exercise already remembered is not offered again.
  const [addQuery, setAddQuery] = useState('');
  const addOptionsRef = useRef<AddOption[] | null>(null);
  const addMatches = useMemo<readonly AddOption[]>(() => {
    const q = addQuery.trim().toLowerCase();
    if (q.length === 0) return [];
    addOptionsRef.current ??= buildAddOptions();
    const already = new Set(missingExercises);
    return addOptionsRef.current
      .filter((o) => !already.has(o.engineName) && liftMatches(o.engineName, q))
      .slice(0, 8);
  }, [addQuery, missingExercises]);

  function addExercise(engineName: string): void {
    setMissingExercises(excludeExercise(engineName, toExerciseDisplay(engineName).name, 'equipment',
      () => setMissingExercises(getMissingEquipmentExercises())));
    setAddQuery('');
  }

  function toggle(itemId: string): void {
    setMissing((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  }

  function handleSave(): void {
    // Persist durable — getDailyWorkout consumes wv2-missing-equipment at the
    // next composition (excludes/substitutes the affected exercises).
    saveMissingEquipment(opened, missing);
    if (from === 'workout') {
      // Immediate hand-off. WorkoutPreview consumes equipmentContext.
      // busyCoarseTypes — map the just-selected picker IDs to their coarse
      // equipment_type(s) so the preview re-skins the affected rows NOW.
      router.push({
        pathname: gotoPath('workout-preview'),
        params: {
          equipmentContext: JSON.stringify({
            busyCoarseTypes: translateMissingToCoarse(Array.from(missing)),
          }),
        },
      } as never);
    } else {
      router.push(gotoPath('cont') as never);
    }
  }

  function handleBack(): void {
    router.back();
  }

  const rowStyle = {
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface.base,
  } as const;

  return (
    <View testID="aparate-lipsa" style={{ flex: 1, backgroundColor: 'transparent' }}>
      {!embedded && <SubHeader title={t('aparatLipsa.subHeaderTitle')} onBack={handleBack} testIdBack="aparate-lipsa-back" />}
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: 20, paddingBottom: 36 }}
        keyboardShouldPersistTaps="handled"
      >
        <Text className="font-display" style={{ fontSize: 16, color: colors.ink2, marginBottom: 12 }}>
          {t('aparatLipsa.introPre')}
          <Text className="font-display font-bold" style={{ color: colors.ink }}>{t('aparatLipsa.introBold')}</Text>
          {t('aparatLipsa.introPost')}
        </Text>
        <Text style={{ fontSize: 14, color: colors.ink3, marginBottom: 20 }}>{t('aparatLipsa.intro2')}</Text>

        <View style={{ gap: 8, marginBottom: 24 }}>
          {EQUIPMENT_ITEMS.map((item) => {
            const selected = missing.has(item.id);
            const label = t(`equipmentList.items.${item.id}`);
            return (
              <PressScale
                key={item.id}
                testID={`aparate-lipsa-item-${item.id}`}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: selected }}
                accessibilityLabel={label}
                onPress={() => toggle(item.id)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  padding: 14,
                  borderRadius: radius.sm,
                  borderWidth: 1,
                  backgroundColor: selected ? withAlpha(colors.brick, 0.16) : colors.surface.base,
                  borderColor: selected ? colors.brick : colors.line,
                }}
              >
                <View
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 7,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: selected ? colors.brick : 'transparent',
                    borderWidth: selected ? 0 : 1,
                    borderColor: colors.lineStrong,
                  }}
                >
                  {selected && <Check size={15} color={colors.onBrick} strokeWidth={3} />}
                </View>
                <Text className="font-sans font-semibold" style={{ fontSize: 14, color: selected ? colors.ink : colors.ink2 }}>
                  {label}
                </Text>
              </PressScale>
            );
          })}
        </View>

        <Text className="font-serif" style={{ fontSize: 14, fontStyle: 'italic', lineHeight: 22, color: colors.ink3, marginBottom: 24 }}>
          {t('aparatLipsa.learnNote')}
        </Text>

        <View testID="equip-missing-add" style={{ marginBottom: 24 }}>
          <Text style={{ fontSize: 14, fontWeight: '700', color: colors.ink, marginBottom: 4 }}>{t('aparatLipsa.addTitle')}</Text>
          <Text style={{ fontSize: 14, color: colors.ink3, marginBottom: 12 }}>{t('aparatLipsa.addIntro')}</Text>
          <View style={{ justifyContent: 'center' }}>
            <TextInput
              testID="equip-missing-add-input"
              value={addQuery}
              onChangeText={setAddQuery}
              placeholder={t('aparatLipsa.addPlaceholder')}
              placeholderTextColor={colors.ink3}
              accessibilityLabel={t('aparatLipsa.addTitle')}
              autoCorrect={false}
              style={[rowStyle, { paddingLeft: 36, paddingRight: 12, paddingVertical: 12, color: colors.ink, fontSize: 14 }]}
            />
            <View pointerEvents="none" style={{ position: 'absolute', left: 12 }}>
              <Plus size={16} color={colors.ink3} />
            </View>
          </View>
          {addMatches.length > 0 && (
            <View testID="equip-missing-add-results" style={{ marginTop: 8, gap: 4 }}>
              {addMatches.map((o) => (
                <PressScale
                  key={o.engineName}
                  testID={`equip-missing-add-option-${o.engineName}`}
                  accessibilityRole="button"
                  onPress={() => addExercise(o.engineName)}
                  style={[rowStyle, { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12 }]}
                >
                  <Plus size={16} color={colors.brick} />
                  <Text numberOfLines={1} className="font-sans font-semibold" style={{ flex: 1, fontSize: 14, color: colors.ink2 }}>
                    {o.display}
                  </Text>
                </PressScale>
              ))}
            </View>
          )}
        </View>

        {missingExercises.length > 0 && (
          <View testID="equip-missing-exercises" style={{ marginBottom: 24 }}>
            <Text style={{ fontSize: 14, fontWeight: '700', color: colors.ink, marginBottom: 4 }}>{t('aparatLipsa.exercisesTitle')}</Text>
            <Text style={{ fontSize: 14, color: colors.ink3, marginBottom: 12 }}>{t('aparatLipsa.exercisesIntro')}</Text>
            <View style={{ gap: 8 }}>
              {missingExercises.map((engineName) => {
                const name = toExerciseDisplay(engineName).name;
                return (
                  <View
                    key={engineName}
                    testID={`equip-missing-row-${engineName}`}
                    style={[rowStyle, { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6, paddingLeft: 14, paddingRight: 4 }]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text numberOfLines={1} className="font-sans font-semibold" style={{ fontSize: 14, color: colors.ink2 }}>
                        {name}
                      </Text>
                      {notes[engineName] && (
                        <Text testID={`equip-missing-note-${engineName}`} style={{ fontSize: 12, color: colors.ink3 }}>
                          {notes[engineName]}
                        </Text>
                      )}
                    </View>
                    <PressScale
                      testID={`equip-missing-remove-${engineName}`}
                      hitSlop={{ top: 6, bottom: 6 }}
                      accessibilityRole="button"
                      accessibilityLabel={t('aparatLipsa.exerciseRemoveAria', { name })}
                      onPress={() => removeExercise(engineName)}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, minHeight: 36 }}
                    >
                      <X size={16} color={colors.brick} />
                      <Text style={{ fontSize: 12, fontWeight: '600', color: colors.brick }}>{t('aparatLipsa.exerciseRemoveCta')}</Text>
                    </PressScale>
                  </View>
                );
              })}
            </View>
          </View>
        )}

        <PulseButton
          testID="aparate-save"
          label={t('aparatLipsa.saveCta')}
          onPress={handleSave}
        />
      </ScrollView>
    </View>
  );
}
