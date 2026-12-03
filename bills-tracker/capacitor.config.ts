/**
 * Capacitor configuration for wrapping Ledger Duo as a native iOS app.
 *
 * After installing @capacitor/core, @capacitor/cli, @capacitor/ios,
 * @capacitor/haptics, and @capacitor/local-notifications:
 *   npm run build
 *   npx cap add ios
 *   npx cap sync ios
 *   npx cap open ios
 */
const config = {
  appId: 'com.ledgerduo.bills',
  appName: 'Ledger Duo',
  webDir: 'dist',
  ios: {
    contentInset: 'automatic',
    preferredContentMode: 'mobile',
    backgroundColor: '#070b14',
    allowsLinkPreview: false,
    scrollEnabled: true,
  },
  plugins: {
    LocalNotifications: {
      smallIcon: 'ic_stat_ledger',
      iconColor: '#22d3ee',
    },
  },
};

export default config;
