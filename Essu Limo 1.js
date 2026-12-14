import 'react-native-url-polyfill/auto';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, ScrollView, StyleSheet, Animated,
  PanResponder, Linking, Alert, ActivityIndicator, SafeAreaView, StatusBar,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import * as Location from 'expo-location';

import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config';
const DISPATCH_PHONE = '+14159025556';
const DISPATCH_EMAIL = 'essuyallew@yahoo.com';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { storage: AsyncStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
});

const GOLD = '#C9A96A';
const SEQ = ['Accepted', 'On the way', 'Arrived', 'On board', 'Completed'];
const NEXT = {
  'Accepted': 'Start trip to pickup', 'On the way': 'I’ve arrived at pickup',
  'Arrived': 'Passenger is on board', 'On board': 'Complete trip',
};
const usd = (n) => '$' + (Number(n) || 0).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const tm = (d) => new Date(d).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const day = (d) => new Date(d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const digits = (s) => String(s || '').replace(/\D/g, '');
const initials = (n) => String(n || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
const eta = (d) => {
  const m = Math.round((new Date(d) - Date.now()) / 60000);
  return m <= 0 ? 'Now' : m >= 60 ? `In ${Math.floor(m / 60)} h ${m % 60} min` : `In ${m} min`;
};
const kind = (b) => (/SFO/.test(`${b.pickup} ${b.dropoff}`) ? 'Airport transfer' : b.mode === 'hourly' ? 'Hourly service' : 'Point to point');

function SlideToConfirm({ label, onDone }) {
  const x = useRef(new Animated.Value(0)).current;
  const width = useRef(0);
  const done = useRef(onDone);
  done.current = onDone;
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderMove: (_, g) => x.setValue(Math.max(0, Math.min(g.dx, width.current - 60))),
      onPanResponderRelease: (_, g) => {
        if (g.dx >= width.current - 76) done.current();
        Animated.spring(x, { toValue: 0, useNativeDriver: false }).start();
      },
    })
  ).current;
  return (
    <View style={s.slide} onLayout={(e) => (width.current = e.nativeEvent.layout.width)}>
      <Text style={s.slideText}>{label}</Text>
      <Animated.View style={[s.thumb, { transform: [{ translateX: x }] }]} {...pan.panHandlers}>
        <Text style={{ fontSize: 22, fontWeight: '700' }}>→</Text>
      </Animated.View>
    </View>
  );
}

function Login() {
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true); setErr('');
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: pw });
    if (error) setErr(error.message);
    setBusy(false);
  };
  return (
    <SafeAreaView style={[s.fill, { backgroundColor: '#0d1512', padding: 28, justifyContent: 'center' }]}>
      <Text style={s.brand}>Essu Limo</Text>
      <Text style={s.sub}>EXECUTIVE BLACK CAR · CHAUFFEUR</Text>
      <TextInput style={s.input} placeholder="Email" placeholderTextColor="#7d8a84" autoCapitalize="none"
        keyboardType="email-address" value={email} onChangeText={setEmail} />
      <TextInput style={s.input} placeholder="Password" placeholderTextColor="#7d8a84" secureTextEntry
        value={pw} onChangeText={setPw} />
      {!!err && <Text style={{ color: '#e58a7a', marginBottom: 10 }}>{err}</Text>}
      <TouchableOpacity style={s.cta} onPress={go} disabled={busy}>
        {busy ? <ActivityIndicator color="#1a1408" /> : <Text style={s.ctaText}>Sign in</Text>}
      </TouchableOpacity>
      <Text style={[s.sub, { marginTop: 22, textTransform: 'none', letterSpacing: 0 }]}>
        Need access? Call dispatch at (415) 902-5556.
      </Text>
    </SafeAreaView>
  );
}

function Head({ a, b, c, children }) {
  return (
    <View style={s.head}>
      <Text style={s.small}>{a}</Text>
      <Text style={s.big}>{b}</Text>
      <Text style={s.small}>{c}</Text>
      {children}
    </View>
  );
}

