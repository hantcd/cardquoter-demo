import React, { useState, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
  SafeAreaView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { updateFeeItems, generateQuote } from '../api';

// ─── Category config ──────────────────────────────────────────────────────────

const CATEGORIES = [
  { key: 'debit',             label: 'Debit',             colour: '#1F2A44' },
  { key: 'credit',            label: 'Credit',            colour: '#2F6FB0' },
  { key: 'commercial_debit',  label: 'Commercial Debit',  colour: '#3D5A80' },
  { key: 'commercial_credit', label: 'Commercial Credit', colour: '#3D5A80' },
  { key: 'international',     label: 'International',     colour: '#2F6FB0' },
  { key: 'amex',              label: 'Amex',              colour: '#645E58' },
  { key: 'auth',              label: 'Auth',              colour: '#645E58' },
  { key: 'terminal',          label: 'Terminal',          colour: '#C41400' },
  { key: 'scheme',            label: 'Scheme',            colour: '#8E8A85' },
  { key: 'interchange',       label: 'Interchange',       colour: '#8E8A85' },
  { key: 'compliance',        label: 'Compliance',        colour: '#8E8A85' },
  { key: 'gateway',           label: 'Gateway',           colour: '#8E8A85' },
  { key: 'chargeback',        label: 'Chargeback',        colour: '#C41400' },
  { key: 'other',             label: 'Other',             colour: '#8E8A85' },
];

const CAT_MAP   = Object.fromEntries(CATEGORIES.map(c => [c.key, c]));
const VALID_KEYS = new Set(CATEGORIES.map(c => c.key));

function catColour(key) {
  return CAT_MAP[(key || '').toLowerCase()]?.colour ?? '#8E8A85';
}
function catLabel(key) {
  return CAT_MAP[(key || '').toLowerCase()]?.label ?? (key || 'Other');
}

function fmt(value) {
  if (value == null) return '—';
  return `€${Number(value).toFixed(2)}`;
}

function fmtVolume(value) {
  if (value == null || Number(value) <= 0) return null;
  const n = Number(value);
  const parts = n.toFixed(2).split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `€${parts[0]}.${parts[1]}`;
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function CategoryReviewScreen({ route, navigation }) {
  const insets = useSafeAreaInsets();
  const { statementId, feeItems: initialFeeItems, quote: initialQuote } = route.params;

  console.log('FEE ITEMS COUNT:', initialFeeItems.length);
  console.log('SAMPLE FEE ITEM:', JSON.stringify(initialFeeItems[0], null, 2));

  const [feeItems, setFeeItems]       = useState(initialFeeItems.map(f => ({ ...f })));
  const [liveQuote, setLiveQuote]     = useState(initialQuote ?? null);
  const [expandedIdx, setExpandedIdx] = useState(null);
  const [recalculating, setRecalculating] = useState(false);
  const [generating, setGenerating]   = useState(false);
  const [error, setError]             = useState(null);

  // Group fees by category in CATEGORIES order.
  // Any fee whose category isn't a recognised key falls into 'other'.
  const grouped = useMemo(() => {
    const indexed = feeItems.map((f, i) => ({ ...f, _idx: i }));
    return CATEGORIES
      .map(cat => {
        const items = indexed.filter(f => {
          const key = (f.category || '').toLowerCase();
          if (cat.key === 'other') {
            return key === 'other' || key === '' || !VALID_KEYS.has(key);
          }
          return key === cat.key;
        });
        const total = items.reduce((sum, f) => sum + (f.amount ?? 0), 0);
        return { catKey: cat.key, items, total };
      })
      .filter(g => g.items.length > 0);
  }, [feeItems]);

  const handleRecategorise = useCallback(async (feeIdx, newCat) => {
    const updated = feeItems.map((f, i) => i === feeIdx ? { ...f, category: newCat } : f);
    setFeeItems(updated);
    setExpandedIdx(null);
    setRecalculating(true);
    setError(null);
    try {
      await updateFeeItems(statementId, updated);
      const q = await generateQuote(statementId);
      setLiveQuote(q);
    } catch (err) {
      setError(err.message);
    } finally {
      setRecalculating(false);
    }
  }, [feeItems, statementId]);

  async function handleGenerateQuote() {
    setGenerating(true);
    setError(null);
    try {
      const q = await generateQuote(statementId);
      navigation.navigate('Quote', { quote: q, feeItems, lastRates: null });
    } catch (err) {
      setError(err.message);
    } finally {
      setGenerating(false);
    }
  }

  const theirTotal    = liveQuote?.their_costs?.grand_total ?? null;
  const ourTotal      = liveQuote?.our_costs?.grand_total ?? null;
  const monthlySaving = liveQuote?.monthly_saving ?? null;
  const annualSaving  = monthlySaving != null ? monthlySaving * 12 : null;

  return (
    <SafeAreaView style={styles.safe}>

      {/* Live quote summary card */}
      <View style={styles.summaryCard}>
        <View style={styles.summaryRow}>
          <View style={styles.summaryCol}>
            <Text style={styles.summaryLabel}>Their total</Text>
            <Text style={[styles.summaryValue, styles.theirValue]}>
              {recalculating ? '…' : fmt(theirTotal)}
            </Text>
          </View>
          <View style={styles.summaryDivider} />
          <View style={styles.summaryCol}>
            <Text style={styles.summaryLabel}>Our total</Text>
            <Text style={[styles.summaryValue, styles.ourValue]}>
              {recalculating ? '…' : fmt(ourTotal)}
            </Text>
          </View>
          <View style={styles.summaryDivider} />
          <View style={styles.summaryCol}>
            <Text style={styles.summaryLabel}>Annual saving</Text>
            <Text style={[styles.summaryValue, styles.savingValue]}>
              {recalculating ? '…' : fmt(annualSaving)}
            </Text>
          </View>
        </View>
        {recalculating && (
          <View style={styles.recalcRow}>
            <ActivityIndicator size="small" color="#FFD27A" />
            <Text style={styles.recalcText}>Recalculating…</Text>
          </View>
        )}
      </View>

      {/* Fee list grouped by category */}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {grouped.map(({ catKey, items, total }) => {
          const colour = catColour(catKey);
          return (
            <View key={catKey} style={styles.group}>

              {/* Section header */}
              <View style={styles.groupHeader}>
                <View style={[styles.groupPill, { backgroundColor: colour + '18', borderColor: colour + '44' }]}>
                  <View style={[styles.groupDot, { backgroundColor: colour }]} />
                  <Text style={[styles.groupPillText, { color: colour }]}>{catLabel(catKey)}</Text>
                  <View style={[styles.groupCountBadge, { backgroundColor: colour + '28' }]}>
                    <Text style={[styles.groupCountText, { color: colour }]}>{items.length}</Text>
                  </View>
                </View>
                <Text style={styles.groupTotal}>Subtotal {fmt(total)}</Text>
              </View>

              {/* Fee rows */}
              {items.map(fee => {
                const isExpanded = expandedIdx === fee._idx;
                return (
                  <View key={fee._idx} style={styles.feeCard}>
                    <TouchableOpacity
                      style={styles.feeRow}
                      onPress={() => setExpandedIdx(isExpanded ? null : fee._idx)}
                      activeOpacity={0.7}
                    >
                      <View style={styles.feeLeft}>
                        <Text style={styles.feeName} numberOfLines={2}>
                          {fee.name ?? fee.raw_label ?? fee.description ?? `Fee ${fee._idx + 1}`}
                        </Text>
                        {fee.raw_label && fee.raw_label !== fee.name ? (
                          <Text style={styles.feeRawLabel} numberOfLines={1}>{fee.raw_label}</Text>
                        ) : null}
                        {fmtVolume(fee.volume) ? (
                          <Text style={styles.feeTurnover}>Turnover: {fmtVolume(fee.volume)}</Text>
                        ) : null}
                      </View>
                      <View style={styles.feeRight}>
                        <Text style={styles.feeAmount}>{fmt(fee.amount)}</Text>
                        <Text style={[styles.expandCaret, isExpanded && styles.expandCaretOpen]}>›</Text>
                      </View>
                    </TouchableOpacity>

                    {isExpanded && (
                      <View style={styles.chipGrid}>
                        {CATEGORIES.map(cat => {
                          const isCurrent = (fee.category || 'other').toLowerCase() === cat.key;
                          return (
                            <TouchableOpacity
                              key={cat.key}
                              style={[
                                styles.chipOption,
                                { borderColor: cat.colour + '33' },
                                isCurrent && { backgroundColor: cat.colour + '18', borderColor: cat.colour },
                              ]}
                              onPress={() => handleRecategorise(fee._idx, cat.key)}
                            >
                              <View style={[styles.chipDot, { backgroundColor: cat.colour }]} />
                              <Text style={[
                                styles.chipOptionText,
                                isCurrent && { color: cat.colour, fontWeight: '700' },
                              ]}>
                                {cat.label}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
          );
        })}
      </ScrollView>

      {/* Footer */}
      <View style={[styles.footer, { marginBottom: insets.bottom + 40 }]}>
        {error ? <Text style={styles.errorText}>{error}</Text> : null}
        <TouchableOpacity
          style={[styles.generateButton, (generating || recalculating) && styles.buttonDisabled]}
          onPress={handleGenerateQuote}
          disabled={generating || recalculating}
        >
          {generating
            ? <ActivityIndicator color="#FFD27A" />
            : <Text style={styles.generateButtonText}>Generate Quote</Text>
          }
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#F4F5F8',
  },

  // Summary card
  summaryCard: {
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E0E0DC',
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 12,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  summaryCol: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  summaryDivider: {
    width: 1,
    height: 36,
    backgroundColor: '#E0E0DC',
  },
  summaryLabel: {
    color: '#8E8A85',
    fontSize: 9,
    textTransform: 'uppercase',
    letterSpacing: 1.5,
  },
  summaryValue: {
    fontSize: 16,
    fontWeight: '700',
  },
  theirValue: {
    color: '#C41400',
  },
  ourValue: {
    color: '#2F6FB0',
  },
  savingValue: {
    color: '#1F2A44',
  },
  recalcRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingTop: 10,
  },
  recalcText: {
    color: '#8E8A85',
    fontSize: 11,
    letterSpacing: 0.3,
  },

  // Scroll
  scroll: { flex: 1 },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 20,
    gap: 20,
  },

  // Group
  group: {
    gap: 6,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  groupPill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
    gap: 6,
  },
  groupDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  groupPillText: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  groupCountBadge: {
    borderRadius: 8,
    paddingHorizontal: 5,
    paddingVertical: 1,
    minWidth: 18,
    alignItems: 'center',
  },
  groupCountText: {
    fontSize: 10,
    fontWeight: '700',
  },
  groupTotal: {
    color: '#645E58',
    fontSize: 13,
    fontWeight: '600',
  },

  // Fee card
  feeCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E0E0DC',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 2,
  },
  feeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 13,
    gap: 12,
  },
  feeLeft: {
    flex: 1,
    gap: 3,
  },
  feeName: {
    color: '#262626',
    fontSize: 14,
    fontWeight: '500',
    lineHeight: 20,
  },
  feeRawLabel: {
    color: '#8E8A85',
    fontSize: 11,
    letterSpacing: 0.1,
  },
  feeTurnover: {
    color: '#8E8A85',
    fontSize: 11,
    marginTop: 2,
  },
  feeRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  feeAmount: {
    color: '#262626',
    fontSize: 14,
    fontWeight: '700',
  },
  expandCaret: {
    color: '#8E8A85',
    fontSize: 18,
    fontWeight: '400',
    transform: [{ rotate: '0deg' }],
  },
  expandCaretOpen: {
    transform: [{ rotate: '90deg' }],
  },

  // Inline chip grid
  chipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    paddingHorizontal: 14,
    paddingBottom: 14,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: '#F4F5F8',
  },
  chipOption: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 5,
    gap: 5,
    backgroundColor: '#FFFFFF',
  },
  chipDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
  },
  chipOptionText: {
    fontSize: 11,
    color: '#645E58',
    fontWeight: '500',
  },

  // Footer
  footer: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 20,
    gap: 10,
    borderTopWidth: 0.5,
    borderTopColor: '#E0E0DC',
    backgroundColor: '#F4F5F8',
  },
  errorText: {
    color: '#C41400',
    fontSize: 13,
    textAlign: 'center',
  },
  generateButton: {
    backgroundColor: '#1F2A44',
    borderRadius: 14,
    paddingVertical: 18,
    alignItems: 'center',
    shadowColor: '#1F2A44',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 16,
    elevation: 6,
  },
  generateButtonText: {
    color: '#FFD27A',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  buttonDisabled: {
    opacity: 0.4,
  },
});
