import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Animated,
  Easing,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as DocumentPicker from 'expo-document-picker';
import { uploadStatement, extractFees, pollExtractionStatus } from '../api';

export default function UploadScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const [status, setStatus] = useState(null); // null | 'uploading' | 'extracting'
  const [error, setError]   = useState(null);
  const [progressMessage, setProgressMessage] = useState('');

  const progressAnim = useRef(new Animated.Value(0)).current;
  const runningAnim  = useRef(null);
  const wasLoading   = useRef(false);

  const busy = status !== null;

  useEffect(() => {
    // Stop any in-flight animation before starting the next phase
    if (runningAnim.current) {
      runningAnim.current.stop();
      runningAnim.current = null;
    }

    if (status === 'uploading') {
      wasLoading.current = true;
      progressAnim.setValue(0);
      runningAnim.current = Animated.timing(progressAnim, {
        toValue: 0.85,
        duration: 8000,
        easing: Easing.out(Easing.quad),
        useNativeDriver: false,
      });
      runningAnim.current.start();

    } else if (status === 'extracting') {
      runningAnim.current = Animated.timing(progressAnim, {
        toValue: 0.97,
        duration: 15000,
        easing: Easing.linear,
        useNativeDriver: false,
      });
      runningAnim.current.start();

    } else if (status === null && wasLoading.current) {
      // Flow complete — sweep to 100% then vanish
      wasLoading.current = false;
      runningAnim.current = Animated.timing(progressAnim, {
        toValue: 1.0,
        duration: 200,
        easing: Easing.linear,
        useNativeDriver: false,
      });
      runningAnim.current.start(() => {
        progressAnim.setValue(0);
        runningAnim.current = null;
      });
    }
  }, [status]);

  const barWidth = progressAnim.interpolate({
    inputRange:  [0, 1],
    outputRange: ['0%', '100%'],
  });

  async function handlePDF() {
    setError(null);
    let result;
    try {
      result = await DocumentPicker.getDocumentAsync({
        type: 'application/pdf',
        copyToCacheDirectory: true,
      });
    } catch {
      return;
    }

    if (result.canceled) return;

    const asset = result.assets[0];
    await process(asset.uri, asset.name, 'application/pdf');
  }

  async function process(uri, name, mimeType) {
    let interval = null;
    try {
      setStatus('uploading');
      const { file_id, statement_id } = await uploadStatement(uri, name, mimeType);

      setStatus('extracting');
      interval = setInterval(async () => {
        try {
          const s = await pollExtractionStatus(statement_id);
          if (s.progress) setProgressMessage(s.progress);
        } catch (_) {}
      }, 2000);

      const { acquirer, fee_items } = await extractFees(file_id);

      clearInterval(interval);
      interval = null;
      setStatus(null);
      navigation.navigate('CategoryReview', { statementId: statement_id, feeItems: fee_items, quote: null });
    } catch (err) {
      if (interval) clearInterval(interval);
      setStatus(null);
      setError(err.message);
    }
  }

  useEffect(() => {
    let interval = null;
    return () => { if (interval) clearInterval(interval); };
  }, []);

  return (
    <View style={styles.container}>
      <View style={styles.hero}>
        <Text style={styles.logo}>Card<Text style={styles.logoAccent}>Quoter</Text></Text>
        <Text style={styles.tagline}>Instant merchant service comparisons</Text>
      </View>

      {busy ? (
        <View style={styles.loadingBox}>
          {/* Progress bar track */}
          <View style={styles.progressTrack}>
            <Animated.View style={[styles.progressBar, { width: barWidth }]} />
          </View>
          <Text style={styles.statusText}>
            {status === 'uploading' ? 'Uploading...' : (progressMessage || 'Extracting fees...')}
          </Text>
        </View>
      ) : (
        <View style={[styles.buttonGroup, { marginBottom: insets.bottom + 40 }]}>
          <TouchableOpacity style={styles.primaryButton} onPress={handlePDF}>
            <Text style={styles.primaryButtonText}>Pick PDF</Text>
          </TouchableOpacity>
        </View>
      )}

      {error && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F4F5F8',
    paddingHorizontal: 28,
    justifyContent: 'center',
  },
  hero: {
    alignItems: 'center',
    marginBottom: 72,
  },
  logo: {
    fontSize: 52,
    fontWeight: '800',
    color: '#2F6FB0',
    letterSpacing: -2,
  },
  logoAccent: {
    color: '#1F2A44',
  },
  tagline: {
    fontSize: 10,
    color: '#645E58',
    marginTop: 14,
    letterSpacing: 2.5,
    textTransform: 'uppercase',
  },
  buttonGroup: {
    gap: 12,
  },
  primaryButton: {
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
  primaryButtonText: {
    color: '#FFD27A',
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  loadingBox: {
    paddingVertical: 16,
  },
  progressTrack: {
    width: '100%',
    height: 2,
    backgroundColor: '#E0E0DC',
    borderRadius: 1,
    overflow: 'hidden',
  },
  progressBar: {
    height: 2,
    backgroundColor: '#1F2A44',
    borderRadius: 1,
  },
  statusText: {
    color: '#645E58',
    fontSize: 13,
    textAlign: 'center',
    marginTop: 16,
  },
  errorBox: {
    marginTop: 32,
    backgroundColor: '#FFF5F5',
    borderRadius: 14,
    padding: 18,
    borderWidth: 1,
    borderColor: '#C4140044',
  },
  errorText: {
    color: '#C41400',
    fontSize: 13,
    lineHeight: 20,
  },
});
