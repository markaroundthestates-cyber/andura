// ══ SALA MEA (RN port, route '/app/cont/sala-mea') ═════════════════════════
// RN twin of src/react/routes/screens/cont/SalaMea.tsx.
import { useState } from 'react';
import { ScrollView, View, Text, TextInput } from 'react-native';
import { Plus, Trash2, Building2, X } from 'lucide-react-native';
import { goto } from '../../../lib/nav';
import { SubHeader } from '../../../components/SubHeader';
import { PulseCard } from '../../../components/pulse/PulseCard';
import { PulseButton } from '../../../components/pulse/PulseButton';
import { PressScale } from '../../../components/Press';
import {
  getGymsState,
  setActiveGym,
  upsertGym,
  setGymStack,
  removeGym,
} from '../../../../src/engine/dp/gymProfile.js';
import { withAlpha } from '../../../lib/tokens';
import { useTheme } from '../../../lib/theme';
import { t } from '../../../../src/i18n/index.js';

const STATIONS = [
  'dumbbell',
  'bailib_stack',
  'matrix_cable',
  'machine_plates',
  'pec_deck',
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
    backgroundColor: 'rgba(9, 11, 19, 0.72)',
    color: colors.ink,
    fontSize: 14,
  } as const;

  return (
    <View testID="sala-mea" style={{ flex: 1, backgroundColor: 'transparent' }}>
      <SubHeader title={t('gymProfile.title')} onBack={() => goto('cont')} testIdBack="sala-mea-back" />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
        <Text style={{ fontSize: 14, color: colors.ink2, lineHeight: 20 }}>
          {t('gymProfile.intro')}
        </Text>

        {gyms.length === 0 && !adding && (
          <PulseCard testID="sala-mea-empty" style={{ padding: 20, alignItems: 'center' }}>
            <Text style={{ fontSize: 14, color: colors.ink3, textAlign: 'center' }}>
              {t('gymProfile.empty')}
            </Text>
          </PulseCard>
        )}

        {gyms.length > 0 && (
          <PulseCard style={{ overflow: 'hidden' }}>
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
                        onPress={() => {
                          removeGym(g.id);
                          setConfirmDeleteId(null);
                          setDrafts({});
                          refresh();
                        }}
                        style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: colors.accent.ember }}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '600', color: colors.accent.ember }}>{t('gymProfile.delete')}</Text>
                      </PressScale>
                      <PressScale
                        testID={`sala-mea-gym-${g.id}-delete-no`}
                        onPress={() => setConfirmDeleteId(null)}
                        style={{ paddingHorizontal: 8, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: colors.line }}
                      >
                        <X size={14} color={colors.ink3} />
                      </PressScale>
                    </View>
                  ) : (
                    <PressScale
                      testID={`sala-mea-gym-${g.id}-delete`}
                      onPress={() => setConfirmDeleteId(g.id)}
                      style={{ width: 32, height: 32, borderRadius: 8, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' }}
                    >
                      <Trash2 size={14} color={colors.ink3} />
                    </PressScale>
                  )}
                </View>
              );
            })}
          </PulseCard>
        )}

        {adding ? (
          <PulseCard style={{ padding: 16, gap: 12 }}>
            <TextInput
              testID="sala-mea-new-name"
              value={newName}
              onChangeText={setNewName}
              placeholder={t('gymProfile.namePlaceholder')}
              placeholderTextColor={colors.ink3}
              style={inputStyle}
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <PulseButton
                compact
                testID="sala-mea-save-new"
                label={t('common.save')}
                onPress={handleAdd}
                style={{ flex: 1 }}
              />
              <PressScale
                onPress={() => {
                  setAdding(false);
                  setNewName('');
                }}
                style={{ paddingHorizontal: 16, justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: colors.line }}
              >
                <Text style={{ fontSize: 13, color: colors.ink2 }}>{t('common.cancel')}</Text>
              </PressScale>
            </View>
          </PulseCard>
        ) : (
          <PulseButton
            testID="sala-mea-add"
            label={t('gymProfile.addCta')}
            icon={<Plus size={16} color={colors.onAccent} />}
            onPress={() => setAdding(true)}
          />
        )}

        {active && (
          <PulseCard style={{ padding: 16, gap: 14 }}>
            <Text className="font-display" style={{ fontSize: 16, fontWeight: '700', color: colors.ink }}>
              {active.name}
            </Text>
            {STATIONS.map((st) => (
              <View key={st} style={{ gap: 6 }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: colors.ink2 }}>
                  {t(`gymProfile.stations.${st}`)}
                </Text>
                <TextInput
                  testID={`sala-mea-stack-${st}`}
                  value={stackText(st)}
                  onChangeText={(val) => setDrafts((d) => ({ ...d, [st]: val }))}
                  onBlur={() => commitStack(st)}
                  placeholder={t('gymProfile.stackPlaceholder')}
                  placeholderTextColor={colors.ink3}
                  style={inputStyle}
                />
              </View>
            ))}
          </PulseCard>
        )}
      </ScrollView>
    </View>
  );
}
