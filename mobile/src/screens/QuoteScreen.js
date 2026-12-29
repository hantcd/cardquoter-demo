import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  SafeAreaView,
  Share,
  Modal,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

function fmt(value) {
  if (value == null) return '—';
  return `€${Number(value).toFixed(2)}`;
}

export default function QuoteScreen({ route, navigation }) {
  const insets = useSafeAreaInsets();
  const { quote, lastRates, feeItems: routeFeeItems } = route.params;

  const saving     = (quote.monthly_saving ?? 0) * 12;
  const theirTotal = quote.their_costs?.grand_total ?? 0;
  const ourTotal   = quote.our_costs?.grand_total ?? 0;
  const savingPct  = quote.saving_percentage != null ? Number(quote.saving_percentage).toFixed(1) : null;
  const breakdown  = quote.our_costs?.breakdown ?? [];

  const annualSaving  = saving;
  const monthlySaving = quote.monthly_saving ?? 0;

  const defaultMessage = [
    'Hi,',
    '',
    'Many thanks for meeting me today, I appreciate it.',
    '',
    `We can save you ${Number(savingPct ?? 0).toFixed(2)}% ` +
    `compared to your bill. Your current bill of ` +
    `€${Number(theirTotal).toFixed(2)} will reduce to ` +
    `€${Number(ourTotal).toFixed(2)}, saving you ` +
    `€${Number(annualSaving).toFixed(2)} per year.`,
  ].join('\n');

  const [shareVisible, setShareVisible] = useState(false);
  const [shareMessage, setShareMessage] = useState('');

  function handleEditRates() {
    navigation.navigate('EditRates', {
      statementId: quote.statement_id,
      quote: quote,
      currentRates: lastRates ?? null,
    });
  }

  function handleBreakdown() {
    navigation.navigate('Breakdown', {
      quote,
      statementId: quote.statement_id,
      feeItems: routeFeeItems ?? [],
    });
  }

  function handleShare() {
    setShareMessage(defaultMessage);
    setShareVisible(true);
  }

  async function handleSend() {
    setShareVisible(false);
    await Share.share({ message: shareMessage });
  }

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.container}>

        {/* Hero */}
        <View style={styles.hero}>
          <Text style={styles.heroLabel}>Annual saving</Text>
          <Text style={styles.heroAmount}>{fmt(saving)}</Text>
          {savingPct && (
            <View style={styles.pctBadge}>
              <Text style={styles.pctText}>{savingPct}% less</Text>
            </View>
          )}
        </View>

        {/* Totals comparison */}
        <View style={styles.totalsRow}>
          <View style={styles.totalBox}>
            <Text style={styles.totalLabel}>Their total</Text>
            <Text style={[styles.totalValue, styles.theirValue]}>{fmt(theirTotal)}</Text>
          </View>
          <View style={styles.totalDivider} />
          <View style={styles.totalBox}>
            <Text style={styles.totalLabel}>Our total</Text>
            <Text style={[styles.totalValue, styles.ourValue]}>{fmt(ourTotal)}</Text>
          </View>
        </View>

        {/* Spacer */}
        <View style={styles.spacer} />

        {/* Footer buttons */}
        <View style={[styles.footer, { marginBottom: insets.bottom + 40 }]}>
          <TouchableOpacity style={styles.editRatesButton} onPress={handleEditRates}>
            <Text style={styles.editRatesButtonText}>Edit Rates</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.breakdownButton} onPress={handleBreakdown}>
            <Text style={styles.breakdownButtonText}>Full Breakdown</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.shareButton} onPress={handleShare}>
            <Text style={styles.shareButtonText}>Share Summary</Text>
          </TouchableOpacity>
        </View>

      </View>

      <Modal
        visible={shareVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setShareVisible(false)}
      >
        <SafeAreaView style={styles.modalSafe}>

          <View style={styles.modalHeader}>
            <TouchableOpacity onPress={() => setShareVisible(false)}>
              <Text style={styles.modalCancel}>Cancel</Text>
            </TouchableOpacity>
            <Text style={styles.modalTitle}>Share Summary</Text>
            <TouchableOpacity onPress={handleSend}>
              <Text style={styles.modalSend}>Send</Text>
            </TouchableOpacity>
          </View>

          <TextInput
            style={styles.modalInput}
            value={shareMessage}
            onChangeText={setShareMessage}
            multiline
            autoFocus
            textAlignVertical="top"
            scrollEnabled
          />

        </SafeAreaView>
      </Modal>

    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#F4F5F8',
  },
  container: {
    flex: 1,
    paddingHorizontal: 20,
  },
  hero: {
    alignItems: 'center',
    paddingVertical: 40,
  },
  heroLabel: {
    color: '#645E58',
    fontSize: 10,
    letterSpacing: 2.5,
    textTransform: 'uppercase',
    marginBottom: 12,
  },
  heroAmount: {
    color: '#2F6FB0',
    fontSize: 64,
    fontWeight: '800',
    letterSpacing: -2,
    fontFamily: 'Georgia',
  },
  pctBadge: {
    marginTop: 16,
    backgroundColor: '#FFD27A22',
    borderRadius: 24,
    paddingHorizontal: 20,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#FFD27A44',
  },
  pctText: {
    color: '#855300',
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  totalsRow: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E0E0DC',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 3,
  },
  totalBox: {
    flex: 1,
    padding: 20,
    alignItems: 'center',
  },
  totalDivider: {
    width: 1,
    backgroundColor: '#E0E0DC',
  },
  totalLabel: {
    color: '#645E58',
    fontSize: 10,
    marginBottom: 8,
    textTransform: 'uppercase',
    letterSpacing: 1.5,
  },
  totalValue: {
    fontSize: 24,
    fontWeight: '700',
    fontFamily: 'Georgia',
  },
  theirValue: {
    color: '#C41400',
  },
  ourValue: {
    color: '#2F6FB0',
  },
  spacer: {
    flex: 1,
  },
  footer: {
    gap: 12,
  },
  breakdownButton: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#1F2A4444',
  },
  breakdownButtonText: {
    color: '#1F2A44',
    fontSize: 16,
    fontWeight: '700',
  },
  editRatesButton: {
    backgroundColor: '#1F2A44',
    borderRadius: 16,
    paddingVertical: 20,
    alignItems: 'center',
    shadowColor: '#1F2A44',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.3,
    shadowRadius: 20,
    elevation: 8,
  },
  editRatesButtonText: {
    color: '#FFD27A',
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  shareButton: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    paddingVertical: 18,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#1F2A4444',
  },
  shareButtonText: {
    color: '#1F2A44',
    fontSize: 16,
    fontWeight: '700',
  },
  modalSafe: {
    flex: 1,
    backgroundColor: '#F4F5F8',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 0.5,
    borderBottomColor: '#E0E0DC',
    backgroundColor: '#FFFFFF',
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#262626',
  },
  modalCancel: {
    fontSize: 15,
    color: '#645E58',
  },
  modalSend: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1F2A44',
  },
  modalInput: {
    flex: 1,
    margin: 16,
    padding: 16,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 0.5,
    borderColor: '#E0E0DC',
    fontSize: 15,
    color: '#262626',
    lineHeight: 24,
  },
});
