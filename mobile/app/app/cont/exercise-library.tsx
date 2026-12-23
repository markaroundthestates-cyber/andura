// ══ EXERCISE LIBRARY (RN port, route '/app/cont/exercise-library') ══════════
// RN twin of src/react/routes/screens/cont/ExerciseLibrary.tsx.
import { useMemo, useState } from 'react';
import { ScrollView, View, Text, TextInput } from 'react-native';
import { ChevronRight, ChevronDown, Ban, RotateCcw, Search } from 'lucide-react-native';
import { EXERCISE_METADATA } from '../../../../src/engine/exerciseLibrary.js';
import {
  removeMissingEquipmentExercise,
  getMissingEquipmentExercises,
} from '../../../../src/engine/schedule/scheduleAdapter.js';
import type { ExerciseMetadata } from '../../../../src/engine/exerciseSchema';
import { liftMatches, textMatches, toExerciseDisplay } from '../../../../src/react/lib/exerciseDisplay';
import { isEnabled } from '../../../../src/util/featureFlags.js';
import { excludeExercise } from '../../../../src/react/lib/excludeExercise';
import { goto } from '../../../lib/nav';
import { SubHeader } from '../../../components/SubHeader';
import { ExerciseMedia } from '../../../components/ExerciseMedia';
import { Card } from '../../../components/cont/fields';
import { PressScale } from '../../../components/Press';
import { withAlpha } from '../../../lib/tokens';
import { useTheme } from '../../../lib/theme';
import { t } from '../../../../src/i18n/index.js';

interface LibEntry {
  engineName: string;
  primary: string;
}

const LIBRARY = EXERCISE_METADATA as Record<string, ExerciseMetadata>;

const GROUP_ORDER: readonly string[] = [
  'piept', 'spate', 'umeri', 'biceps', 'triceps', 'antebrate',
  'picioare-quads', 'picioare-hamstrings', 'picioare-fesieri', 'fese', 'fesieri',
  'picioare-gambe', 'gambe', 'core', 'abdomen', 'oblici', 'trapezi',
  'corp-intreg', 'cardio',
];

function buildGroups(): Array<{ key: string; items: LibEntry[] }> {
  const byGroup = new Map<string, LibEntry[]>();
  for (const [engineName, meta] of Object.entries(LIBRARY)) {
    if (meta.status !== 'CORE_AUTO' && meta.status !== 'MANUAL') continue;
    const primary = meta.muscle_target_primary;
    const list = byGroup.get(primary) ?? [];
    list.push({ engineName, primary });
    byGroup.set(primary, list);
  }
  for (const list of byGroup.values()) {
    list.sort((a, b) => toExerciseDisplay(a.engineName).name.localeCompare(toExerciseDisplay(b.engineName).name));
  }
  const ordered: Array<{ key: string; items: LibEntry[] }> = [];
  const seen = new Set<string>();
  for (const key of GROUP_ORDER) {
    const items = byGroup.get(key);
    if (items && items.length > 0) {
      ordered.push({ key, items });
      seen.add(key);
    }
  }
  for (const [key, items] of byGroup) {
    if (!seen.has(key)) ordered.push({ key, items });
  }
  return ordered;
}

function muscleLabel(key: string): string {
  return t(`exerciseLibrary.muscle.${key}`);
}

function equipmentLabel(key: string | undefined): string {
  if (!key) return t('exerciseLibrary.detail.none');
  return t(`exerciseLibrary.equipment.${key}`);
}

