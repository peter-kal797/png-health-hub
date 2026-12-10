import React, { useState, useEffect } from 'react';
import { StyleSheet, Text, View, TextInput, TouchableOpacity, Alert, ActivityIndicator, FlatList, ScrollView } from 'react-native';
import { NavigationContainer, useIsFocused } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import axios from 'axios';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { CameraView, useCameraPermissions } from 'expo-camera';

const BACKEND_URL = "https://png-health-backend.onrender.com";
const Stack = createNativeStackNavigator();

// ==========================================
// 1. LOGIN SCREEN
// ==========================================
function LoginScreen({ navigation }) {
  const [username, setUsername] = useState('dr_demo');
  const [password, setPassword] = useState('demo1234');
  const [loading, setLoading] = useState(false);

  const handleLogin = async () => {
    setLoading(true);
    try {
      const response = await axios.post(`${BACKEND_URL}/api/v1/auth/login`, { username, password });
      const { access_token, full_name } = response.data;
      
      await SecureStore.setItemAsync('hub_jwt', access_token);
      await SecureStore.setItemAsync('hub_user_name', full_name);
      
      Alert.alert("Success", "Welcome, " + full_name + "!");
      navigation.replace('Dashboard');
    } catch (error) {
      Alert.alert("Login Failed", error.response?.data?.detail || "Network error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>PNG HealthLink</Text>
      <Text style={styles.subtitle}>Mobile Clinical Portal</Text>
      <TextInput style={styles.input} placeholder="Username" value={username} onChangeText={setUsername} autoCapitalize="none" />
      <TextInput style={styles.input} placeholder="Password" value={password} onChangeText={setPassword} secureTextEntry />
      <TouchableOpacity style={styles.button} onPress={handleLogin} disabled={loading}>
        {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Secure Login</Text>}
      </TouchableOpacity>
    </View>
  );
}

// ==========================================
// 2. DASHBOARD (PATIENT SEARCH + SYNC)
// ==========================================
function DashboardScreen({ navigation }) {
  const [query, setQuery] = useState('');
  const [patients, setPatients] = useState([]);
  const [loading, setLoading] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener(state => {
      setIsOffline(!state.isConnected);
    });
    checkPendingQueue();
    return () => unsubscribe();
  }, []);

  const checkPendingQueue = async () => {
    const queue = await AsyncStorage.getItem('offline_encounters');
    if (queue) {
      setPendingCount(JSON.parse(queue).length);
    } else {
      setPendingCount(0);
    }
  };

  const syncOfflineData = async () => {
    const queueStr = await AsyncStorage.getItem('offline_encounters');
    if (!queueStr) return;
    const queue = JSON.parse(queueStr);
    const token = await SecureStore.getItemAsync('hub_jwt');
    let successCount = 0;

    for (const enc of queue) {
      try {
        await axios.post(`${BACKEND_URL}/api/v1/encounters`, enc, {
          headers: { Authorization: `Bearer ${token}` }
        });
        successCount++;
      } catch (e) { console.error("Sync failed for", enc.patient_id); }
    }

    if (successCount === queue.length) {
      await AsyncStorage.removeItem('offline_encounters');
      Alert.alert("Sync Complete", "Successfully synced " + successCount + " encounters.");
    } else {
      const remaining = queue.slice(successCount);
      await AsyncStorage.setItem('offline_encounters', JSON.stringify(remaining));
      Alert.alert("Partial Sync", "Synced " + successCount + " of " + queue.length + ".");
    }
    checkPendingQueue();
  };

  const searchPatients = async () => {
    if (isOffline) {
      Alert.alert("Offline Mode", "Cannot search the national database while offline.");
      return;
    }
    setLoading(true);
    try {
      const token = await SecureStore.getItemAsync('hub_jwt');
      const response = await axios.get(`${BACKEND_URL}/api/v1/patients?q=${query}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      setPatients(response.data);
    } catch (error) {
      Alert.alert("Error", "Could not fetch patients");
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.statusRow}>
        <Text style={[styles.statusText, { color: isOffline ? '#dc2626' : '#059669' }]}>
          ● {isOffline ? "OFFLINE" : "ONLINE"}
        </Text>
        {pendingCount > 0 && (
          <TouchableOpacity style={styles.syncBtn} onPress={syncOfflineData}>
            <Text style={styles.syncBtnText}>Sync {pendingCount} Pending</Text>
          </TouchableOpacity>
        )}
      </View>

      <Text style={styles.title}>Patient Directory</Text>
      
      <View style={styles.searchRow}>
        <TextInput style={styles.searchInput} placeholder="Search name or ID..." value={query} onChangeText={setQuery} />
        <TouchableOpacity style={styles.searchButton} onPress={searchPatients}>
          <Text style={styles.buttonText}>Search</Text>
        </TouchableOpacity>
      </View>

      <TouchableOpacity 
        style={[styles.button, { backgroundColor: '#059669', marginBottom: 20 }]} 
        onPress={() => navigation.navigate('QRScanner')}
      >
        <Text style={styles.buttonText}>📷 Scan Patient QR</Text>
      </TouchableOpacity>

      {loading ? <ActivityIndicator size="large" color="#1e3a8a" /> : (
        <FlatList
          data={patients}
          keyExtractor={(item) => item.patient_id}
          renderItem={({ item }) => (
            <TouchableOpacity style={styles.patientItem} onPress={() => navigation.navigate('PatientDetails', { patient: item })}>
              <Text style={styles.patientName}>{item.first_name} {item.last_name}</Text>
              <Text style={styles.patientId}>{item.patient_id}</Text>
            </TouchableOpacity>
          )}
        />
      )}
    </View>
  );
}

// ==========================================
// 3. QR SCANNER SCREEN
// ==========================================
function QRScannerScreen({ navigation }) {
  const [permission, requestPermission] = useCameraPermissions();
  const [scanned, setScanned] = useState(false);
  const isFocused = useIsFocused();

  if (!permission) {
    return <View style={styles.container}><ActivityIndicator size="large" color="#1e3a8a" /></View>;
  }

  if (!permission.granted) {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>Camera Access Required</Text>
        <Text style={styles.subtitle}>We need camera access to scan patient QR codes.</Text>
        <TouchableOpacity style={styles.button} onPress={requestPermission}>
          <Text style={styles.buttonText}>Grant Permission</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const handleBarcodeScanned = async ({ data }) => {
    if (scanned) return;
    setScanned(true);
    
    if (data.startsWith("PNG-SP-")) {
      const token = await SecureStore.getItemAsync('hub_jwt');
      try {
        const response = await axios.get(`${BACKEND_URL}/api/v1/patients/${data}`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        // CHANGED: Use navigate instead of replace to keep Dashboard in history
        navigation.navigate('PatientDetails', { patient: response.data });
      } catch (e) {
        Alert.alert("Not Found", "Patient ID not found.");
        setScanned(false);
      }
    } else {
      Alert.alert("Invalid QR", "This is not a PNG HealthLink QR code.");
      setScanned(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      {isFocused && (
        <CameraView
          style={StyleSheet.absoluteFillObject}
          facing="back"
          onBarcodeScanned={scanned ? undefined : handleBarcodeScanned}
          barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
        />
      )}
      
      <View style={styles.scanOverlay}>
        <View style={styles.scanBox} />
        <Text style={styles.scanText}>Align QR Code within the box</Text>
        <TouchableOpacity style={styles.cancelButton} onPress={() => navigation.goBack()}>
          <Text style={styles.buttonText}>Cancel Scan</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

// ==========================================
// 4. PATIENT DETAILS & ENCOUNTER RECORDING
// ==========================================
function PatientDetailsScreen({ route, navigation }) {
  const { patient } = route.params;
  const [symptoms, setSymptoms] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [bp, setBp] = useState('');
  const [loading, setLoading] = useState(false);

  const saveEncounter = async () => {
    if (!symptoms || !diagnosis) {
      Alert.alert("Missing Data", "Symptoms and Diagnosis are required.");
      return;
    }

    const s = symptoms.toLowerCase();
    if (s.includes("fever") && s.includes("chills")) {
      Alert.alert("⚠️ CLINICAL ALERT ⚠️", "Suspected Malaria: Fever + Chills. Please check RDT or refer.");
    } else if (s.includes("cough") && (s.includes("2 weeks") || s.includes("blood"))) {
      Alert.alert("⚠️ CLINICAL ALERT ⚠️", "Suspected TB: Cough > 2 weeks. Please refer immediately.");
    }

    setLoading(true);
    const encounterData = {
      patient_id: patient.patient_id,
      facility_name: "Mobile CHW",
      health_worker_id: "mobile_device",
      symptoms: symptoms,
      diagnosis: diagnosis,
      medications_prescribed: "None",
      blood_pressure: bp,
      temperature: null,
      heart_rate: null,
      weight: null,
      client_event_id: "mobile-" + Date.now() + "-" + Math.random()
    };

    const netState = await NetInfo.fetch();
    
    if (netState.isConnected) {
      try {
        const token = await SecureStore.getItemAsync('hub_jwt');
        await axios.post(`${BACKEND_URL}/api/v1/encounters`, encounterData, {
          headers: { Authorization: `Bearer ${token}` }
        });
        Alert.alert("Success", "Encounter saved to Render!");
        setSymptoms(''); setDiagnosis(''); setBp('');
      } catch (error) {
        Alert.alert("Error", "Failed to save to server. Queuing offline.");
        await queueOffline(encounterData);
      }
    } else {
      await queueOffline(encounterData);
    }
    setLoading(false);
  };

  const queueOffline = async (data) => {
    try {
      const existing = await AsyncStorage.getItem('offline_encounters');
      const queue = existing ? JSON.parse(existing) : [];
      queue.push(data);
      await AsyncStorage.setItem('offline_encounters', JSON.stringify(queue));
      Alert.alert("Offline Mode", "Encounter saved locally. It will sync when back online.");
      setSymptoms(''); setDiagnosis(''); setBp('');
    } catch (e) {
      Alert.alert("Error", "Failed to save offline.");
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>{patient.first_name} {patient.last_name}</Text>
      <Text style={styles.subtitle}>ID: {patient.patient_id}</Text>

      <View style={styles.card}>
        <Text style={styles.label}>Record New Encounter</Text>
        <TextInput style={styles.input} placeholder="Symptoms" value={symptoms} onChangeText={setSymptoms} />
        <TextInput style={styles.input} placeholder="Diagnosis" value={diagnosis} onChangeText={setDiagnosis} />
        <TextInput style={styles.input} placeholder="BP (e.g., 120/80)" value={bp} onChangeText={setBp} />
        <TouchableOpacity style={styles.button} onPress={saveEncounter} disabled={loading}>
          {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Save Encounter</Text>}
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

// ==========================================
// MAIN APP NAVIGATION
// ==========================================
export default function App() {
  return (
    <NavigationContainer>
      <Stack.Navigator screenOptions={{ headerStyle: { backgroundColor: '#1e3a8a' }, headerTintColor: '#fff' }}>
        <Stack.Screen name="Login" component={LoginScreen} options={{ headerShown: false }} />
        <Stack.Screen name="Dashboard" component={DashboardScreen} options={{ title: 'PNG HealthLink' }} />
        <Stack.Screen name="PatientDetails" component={PatientDetailsScreen} options={{ title: 'Patient Record' }} />
        <Stack.Screen name="QRScanner" component={QRScannerScreen} options={{ title: 'Scan QR Code', headerShown: false }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

// ==========================================
// STYLES
// ==========================================
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc', padding: 20 },
  title: { fontSize: 24, fontWeight: 'bold', color: '#1e3a8a', marginBottom: 8, textAlign: 'center', marginTop: 10 },
  subtitle: { fontSize: 14, color: '#64748b', marginBottom: 24, textAlign: 'center' },
  input: { width: '100%', backgroundColor: '#fff', color: '#0f172a', padding: 16, borderRadius: 8, marginBottom: 16, borderWidth: 1, borderColor: '#cbd5e1' },
  button: { width: '100%', backgroundColor: '#1e3a8a', padding: 16, borderRadius: 8, alignItems: 'center', marginTop: 8 },
  buttonText: { color: '#fff', fontWeight: 'bold', fontSize: 16 },
  searchRow: { flexDirection: 'row', gap: 10, marginBottom: 20 },
  searchInput: { flex: 1, backgroundColor: '#fff', color: '#0f172a', padding: 12, borderRadius: 8, borderWidth: 1, borderColor: '#cbd5e1' },
  searchButton: { backgroundColor: '#0ea5e9', paddingHorizontal: 20, justifyContent: 'center', borderRadius: 8 },
  patientItem: { backgroundColor: '#fff', padding: 16, borderRadius: 8, marginBottom: 12, borderWidth: 1, borderColor: '#cbd5e1' },
  patientName: { fontSize: 16, fontWeight: 'bold', color: '#1e3a8a' },
  patientId: { fontSize: 14, color: '#64748b' },
  card: { backgroundColor: '#fff', padding: 20, borderRadius: 12, borderWidth: 1, borderColor: '#cbd5e1', marginTop: 20 },
  label: { fontSize: 16, fontWeight: 'bold', color: '#1e3a8a', marginBottom: 16 },
  statusRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  statusText: { fontSize: 14, fontWeight: 'bold' },
  syncBtn: { backgroundColor: '#f59e0b', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6 },
  syncBtnText: { color: '#fff', fontWeight: 'bold', fontSize: 12 },
  scanOverlay: { flex: 1, backgroundColor: 'transparent', justifyContent: 'center', alignItems: 'center' },
  scanBox: { width: 250, height: 250, borderWidth: 2, borderColor: '#0ea5e9', backgroundColor: 'rgba(0,0,0,0.1)', marginBottom: 20 },
  scanText: { color: '#fff', fontSize: 16, fontWeight: 'bold', marginBottom: 20 },
  cancelButton: { backgroundColor: '#dc2626', paddingVertical: 12, paddingHorizontal: 30, borderRadius: 8 }
});