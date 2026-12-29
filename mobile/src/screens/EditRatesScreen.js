import React, { useState, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  SafeAreaView,
  ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { generateQuote } from '../api';

// ─── Rate constants (mirrors DEFAULT_RATE_CARD in rate_engine.py) ─────────────

const DEFAULT = {
  debit:             0.45,
  credit:            0.95,
  commercial_debit:  1.65,
  commercial_credit: 1.85,
  international:     2.20,
  amex:              1.75,
  auth_fee_cents:    4,
  terminal_monthly:  12.00,
  dcc_rebate:        0.50,
};

const RATE_MIN = {
  debit:             0.30,
  credit:            0.60,
  commercial_debit:  1.25,
  commercial_credit: 1.45,
  international:     1.95,
  amex:              1.60,
  auth_fee_cents:    1,
  dcc_rebate:        0.00,
};

const AUTH_MAX = 8;

// ─── Local quote engine (mirrors calculate_our_costs in rate_engine.py) ───────
//
// Uses volumes already back-calculated by the backend and stored in
// quote.our_costs.breakdown. Aggregates multiple fee lines per category.
// Does NOT call the backend on each keystroke.

function calculateLiveQuote(rates, quote) {
  const breakdown     = quote?.our_costs?.breakdown ?? [];
  const txnCount      = quote?.their_costs?.transaction_count ?? 0;
  const theirGrandTotal = quote?.their_costs?.grand_total     ?? 0;
  const theirTerminalStmt = quote?.their_costs?.terminal_total ?? 0;

  // Their total adjustment — only changes when their_terminal override is set
  const adjustedTheirTotal = rates.their_terminal > 0
    ? Math.round((theirGrandTotal - theirTerminalStmt + rates.their_terminal) * 100) / 100
    : theirGrandTotal;

  // Aggregate volumes and their_amounts per card category from breakdown
  const CARD_CATS = [
    'debit', 'credit', 'commercial_debit', 'commercial_credit', 'international', 'amex',
  ];

  let cardFeesTotal = 0;
  const liveBreakdown = [];

  for (const cat of CARD_CATS) {
    const items = breakdown.filter(b => b.category === cat);
    if (items.length === 0) continue;

    const newRate = rates[cat] ?? DEFAULT[cat];
    let theirAmt = 0;
    let ourAmt   = 0;
    let volTotal = 0;
    let hasVol   = true;

    for (const item of items) {
      const vol = item.volume ?? null;
      const their = item.their_amount ?? 0;
      theirAmt += their;
      if (vol !== null && vol > 0) {
        volTotal += vol;
        ourAmt   += vol * (newRate / 100);
      } else {
        hasVol = false;
        ourAmt += their; // cannot re-rate without volume — hold at their cost
      }
    }

    cardFeesTotal += ourAmt; // round the total, not each category, as the server does

    liveBreakdown.push({
      category:  cat,
      volume:    hasVol ? volTotal : null,
      their_cost: Math.round(theirAmt * 100) / 100,
      our_cost:   Math.round(ourAmt * 100) / 100,
      rate:       newRate,
    });
  }

  // DCC rebate — reduces card fees total
  const dccRate    = rates.dcc_rebate ?? DEFAULT.dcc_rebate;
  const intlItem   = liveBreakdown.find(b => b.category === 'international');
  const intlVol    = intlItem?.volume ?? 0;
  const dccRebate  = intlVol > 0
    ? Math.round(intlVol * (dccRate / 100) * 100) / 100
    : 0;
  cardFeesTotal = Math.max(0, Math.round((cardFeesTotal - dccRebate) * 100) / 100);

  // Auth and terminal
  const authCost     = Math.round(txnCount * (rates.auth_fee_cents / 100) * 100) / 100;
  const terminalCost = Math.round(rates.our_terminal * rates.terminal_count * 100) / 100;

  const ourTotal      = Math.round((cardFeesTotal + authCost + terminalCost) * 100) / 100;
  const monthlySaving = Math.round((adjustedTheirTotal - ourTotal) * 100) / 100;
  const annualSaving  = Math.round(monthlySaving * 12 * 100) / 100;
  const savingPct     = adjustedTheirTotal > 0
    ? Math.round(monthlySaving / adjustedTheirTotal * 100 * 100) / 100
    : 0;

  return { ourTotal, theirTotal: adjustedTheirTotal, monthlySaving, annualSaving, savingPct };
}

// ─── RateField — stepper + text input ────────────────────────────────────────

function RateField({ label, value, onChange, step, min, suffix, hint, hasWarning, warningText }) {
  // Local display state handles mid-typing gracefully
  const [display, setDisplay] = React.useState(() =>
    typeof value === 'number' ? String(value) : ''
  );

  // Sync display when parent value changes (e.g. Reset)
  const prevValue = React.useRef(value);
  if (prevValue.current !== value) {
    prevValue.current = value;
    const next = typeof value === 'number' ? String(value) : '';
    if (next !== display) setDisplay(next);
  }

  const decrement = useCallback(() => {
    const raw  = parseFloat(display) || 0;
    const next = parseFloat((raw - step).toFixed(4));
    const clamped = min !== undefined ? Math.max(min, next) : next;
    setDisplay(String(clamped));
    onChange(clamped);
  }, [display, step, min, onChange]);

  const increment = useCallback(() => {
    const raw  = parseFloat(display) || 0;
    const next = parseFloat((raw + step).toFixed(4));
    setDisplay(String(next));
    onChange(next);
  }, [display, step, onChange]);

  const handleText = useCallback((text) => {
    setDisplay(text);
    const n = parseFloat(text);
    if (!isNaN(n)) onChange(n);
  }, [onChange]);

  return (
    <View>
      <View style={rf.row}>
        <View style={rf.meta}>
          <Text style={rf.label}>{label}</Text>
          {hint ? <Text style={rf.hint}>{hint}</Text> : null}
        </View>
        <View style={rf.stepper}>
          <TouchableOpacity
            style={rf.stepBtn}
            onPress={decrement}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Text style={rf.stepBtnText}>−</Text>
          </TouchableOpacity>
          <TextInput
            style={[rf.input, hasWarning && rf.inputWarning]}
            value={display}
            onChangeText={handleText}
            keyboardType="decimal-pad"
            selectTextOnFocus
          />
          <TouchableOpacity
            style={rf.stepBtn}
            onPress={increment}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Text style={rf.stepBtnText}>+</Text>
          </TouchableOpacity>
          <Text style={rf.suffix}>{suffix}</Text>
        </View>
      </View>
      {hasWarning && warningText ? (
        <Text style={rf.warningText}>{warningText}</Text>
      ) : null}
    </View>
  );
}

// ─── Screen ───────────────────────────────────────────────────────────────────

export default function EditRatesScreen({ route, navigation }) {
  const insets = useSafeAreaInsets();
  const { statementId, quote, currentRates } = route.params ?? {};

  const [rates, setRates] = useState({
    debit:             currentRates?.debit              ?? DEFAULT.debit,
    credit:            currentRates?.credit             ?? DEFAULT.credit,
    commercial_debit:  currentRates?.commercial_debit   ?? DEFAULT.commercial_debit,
    commercial_credit: currentRates?.commercial_credit  ?? DEFAULT.commercial_credit,
    international:     currentRates?.international      ?? DEFAULT.international,
    amex:              currentRates?.amex               ?? DEFAULT.amex,
    auth_fee_cents:    currentRates?.auth_fee_cents     ?? DEFAULT.auth_fee_cents,
    our_terminal:      currentRates?.our_terminal ?? currentRates?.terminal_monthly ?? DEFAULT.terminal_monthly,
    their_terminal:    currentRates?.their_terminal ?? currentRates?.their_terminal_monthly ?? 0,
    terminal_count:    currentRates?.terminal_count     ?? 1,
    dcc_rebate:        currentRates?.dcc_rebate         ?? DEFAULT.dcc_rebate,
  });

  const [generating, setGenerating] = useState(false);
  const [error, setError]           = useState(null);

  const setRate = useCallback((key, value) => {
    setRates(r => ({ ...r, [key]: value }));
  }, []);

  // Live recalculation — pure local, no API call
  const liveQuote = useMemo(
    () => calculateLiveQuote(rates, quote),
    [rates, quote]
  );

  // Card turnover per category — summed from breakdown volumes
  const cardVolumes = useMemo(() => {
    const breakdown = quote?.our_costs?.breakdown ?? quote?.breakdown ?? [];
    const vols = {};
    for (const item of breakdown) {
      if (!item.category || item.volume == null) continue;
      vols[item.category] = (vols[item.category] ?? 0) + item.volume;
    }
    return vols;
  }, [quote]);

  function fmtVol(v) {
    if (!v) return '€0 Turnover';
    if (v >= 1000) return `€${(v / 1000).toFixed(1)}k Turnover`;
    return `€${v.toFixed(0)} Turnover`;
  }

  // Warning predicates
  const hasRateWarning  = cat => RATE_MIN[cat] !== undefined && rates[cat] < RATE_MIN[cat];
  const hasAuthWarning  = () => rates.auth_fee_cents < RATE_MIN.auth_fee_cents || rates.auth_fee_cents > AUTH_MAX;

  // Generate Final Quote — sends rate override to backend
  async function handleGenerateFinal() {
    setError(null);
    setGenerating(true);
    try {
      const rateCardOverride = {
        debit:             { rate: rates.debit },
        credit:            { rate: rates.credit },
        commercial_debit:  { rate: rates.commercial_debit },
        commercial_credit: { rate: rates.commercial_credit },
        international:     { rate: rates.international },
        amex:              { rate: rates.amex },
        auth_fee_cents:    { rate: rates.auth_fee_cents },
        terminal_monthly:  { rate: rates.our_terminal },
        dcc_rebate:        { rate: rates.dcc_rebate },
      };
      const result = await generateQuote(
        statementId,
        rateCardOverride,
        rates.their_terminal,
        rates.terminal_count,
      );
      navigation.navigate('Quote', { quote: result, lastRates: rates });
    } catch (err) {
      setError(err.message);
    } finally {
      setGenerating(false);
    }
  }

  function handleReset() {
    setRates({
      debit:             DEFAULT.debit,
      credit:            DEFAULT.credit,
      commercial_debit:  DEFAULT.commercial_debit,
      commercial_credit: DEFAULT.commercial_credit,
      international:     DEFAULT.international,
      amex:              DEFAULT.amex,
      auth_fee_cents:    DEFAULT.auth_fee_cents,
      our_terminal:      DEFAULT.terminal_monthly,
      their_terminal:    0,
      terminal_count:    1,
      dcc_rebate:        DEFAULT.dcc_rebate,
    });
    setError(null);
  }

  // Format helpers
  function fmtAmt(v) {
    if (v == null) return '—';
    return `€${Number(v).toFixed(2)}`;
  }
  function fmtLarge(v) {
    if (v == null) return '—';
    const [int, dec] = Number(v).toFixed(2).split('.');
    return `€${int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${dec ? '.' + dec : ''}`;
  }

  return (
    <SafeAreaView style={styles.safe}>

      {/* ── Live summary card — always visible, above ScrollView ── */}
      <View style={styles.summaryCard}>
        <View style={styles.summaryRow}>
          <View style={styles.summaryCell}>
            <Text style={styles.summaryLabel}>Our total</Text>
            <Text style={[styles.summaryValue, styles.ourTotalColor]}>
              {fmtAmt(liveQuote.ourTotal)}
            </Text>
          </View>
          <View style={styles.summarySep} />
          <View style={styles.summaryCell}>
            <Text style={styles.summaryLabel}>Their total</Text>
            <Text style={[styles.summaryValue, styles.theirTotalColor]}>
              {fmtAmt(liveQuote.theirTotal)}
            </Text>
          </View>
        </View>
        <View style={styles.summaryDivider} />
        <View style={styles.summaryRow}>
          <View style={styles.summaryCell}>
            <Text style={styles.summaryLabel}>% saving</Text>
            <Text style={styles.summaryValue}>
              {liveQuote.savingPct != null ? `${liveQuote.savingPct.toFixed(1)}%` : '—'}
            </Text>
          </View>
          <View style={styles.summarySep} />
          <View style={styles.summaryCell}>
            <Text style={styles.summaryLabel}>Annual saving</Text>
            <Text style={[styles.summaryValue, styles.annualSavingValue]}>
              {fmtLarge(liveQuote.annualSaving)}
            </Text>
          </View>
        </View>
      </View>

      {/* ── Rate sections ── */}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >

        {/* Our Rates */}
        <Text style={styles.sectionHeader}>Our Rates</Text>
        <View style={styles.card}>
          {[
            { key: 'debit',             label: 'Debit' },
            { key: 'credit',            label: 'Credit' },
            { key: 'commercial_debit',  label: 'Commercial Debit' },
            { key: 'commercial_credit', label: 'Commercial Credit' },
            { key: 'international',     label: 'International' },
            { key: 'amex',              label: 'Amex' },
          ].map((f, i, arr) => (
            <View key={f.key} style={[styles.fieldWrap, i < arr.length - 1 && styles.fieldBorder]}>
              <RateField
                label={f.label}
                value={rates[f.key]}
                onChange={v => setRate(f.key, v)}
                step={0.05}
                min={0}
                suffix="%"
                hint={fmtVol(cardVolumes[f.key])}
                hasWarning={hasRateWarning(f.key)}
                warningText={`Below minimum (${RATE_MIN[f.key]}%)`}
              />
            </View>
          ))}
        </View>

        {/* Fees */}
        <Text style={styles.sectionHeader}>Fees</Text>
        <View style={styles.card}>
          <View style={[styles.fieldWrap, styles.fieldBorder]}>
            <RateField
              label="Auth fee"
              value={rates.auth_fee_cents}
              onChange={v => setRate('auth_fee_cents', v)}
              step={0.5}
              min={0}
              suffix="¢"
              hint={`guardrail ${RATE_MIN.auth_fee_cents}–${AUTH_MAX}¢`}
              hasWarning={hasAuthWarning()}
              warningText={
                rates.auth_fee_cents < RATE_MIN.auth_fee_cents
                  ? `Below minimum (${RATE_MIN.auth_fee_cents}¢)`
                  : `Exceeds maximum (${AUTH_MAX}¢)`
              }
            />
          </View>
          <View style={[styles.fieldWrap, styles.fieldBorder]}>
            <RateField
              label="Our terminal"
              value={rates.our_terminal}
              onChange={v => setRate('our_terminal', v)}
              step={0.5}
              min={0}
              suffix="€/mo"
              hint="per terminal per month"
              hasWarning={false}
            />
          </View>
          <View style={[styles.fieldWrap, styles.fieldBorder]}>
            <RateField
              label="No. of terminals"
              value={rates.terminal_count}
              onChange={v => setRate('terminal_count', Math.max(1, Math.round(v)))}
              step={1}
              min={1}
              suffix="terminals"
              hasWarning={false}
            />
          </View>
          <View style={styles.fieldWrap}>
            <RateField
              label="DCC rebate"
              value={rates.dcc_rebate}
              onChange={v => setRate('dcc_rebate', v)}
              step={0.05}
              min={0}
              suffix="%"
              hint="reduces merchant's international cost"
              hasWarning={rates.dcc_rebate < 0}
              warningText="DCC rebate cannot be negative"
            />
          </View>
        </View>

        {/* Their Fees */}
        <Text style={styles.sectionHeader}>Their Fees (Manual Override)</Text>
        <View style={styles.card}>
          <View style={styles.fieldWrap}>
            <RateField
              label="Their terminal"
              value={rates.their_terminal}
              onChange={v => setRate('their_terminal', v)}
              step={0.5}
              min={0}
              suffix="€/mo"
              hint="Override if not in statement"
              hasWarning={false}
            />
          </View>
        </View>

        {/* Bottom padding so last card clears the fixed footer */}
        <View style={{ height: 8 }} />
      </ScrollView>

      {/* ── Fixed footer — Generate + Reset ── */}
      <View style={[styles.footer, { marginBottom: insets.bottom + 40 }]}>
        {error ? <Text style={styles.footerError}>{error}</Text> : null}
        <TouchableOpacity
          style={[styles.generateButton, generating && styles.generateButtonDisabled]}
          onPress={handleGenerateFinal}
          disabled={generating}
        >
          {generating
            ? <ActivityIndicator color="#FFD27A" />
            : <Text style={styles.generateButtonText}>Generate Final Quote</Text>
          }
        </TouchableOpacity>
        <TouchableOpacity onPress={handleReset}>
          <Text style={styles.resetText}>Reset to defaults</Text>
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
    borderRadius: 14,
    borderWidth: 0.5,
    borderColor: '#E0E0DC',
    marginHorizontal: 16,
    marginTop: 12,
    marginBottom: 8,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 3,
  },
  summaryRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  summaryCell: {
    flex: 1,
  },
  summarySep: {
    width: 0.5,
    backgroundColor: '#E0E0DC',
    marginHorizontal: 16,
  },
  summaryDivider: {
    height: 0.5,
    backgroundColor: '#E0E0DC',
  },
  summaryLabel: {
    fontSize: 11,
    color: '#645E58',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 6,
  },
  summaryValue: {
    fontSize: 20,
    fontWeight: '700',
    color: '#262626',
    fontFamily: 'Georgia',
  },
  ourTotalColor:   { color: '#2F6FB0' },
  theirTotalColor: { color: '#C41400' },
  annualSavingValue: {
    color: '#2F6FB0',
    fontSize: 24,
    fontWeight: '800',
    fontFamily: 'Georgia',
  },

  // Scroll
  scroll: { flex: 1 },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 8,
  },

  // Section header
  sectionHeader: {
    fontSize: 11,
    fontWeight: '700',
    color: '#645E58',
    textTransform: 'uppercase',
    letterSpacing: 0.9,
    marginTop: 24,
    marginBottom: 10,
    marginLeft: 4,
  },

  // Card
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 0.5,
    borderColor: '#E0E0DC',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 2,
  },
  fieldWrap: {
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  fieldBorder: {
    borderBottomWidth: 0.5,
    borderBottomColor: '#E0E0DC',
  },

  // Footer
  footer: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 16,
  },
  footerError: {
    color: '#C41400',
    fontSize: 13,
    textAlign: 'center',
    marginBottom: 8,
    lineHeight: 18,
  },
  generateButton: {
    backgroundColor: '#1F2A44',
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
    shadowColor: '#1F2A44',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 16,
    elevation: 6,
  },
  generateButtonDisabled: { opacity: 0.6 },
  generateButtonText: {
    color: '#FFD27A',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  resetText: {
    color: '#645E58',
    fontSize: 14,
    textAlign: 'center',
    paddingVertical: 12,
  },
});

// RateField styles (separate object for clarity)
const rf = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
  },
  meta: {
    flex: 1,
    gap: 3,
    paddingRight: 12,
  },
  label: {
    fontSize: 14,
    color: '#262626',
    fontWeight: '500',
  },
  hint: {
    fontSize: 11,
    color: '#645E58',
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F4F5F8',
    borderWidth: 0.5,
    borderColor: '#E0E0DC',
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepBtnText: {
    fontSize: 18,
    color: '#262626',
    lineHeight: 22,
  },
  input: {
    width: 72,
    height: 36,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 0.5,
    borderColor: '#E0E0DC',
    textAlign: 'center',
    fontSize: 15,
    fontWeight: '600',
    color: '#262626',
    padding: 0,
  },
  inputWarning: {
    color: '#C41400',
    borderColor: '#C4140044',
  },
  suffix: {
    fontSize: 12,
    color: '#645E58',
    minWidth: 32,
  },
  warningText: {
    fontSize: 11,
    color: '#C41400',
    marginTop: 4,
    marginLeft: 2,
  },
});
