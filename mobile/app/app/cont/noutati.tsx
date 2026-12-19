// ══ NOUTATI (RN port, route '/app/cont/noutati') ═══════════════════════════
// RN twin of src/react/routes/screens/cont/Noutati.tsx.
import { useEffect, useState } from 'react';
import { ScrollView, View, Text } from 'react-native';
import { Megaphone, Pin, RefreshCw, WifiOff } from 'lucide-react-native';
import { goto } from '../../../lib/nav';
import { SubHeader } from '../../../components/SubHeader';
import { PulseCard } from '../../../components/pulse/PulseCard';
import { PressScale } from '../../../components/Press';
import {
  fetchAnnouncements,
  markAnnouncementsSeen,
  readCachedAnnouncements,
  type Announcement,
} from '../../../../src/react/lib/announcements';
import { accent } from '../../../lib/tokens';
import { useTheme } from '../../../lib/theme';
import { t, getCurrentLocale } from '../../../../src/i18n/index.js';

const MONTH_RO_SHORT = ['ian', 'feb', 'mar', 'apr', 'mai', 'iun', 'iul', 'aug', 'sep', 'oct', 'noi', 'dec'];
const MONTH_EN_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatDate(iso: string): string {
  if (!iso) return '';
  const parts = iso.split('-');
  const y = parts[0];
  const m = parts[1];
  const d = parts[2];
  if (!y || !m || !d) return '';
  const monthIdx = Number(m) - 1;
  if (monthIdx < 0 || monthIdx > 11) return '';
  const months = getCurrentLocale() === 'en' ? MONTH_EN_SHORT : MONTH_RO_SHORT;
  return `${Number(d)} ${months[monthIdx] ?? ''} ${Number(y)}`;
}

type LoadState = 'loading' | 'loaded' | 'error';

export default function Noutati(): React.JSX.Element {
  const { colors } = useTheme();
  const [list, setList] = useState<Announcement[]>(() => readCachedAnnouncements());
  const [state, setState] = useState<LoadState>('loading');
  const [offline, setOffline] = useState(false);

  async function load(): Promise<void> {
    setState('loading');
    const res = await fetchAnnouncements();
    setList(res.list);
    setOffline(res.fromCache);
    setState(res.status === 'ok' ? 'loaded' : 'error');
    markAnnouncementsSeen(res.list);
  }

  useEffect(() => {
    void load();
  }, []);

  const isEmpty = state === 'loaded' && list.length === 0;
  const showError = state === 'error';

  return (
    <View testID="cont-noutati" style={{ flex: 1, backgroundColor: 'transparent' }}>
      <SubHeader
        title={t('announcements.title')}
        onBack={() => goto('cont')}
        testIdBack="cont-noutati-back"
      />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 12 }}>
        <Text style={{ fontSize: 12, color: colors.ink2, lineHeight: 18, marginBottom: 4 }}>
          {t('announcements.intro')}
        </Text>

        {/* LOADING — skeleton cards, only while nothing cached is shown (PWA). */}
        {state === 'loading' && list.length === 0 && (
          <View
            testID="announcements-loading"
            accessibilityLabel={t('announcements.loading')}
            accessibilityState={{ busy: true }}
            style={{ gap: 12 }}
          >
            {[0, 1, 2].map((i) => (
              <PulseCard key={i} style={{ padding: 16 }}>
                <View style={{ height: 12, width: 80, borderRadius: 4, backgroundColor: colors.line, marginBottom: 12 }} />
                <View style={{ height: 16, width: '75%', borderRadius: 4, backgroundColor: colors.line, marginBottom: 8 }} />
                <View style={{ height: 12, width: '100%', borderRadius: 4, backgroundColor: colors.line, marginBottom: 6 }} />
                <View style={{ height: 12, width: '83%', borderRadius: 4, backgroundColor: colors.line }} />
              </PulseCard>
            ))}
          </View>
        )}

        {showError && (
          <PulseCard testID="announcements-error" style={{ padding: 16, flexDirection: 'row', gap: 12 }}>
            <WifiOff size={20} color={colors.ink3} style={{ marginTop: 2 }} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 14, fontWeight: '600', color: colors.ink, marginBottom: 2 }}>
                {offline && list.length > 0 ? t('announcements.error.staleTitle') : t('announcements.error.title')}
              </Text>
              <Text style={{ fontSize: 12, color: colors.ink2, lineHeight: 18, marginBottom: 10 }}>
                {t('announcements.error.body')}
              </Text>
              <PressScale
                testID="announcements-retry"
                accessibilityRole="button"
                onPress={() => void load()}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' }}
              >
                <RefreshCw size={14} color={colors.brick} />
                <Text style={{ fontSize: 14, fontWeight: '600', color: colors.brick }}>
                  {t('announcements.error.retry')}
                </Text>
              </PressScale>
            </View>
          </PulseCard>
        )}

        {isEmpty && (
          <PulseCard testID="announcements-empty" style={{ padding: 24, alignItems: 'center', gap: 8 }}>
            <Megaphone size={24} color={colors.ink3} />
            <Text style={{ fontSize: 14, fontWeight: '600', color: colors.ink }}>
              {t('announcements.emptyTitle')}
            </Text>
            <Text style={{ fontSize: 12, color: colors.ink2, textAlign: 'center' }}>
              {t('announcements.emptyBody')}
            </Text>
          </PulseCard>
        )}

        {list.map((item) => {
          const date = formatDate(item.date);
          const paragraphs = item.body.split('\n').map((s) => s.trim()).filter(Boolean);
          return (
            <PulseCard key={item.id} testID={`announcement-card-${item.id}`} style={{ padding: 16 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                {item.pinned ? (
                  <View testID={`announcement-pinned-${item.id}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <Pin size={12} color={accent.aqua} />
                    <Text className="font-mono uppercase" style={{ fontSize: 10, letterSpacing: 1, color: accent.aqua }}>
                      {t('announcements.pinned')}
                    </Text>
                  </View>
                ) : <View />}
                {date ? (
                  <Text className="font-mono" style={{ fontSize: 11, color: colors.ink3 }}>
                    {date}
                  </Text>
                ) : null}
              </View>
              {item.title ? (
                <Text className="font-display" style={{ fontSize: 16, fontWeight: '700', color: colors.ink, marginBottom: 6 }}>
                  {item.title}
                </Text>
              ) : null}
              {paragraphs.map((p, idx) => (
                <Text key={idx} style={{ fontSize: 14, color: colors.ink2, lineHeight: 20, marginBottom: idx === paragraphs.length - 1 ? 0 : 6 }}>
                  {p}
                </Text>
              ))}
            </PulseCard>
          );
        })}
      </ScrollView>
    </View>
  );
}