function Driver({ session }) {
  const uid = session.user.id;
  const [tab, setTab] = useState('trips');
  const [trips, setTrips] = useState([]);
  const [profile, setProfile] = useState(null);
  const [, tick] = useState(0);

  const load = useCallback(async () => {
    const { data } = await supabase.from('bookings').select('*').eq('driver_id', uid).order('pickup_at');
    setTrips(data || []);
  }, [uid]);

  useEffect(() => {
    supabase.from('profiles').select('*').eq('id', uid).single().then(({ data }) => setProfile(data));
    load();
    const ch = supabase.channel('mine').on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, load).subscribe();
    const poll = setInterval(() => { load(); tick((n) => n + 1); }, 30000);
    return () => { supabase.removeChannel(ch); clearInterval(poll); };
  }, [load, uid]);

  const open = trips.filter((t) => !['Completed', 'Cancelled'].includes(t.status));
  const done = trips.filter((t) => t.status === 'Completed');
  const active = open.find((t) => ['On the way', 'Arrived', 'On board'].includes(t.status));

  // Share location with dispatch only while a trip is in progress.
  useEffect(() => {
    if (!active) return undefined;
    let sub;
    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') return;
      sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.Balanced, timeInterval: 15000, distanceInterval: 50 },
        (p) => supabase.from('driver_locations').upsert({
          driver_id: uid, lat: p.coords.latitude, lng: p.coords.longitude, updated_at: new Date().toISOString(),
        })
      );
    })();
    return () => sub && sub.remove();
  }, [active && active.id]);

  const rpc = async (fn, args) => {
    const { error } = await supabase.rpc(fn, args);
    if (error) Alert.alert('Could not update trip', error.message);
    load();
  };
  const navigate = (q) => Linking.openURL('http://maps.apple.com/?daddr=' + encodeURIComponent(q + ', San Francisco, CA'));

  let body;
  if (tab === 'earn') {
    const sum = done.reduce((a, b) => a + Number(b.driver_pay || 0), 0);
    body = (
      <ScrollView>
        <Head a="EARNINGS" b={usd(sum)} c={`${done.length} completed trip${done.length === 1 ? '' : 's'}`} />
        <View style={s.card}>
          {done.length ? done.map((b) => (
            <View key={b.id} style={s.lr}>
              <Text style={{ flex: 1 }}>{day(b.pickup_at)} · {b.rider_name}</Text>
              <Text style={{ fontWeight: '700' }}>{usd(b.driver_pay)}</Text>
            </View>
          )) : <Text style={s.muted}>Completed trips appear here.</Text>}
        </View>
      </ScrollView>
    );
  } else if (tab === 'acct') {
    body = (
      <ScrollView>
        <Head a="ACCOUNT" b={(profile && profile.name) || 'Chauffeur'} c={session.user.email} />
        <View style={s.card}>
          <TouchableOpacity style={s.navBtn} onPress={() => Linking.openURL('tel:' + DISPATCH_PHONE)}>
            <Text style={s.navText}>Call dispatch · (415) 902-5556</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[s.navBtn, { backgroundColor: '#fff', borderWidth: 1, borderColor: '#d8d6cc' }]}
            onPress={() => Linking.openURL('mailto:' + DISPATCH_EMAIL)}>
            <Text style={[s.navText, { color: '#14201b' }]}>Email dispatch</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[s.navBtn, { backgroundColor: '#fff', borderWidth: 1, borderColor: '#d8d6cc' }]}
            onPress={() => supabase.auth.signOut()}>
            <Text style={[s.navText, { color: '#14201b' }]}>Sign out</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    );
  } else {
    const n = open[0];
    if (!n) {
      body = (
        <ScrollView>
          <Head a="NEXT TRIP" b="No trips" c="New assignments appear here automatically" />
          <View style={s.card}><Text style={s.muted}>You’re all set. Dispatch will assign your next trip.</Text></View>
        </ScrollView>
      );
    } else {
      const i = SEQ.indexOf(n.status);
      const c = Math.max(i, 0);
      const dest = n.mode === 'hourly' || i < 3 ? n.pickup : n.dropoff;
      body = (
        <ScrollView>
          <Head a={`NEXT TRIP · ${n.code}`} b={tm(n.pickup_at)} c={`${day(n.pickup_at)} · ${kind(n)} · ${eta(n.pickup_at)}`}>
            <View style={s.prog}>
              {['On the way', 'Arrived', 'On board', 'Done'].map((p, k) => (
                <View key={p} style={{ flex: 1 }}>
                  <View style={[s.bar, k < c && { backgroundColor: GOLD }]} />
                  <Text style={s.progText}>{p}</Text>
                </View>
              ))}
            </View>
          </Head>
          <View style={s.card}>
            <View style={s.row}>
              <View style={s.av}><Text style={{ color: '#fff', fontWeight: '700' }}>{initials(n.rider_name)}</Text></View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '700', fontSize: 17 }}>{n.rider_name}</Text>
                <Text style={s.muted}>{n.pax} passenger{n.pax > 1 ? 's' : ''} · {n.vehicle}</Text>
              </View>
              <TouchableOpacity style={s.ic} onPress={() => Linking.openURL('tel:' + digits(n.rider_phone))}><Text style={s.icText}>Call</Text></TouchableOpacity>
              <TouchableOpacity style={s.ic} onPress={() => Linking.openURL('sms:' + digits(n.rider_phone))}><Text style={s.icText}>Text</Text></TouchableOpacity>
            </View>
            <View style={s.row}>
              {!!n.flight && <View style={[s.chip, { backgroundColor: '#e3f4e8' }]}><Text style={{ color: '#1d6b3a', fontWeight: '700' }}>{n.flight}</Text></View>}
              {/SFO/.test(n.pickup) && <View style={[s.chip, { backgroundColor: '#000' }]}><Text style={{ color: '#fff', fontWeight: '700' }}>Meet & greet</Text></View>}
            </View>
          </View>
          <View style={s.card}>
            <Text style={s.label}>PICK UP</Text>
            <Text style={s.place}>{n.pickup}</Text>
            <Text style={[s.label, { marginTop: 10 }]}>DROP OFF</Text>
            <Text style={s.place}>{n.mode === 'hourly' ? `As directed · ${n.dropoff}` : n.dropoff}</Text>
            {!!n.meta && <Text style={[s.muted, { marginTop: 8 }]}>{n.meta}</Text>}
            <TouchableOpacity style={s.navBtn} onPress={() => navigate(dest)}><Text style={s.navText}>Navigate</Text></TouchableOpacity>
          </View>
          <View style={{ paddingHorizontal: 16 }}>
            {n.status === 'Assigned' ? (
              <View style={s.row}>
                <TouchableOpacity style={[s.cta, s.half, { backgroundColor: 'transparent', borderWidth: 1, borderColor: GOLD }]}
                  onPress={() => rpc('driver_respond', { p_booking: n.id, p_accept: false })}>
                  <Text style={[s.ctaText, { color: GOLD }]}>Decline</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[s.cta, s.half]} onPress={() => rpc('driver_respond', { p_booking: n.id, p_accept: true })}>
                  <Text style={s.ctaText}>Accept</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <SlideToConfirm label={NEXT[n.status] || ''} onDone={() => rpc('driver_advance', { p_booking: n.id })} />
            )}
          </View>
          {open.length > 1 && (
            <>
              <Text style={[s.small, { margin: 20, marginBottom: 0, color: '#8a8a82' }]}>LATER</Text>
              {open.slice(1).map((b) => (
                <View key={b.id} style={s.card}>
                  <View style={s.row}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontWeight: '700' }}>{day(b.pickup_at)} · {tm(b.pickup_at)} · {b.rider_name}</Text>
                      <Text style={s.muted}>{b.pickup} → {b.dropoff}</Text>
                    </View>
                    <Text style={{ fontWeight: '700' }}>{usd(b.driver_pay)}</Text>
                  </View>
                </View>
              ))}
            </>
          )}
        </ScrollView>
      );
    }
  }

  return (
    <View style={[s.fill, { backgroundColor: '#f1eee6' }]}>
      <SafeAreaView style={{ backgroundColor: '#000' }} />
      <View style={s.fill}>{body}</View>
      <SafeAreaView style={s.tabs}>
        {[['trips', 'Trips'], ['earn', 'Earnings'], ['acct', 'Account']].map(([k, l]) => (
          <TouchableOpacity key={k} style={[s.tab, tab === k && { borderTopWidth: 2, borderTopColor: '#000' }]} onPress={() => setTab(k)}>
            <Text style={{ fontWeight: '700', color: tab === k ? '#000' : '#8a8a82' }}>{l}</Text>
          </TouchableOpacity>
        ))}
      </SafeAreaView>
    </View>
  );
}

