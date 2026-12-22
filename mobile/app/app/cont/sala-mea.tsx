// ══ SALA MEA (RN port, route '/app/cont/sala-mea') ═════════════════════════
// RN twin of src/react/routes/screens/cont/SalaMea.tsx.
import { useMemo, useState } from 'react';
import { ScrollView, View, Text, TextInput } from 'react-native';
import { Plus, Trash2, Building2, X, Check, ChevronDown } from 'lucide-react-native';
import { goto } from '../../../lib/nav';
import { SubHeader } from '../../../components/SubHeader';
import { Card } from '../../../components/cont/fields';
import { PulseButton } from '../../../components/pulse/PulseButton';
import { PressScale } from '../../../components/Press';
import {
  getGymsState,
  setActiveGym,
  upsertGym,
  setGymStack,
  removeGym,
  setGymEquivalent,
  setGymLabel,
  GYM_LABEL_MAX,
} from '../../../../src/engine/dp/gymProfile.js';
import { DB } from '../../../../src/db.js';
import { libraryDisplay, toExerciseDisplay } from '../../../../src/react/lib/exerciseDisplay';
import { withAlpha } from '../../../lib/tokens';
import { useTheme } from '../../../lib/theme';
import { t } from '../../../../src/i18n/index.js';

const STATIONS = [
  'dumbbell',
  'bailib_stack',
  'matrix_cable',
  'machine_plates',
  'pec_deck',
  'leg_extension',
  'leg_curl',
  'leg_machine',
] as const;

function parseSteps(text: string): number[] {
  return String(text)
    .split(/[\s,;]+/)
    .map((s) => Number(s.replace(',', '.')))
    .filter((n) => Number.isFinite(n) && n > 0);
}