export default function ExerciseLibrary({ embedded = false }: { embedded?: boolean } = {}): React.JSX.Element {
  const { colors } = useTheme();
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [missingList, setMissingList] = useState<string[]>(() => getMissingEquipmentExercises());

  const groups = useMemo(() => buildGroups(), []);
  const current = selectedGroup ? groups.find((g) => g.key === selectedGroup) ?? null : null;
  const [query, setQuery] = useState('');
  // The open group, or everything that matches the search.
  const searching = current === null && query.trim().length >= 2;
  const shown = searching
    ? { key: 'search', items: groups.flatMap((g) => g.items).filter((i) => liftMatches(i.engineName, query) || textMatches(muscleLabel(i.primary), query)) }
    : current;

  function handleBack(): void {
    if (selectedGroup) {
      setSelectedGroup(null);
      setExpanded(null);
    } else {
      goto('cont');
    }
  }

  const title = current ? muscleLabel(current.key) : t('exerciseLibrary.title');

  return (
    <View testID="exercise-library" style={{ flex: 1, backgroundColor: 'transparent' }}>
      {(!embedded || selectedGroup !== null) && (
        <SubHeader title={title} onBack={handleBack} testIdBack="exercise-library-back" />
      )}
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, gap: 12 }}>
        {current === null && isEnabled('library_search_v1') && (
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14 }}>
            <Search size={18} color={colors.ink3} />
            <TextInput
              testID="exercise-library-search"
              value={query}
              onChangeText={(q) => {
                setQuery(q);
                setExpanded(null);
              }}
              placeholder={t('exerciseLibrary.search')}
              placeholderTextColor={colors.ink3}
              accessibilityLabel={t('exerciseLibrary.search')}
              autoCorrect={false}
              returnKeyType="search"
              style={{ flex: 1, minHeight: 48, fontSize: 16, color: colors.ink }}
            />
          </Card>
        )}
        {shown === null ? (
          <>
            <Text className="font-mono uppercase" style={{ fontSize: 11, letterSpacing: 1.4, color: colors.ink3, marginBottom: 4 }}>
              {t('exerciseLibrary.groupsIntro')}
            </Text>
            {groups.length === 0 ? (
              <Text testID="exercise-library-empty" style={{ fontSize: 14, color: colors.ink2 }}>
                {t('exerciseLibrary.empty')}
              </Text>
            ) : (
              <Card style={{ overflow: 'hidden' }}>
                {groups.map((g, idx) => {
                  const isLast = idx === groups.length - 1;
                  return (
                    <PressScale
                      key={g.key}
                      testID={`exercise-library-group-${g.key}`}
                      accessibilityRole="button"
                      onPress={() => {
                        setSelectedGroup(g.key);
                        setExpanded(null);
                      }}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 12,
                        paddingHorizontal: 16,
                        paddingVertical: 14,
                        borderBottomWidth: isLast ? 0 : 1,
                        borderBottomColor: colors.line,
                      }}
                    >
                      <Text style={{ flex: 1, fontSize: 14, fontWeight: '600', color: colors.ink }}>
                        {muscleLabel(g.key)}
                      </Text>
                      <Text className="font-mono" style={{ fontSize: 12, color: colors.ink3 }}>
                        {g.items.length === 1
                          ? t('exerciseLibrary.exerciseCount_one', { count: g.items.length })
                          : t('exerciseLibrary.exerciseCount_other', { count: g.items.length })}
                      </Text>
                      <ChevronRight size={18} color={colors.ink3} />
                    </PressScale>
                  );
                })}
              </Card>
            )}
          </>
        ) : shown.items.length === 0 ? (
          <Text testID="exercise-library-search-empty" style={{ fontSize: 14, color: colors.ink2 }}>
            {t('exerciseLibrary.searchEmpty')}
          </Text>
        ) : (
          <View testID={`exercise-library-list-${shown.key}`} style={{ gap: 10 }}>
            {shown.items.map((item) => {
              const display = toExerciseDisplay(item.engineName);
              const meta = LIBRARY[item.engineName];
              const isOpen = expanded === item.engineName;
              const isExcluded = missingList.includes(item.engineName);
              const secondary = (meta?.muscle_target_secondary ?? []).map((m) => muscleLabel(m)).join(', ');
              return (
                <Card key={item.engineName} style={{ padding: 14 }}>
                  <PressScale
                    testID={`exercise-library-item-${item.engineName}`}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: isOpen }}
                    onPress={() => setExpanded(isOpen ? null : item.engineName)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}
                  >
                    <ExerciseMedia engineName={item.engineName} variant="thumbnail" />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={{ fontSize: 14, fontWeight: '600', color: isExcluded ? colors.ink3 : colors.ink }}>
                        {display.name}
                      </Text>
                      <Text style={{ fontSize: 12, color: isExcluded ? colors.emberInk : colors.ink3 }}>
                        {isExcluded ? t('exerciseLibrary.detail.excludedTag') : (display.sub ?? equipmentLabel(meta?.equipment_type))}
                      </Text>
                    </View>
                    {isOpen ? (
                      <ChevronDown size={18} color={colors.ink3} />
                    ) : (
                      <ChevronRight size={18} color={colors.ink3} />
                    )}
                  </PressScale>

                  {isOpen && (
                    <View
                      testID={`exercise-library-detail-${item.engineName}`}
                      style={{ marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.line, gap: 10 }}
                    >
                      <ExerciseMedia engineName={item.engineName} variant="card" />
                      {/* PWA detail grid: secondary muscles, equipment, tier. */}
                      <View style={{ gap: 6 }}>
                        {[
                          { label: t('exerciseLibrary.detail.secondary'), value: secondary || t('exerciseLibrary.detail.none') },
                          { label: t('exerciseLibrary.detail.equipment'), value: equipmentLabel(meta?.equipment_type) },
                          { label: t('exerciseLibrary.detail.tier'), value: t(`exerciseLibrary.tier.${meta?.tier ?? 2}`) },
                        ].map((row) => (
                          <View key={row.label} style={{ flexDirection: 'row', gap: 12 }}>
                            <Text className="font-mono uppercase" style={{ fontSize: 11, letterSpacing: 0.6, color: colors.ink3 }}>
                              {row.label}
                            </Text>
                            <Text style={{ flex: 1, fontSize: 12, color: colors.ink2 }}>{row.value}</Text>
                          </View>
                        ))}
                      </View>
                      <PressScale
                        testID={`exercise-library-cantdo-${item.engineName}`}
                        hitSlop={{ top: 6, bottom: 6 }}
                        accessibilityRole="button"
                        onPress={() => {
                          if (isExcluded) {
                            removeMissingEquipmentExercise(item.engineName);
                          } else {
                            excludeExercise(item.engineName, display.name, 'library', () => setMissingList(getMissingEquipmentExercises()));
                          }
                          setMissingList(getMissingEquipmentExercises());
                        }}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 8,
                          paddingVertical: 10,
                          paddingHorizontal: 14,
                          borderRadius: 12,
                          borderWidth: 1,
                          borderColor: isExcluded ? colors.brick : withAlpha(colors.accent.ember, 0.5),
                          backgroundColor: isExcluded ? withAlpha(colors.brick, 0.12) : withAlpha(colors.accent.ember, 0.1),
                        }}
                      >
                        {isExcluded ? (
                          <RotateCcw size={14} color={colors.brick} />
                        ) : (
                          <Ban size={14} color={colors.accent.ember} />
                        )}
                        <Text style={{ fontSize: 13, fontWeight: '600', color: isExcluded ? colors.brick : colors.emberInk }}>
                          {t(isExcluded ? 'exerciseLibrary.detail.canDoAgain' : 'exerciseLibrary.detail.cantDo')}
                        </Text>
                      </PressScale>
                    </View>
                  )}
                </Card>
              );
            })}
          </View>
        )}
      </ScrollView>
    </View>
  );
}