export default function App() {
  const [session, setSession] = useState(undefined);
  const [role, setRole] = useState(null);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, sess) => setSession(sess));
    return () => sub.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    if (!session) { setRole(null); return; }
    supabase.from('profiles').select('role').eq('id', session.user.id).single().then(({ data }) => setRole(data ? data.role : 'none'));
  }, [session]);

  if (session === undefined) return <View style={[s.fill, { backgroundColor: '#0d1512' }]}><ActivityIndicator style={{ marginTop: 200 }} color={GOLD} /></View>;
  if (!session) return <><StatusBar barStyle="light-content" /><Login /></>;
  if (role === null) return <View style={[s.fill, { backgroundColor: '#0d1512' }]}><ActivityIndicator style={{ marginTop: 200 }} color={GOLD} /></View>;
  if (role !== 'driver') {
    return (
      <SafeAreaView style={[s.fill, { backgroundColor: '#0d1512', padding: 28, justifyContent: 'center' }]}>
        <Text style={s.brand}>Not set up yet</Text>
        <Text style={[s.sub, { textTransform: 'none', letterSpacing: 0 }]}>
          This account isn’t a chauffeur account yet. Call dispatch at (415) 902-5556.
        </Text>
        <TouchableOpacity style={[s.cta, { marginTop: 24 }]} onPress={() => supabase.auth.signOut()}><Text style={s.ctaText}>Sign out</Text></TouchableOpacity>
      </SafeAreaView>
    );
  }
  return <><StatusBar barStyle="light-content" /><Driver session={session} /></>;
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  brand: { color: '#eeebe2', fontSize: 38, fontFamily: 'Georgia', marginBottom: 6 },
  sub: { color: GOLD, fontSize: 11, letterSpacing: 3, marginBottom: 24 },
  input: { backgroundColor: '#141f1b', borderColor: '#2a3a34', borderWidth: 1, borderRadius: 4, color: '#eeebe2', padding: 14, fontSize: 16, marginBottom: 12 },
  cta: { backgroundColor: GOLD, borderRadius: 4, padding: 16, alignItems: 'center', justifyContent: 'center' },
  ctaText: { color: '#1a1408', fontWeight: '700', letterSpacing: 1.5, textTransform: 'uppercase', fontSize: 13 },
  half: { flex: 1, marginHorizontal: 5 },
  head: { backgroundColor: '#000', paddingHorizontal: 22, paddingVertical: 18, paddingTop: 22, borderBottomLeftRadius: 22, borderBottomRightRadius: 22 },
  small: { color: '#b9b5aa', fontSize: 12, letterSpacing: 1.5 },
  big: { color: '#fff', fontSize: 42, fontWeight: '700', marginVertical: 2 },
  prog: { flexDirection: 'row', marginTop: 16, gap: 6 },
  bar: { height: 3, borderRadius: 2, backgroundColor: '#3a3a36' },
  progText: { color: '#8c897f', fontSize: 11, marginTop: 6 },
  card: { backgroundColor: '#fff', borderRadius: 20, padding: 16, marginHorizontal: 16, marginTop: 12 },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  av: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' },
  ic: { borderWidth: 1, borderColor: '#d8d6cc', borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12 },
  icText: { fontWeight: '700', fontSize: 13, color: '#14201b' },
  chip: { borderRadius: 8, paddingVertical: 5, paddingHorizontal: 10, marginTop: 10 },
  label: { fontSize: 11, letterSpacing: 2, color: '#8a6a2c', fontWeight: '700' },
  place: { fontSize: 16, fontWeight: '700', color: '#14201b' },
  muted: { color: '#6a726d', fontSize: 14 },
  navBtn: { backgroundColor: '#000', borderRadius: 14, padding: 14, alignItems: 'center', marginTop: 12 },
  navText: { color: '#fff', fontWeight: '700' },
  lr: { flexDirection: 'row', paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#e6e3d9' },
  slide: { height: 60, borderRadius: 30, backgroundColor: '#000', borderWidth: 1, borderColor: GOLD, marginTop: 16, justifyContent: 'center', overflow: 'hidden' },
  slideText: { color: '#fff', fontWeight: '700', textAlign: 'center', paddingLeft: 44 },
  thumb: { position: 'absolute', left: 3, top: 3, width: 52, height: 52, borderRadius: 26, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  tabs: { flexDirection: 'row', backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: '#ddd' },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 16 },
});