export default function SalaMea(): React.JSX.Element {
  const { colors } = useTheme();
  const [gymsState, setGymsState] = useState(() => getGymsState());
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const refresh = (): void => setGymsState(getGymsState());
  const gyms = Object.values(gymsState.gyms);
  const activeId = gymsState.activeId;
  const active = activeId ? gymsState.gyms[activeId] : null;
  const stations = STATIONS.filter((st) => st !== 'leg_machine' || active?.stacks?.[st]);

  function handleAdd(): void {
    const name = newName.trim();
    if (!name) {
      setAdding(false);
      setNewName('');
      return;
    }
    const id = `gym_${Date.now()}`;
    upsertGym({ id, name, stacks: {} });
    setActiveGym(id);
    setAdding(false);
    setNewName('');
    setDrafts({});
    refresh();
  }

  function stackText(key: string): string {
    if (key in drafts) return drafts[key]!;
    const s = active?.stacks?.[key];
    return Array.isArray(s) ? s.join(', ') : '';
  }

  // "Same machine" (PWA): only exercises he has actually LOGGED with a load are
  // offered; declaring two as one machine folds their history in the engine.
  const loggedNames = useMemo(() => {
    const logs = (DB.get('logs') as Array<{ ex?: string; w?: number }> | null) ?? [];
    const names = new Set<string>();
    for (const l of logs) if (l?.ex && l.w) names.add(l.ex);
    return [...names].sort();
  }, []);
  const [openEq, setOpenEq] = useState<string | null>(null);
  function handleSetEquivalent(from: string, to: string): void {
    if (!activeId) return;
    setGymEquivalent(activeId, from, to);
    setOpenEq(null);
    refresh();
  }

  function commitLabel(name: string, value: string): void {
    if (!activeId || value.trim() === (active?.labels?.[name] ?? '')) return;
    setGymLabel(activeId, name, value);
    refresh();
  }

  function commitStack(key: string): void {
    if (!activeId || !(key in drafts)) return;
    setGymStack(activeId, key, parseSteps(drafts[key]!));
    setDrafts((d) => {
      const next = { ...d };
      delete next[key];
      return next;
    });
    refresh();
  }

  const inputStyle = {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface.well,
    color: colors.ink,
    fontSize: 14,
  } as const;

  return (
    <View testID="sala-mea" style={{ flex: 1, backgroundColor: 'transparent' }}>
      <SubHeader title={t('gymProfile.title')} onBack={() => goto('cont')} testIdBack="sala-mea-back" />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }} keyboardShouldPersistTaps="handled">
        <Text style={{ fontSize: 14, color: colors.ink2, lineHeight: 20 }}>
          {t('gymProfile.intro')}
        </Text>

        {gyms.length === 0 && !adding && (
          <Card testID="sala-mea-empty" style={{ padding: 20, alignItems: 'center' }}>
            <Text style={{ fontSize: 14, color: colors.ink3, textAlign: 'center' }}>
              {t('gymProfile.empty')}
            </Text>
          </Card>
        )}

        {gyms.length > 0 && (
          <Card style={{ overflow: 'hidden' }}>
            {gyms.map((g, i) => {
              const isActive = g.id === activeId;
              return (
                <View
                  key={g.id}
                  testID={`sala-mea-gym-${g.id}`}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                    paddingHorizontal: 16,
                    paddingVertical: 14,
                    backgroundColor: isActive ? withAlpha(colors.brick, 0.08) : 'transparent',
                    borderBottomWidth: i === gyms.length - 1 ? 0 : 1,
                    borderBottomColor: colors.line,
                  }}
                >
                  <View
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: 11,
                      borderWidth: 1,
                      borderColor: isActive ? withAlpha(colors.brick, 0.5) : colors.line,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Building2 size={18} color={isActive ? colors.brick : colors.ink3} />
                  </View>
                  <PressScale
                    testID={`sala-mea-gym-${g.id}-select`}
                    hitSlop={{ top: 6, bottom: 6 }}
                    accessibilityState={{ selected: isActive }}
                    onPress={() => {
                      setActiveGym(g.id);
                      setDrafts({});
                      refresh();
                    }}
                    style={{ flex: 1 }}
                  >
                    <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: '600', color: colors.ink }}>
                      {g.name}
                    </Text>
                    <Text
                      className={isActive ? 'font-mono uppercase' : undefined}
                      style={{
                        fontSize: isActive ? 10.5 : 12,
                        letterSpacing: isActive ? 1.1 : 0,
                        color: isActive ? colors.brick : colors.ink3,
                        marginTop: 2,
                      }}
                    >
                      {isActive ? t('gymProfile.activeBadge') : t('gymProfile.setActive')}
                    </Text>
                  </PressScale>
                  {confirmDeleteId === g.id ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <PressScale
                        testID={`sala-mea-gym-${g.id}-delete-yes`}
                        hitSlop={{ top: 10, bottom: 10, left: 4, right: 4 }}
                        onPress={() => {
                          removeGym(g.id);
                          setConfirmDeleteId(null);
                          setDrafts({});
                          refresh();
                        }}
                        style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: colors.accent.ember }}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '600', color: colors.emberInk }}>{t('gymProfile.delete')}</Text>
                      </PressScale>
                      <PressScale
                        testID={`sala-mea-gym-${g.id}-delete-no`}
                        hitSlop={{ top: 11, bottom: 11, left: 4, right: 4 }}
                        accessibilityLabel={t('gymProfile.cancel')}
                        onPress={() => setConfirmDeleteId(null)}
                        style={{ paddingHorizontal: 8, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: colors.line }}
                      >
                        <X size={14} color={colors.ink3} />
                      </PressScale>
                    </View>
                  ) : (
                    <PressScale
                      testID={`sala-mea-gym-${g.id}-delete`}
                      hitSlop={8}
                      accessibilityLabel={`${t('gymProfile.delete')}: ${g.name}`}
                      onPress={() => setConfirmDeleteId(g.id)}
                      style={{ width: 32, height: 32, borderRadius: 8, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' }}
                    >
                      <Trash2 size={14} color={colors.ink3} />
                    </PressScale>
                  )}
                </View>
              );
            })}
          </Card>
        )}

        {adding ? (
          <Card testID="sala-mea-add-form" style={{ padding: 16, gap: 12 }}>
            <TextInput
              testID="sala-mea-new-name"
              accessibilityLabel={t('gymProfile.namePlaceholder')}
              value={newName}
              onChangeText={setNewName}
              onSubmitEditing={handleAdd}
              returnKeyType="done"
              autoFocus
              placeholder={t('gymProfile.namePlaceholder')}
              placeholderTextColor={colors.ink3}
              style={inputStyle}
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <PulseButton
                compact
                testID="sala-mea-save-new"
                label={t('gymProfile.save')}
                icon={<Check size={16} color={colors.onAccent} />}
                onPress={handleAdd}
                style={{ flex: 1 }}
              />
              <PressScale
                testID="sala-mea-add-cancel"
                onPress={() => {
                  setAdding(false);
                  setNewName('');
                }}
                style={{ paddingHorizontal: 16, justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: colors.line }}
              >
                <Text style={{ fontSize: 13, color: colors.ink2 }}>{t('gymProfile.cancel')}</Text>
              </PressScale>
            </View>
          </Card>
        ) : (
          <PulseButton
            testID="sala-mea-add"
            label={t('gymProfile.addGym')}
            icon={<Plus size={16} color={colors.onAccent} />}
            onPress={() => setAdding(true)}
          />
        )}

        {active && (
          <View testID="sala-mea-stacks" style={{ gap: 8 }}>
            <Text className="font-mono uppercase" style={{ fontSize: 11, letterSpacing: 1.5, color: colors.ink3, paddingHorizontal: 4 }}>
              {`${t('gymProfile.stacksTitle')} · ${active.name}`}
            </Text>
            <Text style={{ fontSize: 12, lineHeight: 18, color: colors.ink3, paddingHorizontal: 4 }}>
              {t('gymProfile.stacksHint')}
            </Text>
            <Card style={{ paddingHorizontal: 16, paddingVertical: 4 }}>
              {stations.map((st, i) => {
                const s = active.stacks?.[st];
                const count = Array.isArray(s) ? s.length : 0;
                return (
                  <View
                    key={st}
                    style={{
                      gap: 6,
                      paddingVertical: 12,
                      borderBottomWidth: i === stations.length - 1 ? 0 : 1,
                      borderBottomColor: colors.line,
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <Text style={{ flexShrink: 1, fontSize: 14, fontWeight: '600', color: colors.ink }}>
                        {t(`gymProfile.stations.${st}`)}
                      </Text>
                      <Text style={{ fontSize: 11, color: colors.ink3 }}>
                        {count > 0 ? t('gymProfile.rungsCount', { n: count }) : t('gymProfile.usingDefault')}
                      </Text>
                    </View>
                    <TextInput
                      testID={`sala-mea-stack-${st}`}
                      accessibilityLabel={t(`gymProfile.stations.${st}`)}
                      value={stackText(st)}
                      onChangeText={(val) => setDrafts((d) => ({ ...d, [st]: val }))}
                      onBlur={() => commitStack(st)}
                      onSubmitEditing={() => commitStack(st)}
                      keyboardType="numbers-and-punctuation"
                      placeholder="4.5, 11, 18, 25, ..."
                      placeholderTextColor={colors.ink3}
                      style={[inputStyle, { fontFamily: 'SpaceMono', height: 44 }]} // Android measures a long value as if it wrapped
                    />
                  </View>
                );
              })}
            </Card>
          </View>
        )}
        {active && loggedNames.length > 0 && (
          <View testID="sala-mea-names" style={{ gap: 8 }}>
            <Text className="font-mono uppercase" style={{ fontSize: 11, letterSpacing: 1.5, color: colors.ink3, paddingHorizontal: 4 }}>
              {t('gymProfile.machineNamesTitle')}
            </Text>
            <Text style={{ fontSize: 12, lineHeight: 18, color: colors.ink3, paddingHorizontal: 4 }}>
              {t('gymProfile.machineNamesHint')}
            </Text>
            <Card style={{ paddingHorizontal: 16, paddingVertical: 4 }}>
              {loggedNames.map((name) => {
                const usual = libraryDisplay(name).name;
                return (
                  <View key={name} style={{ paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.line }}>
                    <Text style={{ fontSize: 14, fontWeight: '600', color: colors.ink, marginBottom: 6 }}>{usual}</Text>
                    <TextInput
                      key={`${activeId}-${active.labels?.[name] ?? ''}`}
                      testID={`sala-mea-name-${name}`}
                      defaultValue={active.labels?.[name] ?? ''}
                      maxLength={GYM_LABEL_MAX}
                      placeholder={usual}
                      placeholderTextColor={colors.ink3}
                      returnKeyType="done"
                      onEndEditing={(e) => commitLabel(name, e.nativeEvent.text)}
                      accessibilityLabel={t('gymProfile.machineNameAria', { exercise: usual })}
                      style={[inputStyle, { height: 44 }]}
                    />
                  </View>
                );
              })}
            </Card>
          </View>
        )}
        {active && loggedNames.length > 1 && (
          <View testID="sala-mea-equivalents" style={{ gap: 8 }}>
            <Text className="font-mono uppercase" style={{ fontSize: 11, letterSpacing: 1.5, color: colors.ink3, paddingHorizontal: 4 }}>
              {t('gymProfile.sameMachineTitle')}
            </Text>
            <Text style={{ fontSize: 12, lineHeight: 18, color: colors.ink3, paddingHorizontal: 4 }}>
              {t('gymProfile.sameMachineHint')}
            </Text>
            <Card style={{ paddingHorizontal: 16, paddingVertical: 4 }}>
              {loggedNames.map((name) => {
                const mappedTo = active.equivalents?.[name] ?? '';
                const isTarget = Object.values(active.equivalents ?? {}).includes(name);
                if (isTarget) return null;
                const displayName = toExerciseDisplay(name).name;
                const open = openEq === name;
                const options = loggedNames.filter((o) => o !== name && !active.equivalents?.[o]);
                return (
                  <View key={name} testID={`sala-mea-eq-${name}`} style={{ paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.line }}>
                    <Text style={{ fontSize: 14, fontWeight: '600', color: colors.ink, marginBottom: 6 }}>{displayName}</Text>
                    {/* RN has no <select>: the current choice opens an inline option list. */}
                    <PressScale
                      testID={`sala-mea-eq-${name}-select`}
                      accessibilityRole="button"
                      accessibilityLabel={t('gymProfile.sameMachineAria', { exercise: displayName })}
                      accessibilityState={{ expanded: open }}
                      onPress={() => setOpenEq(open ? null : name)}
                      style={[inputStyle, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]}
                    >
                      <Text numberOfLines={1} style={{ flex: 1, fontSize: 14, color: mappedTo ? colors.ink : colors.ink3 }}>
                        {mappedTo ? toExerciseDisplay(mappedTo).name : t('gymProfile.sameMachineNone')}
                      </Text>
                      <ChevronDown size={16} color={colors.ink3} style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }} />
                    </PressScale>
                    {open && (
                      <View style={{ marginTop: 6, gap: 2 }}>
                        {[{ value: '', label: t('gymProfile.sameMachineNone') }, ...options.map((o) => ({ value: o, label: toExerciseDisplay(o).name }))].map((opt) => {
                          const selected = opt.value === mappedTo;
                          return (
                            <PressScale
                              key={opt.value || '__none'}
                              testID={`sala-mea-eq-${name}-opt-${opt.value || 'none'}`}
                              accessibilityRole="radio"
                              accessibilityState={{ selected }}
                              onPress={() => handleSetEquivalent(name, opt.value)}
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: 8,
                                paddingHorizontal: 12,
                                paddingVertical: 10,
                                borderRadius: 10,
                                backgroundColor: selected ? withAlpha(colors.brick, 0.12) : 'transparent',
                              }}
                            >
                              <Text style={{ flex: 1, fontSize: 14, color: selected ? colors.ink : colors.ink2 }}>{opt.label}</Text>
                              {selected && <Check size={14} color={colors.brick} />}
                            </PressScale>
                          );
                        })}
                      </View>
                    )}
                  </View>
                );
              })}
            </Card>
          </View>
        )}
      </ScrollView>
    </View>
  );
}
