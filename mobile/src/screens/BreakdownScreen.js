import React, { useState, useMemo, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  SafeAreaView,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { updateFeeItems, generateQuote, statementFileRequest } from '../api';

// ─── Column / row constants ──────────────────────────────────────────────────

const CARD_COLUMNS = [
  'debit', 'credit', 'commercial_debit', 'commercial_credit', 'international', 'amex',
];

const COL_LABELS = {
  debit:            'Debit',
  credit:           'Credit',
  commercial_debit: 'Com. Debit',
  commercial_credit:'Com. Credit',
  international:    'Intl',
  amex:             'Amex',
  total:            'Total',
};

const LABEL_WIDTH   = 110;
const COL_WIDTH     = 88;
const ROW_HEIGHT    = 44;
const HEADER_HEIGHT = 48;

// ─── Edit mode config ────────────────────────────────────────────────────────

const NUM_FIELDS = [
  { key: 'amount',         label: 'Amount' },
  { key: 'percentage',     label: 'Rate %' },
  { key: 'volume',         label: 'Volume' },
  { key: 'item_count',     label: 'Count' },
  { key: 'per_item_rate',  label: 'Per Item' },
  { key: 'per_month_rate', label: 'Monthly' },
];
const NUM_FIELD_KEYS      = NUM_FIELDS.map(f => f.key);
const ALWAYS_SHOW_FIELDS  = new Set(['amount', 'percentage', 'volume']);

const CATEGORY_COLOURS = {
  debit:            '#1F2A44',
  credit:           '#2F6FB0',
  commercial_debit: '#3D5A80',
  commercial_credit:'#3D5A80',
  international:    '#2F6FB0',
  amex:             '#645E58',
  auth:             '#645E58',
  terminal:         '#C41400',
  scheme:           '#8E8A85',
  interchange:      '#8E8A85',
  compliance:       '#8E8A85',
  gateway:          '#8E8A85',
  chargeback:       '#C41400',
  other:            '#8E8A85',
};

// ─── Formatters ──────────────────────────────────────────────────────────────

function fmtAmount(value) {
  if (value == null) return '—';
  const n = Number(value);
  if (isNaN(n)) return '—';
  return `€${n.toFixed(2)}`;
}

function fmtVolume(value) {
  if (value == null) return '—';
  const n = Number(value);
  if (isNaN(n)) return '—';
  const [int, dec] = n.toFixed(2).split('.');
  const withCommas = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `€${withCommas}.${dec}`;
}

function fmtRate(value) {
  if (value == null || value === '') return '—';
  return `${Number(value).toFixed(2)}%`;
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function BreakdownScreen({ route, navigation }) {
  const insets = useSafeAreaInsets();
  const { quote, statementId, feeItems: feeItemsParam = [] } = route.params;

  // ── Edit mode state ────────────────────────────────────────────────────────
  const [editMode, setEditMode]     = useState(false);
  const [items, setItems]           = useState(() => feeItemsParam.map(f => ({ ...f })));
  const originalItems               = useRef(feeItemsParam.map(f => ({ ...f })));
  const [editValues, setEditValues] = useState({});   // raw TextInput strings
  const [generating, setGenerating] = useState(false);
  const [seeingStatement, setSeeingStatement] = useState(false);
  const [error, setError]           = useState(null);

  const hasItems = items.length > 0;

  const isDirty = useMemo(() => {
    if (!hasItems) return false;
    return items.some((item, i) => {
      const orig = originalItems.current[i];
      if (!orig) return true;
      return NUM_FIELD_KEYS.some(k => (item[k] ?? null) !== (orig[k] ?? null));
    });
  }, [items, hasItems]);

  function handleFieldChange(idx, field, text) {
    setEditValues(prev => ({ ...prev, [`${idx}_${field}`]: text }));
    const num = parseFloat(text);
    setItems(prev => prev.map((item, i) => {
      if (i !== idx) return item;
      const val = (text === '' || isNaN(num)) ? null : num;
      return { ...item, [field]: val };
    }));
  }

  function getDisplayValue(idx, field) {
    const key = `${idx}_${field}`;
    if (key in editValues) return editValues[key];
    const val = items[idx]?.[field];
    return val == null ? '' : String(val);
  }

  function isFieldChanged(idx, field) {
    const curVal  = items[idx]?.[field] ?? null;
    const origVal = originalItems.current[idx]?.[field] ?? null;
    return curVal !== origVal;
  }

  async function handleGenerateUpdated() {
    setError(null);
    setGenerating(true);
    try {
      await updateFeeItems(statementId, items);
      const newQuote = await generateQuote(statementId);
      navigation.navigate('Quote', {
        quote: newQuote,
        lastRates: null,
        feeItems: items,
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setGenerating(false);
    }
  }

  async function handleSeeStatement() {
    if (!statementId) {
      Alert.alert('Not available', 'Statement ID was not passed to this screen.');
      return;
    }
    setSeeingStatement(true);
    try {
      const { url, headers } = statementFileRequest(statementId);
      const localUri = FileSystem.cacheDirectory + 'statement_preview.pdf';
      const result = await FileSystem.downloadAsync(url, localUri, { headers });
      if (result.status !== 200) {
        Alert.alert('Error', 'Could not load the statement file from the server.');
        return;
      }
      await Sharing.shareAsync(result.uri, {
        mimeType: 'application/pdf',
        dialogTitle: 'View Statement',
      });
    } catch (err) {
      Alert.alert('Error', err.message);
    } finally {
      setSeeingStatement(false);
    }
  }

  // ── Grid aggregators (read from quote.our_costs.breakdown) ─────────────────

  const breakdown = quote.our_costs?.breakdown ?? [];

  function catItems(cat)      { return breakdown.filter(b => b.category === cat); }
  function catVolume(cat) {
    const total = catItems(cat).reduce((s, b) => s + (b.volume ?? 0), 0);
    return total > 0 ? total : null;
  }
  function catTheirRate(cat) {
    const explicit = catItems(cat).find(b => b.their_rate != null)?.their_rate ?? null;
    if (explicit != null) return explicit;
    const vol = catVolume(cat);
    const amt = catTheirAmount(cat);
    return (vol != null && vol > 0 && amt > 0) ? (amt / vol * 100) : null;
  }
  function catOurRate(cat)       { return catItems(cat).find(b => b.our_rate != null)?.our_rate ?? null; }
  function catTheirAmount(cat)   { return catItems(cat).reduce((s, b) => s + (b.their_amount ?? 0), 0); }
  function catOurAmount(cat)     { return catItems(cat).reduce((s, b) => s + (b.our_amount ?? 0), 0); }

  const activeColumns = CARD_COLUMNS.filter(cat =>
    catTheirAmount(cat) > 0 || catOurAmount(cat) > 0
  );

  const theirCardFees = quote.their_costs?.card_fees_total ?? 0;
  const theirAuthFees = quote.their_costs?.auth_fees_total ?? 0;
  const theirTerminal = quote.their_costs?.terminal_total  ?? 0;
  const theirTotal    = quote.their_costs?.grand_total     ?? 0;

  const ourCardFees   = quote.our_costs?.card_fees_total ?? 0;
  const ourAuthFees   = quote.our_costs?.auth_fees_total ?? 0;
  const ourTerminal   = quote.our_costs?.terminal_total  ?? 0;
  const ourTotal      = quote.our_costs?.grand_total     ?? 0;

  const monthlySaving = quote.monthly_saving    ?? 0;
  const annualSaving  = monthlySaving * 12;
  const savingPct     = quote.saving_percentage ?? 0;

  const totalTransactions = quote.their_costs?.transaction_count ?? 0;
  const cardVolumes       = quote.their_costs?.card_volumes ?? {};
  const totalVolume       = Object.values(cardVolumes).reduce((s, v) => s + (v ?? 0), 0);
  const impliedAuthCents  = totalTransactions > 0
    ? (theirAuthFees / totalTransactions * 100) : null;

  const hasExplicitRates = activeColumns.some(cat =>
    catItems(cat).some(b => b.their_rate != null)
  );
  const theirRateLabel = hasExplicitRates ? 'Their rate' : 'Their eff. rate';

  const totalTheirVol  = activeColumns.reduce((s, c) => s + (catVolume(c) ?? 0), 0);
  const totalTheirCost = activeColumns.reduce((s, c) => s + catTheirAmount(c), 0);
  const totalOurCost   = activeColumns.reduce((s, c) => s + catOurAmount(c),   0);

  const gridRows = [
    {
      key: 'turnover', label: 'Turnover', group: 'their',
      render: c => fmtVolume(catVolume(c)),
      total: totalVolume > 0 ? fmtVolume(totalTheirVol) : '—',
    },
    {
      key: 'their_rate', label: theirRateLabel, group: 'their',
      render: c => fmtRate(catTheirRate(c)),
      total: '',
    },
    {
      key: 'their_cost', label: 'Their cost', group: 'their',
      render: c => fmtAmount(catTheirAmount(c)),
      total: fmtAmount(totalTheirCost),
    },
    { key: 'divider', divider: true },
    {
      key: 'our_rate', label: 'Our rate', group: 'our',
      render: c => fmtRate(catOurRate(c)),
      total: '',
    },
    {
      key: 'our_cost', label: 'Our cost', group: 'our',
      render: c => fmtAmount(catOurAmount(c)),
      total: fmtAmount(totalOurCost),
    },
  ];

  const dataCols = [...activeColumns, 'total'];

  // ── CSV export ─────────────────────────────────────────────────────────────

  async function handleExportCSV() {
    const rows = [];
    rows.push(['CardQuoter Breakdown']);
    rows.push(['Acquirer',        quote.acquirer ?? '']);
    rows.push(['Their total',     theirTotal.toFixed(2)]);
    rows.push(['Our total',       ourTotal.toFixed(2)]);
    rows.push(['Monthly saving',  monthlySaving.toFixed(2)]);
    rows.push(['Annual saving',   annualSaving.toFixed(2)]);
    rows.push(['Saving %',        Number(savingPct).toFixed(2) + '%']);
    rows.push([]);
    rows.push(['', ...activeColumns.map(c => c.replace(/_/g, ' ')), 'Total']);

    const volumes    = activeColumns.map(c => catVolume(c) ?? 0);
    const theirRates = activeColumns.map(c => catTheirRate(c));
    const theirCosts = activeColumns.map(c => catTheirAmount(c));
    const ourRates   = activeColumns.map(c => catOurRate(c));
    const ourCosts   = activeColumns.map(c => catOurAmount(c));

    rows.push(['Turnover',    ...volumes.map(v => v.toFixed(2)),    volumes.reduce((a, b) => a + b, 0).toFixed(2)]);
    rows.push(['Their rate %',...theirRates.map(r => r ?? ''),      '']);
    rows.push(['Their cost',  ...theirCosts.map(c => c.toFixed(2)), theirCosts.reduce((a, b) => a + b, 0).toFixed(2)]);
    rows.push(['Our rate %',  ...ourRates.map(r => r ?? ''),        '']);
    rows.push(['Our cost',    ...ourCosts.map(c => c.toFixed(2)),   ourCosts.reduce((a, b) => a + b, 0).toFixed(2)]);
    rows.push([]);
    rows.push(['Auth fees (their)', theirAuthFees.toFixed(2)]);
    rows.push(['Auth fees (ours)',  ourAuthFees.toFixed(2)]);
    rows.push(['Terminal (their)',  theirTerminal.toFixed(2)]);
    rows.push(['Terminal (ours)',   ourTerminal.toFixed(2)]);

    const csv      = rows.map(r => r.join(',')).join('\n');
    const filename = FileSystem.documentDirectory + 'cardquoter_breakdown.csv';
    await FileSystem.writeAsStringAsync(filename, csv, { encoding: FileSystem.EncodingType.UTF8 });
    await Sharing.shareAsync(filename, { mimeType: 'text/csv', dialogTitle: 'Export Breakdown CSV' });
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <SafeAreaView style={styles.safe}>

      {/* ── Fixed action bar ── */}
      <View style={styles.actionBar}>
        <TouchableOpacity
          style={[styles.actionBtn, seeingStatement && styles.actionBtnLoading]}
          onPress={handleSeeStatement}
          disabled={seeingStatement}
        >
          {seeingStatement
            ? <ActivityIndicator size="small" color="#1F2A44" />
            : <Text style={styles.actionBtnText}>See Statement</Text>
          }
        </TouchableOpacity>

        {hasItems && (
          <TouchableOpacity
            style={[styles.actionBtn, editMode && styles.actionBtnActive]}
            onPress={() => setEditMode(e => !e)}
          >
            <Text style={[styles.actionBtnText, editMode && styles.actionBtnActiveText]}>
              {editMode ? 'Done' : 'Edit'}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>

        {/* ── Section 1: Statement header ── */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Statement</Text>
          {[
            { label: 'Acquirer',      value: quote.acquirer ?? '—' },
            { label: 'Total fees',    value: fmtAmount(theirTotal) },
            { label: 'Transactions',  value: totalTransactions > 0 ? totalTransactions.toLocaleString() : '—' },
            { label: 'Turnover',      value: totalVolume > 0 ? fmtVolume(totalVolume) : '—' },
            { label: 'Auth fee rate', value: impliedAuthCents != null ? `${impliedAuthCents.toFixed(2)}¢ per txn` : '—' },
          ].map(({ label, value }) => (
            <View key={label} style={styles.metaRow}>
              <Text style={styles.metaLabel}>{label}</Text>
              <Text style={styles.metaValue}>{value}</Text>
            </View>
          ))}
        </View>

        {/* ── Section 2: Grid (view mode) OR Fee edit list (edit mode) ── */}
        {editMode ? (
          <View style={styles.section}>
            <View style={styles.editHeader}>
              <Text style={styles.sectionLabel}>Fee Items</Text>
              <View style={[styles.editCountBadge, isDirty && styles.editCountBadgeDirty]}>
                <Text style={[styles.editCountText, isDirty && styles.editCountTextDirty]}>
                  {isDirty ? 'edited' : `${items.length} items`}
                </Text>
              </View>
            </View>
            <View style={styles.editList}>
              {items.map((fee, idx) => {
                const catColour = CATEGORY_COLOURS[(fee.category || '').toLowerCase()] ?? '#8E8A85';
                return (
                  <View key={idx} style={styles.editCard}>
                    <View style={styles.editCardHeader}>
                      <Text style={styles.editCardName} numberOfLines={2}>
                        {fee.name ?? fee.raw_label ?? `Fee ${idx + 1}`}
                      </Text>
                      <View style={[styles.editCatBadge, { backgroundColor: catColour + '22', borderColor: catColour + '44' }]}>
                        <Text style={[styles.editCatText, { color: catColour }]}>
                          {(fee.category ?? 'other').toLowerCase()}
                        </Text>
                      </View>
                    </View>

                    {NUM_FIELDS.map(({ key, label }) => {
                      const origVal = originalItems.current[idx]?.[key] ?? null;
                      const curVal  = items[idx]?.[key] ?? null;
                      if (!ALWAYS_SHOW_FIELDS.has(key) && origVal == null && curVal == null) return null;
                      const changed = isFieldChanged(idx, key);
                      const display = getDisplayValue(idx, key);
                      return (
                        <View key={key} style={[styles.editFieldRow, changed && styles.editFieldRowChanged]}>
                          <Text style={[styles.editFieldLabel, changed && styles.editFieldLabelChanged]}>
                            {label}
                          </Text>
                          <TextInput
                            style={[styles.editFieldInput, changed && styles.editFieldInputChanged]}
                            value={display}
                            onChangeText={text => handleFieldChange(idx, key, text)}
                            keyboardType="decimal-pad"
                            selectTextOnFocus
                            placeholder="—"
                            placeholderTextColor="#C0BDB8"
                          />
                          {changed && <View style={styles.editFieldDot} />}
                        </View>
                      );
                    })}
                  </View>
                );
              })}
            </View>
          </View>
        ) : (
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>Card type breakdown</Text>
            <View style={styles.gridOuter}>

              {/* Fixed label column */}
              <View style={styles.labelCol}>
                <View style={styles.labelHeaderCell} />
                {gridRows.map((row, i) =>
                  row.divider ? (
                    <View key={i} style={styles.labelDivider} />
                  ) : (
                    <View key={i} style={[styles.labelCell, row.group === 'our' && styles.ourBg]}>
                      <Text style={styles.labelText}>{row.label}</Text>
                    </View>
                  )
                )}
              </View>

              {/* Scrollable data columns */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                bounces={false}
                style={styles.dataScrollArea}
              >
                <View>
                  <View style={styles.dataHeaderRow}>
                    {dataCols.map(col => (
                      <View
                        key={col}
                        style={[styles.dataHeaderCell, col === 'total' && styles.totalHeaderCell]}
                      >
                        <Text style={[styles.dataHeaderText, col === 'total' && styles.totalHeaderText]}>
                          {COL_LABELS[col] ?? col}
                        </Text>
                      </View>
                    ))}
                  </View>

                  {gridRows.map((row, i) =>
                    row.divider ? (
                      <View key={i} style={styles.rowDivider} />
                    ) : (
                      <View key={i} style={[styles.dataRow, row.group === 'our' && styles.ourBg]}>
                        {activeColumns.map(col => (
                          <View key={col} style={styles.dataCell}>
                            <Text style={[
                              styles.dataCellText,
                              row.key === 'their_cost' && styles.theirCostText,
                              row.key === 'our_cost'   && styles.ourCostText,
                            ]}>
                              {row.render(col)}
                            </Text>
                          </View>
                        ))}
                        <View style={[styles.dataCell, styles.totalCol]}>
                          <Text style={[
                            styles.dataCellText,
                            styles.totalCellText,
                            row.key === 'their_cost' && styles.theirCostText,
                            row.key === 'our_cost'   && styles.ourCostText,
                          ]}>
                            {row.total}
                          </Text>
                        </View>
                      </View>
                    )
                  )}
                </View>
              </ScrollView>
            </View>
          </View>
        )}

        {/* ── Section 3: Summary ── */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Summary</Text>
          <View style={styles.summaryCard}>

            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Rates</Text>
              <View style={styles.summaryPair}>
                <Text style={styles.theirVal}>{fmtAmount(theirCardFees)}</Text>
                <Text style={styles.arrowText}>→</Text>
                <Text style={styles.ourVal}>{fmtAmount(ourCardFees)}</Text>
              </View>
            </View>

            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Auth fees</Text>
              <View style={styles.summaryPair}>
                <Text style={styles.theirVal}>{fmtAmount(theirAuthFees)}</Text>
                <Text style={styles.arrowText}>→</Text>
                <Text style={styles.ourVal}>{fmtAmount(ourAuthFees)}</Text>
              </View>
            </View>

            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Terminal</Text>
              <View style={styles.summaryPair}>
                <Text style={styles.theirVal}>{fmtAmount(theirTerminal)}</Text>
                <Text style={styles.arrowText}>→</Text>
                <Text style={styles.ourVal}>{fmtAmount(ourTerminal)}</Text>
              </View>
            </View>

            <View style={styles.summarySep} />

            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Their total</Text>
              <Text style={[styles.summaryBig, styles.theirTotalColor]}>{fmtAmount(theirTotal)}</Text>
            </View>

            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Our total</Text>
              <Text style={[styles.summaryBig, styles.ourTotalColor]}>{fmtAmount(ourTotal)}</Text>
            </View>

            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>% saving</Text>
              <Text style={styles.summaryPct}>{Number(savingPct).toFixed(1)}%</Text>
            </View>

            <View style={styles.summarySep} />

            <View style={styles.annualHero}>
              <Text style={styles.annualLabel}>Annual saving</Text>
              <Text style={styles.annualValue}>{fmtVolume(annualSaving)}</Text>
            </View>

          </View>
        </View>

        {/* ── Bottom buttons ── */}
        <View style={[styles.csvWrapper, { marginBottom: insets.bottom + 40 }]}>
          {error ? <Text style={styles.errorText}>{error}</Text> : null}

          {editMode && isDirty && (
            <TouchableOpacity
              style={[styles.generateButton, generating && styles.generateButtonDisabled]}
              onPress={handleGenerateUpdated}
              disabled={generating}
            >
              {generating
                ? <ActivityIndicator color="#FFD27A" />
                : <Text style={styles.generateButtonText}>Generate Updated Quote</Text>
              }
            </TouchableOpacity>
          )}

          <TouchableOpacity style={styles.csvButton} onPress={handleExportCSV}>
            <Text style={styles.csvButtonText}>Download CSV</Text>
          </TouchableOpacity>
        </View>

      </ScrollView>
    </SafeAreaView>
  );
}

// ─── Styles ──────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#F4F5F8',
  },

  // ── Action bar ──
  actionBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderBottomWidth: 0.5,
    borderBottomColor: '#E0E0DC',
    backgroundColor: '#F4F5F8',
    gap: 10,
  },
  actionBtn: {
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#1F2A4444',
    backgroundColor: '#FFFFFF',
    minWidth: 80,
    alignItems: 'center',
  },
  actionBtnLoading: {
    opacity: 0.7,
  },
  actionBtnActive: {
    backgroundColor: '#1F2A44',
    borderColor: '#1F2A44',
  },
  actionBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1F2A44',
    letterSpacing: 0.2,
  },
  actionBtnActiveText: {
    color: '#FFD27A',
  },

  // ── Scroll ──
  scrollContent: {
    gap: 24,
    paddingTop: 16,
    paddingBottom: 40,
  },
  section: {
    paddingHorizontal: 20,
  },
  sectionLabel: {
    color: '#645E58',
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 1.5,
    marginBottom: 12,
  },

  // ── Section 1: meta rows ──
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 13,
    borderBottomWidth: 0.5,
    borderBottomColor: '#E0E0DC',
  },
  metaLabel: {
    color: '#262626',
    fontSize: 14,
    fontWeight: '500',
  },
  metaValue: {
    color: '#645E58',
    fontSize: 14,
  },

  // ── Section 2: grid ──
  gridOuter: {
    flexDirection: 'row',
    borderRadius: 12,
    borderWidth: 0.5,
    borderColor: '#E0E0DC',
    overflow: 'hidden',
  },
  labelCol: {
    width: LABEL_WIDTH,
    backgroundColor: '#F4F5F8',
    borderRightWidth: 0.5,
    borderRightColor: '#E0E0DC',
  },
  labelHeaderCell: {
    height: HEADER_HEIGHT,
    backgroundColor: '#1F2A44',
  },
  labelCell: {
    height: ROW_HEIGHT,
    justifyContent: 'center',
    paddingHorizontal: 10,
    borderBottomWidth: 0.5,
    borderBottomColor: '#E0E0DC',
  },
  labelDivider: {
    height: 2,
    backgroundColor: '#E0E0DC',
  },
  labelText: {
    color: '#262626',
    fontSize: 12,
    fontWeight: '500',
  },
  dataScrollArea: {
    flex: 1,
  },
  dataHeaderRow: {
    flexDirection: 'row',
    height: HEADER_HEIGHT,
    backgroundColor: '#1F2A44',
  },
  dataHeaderCell: {
    width: COL_WIDTH,
    height: HEADER_HEIGHT,
    justifyContent: 'center',
    alignItems: 'center',
    borderLeftWidth: 0.5,
    borderLeftColor: '#FFFFFF22',
  },
  dataHeaderText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
    textAlign: 'center',
  },
  totalHeaderCell: {
    backgroundColor: '#141C30',
  },
  totalHeaderText: {
    color: '#FFD27A',
  },
  dataRow: {
    flexDirection: 'row',
    height: ROW_HEIGHT,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 0.5,
    borderBottomColor: '#E0E0DC',
  },
  ourBg: {
    backgroundColor: '#F4F5F8',
  },
  dataCell: {
    width: COL_WIDTH,
    height: ROW_HEIGHT,
    justifyContent: 'center',
    alignItems: 'flex-end',
    paddingHorizontal: 10,
    borderLeftWidth: 0.5,
    borderLeftColor: '#E0E0DC',
  },
  dataCellText: {
    color: '#262626',
    fontSize: 12,
  },
  theirCostText: {
    color: '#C41400',
    fontWeight: '600',
  },
  ourCostText: {
    color: '#2F6FB0',
    fontWeight: '700',
  },
  totalCol: {
    backgroundColor: '#E8E8E4',
  },
  totalCellText: {
    fontWeight: '700',
  },
  rowDivider: {
    height: 2,
    backgroundColor: '#E0E0DC',
  },

  // ── Section 2: edit mode ──
  editHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
    gap: 8,
  },
  editCountBadge: {
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    backgroundColor: '#E8E8E4',
    borderWidth: 0.5,
    borderColor: '#E0E0DC',
  },
  editCountBadgeDirty: {
    backgroundColor: '#FFD27A22',
    borderColor: '#FFD27A66',
  },
  editCountText: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    color: '#8E8A85',
  },
  editCountTextDirty: {
    color: '#2F6FB0',
  },
  editList: {
    gap: 8,
  },
  editCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 0.5,
    borderColor: '#E0E0DC',
    overflow: 'hidden',
  },
  editCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 0.5,
    borderBottomColor: '#F4F5F8',
    gap: 10,
  },
  editCardName: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: '#262626',
    lineHeight: 18,
  },
  editCatBadge: {
    borderRadius: 6,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  editCatText: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  editFieldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 0.5,
    borderBottomColor: '#F4F5F8',
    gap: 10,
  },
  editFieldRowChanged: {
    backgroundColor: '#FFD27A0A',
  },
  editFieldLabel: {
    width: 72,
    fontSize: 12,
    color: '#8E8A85',
    fontWeight: '500',
  },
  editFieldLabelChanged: {
    color: '#2F6FB0',
    fontWeight: '700',
  },
  editFieldInput: {
    flex: 1,
    height: 32,
    borderRadius: 6,
    borderWidth: 0.5,
    borderColor: '#E0E0DC',
    backgroundColor: '#F8F8F5',
    paddingHorizontal: 8,
    fontSize: 13,
    fontWeight: '600',
    color: '#262626',
    textAlign: 'right',
  },
  editFieldInputChanged: {
    borderColor: '#FFD27A',
    backgroundColor: '#FFF8E8',
    color: '#1F2A44',
  },
  editFieldDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#FFD27A',
  },

  // ── Section 3: summary card ──
  summaryCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 0.5,
    borderColor: '#E0E0DC',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 0.5,
    borderBottomColor: '#E0E0DC',
  },
  summaryLabel: {
    color: '#262626',
    fontSize: 14,
    fontWeight: '500',
  },
  summaryPair: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  theirVal: {
    color: '#C41400',
    fontSize: 14,
    fontWeight: '600',
  },
  ourVal: {
    color: '#2F6FB0',
    fontSize: 14,
    fontWeight: '700',
  },
  arrowText: {
    color: '#645E58',
    fontSize: 14,
    fontWeight: '700',
  },
  summarySep: {
    height: 1,
    backgroundColor: '#E0E0DC',
  },
  summaryBig: {
    fontSize: 16,
    fontWeight: '700',
    fontFamily: 'Georgia',
  },
  theirTotalColor: {
    color: '#C41400',
  },
  ourTotalColor: {
    color: '#1F2A44',
  },
  summaryPct: {
    color: '#262626',
    fontSize: 15,
    fontWeight: '600',
  },
  annualHero: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 20,
    backgroundColor: '#FFD27A',
  },
  annualLabel: {
    color: '#1F2A44',
    fontSize: 13,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  annualValue: {
    color: '#1F2A44',
    fontSize: 18,
    fontWeight: '800',
    fontFamily: 'Georgia',
  },

  // ── Bottom buttons ──
  csvWrapper: {
    paddingHorizontal: 20,
    gap: 10,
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
    shadowOpacity: 0.28,
    shadowRadius: 16,
    elevation: 6,
  },
  generateButtonDisabled: {
    opacity: 0.5,
  },
  generateButtonText: {
    color: '#FFD27A',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  csvButton: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#1F2A4444',
  },
  csvButtonText: {
    color: '#1F2A44',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
});
