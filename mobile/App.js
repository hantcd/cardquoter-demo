import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StatusBar } from 'expo-status-bar';

import UploadScreen from './src/screens/UploadScreen';
import QuoteScreen from './src/screens/QuoteScreen';
import EditRatesScreen from './src/screens/EditRatesScreen';
import CategoryReviewScreen from './src/screens/CategoryReviewScreen';
import BreakdownScreen from './src/screens/BreakdownScreen';

const Stack = createNativeStackNavigator();

export default function App() {
  return (
    <NavigationContainer>
      <StatusBar style="dark" />
      <Stack.Navigator
        screenOptions={{
          headerStyle: { backgroundColor: '#F4F5F8' },
          headerTintColor: '#1F2A44',
          headerTitleStyle: { fontWeight: '700', color: '#262626' },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: '#F4F5F8' },
        }}
      >
        <Stack.Screen
          name="Upload"
          component={UploadScreen}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="CategoryReview"
          component={CategoryReviewScreen}
          options={{ title: 'Review Fees' }}
        />
        <Stack.Screen
          name="Quote"
          component={QuoteScreen}
          options={{ title: 'Your Quote' }}
        />
        <Stack.Screen
          name="EditRates"
          component={EditRatesScreen}
          options={{
            title: 'Edit Rates',
            headerStyle: { backgroundColor: '#F4F5F8' },
            headerTintColor: '#1F2A44',
            headerTitleStyle: { fontWeight: '700', color: '#262626' },
          }}
        />
        <Stack.Screen
          name="Breakdown"
          component={BreakdownScreen}
          options={{
            title: 'Full Breakdown',
            presentation: 'modal',
            headerStyle: { backgroundColor: '#F4F5F8' },
            headerTintColor: '#1F2A44',
            headerTitleStyle: { fontWeight: '700', color: '#262626' },
          }}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
