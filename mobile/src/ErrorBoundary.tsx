import { Component, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { THEME } from './theme';
import { Btn } from './ui';

/** If a screen crashes, show a calm message instead of a blank app, and keep the notes safe (L09). */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <View style={{ flex: 1, backgroundColor: THEME.bg, justifyContent: 'center', padding: 24 }} accessibilityRole="alert">
      <Text style={{ color: THEME.ink, fontSize: 22, fontWeight: '800' }}>Something went wrong</Text>
      <Text style={{ color: THEME.muted, fontSize: 16, lineHeight: 22, marginTop: 8 }}>Your notes are safe on this phone. Try again; if it keeps happening, restart the app.</Text>
      <View style={{ marginTop: 16, alignItems: 'flex-start' }}><Btn label="Try again" onPress={() => this.setState({ failed: false })} /></View>
    </View>;
  }
}
